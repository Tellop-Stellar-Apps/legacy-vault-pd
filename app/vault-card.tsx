'use client';

/**
 * The vault's own card: the dial of days (`vault-dial.tsx`), what the vault
 * holds, the last check-in, the moment after which the heir can take it, and
 * the check-in period. Drawn from what the page knows (`vault-view.ts`), in
 * every state:
 *
 *  - nothing published yet: an example vault, marked as an example, with the
 *    heir's resting button under it, and no network;
 *  - the first reading underway;
 *  - the vault gone from the test network, which Stellar clears now and then;
 *  - a reading that failed, with the kit's words and a way to try again;
 *    both of these also show the test XLM address to publish with, because a
 *    vault published with another address there cannot be read either;
 *  - an open vault, and a closed one after the heir took it.
 *
 * A vault with a reading (the example, an open vault) has a face: the dial on
 * one side, what it holds and its facts on the other, one under the other on a
 * phone. Under the face is the press row (`vault-turn` in `globals.css`): the
 * button under the dial, the words that belong to it beside it. A state with
 * nothing to measure opens with a small still ring beside the line that names
 * the state, and the rest follows under it across the card.
 *
 * `press` is the one press that belongs to the connected wallet's part
 * (`MainPress` in `vault-actions.tsx`): the page hands it in, and an open vault
 * draws it as its press row. The example draws the heir's resting button in
 * the same row, so a person learns where it will be.
 *
 * It has no state of its own: `onReadAgain` is the page's one way to ask the
 * network again, and only a press calls it.
 */

import type { ReactNode } from 'react';

import { CircleAlert, CloudOff, Lock } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { heirMayTakeFrom } from '../lib/stellar/vault.ts';
import type { VaultStatus } from '../lib/stellar/vault.ts';

import { problemWords } from './stellar-problems.ts';
import { TestMoneyAddress } from './publish-guide.tsx';
import { Dial, StillDial } from './vault-dial.tsx';
import { EXAMPLE_DAYS_SINCE_CHECK_IN, EXAMPLE_VAULT, mayBeWrongMoneyAddress, periodPassed, timeLeft } from './vault-view.ts';
import type { VaultKnown } from './vault-view.ts';
import { amountParts, amountWords, daysWords, momentWords, timeLeftWords } from './vault-words.ts';
import { shortAddress } from './wallet-card.tsx';

/**
 * What the vault holds: the one large figure on the card. The figure leads,
 * and the words around it ("test XLM") stand beside it smaller and quieter.
 */
function Holds({ label, stroops, locale }: { readonly label: string; readonly stroops: bigint; readonly locale: Locale }) {
  const { before, figure, after } = amountParts(stroops, locale);
  return (
    <p className="vault-balance">
      <span className="vault-balance-label">{label}</span>
      <span className="vault-balance-amount">
        {before === '' ? null : <span className="vault-balance-unit">{before}</span>}
        <span className="vault-balance-figure font-heading">{figure}</span>
        {after === '' ? null : <span className="vault-balance-unit">{after}</span>}
      </span>
    </p>
  );
}

/**
 * The dial's two marks, repeated beside the facts they stand for: the amber
 * dot where the ring starts, and the plum circle where it ends. The circle is
 * hollow until the heir's moment has come, on the dial and here alike.
 */
function HereMark() {
  return <span aria-hidden="true" className="vault-mark vault-mark-here" />;
}

function HeirMark({ come }: { readonly come: boolean }) {
  return <span aria-hidden="true" className={come ? 'vault-mark vault-mark-heir vault-mark-heir-come' : 'vault-mark vault-mark-heir'} />;
}

