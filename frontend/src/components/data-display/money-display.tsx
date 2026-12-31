'use client';

import * as React from 'react';
import { formatBdtAmount } from '@/lib/formatting/money';
import { useUiStore } from '@/lib/store/ui-store';
import { cn } from '@/lib/utilities/cn';

export interface MoneyDisplayProps {
  amount: string | null | undefined;
  currency?: string;
  showSymbol?: boolean;
  /** When true (default), masks monetary amount as ••••• if global hideAmounts preference is enabled. */
  respectPrivacy?: boolean;
  /** Explicit override for masking state. */
  masked?: boolean;
  className?: string;
}

export function MoneyDisplay({
  amount,
  currency = 'BDT',
  showSymbol = true,
  respectPrivacy = true,
  masked,
  className,
}: MoneyDisplayProps) {
  const hideAmounts = useUiStore((state) => state.hideAmounts);
  const isMasked = masked ?? (respectPrivacy && hideAmounts);

  if (isMasked) {
    return (
      <span
        aria-label="Amount hidden"
        className={cn('tabular-nums font-mono font-medium tracking-widest text-[var(--text-primary)]', className)}
      >
        •••••
      </span>
    );
  }

  return (
    <span className={cn('tabular-nums font-medium text-[var(--text-primary)]', className)}>
      {formatBdtAmount(amount, { currency, showSymbol })}
    </span>
  );
}
