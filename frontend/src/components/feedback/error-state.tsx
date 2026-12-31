import * as React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '@/lib/utilities/cn';

export interface ErrorStateProps {
  title?: string;
  message?: string;
  description?: string;
  correlationId?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  description,
  correlationId,
  onRetry,
  className,
}: ErrorStateProps) {
  const bodyText = message || description || 'An unexpected error occurred.';
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-[var(--cg-danger-border)] bg-[var(--cg-danger-bg)] px-6 py-8 text-center',
        className,
      )}
    >
      <AlertTriangle className="h-6 w-6 text-[var(--cg-danger-text)]" aria-hidden="true" />
      <h3 className="mt-2.5 text-sm font-semibold text-[var(--cg-danger-text)]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[var(--text-primary)]">{bodyText}</p>
      {correlationId ? (
        <p className="mt-2 font-mono text-[11px] text-[var(--text-secondary)]">
          Reference ID: {correlationId}
        </p>
      ) : null}
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
