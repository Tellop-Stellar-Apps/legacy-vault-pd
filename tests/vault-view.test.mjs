/**
 * What the vault's page decides and says (`app/vault-view.ts`,
 * `app/vault-words.ts`), with no page drawn and no network.
 *
 * Held here:
 *  - what the page knows before and after a reading: nothing is read before
 *    publishing, a vault that is not found is the cleared test network, and a
 *    later reading that fails keeps the last good one;
 *  - who the connected wallet is: the owner, the heir or neither;
 *  - the time rule, with the network's own clock: the heir's button works
 *    exactly from the last check-in plus the whole period, and only for a vault
 *    that holds something; each limit is tried exactly on it and one second on
 *    each side;
 *  - what a person typed: days from 7 to 365, an amount no larger than the
 *    wallet or the vault holds, each limit exactly on it and one past it;
 *  - every refusal number of the contract in its own words, in English and in
 *    Turkish, and every other reason in the kit's words;
 *  - the words themselves: every one the page looks up exists in both
 *    languages with the same blanks, and none of them is a word for how
 *    Stellar works inside.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

import { problemWords } from '../app/stellar-problems.ts';
import {
  EXAMPLE_VAULT,
  afterReading,
  heirTurn,
  mayBeWrongMoneyAddress,
  periodPassed,
  readDays,
  readPutIn,
  readTakeOut,
  roleOf,
  startOf,
  timeLeft,
} from '../app/vault-view.ts';
import {
  amountWords,
  changeProblemWords,
  daysProblemWords,
  daysWords,
  momentWords,
  timeLeftWords,
  vaultAmountProblemWords,
} from '../app/vault-words.ts';
import { formatDate, formatTime } from '../lib/format.js';
import { MESSAGES, t } from '../lib/i18n/index.js';
import { CHECK_IN_DAYS, heirMayTakeFrom } from '../lib/stellar/vault.ts';

import { CONTRACT_ID, FRIEND, WALLET, testAccount } from './fixtures/stellar/fake-network.mjs';

const LANGUAGES = ['en', 'tr'];
const OWNER = WALLET.publicKey();
const HEIR = FRIEND.publicKey();
const STRANGER = testAccount(4).publicKey();

const DAY = 86_400n;
const XLM = 10_000_000n;
/** A check-in at a round second, far from any edge of the clock. */
const CHECKED_IN = 1_800_000_000n;

/** A vault as the library hands it to the page; `over` changes what a check is about. */
function vaultWith(over = {}) {
  return {
    owner: OWNER,
    heir: HEIR,
    moneyContract: CONTRACT_ID,
    checkInDays: 7,
    lastCheckIn: CHECKED_IN,
    now: CHECKED_IN,
    balance: 250n * XLM,
    closed: false,
    taken: 0n,
    ...over,
  };
}

/* ------------------------------------------------------------------------ */
/* What the page knows                                                      */
/* ------------------------------------------------------------------------ */

test('nothing is read before publishing, and a published vault starts as "reading"', () => {
  assert.deepEqual(startOf(null), { kind: 'not-published' });
  assert.deepEqual(startOf(CONTRACT_ID), { kind: 'reading' });
});

test('a good reading is the vault; a vault that is not found is the cleared test network', () => {
  const vault = vaultWith();
  assert.deepEqual(afterReading({ kind: 'reading' }, { ok: true, vault }), { kind: 'vault', vault, stale: null });
  assert.deepEqual(afterReading({ kind: 'reading' }, { ok: false, reason: 'contract-not-found' }), { kind: 'cleared' });
  // Cleared wins over an earlier good reading too: that vault is gone.
  assert.deepEqual(afterReading({ kind: 'vault', vault, stale: null }, { ok: false, reason: 'contract-not-found' }), { kind: 'cleared' });
});

test('a first reading that fails is a problem; a later one keeps the last good vault and says why it may be old', () => {
  const vault = vaultWith();
  assert.deepEqual(afterReading({ kind: 'reading' }, { ok: false, reason: 'unreachable' }), { kind: 'problem', reason: 'unreachable' });
  assert.deepEqual(afterReading({ kind: 'problem', reason: 'busy' }, { ok: false, reason: 'unreachable' }), { kind: 'problem', reason: 'unreachable' });
  const stale = afterReading({ kind: 'vault', vault, stale: null }, { ok: false, reason: 'busy' });
  assert.deepEqual(stale, { kind: 'vault', vault, stale: 'busy' });
  // The next good reading clears the mark, and shows the new vault.
  const newer = vaultWith({ balance: 1n });
  assert.deepEqual(afterReading(stale, { ok: true, vault: newer }), { kind: 'vault', vault: newer, stale: null });
});

