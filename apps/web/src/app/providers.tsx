'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { type ReactNode, useState } from 'react';
import { Toaster } from 'sonner';
import { RealtimeProvider } from '@/components/realtime-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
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
        },
      }),
  );
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      storageKey="helpdesk:theme"
      disableTransitionOnChange
    >
      <QueryClientProvider client={client}>
        <AuthProvider>
          <RealtimeProvider>
            <TooltipProvider>{children}</TooltipProvider>
          </RealtimeProvider>
        </AuthProvider>
        <Toaster position="bottom-right" visibleToasts={3} closeButton />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
