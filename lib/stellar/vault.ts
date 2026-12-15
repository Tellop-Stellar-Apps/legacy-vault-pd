/**
 * The app's calls to its `vault` contract (`contracts/vault/`): a legacy vault
 * for test XLM. The owner puts test XLM in, takes it out and checks in; when a
 * whole check-in period passes with no check-in, the heir may take everything,
 * once, and the vault is closed.
 *
 * Built on the three general calls of `contract.ts`, as `docs/stellar/contracts.md`
 * says ("Calling it from the page"):
 *
 *  - {@link readVault}: everything the page shows, one read-only question
 *    (`status`), nothing signed. Its answer's shape is checked field by field.
 *  - {@link heirMayTakeFrom}: the first second at which the heir may take the
 *    vault, worked out from a reading exactly as the contract works it out.
 *  - {@link prepareDeposit}, {@link prepareWithdraw}, {@link prepareCheckIn},
 *    {@link prepareSetCheckInDays} (the owner's four changes) and
 *    {@link prepareClaim} (the heir's one): a change prepared for the connected
 *    wallet to sign. The contract knows its owner and its heir, so no change
 *    names who acts: the wallet that sends it is the one asked to sign.
 *  - {@link depositToVault}, {@link withdrawFromVault}, {@link checkIn},
 *    {@link setCheckInDays} and {@link claimVault}: prepared, signed in the
 *    wallet (`signWithWallet`) and sent (`sendCall`), each step reported
 *    through `onStage` so the page can say what it waits for.
 *
 * Amounts are whole stroops in a `bigint`; times are seconds on the network's
 * clock in a `bigint`. Every answer is `{ ok: true, ... }` or
 * `{ ok: false, reason, code? }`, where `reason` is one of `STELLAR_PROBLEMS`
 * and `code` is the contract's own number when it said no (`call-refused`):
 * {@link vaultRefusal} names each number.
 *
 * The contract's address comes from its record, through
 * `loadContractRecord('vault')` on the server; never written here.
 */

import { prepareCall, readContract, sendCall } from './contract.ts';
import type { ContractArgument } from './contract.ts';
import { signWithWallet } from './freighter.ts';
import { isRecord } from './http.ts';
import { isAccountAddress, isContractAddress } from './network.ts';
import type { Endpoints, StellarProblem } from './network.ts';

/* ------------------------------------------------------------------------ */
/* The contract's own rules, as the page needs them                         */
/* ------------------------------------------------------------------------ */

/** The shortest and the longest check-in period the contract takes, in days. */
export const CHECK_IN_DAYS = Object.freeze({ least: 7, most: 365 });

/** A day on the network's clock, in seconds, as the contract counts it. */
const SECONDS_IN_A_DAY = BigInt(86_400);

/**
 * The contract's refusals by number, each with a name for the page's words.
 * 900 to 902 and 909 can only stop a publish. 10 is the test money's own
 * number for "not enough left": a wallet must keep the network's small
 * reserve, so a deposit of almost everything is refused there, with the same
 * meaning as 904.
 */
const REFUSALS = Object.freeze({
  900: 'owner-is-heir',
  901: 'days-out-of-range',
  902: 'value-is-the-vault',
  903: 'amount-not-positive',
  904: 'owner-has-too-little',
  905: 'not-enough-in-vault',
  906: 'too-early',
  907: 'nothing-to-take',
  908: 'vault-closed',
  909: 'wallet-is-the-money',
  10: 'owner-has-too-little',
} as const);

/** A refusal's name: what the page chooses its words by. */
export type VaultRefusal = (typeof REFUSALS)[keyof typeof REFUSALS];

/** The name of the contract's refusal number `code`, or `null` for a number this contract does not give. */
export function vaultRefusal(code: number | undefined): VaultRefusal | null {
  if (code === undefined || !Object.hasOwn(REFUSALS, code)) return null;
  return REFUSALS[code as keyof typeof REFUSALS];
}

/* ------------------------------------------------------------------------ */
/* Shapes                                                                   */
/* ------------------------------------------------------------------------ */

/** Everything the page shows about the vault: the contract's `status` answer in the page's own names. */
export type VaultStatus = {
  /** The owner's wallet: the only one that puts in, takes out, checks in and changes the period. */
  readonly owner: string;
  /** The heir's wallet: the only one that may take the vault, when the time has come. */
  readonly heir: string;
  /** The test money's contract the vault was published with. */
  readonly moneyContract: string;
  /** The check-in period, in days: 7 to 365. */
  readonly checkInDays: number;
  /** When the owner last checked in, in seconds on the network's clock. */
  readonly lastCheckIn: bigint;
  /** The network's clock at this reading, in seconds. */
  readonly now: bigint;
  /** What the vault holds now, in stroops. */
  readonly balance: bigint;
  /** Whether the heir has taken the vault. A closed vault takes no change. */
  readonly closed: boolean;
  /** What the heir took, in stroops: 0 while the vault is open. */
  readonly taken: bigint;
};

