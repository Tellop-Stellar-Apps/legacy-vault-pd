'use client';

/**
 * The wallet part of the vault's page: the kit's wallet card, changed in four
 * ways only.
 *
 *  - What the wallet is doing is held by {@link useWallet} and handed to
 *    {@link WalletCard}, so the vault's page knows which wallet is connected
 *    and whether it holds test XLM for the network's fee.
 *  - The form that sends test XLM to another wallet is gone: a vault has no
 *    use for it.
 *  - A connected wallet can copy its own address, which the person needs for
 *    the vault's values before publishing.
 *  - A connected wallet can be changed for another ("Use another wallet"): a
 *    vault has two wallets, and a person who tries both parts chooses the
 *    other account in Varial, then presses it. It asks Varial again, exactly
 *    as Connect does.
 *
 * Two things are drawn another way, and do what they did: the line that asks
 * a person to connect a wallet goes once one is connected, and the link to get
 * Varial wears the kit's outline button.
 *
 * The rules it keeps from the kit:
 *  - Inside Tellop's preview no wallet can run, so the card only says how to
 *    open the app in a browser, and draws no button to connect.
 *  - A browser without Varial (formerly Freighter) gets words and a resting
 *    connect button, never a button that always refuses.
 *  - A wallet on another network is asked to switch to the test network.
 *  - As the page loads, the one wallet call is `freighterStatus()`. The
 *    wallet's test XLM is read only after the person connects.
 *  - Every reason for a "no" is shown in the kit's words (`stellar-problems.ts`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Check, CircleAlert } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { connectWallet, freighterStatus, insideTellopPreview } from '../lib/stellar/freighter.ts';
import type { ConnectResult } from '../lib/stellar/freighter.ts';
import { fundWithTestMoney } from '../lib/stellar/friendbot.ts';
import { loadBalances } from '../lib/stellar/horizon.ts';
import { balanceToStroops, explorerTxUrl, formatTestMoney } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

import { CopyButton } from './copy-button.tsx';
import { problemWords } from './stellar-problems.ts';
import { waitView, watchChanges } from './wallet-wait.ts';
import type { ChangeWait } from './wallet-wait.ts';

const VARIAL_SITE = 'https://varialwallet.com/';
/** The link to get Varial wears the kit's outline button: it is the one next step for a person with no wallet. */
const GET_WALLET_LOOK = `${buttonVariants({ variant: 'outline' })} vault-link-button`;

/** The person's wallet, as far as the page has found out. */
export type WalletState =
  /** Not looked yet: the first paint, on the server and in the browser alike. */
  | { readonly kind: 'checking' }
  /** Inside Tellop's preview, where no wallet can run. */
  | { readonly kind: 'preview' }
  /** No Varial in this browser. */
  | { readonly kind: 'missing' }
  /** Varial is here; the person has not connected it on this visit. */
  | { readonly kind: 'ready'; readonly problem: StellarProblem | null }
  /** Waiting for the person to answer Varial. */
  | { readonly kind: 'connecting' }
  | { readonly kind: 'wrong-network'; readonly address: string; readonly busy: boolean }
  | { readonly kind: 'connected'; readonly address: string };

/** The connected wallet's test XLM. */
export type BalanceState =
  | { readonly kind: 'reading' }
  | { readonly kind: 'not-funded' }
  | { readonly kind: 'funded'; readonly testMoney: string }
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/** How a press ended, in words. `hash` is set when the change is, or may be, on the network. */
export type Outcome = { readonly ok: boolean; readonly words: string; readonly hash: string | null };

function afterConnect(answer: ConnectResult): WalletState {
  if (answer.ok) return { kind: 'connected', address: answer.address };
  if (answer.reason === 'wrong-network') return { kind: 'wrong-network', address: answer.address, busy: false };
  if (answer.reason === 'wallet-missing') return { kind: 'missing' };
  if (answer.reason === 'open-in-browser') return { kind: 'preview' };
  return { kind: 'ready', problem: answer.reason };
}

