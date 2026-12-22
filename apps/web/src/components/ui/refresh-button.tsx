'use client';

import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { withFreshReads } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Tooltip } from './tooltip';

/** A minimum spin, so it is clear that something happened even when the answer is instant. */
const MIN_SPIN_MS = 500;

/**
 * Asks for the data of the screen again (DESIGN §8), skipping the server cache. What is not on
 * screen is only marked as stale.
 */
export function RefreshButton({
  keys,
  className,
}: {
  keys: readonly QueryKey[];
  className?: string;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    const spin = new Promise((resolve) => setTimeout(resolve, MIN_SPIN_MS));
    try {
      await withFreshReads(() =>
        Promise.all(
          keys.map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }, { throwOnError: true }),
          ),
        ),
      );
    } catch {
      toast.error('No pudimos actualizar los datos. Probá de nuevo.');
    }
    await spin;
    setBusy(false);
  }

  return (
    <Tooltip label="Actualizar" side="bottom">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Actualizar"
        aria-busy={busy}
        // Not `disabled`: the focus would be lost while it spins.
        aria-disabled={busy}
        className={className}
        onClick={() => {
          if (!busy) void refresh();
        }}
      >
        <RefreshCw aria-hidden className={cn(busy && 'animate-spin')} />
      </Button>
    </Tooltip>
  );
}
