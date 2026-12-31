'use client';

import * as React from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utilities/cn';

export interface QuantityInputProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (nextValue: number) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function QuantityInput({
  value,
  min = 1,
  max = 999,
  onChange,
  ariaLabel = 'Quantity',
  disabled,
  className,
}: QuantityInputProps) {
  const decrement = () => onChange(Math.max(min, value - 1));
  const increment = () => onChange(Math.min(max, value + 1));

  return (
    <div
      className={cn(
        'inline-flex items-center overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]',
        className,
      )}
    >
      <button
        type="button"
        onClick={decrement}
        disabled={disabled || value <= min}
        aria-label={`Decrease ${ariaLabel}`}
        className="flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        aria-label={ariaLabel}
        min={min}
        max={max}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          const parsed = Number.parseInt(e.target.value, 10);
          if (!Number.isNaN(parsed)) {
            onChange(Math.min(max, Math.max(min, parsed)));
          }
        }}
        className="tabular-nums h-8 w-11 border-x border-[var(--border-subtle)] bg-transparent text-center text-xs font-semibold text-[var(--text-primary)]"
      />
      <button
        type="button"
        onClick={increment}
        disabled={disabled || value >= max}
        aria-label={`Increase ${ariaLabel}`}
        className="flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