test('the hint about a wrong test XLM address is kept for the failures such an address can cause', () => {
  // The vault asks the test XLM address what it holds; with a wrong address there, the reading fails in one of these ways.
  for (const reason of ['call-refused', 'no-such-call', 'unexpected-answer']) assert.equal(mayBeWrongMoneyAddress(reason), true, reason);
  // Waiting mends these, and these are about the vault's own address: the hint would mislead.
  for (const reason of ['unreachable', 'busy', 'not-a-contract-address', 'invalid-value']) assert.equal(mayBeWrongMoneyAddress(reason), false, reason);
  // A vault that is not found never comes here: it is the cleared test network, whose card carries its own hint.
  assert.deepEqual(afterReading({ kind: 'reading' }, { ok: false, reason: 'contract-not-found' }), { kind: 'cleared' });
  assert.equal(mayBeWrongMoneyAddress('contract-not-found'), false);
  // A reading never answers that a record is archived, so the hint is not promised for it.
  assert.equal(mayBeWrongMoneyAddress('contract-archived'), false);
});

test('the connected wallet is the owner, the heir or neither', () => {
  const vault = vaultWith();
  assert.equal(roleOf(vault, OWNER), 'owner');
  assert.equal(roleOf(vault, HEIR), 'heir');
  assert.equal(roleOf(vault, STRANGER), 'other');
});

/* ------------------------------------------------------------------------ */
/* The time rule                                                            */
/* ------------------------------------------------------------------------ */

test('the heir’s button works exactly from the last check-in plus the whole period: one second before, on it, one after', () => {
  const from = CHECKED_IN + 7n * DAY;
  assert.equal(heirMayTakeFrom(vaultWith()), from);
  assert.deepEqual(heirTurn(vaultWith({ now: from - 1n })), { kind: 'too-early', from });
  assert.deepEqual(heirTurn(vaultWith({ now: from })), { kind: 'ready' });
  assert.deepEqual(heirTurn(vaultWith({ now: from + 1n })), { kind: 'ready' });
  // A longer period moves the moment with it.
  assert.deepEqual(heirTurn(vaultWith({ checkInDays: 8, now: from })), { kind: 'too-early', from: from + DAY });
});

test('an empty vault cannot be taken: the button rests when the time has come, and "too early" is said first', () => {
  const from = CHECKED_IN + 7n * DAY;
  assert.deepEqual(heirTurn(vaultWith({ now: from, balance: 0n })), { kind: 'empty' });
  assert.deepEqual(heirTurn(vaultWith({ now: from, balance: 1n })), { kind: 'ready' });
  assert.deepEqual(heirTurn(vaultWith({ now: from - 1n, balance: 0n })), { kind: 'too-early', from });
});

test('the time left is said in whole days from two days up, in whole hours below that, each limit exactly on it', () => {
  const from = CHECKED_IN + 7n * DAY;
  const left = (seconds) => timeLeft(vaultWith({ now: from - seconds }));
  assert.deepEqual(left(-1n), { kind: 'come' });
  assert.deepEqual(left(0n), { kind: 'come' });
  assert.deepEqual(left(1n), { kind: 'under-an-hour' });
  assert.deepEqual(left(3_599n), { kind: 'under-an-hour' });
  assert.deepEqual(left(3_600n), { kind: 'hours', count: 1 });
  assert.deepEqual(left(7_199n), { kind: 'hours', count: 1 });
  assert.deepEqual(left(7_200n), { kind: 'hours', count: 2 });
  assert.deepEqual(left(2n * DAY - 1n), { kind: 'hours', count: 47 });
  assert.deepEqual(left(2n * DAY), { kind: 'days', count: 2 });
  assert.deepEqual(left(2n * DAY + 1n), { kind: 'days', count: 2 });
  assert.deepEqual(left(7n * DAY), { kind: 'days', count: 7 });
});

