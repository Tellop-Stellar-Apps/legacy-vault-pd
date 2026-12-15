'use client';

/**
 * The working part of the page: the vault's card, the wallet card, what to
 * fill in before publishing, and what the connected wallet can do.
 *
 * It is one grid of three cells (`globals.css`, "The working part"):
 *
 *     vault | side        the vault's card      | the wallet card, then the
 *     below | side        what the page hands in | guide or the wallet's part
 *
 * On a phone the cells follow each other: vault, side, below. `children` is
 * what the page hands in to go under the vault (how it works).
 *
 * The connected wallet's part is drawn in two places from the same things:
 * its one press under the vault's dial (`MainPress`), and its card in the
 * side (`YourPart`). Both are drawn only for a connected wallet and a vault
 * that is read and not closed.
 *
 * What it asks of the network, and when:
 *  - as the page loads, one reading of the vault (`readVault`), and only when
 *    the server said the vault is published; the wallet is only looked for
 *    (`freighterStatus`, inside `useWallet`);
 *  - after the person connects, the wallet's test XLM;
 *  - after a change goes through, the vault and the wallet once more;
 *  - on a press of "Read again", the vault. Nothing is asked on a timer.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { readVault } from '../lib/stellar/vault.ts';
import type { VaultReading } from '../lib/stellar/vault.ts';

import { PublishGuide } from './publish-guide.tsx';
import { MainPress, YourPart } from './vault-actions.tsx';
import { VaultCard } from './vault-card.tsx';
import { afterReading, startOf } from './vault-view.ts';
import type { VaultKnown } from './vault-view.ts';
import { WalletCard, useWallet } from './wallet-card.tsx';

/**
 * The reading made as the page loads, shared by everything that asks for it
 * before it answers. React's strict mode, on while an app is being made, runs
 * a new page's effects twice; this keeps that to one question to the network.
 */
let loading: { readonly contractId: string; readonly answer: Promise<VaultReading> } | null = null;

export function readAsThePageLoads(contractId: string): Promise<VaultReading> {
  if (loading !== null && loading.contractId === contractId) return loading.answer;
  const answer = readVault(contractId).finally(() => {
    if (loading !== null && loading.answer === answer) loading = null;
  });
  loading = { contractId, answer };
  return answer;
}

export function VaultArea(props: {
  /** The published vault's address from its record, or `null` before publishing. */
  readonly contractId: string | null;
  /** The test XLM address, from the kit's own constant, for copying before publishing. */
  readonly testMoneyContract: string;
  readonly locale: Locale;
  /** What the page puts under the vault's card. */
  readonly children?: ReactNode;
}) {
  const { contractId, testMoneyContract, locale } = props;
  const hold = useWallet(locale);
  const [known, setKnown] = useState<VaultKnown>(() => startOf(contractId));
  const [rereading, setRereading] = useState(false);
  const turn = useRef(0);

  useEffect(() => {
    if (contractId === null) return undefined;
    turn.current += 1;
    const mine = turn.current;
    void readAsThePageLoads(contractId).then((reading) => {
      if (mine === turn.current) setKnown((before) => afterReading(before, reading));
    });
    return () => {
      turn.current += 1;
    };
  }, [contractId]);

  const readAgain = useCallback(() => {
    if (contractId === null) return;
    turn.current += 1;
    const mine = turn.current;
    setRereading(true);
    void readVault(contractId).then((reading) => {
      if (mine !== turn.current) return;
      setKnown((before) => afterReading(before, reading));
      setRereading(false);
    });
  }, [contractId]);

  const wallet = hold.wallet;
  const changed = () => {
    readAgain();
    if (wallet.kind === 'connected') hold.readBalance(wallet.address, true);
  };

  // What the connected wallet's part gets, or `null` when there is no part to draw.
  const part =
    contractId !== null && known.kind === 'vault' && !known.vault.closed && wallet.kind === 'connected'
      ? {
          address: wallet.address,
          balance: hold.balance,
          busy: hold.busy,
          contractId,
          locale,
          onBusy: hold.setBusy,
          onChanged: changed,
          vault: known.vault,
        }
      : null;

  return (
    <section aria-label={t('vault.workTitle', locale)} className="vault-work">
      <div className="vault-cell vault-cell-vault">
        <VaultCard
          known={known}
          locale={locale}
          onReadAgain={readAgain}
          press={part === null ? null : <MainPress key={part.address} {...part} />}
          rereading={rereading}
          testMoneyContract={testMoneyContract}
        />
      </div>
      <div className="vault-cell vault-cell-side">
        <WalletCard hold={hold} intro={t('vault.walletIntro', locale)} locale={locale} />
        {part === null ? null : <YourPart key={part.address} {...part} />}
        {known.kind === 'not-published' ? <PublishGuide locale={locale} testMoneyContract={testMoneyContract} /> : null}
      </div>
      {props.children === undefined ? null : <div className="vault-cell vault-cell-below">{props.children}</div>}
    </section>
  );
}
