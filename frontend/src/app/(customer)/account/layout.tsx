'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PublicShell } from '@/components/layout/public-shell';
import { CUSTOMER_NAVIGATION_ITEMS } from '@/lib/permissions/navigation';
import { cn } from '@/lib/utilities/cn';

export default function CustomerAccountLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <PublicShell>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row">
          <aside className="w-full shrink-0 lg:w-60">
            <nav
              aria-label="Customer account navigation"
              className="flex flex-row gap-1.5 overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 lg:flex-col"
            >
              {CUSTOMER_NAVIGATION_ITEMS.map((item) => {
                const isActive =
                  item.href === '/account'
                    ? pathname === '/account'
                    : pathname === item.href || pathname?.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition-colors lg:rounded-xl',
                      isActive
                        ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </aside>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </PublicShell>
  );
}
