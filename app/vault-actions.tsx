'use client';

/**
 * What the connected wallet can do with an open vault, drawn by its part
 * (`roleOf` in `vault-view.ts`):
 *
 *  - the owner's wallet: "I am here", put test XLM in, take it out, and change
 *    the check-in period. Each one counts as a check-in;
 *  - the heir's wallet: one button, which rests and says why until the whole
 *    period has passed and the vault holds something;
 *  - any other wallet: one line that it can only look.
 *
 * It is drawn in two places. {@link MainPress} is the one press that belongs
 * to the part, drawn by the vault's card as its press row: the owner's "I am
 * here", or the heir's one button. {@link YourPart} is the card beside it: who
 * this wallet is, and for the owner the three quieter changes. Both get the
 * same things from the page and follow the same rules.
 *
 * A press row (`vault-turn` in `globals.css`) has up to three parts: the
 * words that say what the press does or why it rests, the button, and the
 * lines about what is underway and how the last press ended. In a wide card
 * the button stands under the dial and the words and lines beside it; on a
 * phone they follow each other as they are written here.
 *
 * A button is drawn only where a press can go ahead. A wallet with no test XLM
 * cannot pay the network's small fee, so it gets words and no button here: the
 * wallet card offers free test XLM. While the wallet's test XLM is being read,
 * or could not be read, the part says so. Taking out rests while the vault is
 * empty, and says so. What each press does is in `vault-changes.ts`. While one
 * is underway, every other button on the page rests.
 *
 * The owner's part ends with one line about publishing again: a vault
 * published again is a new vault at a new address, and the page then shows
 * only that one, so everything is taken out of the present vault first.
 */

import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { balanceToStroops } from '../lib/stellar/network.ts';
import { CHECK_IN_DAYS } from '../lib/stellar/vault.ts';
import type { VaultStatus } from '../lib/stellar/vault.ts';

import { problemWords } from './stellar-problems.ts';
import { carryOut, claimChange, hereChange, periodChange, putInChange, takeOutChange } from './vault-changes.ts';
import type { Checked, Ready } from './vault-changes.ts';
import { heirTurn, roleOf } from './vault-view.ts';
import { amountUnit, amountWords, daysUnit, momentWords } from './vault-words.ts';
import { OutcomeLine, WaitButton, WaitLines, useWait } from './wallet-card.tsx';
import type { BalanceState, Outcome } from './wallet-card.tsx';

/** What every action needs from the page. */
type Shared = {
  readonly locale: Locale;
  /** Whether a press is underway anywhere on the page. */
  readonly busy: boolean;
  readonly onBusy: (busy: boolean) => void;
  /** A change went through: the page reads the vault and the wallet again, once. */
  readonly onChanged: () => void;
};

/**
 * One action with nothing to type, as a press row: a button, and how its last
 * press ended. `words`, when given, say before the button what the press does.
 */
function PressAction(props: Shared & { readonly action: string; readonly ready: Ready; readonly look?: string; readonly words?: string }) {
  const { locale, busy } = props;
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const { wait, run } = useWait();

  const press = async () => {
    if (busy) return;
    setOutcome(null);
    setOutcome(await carryOut(props.ready, locale, run, props.onBusy, props.onChanged));
  };

  return (
    <div className="vault-turn">
      {props.words === undefined ? null : <p className="vault-turn-words">{props.words}</p>}
      <div className="vault-turn-press">
        <WaitButton busy={busy} className={props.look ?? 'vault-press'} lines="apart" locale={locale} onClick={() => void press()} wait={wait}>
          {props.action}
        </WaitButton>
      </div>
      <div className="vault-turn-lines">
        <WaitLines locale={locale} wait={wait} />
        <OutcomeLine locale={locale} outcome={outcome} />
      </div>
    </div>
  );
}

/**
 * One action with one typed value: a labelled field with its unit and its
 * button on one line, the hint under them, and how the last press ended.
 * `check` reads what was typed before the wallet is asked.
 * A typed value stays after a failure and is cleared after a success. While
 * `rests` gives a reason, the field and the button rest and the reason shows
 * in place of the hint; the last press's words stay.
 */
