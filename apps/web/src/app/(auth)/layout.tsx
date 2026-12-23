import Link from 'next/link';
import { type ReactNode } from 'react';
import { AuthShowcase } from '@/components/auth/auth-showcase';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';

/** Two columns: form on the left (~360 px) and a --bg-nav panel on the right (DESIGN §5.3). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh nav:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col px-[var(--pad)] py-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 rounded-md font-semibold">
            <Logo />
            Mesa de ayuda
          </Link>
          <ThemeToggle />
        </div>
        <main
          id="contenido"
          className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center py-10"
        >
          {children}
        </main>
      </div>
      <AuthShowcase />
    </div>
  );
}
