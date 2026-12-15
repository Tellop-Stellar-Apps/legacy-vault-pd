/**
 * Legacy Vault's page drawn by React itself, on the server, from the real
 * components and the real locale files, in English and then in Turkish.
 *
 * Held here:
 *  - the first page: what the app is and that its money is test money, then
 *    the vault and the wallet, then what it shows about Stellar and how it
 *    works in four titled steps, always, under real headings in order; and,
 *    while the vault's record says that
 *    nothing is published, an example vault marked as one with the heir's
 *    resting button, and what goes into each value before publishing, under
 *    the names Tellop shows, with the test XLM address from the kit's own
 *    constant. On a person's Mac the record appears when they publish, and
 *    the page then opens as "reading": the first-page test follows the record;
 *  - the vault's card in every state: reading, the cleared test network, a
 *    reading that failed, an open vault, one whose time has come, one read
 *    again without success, and a closed one;
 *  - the wallet card in every state: looking, inside Tellop's preview, no
 *    wallet, not connected, a "no" in the wallet, connecting, another network,
 *    connected with and without test XLM (and a way to use another wallet),
 *    and a balance that could not be read;
 *  - the dial of days in the vault's card: an open ring with a mark at each
 *    end, how much of the period has passed, a gap before the heir's mark
 *    until the whole period has passed, the time left said short in its
 *    centre, and the connected wallet's own press row under the face, for an
 *    open vault only;
 *  - what the connected wallet can do: the owner's "I am here" and the heir's
 *    one button (resting with its reason, or working) as the press row, the
 *    owner's three other changes in the card beside it, and a wallet that can
 *    only look;
 *  - a button at work, step by step, and how a press ended;
 *  - every control is a kit piece, no bare message key reaches the page, and
 *    nothing is written to the console or asked of the network while any of
 *    it draws.
 *
 * The `.tsx` and `.jsx` files are turned into plain JavaScript here with
 * Next's own compiler, as `tests/chart.test.mjs` does.
 *
 * The language is set by this file, never taken from `lib/i18n/language.json`:
 * Tellop may write "tr" there on a person's Mac, and `tests/i18n.test.mjs`
 * rewrites that file for a moment while the other test files run beside it.
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CONTRACT_ID, FRIEND, WALLET, captureConsole, installFakeNetwork, testAccount } from './fixtures/stellar/fake-network.mjs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const swc = require('next/dist/build/swc/index.js');
await swc.loadBindings();

/** The project's language as `lib/i18n/index.js` reads it, in this file only: whatever `drawnIn` set, English otherwise. */
const LANGUAGE_SET_HERE = `data:text/javascript,${encodeURIComponent(
  `export { readWords } from ${JSON.stringify(new URL('../lib/i18n/language.node.js', import.meta.url).href)};
   export function readLanguage() { return JSON.stringify({ language: globalThis.legacyVaultTestLanguage ?? 'en' }); }`,
)}`;

/** Runs `work` with the project's language set to `locale`. */
async function drawnIn(locale, work) {
  globalThis.legacyVaultTestLanguage = locale;
  try {
    return await work();
  } finally {
    delete globalThis.legacyVaultTestLanguage;
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '#project-language') return { url: LANGUAGE_SET_HERE, shortCircuit: true };
    // `@/` is the app's own folder; the kit's pieces are `.jsx`, its plain modules `.js`.
    if (specifier.startsWith('@/')) {
      for (const ending of ['.jsx', '.js']) {
        const candidate = new URL(`${specifier.slice(2)}${ending}`, root);
        if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const typed = url.endsWith('.tsx');
    if (!typed && !url.endsWith('.jsx')) return nextLoad(url, context);
    const { code } = swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
      filename: fileURLToPath(url),
      jsc: {
        parser: typed ? { syntax: 'typescript', tsx: true } : { syntax: 'ecmascript', jsx: true },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'es6' },
    });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const { default: Page } = await import('../app/page.tsx');
const { PublishGuide } = await import('../app/publish-guide.tsx');
const { MainPress, YourPart } = await import('../app/vault-actions.tsx');
const { VaultArea, readAsThePageLoads } = await import('../app/vault-area.tsx');
const { VaultCard } = await import('../app/vault-card.tsx');
const { arcDrawn, dialCentre } = await import('../app/vault-dial.tsx');
const { OutcomeLine, WaitButton, WaitLines, WalletCard, balanceWords, changeLink, shortAddress } = await import('../app/wallet-card.tsx');
const { amountParts, amountUnit, amountWords, changeProblemWords, daysUnit, daysWords, momentWords } = await import('../app/vault-words.ts');
const { problemWords } = await import('../app/stellar-problems.ts');
const { MESSAGES, getLocale, t } = await import('../lib/i18n/index.js');
const { TEST_MONEY_CONTRACT } = await import('../lib/stellar/deployment.ts');
const { loadContractRecord } = await import('../lib/stellar/server.ts');

const LANGUAGES = ['en', 'tr'];
const OWNER = WALLET.publicKey();
const HEIR = FRIEND.publicKey();
const STRANGER = testAccount(4).publicKey();
const DAY = 86_400n;
const XLM = 10_000_000n;
const CHECKED_IN = 1_800_000_000n;
const A_CHANGE = 'ab'.repeat(32);

/** A vault 12 days into a 30-day period, holding 250 test XLM. */
function vaultWith(over = {}) {
  return {
    owner: OWNER,
    heir: HEIR,
    moneyContract: CONTRACT_ID,
    checkInDays: 30,
    lastCheckIn: CHECKED_IN,
    now: CHECKED_IN + 12n * DAY,
    balance: 250n * XLM,
    closed: false,
    taken: 0n,
    ...over,
  };
}

/** Draws `element` with the network and the console watched: neither may be touched. */
function draw(element) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    return renderToString(element);
  } finally {
    quiet.restore();
    network.restore();
    assert.deepEqual(quiet.seen, [], 'something was written to the console');
    assert.deepEqual(network.requests, [], 'the network was asked something');
  }
}

/** A page's words, with its tags and character codes taken out. */
function wordsOf(html) {
  return html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;/g, '\'')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

/** Every button on the page: its words, and whether it rests. */
function buttonsOf(html) {
  return [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].map((match) => ({
    words: wordsOf(match[2]).trim(),
    rests: /\sdisabled=""/.test(match[1]),
    kit: /data-slot="button"/.test(match[1]),
  }));
}

const button = (html, words) => buttonsOf(html).find((candidate) => candidate.words === words);

/** Whether the button with these words is drawn filled in the main colour; `undefined` when no such button is drawn. */
function filled(html, words) {
  const found = [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].find((match) => wordsOf(match[2]).trim() === words);
  return found === undefined ? undefined : /\bbg-primary\b/.test(found[1]);
}

/** Holds every drawn page to the rules that hold for all of them. */
function assertSound(html, what) {
  const bare = Object.keys(MESSAGES.en).filter((key) => html.includes(key));
  assert.deepEqual(bare, [], `${what}: a message key reached the page as it is`);
  assert.deepEqual(buttonsOf(html).filter((candidate) => !candidate.kit), [], `${what}: a button is not the kit's`);
  for (const input of html.matchAll(/<input\b[^>]*>/g)) assert.match(input[0], /data-slot="input"/, `${what}: an input is not the kit's`);
  assert.doesNotMatch(html, /<(?:select|textarea)\b/, what);
}