/** A call that did not go ahead, and why. `code` is the contract's own number when it refused. */
export type VaultProblem = { readonly ok: false; readonly reason: StellarProblem; readonly code?: number };

export type VaultReading = { readonly ok: true; readonly vault: VaultStatus } | VaultProblem;

export type PreparedVaultChange = { readonly ok: true; readonly xdr: string } | VaultProblem;

/** How a change ended. `hash` is set when it is, or may be, on the network. */
export type VaultChange = { readonly ok: true; readonly hash: string } | (VaultProblem & { readonly hash: string | null });

/** The steps of a change, in order. */
export type VaultStage = 'preparing' | 'approving' | 'sending';

const UNEXPECTED: VaultProblem = Object.freeze({ ok: false, reason: 'unexpected-answer' });
const INVALID_VALUE: VaultProblem = Object.freeze({ ok: false, reason: 'invalid-value' });

const U64_MOST = BigInt('18446744073709551615');
const STATUS_FIELDS = Object.freeze([
  'balance',
  'check_in_days',
  'closed',
  'heir',
  'last_check_in',
  'money_contract',
  'now',
  'owner',
  'taken',
]);

function problemOf(answer: { readonly reason: StellarProblem; readonly code?: number }): VaultProblem {
  return answer.code === undefined ? { ok: false, reason: answer.reason } : { ok: false, reason: answer.reason, code: answer.code };
}

/** A wallet or a contract: the contract takes either as its owner and its heir. */
function isAddress(value: unknown): value is string {
  return isAccountAddress(value) || isContractAddress(value);
}

/** A time as the network gives a `u64`: a `bigint` from 0 up. */
function isClock(value: unknown): value is bigint {
  return typeof value === 'bigint' && value >= BigInt(0) && value <= U64_MOST;
}

/** An amount as the network gives an `i128`: a `bigint`, never below 0 here. */
function isAmount(value: unknown): value is bigint {
  return typeof value === 'bigint' && value >= BigInt(0);
}

function isCheckInDays(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= CHECK_IN_DAYS.least && value <= CHECK_IN_DAYS.most;
}

/**
 * The contract's `status` answer as the Stellar SDK reads it, checked field by
 * field; `null` for anything this app's vault never answers.
 */
export function vaultFromAnswer(value: unknown): VaultStatus | null {
  if (!isRecord(value)) return null;
  const fields = Object.keys(value).sort();
  if (fields.length !== STATUS_FIELDS.length || !fields.every((field, at) => field === STATUS_FIELDS[at])) return null;
  const { owner, heir, money_contract: moneyContract, check_in_days: checkInDays, last_check_in: lastCheckIn, now, balance, closed, taken } = value;
  if (!isAddress(owner) || !isAddress(heir) || owner === heir) return null;
  if (!isContractAddress(moneyContract)) return null;
  if (!isCheckInDays(checkInDays)) return null;
  if (!isClock(lastCheckIn) || !isClock(now)) return null;
  if (!isAmount(balance) || !isAmount(taken)) return null;
  // The vault is closed exactly when the heir took something: a take is never 0.
  if (typeof closed !== 'boolean' || closed !== (taken > BigInt(0))) return null;
  return Object.freeze({ owner, heir, moneyContract, checkInDays, lastCheckIn, now, balance, closed, taken });
}

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

/** Everything the page shows about the vault: one read of `status`, nothing signed. */
export async function readVault(contractId: string, endpoints?: Endpoints): Promise<VaultReading> {
  const reading = await readContract(contractId, 'status', [], endpoints);
  if (!reading.ok) return problemOf(reading);
  const vault = vaultFromAnswer(reading.value);
  return vault === null ? UNEXPECTED : { ok: true, vault };
}

/**
 * The first second at which the heir may take the vault: the last check-in
 * plus the whole check-in period, exactly as the contract counts it. On that
 * second the heir may take; one second before, the contract answers 906.
 * Compare it with the reading's own `now`, the network's clock.
 */
export function heirMayTakeFrom(vault: Pick<VaultStatus, 'lastCheckIn' | 'checkInDays'>): bigint {
  return vault.lastCheckIn + BigInt(vault.checkInDays) * SECONDS_IN_A_DAY;
}

/* ------------------------------------------------------------------------ */
/* Preparing a change                                                       */
/* ------------------------------------------------------------------------ */

const stroops = (value: bigint): ContractArgument => ({ type: 'i128', value });

async function prepareChange(
  contractId: string,
  call: string,
  args: readonly ContractArgument[],
  wallet: string,
  endpoints?: Endpoints,
): Promise<PreparedVaultChange> {
  const prepared = await prepareCall(contractId, call, args, wallet, endpoints);
  return prepared.ok ? { ok: true, xdr: prepared.xdr } : problemOf(prepared);
}

/** The owner puts `amount` stroops of their own test XLM into the vault: `deposit(amount)`, prepared for the owner's wallet to sign. */
export function prepareDeposit(contractId: string, owner: string, amount: bigint, endpoints?: Endpoints): Promise<PreparedVaultChange> {
  return prepareChange(contractId, 'deposit', [stroops(amount)], owner, endpoints);
}

