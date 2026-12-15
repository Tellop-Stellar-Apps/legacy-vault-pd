/**
 * What each press on the vault's page does (`app/vault-changes.ts`), with the
 * library's five changes replaced by stand-ins that write down what they were
 * handed. No page is drawn and nothing reaches the network.
 *
 * Held here:
 *  - each press hands the library its own change, for this vault and this
 *    wallet, with the typed amount in whole units and the typed days as a number;
 *  - a typed value that cannot be used never reaches the library, and comes
 *    back as words;
 *  - a change that went through reads as its own success line, in English and
 *    in Turkish; a refusal reads in the refusal's own words, and keeps its
 *    reference only when the library gave one;
 *  - a button's run shows each step in order, holds the page busy for the
 *    whole run, and tells the page to read the vault again once, only after a
 *    success.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { problemWords } from '../app/stellar-problems.ts';
import { carryOut, claimChange, hereChange, outcomeOf, periodChange, putInChange, takeOutChange } from '../app/vault-changes.ts';
import { amountWords, changeProblemWords } from '../app/vault-words.ts';
import { watchChanges } from '../app/wallet-wait.ts';
import { MESSAGES } from '../lib/i18n/index.js';

import { CONTRACT_ID, FRIEND, WALLET } from './fixtures/stellar/fake-network.mjs';

const LANGUAGES = ['en', 'tr'];
const OWNER = WALLET.publicKey();
const HEIR = FRIEND.publicKey();
const XLM = 10_000_000n;
const A_CHANGE = 'cd'.repeat(32);

/** Stand-ins for the library's five changes: each writes down what it was handed and answers `answer`. */
function standIns(answer = { ok: true, hash: A_CHANGE }) {
  const seen = [];
  const call = (name) => async (contractId, wallet, ...rest) => {
    const onStage = rest.pop();
    seen.push([name, contractId, wallet, ...rest]);
    for (const stage of ['preparing', 'approving', 'sending']) onStage(stage);
    return answer;
  };
  return { seen, calls: { deposit: call('deposit'), withdraw: call('withdraw'), checkIn: call('checkIn'), setDays: call('setDays'), claim: call('claim') } };
}

const where = (locale, wallet = OWNER) => ({ contractId: CONTRACT_ID, wallet, locale });

/** Sends a change that is ready, and gives back the steps it reported. */
async function send(ready) {
  const stages = [];
  const change = await ready.send((stage) => stages.push(stage));
  return { change, stages };
}

test('each press hands the library its own change, for this vault and this wallet', async () => {
  const { seen, calls } = standIns();

  assert.deepEqual((await send(hereChange(where('en'), calls))).stages, ['preparing', 'approving', 'sending']);
  await send(putInChange('12.5', { ...where('en'), walletStroops: 100n * XLM }, calls));
  await send(takeOutChange('2', { ...where('en'), vaultStroops: 5n * XLM }, calls));
  await send(periodChange('30', where('en'), calls));
  await send(claimChange({ ...where('en', HEIR), holds: 250n * XLM }, calls));

  assert.deepEqual(seen, [
    ['checkIn', CONTRACT_ID, OWNER],
    ['deposit', CONTRACT_ID, OWNER, 125_000_000n],
    // What was typed, not everything the vault holds.
    ['withdraw', CONTRACT_ID, OWNER, 2n * XLM],
    ['setDays', CONTRACT_ID, OWNER, 30],
    ['claim', CONTRACT_ID, HEIR],
  ]);
});

test('an amount typed the Turkish way reaches the library as the same whole units', async () => {
  const { seen, calls } = standIns();
  await send(putInChange('12,5', { ...where('tr'), walletStroops: null }, calls));
  await send(takeOutChange('0,0000001', { ...where('tr'), vaultStroops: 1n }, calls));
  assert.deepEqual(seen, [
    ['deposit', CONTRACT_ID, OWNER, 125_000_000n],
    ['withdraw', CONTRACT_ID, OWNER, 1n],
  ]);
});

test('a typed value that cannot be used never reaches the library, and comes back as words', () => {
  for (const locale of LANGUAGES) {
    const { seen, calls } = standIns();
    const refused = [
      [putInChange('', { ...where(locale), walletStroops: null }, calls), MESSAGES[locale]['wallet.amountEmpty']],
      [putInChange('101', { ...where(locale), walletStroops: 100n * XLM }, calls), MESSAGES[locale]['vault.moreThanWallet'].replace('{amount}', amountWords(100n * XLM, locale))],
      [takeOutChange('6', { ...where(locale), vaultStroops: 5n * XLM }, calls), MESSAGES[locale]['vault.moreThanVault'].replace('{amount}', amountWords(5n * XLM, locale))],
      [takeOutChange('abc', { ...where(locale), vaultStroops: 5n * XLM }, calls), MESSAGES[locale]['wallet.amountFormat']],
      [periodChange('', where(locale), calls), MESSAGES[locale]['vault.daysEmpty']],
      [periodChange('7.5', where(locale), calls), MESSAGES[locale]['vault.daysWhole']],
      [periodChange('6', where(locale), calls), MESSAGES[locale]['vault.daysRange'].replace('{least}', '7').replace('{most}', '365')],
      [periodChange('366', where(locale), calls), MESSAGES[locale]['vault.daysRange'].replace('{least}', '7').replace('{most}', '365')],
    ];
    for (const [checked, words] of refused) assert.deepEqual(checked, { ok: false, words });
    assert.deepEqual(seen, []);
  }
});