test('the bar shows how much of the period has passed, as a whole number from 0 to 100', () => {
  const whole = 7n * DAY;
  const passed = (seconds) => periodPassed(vaultWith({ now: CHECKED_IN + seconds }));
  assert.equal(passed(-1n), 0);
  assert.equal(passed(0n), 0);
  // One hundredth of seven days is 6,048 seconds.
  assert.equal(passed(6_047n), 0);
  assert.equal(passed(6_048n), 1);
  assert.equal(passed(6_049n), 1);
  assert.equal(passed(whole / 2n), 50);
  assert.equal(passed(whole - 1n), 99);
  assert.equal(passed(whole), 100);
  assert.equal(passed(whole + 1n), 100);
  assert.equal(passed(whole * 40n), 100);
});

test('the example vault rests the heir’s button: 12 of its 30 days have passed, 18 are left', () => {
  assert.equal(heirTurn(EXAMPLE_VAULT).kind, 'too-early');
  assert.deepEqual(timeLeft(EXAMPLE_VAULT), { kind: 'days', count: 18 });
  assert.equal(periodPassed(EXAMPLE_VAULT), 40);
  assert.equal(EXAMPLE_VAULT.balance, 250n * XLM);
});

/* ------------------------------------------------------------------------ */
/* What a person typed                                                      */
/* ------------------------------------------------------------------------ */

test('typed days are a whole number from 7 to 365, each limit exactly on it and one on each side', () => {
  assert.deepEqual(CHECK_IN_DAYS, { least: 7, most: 365 });
  assert.deepEqual(readDays('6'), { ok: false, problem: 'out-of-range' });
  assert.deepEqual(readDays('7'), { ok: true, days: 7 });
  assert.deepEqual(readDays('8'), { ok: true, days: 8 });
  assert.deepEqual(readDays('364'), { ok: true, days: 364 });
  assert.deepEqual(readDays('365'), { ok: true, days: 365 });
  assert.deepEqual(readDays('366'), { ok: false, problem: 'out-of-range' });
  assert.deepEqual(readDays('0'), { ok: false, problem: 'out-of-range' });
  assert.deepEqual(readDays('1000'), { ok: false, problem: 'out-of-range' });
  assert.deepEqual(readDays('99999999999999999999999'), { ok: false, problem: 'out-of-range' });
});

test('typed days are digits only; spaces around them and zeros in front are forgiven', () => {
  assert.deepEqual(readDays(''), { ok: false, problem: 'empty' });
  assert.deepEqual(readDays('   '), { ok: false, problem: 'empty' });
  assert.deepEqual(readDays(' 30 '), { ok: true, days: 30 });
  assert.deepEqual(readDays('007'), { ok: true, days: 7 });
  assert.deepEqual(readDays('0366'), { ok: false, problem: 'out-of-range' });
  for (const typed of ['7.5', '7,5', '-7', '+7', 'seven', '1e2', '3 0', '٣٠']) {
    assert.deepEqual(readDays(typed), { ok: false, problem: 'not-whole' }, typed);
  }
});

test('an amount to put in is at most what the wallet holds: exactly that much, and one unit on each side', () => {
  const wallet = 100n * XLM;
  assert.deepEqual(readPutIn('99.9999999', 'en', wallet), { ok: true, stroops: wallet - 1n });
  assert.deepEqual(readPutIn('100', 'en', wallet), { ok: true, stroops: wallet });
  assert.deepEqual(readPutIn('100.0000001', 'en', wallet), { ok: false, problem: 'more-than-wallet' });
  // While the wallet's test XLM is not known, only the contract can say.
  assert.deepEqual(readPutIn('100.0000001', 'en', null), { ok: true, stroops: wallet + 1n });
});

test('an amount to take out is at most what the vault holds: exactly that much, and one unit on each side', () => {
  const vault = 5n * XLM;
  assert.deepEqual(readTakeOut('4.9999999', 'en', vault), { ok: true, stroops: vault - 1n });
  assert.deepEqual(readTakeOut('5', 'en', vault), { ok: true, stroops: vault });
  assert.deepEqual(readTakeOut('5.0000001', 'en', vault), { ok: false, problem: 'more-than-vault' });
  assert.deepEqual(readTakeOut('0.0000001', 'en', 0n), { ok: false, problem: 'more-than-vault' });
});