/** A wallet address shortened for reading: its first and last four characters. */
export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** A balance as the network writes it ("12.5000000"), in words: "12.5 test XLM". */
export function balanceWords(amount: string, locale: Locale): string {
  const stroops = balanceToStroops(amount);
  const readable = stroops === null ? amount : formatDecimal(formatTestMoney(stroops), locale);
  return t('stellar.testMoney', locale, { amount: readable });
}

/** One button's wait (`wallet-wait.ts`): followed while the button is on the page, and ended however its work ends. */
export function useWait() {
  const [wait, setWait] = useState<ChangeWait | null>(null);
  const [watch] = useState(() => watchChanges(setWait));
  useEffect(() => {
    watch.start();
    return watch.stop;
  }, [watch]);
  return { wait, run: watch.run };
}

/**
 * A button that asks the wallet or the network for something: its own words at
 * rest; while it works, a working mark and the step in words, and under it the
 * lines about Varial opening ({@link WaitLines}). `className` is the page's
 * own look for the button, when it has one. With `lines="apart"` the button
 * draws no lines: the piece that uses it draws `WaitLines` itself, with the
 * same `wait`, where they have room.
 */
export function WaitButton(props: {
  readonly wait: ChangeWait | null;
  readonly locale: Locale;
  /** Whether the button rests, as it does while anything on the page is underway. */
  readonly busy: boolean;
  readonly variant?: 'outline';
  readonly className?: string;
  readonly onClick?: () => void;
  readonly type?: 'submit';
  /** `apart` when the lines about Varial opening are drawn elsewhere, by {@link WaitLines}. */
  readonly lines?: 'apart';
  readonly children: ReactNode;
}) {
  const view = waitView(props.wait, props.locale);
  return (
    <div className="vault-wait">
      <Button className={props.className} disabled={props.busy} onClick={props.onClick} type={props.type} variant={props.variant}>
        {view.working ? (
          <Spinner
            aria-hidden="true"
            aria-label={undefined}
            className="motion-reduce:animate-none"
            data-icon="inline-start"
            role={undefined}
          />
        ) : null}
        {view.step ?? props.children}
      </Button>
      {props.lines === 'apart' ? null : <WaitLines locale={props.locale} wait={props.wait} />}
    </div>
  );
}

/** The lines about Varial opening that belong to a button at work; always on the page, and empty while nothing is underway. */
export function WaitLines({ wait, locale }: { readonly wait: ChangeWait | null; readonly locale: Locale }) {
  return (
    <div aria-atomic="false" className="vault-wait-lines" role="status">
      {waitView(wait, locale).lines.map((line) => (
        <p className="vault-note vault-wait-line" key={line}>
          {line}
        </p>
      ))}
    </div>
  );
}

/**
 * Where a change can be looked at on Stellar Expert, or `null`: only a change
 * that is, or may be, on the network has a place there, and inside Tellop's
 * preview no link to it is drawn (`AGENTS.md` section 11).
 */
export function changeLink(hash: string | null, insidePreview: boolean): string | null {
  return hash === null || insidePreview ? null : explorerTxUrl(hash);
}

/** How a press ended: its words, and outside Tellop's preview a link to the change on Stellar Expert. */
export function OutcomeLine({ outcome, locale }: { readonly outcome: Outcome | null; readonly locale: Locale }) {
  if (outcome === null) return null;
  const link = changeLink(outcome.hash, insideTellopPreview());
  return (
    <div className="vault-outcome">
      {outcome.ok ? (
        <div className="vault-line vault-line-done">
          <Check aria-hidden="true" />
          <p role="status">{outcome.words}</p>
        </div>
      ) : (
        <div className="vault-line vault-line-alert">
          <CircleAlert aria-hidden="true" />
          <p role="alert">{outcome.words}</p>
        </div>
      )}
      {link === null ? null : (
        <a className="vault-link" href={link} rel="noopener noreferrer" target="_blank">
          {t('wallet.seeOnExplorer', locale)}
        </a>
      )}
    </div>
  );
}

