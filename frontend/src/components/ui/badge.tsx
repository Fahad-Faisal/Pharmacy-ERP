import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utilities/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        neutral:
          'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]',
        brand:
          'bg-[var(--brand-primary-soft)] border-[var(--brand-primary-border)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]',
        success:
          'bg-[var(--cg-success-bg)] border-[var(--cg-success-border)] text-[var(--cg-success-text)]',
        positive:
          'bg-[var(--kpi-positive-bg)] border-transparent text-[var(--kpi-positive-text)]',
        warning:
          'bg-[var(--cg-warning-bg)] border-[var(--cg-warning-border)] text-[var(--cg-warning-text)]',
        danger:
          'bg-[var(--cg-danger-bg)] border-[var(--cg-danger-border)] text-[var(--cg-danger-text)]',
        negative:
          'bg-[var(--kpi-negative-bg)] border-transparent text-[var(--kpi-negative-text)]',
        info: 'bg-[var(--cg-info-bg)] border-[var(--cg-info-border)] text-[var(--cg-info-text)]',
        secondary:
          'bg-[var(--kpi-secondary-bg)] border-transparent text-[var(--kpi-secondary-text)]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
