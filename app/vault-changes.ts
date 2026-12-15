/**
 * The vault's five changes as a press makes them: what the person typed is
 * checked first (`vault-view.ts`), then the change is handed to the library
 * (`lib/stellar/vault.ts`), and how it ended is put in words (`vault-words.ts`).
 *
 *  - the owner: {@link hereChange} ("I am here"), {@link putInChange},
 *    {@link takeOutChange} and {@link periodChange};
 *  - the heir: {@link claimChange};
 *  - {@link carryOut} runs one of them for a button, and tells the page to
 *    read the vault again only when the change went through.
 *
 * No React here, so the checks in `tests/` call the same code a press calls.
 * `calls` is the library's own five functions; only a check hands in others.
 */

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { checkIn, claimVault, depositToVault, setCheckInDays, withdrawFromVault } from '../lib/stellar/vault.ts';
import type { VaultChange, VaultStage } from '../lib/stellar/vault.ts';

import { readDays, readPutIn, readTakeOut } from './vault-view.ts';
import { amountWords, changeProblemWords, daysProblemWords, daysWords, vaultAmountProblemWords } from './vault-words.ts';
import type { Outcome } from './wallet-card.tsx';
import type { Change } from './wallet-wait.ts';

/** The library's five changes. */
export type VaultCalls = {
  readonly deposit: typeof depositToVault;
  readonly withdraw: typeof withdrawFromVault;
  readonly checkIn: typeof checkIn;
  readonly setDays: typeof setCheckInDays;
  readonly claim: typeof claimVault;
};

const LIBRARY: VaultCalls = Object.freeze({ deposit: depositToVault, withdraw: withdrawFromVault, checkIn, setDays: setCheckInDays, claim: claimVault });

/** A change ready to send: it reports each step it reaches, and answers how it ended. */
export type Send = (onStage: (stage: VaultStage) => void) => Promise<VaultChange>;

/** A change ready to send, with the words for its success. */
export type Ready = { readonly send: Send; readonly done: string };

/** What a typed value turns into: a change ready to send, or the words for why the value cannot be used. */
export type Checked = ({ readonly ok: true } & Ready) | { readonly ok: false; readonly words: string };

/** The vault and the wallet a change is for. */
type Where = { readonly contractId: string; readonly wallet: string; readonly locale: Locale };

/** The owner says "I am here". */
export function hereChange({ contractId, wallet, locale }: Where, calls: VaultCalls = LIBRARY): Ready {
  return { send: (onStage) => calls.checkIn(contractId, wallet, onStage), done: t('vault.hereDone', locale) };
}

/** The owner puts in what they typed. `walletStroops` is the wallet's test XLM when it is known. */
export function putInChange(typed: string, where: Where & { readonly walletStroops: bigint | null }, calls: VaultCalls = LIBRARY): Checked {
  const { contractId, wallet, locale, walletStroops } = where;
  const amount = readPutIn(typed, locale, walletStroops);
  if (!amount.ok) return { ok: false, words: vaultAmountProblemWords(amount.problem, locale, walletStroops ?? BigInt(0)) };
  return {
    ok: true,
    send: (onStage) => calls.deposit(contractId, wallet, amount.stroops, onStage),
    done: t('vault.putInDone', locale, { amount: amountWords(amount.stroops, locale) }),
  };
}

/** The owner takes out what they typed, never more than the vault holds. */
export function takeOutChange(typed: string, where: Where & { readonly vaultStroops: bigint }, calls: VaultCalls = LIBRARY): Checked {
  const { contractId, wallet, locale, vaultStroops } = where;
  const amount = readTakeOut(typed, locale, vaultStroops);
  if (!amount.ok) return { ok: false, words: vaultAmountProblemWords(amount.problem, locale, vaultStroops) };
  return {
    ok: true,
    send: (onStage) => calls.withdraw(contractId, wallet, amount.stroops, onStage),
    done: t('vault.takeOutDone', locale, { amount: amountWords(amount.stroops, locale) }),
  };
}

/** The owner changes the check-in period to the days they typed. */
export function periodChange(typed: string, { contractId, wallet, locale }: Where, calls: VaultCalls = LIBRARY): Checked {
  const days = readDays(typed);
  if (!days.ok) return { ok: false, words: daysProblemWords(days.problem, locale) };
  return {
    ok: true,
    send: (onStage) => calls.setDays(contractId, wallet, days.days, onStage),
    done: t('vault.daysDone', locale, { days: daysWords(days.days, locale) }),
  };
}

/** The heir takes everything: `holds` is what the vault held at the last reading, for the words. */
export function claimChange({ contractId, wallet, locale, holds }: Where & { readonly holds: bigint }, calls: VaultCalls = LIBRARY): Ready {
  return {
    send: (onStage) => calls.claim(contractId, wallet, onStage),
    done: t('vault.claimDone', locale, { amount: amountWords(holds, locale) }),
  };
}

/** How a change ended, in words: its success line, or why it did not go ahead. */
export function outcomeOf(change: VaultChange, done: string, locale: Locale): Outcome {
  if (change.ok) return { ok: true, words: done, hash: change.hash };
  return { ok: false, words: changeProblemWords(change, locale), hash: change.hash };
}

/**
 * Runs one change for a button. `run` is the button's own wait
 * (`watchChanges` in `wallet-wait.ts`): it shows each step and holds `onBusy`
 * for the whole run. `onChanged` is called once, and only when the change went
 * through, so the page reads the vault again after a success and never after a
 * refusal.
 */
export async function carryOut(
  ready: Ready,
  locale: Locale,
  run: (change: Change<VaultChange>, onBusy?: (busy: boolean) => void) => Promise<VaultChange>,
  onBusy: (busy: boolean) => void,
  onChanged: () => void,
): Promise<Outcome> {
  const change = await run(ready.send, onBusy);
  if (change.ok) onChanged();
  return outcomeOf(change, ready.done, locale);
}
