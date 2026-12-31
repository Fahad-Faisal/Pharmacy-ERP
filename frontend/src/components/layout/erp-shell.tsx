'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileHeart,
  Handshake,
  HeartPulse,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  Sun,
  Tags,
  Truck,
  UserCog,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import {
  ERP_NAV_SECTIONS,
  filterNavigationForPrincipal,
  getErpNavItemByPath,
  type ErpNavItem,
  type NavSectionId,
} from '@/lib/permissions/navigation';
import type { VerifiedPrincipal } from '@/lib/permissions/capabilities';
import { useUiStore } from '@/lib/store/ui-store';
import { Breadcrumbs, type BreadcrumbItem } from '../ui/breadcrumbs';
import { Badge } from '../ui/badge';
import { Drawer } from '../ui/drawer';
import { Select, type SelectOption } from '../ui/select';
import { cn } from '@/lib/utilities/cn';

const ICON_MAP: Record<ErpNavItem['icon'], React.ComponentType<{ className?: string }>> = {
  'layout-dashboard': LayoutDashboard,
  'building-2': Building2,
  pill: Pill,
  tags: Tags,
  users: Users,
  'file-heart': FileHeart,
  'shopping-bag': ShoppingBag,
  boxes: Boxes,
  truck: Truck,
  warehouse: Warehouse,
  handshake: Handshake,
  'package-check': PackageCheck,
  'map-pin': MapPin,
  'credit-card': CreditCard,
  'rotate-ccw': RotateCcw,
  landmark: Landmark,
  'book-open': BookOpen,
  'user-cog': UserCog,
  bell: Bell,
  'bar-chart-3': BarChart3,
  'shield-check': ShieldCheck,
  'clipboard-list': ClipboardList,
};

