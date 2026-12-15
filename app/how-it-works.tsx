/**
 * How the vault works, drawn under the vault's card: what it shows about
 * Stellar, then four steps, each a short title over its sentences.
 *
 * Each message key is written out one by one, so Tellop's word checks can see
 * every one of them. Pure words: no state, no wallet, no network.
 */

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

export function HowItWorks({ locale }: { readonly locale: Locale }) {
  return (
    <section aria-labelledby="vault-how" className="vault-how">
      <h2 className="vault-how-title font-heading" id="vault-how">
        {t('vault.howTitle', locale)}
      </h2>
      <p className="vault-how-lead">{t('vault.introStellar', locale)}</p>
      <ol className="vault-steps" role="list">
        <li>
          <h3 className="font-heading">{t('vault.how1Title', locale)}</h3>
          <p>{t('vault.how1', locale)}</p>
        </li>
        <li>
          <h3 className="font-heading">{t('vault.how2Title', locale)}</h3>
          <p>{t('vault.how2', locale)}</p>
        </li>
        <li>
          <h3 className="font-heading">{t('vault.how3Title', locale)}</h3>
          <p>{t('vault.how3', locale)}</p>
        </li>
        <li>
          <h3 className="font-heading">{t('vault.how4Title', locale)}</h3>
          <p>{t('vault.how4', locale)}</p>
        </li>
      </ol>
    </section>
  );
}
