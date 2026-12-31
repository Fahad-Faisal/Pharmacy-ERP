'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type UiTheme = 'light' | 'dark';

export interface WorkspaceTab {
  href: string;
  label: string;
}

export interface UiStoreState {
  theme: UiTheme;
  sidebarCollapsed: boolean;
  hideAmounts: boolean;
  openTabs: WorkspaceTab[];
  setTheme: (theme: UiTheme) => void;
  toggleTheme: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setHideAmounts: (hide: boolean) => void;
  toggleHideAmounts: () => void;
  openTab: (tab: WorkspaceTab) => void;
  closeTab: (href: string) => void;
  resetTabs: () => void;
}

const MAX_WORKSPACE_TABS = 8;

const DEFAULT_TABS: WorkspaceTab[] = [{ href: '/erp/dashboard', label: 'Dashboard' }];

/**
 * UI-only preference store persisted to localStorage.
 * Security invariant: NEVER store auth tokens, passwords, session cookies, or RBAC roles here.
 */
export const useUiStore = create<UiStoreState>()(
  persist(
    (set) => ({
      theme: 'light',
      sidebarCollapsed: false,
      hideAmounts: false,
      openTabs: DEFAULT_TABS,

      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => ({ theme: state.theme === 'dark' ? 'light' : 'dark' })),

      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

      setHideAmounts: (hideAmounts) => set({ hideAmounts }),
      toggleHideAmounts: () => set((state) => ({ hideAmounts: !state.hideAmounts })),

      openTab: (tab) =>
        set((state) => {
          const normalizedHref = tab.href.trim();
          if (!normalizedHref) return state;
          const existingIdx = state.openTabs.findIndex((t) => t.href === normalizedHref);
          if (existingIdx >= 0) {
            if (state.openTabs[existingIdx]?.label === tab.label) {
              return state;
            }
            const updated = [...state.openTabs];
            updated[existingIdx] = { href: normalizedHref, label: tab.label };
            return { openTabs: updated };
          }
          const next = [...state.openTabs, { href: normalizedHref, label: tab.label }];
          return {
            openTabs:
              next.length > MAX_WORKSPACE_TABS
                ? [next[0] ?? { href: '/erp/dashboard', label: 'Dashboard' }, ...next.slice(-(MAX_WORKSPACE_TABS - 1))]
                : next,
          };
        }),

      closeTab: (href) =>
        set((state) => {
          const remaining = state.openTabs.filter((t) => t.href !== href);
          return {
            openTabs: remaining.length > 0 ? remaining : DEFAULT_TABS,
          };
        }),

      resetTabs: () => set({ openTabs: DEFAULT_TABS }),
    }),
    {
      name: 'caregrid-ui-preferences',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        theme: state.theme,
        sidebarCollapsed: state.sidebarCollapsed,
        hideAmounts: state.hideAmounts,
        openTabs: state.openTabs,
      }),
    },
  ),
);