/** The owner takes `amount` stroops out of the vault: `withdraw(amount)`, prepared for the owner's wallet to sign. */
export function prepareWithdraw(contractId: string, owner: string, amount: bigint, endpoints?: Endpoints): Promise<PreparedVaultChange> {
  return prepareChange(contractId, 'withdraw', [stroops(amount)], owner, endpoints);
}

/** The owner says "I am here": `check_in()`, prepared for the owner's wallet to sign. */
export function prepareCheckIn(contractId: string, owner: string, endpoints?: Endpoints): Promise<PreparedVaultChange> {
  return prepareChange(contractId, 'check_in', [], owner, endpoints);
}

/**
 * The owner changes the check-in period to `days`: `set_check_in_days(days)`,
 * prepared for the owner's wallet to sign. A `days` that is no whole number
 * from 0 up is `invalid-value` before the network is asked; the contract
 * itself refuses a number outside 7 to 365 (901).
 */
export async function prepareSetCheckInDays(
  contractId: string,
  owner: string,
  days: number,
  endpoints?: Endpoints,
): Promise<PreparedVaultChange> {
  if (!Number.isSafeInteger(days) || days < 0) return INVALID_VALUE;
  return prepareChange(contractId, 'set_check_in_days', [{ type: 'u32', value: BigInt(days) }], owner, endpoints);
}

/** The heir takes everything in the vault: `claim()`, prepared for the heir's wallet to sign. */
export function prepareClaim(contractId: string, heir: string, endpoints?: Endpoints): Promise<PreparedVaultChange> {
  return prepareChange(contractId, 'claim', [], heir, endpoints);
}

/* ------------------------------------------------------------------------ */
/* Sending a change                                                         */
/* ------------------------------------------------------------------------ */

/**
 * Sends what the wallet signed and waits a bounded time. One that may still go
 * through is `still-pending` with its `hash`; one refused on the network keeps
 * its `hash` too (it is on the explorer). One the network never took has none.
 */
export async function sendSignedVaultChange(signedXdr: string, endpoints?: Endpoints): Promise<VaultChange> {
  const sent = await sendCall(signedXdr, endpoints);
  if (sent.ok) return { ok: true, hash: sent.hash };
  const hash = sent.hash ?? null;
  if (sent.status === 'pending') return { ok: false, reason: 'still-pending', hash };
  return { ...problemOf(sent), hash: sent.status === 'failed' ? hash : null };
}

async function prepareSignSend(
  wallet: string,
  prepare: () => Promise<PreparedVaultChange>,
  onStage: (stage: VaultStage) => void,
  endpoints?: Endpoints,
): Promise<VaultChange> {
  onStage('preparing');
  const prepared = await prepare();
  if (!prepared.ok) return { ...prepared, hash: null };
  onStage('approving');
  const signed = await signWithWallet(prepared.xdr, wallet);
  if (!signed.ok) return { ok: false, reason: signed.reason, hash: null };
  onStage('sending');
  return sendSignedVaultChange(signed.signedXdr, endpoints);
}

const NO_STAGES = (): void => {};

/** The owner puts `amount` stroops into the vault: prepared, signed in the owner's wallet, sent. */
export function depositToVault(
  contractId: string,
  owner: string,
  amount: bigint,
  onStage: (stage: VaultStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<VaultChange> {
  return prepareSignSend(owner, () => prepareDeposit(contractId, owner, amount, endpoints), onStage, endpoints);
}

/** The owner takes `amount` stroops out of the vault: prepared, signed in the owner's wallet, sent. */
export function withdrawFromVault(
  contractId: string,
  owner: string,
  amount: bigint,
  onStage: (stage: VaultStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<VaultChange> {
  return prepareSignSend(owner, () => prepareWithdraw(contractId, owner, amount, endpoints), onStage, endpoints);
}

/** The owner says "I am here": prepared, signed in the owner's wallet, sent. */
export function checkIn(
  contractId: string,
  owner: string,
  onStage: (stage: VaultStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<VaultChange> {
  return prepareSignSend(owner, () => prepareCheckIn(contractId, owner, endpoints), onStage, endpoints);
}

/** The owner changes the check-in period to `days`: prepared, signed in the owner's wallet, sent. */
export function setCheckInDays(
  contractId: string,
  owner: string,
  days: number,
  onStage: (stage: VaultStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<VaultChange> {
  return prepareSignSend(owner, () => prepareSetCheckInDays(contractId, owner, days, endpoints), onStage, endpoints);
}

/** The heir takes everything in the vault: prepared, signed in the heir's wallet, sent. */
export function claimVault(
  contractId: string,
  heir: string,
  onStage: (stage: VaultStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<VaultChange> {
  return prepareSignSend(heir, () => prepareClaim(contractId, heir, endpoints), onStage, endpoints);
}
