import * as React from 'react';
import { cn } from '@/lib/utilities/cn';

export interface FormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-xs font-semibold text-[var(--text-primary)]">
        {label}
        {required ? (
          <span className="ml-0.5 text-[var(--cg-danger-text)]" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-medium text-[var(--cg-danger-text)]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-[var(--text-secondary)]">{hint}</p>
      ) : null}
    </div>
  );
}
