'use client';

import * as React from 'react';
import Link from 'next/link';
import { Activity, CheckCircle2, HeartPulse, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useUiStore } from '@/lib/store/ui-store';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);

  return (
    <div className="dotted-canvas relative flex min-h-screen flex-col items-center justify-center px-4 py-10 text-[var(--text-primary)]">
      <div className="fixed top-4 right-4 z-20">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-sm transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)]"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <main
        id="main-content"
        className="w-full max-w-4xl overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl md:grid md:grid-cols-12"
      >
        {/* Left Brand Panel (Deep Dark Anchor) */}
        <div className="flex flex-col justify-between gap-8 bg-[var(--bg-sidebar)] p-7 text-white md:col-span-5 md:p-9">
          <div className="space-y-6">
            <Link href="/" className="inline-flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--brand-primary)] text-white shadow-sm">
                <HeartPulse className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="leading-tight">
                <span className="block text-base font-bold tracking-tight text-white">
                  CareGrid
                </span>
                <span className="block text-[11px] font-medium uppercase tracking-wider text-white/60">
                  Pharmacy &amp; Healthcare ERP
                </span>
              </span>
            </Link>

            <div className="space-y-2">
              <h1 className="text-xl font-bold tracking-tight text-white">
                Clinical precision for modern pharmacy care.
              </h1>
              <p className="text-xs leading-relaxed text-white/70">
                Unified online medicine ordering, verified pharmacist prescription review, and
                FEFO multi-warehouse ERP operations across Bangladesh.
              </p>
            </div>

            <ul className="space-y-3 text-xs text-white/80">
              <li className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cg-brand-500)]"
                  aria-hidden="true"
                />
                <span>Verified pharmacist prescription validation &amp; private document custody</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Activity
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cg-brand-500)]"
                  aria-hidden="true"
                />
                <span>Real-time batch FEFO tracking, warehouse fulfillment &amp; delivery</span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cg-brand-500)]"
                  aria-hidden="true"
                />
                <span>Strict server-enforced RBAC &amp; PostgreSQL tenant isolation</span>
              </li>
            </ul>
          </div>

          <div className="border-t border-white/10 pt-4 text-[11px] text-white/55">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--cg-brand-500)]" aria-hidden="true" />
              <span>Secured via Supabase OIDC &amp; HttpOnly server sessions</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="flex flex-col justify-center bg-[var(--bg-surface)] p-6 sm:p-9 md:col-span-7">
          {children}
        </div>
      </main>

      <p className="mt-6 text-center text-xs text-[var(--text-secondary)]">
        <Link
          href="/"
          className="font-medium text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:underline"
        >
          ← Return to CareGrid Public Storefront
        </Link>
      </p>
    </div>
  );
}
