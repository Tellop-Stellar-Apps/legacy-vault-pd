/**
 * The vault's facts and refusals as words, in the reader's language.
 *
 * Each message key is written out one by one rather than built from a name, so
 * Tellop's word checks, which look for message keys written in the code, can
 * see every one of them. Pure, with no network: the page and the checks in
 * `tests/` call the same code.
 */

import { formatDate, formatDecimal, formatTime } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { formatTestMoney } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';
import { CHECK_IN_DAYS, vaultRefusal } from '../lib/stellar/vault.ts';
import type { VaultRefusal } from '../lib/stellar/vault.ts';

import { amountProblemWords } from './amount-text.ts';
import { problemWords } from './stellar-problems.ts';
import type { DaysProblem, TimeLeft, VaultAmountProblem } from './vault-view.ts';

/** An amount in stroops as words: "12.5 test XLM", "12,5 test XLM". */
export function amountWords(stroops: bigint, locale: Locale): string {
  return t('stellar.testMoney', locale, { amount: formatDecimal(formatTestMoney(stroops), locale) });
}

/**
 * The same amount in three parts: its figure ("12.5") and the words the
 * language puts before and after it (" test XLM"), so a page can set the
 * figure larger than its unit. Joined in this order, they are `amountWords`.
 */
export function amountParts(stroops: bigint, locale: Locale): { readonly before: string; readonly figure: string; readonly after: string } {
  const figure = formatDecimal(formatTestMoney(stroops), locale);
  const whole = amountWords(stroops, locale);
  const at = whole.indexOf(figure);
  if (at < 0) return { before: '', figure: whole, after: '' };
  return { before: whole.slice(0, at), figure, after: whole.slice(at + figure.length) };
}

/** What an amount counts, said alone beside a field: the words the language puts around the figure, "test XLM". */
export function amountUnit(locale: Locale): string {
  return t('stellar.testMoney', locale, { amount: '' }).trim();
}

/** A number of days as words: "30 days", "30 gün". */
export function daysWords(days: number, locale: Locale): string {
  return t('vault.days', locale, { count: String(days) });
}

/** What a number of days counts, said alone beside a field: "days", "gün". */
export function daysUnit(locale: Locale): string {
  return t('vault.days', locale, { count: '' }).trim();
}

/** The latest second a `Date` can hold: a time past it has no day to show. */
const LATEST_SECOND = BigInt(8_640_000_000_000);

/** A moment on the network's clock, in seconds, as a day and a time of day where the reader is. */
export function momentWords(seconds: bigint, locale: Locale): string {
  if (seconds < BigInt(0) || seconds > LATEST_SECOND) return t('vault.momentUnknown', locale);
  const moment = new Date(Number(seconds) * 1000);
  return t('vault.moment', locale, { date: formatDate(moment, locale), time: formatTime(moment, locale) });
}

/** How long the heir still waits, in words. */
export function timeLeftWords(left: TimeLeft, locale: Locale): string {
  switch (left.kind) {
    case 'come':
      return t('vault.timeHasCome', locale);
    case 'days':
      return t('vault.leftDays', locale, { count: String(left.count) });
    case 'hours':
      return left.count === 1 ? t('vault.leftHourOne', locale) : t('vault.leftHours', locale, { count: String(left.count) });
    case 'under-an-hour':
      return t('vault.leftUnderHour', locale);
  }
}

/** The message key for each refusal the contract names. The test money's own number 10 shares 904's name, and so its words. */
const REFUSAL_MESSAGE_KEYS: Readonly<Record<VaultRefusal, string>> = Object.freeze({
  'owner-is-heir': 'vault.refusedOwnerIsHeir',
  'days-out-of-range': 'vault.refusedDays',
  'value-is-the-vault': 'vault.refusedSelf',
  'amount-not-positive': 'vault.refusedAmount',
  'owner-has-too-little': 'vault.refusedWalletShort',
  'not-enough-in-vault': 'vault.refusedVaultShort',
  'too-early': 'vault.refusedTooEarly',
  'nothing-to-take': 'vault.refusedNothing',
  'vault-closed': 'vault.refusedClosed',
  'wallet-is-the-money': 'vault.refusedMoneyAsWallet',
} satisfies Record<VaultRefusal, string>);

/**
 * Why a change did not go ahead, in words. A refusal the contract names gets
 * its own words; every other reason, and a number this contract does not give,
 * gets the kit's words for that reason.
 */
export function changeProblemWords(problem: { readonly reason: StellarProblem; readonly code?: number }, locale: Locale): string {
  if (problem.reason === 'call-refused') {
    const refusal = vaultRefusal(problem.code);
    if (refusal !== null) return t(REFUSAL_MESSAGE_KEYS[refusal], locale, { least: String(CHECK_IN_DAYS.least), most: String(CHECK_IN_DAYS.most) });
  }
  return problemWords(problem.reason, locale);
}

/** The words for a typed amount that cannot be used. `holds` is what the wallet or the vault holds, for the two "too much" cases. */
export function vaultAmountProblemWords(problem: VaultAmountProblem, locale: Locale, holds: bigint): string {
  if (problem === 'more-than-wallet') return t('vault.moreThanWallet', locale, { amount: amountWords(holds, locale) });
  if (problem === 'more-than-vault') return t('vault.moreThanVault', locale, { amount: amountWords(holds, locale) });
  return amountProblemWords(problem, locale);
}

/** The words for a typed check-in period that cannot be used. */
export function daysProblemWords(problem: DaysProblem, locale: Locale): string {
  switch (problem) {
    case 'empty':
      return t('vault.daysEmpty', locale);
    case 'not-whole':
      return t('vault.daysWhole', locale);
    case 'out-of-range':
      return t('vault.daysRange', locale, { least: String(CHECK_IN_DAYS.least), most: String(CHECK_IN_DAYS.most) });
  }
}
