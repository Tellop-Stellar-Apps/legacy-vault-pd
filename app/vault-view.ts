/**
 * What the vault's page shows, decided from what it knows. Pure: no network,
 * no wallet and no clock of its own, so the page and the checks in `tests/`
 * call the same code.
 *
 *  - {@link startOf} and {@link afterReading}: what the page knows of the
 *    vault on the network, before and after each reading.
 *  - {@link roleOf}: whether the connected wallet is the owner, the heir or
 *    neither.
 *  - {@link heirTurn}, {@link timeLeft} and {@link periodPassed}: the time
 *    rule, worked out from one reading with the network's own clock (`now`),
 *    never with this device's clock.
 *  - {@link readDays}, {@link readPutIn} and {@link readTakeOut}: what a person
 *    typed, checked before the wallet is asked for anything.
 */

import type { Locale } from '../lib/i18n/index.js';
import type { StellarProblem } from '../lib/stellar/network.ts';
import { CHECK_IN_DAYS, heirMayTakeFrom } from '../lib/stellar/vault.ts';
import type { VaultReading, VaultStatus } from '../lib/stellar/vault.ts';

import { readAmount } from './amount-text.ts';
import type { AmountProblem } from './amount-text.ts';

/* ------------------------------------------------------------------------ */
/* What the page knows of the vault                                         */
/* ------------------------------------------------------------------------ */

export type VaultKnown =
  /** Nothing is published yet: the page shows an example and what to fill in. */
  | { readonly kind: 'not-published' }
  /** Published; the first reading is underway. */
  | { readonly kind: 'reading' }
  /** The vault is gone from the test network, which Stellar clears now and then. */
  | { readonly kind: 'cleared' }
  /** The vault could not be read, and the page has no earlier reading to show. */
  | { readonly kind: 'problem'; readonly reason: StellarProblem }
  /** The last good reading. `stale` is why a later reading failed, when one did. */
  | { readonly kind: 'vault'; readonly vault: VaultStatus; readonly stale: StellarProblem | null };

/** What the page knows as it opens: nothing is read before the vault is published. */
export function startOf(contractId: string | null): VaultKnown {
  return contractId === null ? { kind: 'not-published' } : { kind: 'reading' };
}

/**
 * What the page knows after a reading. A vault that is not found is the
 * cleared test network, an ordinary state. Any other failure keeps the last
 * good reading on screen, marked as possibly old.
 */
export function afterReading(before: VaultKnown, reading: VaultReading): VaultKnown {
  if (reading.ok) return { kind: 'vault', vault: reading.vault, stale: null };
  if (reading.reason === 'contract-not-found') return { kind: 'cleared' };
  if (before.kind === 'vault') return { kind: 'vault', vault: before.vault, stale: reading.reason };
  return { kind: 'problem', reason: reading.reason };
}

/**
 * The ways a reading fails when the vault was published with a wrong test XLM
 * address: the vault asks that address what it holds, and the question fails.
 * A network that cannot be reached, or a vault's own address that is not
 * valid, is never a sign of it. A vault that is not found may be one too, so
 * the card for the cleared test network shows the same hint.
 */
const WRONG_MONEY_ADDRESS_SIGNS: readonly StellarProblem[] = Object.freeze(['call-refused', 'no-such-call', 'unexpected-answer']);

/** Whether a failed first reading may come from a wrong test XLM address in the vault's values. */
export function mayBeWrongMoneyAddress(reason: StellarProblem): boolean {
  return WRONG_MONEY_ADDRESS_SIGNS.includes(reason);
}

/* ------------------------------------------------------------------------ */
/* Who the connected wallet is                                              */
/* ------------------------------------------------------------------------ */

export type Role = 'owner' | 'heir' | 'other';

/** The connected wallet's part in this vault. */
export function roleOf(vault: Pick<VaultStatus, 'owner' | 'heir'>, address: string): Role {
  if (address === vault.owner) return 'owner';
  if (address === vault.heir) return 'heir';
  return 'other';
}

/* ------------------------------------------------------------------------ */
/* The time rule                                                            */
/* ------------------------------------------------------------------------ */

const ZERO = BigInt(0);
const SECONDS_IN_AN_HOUR = BigInt(3_600);
const SECONDS_IN_A_DAY = BigInt(86_400);

type Timing = Pick<VaultStatus, 'lastCheckIn' | 'checkInDays' | 'now'>;

/**
 * The heir's one button: it works only when the whole period has passed and
 * the vault holds something. Otherwise it rests, and this says why, in the
 * order the contract itself checks (too early first, then empty).
 */
export type HeirTurn =
  | { readonly kind: 'ready' }
  /** The period has not passed: `from` is the first second the heir may take. */
  | { readonly kind: 'too-early'; readonly from: bigint }
  | { readonly kind: 'empty' };