test('a typed amount is read the reader’s own way, and the kit’s amount problems come through', () => {
  assert.deepEqual(readPutIn('12,5', 'tr', null), { ok: true, stroops: 125_000_000n });
  assert.deepEqual(readPutIn('12.5', 'en', null), { ok: true, stroops: 125_000_000n });
  assert.deepEqual(readPutIn('', 'en', null), { ok: false, problem: 'empty' });
  assert.deepEqual(readPutIn('0', 'en', null), { ok: false, problem: 'not-positive' });
  assert.deepEqual(readPutIn('-3', 'en', null), { ok: false, problem: 'not-positive' });
  assert.deepEqual(readPutIn('ten', 'en', null), { ok: false, problem: 'not-a-number' });
  assert.deepEqual(readPutIn('1,000', 'en', null), { ok: false, problem: 'thousands' });
  assert.deepEqual(readTakeOut('1.000', 'tr', 5n * XLM), { ok: false, problem: 'thousands' });
  assert.deepEqual(readTakeOut('1.12345678', 'en', 5n * XLM), { ok: false, problem: 'too-many-decimals' });
});

/* ------------------------------------------------------------------------ */
/* Words                                                                    */
/* ------------------------------------------------------------------------ */

test('amounts read as test XLM in the reader’s own number style, and days as days', () => {
  assert.equal(amountWords(125_000_000n, 'en'), '12.5 test XLM');
  assert.equal(amountWords(125_000_000n, 'tr'), '12,5 test XLM');
  assert.equal(amountWords(12_345n * XLM + 1n, 'en'), '12,345.0000001 test XLM');
  assert.equal(amountWords(12_345n * XLM + 1n, 'tr'), '12.345,0000001 test XLM');
  assert.equal(amountWords(0n, 'en'), '0 test XLM');
  assert.equal(daysWords(30, 'en'), '30 days');
  assert.equal(daysWords(30, 'tr'), '30 gün');
});

test('a moment is a day and a time of day; a time no calendar holds is said in words, never thrown', () => {
  const moment = new Date(Number(CHECKED_IN) * 1000);
  for (const locale of LANGUAGES) {
    const words = momentWords(CHECKED_IN, locale);
    assert.ok(words.includes(formatDate(moment, locale)), words);
    assert.ok(words.includes(formatTime(moment, locale)), words);
    assert.equal(momentWords(8_640_000_000_001n, locale), t('vault.momentUnknown', locale));
    assert.equal(momentWords(-1n, locale), t('vault.momentUnknown', locale));
    assert.notEqual(momentWords(8_640_000_000_000n, locale), t('vault.momentUnknown', locale));
    assert.notEqual(momentWords(0n, locale), t('vault.momentUnknown', locale));
  }
  assert.notEqual(momentWords(CHECKED_IN, 'en'), momentWords(CHECKED_IN, 'tr'));
});

test('the time left is said in each language, and one hour is said as one', () => {
  assert.equal(timeLeftWords({ kind: 'days', count: 18 }, 'en'), '18 days left before the heir can take it');
  assert.equal(timeLeftWords({ kind: 'days', count: 18 }, 'tr'), 'Mirasçının alabilmesine 18 gün kaldı');
  assert.equal(timeLeftWords({ kind: 'hours', count: 47 }, 'en'), '47 hours left before the heir can take it');
  assert.equal(timeLeftWords({ kind: 'hours', count: 1 }, 'en'), '1 hour left before the heir can take it');
  assert.equal(timeLeftWords({ kind: 'hours', count: 1 }, 'tr'), 'Mirasçının alabilmesine 1 saat kaldı');
  for (const locale of LANGUAGES) {
    assert.equal(timeLeftWords({ kind: 'under-an-hour' }, locale), MESSAGES[locale]['vault.leftUnderHour']);
    assert.equal(timeLeftWords({ kind: 'come' }, locale), MESSAGES[locale]['vault.timeHasCome']);
  }
});

/** Each refusal number the contract gives, with the message it must read as. 10 is the test money's own number. */
const REFUSALS = [
  [900, 'vault.refusedOwnerIsHeir'],
  [901, 'vault.refusedDays'],
  [902, 'vault.refusedSelf'],
  [903, 'vault.refusedAmount'],
  [904, 'vault.refusedWalletShort'],
  [905, 'vault.refusedVaultShort'],
  [906, 'vault.refusedTooEarly'],
  [907, 'vault.refusedNothing'],
  [908, 'vault.refusedClosed'],
  [909, 'vault.refusedMoneyAsWallet'],
  [10, 'vault.refusedWalletShort'],
];

