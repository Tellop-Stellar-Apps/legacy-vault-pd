'use client';

/**
 * A button that copies one piece of text, such as a wallet address, and says
 * whether it worked. The text itself is always on the page beside it, so a
 * browser that does not allow copying loses nothing: the person selects it.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Copy } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

export function CopyButton({ text, locale, children }: { readonly text: string; readonly locale: Locale; readonly children: ReactNode }) {
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <div className="vault-copy">
      <Button onClick={() => void copy()} size="sm" variant="outline">
        <Copy aria-hidden="true" data-icon="inline-start" />
        {children}
      </Button>
      <p aria-atomic="true" className="vault-note" role="status">
        {copied === 'copied' ? t('vault.copied', locale) : null}
        {copied === 'failed' ? t('vault.copyFailed', locale) : null}
      </p>
    </div>
  );
}