function TypedAction(
  props: Shared & {
    readonly label: string;
    readonly hint: string;
    readonly action: string;
    /** What the typed number counts, said after the field: "test XLM", "days". */
    readonly unit: string;
    readonly inputMode: 'decimal' | 'numeric';
    readonly check: (typed: string) => Checked;
    readonly rests?: string | null;
  },
) {
  const { locale, busy } = props;
  const rests = props.rests ?? null;
  const id = useId();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const { wait, run } = useWait();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || rests !== null) return;
    const checked = props.check(typed);
    setProblem(checked.ok ? null : checked.words);
    setOutcome(null);
    if (!checked.ok) return;
    const ended = await carryOut(checked, locale, run, props.onBusy, props.onChanged);
    setOutcome(ended);
    if (ended.ok) setTyped('');
  };

  return (
    <form className="vault-change" noValidate onSubmit={(event) => void submit(event)}>
      <Field data-invalid={problem !== null}>
        <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
        <div className="vault-change-row">
          <Input
            aria-invalid={problem !== null}
            autoComplete="off"
            className="vault-input"
            disabled={wait !== null || rests !== null}
            id={id}
            inputMode={props.inputMode}
            onChange={(event) => setTyped(event.target.value)}
            value={typed}
          />
          <span className="vault-change-unit">{props.unit}</span>
          <WaitButton busy={busy || rests !== null} lines="apart" locale={locale} type="submit" variant="outline" wait={wait}>
            {props.action}
          </WaitButton>
        </div>
        <FieldDescription>{rests ?? props.hint}</FieldDescription>
        {problem === null || rests !== null ? null : <FieldError>{problem}</FieldError>}
      </Field>
      <WaitLines locale={locale} wait={wait} />
      <OutcomeLine locale={locale} outcome={outcome} />
    </form>
  );
}

/** What the owner's and the heir's actions are for: this vault, this wallet. */
type ForWallet = Shared & { readonly contractId: string; readonly address: string; readonly vault: VaultStatus };

/** The owner's "I am here", drawn in the press row under the dial. The amber dot on it is the dial's own mark for the last check-in. */
function HereAction(props: ForWallet) {
  const { contractId, address, locale, busy, onBusy, onChanged } = props;
  const where = { contractId, wallet: address, locale };
  return (
    <PressAction
      action={t('vault.hereAction', locale)}
      busy={busy}
      locale={locale}
      look="vault-press vault-press-here"
      onBusy={onBusy}
      onChanged={onChanged}
      ready={hereChange(where)}
    />
  );
}

/** The owner's three quieter changes. `walletStroops` is the wallet's test XLM when it is known. */
function OwnerActions(props: ForWallet & { readonly walletStroops: bigint | null }) {
  const { contractId, address, vault, walletStroops, ...shared } = props;
  const { locale } = shared;
  const where = { contractId, wallet: address, locale };
  const bounds = { least: String(CHECK_IN_DAYS.least), most: String(CHECK_IN_DAYS.most) };

  return (
    <div className="vault-actions">
      <TypedAction
        {...shared}
        action={t('vault.putInAction', locale)}
        check={(typed) => putInChange(typed, { ...where, walletStroops })}
        hint={t('vault.putInHint', locale)}
        inputMode="decimal"
        label={t('vault.putInLabel', locale)}
        unit={amountUnit(locale)}
      />
      <TypedAction
        {...shared}
        action={t('vault.takeOutAction', locale)}
        check={(typed) => takeOutChange(typed, { ...where, vaultStroops: vault.balance })}
        hint={t('vault.takeOutHint', locale, { amount: amountWords(vault.balance, locale) })}
        inputMode="decimal"
        label={t('vault.takeOutLabel', locale)}
        rests={vault.balance > BigInt(0) ? null : t('vault.takeOutEmpty', locale)}
        unit={amountUnit(locale)}
      />
      <TypedAction
        {...shared}
        action={t('vault.daysAction', locale)}
        check={(typed) => periodChange(typed, where)}
        hint={t('vault.daysHint', locale, bounds)}
        inputMode="numeric"
        label={t('vault.daysLabel', locale)}
        unit={daysUnit(locale)}
      />
    </div>
  );
}

