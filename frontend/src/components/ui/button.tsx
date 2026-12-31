'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utilities/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-all duration-[var(--cg-motion-fast)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none whitespace-nowrap',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-dark)] shadow-[var(--cg-shadow-xs)]',
        secondary:
          'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] border border-[var(--brand-primary-border)] hover:opacity-90',
        outline:
          'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-subtle)]',
        ghost:
          'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
        destructive:
          'bg-[var(--cg-danger-text)] text-white hover:opacity-90 shadow-[var(--cg-shadow-xs)]',
        danger:
          'bg-[var(--cg-danger-text)] text-white hover:opacity-90 shadow-[var(--cg-shadow-xs)]',
      },
      size: {
        sm: 'h-8 px-3.5 text-xs',
        md: 'h-9 px-4 text-xs',
        lg: 'h-11 px-5 text-sm',
        touch: 'min-h-[44px] px-5 text-sm',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, isLoading, disabled, children, type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      >
        {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