export function heirTurn(vault: Timing & Pick<VaultStatus, 'balance'>): HeirTurn {
  const from = heirMayTakeFrom(vault);
  if (vault.now < from) return { kind: 'too-early', from };
  return vault.balance > ZERO ? { kind: 'ready' } : { kind: 'empty' };
}

/** How long until the heir may take the vault, in the size a person reads: whole days from two days up, whole hours below that. */
export type TimeLeft =
  | { readonly kind: 'come' }
  | { readonly kind: 'days'; readonly count: number }
  | { readonly kind: 'hours'; readonly count: number }
  | { readonly kind: 'under-an-hour' };

export function timeLeft(vault: Timing): TimeLeft {
  const left = heirMayTakeFrom(vault) - vault.now;
  if (left <= ZERO) return { kind: 'come' };
  if (left >= SECONDS_IN_A_DAY * BigInt(2)) return { kind: 'days', count: Number(left / SECONDS_IN_A_DAY) };
  if (left >= SECONDS_IN_AN_HOUR) return { kind: 'hours', count: Number(left / SECONDS_IN_AN_HOUR) };
  return { kind: 'under-an-hour' };
}

/** How much of the check-in period has passed since the last check-in: a whole number from 0 to 100, for the dial of days. */
export function periodPassed(vault: Timing): number {
  const whole = BigInt(vault.checkInDays) * SECONDS_IN_A_DAY;
  const passed = vault.now - vault.lastCheckIn;
  if (passed <= ZERO) return 0;
  if (passed >= whole) return 100;
  return Number((passed * BigInt(100)) / whole);
}

/* ------------------------------------------------------------------------ */
/* The example the page shows before anything is published                  */
/* ------------------------------------------------------------------------ */

/**
 * An example vault, shown with no network before the real one is published:
 * 250 test XLM, a 30-day period, the owner's last check-in 12 days ago. Its
 * clock starts at 0, so nothing here is a real date.
 */
export const EXAMPLE_DAYS_SINCE_CHECK_IN = 12;

export const EXAMPLE_VAULT = Object.freeze({
  balance: BigInt(250) * BigInt(10_000_000),
  checkInDays: 30,
  lastCheckIn: ZERO,
  now: BigInt(EXAMPLE_DAYS_SINCE_CHECK_IN) * SECONDS_IN_A_DAY,
});

/* ------------------------------------------------------------------------ */
/* What a person typed                                                      */
/* ------------------------------------------------------------------------ */

export type DaysProblem = 'empty' | 'not-whole' | 'out-of-range';

export type DaysReading = { readonly ok: true; readonly days: number } | { readonly ok: false; readonly problem: DaysProblem };

/** The most digits a number of days can need; anything longer is out of range without being counted. */
const DAYS_DIGITS_MOST = 3;

/** Reads a typed check-in period: a whole number of days in digits, inside the contract's own bounds. */
export function readDays(typed: string): DaysReading {
  const text = typed.trim();
  if (text === '') return { ok: false, problem: 'empty' };
  if (!/^[0-9]+$/.test(text)) return { ok: false, problem: 'not-whole' };
  const digits = text.replace(/^0+(?=[0-9])/, '');
  if (digits.length > DAYS_DIGITS_MOST) return { ok: false, problem: 'out-of-range' };
  const days = Number(digits);
  if (days < CHECK_IN_DAYS.least || days > CHECK_IN_DAYS.most) return { ok: false, problem: 'out-of-range' };
  return { ok: true, days };
}

export type VaultAmountProblem = AmountProblem | 'more-than-wallet' | 'more-than-vault';

export type VaultAmountReading = { readonly ok: true; readonly stroops: bigint } | { readonly ok: false; readonly problem: VaultAmountProblem };

/**
 * Reads a typed amount to put into the vault. More than the wallet holds is
 * refused here, before the wallet is asked; `walletStroops` is `null` while the
 * wallet's test XLM is not known, and then only the contract can say.
 */
export function readPutIn(typed: string, locale: Locale, walletStroops: bigint | null): VaultAmountReading {
  const amount = readAmount(typed, locale);
  if (!amount.ok) return { ok: false, problem: amount.problem };
  if (walletStroops !== null && amount.stroops > walletStroops) return { ok: false, problem: 'more-than-wallet' };
  return { ok: true, stroops: amount.stroops };
}

/** Reads a typed amount to take out of the vault: never more than the vault holds. */
export function readTakeOut(typed: string, locale: Locale, vaultStroops: bigint): VaultAmountReading {
  const amount = readAmount(typed, locale);
  if (!amount.ok) return { ok: false, problem: amount.problem };
  if (amount.stroops > vaultStroops) return { ok: false, problem: 'more-than-vault' };
  return { ok: true, stroops: amount.stroops };
}