/**
 * The heir's one button, as a press row: it works when the time has come and
 * the vault holds something, and its words then say what it takes and that it
 * closes the vault. Otherwise it rests, as an outline, and its words say why.
 */
function HeirAction(props: ForWallet) {
  const { contractId, address, vault, ...shared } = props;
  const { locale } = shared;
  const turn = heirTurn(vault);

  if (turn.kind === 'ready') {
    return (
      <PressAction
        {...shared}
        action={t('vault.claimAction', locale)}
        ready={claimChange({ contractId, wallet: address, locale, holds: vault.balance })}
        words={t('vault.claimReady', locale, { amount: amountWords(vault.balance, locale) })}
      />
    );
  }

  return (
    <div className="vault-turn">
      <div className="vault-turn-press">
        <Button className="vault-press" disabled variant="outline">
          {t('vault.claimAction', locale)}
        </Button>
      </div>
      <p className="vault-turn-words">
        {turn.kind === 'too-early' ? t('vault.claimTooEarly', locale, { moment: momentWords(turn.from, locale) }) : t('vault.claimEmpty', locale)}
      </p>
    </div>
  );
}

/**
 * The one press that belongs to the connected wallet's part, for the vault's
 * card to draw as its press row: the owner's "I am here", or the heir's one
 * button. A press is drawn only where it can go ahead or says why it rests: a
 * wallet whose test XLM is not known or is nothing gets none here (the card
 * beside says why), and neither does a wallet that can only look.
 */
export function MainPress(props: ForWallet & { readonly balance: BalanceState }) {
  const { balance, ...forWallet } = props;
  const role = roleOf(forWallet.vault, forWallet.address);
  if (balance.kind !== 'funded' || role === 'other') return null;
  return role === 'owner' ? <HereAction {...forWallet} /> : <HeirAction {...forWallet} />;
}

/**
 * The connected wallet's part in an open vault. The page draws it only for a
 * connected wallet and a vault that is read and not closed.
 */
export function YourPart(props: ForWallet & { readonly balance: BalanceState }) {
  const { balance, ...forWallet } = props;
  const { locale, vault, address } = forWallet;
  const role = roleOf(vault, address);

  if (role === 'other') {
    return (
      <Card className="vault-card">
        <CardHeader>
          <h2 className="vault-card-title font-heading">{t('vault.partOtherTitle', locale)}</h2>
          <CardDescription>{t('vault.partOther', locale)}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const walletStroops = balance.kind === 'funded' ? balanceToStroops(balance.testMoney) : null;
  const hasBody = balance.kind !== 'funded' || role === 'owner';

  return (
    <Card className="vault-card">
      <CardHeader>
        <h2 className="vault-card-title font-heading">{t(role === 'owner' ? 'vault.partOwnerTitle' : 'vault.partHeirTitle', locale)}</h2>
        <CardDescription>{t(role === 'owner' ? 'vault.partOwnerNote' : 'vault.partHeirNote', locale)}</CardDescription>
      </CardHeader>
      {hasBody ? (
        <CardContent className="vault-card-body">
          {balance.kind === 'reading' ? (
            <p className="vault-note" role="status">
              {t('wallet.balanceReading', locale)}
            </p>
          ) : null}
          {balance.kind === 'problem' ? <p className="vault-words">{t('vault.partBalanceUnread', locale)}</p> : null}
          {balance.kind === 'not-funded' ? <p className="vault-words">{problemWords('not-funded', locale)}</p> : null}
          {balance.kind === 'funded' && role === 'owner' ? <OwnerActions {...forWallet} walletStroops={walletStroops} /> : null}
          {role === 'owner' ? (
            <div className="vault-hint">
              <p className="vault-note">{t('vault.beforeNewVault', locale)}</p>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
