/**
 * What a person fills in before they publish the vault, shown while nothing is
 * published yet.
 *
 * A vault is published from Tellop's Stellar page with four values. Tellop
 * shows each value under a name it makes from the value's name in the contract,
 * the same in every language: `owner` reads "Owner", `heir` "Heir",
 * `money_contract` "Money contract" and `check_in_days` "Check in days". This
 * guide shows those names (`vault.valueOwner` and the three beside it, which
 * `tests/vault-screens.test.mjs` holds to the contract's own value names) and
 * says in plain words what goes into each value that is empty. When a person
 * gets this app from the store, the test XLM address in the values may arrive
 * empty: {@link TestMoneyAddress} shows that address for copying. It comes from the
 * kit's own constant, handed down from the server, and is never typed into this
 * app's files.
 */

import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { CHECK_IN_DAYS } from '../lib/stellar/vault.ts';

import { CopyButton } from './copy-button.tsx';

/** The test XLM address in full, where a person can select it, with a button that copies it. */
export function TestMoneyAddress({ address, locale }: { readonly address: string; readonly locale: Locale }) {
  return (
    <div className="vault-address-block">
      <p className="vault-address">{address}</p>
      <CopyButton locale={locale} text={address}>
        {t('vault.copy', locale)}
      </CopyButton>
    </div>
  );
}

export function PublishGuide({ testMoneyContract, locale }: { readonly testMoneyContract: string; readonly locale: Locale }) {
  const bounds = { least: String(CHECK_IN_DAYS.least), most: String(CHECK_IN_DAYS.most) };
  return (
    <Card className="vault-card">
      <CardHeader>
        <h2 className="vault-card-title font-heading">{t('vault.guideTitle', locale)}</h2>
        <CardDescription>{t('vault.guideIntro', locale)}</CardDescription>
      </CardHeader>
      <CardContent className="vault-card-body">
        <dl className="vault-values">
          <div>
            <dt>{t('vault.valueOwner', locale)}</dt>
            <dd>{t('vault.guideOwner', locale)}</dd>
          </div>
          <div>
            <dt>{t('vault.valueHeir', locale)}</dt>
            <dd>{t('vault.guideHeir', locale)}</dd>
          </div>
          <div>
            <dt>{t('vault.valueMoney', locale)}</dt>
            <dd>
              <p className="vault-words">{t('vault.guideMoney', locale)}</p>
              <TestMoneyAddress address={testMoneyContract} locale={locale} />
            </dd>
          </div>
          <div>
            <dt>{t('vault.valueDays', locale)}</dt>
            <dd>{t('vault.guideDays', locale, bounds)}</dd>
          </div>
        </dl>
        <p className="vault-note">{t('vault.guideFixed', locale)}</p>
        <p className="vault-note">{t('vault.clearedNote', locale)}</p>
      </CardContent>
    </Card>
  );
}
