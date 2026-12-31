import * as React from 'react';
import { Check, Circle, Clock } from 'lucide-react';
import { cn } from '@/lib/utilities/cn';

export interface TimelineStep {
  id: string;
  title: string;
  description?: string;
  timestamp?: string;
  status: 'completed' | 'current' | 'upcoming';
}

export function OrderTimeline({
  steps,
  className,
}: {
  steps: readonly TimelineStep[];
  className?: string;
}) {
  return (
    <ol className={cn('space-y-4', className)} aria-label="Order timeline">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li key={step.id} className="relative flex gap-3 pb-1">
            {!isLast ? (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-6 left-3 h-full w-px',
                  step.status === 'completed'
                    ? 'bg-[var(--brand-primary)]'
                    : 'bg-[var(--border-subtle)]',
                )}
              />
            ) : null}
            <span
              className={cn(
                'relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border',
                step.status === 'completed' &&
                  'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white',
                step.status === 'current' &&
                  'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]',
                step.status === 'upcoming' &&
                  'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
              )}
            >
              {step.status === 'completed' ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : step.status === 'current' ? (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Circle className="h-2.5 w-2.5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">{step.title}</p>
                {step.timestamp ? (
                  <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                    {step.timestamp}
                  </span>
                ) : null}
              </div>
              {step.description ? (
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{step.description}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
