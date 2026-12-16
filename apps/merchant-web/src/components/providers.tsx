'use client';
import { ApiClientProvider, createApiClient, isApiClientError } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { I18nProvider } from '@ebalangay/i18n/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

function goToLogin() {
  if (window.location.pathname === '/login') return;
  const next = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

function createBrowserClient() {
  const client = createApiClient({
    baseUrl: '/api',
    platform: 'merchant-web',
    credentials: 'same-origin',
    // Tokens are httpOnly cookies that /api adds on the server.
    getToken: () => null,
    refreshToken: () => client.auth.refreshCookie().then(() => ''),
    onSessionExpired: goToLogin,
  });
  return client;
}

export function Providers({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [client] = useState(createBrowserClient);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // The API client already retries network failures.
            retry: (count, err) => !isApiClientError(err) && count < 1,
          },
        },
      }),
  );
  return (
    <I18nProvider locale={locale}>
      <QueryClientProvider client={queryClient}>
        <ApiClientProvider client={client}>{children}</ApiClientProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
}