/** What `useWallet` hands the wallet card, with nothing underway; `over` sets the state a check is about. */
function holding(over = {}) {
  const nothing = () => {};
  return {
    wallet: { kind: 'checking' },
    balance: { kind: 'reading' },
    connectWait: null,
    fundingWait: null,
    fundingProblem: null,
    fundingOutcome: null,
    busy: false,
    setBusy: nothing,
    connect: nothing,
    getTestMoney: nothing,
    readBalance: nothing,
    ...over,
  };
}

const walletCard = (locale, over) => draw(createElement(WalletCard, { hold: holding(over), locale, intro: t('vault.walletIntro', locale) }));

/**
 * What a press of the control with these words calls, read from the card's own
 * tree: no page runs here, so no press can be made. `undefined` when no such
 * control is drawn.
 */
function pressOf(tree, words) {
  if (tree === null || typeof tree !== 'object') return undefined;
  if (Array.isArray(tree)) return tree.map((child) => pressOf(child, words)).find((found) => found !== undefined);
  const { children, onClick } = tree.props ?? {};
  if (typeof onClick === 'function' && children === words) return onClick;
  return pressOf(children, words);
}

const vaultCard = (locale, known, rereading = false) =>
  draw(createElement(VaultCard, { known, locale, testMoneyContract: TEST_MONEY_CONTRACT, rereading, onReadAgain() {}, press: null }));

/** What the page hands both places where the connected wallet's part is drawn; `over` sets the state a check is about. */
function partWith(locale, over = {}) {
  const nothing = () => {};
  return {
    address: OWNER,
    balance: { kind: 'funded', testMoney: '100.0000000' },
    busy: false,
    contractId: CONTRACT_ID,
    locale,
    onBusy: nothing,
    onChanged: nothing,
    vault: vaultWith(),
    ...over,
  };
}

/** The wallet's card beside the vault. */
const yourPart = (locale, over) => draw(createElement(YourPart, partWith(locale, over)));

/** The wallet's one press, as the vault's card draws it in the press row under its face. */
const mainPress = (locale, over) => draw(createElement(MainPress, partWith(locale, over)));

/* ------------------------------------------------------------------------ */
/* The first page                                                           */
/* ------------------------------------------------------------------------ */

test('the language set here is the one the page reads, whatever language.json holds', async () => {
  assert.equal(getLocale(), 'en');
  assert.equal(await drawnIn('tr', () => getLocale()), 'tr');
  assert.equal(getLocale(), 'en');
});

/** The name Tellop's Stellar page shows for a value: its name in the contract with spaces for `_` and a capital first letter. */
const nameTellopShows = (name) => {
  const spaced = name.replaceAll('_', ' ');
  return `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}`;
};

