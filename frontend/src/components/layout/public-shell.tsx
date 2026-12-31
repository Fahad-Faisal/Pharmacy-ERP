'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { HeartPulse, LogOut, Menu, Moon, ShieldCheck, ShoppingBag, Sun, User } from 'lucide-react';
import { Button } from '../ui/button';
import { Drawer } from '../ui/drawer';
import { SearchInput } from '../ui/search-input';
import { Badge } from '../ui/badge';
import { useOptionalAuth } from '@/providers/auth-provider';
import { useOptionalCart } from '@/providers/cart-provider';
import { useUiStore } from '@/lib/store/ui-store';
import { isErpStaffPrincipal } from '@/lib/permissions/capabilities';

export interface PublicShellProps {
  children: React.ReactNode;
  onMedicineSearch?: (query: string) => void;
}

const PUBLIC_NAV = [
  { label: 'Medicines', href: '/medicines' },
  { label: 'Categories', href: '/categories' },
  { label: 'Pharmacies & Pickup', href: '/pharmacies' },
  { label: 'About', href: '/about' },
  { label: 'Contact', href: '/contact' },
];

export function PublicShell({ children, onMedicineSearch }: PublicShellProps) {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState('');

  const auth = useOptionalAuth();
  const cart = useOptionalCart();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    if (onMedicineSearch) {
      onMedicineSearch(trimmed);
      return;
    }
    const target = trimmed ? `/medicines?search=${encodeURIComponent(trimmed)}` : '/medicines';
    setMobileMenuOpen(false);
    router.push(target);
  };

  const handleLogout = async () => {
    if (!auth) return;
    await auth.logout();
    router.push('/login');
  };

  const isStaff = isErpStaffPrincipal(auth?.principal);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[var(--brand-primary)] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <header className="no-print sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--brand-primary)] text-white shadow-sm">
                <HeartPulse className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                  CareGrid
                </span>
                <span className="text-[11px] font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]">
                  Pharmacy &amp; Healthcare ERP
                </span>
              </span>
            </Link>
          </div>

          <form
            onSubmit={handleSearchSubmit}
            className="hidden max-w-sm flex-1 md:block"
            role="search"
            aria-label="Search medicines"
          >
            <SearchInput
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onClear={() => setSearchTerm('')}
              placeholder="Search medicines by brand or generic..."
            />
          </form>

          <nav aria-label="Primary" className="hidden items-center gap-1.5 lg:flex">
            {PUBLIC_NAV.slice(0, 3).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                {item.label}
              </Link>
            ))}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)]"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <Link
              href="/account/orders"
              aria-label={`Cart and orders (${cart?.totalItemCount ?? 0} items)`}
              className="relative inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              {cart && cart.totalItemCount > 0 ? (
                <Badge variant="brand">{cart.totalItemCount}</Badge>
              ) : null}
            </Link>

            {auth?.authenticated ? (
              <>
                <Link href="/account">
                  <Button variant="ghost" size="sm">
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
                    My Account
                  </Button>
                </Link>
                {isStaff ? (
                  <Link href="/erp/dashboard">
                    <Button variant="primary" size="sm">
                      ERP Workspace
                    </Button>
                  </Link>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleLogout()}
                  aria-label="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </>
            ) : (
              <>
                <Link href="/login">
                  <Button variant="secondary" size="sm">
                    Sign In
                  </Button>
                </Link>
                <Link href="/erp/dashboard">
                  <Button variant="primary" size="sm">
                    Staff Portal
                  </Button>
                </Link>
              </>
            )}
          </nav>

          {/* Compact mobile theme toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] lg:hidden"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="CareGrid Navigation"
      >
        <div className="space-y-4">
          <form onSubmit={handleSearchSubmit} role="search" aria-label="Search medicines">
            <SearchInput
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onClear={() => setSearchTerm('')}
              placeholder="Search medicines..."
            />
          </form>
          <nav aria-label="Mobile primary" className="flex flex-col gap-1">
            {PUBLIC_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--brand-primary-soft)]"
              >
                {item.label}
              </Link>
            ))}
            <hr className="my-2 border-[var(--border-subtle)]" />
            {auth?.authenticated ? (
              <>
                <Link
                  href="/account"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--brand-primary-soft)]"
                >
                  My Account
                </Link>
                <Link
                  href="/account/orders"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--brand-primary-soft)]"
                >
                  Orders &amp; Cart ({cart?.totalItemCount ?? 0})
                </Link>
                {isStaff ? (
                  <Link
                    href="/erp/dashboard"
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-xl px-3 py-2.5 text-xs font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:bg-[var(--brand-primary-soft)]"
                  >
                    ERP Workspace
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleLogout();
                  }}
                  className="rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[var(--cg-danger-text)] hover:bg-[var(--cg-danger-bg)]"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--brand-primary-soft)]"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--brand-primary-soft)]"
                >
                  Create Customer Account
                </Link>
                <Link
                  href="/erp/dashboard"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-xs font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:bg-[var(--brand-primary-soft)]"
                >
                  Staff Portal
                </Link>
              </>
            )}
          </nav>
        </div>
      </Drawer>

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <footer className="no-print border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 px-4 py-8 text-xs text-[var(--text-secondary)] sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className="h-4 w-4 text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]"
              aria-hidden="true"
            />
            <span>
              CareGrid Pharmacy ERP — Serving Dhaka, Gazipur &amp; Bangladesh. All prices in BDT.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/about" className="hover:text-[var(--text-primary)]">
              About &amp; Safety
            </Link>
            <Link href="/pharmacies" className="hover:text-[var(--text-primary)]">
              Pickup Points
            </Link>
            <Link href="/contact" className="hover:text-[var(--text-primary)]">
              Support
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