test('each refusal number of the contract has its own words, in English and in Turkish', () => {
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    const said = new Map();
    for (const [code, key] of REFUSALS) {
      const words = changeProblemWords({ reason: 'call-refused', code }, locale);
      const written = MESSAGES[locale][key].replace('{least}', '7').replace('{most}', '365');
      assert.equal(words, written, `${locale} ${code}`);
      assert.notEqual(words, general, `${locale} ${code} reads as the general refusal`);
      assert.doesNotMatch(words, /[{}]/, `${locale} ${code} left a blank unfilled`);
      said.set(key, words);
    }
    // Ten names, ten different sentences: 904 and 10 share one name.
    assert.equal(said.size, 10);
    assert.equal(new Set(said.values()).size, 10, `${locale}: two refusals read the same`);
  }
  assert.match(changeProblemWords({ reason: 'call-refused', code: 901 }, 'en'), /from 7 to 365 days/);
  assert.match(changeProblemWords({ reason: 'call-refused', code: 901 }, 'tr'), /7 ile 365 gün/);
});

test('a number the contract does not give, and every other reason, reads in the kit’s own words', () => {
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    assert.equal(changeProblemWords({ reason: 'call-refused', code: 910 }, locale), general);
    assert.equal(changeProblemWords({ reason: 'call-refused', code: 899 }, locale), general);
    assert.equal(changeProblemWords({ reason: 'call-refused' }, locale), general);
    // A number is only a refusal's number when the contract refused.
    assert.equal(changeProblemWords({ reason: 'unreachable', code: 906 }, locale), problemWords('unreachable', locale));
    for (const reason of ['declined', 'not-funded', 'wrong-account', 'still-pending', 'needs-another-signature', 'contract-archived', 'contract-not-found']) {
      assert.equal(changeProblemWords({ reason }, locale), problemWords(reason, locale), `${locale} ${reason}`);
    }
  }
});

test('every problem with a typed value has its own words, and "too much" says how much there is', () => {
  for (const locale of LANGUAGES) {
    const holds = amountWords(5n * XLM, locale);
    assert.ok(vaultAmountProblemWords('more-than-wallet', locale, 5n * XLM).includes(holds));
    assert.ok(vaultAmountProblemWords('more-than-vault', locale, 5n * XLM).includes(holds));
    assert.notEqual(vaultAmountProblemWords('more-than-wallet', locale, 5n * XLM), vaultAmountProblemWords('more-than-vault', locale, 5n * XLM));
    assert.equal(vaultAmountProblemWords('empty', locale, 0n), MESSAGES[locale]['wallet.amountEmpty']);
    assert.equal(vaultAmountProblemWords('thousands', locale, 0n), MESSAGES[locale]['wallet.amountFormat']);
    const days = ['empty', 'not-whole', 'out-of-range'].map((problem) => daysProblemWords(problem, locale));
    assert.equal(new Set(days).size, 3);
    for (const words of days) assert.doesNotMatch(words, /[{}]|^vault\./, words);
    assert.match(daysProblemWords('out-of-range', locale), /7.*365/);
  }
});

/* ------------------------------------------------------------------------ */
/* The words themselves                                                     */
/* ------------------------------------------------------------------------ */

/** The app's own files that draw the page or choose its words. */
const PAGE_FILES = readdirSync(new URL('../app/', import.meta.url))
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => `app/${name}`);

/** Every message key written out in the page's files. */
function keysWrittenOut() {
  const keys = new Set();
  for (const file of PAGE_FILES) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const match of source.matchAll(/'((?:app|vault|wallet|stellar|error)\.[A-Za-z0-9]+)'/g)) keys.add(match[1]);
  }
  return keys;
}