test('a change that went through reads as its own success line, in English and in Turkish', () => {
  const { calls } = standIns();
  const lines = (locale) => [
    hereChange(where(locale), calls).done,
    putInChange(locale === 'tr' ? '12,5' : '12.5', { ...where(locale), walletStroops: null }, calls).done,
    takeOutChange('5', { ...where(locale), vaultStroops: 5n * XLM }, calls).done,
    periodChange('30', where(locale), calls).done,
    claimChange({ ...where(locale, HEIR), holds: 250n * XLM }, calls).done,
  ];
  assert.deepEqual(lines('en'), [
    'You checked in. The check-in period starts again from now.',
    'You put 12.5 test XLM into the vault.',
    'You took 5 test XLM out of the vault.',
    'The check-in period is now 30 days, counted from now.',
    'You took 250 test XLM. The vault is now closed.',
  ]);
  assert.deepEqual(lines('tr'), [
    '“Buradayım” dedin. Bekleme süresi şimdi baştan başladı.',
    'Kasaya 12,5 test XLM koydun.',
    'Kasadan 5 test XLM aldın.',
    'Bekleme süresi artık 30 gün; şu andan itibaren sayılıyor.',
    '250 test XLM aldın. Kasa artık kapalı.',
  ]);
});

test('how a change ended is said in words: its success line, the refusal’s own words, or the kit’s words', () => {
  for (const locale of LANGUAGES) {
    assert.deepEqual(outcomeOf({ ok: true, hash: A_CHANGE }, 'Done.', locale), { ok: true, words: 'Done.', hash: A_CHANGE });
    // Refused before anything was signed: nothing is on the network, so there is nothing to link to.
    assert.deepEqual(outcomeOf({ ok: false, reason: 'call-refused', code: 905, hash: null }, 'Done.', locale), {
      ok: false,
      words: changeProblemWords({ reason: 'call-refused', code: 905 }, locale),
      hash: null,
    });
    // Refused on the network, or still on its way: the reference is kept.
    assert.deepEqual(outcomeOf({ ok: false, reason: 'call-refused', code: 906, hash: A_CHANGE }, 'Done.', locale), {
      ok: false,
      words: MESSAGES[locale]['vault.refusedTooEarly'],
      hash: A_CHANGE,
    });
    assert.deepEqual(outcomeOf({ ok: false, reason: 'still-pending', hash: A_CHANGE }, 'Done.', locale), {
      ok: false,
      words: problemWords('still-pending', locale),
      hash: A_CHANGE,
    });
    assert.deepEqual(outcomeOf({ ok: false, reason: 'declined', hash: null }, 'Done.', locale), { ok: false, words: problemWords('declined', locale), hash: null });
  }
});

/** A button's wait as the page holds it, with everything it showed written down. */
function button() {
  const shown = [];
  const busy = [];
  const watch = watchChanges((wait) => shown.push(wait === null ? null : wait.stage));
  watch.start();
  return { shown, busy, run: watch.run, onBusy: (value) => busy.push(value), stop: watch.stop };
}

test('a run shows each step in order, holds the page busy throughout, and asks for one new reading after a success', async () => {
  const { calls } = standIns();
  const held = button();
  let readAgain = 0;
  const outcome = await carryOut(hereChange(where('en'), calls), 'en', held.run, held.onBusy, () => {
    readAgain += 1;
    // The run has ended by the time the page is told: the button is back at rest before the new reading starts.
    assert.deepEqual(held.busy, [true, false]);
    assert.equal(held.shown.at(-1), null);
  });
  held.stop();
  assert.deepEqual(outcome, { ok: true, words: MESSAGES.en['vault.hereDone'], hash: A_CHANGE });
  assert.deepEqual(held.shown, ['preparing', 'approving', 'sending', null]);
  assert.deepEqual(held.busy, [true, false]);
  assert.equal(readAgain, 1);
});

test('a change that did not go through asks for no new reading, and the button comes back to rest', async () => {
  for (const answer of [
    { ok: false, reason: 'call-refused', code: 906, hash: null },
    { ok: false, reason: 'declined', hash: null },
    { ok: false, reason: 'still-pending', hash: A_CHANGE },
  ]) {
    const { calls } = standIns(answer);
    const held = button();
    let readAgain = 0;
    const outcome = await carryOut(claimChange({ ...where('tr', HEIR), holds: 1n }, calls), 'tr', held.run, held.onBusy, () => {
      readAgain += 1;
    });
    held.stop();
    assert.equal(outcome.ok, false);
    assert.equal(outcome.words, changeProblemWords(answer, 'tr'));
    assert.equal(outcome.hash, answer.hash);
    assert.equal(held.shown.at(-1), null);
    assert.deepEqual(held.busy, [true, false]);
    assert.equal(readAgain, 0, answer.reason);
  }
});
