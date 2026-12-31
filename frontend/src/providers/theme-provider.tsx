'use client';

import * as React from 'react';
import { useUiStore } from '@/lib/store/ui-store';

/**
 * Synchronizes persisted UI theme preference with the root <html> `.dark` class
 * on the client without introducing SSR hydration mismatches.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useUiStore((state) => state.theme);

  React.useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.colorScheme = theme;
  }, [theme]);

  return <>{children}</>;
}