test('the guide names each value as Tellop shows it, worked out from the values the vault is published with', () => {
  const values = JSON.parse(readFileSync(new URL('../stellar/contracts/vault.values.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(values), ['owner', 'heir', 'money_contract', 'check_in_days']);
  const shown = { owner: 'vault.valueOwner', heir: 'vault.valueHeir', money_contract: 'vault.valueMoney', check_in_days: 'vault.valueDays' };
  for (const [name, key] of Object.entries(shown)) {
    assert.equal(MESSAGES.en[key], nameTellopShows(name), key);
    // Tellop shows the same name in every language: Turkish keeps it, and says what it means beside it.
    assert.match(MESSAGES.tr[key], new RegExp(`^${nameTellopShows(name)} \\(.+\\)$`), key);
  }
  assert.deepEqual(Object.values(shown).map((key) => MESSAGES.en[key]), ['Owner', 'Heir', 'Money contract', 'Check in days']);
  // The hints about a wrong test XLM address name that value the same way, and no word names a value as the contract's source does.
  for (const locale of LANGUAGES) {
    for (const key of ['vault.moneyHint', 'vault.clearedMoneyHint']) assert.ok(MESSAGES[locale][key].includes(`“${MESSAGES.en['vault.valueMoney']}”`), `${locale} ${key}`);
    for (const [key, words] of Object.entries(MESSAGES[locale])) {
      if (key.startsWith('vault.')) assert.doesNotMatch(words, /[a-z]_[a-z]/, `${locale} ${key}`);
    }
  }
});

for (const locale of LANGUAGES) {
  test(`${locale}: the first page says what the app is; while nothing is published it shows an example and what to fill in`, async () => {
    // On a person's Mac the vault's record appears when they publish: the page follows it, and so does this check.
    const published = (await loadContractRecord('vault')).published;
    const html = await drawnIn(locale, async () => draw(await Page()));
    const words = wordsOf(html);
    assertSound(html, 'first page');

    // Tellop looks for its marker on the outermost element.
    assert.match(html, /^<main\b[^>]*data-tellop-app-marker="ok"/);
    assert.match(html, new RegExp(`<h1[^>]*>${MESSAGES[locale]['app.title']}</h1>`));
    assert.equal(MESSAGES[locale]['app.title'], locale === 'tr' ? 'Miras Kasası' : 'Legacy Vault');

    // What it is and that the money is test money, before anything else; then the vault and the wallet;
    // then what it shows about Stellar and how it works, each step under its own title.
    const opening = [
      'stellar.testNetwork', 'app.title', 'app.tagline', 'stellar.testMoneyApp', 'vault.cardTitle', 'wallet.title',
      'vault.howTitle', 'vault.introStellar', 'vault.how1Title', 'vault.how1', 'vault.how2Title', 'vault.how2',
      'vault.how3Title', 'vault.how3', 'vault.how4Title', 'vault.how4',
    ];
    let from = 0;
    for (const key of opening) {
      const at = words.indexOf(MESSAGES[locale][key], from);
      assert.ok(at >= from, `${key} is missing or out of order`);
      from = at;
    }
    assert.equal([...html.matchAll(/<li>/g)].length, 4, 'how it works has four steps');
    // Real headings, in order: the name once, a heading for each part, and one for each step.
    const headings = [...html.matchAll(/<(h[1-6])\b[^>]*>(.*?)<\/\1>/g)].map((match) => [match[1], wordsOf(match[2]).trim()]);
    const part = (key) => ['h2', MESSAGES[locale][key]];
    assert.deepEqual(headings, [
      ['h1', MESSAGES[locale]['app.title']],
      part('vault.cardTitle'),
      part('wallet.title'),
      ...(published ? [] : [part('vault.guideTitle')]),
      part('vault.howTitle'),
      ...['vault.how1Title', 'vault.how2Title', 'vault.how3Title', 'vault.how4Title'].map((key) => ['h3', MESSAGES[locale][key]]),
    ]);
    // No word is drawn in capitals by the stylesheet's hand: Turkish letters break under it.
    assert.doesNotMatch(html, /\buppercase\b/);
    assert.match(html, new RegExp(`<section aria-label="${MESSAGES[locale]['vault.workTitle']}" class="vault-work">`));

    // The wallet card only looks for the wallet at first; nothing is offered to press there yet.
    assert.ok(words.includes(MESSAGES[locale]['vault.walletIntro']));
    assert.ok(words.includes(MESSAGES[locale]['wallet.checking']));
    assert.equal(button(html, MESSAGES[locale]['wallet.connect']), undefined);
    assert.doesNotMatch(html, /stellar\.expert/);
    assert.doesNotMatch(html, /<img\b/);

    if (published) {
      // A published vault opens as "reading": no example, nothing to fill in, nothing to press.
      assert.ok(words.includes(MESSAGES[locale]['vault.reading']));
      assert.ok(!words.includes(MESSAGES[locale]['vault.exampleNote']));
      assert.ok(!words.includes(MESSAGES[locale]['vault.guideIntro']));
      assert.ok(!html.includes(TEST_MONEY_CONTRACT));
      assert.deepEqual(buttonsOf(html), []);
      return;
    }

    // The example vault, marked as an example, with the heir's button resting and saying why.
    assert.ok(words.includes(MESSAGES[locale]['vault.badgeExample']));
    assert.ok(words.includes(MESSAGES[locale]['vault.exampleNote']));
    assert.ok(words.includes('250 test XLM'));
    assert.ok(words.includes(locale === 'tr' ? '12 gün önce' : '12 days ago'));
    assert.ok(words.includes(locale === 'tr' ? '18 gün sonra' : 'in 18 days'));
    assert.ok(words.includes(locale === 'tr' ? '30 gün' : '30 days'));
    // The dial of days: 12 of the example's 30 days have passed, and its centre says the time left short.
    assert.match(html, /role="progressbar"/);
    assert.match(html, /aria-valuenow="40"/);
    assert.match(html, /stroke-dasharray="40 100"/);
    assert.match(html, new RegExp(`aria-label="${MESSAGES[locale]['vault.periodBar']}"`));
    assert.ok(words.includes(`18 ${MESSAGES[locale]['vault.dialDays']}`));
    assert.ok(words.includes(locale === 'tr' ? 'Mirasçının alabilmesine 18 gün kaldı' : '18 days left before the heir can take it'));
    // The ring draws both of the marks that the facts use as their legend, each once, the heir's one hollow.
    for (const mark of ['class="vault-dial-here"', 'class="vault-dial-heir"', 'class="vault-mark vault-mark-here"', 'class="vault-mark vault-mark-heir"']) {
      assert.equal(html.split(mark).length, 2, mark);
    }
    // The heir's button rests as an outline, never filled, and says why.
    assert.deepEqual(button(html, MESSAGES[locale]['vault.claimAction']), { words: MESSAGES[locale]['vault.claimAction'], rests: true, kit: true });
    assert.equal(filled(html, MESSAGES[locale]['vault.claimAction']), false);
    assert.ok(words.includes(MESSAGES[locale]['vault.exampleHeirRests']));

    // What goes into each value, by the names Tellop shows, with the test XLM address to copy.
    assert.ok(words.includes(MESSAGES[locale]['vault.guideTitle']));
    assert.ok(words.includes(MESSAGES[locale]['vault.guideIntro']));
    assert.deepEqual(
      [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => wordsOf(match[1])).slice(-4),
      ['vault.valueOwner', 'vault.valueHeir', 'vault.valueMoney', 'vault.valueDays'].map((key) => MESSAGES[locale][key]),
    );
    for (const name of ['owner', 'heir', 'money_contract', 'check_in_days']) assert.doesNotMatch(html, new RegExp(`<dt>${name}</dt>`));
    for (const key of ['vault.guideOwner', 'vault.guideHeir', 'vault.guideMoney', 'vault.guideFixed', 'vault.clearedNote']) {
      assert.ok(words.includes(MESSAGES[locale][key]), key);
    }
    assert.ok(words.includes(MESSAGES[locale]['vault.guideDays'].replaceAll('{least}', '7').replace('{most}', '365')));
    assert.match(html, new RegExp(`<p class="vault-address">${TEST_MONEY_CONTRACT}</p>`));
    assert.equal(button(html, MESSAGES[locale]['vault.copy'])?.rests, false);
  });

  test(`${locale}: a published vault opens as "reading", with no example and nothing to fill in, and asks nothing while it draws`, () => {
    const html = draw(createElement(VaultArea, { contractId: CONTRACT_ID, testMoneyContract: TEST_MONEY_CONTRACT, locale }));
    const words = wordsOf(html);
    assertSound(html, 'published first paint');
    assert.ok(words.includes(MESSAGES[locale]['vault.reading']));
    assert.ok(!words.includes(MESSAGES[locale]['vault.badgeExample']));
    assert.ok(!words.includes(MESSAGES[locale]['vault.guideTitle']));
    assert.ok(!html.includes(TEST_MONEY_CONTRACT));
    assert.deepEqual(buttonsOf(html), []);
  });

  test(`${locale}: before publishing, the working part is the example, the guide and the wallet card`, () => {
    const html = draw(createElement(VaultArea, { contractId: null, testMoneyContract: TEST_MONEY_CONTRACT, locale }));
    const words = wordsOf(html);
    assertSound(html, 'not published');
    assert.ok(words.includes(MESSAGES[locale]['vault.badgeExample']));
    assert.ok(words.includes(MESSAGES[locale]['vault.guideTitle']));
    assert.ok(!words.includes(MESSAGES[locale]['vault.reading']));
    // The guide names the four values as Tellop shows them, never as the contract's source writes them.
    const guide = draw(createElement(PublishGuide, { testMoneyContract: TEST_MONEY_CONTRACT, locale }));
    assert.deepEqual(
      [...guide.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => wordsOf(match[1])),
      ['vault.valueOwner', 'vault.valueHeir', 'vault.valueMoney', 'vault.valueDays'].map((key) => MESSAGES[locale][key]),
    );
    assert.doesNotMatch(wordsOf(guide), /money_contract|check_in_days/);
    // The guide alone shows the address it was handed, whatever that is.
    const other = `C${'A'.repeat(55)}`;
    assert.ok(draw(createElement(PublishGuide, { testMoneyContract: other, locale })).includes(`<p class="vault-address">${other}</p>`));
  });
}

test('as the page loads, the vault is asked for once, however many times the page asks before the answer', async () => {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    // React's strict mode runs a new page's effects twice: both get the one reading.
    const first = readAsThePageLoads(CONTRACT_ID);
    const second = readAsThePageLoads(CONTRACT_ID);
    assert.equal(second, first);
    // The stand-in network answers nothing here, so the reading is `unreachable`: an ordinary answer, never a throw.
    assert.deepEqual(await first, { ok: false, reason: 'unreachable' });
    const once = network.requests.length;
    assert.ok(once > 0, 'the reading asked the network nothing, so nothing was measured');

    // After the answer, the next page load asks afresh.
    const later = readAsThePageLoads(CONTRACT_ID);
    assert.notEqual(later, first);
    await later;
    assert.equal(network.requests.length, once * 2);
  } finally {
    quiet.restore();
    network.restore();
  }
  assert.deepEqual(quiet.seen, [], 'something was written to the console');
});

test('the test XLM address is never typed into the app’s own files: it comes from the kit’s constant', () => {
  assert.match(TEST_MONEY_CONTRACT, /^C[A-Z2-7]{55}$/);
  const own = [
    ...readdirSync(new URL('../app/', import.meta.url)).filter((name) => /\.(?:tsx?|jsx?|css)$/.test(name)).map((name) => `app/${name}`),
    ...readdirSync(new URL('../lib/i18n/locales/', import.meta.url)).map((name) => `lib/i18n/locales/${name}`),
    'lib/stellar/vault.ts',
  ];
  assert.ok(own.includes('app/page.tsx') && own.includes('lib/i18n/locales/tr.json'));
  for (const file of own) {
    assert.ok(!readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').includes(TEST_MONEY_CONTRACT), `${file} holds the address`);
  }
});

/* ------------------------------------------------------------------------ */
/* The vault's card                                                         */
/* ------------------------------------------------------------------------ */

for (const locale of LANGUAGES) {
  test(`${locale}: an open vault shows what it holds, the last check-in, the heir's moment, the period and the time left`, () => {
    const vault = vaultWith();
    const html = vaultCard(locale, { kind: 'vault', vault, stale: null });
    const words = wordsOf(html);
    assertSound(html, 'open vault');
    assert.ok(words.includes(MESSAGES[locale]['vault.badgeOpen']));
    assert.ok(!words.includes(MESSAGES[locale]['vault.badgeExample']));
    assert.ok(words.includes(amountWords(250n * XLM, locale)));
    assert.ok(words.includes(momentWords(CHECKED_IN, locale)), 'the last check-in');
    // The heir's moment is worked out by the page: the last check-in plus 30 whole days.
    assert.ok(words.includes(momentWords(CHECKED_IN + 30n * DAY, locale)), 'the heir’s moment');
    assert.ok(words.includes(locale === 'tr' ? '30 gün' : '30 days'));
    assert.ok(words.includes(locale === 'tr' ? 'Mirasçının alabilmesine 18 gün kaldı' : '18 days left before the heir can take it'));
    assert.match(html, /aria-valuenow="40"/);
    assert.match(html, /stroke-dasharray="40 100"/);
    // What it holds is drawn in parts, the figure apart from its unit, and reads as the same words.
    const parts = amountParts(250n * XLM, locale);
    assert.equal(`${parts.before}${parts.figure}${parts.after}`, amountWords(250n * XLM, locale));
    assert.equal(parts.figure, '250');
    assert.match(html, /<span class="vault-balance-figure font-heading">250<\/span>/);
    // The two moments are a day and a time: each stands under its name, so no value is left alone on a second line.
    assert.equal([...html.matchAll(/<div class="vault-fact-moment">/g)].length, 2);
    for (const moment of [CHECKED_IN, CHECKED_IN + 30n * DAY]) {
      assert.match(html, new RegExp(`<div class="vault-fact-moment"><dt>.*?</dt><dd>${momentWords(moment, locale)}</dd></div>`));
    }
    assert.ok(words.includes(shortAddress(OWNER)) && words.includes(shortAddress(HEIR)));
    assert.ok(words.includes(MESSAGES[locale]['vault.clearedNote']));
    assert.equal(button(html, MESSAGES[locale]['vault.readAgain'])?.rests, false);
    // While a reading is underway, the button rests.
    assert.equal(button(vaultCard(locale, { kind: 'vault', vault, stale: null }, true), MESSAGES[locale]['vault.readAgain'])?.rests, true);
  });

  test(`${locale}: when the whole period has passed, the card says that it is the heir's turn`, () => {
    const due = vaultWith({ now: CHECKED_IN + 30n * DAY });
    const html = vaultCard(locale, { kind: 'vault', vault: due, stale: null });
    assert.ok(wordsOf(html).includes(MESSAGES[locale]['vault.timeHasCome']));
    assert.match(html, /aria-valuenow="100"/);
    // The arc reaches the heir's mark, the mark is drawn filled on the dial and beside its fact, and the centre says whose turn it is.
    assert.match(html, /stroke-dasharray="100 100"/);
    assert.match(html, /class="vault-dial-heir vault-dial-heir-come"/);
    assert.match(html, /class="vault-mark vault-mark-heir vault-mark-heir-come"/);
    assert.ok(wordsOf(html).includes(MESSAGES[locale]['vault.dialCome']));
    // One second before, it still counts the time left.
    const early = vaultCard(locale, { kind: 'vault', vault: vaultWith({ now: CHECKED_IN + 30n * DAY - 1n }), stale: null });
    assert.ok(wordsOf(early).includes(MESSAGES[locale]['vault.leftUnderHour']));
    assert.ok(!wordsOf(early).includes(MESSAGES[locale]['vault.timeHasCome']));
    // And the ring is not yet closed: the reading is said in full, the arc stops short of the heir's mark, and the mark stays hollow.
    assert.match(early, /aria-valuenow="99"/);
    assert.match(early, /stroke-dasharray="96 100"/);
    assert.match(early, /class="vault-dial-heir"/);
    assert.doesNotMatch(early, /vault-dial-heir-come|vault-mark-heir-come/);
  });

  test(`${locale}: a vault that could not be read again keeps its facts and says they may be old`, () => {
    const html = vaultCard(locale, { kind: 'vault', vault: vaultWith(), stale: 'unreachable' });
    const words = wordsOf(html);
    assertSound(html, 'stale vault');
    assert.ok(words.includes(amountWords(250n * XLM, locale)));
    assert.ok(words.includes(MESSAGES[locale]['vault.staleNote']));
    assert.ok(words.includes(problemWords('unreachable', locale)));
  });

  test(`${locale}: a closed vault says what the heir took, and offers no change`, () => {
    const closed = vaultWith({ closed: true, taken: 250n * XLM, balance: 0n });
    const html = vaultCard(locale, { kind: 'vault', vault: closed, stale: null });
    const words = wordsOf(html);
    assertSound(html, 'closed vault');
    assert.ok(words.includes(MESSAGES[locale]['vault.badgeClosed']));
    assert.ok(words.includes(MESSAGES[locale]['vault.closedLine'].replace('{amount}', amountWords(250n * XLM, locale))));
    assert.ok(words.includes(MESSAGES[locale]['vault.closedNext']));
    assert.ok(words.includes(MESSAGES[locale]['vault.closedKeepOut']));
    assert.ok(!words.includes(MESSAGES[locale]['vault.lastCheckIn']));
    assert.doesNotMatch(html, /role="progressbar"/);
    assert.deepEqual(buttonsOf(html).map((candidate) => candidate.words), [MESSAGES[locale]['vault.readAgain']]);
  });

  test(`${locale}: the cleared test network is an ordinary state, in the kit's words, with what publishing again means`, () => {
    const html = vaultCard(locale, { kind: 'cleared' });
    const words = wordsOf(html);
    assertSound(html, 'cleared');
    assert.ok(words.includes(problemWords('contract-not-found', locale)));
    assert.ok(words.includes(MESSAGES[locale]['vault.clearedNext']));
    assert.doesNotMatch(html, /role="alert"/);
    assert.equal(button(html, MESSAGES[locale]['vault.readAgain'])?.rests, false);
    // A vault published with another address as its test XLM address may read as "not found" too:
    // the card says so, and shows the address to publish with.
    assert.ok(words.includes(MESSAGES[locale]['vault.clearedMoneyHint']));
    assert.match(html, new RegExp(`<p class="vault-address">${TEST_MONEY_CONTRACT}</p>`));
    assert.equal(button(html, MESSAGES[locale]['vault.copy'])?.rests, false);
  });

  test(`${locale}: a reading that failed shows the kit's words and a way to try again; the address hint only where waiting does not help`, () => {
    const away = vaultCard(locale, { kind: 'problem', reason: 'unreachable' });
    assertSound(away, 'problem');
    assert.ok(wordsOf(away).includes(problemWords('unreachable', locale)));
    assert.equal(button(away, MESSAGES[locale]['wallet.tryAgain'])?.rests, false);
    assert.ok(!wordsOf(away).includes(MESSAGES[locale]['vault.moneyHint']));
    assert.ok(!away.includes(TEST_MONEY_CONTRACT));

    const refused = vaultCard(locale, { kind: 'problem', reason: 'unexpected-answer' });
    assert.ok(wordsOf(refused).includes(problemWords('unexpected-answer', locale)));
    assert.ok(wordsOf(refused).includes(MESSAGES[locale]['vault.moneyHint']));
    assert.ok(refused.includes(TEST_MONEY_CONTRACT));

    // The vault asks the test XLM address what it holds: where that address has no such answer, the reading fails this way.
    const noAnswer = vaultCard(locale, { kind: 'problem', reason: 'no-such-call' });
    assert.ok(wordsOf(noAnswer).includes(problemWords('no-such-call', locale)));
    assert.ok(wordsOf(noAnswer).includes(MESSAGES[locale]['vault.moneyHint']));
    assert.ok(noAnswer.includes(TEST_MONEY_CONTRACT));

    // The vault's own address is what is wrong here, so the hint about the test XLM address would mislead.
    const badAddress = vaultCard(locale, { kind: 'problem', reason: 'not-a-contract-address' });
    assert.ok(wordsOf(badAddress).includes(problemWords('not-a-contract-address', locale)));
    assert.ok(!wordsOf(badAddress).includes(MESSAGES[locale]['vault.moneyHint']));
    assert.ok(!badAddress.includes(TEST_MONEY_CONTRACT));
  });
}

/* ------------------------------------------------------------------------ */
/* The wallet card                                                          */
/* ------------------------------------------------------------------------ */

for (const locale of LANGUAGES) {
  test(`${locale}: inside Tellop's preview the wallet card gives the one-line hint and no button`, () => {
    const html = walletCard(locale, { wallet: { kind: 'preview' } });
    assertSound(html, 'preview');
    assert.ok(wordsOf(html).includes(problemWords('open-in-browser', locale)));
    assert.deepEqual(buttonsOf(html), []);
  });

  test(`${locale}: with no wallet in the browser, the connect button rests beside the way to get one`, () => {
    const html = walletCard(locale, { wallet: { kind: 'missing' } });
    assertSound(html, 'no wallet');
    assert.ok(wordsOf(html).includes(problemWords('wallet-missing', locale)));
    assert.equal(button(html, MESSAGES[locale]['wallet.connect'])?.rests, true);
    assert.match(html, new RegExp(`<a [^>]*href="https://varialwallet\\.com/"[^>]*>${MESSAGES[locale]['wallet.getFreighter']}</a>`));
    // It is a link that opens the wallet's own site in a new tab, and it is not a button of the page.
    assert.match(html, /<a [^>]*href="https:\/\/varialwallet\.com\/"[^>]*rel="noopener noreferrer"[^>]*target="_blank"/);
    assert.equal(buttonsOf(html).length, 1);
  });

  test(`${locale}: a wallet that is here and not connected is offered Connect; a "no" in the wallet is said in words`, () => {
    const ready = walletCard(locale, { wallet: { kind: 'ready', problem: null } });
    assertSound(ready, 'ready');
    assert.equal(button(ready, MESSAGES[locale]['wallet.connect'])?.rests, false);
    assert.doesNotMatch(ready, /role="alert"/);

    const declined = walletCard(locale, { wallet: { kind: 'ready', problem: 'declined' } });
    assert.ok(wordsOf(declined).includes(problemWords('declined', locale)));
    assert.equal(button(declined, MESSAGES[locale]['wallet.connect'])?.rests, false);
  });

  test(`${locale}: while the wallet is asked, the button rests, says what it waits for, and says where the wallet's window is`, () => {
    const waiting = walletCard(locale, { wallet: { kind: 'connecting' }, connectWait: { stage: 'connecting', slow: false } });
    assertSound(waiting, 'connecting');
    assert.equal(button(waiting, MESSAGES[locale]['wallet.connecting'])?.rests, true);
    assert.ok(wordsOf(waiting).includes(MESSAGES[locale]['wallet.freighterOpening']));
    assert.ok(!wordsOf(waiting).includes(MESSAGES[locale]['wallet.freighterWhere']));
    const slow = walletCard(locale, { wallet: { kind: 'connecting' }, connectWait: { stage: 'connecting', slow: true } });
    assert.ok(wordsOf(slow).includes(MESSAGES[locale]['wallet.freighterWhere']));
  });

  test(`${locale}: a wallet on another network is asked to switch to the test network and check again`, () => {
    const html = walletCard(locale, { wallet: { kind: 'wrong-network', address: OWNER, busy: false } });
    assertSound(html, 'wrong network');
    assert.ok(wordsOf(html).includes(MESSAGES[locale]['wallet.wrongNetwork']));
    assert.ok(wordsOf(html).includes(shortAddress(OWNER)));
    assert.equal(button(html, MESSAGES[locale]['wallet.checkAgain'])?.rests, false);
    assert.equal(button(html, MESSAGES[locale]['wallet.connect']), undefined);
  });

  test(`${locale}: a connected wallet shows its address in full for copying, and its test XLM`, () => {
    const connected = { kind: 'connected', address: OWNER };
    const reading = walletCard(locale, { wallet: connected });
    assertSound(reading, 'connected, reading');
    assert.ok(wordsOf(reading).includes(MESSAGES[locale]['wallet.balanceReading']));
    assert.match(reading, new RegExp(`<p class="vault-address">${OWNER}</p>`));
    assert.equal(button(reading, MESSAGES[locale]['vault.copyMyAddress'])?.rests, false);
    assert.equal(button(reading, MESSAGES[locale]['wallet.getTestMoney']), undefined);

    const funded = walletCard(locale, { wallet: connected, balance: { kind: 'funded', testMoney: '9999.5000000' } });
    assert.ok(wordsOf(funded).includes(locale === 'tr' ? '9.999,5 test XLM' : '9,999.5 test XLM'));
    // The line that asks a person to connect a wallet is drawn until one is connected, and not after.
    const intro = MESSAGES[locale]['vault.walletIntro'];
    assert.ok(!wordsOf(reading).includes(intro) && !wordsOf(funded).includes(intro));
    for (const wallet of [{ kind: 'checking' }, { kind: 'preview' }, { kind: 'missing' }, { kind: 'ready', problem: null }, { kind: 'connecting' }, { kind: 'wrong-network', address: OWNER, busy: false }]) {
      assert.ok(wordsOf(walletCard(locale, { wallet })).includes(intro), wallet.kind);
    }
    assert.equal(balanceWords('9999.5000000', locale), locale === 'tr' ? '9.999,5 test XLM' : '9,999.5 test XLM');
    assert.equal(button(funded, MESSAGES[locale]['wallet.getTestMoney']), undefined);
  });

  test(`${locale}: a connected wallet can be changed for another: the press asks the wallet again, as Connect does`, () => {
    const other = MESSAGES[locale]['vault.otherWallet'];
    const connected = { kind: 'connected', address: OWNER };
    for (const balance of [{ kind: 'reading' }, { kind: 'funded', testMoney: '5.0000000' }, { kind: 'not-funded' }, { kind: 'problem', reason: 'busy' }]) {
      const html = walletCard(locale, { wallet: connected, balance });
      assertSound(html, 'connected');
      assert.equal(button(html, other)?.rests, false, balance.kind);
      assert.ok(wordsOf(html).includes(MESSAGES[locale]['vault.otherWalletHint']), balance.kind);
    }
    // While a press is underway anywhere on the page, it rests.
    assert.equal(button(walletCard(locale, { wallet: connected, busy: true }), other)?.rests, true);
    // It is the same question Connect asks, so Varial answers with the account chosen in it now.
    let asked = 0;
    const hold = holding({ wallet: connected, connect: () => { asked += 1; } });
    const press = pressOf(WalletCard({ hold, locale, intro: '' }), other);
    assert.equal(press, hold.connect);
    press();
    assert.equal(asked, 1);
    const ready = holding({ wallet: { kind: 'ready', problem: null }, connect: hold.connect });
    assert.equal(pressOf(WalletCard({ hold: ready, locale, intro: '' }), MESSAGES[locale]['wallet.connect']), hold.connect);
    // A wallet that is not connected has nothing to change.
    for (const wallet of [{ kind: 'checking' }, { kind: 'preview' }, { kind: 'missing' }, { kind: 'ready', problem: null }, { kind: 'connecting' }, { kind: 'wrong-network', address: OWNER, busy: false }]) {
      assert.equal(button(walletCard(locale, { wallet }), other), undefined, wallet.kind);
    }
    // The line for a wallet that can only look points to this press by its own words.
    assert.ok(MESSAGES[locale]['vault.partOther'].includes(`“${other}”`));
  });

  test(`${locale}: a wallet with no test XLM is told why it needs some and offered the kit's free test XLM`, () => {
    const connected = { kind: 'connected', address: HEIR };
    const empty = walletCard(locale, { wallet: connected, balance: { kind: 'not-funded' } });
    assertSound(empty, 'not funded');
    assert.ok(wordsOf(empty).includes('0 test XLM'));
    assert.ok(wordsOf(empty).includes(MESSAGES[locale]['vault.feeNote']));
    assert.equal(button(empty, MESSAGES[locale]['wallet.getTestMoney'])?.rests, false);

    const getting = walletCard(locale, { wallet: connected, balance: { kind: 'not-funded' }, busy: true, fundingWait: { stage: 'funding', slow: false } });
    assert.equal(button(getting, MESSAGES[locale]['wallet.gettingTestMoney'])?.rests, true);

    const failed = walletCard(locale, { wallet: connected, balance: { kind: 'not-funded' }, fundingProblem: 'busy' });
    assert.ok(wordsOf(failed).includes(problemWords('busy', locale)));

    const got = walletCard(locale, {
      wallet: connected,
      balance: { kind: 'funded', testMoney: '10000.0000000' },
      fundingOutcome: { ok: true, hash: null, words: t('wallet.funded', locale) },
    });
    assert.ok(wordsOf(got).includes(MESSAGES[locale]['wallet.funded']));
  });

  test(`${locale}: a balance that could not be read says why and offers to try again`, () => {
    const html = walletCard(locale, { wallet: { kind: 'connected', address: OWNER }, balance: { kind: 'problem', reason: 'unreachable' } });
    assertSound(html, 'balance problem');
    assert.ok(wordsOf(html).includes(problemWords('unreachable', locale)));
    assert.equal(button(html, MESSAGES[locale]['wallet.tryAgain'])?.rests, false);
  });
}

/* ------------------------------------------------------------------------ */
/* What the connected wallet can do                                         */
/* ------------------------------------------------------------------------ */

for (const locale of LANGUAGES) {
  const words = (key) => MESSAGES[locale][key];

  test(`${locale}: the owner's wallet gets "I am here", put in, take out and change the period`, () => {
    const html = yourPart(locale);
    const press = mainPress(locale);
    assertSound(html, 'owner');
    assertSound(press, 'owner, under the dial');
    assert.ok(wordsOf(html).includes(words('vault.partOwnerTitle')));
    assert.ok(wordsOf(html).includes(words('vault.partOwnerNote')));
    // "I am here" is the owner's one press under the dial; the three other changes are in the card beside it.
    assert.deepEqual(buttonsOf(press).map((candidate) => [candidate.words, candidate.rests]), [[words('vault.hereAction'), false]]);
    assert.doesNotMatch(press, /<input\b/);
    assert.deepEqual(
      buttonsOf(html).map((candidate) => [candidate.words, candidate.rests]),
      [
        [words('vault.putInAction'), false],
        [words('vault.takeOutAction'), false],
        [words('vault.daysAction'), false],
      ],
    );
    for (const key of ['vault.putInLabel', 'vault.putInHint', 'vault.takeOutLabel', 'vault.daysLabel']) assert.ok(wordsOf(html).includes(words(key)), key);
    // Each field says what its number counts: test XLM twice, days once.
    assert.deepEqual(
      [...html.matchAll(/<span class="vault-change-unit">(.*?)<\/span>/g)].map((match) => match[1]),
      ['test XLM', 'test XLM', locale === 'tr' ? 'gün' : 'days'],
    );
    // The units are the words the language already puts around a figure, not words of their own.
    assert.equal(amountUnit(locale), 'test XLM');
    assert.equal(`30 ${daysUnit(locale)}`, daysWords(30, locale));
    // The owner's press row is the button alone at rest, with the place for its lines already on the page.
    assert.match(press, /^<div class="vault-turn"><div class="vault-turn-press">/);
    assert.match(press, /<div class="vault-turn-lines"><div aria-atomic="false" class="vault-wait-lines" role="status"><\/div><\/div><\/div>$/);
    // Publishing again makes a new vault that this page then shows alone: the owner is told to take everything out first.
    assert.ok(wordsOf(html).includes(words('vault.beforeNewVault')));
    assert.ok(wordsOf(html).includes(words('vault.takeOutHint').replace('{amount}', amountWords(250n * XLM, locale))));
    assert.ok(wordsOf(html).includes(words('vault.daysHint').replace('{least}', '7').replace('{most}', '365')));
    assert.equal([...html.matchAll(/<input\b[^>]*>/g)].length, 3);
    assert.equal([...html.matchAll(/<input\b[^>]*\sdisabled=""/g)].length, 0);
    // The heir's button is never drawn for the owner.
    assert.equal(button(html, words('vault.claimAction')), undefined);
    assert.equal(button(press, words('vault.claimAction')), undefined);
  });

  test(`${locale}: taking out rests while the vault is empty, and says so; the owner's other actions stay`, () => {
    const html = yourPart(locale, { vault: vaultWith({ balance: 0n }) });
    assert.equal(button(html, words('vault.takeOutAction'))?.rests, true);
    assert.equal(button(html, words('vault.putInAction'))?.rests, false);
    assert.equal(button(html, words('vault.daysAction'))?.rests, false);
    assert.equal(button(mainPress(locale, { vault: vaultWith({ balance: 0n }) }), words('vault.hereAction'))?.rests, false);
    assert.ok(wordsOf(html).includes(words('vault.takeOutEmpty')));
    assert.equal([...html.matchAll(/<input\b[^>]*\sdisabled=""/g)].length, 1);
    // With one unit in the vault it works again.
    assert.equal(button(yourPart(locale, { vault: vaultWith({ balance: 1n }) }), words('vault.takeOutAction'))?.rests, false);
  });

  test(`${locale}: while one press is underway, every other button rests`, () => {
    const html = yourPart(locale, { busy: true });
    assert.deepEqual(buttonsOf(html).map((candidate) => candidate.rests), [true, true, true]);
    assert.deepEqual(buttonsOf(mainPress(locale, { busy: true })), [{ words: words('vault.hereAction'), rests: true, kit: true }]);
    assert.deepEqual(buttonsOf(mainPress(locale, { address: HEIR, busy: true, vault: vaultWith({ now: CHECKED_IN + 30n * DAY }) })).map((candidate) => candidate.rests), [true]);
  });

  test(`${locale}: a wallet with no test XLM gets words and no button; while its test XLM is read, nothing is offered yet`, () => {
    for (const address of [OWNER, HEIR]) {
      const empty = yourPart(locale, { address, balance: { kind: 'not-funded' }, vault: vaultWith({ now: CHECKED_IN + 30n * DAY }) });
      assertSound(empty, 'not funded');
      assert.ok(wordsOf(empty).includes(problemWords('not-funded', locale)));
      assert.deepEqual(buttonsOf(empty), []);
      // Nothing is drawn under the dial either, until the wallet is known to hold test XLM.
      for (const balance of [{ kind: 'not-funded' }, { kind: 'reading' }, { kind: 'problem', reason: 'unreachable' }]) {
        assert.equal(mainPress(locale, { address, balance, vault: vaultWith({ now: CHECKED_IN + 30n * DAY }) }), '', balance.kind);
      }
      // While the wallet's test XLM is read, the part says so; when it could not be read, it says where to try again.
      const reading = yourPart(locale, { address, balance: { kind: 'reading' } });
      assert.deepEqual(buttonsOf(reading), []);
      assert.match(reading, new RegExp(`<p [^>]*role="status"[^>]*>${words('wallet.balanceReading')}</p>`));
      const unread = yourPart(locale, { address, balance: { kind: 'problem', reason: 'unreachable' } });
      assertSound(unread, 'balance not read');
      assert.deepEqual(buttonsOf(unread), []);
      assert.ok(wordsOf(unread).includes(words('vault.partBalanceUnread')));
      assert.ok(words('vault.partBalanceUnread').includes(`“${words('wallet.tryAgain')}”`));
      assert.ok(!wordsOf(unread).includes(words('wallet.balanceReading')));
      // With test XLM in the wallet, neither line is drawn.
      const funded = wordsOf(yourPart(locale, { address }));
      assert.ok(!funded.includes(words('wallet.balanceReading')) && !funded.includes(words('vault.partBalanceUnread')));
    }
  });

  test(`${locale}: the heir's one button rests until the whole period has passed, and says from when`, () => {
    const from = CHECKED_IN + 30n * DAY;
    // The heir's card beside the vault says who this wallet is, and offers nothing to press or to fill in.
    const card = yourPart(locale, { address: HEIR, vault: vaultWith({ now: from - 1n }) });
    assertSound(card, 'heir, the card');
    assert.ok(wordsOf(card).includes(words('vault.partHeirTitle')));
    assert.ok(wordsOf(card).includes(words('vault.partHeirNote')));
    // Publishing is the owner's: the heir is told nothing about it.
    assert.ok(!wordsOf(card).includes(words('vault.beforeNewVault')));
    assert.deepEqual(buttonsOf(card), []);
    assert.doesNotMatch(card, /<input\b/);

    // The heir's one button is under the dial.
    const early = mainPress(locale, { address: HEIR, vault: vaultWith({ now: from - 1n }) });
    assertSound(early, 'heir, early');
    assert.ok(!wordsOf(early).includes(words('vault.beforeNewVault')));
    assert.deepEqual(buttonsOf(early).map((candidate) => [candidate.words, candidate.rests]), [[words('vault.claimAction'), true]]);
    assert.ok(wordsOf(early).includes(words('vault.claimTooEarly').replace('{moment}', momentWords(from, locale))));
    assert.doesNotMatch(early, /<input\b/);
    // At rest it is an outline, as in the example, with its reason after it.
    assert.equal(filled(early, words('vault.claimAction')), false);
    assert.ok(early.indexOf('<button') < early.indexOf('class="vault-turn-words"'));

    // Exactly on the moment, it works, and says how much it takes.
    const due = mainPress(locale, { address: HEIR, vault: vaultWith({ now: from }) });
    assert.deepEqual(buttonsOf(due).map((candidate) => [candidate.words, candidate.rests]), [[words('vault.claimAction'), false]]);
    assert.ok(wordsOf(due).includes(words('vault.claimReady').replace('{amount}', amountWords(250n * XLM, locale))));
    assert.ok(!wordsOf(due).includes(momentWords(from, locale)));
    // Only now is it filled, and what it takes and that it closes the vault is said before the button.
    assert.equal(filled(due, words('vault.claimAction')), true);
    assert.ok(due.indexOf('class="vault-turn-words"') < due.indexOf('<button'));
  });

  test(`${locale}: the heir's button rests on an empty vault when the time has come, and says that it is empty`, () => {
    const html = mainPress(locale, { address: HEIR, vault: vaultWith({ now: CHECKED_IN + 31n * DAY, balance: 0n }) });
    assert.deepEqual(buttonsOf(html).map((candidate) => [candidate.words, candidate.rests]), [[words('vault.claimAction'), true]]);
    assert.ok(wordsOf(html).includes(words('vault.claimEmpty')));
    assert.equal(filled(html, words('vault.claimAction')), false);
  });

  test(`${locale}: a wallet that is neither the owner nor the heir is told so, and gets nothing to press`, () => {
    const html = yourPart(locale, { address: STRANGER });
    assertSound(html, 'other wallet');
    assert.ok(wordsOf(html).includes(words('vault.partOtherTitle')));
    assert.ok(wordsOf(html).includes(words('vault.partOther')));
    assert.ok(!wordsOf(html).includes(words('vault.beforeNewVault')));
    assert.deepEqual(buttonsOf(html), []);
    assert.doesNotMatch(html, /<input\b/);
    // And nothing is drawn for it under the dial.
    assert.equal(mainPress(locale, { address: STRANGER }), '');
    assert.equal(mainPress(locale, { address: STRANGER, vault: vaultWith({ now: CHECKED_IN + 31n * DAY }) }), '');
  });

  test(`${locale}: the vault's card draws the wallet's press under the face of an open vault, and in no other state`, () => {
    const press = createElement('span', { 'data-the-press': '' }, 'the press');
    const card = (known) => draw(createElement(VaultCard, { known, locale, testMoneyContract: TEST_MONEY_CONTRACT, rereading: false, onReadAgain() {}, press }));
    const open = card({ kind: 'vault', vault: vaultWith(), stale: null });
    // Under the whole face: after the dial, the amount and the last fact, and before the note about the test network and "Read again".
    assert.ok(open.indexOf('role="progressbar"') < open.indexOf('data-the-press'));
    assert.ok(open.indexOf(shortAddress(HEIR)) < open.indexOf('data-the-press'));
    assert.ok(open.indexOf('data-the-press') < open.indexOf(words('vault.clearedNote')));
    assert.ok(open.indexOf('data-the-press') < open.indexOf(words('vault.readAgain')));
    assert.equal([...open.matchAll(/data-the-press/g)].length, 1);
    assert.ok(card({ kind: 'vault', vault: vaultWith(), stale: 'unreachable' }).includes('data-the-press'));
    for (const known of [
      { kind: 'not-published' },
      { kind: 'reading' },
      { kind: 'cleared' },
      { kind: 'problem', reason: 'unreachable' },
      { kind: 'vault', vault: vaultWith({ closed: true, taken: 250n * XLM, balance: 0n }), stale: null },
    ]) {
      assert.ok(!card(known).includes('data-the-press'), known.kind);
    }
    // With no press handed in, an open vault draws its dial and its facts as before.
    const plain = vaultCard(locale, { kind: 'vault', vault: vaultWith(), stale: null });
    assert.match(plain, /role="progressbar"/);
    assert.deepEqual(buttonsOf(plain).map((candidate) => candidate.words), [words('vault.readAgain')]);
  });

  test(`${locale}: the dial's centre says the time left short, in the size the page works out`, () => {
    assert.deepEqual(dialCentre({ kind: 'days', count: 18 }, locale), { figure: '18', words: words('vault.dialDays') });
    assert.deepEqual(dialCentre({ kind: 'hours', count: 5 }, locale), { figure: '5', words: words('vault.dialHours') });
    assert.deepEqual(dialCentre({ kind: 'hours', count: 1 }, locale), { figure: '1', words: words('vault.dialHourOne') });
    assert.deepEqual(dialCentre({ kind: 'under-an-hour' }, locale), { figure: null, words: words('vault.dialUnderHour') });
    assert.deepEqual(dialCentre({ kind: 'come' }, locale), { figure: null, words: words('vault.dialCome') });
    // The arc covers what has passed, and keeps a gap before the heir's mark until the whole period has passed.
    assert.deepEqual([0, 1, 40, 96, 97, 99, 100].map((passed) => arcDrawn(passed)), [0, 1, 40, 96, 96, 96, 100]);
    // Drawn: the last hours, the last hour, and a ring that only the track draws in the states with no reading.
    const hours = vaultCard(locale, { kind: 'vault', vault: vaultWith({ now: CHECKED_IN + 30n * DAY - 5n * 3_600n }), stale: null });
    assert.ok(wordsOf(hours).includes(`5 ${words('vault.dialHours')}`));
    assert.ok(wordsOf(hours).includes(words('vault.leftHours').replace('{count}', '5')));
    const last = vaultCard(locale, { kind: 'vault', vault: vaultWith({ now: CHECKED_IN + 30n * DAY - 1n }), stale: null });
    assert.ok(wordsOf(last).includes(words('vault.dialUnderHour')));
    for (const known of [{ kind: 'reading' }, { kind: 'cleared' }, { kind: 'problem', reason: 'unreachable' }]) {
      const still = vaultCard(locale, known);
      assert.doesNotMatch(still, /role="progressbar"|stroke-dasharray/, known.kind);
      assert.match(still, /class="vault-dial vault-dial-still"/, known.kind);
    }
  });
}

/* ------------------------------------------------------------------------ */
/* A button at work, and how a press ended                                  */
/* ------------------------------------------------------------------------ */

for (const locale of LANGUAGES) {
  const workingButton = (wait) => draw(createElement(WaitButton, { wait, locale, busy: wait !== null, className: 'vault-press' }, t('vault.hereAction', locale)));

  test(`${locale}: a button at work says each step, and only the step in the wallet says where the wallet is`, () => {
    const rest = workingButton(null);
    assert.deepEqual(buttonsOf(rest), [{ words: MESSAGES[locale]['vault.hereAction'], rests: false, kit: true }]);

    const preparing = workingButton({ stage: 'preparing', slow: false });
    assert.deepEqual(buttonsOf(preparing), [{ words: MESSAGES[locale]['wallet.stepPreparing'], rests: true, kit: true }]);
    assert.ok(!wordsOf(preparing).includes(MESSAGES[locale]['wallet.freighterOpening']));

    const approving = workingButton({ stage: 'approving', slow: false });
    assert.equal(buttonsOf(approving)[0].words, MESSAGES[locale]['wallet.stepApprove']);
    assert.ok(wordsOf(approving).includes(MESSAGES[locale]['wallet.freighterOpening']));
    assert.ok(wordsOf(workingButton({ stage: 'approving', slow: true })).includes(MESSAGES[locale]['wallet.freighterWhere']));

    const sending = workingButton({ stage: 'sending', slow: false });
    assert.equal(buttonsOf(sending)[0].words, MESSAGES[locale]['wallet.stepSending']);
    assert.ok(!wordsOf(sending).includes(MESSAGES[locale]['wallet.freighterOpening']));
  });

  test(`${locale}: a button whose lines are drawn apart draws none itself, and the lines drawn apart say the same`, () => {
    const slow = { stage: 'approving', slow: true };
    const apart = draw(createElement(WaitButton, { wait: slow, locale, busy: true, lines: 'apart' }, t('vault.hereAction', locale)));
    assert.equal(buttonsOf(apart)[0].words, MESSAGES[locale]['wallet.stepApprove']);
    assert.doesNotMatch(apart, /role="status"/);
    assert.ok(!wordsOf(apart).includes(MESSAGES[locale]['wallet.freighterOpening']));
    const lines = draw(createElement(WaitLines, { wait: slow, locale }));
    assert.match(lines, /^<div aria-atomic="false" class="vault-wait-lines" role="status">/);
    assert.ok(wordsOf(lines).includes(MESSAGES[locale]['wallet.freighterOpening']));
    assert.ok(wordsOf(lines).includes(MESSAGES[locale]['wallet.freighterWhere']));
    assert.doesNotMatch(lines, /<button/);
    // With nothing underway the place for the lines is on the page, and empty.
    assert.equal(draw(createElement(WaitLines, { wait: null, locale })), '<div aria-atomic="false" class="vault-wait-lines" role="status"></div>');
    // Under its button, as on the wallet card, they are the same lines.
    assert.ok(workingButton(slow).includes(lines));
  });

  test(`${locale}: a press that went through is a status with its words; a refusal is an alert in the refusal's own words`, () => {
    const done = draw(createElement(OutcomeLine, { locale, outcome: { ok: true, words: t('vault.hereDone', locale), hash: A_CHANGE } }));
    assert.match(done, new RegExp(`<p [^>]*role="status"[^>]*>${MESSAGES[locale]['vault.hereDone']}</p>`));
    // Outside Tellop's preview, a change on the network can be looked at on Stellar Expert.
    assert.match(done, new RegExp(`href="https://stellar\\.expert/explorer/testnet/tx/${A_CHANGE}"`));
    assert.ok(wordsOf(done).includes(MESSAGES[locale]['wallet.seeOnExplorer']));

    for (const code of [903, 904, 905, 906, 907, 908, 909, 10]) {
      const refusal = changeProblemWords({ reason: 'call-refused', code }, locale);
      const html = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words: refusal, hash: null } }));
      assert.match(html, /role="alert"/);
      assert.ok(wordsOf(html).includes(wordsOf(refusal)), `${code}`);
      assert.doesNotMatch(html, /stellar\.expert/);
    }
    assert.equal(draw(createElement(OutcomeLine, { locale, outcome: null })), '');
  });

  test(`${locale}: a link to Stellar Expert is drawn only for a change on the network, and never inside Tellop's preview`, () => {
    const place = `https://stellar.expert/explorer/testnet/tx/${A_CHANGE}`;
    assert.equal(changeLink(A_CHANGE, false), place);
    assert.equal(changeLink(A_CHANGE, true), null);
    assert.equal(changeLink(null, false), null);
    assert.equal(changeLink(null, true), null);
    // This file draws outside the preview, so the line carries the link for a change that has one.
    const html = draw(createElement(OutcomeLine, { locale, outcome: { ok: false, words: problemWords('still-pending', locale), hash: A_CHANGE } }));
    assert.ok(html.includes(`href="${place}"`));
  });
}
