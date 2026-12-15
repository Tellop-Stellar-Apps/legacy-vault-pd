import { Badge } from '@/components/ui/badge';

import { getLocale, t } from '../lib/i18n/index.js';
import { TEST_MONEY_CONTRACT } from '../lib/stellar/deployment.ts';
import { loadContractRecord } from '../lib/stellar/server.ts';

import { HowItWorks } from './how-it-works.tsx';
import { VaultArea } from './vault-area.tsx';

/**
 * The first page: Legacy Vault, a vault for test XLM on Stellar's test network
 * that the heir can take when its owner stops checking in.
 *
 * A short masthead says what the app is and that its money is test money.
 * Under it is the working part (`vault-area.tsx`): the vault with its dial of
 * days, and the wallet. How it works (`how-it-works.tsx`), with what the app
 * shows about Stellar, is handed to the working part to go under the vault.
 *
 * `data-tellop-app-marker` is what Tellop looks for to know that the page has
 * really drawn. Keep it on the outermost element of the first page.
 *
 * The vault's contract is in `contracts/vault/`. Its address comes only from
 * its record, which Tellop writes when the person publishes: this page reads
 * the record on every request (never imports it) and hands the address, or
 * `null` before publishing, to the working part. The test XLM address for
 * copying comes from the kit's own constant, handed down from here too. The
 * server reaches no network.
 */
export const dynamic = 'force-dynamic';

export default async function Page() {
  const locale = getLocale();
  const record = await loadContractRecord('vault');
  const contractId = record.published ? record.contractId : null;

  return (
    <main className="vault-page" data-tellop-app-marker="ok">
      <div className="vault-shell">
        <header className="vault-opening">
          <div className="vault-opening-name">
            <Badge className="vault-opening-badge" variant="outline">
              {t('stellar.testNetwork', locale)}
            </Badge>
            <h1 className="vault-title font-heading">{t('app.title', locale)}</h1>
          </div>
          <div className="vault-opening-words">
            <p className="vault-lead">{t('app.tagline', locale)}</p>
            <p className="vault-about">{t('stellar.testMoneyApp', locale)}</p>
          </div>
        </header>

        <VaultArea contractId={contractId} locale={locale} testMoneyContract={TEST_MONEY_CONTRACT}>
          <HowItWorks locale={locale} />
        </VaultArea>
      </div>
    </main>
  );
}
