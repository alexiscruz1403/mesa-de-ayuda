'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { usePathname } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { Toaster } from 'sonner';
import { OfflineProvider } from '@/components/offline/offline-provider';
import { RealtimeProvider } from '@/components/realtime-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { UnsavedDialog } from '@/components/unsaved-dialog';
import { ApiRequestError } from '@/lib/api-client';
import { AuthProvider } from '@/lib/auth/auth-provider';

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Permission and validation errors do not get better by retrying.
            retry: (count, error) =>
              count < 1 &&
              !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500),
          },
          // Without a connection they fail right away. By default they would wait and run later,
          // when the person no longer expects it; what can wait goes to the outbox.
          mutations: { networkMode: 'always' },
        },
      }),
  );
  // The widget lives in other people's sites with its own token: it never starts a session.
  const isWidget = usePathname() === '/widget';
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      storageKey="helpdesk:theme"
      disableTransitionOnChange
    >
      <QueryClientProvider client={client}>
        {isWidget ? (
          children
        ) : (
          <AuthProvider>
            <OfflineProvider>
              <RealtimeProvider>
                <TooltipProvider>{children}</TooltipProvider>
                <UnsavedDialog />
              </RealtimeProvider>
            </OfflineProvider>
          </AuthProvider>
        )}
        <Toaster position="bottom-right" visibleToasts={3} closeButton />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
