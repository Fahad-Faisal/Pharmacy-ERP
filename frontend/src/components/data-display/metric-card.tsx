'use client';

import * as React from 'react';
import { Card, CardContent } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { useUiStore } from '@/lib/store/ui-store';
import { cn } from '@/lib/utilities/cn';

export type MetricCardTone =
  | 'surface'
  | 'positive'
  | 'negative'
  | 'info'
  | 'secondary'
  | 'warning';

const TONE_SURFACE_CLASSES: Record<MetricCardTone, string> = {
  surface: 'bg-[var(--bg-surface)] border-[var(--border-subtle)]',
  positive: 'bg-[var(--kpi-positive-bg)] border-transparent',
  negative: 'bg-[var(--kpi-negative-bg)] border-transparent',
  info: 'bg-[var(--kpi-info-bg)] border-transparent',
  secondary: 'bg-[var(--kpi-secondary-bg)] border-transparent',
  warning: 'bg-[var(--kpi-warning-bg)] border-transparent',
};

const TONE_ICON_CLASSES: Record<MetricCardTone, string> = {
  surface: 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]',
  positive: 'bg-white/60 dark:bg-black/20 text-[var(--kpi-positive-text)]',
  negative: 'bg-white/60 dark:bg-black/20 text-[var(--kpi-negative-text)]',
  info: 'bg-white/60 dark:bg-black/20 text-[var(--kpi-info-text)]',
  secondary: 'bg-white/60 dark:bg-black/20 text-[var(--kpi-secondary-text)]',
  warning: 'bg-white/60 dark:bg-black/20 text-[var(--kpi-warning-text)]',
};

export interface MetricCardProps {
  label: string;
  value: React.ReactNode;
  helperText?: string;
  icon?: React.ReactNode;
  tone?: MetricCardTone;
  /** Masks rendered value with ••••• when global hideAmounts preference is enabled. */
  privacyMask?: boolean;
  isLoading?: boolean;
  className?: string;
}

export function MetricCard({
  label,
  value,
  helperText,
  icon,
  tone = 'surface',
  privacyMask = false,
  isLoading = false,
  className,
}: MetricCardProps) {
  const hideAmounts = useUiStore((state) => state.hideAmounts);
  const shouldMask = privacyMask && hideAmounts;

  return (
    <Card
      className={cn(
        'rounded-2xl transition-shadow hover:shadow-[var(--cg-shadow-sm)]',
        TONE_SURFACE_CLASSES[tone],
        className,
      )}
    >
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {label}
          </p>
          {isLoading ? (
            <Skeleton className="mt-2 h-7 w-24" />
          ) : (
            <div className="tabular-nums mt-1.5 text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {shouldMask ? (
                <span aria-label="Amount hidden" className="font-mono tracking-widest">
                  •••••
                </span>
              ) : (
                value
              )}
            </div>
          )}
          {helperText ? (
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{helperText}</p>
          ) : null}
        </div>
        {icon ? (
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
              TONE_ICON_CLASSES[tone],
            )}
          >
            {icon}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export interface MetricRingCardProps {
  label: string;
  ringValue: string | number;
  title: string;
  subtitle?: string;
  ringTone?: 'brand' | 'positive' | 'warning' | 'info' | 'secondary';
  isLoading?: boolean;
  className?: string;
}

const RING_TONE_CLASSES: Record<NonNullable<MetricRingCardProps['ringTone']>, string> = {
  brand: 'border-[var(--brand-primary)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]',
  positive: 'border-[var(--kpi-positive-text)] text-[var(--kpi-positive-text)]',
  warning: 'border-[var(--kpi-warning-text)] text-[var(--kpi-warning-text)]',
  info: 'border-[var(--kpi-info-text)] text-[var(--kpi-info-text)]',
  secondary: 'border-[var(--kpi-secondary-text)] text-[var(--kpi-secondary-text)]',
};

export function MetricRingCard({
  label,
  ringValue,
  title,
  subtitle,
  ringTone = 'brand',
  isLoading = false,
  className,
}: MetricRingCardProps) {
  return (
    <Card className={cn('rounded-2xl', className)}>
      <CardContent className="flex items-center gap-3.5 p-4">
        {isLoading ? (
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
        ) : (
          <div
            className={cn(
              'tabular-nums flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-4 bg-[var(--bg-surface-subtle)] text-xs font-bold',
              RING_TONE_CLASSES[ringTone],
            )}
          >
            {ringValue}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {label}
          </p>
          {isLoading ? (
            <Skeleton className="mt-1.5 h-5 w-28" />
          ) : (
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{title}</p>
          )}
          {subtitle ? (
            <p className="truncate text-xs text-[var(--text-secondary)]">{subtitle}</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