/** The example: a vault that is not real, so its times are said in days and not as dates. */
function ExampleVault({ locale }: { readonly locale: Locale }) {
  const left = timeLeft(EXAMPLE_VAULT);
  return (
    <>
      <p className="vault-note">{t('vault.exampleNote', locale)}</p>
      <div className="vault-face">
        <div className="vault-face-dial">
          <Dial caption={timeLeftWords(left, locale)} left={left} locale={locale} passed={periodPassed(EXAMPLE_VAULT)} />
        </div>
        <div className="vault-face-words">
          <Holds label={t('vault.balance', locale)} locale={locale} stroops={EXAMPLE_VAULT.balance} />
          <dl className="vault-facts">
            <div>
              <dt>
                <HereMark />
                {t('vault.lastCheckIn', locale)}
              </dt>
              <dd>{t('vault.exampleLastCheckIn', locale, { count: String(EXAMPLE_DAYS_SINCE_CHECK_IN) })}</dd>
            </div>
            <div>
              <dt>
                <HeirMark come={left.kind === 'come'} />
                {t('vault.heirFrom', locale)}
              </dt>
              <dd>{t('vault.exampleHeirFrom', locale, { count: String(left.kind === 'days' ? left.count : 0) })}</dd>
            </div>
            <div>
              <dt>{t('vault.period', locale)}</dt>
              <dd>{daysWords(EXAMPLE_VAULT.checkInDays, locale)}</dd>
            </div>
          </dl>
        </div>
      </div>
      <div className="vault-turn">
        <div className="vault-turn-press">
          <Button className="vault-press" disabled variant="outline">
            {t('vault.claimAction', locale)}
          </Button>
        </div>
        <p className="vault-turn-words vault-note">{t('vault.exampleHeirRests', locale)}</p>
      </div>
    </>
  );
}

function OpenVault({ vault, locale, press }: { readonly vault: VaultStatus; readonly locale: Locale; readonly press: ReactNode }) {
  const left = timeLeft(vault);
  return (
    <>
      <div className="vault-face">
        <div className="vault-face-dial">
          <Dial caption={timeLeftWords(left, locale)} left={left} locale={locale} passed={periodPassed(vault)} />
        </div>
        <div className="vault-face-words">
          <Holds label={t('vault.balance', locale)} locale={locale} stroops={vault.balance} />
          <dl className="vault-facts">
            <div className="vault-fact-moment">
              <dt>
                <HereMark />
                {t('vault.lastCheckIn', locale)}
              </dt>
              <dd>{momentWords(vault.lastCheckIn, locale)}</dd>
            </div>
            <div className="vault-fact-moment">
              <dt>
                <HeirMark come={left.kind === 'come'} />
                {t('vault.heirFrom', locale)}
              </dt>
              <dd>{momentWords(heirMayTakeFrom(vault), locale)}</dd>
            </div>
            <div>
              <dt>{t('vault.period', locale)}</dt>
              <dd>{daysWords(vault.checkInDays, locale)}</dd>
            </div>
            <div>
              <dt>{t('vault.ownerWallet', locale)}</dt>
              <dd title={vault.owner}>{shortAddress(vault.owner)}</dd>
            </div>
            <div>
              <dt>{t('vault.heirWallet', locale)}</dt>
              <dd title={vault.heir}>{shortAddress(vault.heir)}</dd>
            </div>
          </dl>
        </div>
      </div>
      {press}
      <p className="vault-note">{t('vault.clearedNote', locale)}</p>
    </>
  );
}

function ClosedVault({ vault, locale }: { readonly vault: VaultStatus; readonly locale: Locale }) {
  return (
    <>
      <div className="vault-still">
        <StillDial ring="full">
          <Lock aria-hidden="true" className="vault-dial-icon" />
        </StillDial>
        <p className="vault-state-line font-heading">{t('vault.closedLine', locale, { amount: amountWords(vault.taken, locale) })}</p>
      </div>
      <div className="vault-notes">
        <p className="vault-note">{t('vault.closedNext', locale)}</p>
        <p className="vault-note">{t('vault.closedKeepOut', locale)}</p>
      </div>
      <dl className="vault-facts">
        <div>
          <dt>{t('vault.ownerWallet', locale)}</dt>
          <dd title={vault.owner}>{shortAddress(vault.owner)}</dd>
        </div>
        <div>
          <dt>{t('vault.heirWallet', locale)}</dt>
          <dd title={vault.heir}>{shortAddress(vault.heir)}</dd>
        </div>
      </dl>
    </>
  );
}

