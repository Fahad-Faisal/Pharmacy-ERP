import * as React from 'react';
import { cn } from '@/lib/utilities/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, hasError, error, ...props }, ref) => {
    const isInvalid = Boolean(hasError || error);
    return (
      <input
        ref={ref}
        aria-invalid={isInvalid || undefined}
        className={cn(
          'flex h-9 w-full rounded-xl border bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-colors focus:border-[var(--brand-primary)] disabled:cursor-not-allowed disabled:bg-[var(--bg-surface-subtle)] disabled:opacity-60',
          isInvalid
            ? 'border-[var(--cg-danger-text)]'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