/** Everything the wallet card shows, and what a person can press on it. */
export type WalletHold = {
  readonly wallet: WalletState;
  readonly balance: BalanceState;
  readonly connectWait: ChangeWait | null;
  readonly fundingWait: ChangeWait | null;
  readonly fundingProblem: StellarProblem | null;
  readonly fundingOutcome: Outcome | null;
  /** Whether a press is underway anywhere on the page: every other button rests meanwhile. */
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  /** Asks Varial which wallet to use: Connect, "Check again" on another network, and "Use another wallet". */
  readonly connect: () => void;
  readonly getTestMoney: (address: string) => void;
  /** Reads the wallet's test XLM again; `keep` leaves the last amount on screen meanwhile. */
  readonly readBalance: (address: string, keep: boolean) => void;
};

/** The wallet's state for one page, held as the kit's wallet card holds it. */
export function useWallet(locale: Locale): WalletHold {
  const [wallet, setWallet] = useState<WalletState>({ kind: 'checking' });
  const [balance, setBalance] = useState<BalanceState>({ kind: 'reading' });
  const [fundingProblem, setFundingProblem] = useState<StellarProblem | null>(null);
  const [fundingOutcome, setFundingOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const connectWait = useWait();
  const fundingWait = useWait();
  const balanceTurn = useRef(0);

  useEffect(() => {
    if (insideTellopPreview()) {
      setWallet({ kind: 'preview' });
      return undefined;
    }
    let wanted = true;
    void freighterStatus().then((status) => {
      if (wanted) setWallet(status.available ? { kind: 'ready', problem: null } : { kind: 'missing' });
    });
    return () => {
      wanted = false;
    };
  }, []);

  const readBalance = useCallback((address: string, keep: boolean) => {
    balanceTurn.current += 1;
    const turn = balanceTurn.current;
    if (!keep) setBalance({ kind: 'reading' });
    void loadBalances(address).then((answer) => {
      if (turn !== balanceTurn.current) return;
      if (!answer.ok) setBalance({ kind: 'problem', reason: answer.reason });
      else setBalance(answer.state === 'funded' ? { kind: 'funded', testMoney: answer.testMoney } : { kind: 'not-funded' });
    });
  }, []);

  const connect = async () => {
    // What the last wallet got from the free test XLM press is not the next wallet's.
    setFundingProblem(null);
    setFundingOutcome(null);
    setWallet(wallet.kind === 'wrong-network' ? { ...wallet, busy: true } : { kind: 'connecting' });
    const answer = await connectWait.run((onStage) => {
      onStage('connecting');
      return connectWallet();
    });
    const next = afterConnect(answer);
    setWallet(next);
    if (next.kind === 'connected') readBalance(next.address, false);
  };

  const getTestMoney = async (address: string) => {
    setFundingProblem(null);
    const answer = await fundingWait.run((onStage) => {
      onStage('funding');
      return fundWithTestMoney(address);
    }, setBusy);
    setFundingProblem(answer.ok ? null : answer.reason);
    if (!answer.ok) return;
    if (answer.state === 'funded') setFundingOutcome({ ok: true, hash: answer.hash, words: t('wallet.funded', locale) });
    readBalance(address, true);
  };

  return {
    wallet,
    balance,
    connectWait: connectWait.wait,
    fundingWait: fundingWait.wait,
    fundingProblem,
    fundingOutcome,
    busy,
    setBusy,
    connect: () => void connect(),
    getTestMoney: (address) => void getTestMoney(address),
    readBalance,
  };
}

/**
 * The wallet card, drawn from what {@link useWallet} holds. `intro` says what a
 * wallet is for in this app and asks the person to connect one, so it is drawn
 * until a wallet is connected, and not after.
 */
export function WalletCard({ hold, locale, intro }: { readonly hold: WalletHold; readonly locale: Locale; readonly intro: string }) {
  const { wallet, balance } = hold;
  return (
    <Card className="vault-card" data-stellar-wallet-panel="">
      <CardHeader>
        <h2 className="vault-card-title font-heading">{t('wallet.title', locale)}</h2>
        {wallet.kind === 'connected' ? null : <CardDescription>{intro}</CardDescription>}
      </CardHeader>
      <CardContent className="vault-card-body">
        {wallet.kind === 'checking' ? (
          <div className="vault-line">
            <Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />
            <p role="status">{t('wallet.checking', locale)}</p>
          </div>
        ) : null}

        {wallet.kind === 'preview' ? <p className="vault-words">{problemWords('open-in-browser', locale)}</p> : null}

        {wallet.kind === 'missing' ? (
          <div className="vault-stack">
            <p className="vault-words">{problemWords('wallet-missing', locale)}</p>
            <div className="vault-row">
              <Button className="vault-press" disabled>
                {t('wallet.connect', locale)}
              </Button>
              <a className={GET_WALLET_LOOK} href={VARIAL_SITE} rel="noopener noreferrer" target="_blank">
                {t('wallet.getFreighter', locale)}
              </a>
            </div>
          </div>
        ) : null}

        {wallet.kind === 'ready' || wallet.kind === 'connecting' ? (
          <div className="vault-stack">
            {wallet.kind === 'ready' && wallet.problem !== null ? (
              <div className="vault-line vault-line-alert">
                <CircleAlert aria-hidden="true" />
                <p role="alert">{problemWords(wallet.problem, locale)}</p>
              </div>
            ) : null}
            <WaitButton
              busy={wallet.kind === 'connecting'}
              className="vault-press"
              locale={locale}
              onClick={hold.connect}
              wait={hold.connectWait}
            >
              {t('wallet.connect', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'wrong-network' ? (
          <div className="vault-stack">
            <p className="vault-note" title={wallet.address}>
              {t('wallet.address', locale)}: {shortAddress(wallet.address)}
            </p>
            <div className="vault-line vault-line-alert">
              <CircleAlert aria-hidden="true" />
              <p role="alert">{t('wallet.wrongNetwork', locale)}</p>
            </div>
            <WaitButton busy={wallet.busy} locale={locale} onClick={hold.connect} variant="outline" wait={hold.connectWait}>
              {t('wallet.checkAgain', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'connected' ? (
          <>
            <dl className="vault-facts">
              <div>
                <dt>{t('wallet.address', locale)}</dt>
                <dd title={wallet.address}>{shortAddress(wallet.address)}</dd>
              </div>
              <div>
                <dt>{t('wallet.balance', locale)}</dt>
                <dd>
                  {balance.kind === 'funded' ? balanceWords(balance.testMoney, locale) : null}
                  {balance.kind === 'not-funded' ? balanceWords('0', locale) : null}
                  {balance.kind === 'reading' ? (
                    <span className="vault-quiet" role="status">
                      {t('wallet.balanceReading', locale)}
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>

            <div className="vault-address-block">
              <p className="vault-address">{wallet.address}</p>
              <CopyButton locale={locale} text={wallet.address}>
                {t('vault.copyMyAddress', locale)}
              </CopyButton>
            </div>

            <div className="vault-stack vault-stack-apart">
              <p className="vault-note">{t('vault.otherWalletHint', locale)}</p>
              <WaitButton busy={hold.busy} locale={locale} onClick={hold.connect} variant="outline" wait={hold.connectWait}>
                {t('vault.otherWallet', locale)}
              </WaitButton>
            </div>

            <OutcomeLine locale={locale} outcome={hold.fundingOutcome} />

            {balance.kind === 'not-funded' ? (
              <div className="vault-stack vault-stack-apart">
                <p className="vault-words">{t('vault.feeNote', locale)}</p>
                {hold.fundingProblem === null ? null : (
                  <div className="vault-line vault-line-alert">
                    <CircleAlert aria-hidden="true" />
                    <p role="alert">{problemWords(hold.fundingProblem, locale)}</p>
                  </div>
                )}
                <WaitButton
                  busy={hold.busy}
                  className="vault-press"
                  locale={locale}
                  onClick={() => hold.getTestMoney(wallet.address)}
                  wait={hold.fundingWait}
                >
                  {t('wallet.getTestMoney', locale)}
                </WaitButton>
              </div>
            ) : null}

            {balance.kind === 'problem' ? (
              <div className="vault-stack vault-stack-apart">
                <div className="vault-line vault-line-alert">
                  <CircleAlert aria-hidden="true" />
                  <p role="alert">{problemWords(balance.reason, locale)}</p>
                </div>
                <Button onClick={() => hold.readBalance(wallet.address, false)} variant="outline">
                  {t('wallet.tryAgain', locale)}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