/** The badge beside the card's title: whether this is an example, an open vault or a closed one. */
function stateBadge(known: VaultKnown, locale: Locale) {
  if (known.kind === 'not-published') return <Badge variant="outline">{t('vault.badgeExample', locale)}</Badge>;
  if (known.kind !== 'vault') return null;
  return known.vault.closed ? <Badge variant="secondary">{t('vault.badgeClosed', locale)}</Badge> : <Badge>{t('vault.badgeOpen', locale)}</Badge>;
}

export function VaultCard(props: {
  readonly known: VaultKnown;
  readonly locale: Locale;
  /** The test XLM address to copy, from the kit's own constant, handed down from the server. */
  readonly testMoneyContract: string;
  /** Whether a reading is underway after a press of "Read again". */
  readonly rereading: boolean;
  readonly onReadAgain: () => void;
  /** The connected wallet's own press, drawn as the press row of an open vault; `null` when there is none. */
  readonly press: ReactNode;
}) {
  const { known, locale } = props;
  const again = (label: string) => (
    <Button disabled={props.rereading} onClick={props.onReadAgain} variant="outline">
      {props.rereading ? (
        <Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" data-icon="inline-start" role={undefined} />
      ) : null}
      {label}
    </Button>
  );

  return (
    <Card className="vault-card vault-card-main">
      <CardHeader>
        <h2 className="vault-card-title font-heading">{t('vault.cardTitle', locale)}</h2>
        <CardAction>{stateBadge(known, locale)}</CardAction>
      </CardHeader>
      <CardContent className="vault-card-body">
        {known.kind === 'not-published' ? <ExampleVault locale={locale} /> : null}

        {known.kind === 'reading' ? (
          <div className="vault-still">
            <StillDial ring="empty">
              <Spinner aria-hidden="true" aria-label={undefined} className="vault-dial-icon motion-reduce:animate-none" role={undefined} />
            </StillDial>
            <p className="vault-state-line font-heading" role="status">
              {t('vault.reading', locale)}
            </p>
          </div>
        ) : null}

        {known.kind === 'cleared' ? (
          <>
            <div className="vault-still">
              <StillDial ring="dashed">
                <CloudOff aria-hidden="true" className="vault-dial-icon" />
              </StillDial>
              <p className="vault-state-line font-heading">{problemWords('contract-not-found', locale)}</p>
            </div>
            <p className="vault-note">{t('vault.clearedNext', locale)}</p>
            <div>{again(t('vault.readAgain', locale))}</div>
            <div className="vault-hint">
              <p className="vault-note">{t('vault.clearedMoneyHint', locale)}</p>
              <TestMoneyAddress address={props.testMoneyContract} locale={locale} />
            </div>
          </>
        ) : null}

        {known.kind === 'problem' ? (
          <>
            <div className="vault-still">
              <StillDial ring="empty">
                <CircleAlert aria-hidden="true" className="vault-dial-icon vault-dial-icon-alert" />
              </StillDial>
              <p className="vault-state-line font-heading text-destructive" role="alert">
                {problemWords(known.reason, locale)}
              </p>
            </div>
            <div>{again(t('wallet.tryAgain', locale))}</div>
            {mayBeWrongMoneyAddress(known.reason) ? (
              <div className="vault-hint">
                <p className="vault-note">{t('vault.moneyHint', locale)}</p>
                <TestMoneyAddress address={props.testMoneyContract} locale={locale} />
              </div>
            ) : null}
          </>
        ) : null}

        {known.kind === 'vault' ? (
          <>
            {known.vault.closed ? (
              <ClosedVault locale={locale} vault={known.vault} />
            ) : (
              <OpenVault locale={locale} press={props.press} vault={known.vault} />
            )}
            {known.stale === null ? null : (
              <div className="vault-line vault-line-alert">
                <CircleAlert aria-hidden="true" />
                <p role="alert">
                  {t('vault.staleNote', locale)} {problemWords(known.stale, locale)}
                </p>
              </div>
            )}
            <div>{again(t('vault.readAgain', locale))}</div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
