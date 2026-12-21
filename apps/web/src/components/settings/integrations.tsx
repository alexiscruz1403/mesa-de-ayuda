'use client';

import { Check, Copy } from 'lucide-react';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

/** The line a site pastes to have the chat, with this installation's address. */
export function WidgetSnippet() {
  const origin = useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin,
    () => '',
  );
  const [copied, setCopied] = useState(false);
  const code = `<script src="${origin}/widget.js" async></script>`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('No pudimos copiarlo. Seleccioná el código y copialo a mano.');
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-[550]">Código para tu sitio</p>
      <div className="flex items-center gap-2 rounded-md bg-surface-2 py-1.5 pr-1.5 pl-3 shadow-control">
        <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[12.5px] whitespace-nowrap">
          {code}
        </code>
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
      <p className="text-[12.5px] text-ink-3">
        Pegalo antes de {'</body>'}. Podés sumar data-position=&quot;left&quot; o
        data-label=&quot;Chat&quot;.{' '}
        <Link href="/demo" target="_blank" className="text-ink-2 underline underline-offset-2">
          Ver un sitio de ejemplo
        </Link>
      </p>
    </div>
  );
}