const blanksIn = (words) => [...words.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test('every word the page looks up exists in both languages, with the same blanks', () => {
  const keys = keysWrittenOut();
  assert.ok(keys.size > 80, `only ${keys.size} keys were found, so the search is broken`);
  for (const key of keys) {
    assert.equal(typeof MESSAGES.en[key], 'string', `English has no words for ${key}`);
    assert.equal(typeof MESSAGES.tr[key], 'string', `Turkish has no words for ${key}`);
    assert.deepEqual(blanksIn(MESSAGES.tr[key]), blanksIn(MESSAGES.en[key]), key);
  }
});

test('every word of the vault is used by the page, and is said in Turkish, not left in English', () => {
  const keys = keysWrittenOut();
  const own = Object.keys(MESSAGES.en).filter((key) => key.startsWith('vault.'));
  assert.ok(own.length > 60);
  for (const key of own) {
    assert.ok(keys.has(key), `no file looks up ${key}`);
    assert.notEqual(MESSAGES.tr[key], MESSAGES.en[key], `${key} is the same in both languages`);
  }
  assert.equal(MESSAGES.en['app.title'], 'Legacy Vault');
  assert.equal(MESSAGES.tr['app.title'], 'Miras Kasası');
});

test('where the English says "from that moment" or "from now", the Turkish says the same, never "already"', () => {
  // The heir's waiting line names a moment still ahead: "starting now" beside it would contradict it.
  assert.match(MESSAGES.tr['vault.claimTooEarly'], /en erken şu zaman alabilirsin: \{moment\}/);
  assert.doesNotMatch(MESSAGES.tr['vault.claimTooEarly'], /şu andan itibaren|şimdi/);
  // "şimdiden" means "already, ahead of time", not "from now".
  for (const key of ['vault.daysHint', 'vault.daysDone', 'vault.hereDone']) assert.doesNotMatch(MESSAGES.tr[key], /şimdiden/, key);
  assert.match(MESSAGES.tr['vault.daysHint'], /andan itibaren/);
  assert.match(MESSAGES.tr['vault.daysDone'], /şu andan itibaren/);
  // A wallet's reserve is an amount that must stay, not a spare.
  for (const key of ['vault.putInHint', 'vault.refusedWalletShort']) assert.doesNotMatch(MESSAGES.tr[key], /yedek/, key);
});

test('the words say that everything is taken out before a new vault is published', () => {
  // A vault published again is a new vault at a new address: the page then shows only that one.
  assert.match(MESSAGES.en['vault.how4'], /take everything out of the present vault/);
  assert.match(MESSAGES.en['vault.beforeNewVault'], /take everything out here/);
  assert.match(MESSAGES.tr['vault.how4'], /bu kasadaki her şeyi geri al/);
  assert.match(MESSAGES.tr['vault.beforeNewVault'], /her şeyi buradan geri al/);
});

test('the start page’s words that no file uses any more are gone from every language', () => {
  const gone = ['wallet.introStart', 'wallet.sendTitle', 'wallet.sendTo', 'wallet.sendToHint', 'wallet.sendAction', 'wallet.sent', 'notes.headingYours', 'notes.empty', 'notes.older'];
  for (const [locale, words] of Object.entries(MESSAGES)) {
    for (const key of gone) assert.equal(Object.hasOwn(words, key), false, `${locale} still has ${key}`);
    // No other language keeps the kit's "Your new app" as this app's name.
    if (!LANGUAGES.includes(locale)) assert.equal(t('app.title', locale), 'Legacy Vault', locale);
  }
});

/**
 * Words the vault never uses for a reader: how Stellar works inside, a real
 * currency for the app's own money, the main network, and anything that says
 * someone looked the contract over.
 */
const NEVER = [
  /transaction/i, /\bhash/i, /\bxdr\b/i, /soroban/i, /stroop/i, /lumen/i, /\bwasm\b/i, /keypair/i, /horizon/i, /friendbot/i,
  /smart contract/i, /\btokens?\b/i, /\bjeton/i, /main ?net/i, /main network/i, /ana ağ/i,
  /audit/i, /review/i, /verified/i, /approved/i, /\bsafe\b/i, /secure/i, /checked by/i, /denetle/i, /incelen/i, /onayl/i, /güvenli/i,
  /[$€£₺]/, /\b(?:USD|EUR|TRY|TL)\b/, /\b(?:dollars?|euros?|lira)\b/i, /\bsatır/i,
];

test('the vault’s words say nothing of how Stellar works inside, of real money, or of anyone looking the contract over', () => {
  const found = [];
  for (const locale of LANGUAGES) {
    for (const [key, words] of Object.entries(MESSAGES[locale])) {
      if (!key.startsWith('vault.') && key !== 'app.title' && key !== 'app.tagline') continue;
      for (const never of NEVER) if (never.test(words)) found.push(`${locale} ${key}: ${never}`);
    }
  }
  assert.deepEqual(found, []);
  // The search does find such a word when one is there.
  assert.ok(NEVER.some((never) => never.test('Your transaction was sent.')));
  assert.ok(NEVER.some((never) => never.test('Bu sözleşme denetlendi.')));
});