function getInitials(fullName: string | null | undefined): string {
  if (!fullName) return 'CG';
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CG';
  if (parts.length === 1) return (parts[0] ?? 'CG').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

export interface ErpShellProps {
  principal: VerifiedPrincipal | null;
  breadcrumbs?: readonly BreadcrumbItem[];
  pageTitle?: string;
  pageActions?: React.ReactNode;
  scopeOptions?: readonly SelectOption[];
  selectedScopeId?: string;
  onScopeChange?: (scopeId: string) => void;
  onLogout?: () => void;
  children: React.ReactNode;
}

export function ErpShell({
  principal,
  breadcrumbs,
  pageTitle,
  pageActions,
  scopeOptions = [],
  selectedScopeId = '',
  onScopeChange,
  onLogout,
  children,
}: ErpShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const openTabs = useUiStore((s) => s.openTabs);
  const openTab = useUiStore((s) => s.openTab);
  const closeTab = useUiStore((s) => s.closeTab);

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [commandQuery, setCommandQuery] = React.useState('');
  const [activeCommandIdx, setActiveCommandIdx] = React.useState(0);
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);

  const userMenuRef = React.useRef<HTMLDivElement | null>(null);
  const commandInputRef = React.useRef<HTMLInputElement | null>(null);

  const navItems = React.useMemo(() => filterNavigationForPrincipal(principal), [principal]);

  const groupedNav = React.useMemo(() => {
    const groups = new Map<NavSectionId, ErpNavItem[]>();
    for (const item of navItems) {
      const list = groups.get(item.section) ?? [];
      list.push(item);
      groups.set(item.section, list);
    }
    return Array.from(groups.entries());
  }, [navItems]);

  // Auto-append visited ERP route to workspace tabs
  React.useEffect(() => {
    if (!pathname) return;
    const matched = getErpNavItemByPath(pathname);
    if (matched) {
      openTab({ href: matched.href, label: matched.label });
    }
  }, [pathname, openTab]);

  const openCommandPalette = React.useCallback(() => {
    setCommandQuery('');
    setActiveCommandIdx(0);
    setCommandOpen(true);
  }, []);

  const toggleCommandPalette = React.useCallback(() => {
    setCommandOpen((prev) => {
      if (!prev) {
        setCommandQuery('');
        setActiveCommandIdx(0);
      }
      return !prev;
    });
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleCommandPalette();
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCommandPalette]);

  // Focus search input when Command Palette opens
  React.useEffect(() => {
    if (!commandOpen) return;
    const timer = setTimeout(() => commandInputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [commandOpen]);

  // Close user menu on outside click
  React.useEffect(() => {
    if (!userMenuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [userMenuOpen]);

  const filteredCommandItems = React.useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        ERP_NAV_SECTIONS[item.section].toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q),
    );
  }, [navItems, commandQuery]);

  // Keep permitted workspace tabs strictly aligned with current principal
  const permittedHrefs = React.useMemo(() => new Set(navItems.map((i) => i.href)), [navItems]);
  const visibleTabs = React.useMemo(() => {
    if (permittedHrefs.size === 0) return openTabs;
    const filtered = openTabs.filter((tab) => permittedHrefs.has(tab.href));
    return filtered.length > 0 ? filtered : openTabs.slice(0, 1);
  }, [openTabs, permittedHrefs]);

  // Mobile floating bottom dock items (up to 4 permitted primary modules)
  const dockItems = React.useMemo(() => {
    const preferredOrder = ['dashboard', 'orders', 'prescriptions', 'inventory', 'notifications'];
    const selected: ErpNavItem[] = [];
    for (const id of preferredOrder) {
      const found = navItems.find((item) => item.id === id);
      if (found && selected.length < 4) {
        selected.push(found);
      }
    }
    for (const item of navItems) {
      if (selected.length >= 4) break;
      if (!selected.some((s) => s.id === item.id)) {
        selected.push(item);
      }
    }
    return selected;
  }, [navItems]);

  const activeScopeLabel = React.useMemo(() => {
    const matched = scopeOptions.find((o) => o.value === selectedScopeId);
    return matched?.label ?? principal?.roles[0] ?? 'Operations';
  }, [scopeOptions, selectedScopeId, principal]);

  const handleSelectCommandItem = (item: ErpNavItem) => {
    openTab({ href: item.href, label: item.label });
    setCommandOpen(false);
    router.push(item.href);
  };

  const handleCloseTab = (e: React.MouseEvent, href: string) => {
    e.preventDefault();
    e.stopPropagation();
    const isClosingActive = pathname === href || pathname?.startsWith(`${href}/`);
    const remaining = visibleTabs.filter((t) => t.href !== href);
    closeTab(href);
    if (isClosingActive && remaining.length > 0) {
      const nextTarget = remaining[remaining.length - 1];
      if (nextTarget) router.push(nextTarget.href);
    }
  };

  const renderSidebarNavLinks = (compact: boolean, variant: 'dark' | 'surface', onSelect?: () => void) => (
    <nav aria-label="ERP navigation" className="space-y-5">
      {groupedNav.map(([sectionId, items]) => (
        <div key={sectionId} className="space-y-1">
          {!compact ? (
            <p
              className={cn(
                'px-3 text-[10px] font-semibold uppercase tracking-widest',
                variant === 'dark' ? 'text-white/45' : 'text-[var(--text-secondary)]',
              )}
            >
              {ERP_NAV_SECTIONS[sectionId]}
            </p>
          ) : null}
          {items.map((item) => {
            const Icon = ICON_MAP[item.icon];
            const isActive = pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => onSelect?.()}
                title={compact ? item.label : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-[var(--brand-primary)] text-white shadow-[var(--cg-shadow-xs)]'
                    : variant === 'dark'
                      ? 'text-white/75 hover:bg-[var(--bg-sidebar-hover)] hover:text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                  compact && 'justify-center px-2',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!compact ? <span className="truncate">{item.label}</span> : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#erp-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[var(--brand-primary)] focus:px-4 focus:py-2 focus:text-xs font-semibold focus:text-white"
      >
        Skip to ERP workspace
      </a>

      {/* ZONE 1: Collapsible Deep Dark Anchor Sidebar */}
      <aside
        className={cn(
          'no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--bg-sidebar-border)] bg-[var(--bg-sidebar)] text-white transition-[width] duration-[var(--cg-motion-base)] md:flex',
          sidebarCollapsed ? 'w-[76px]' : 'w-[248px]',
        )}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-[var(--bg-sidebar-border)] px-3.5">
          <Link href="/erp/dashboard" className="flex min-w-0 items-center gap-2.5 overflow-hidden">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)] text-white shadow-sm">
              <HeartPulse className="h-4 w-4" aria-hidden="true" />
            </span>
            {!sidebarCollapsed ? (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-bold tracking-tight text-white">
                  CareGrid ERP
                </span>
                <span className="block truncate text-[10px] font-medium uppercase tracking-wider text-white/55">
                  {activeScopeLabel}
                </span>
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/70 transition-colors hover:bg-[var(--bg-sidebar-hover)] hover:text-white"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Organization / Location Scope Switcher */}
        {!sidebarCollapsed && scopeOptions.length > 0 && onScopeChange ? (
          <div className="border-b border-[var(--bg-sidebar-border)] px-3.5 py-3">
            <label
              htmlFor="erp-sidebar-scope"
              className="mb-1 block text-[10px] font-semibold uppercase tracking-widest text-white/45"
            >
              Active Scope
            </label>
            <select
              id="erp-sidebar-scope"
              aria-label="Active organization or location scope"
              value={selectedScopeId}
              onChange={(e) => onScopeChange(e.target.value)}
              className="h-8 w-full rounded-xl border border-[var(--bg-sidebar-border)] bg-[var(--bg-sidebar-hover)] px-2.5 text-xs text-white outline-none focus:border-[var(--brand-primary)]"
            >
              {scopeOptions.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-zinc-900 text-white">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto px-3 py-4">
          {renderSidebarNavLinks(sidebarCollapsed, 'dark')}
        </div>

        {/* Fixed Footer */}
        <div className="space-y-1 border-t border-[var(--bg-sidebar-border)] p-3">
          <Link
            href="/"
            title={sidebarCollapsed ? 'Public Pharmacy Store' : undefined}
            className={cn(
              'flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-white/75 transition-colors hover:bg-[var(--bg-sidebar-hover)] hover:text-white',
              sidebarCollapsed && 'justify-center px-2',
            )}
          >
            <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed ? <span className="truncate">Public Pharmacy Store</span> : null}
          </Link>
          {onLogout && principal ? (
            <button
              type="button"
              onClick={onLogout}
              title={sidebarCollapsed ? 'Sign out' : undefined}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/15 hover:text-rose-200',
                sidebarCollapsed && 'justify-center px-2',
              )}
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed ? <span className="truncate">Sign Out</span> : null}
            </button>
          ) : null}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      <Drawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        title="CareGrid ERP Menu"
      >
        <div className="space-y-4">
          {scopeOptions.length > 0 && onScopeChange ? (
            <Select
              aria-label="Active organization or location scope (mobile)"
              options={scopeOptions}
              value={selectedScopeId}
              onChange={(e) => onScopeChange(e.target.value)}
            />
          ) : null}
          {renderSidebarNavLinks(false, 'surface', () => setMobileNavOpen(false))}
          <hr className="border-[var(--border-subtle)]" />
          <div className="space-y-1">
            <Link
              href="/"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <Store className="h-4 w-4" aria-hidden="true" />
              Public Pharmacy Store
            </Link>
            {onLogout && principal ? (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onLogout();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--cg-danger-text)] hover:bg-[var(--cg-danger-bg)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign Out
              </button>
            ) : null}
          </div>
        </div>
      </Drawer>

      {/* ZONE 2: Sticky Blurred Header + Workspace Tabs + Main Canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open ERP menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              {breadcrumbs && breadcrumbs.length > 0 ? (
                <Breadcrumbs items={breadcrumbs} />
              ) : (
                <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  CareGrid Operations
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Command Palette Search Pill */}
              <button
                type="button"
                onClick={openCommandPalette}
                aria-label="Open command search"
                className="hidden cursor-pointer items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] shadow-[var(--cg-shadow-xs)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)] lg:inline-flex"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Jump to module...</span>
                <kbd className="rounded-md bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                  ⌘K
                </kbd>
              </button>

              <button
                type="button"
                onClick={openCommandPalette}
                aria-label="Search modules"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] lg:hidden"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>

              {/* Live Status Pill */}
              <span
                className="hidden items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] sm:inline-flex"
                title="Connected to CareGrid live backend APIs"
              >
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                Live
              </span>

              {/* Circular Light/Dark Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)]"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {/* Notifications Link */}
              <Link
                href="/erp/notifications"
                aria-label="Notifications"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
              </Link>

              {/* User Avatar Pill & Dropdown */}
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Open user account menu"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 pr-2.5 pl-1 text-left transition-colors hover:border-[var(--brand-primary)]"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[11px] font-bold text-white">
                    {getInitials(principal?.fullName)}
                  </span>
                  <span className="hidden max-w-[120px] truncate text-xs font-semibold text-[var(--text-primary)] sm:inline">
                    {principal?.fullName ?? 'Guest'}
                  </span>
                  <ChevronDown
                    className="hidden h-3.5 w-3.5 text-[var(--text-secondary)] sm:inline"
                    aria-hidden="true"
                  />
                </button>

                {userMenuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-2 w-60 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-xl"
                  >
                    <div className="space-y-1 border-b border-[var(--border-subtle)] pb-3">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {principal?.fullName ?? 'Unauthenticated'}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-secondary)]">
                        {principal?.email ?? 'Sign in required'}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]">
                          {principal?.roles[0] ?? 'NO ROLE'}
                        </span>
                        {principal?.isGlobalAdmin ? <Badge variant="brand">Admin</Badge> : null}
                      </div>
                    </div>

                    <div className="mt-2 space-y-1">
                      <Link
                        href="/erp/notifications"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                        Notifications
                      </Link>
                      <Link
                        href="/"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <Store className="h-3.5 w-3.5" aria-hidden="true" />
                        Public Storefront
                      </Link>
                      {onLogout && principal ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onLogout();
                          }}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--cg-danger-text)] hover:bg-[var(--cg-danger-bg)]"
                        >
                          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                          Sign Out
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Closeable Workspace Tabs Strip */}
          <div className="hidden items-center gap-1.5 overflow-x-auto border-t border-[var(--border-subtle)]/70 px-4 py-1.5 sm:flex sm:px-6">
            {visibleTabs.map((tab) => {
              const isActive = pathname === tab.href || pathname?.startsWith(`${tab.href}/`);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={cn(
                    'group inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                    isActive
                      ? 'border-[var(--brand-primary-border)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--cg-shadow-xs)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      isActive ? 'bg-[var(--brand-primary)]' : 'bg-[var(--border-strong)]',
                    )}
                    aria-hidden="true"
                  />
                  <span className="max-w-[140px] truncate">{tab.label}</span>
                  {visibleTabs.length > 1 ? (
                    <button
                      type="button"
                      onClick={(e) => handleCloseTab(e, tab.href)}
                      aria-label={`Close ${tab.label} tab`}
                      className="ml-0.5 rounded-full p-0.5 text-[var(--text-secondary)] opacity-70 hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] hover:opacity-100"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label="Open new workspace tab"
              title="Open ERP module (⌘K)"
              className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-dashed border-[var(--border-strong)] text-[var(--text-secondary)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main
          id="erp-main-content"
          className="mx-auto w-full max-w-7xl flex-1 p-4 pb-24 sm:p-6 md:pb-8"
        >
          {pageTitle || pageActions ? (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              {pageTitle ? (
                <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {pageTitle}
                </h1>
              ) : null}
              {pageActions ? <div className="flex items-center gap-2">{pageActions}</div> : null}
            </div>
          ) : null}
          {children}
        </main>
      </div>

      {/* ZONE 3: Floating Mobile Bottom Dock */}
      <nav
        aria-label="Mobile quick navigation"
        className="no-print fixed right-3 bottom-3 left-3 z-40 flex items-center justify-around rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-2 py-1.5 shadow-xl backdrop-blur-md md:hidden"
      >
        {dockItems.map((item) => {
          const Icon = ICON_MAP[item.icon];
          const isActive = pathname === item.href || pathname?.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10px] font-semibold transition-colors',
                isActive
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="max-w-[64px] truncate">{item.label.split(' ')[0]}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open full ERP menu"
          className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {/* Command Palette Modal (⌘K / Ctrl+K) */}
      {commandOpen ? (
        <div
          className="no-print fixed inset-0 z-[var(--cg-z-modal)] flex items-start justify-center bg-black/55 px-4 pt-20 backdrop-blur-xs"
          role="presentation"
          onClick={() => setCommandOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="ERP Command Palette"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
              <input
                ref={commandInputRef}
                type="text"
                value={commandQuery}
                onChange={(e) => {
                  setCommandQuery(e.target.value);
                  setActiveCommandIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveCommandIdx((prev) =>
                      filteredCommandItems.length > 0 ? (prev + 1) % filteredCommandItems.length : 0,
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveCommandIdx((prev) =>
                      filteredCommandItems.length > 0
                        ? (prev - 1 + filteredCommandItems.length) % filteredCommandItems.length
                        : 0,
                    );
                  } else if (e.key === 'Enter') {
                    const target = filteredCommandItems[activeCommandIdx];
                    if (target) {
                      e.preventDefault();
                      handleSelectCommandItem(target);
                    }
                  }
                }}
                placeholder="Search authorized ERP modules..."
                className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                aria-label="Close command palette"
                className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filteredCommandItems.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-[var(--text-secondary)]">
                  No authorized ERP modules match &ldquo;{commandQuery}&rdquo;.
                </p>
              ) : (
                filteredCommandItems.map((item, idx) => {
                  const Icon = ICON_MAP[item.icon];
                  const isHighlighted = idx === activeCommandIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectCommandItem(item)}
                      onMouseEnter={() => setActiveCommandIdx(idx)}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors',
                        isHighlighted
                          ? 'bg-[var(--brand-primary)] text-white'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]',
                      )}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      <span
                        className={cn(
                          'text-[10px] font-medium uppercase tracking-wider',
                          isHighlighted ? 'text-white/80' : 'text-[var(--text-secondary)]',
                        )}
                      >
                        {ERP_NAV_SECTIONS[item.section]}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
