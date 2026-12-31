'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utilities/cn';

export type ToastVariant = 'info' | 'success' | 'warning' | 'danger' | 'error';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
}

interface ToastContextValue {
  notify: (toast: Omit<ToastMessage, 'id'>) => void;
  toast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastMessage[]>([]);

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = React.useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ notify, toast: notify, dismiss }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="no-print pointer-events-none fixed right-4 bottom-4 z-[var(--cg-z-toast)] flex w-full max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => {
          const variant = t.variant === 'error' ? 'danger' : (t.variant ?? 'info');
          return (
            <div
              key={t.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-2xl border bg-[var(--bg-surface)] p-3.5 shadow-[var(--cg-shadow-md)]',
                variant === 'success' && 'border-[var(--cg-success-border)]',
                variant === 'warning' && 'border-[var(--cg-warning-border)]',
                variant === 'danger' && 'border-[var(--cg-danger-border)]',
                variant === 'info' && 'border-[var(--border-subtle)]',
              )}
            >
              {variant === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cg-success-text)]" />
              ) : variant === 'danger' || variant === 'warning' ? (
                <AlertCircle
                  className={cn(
                    'mt-0.5 h-4 w-4 shrink-0',
                    variant === 'danger'
                      ? 'text-[var(--cg-danger-text)]'
                      : 'text-[var(--cg-warning-text)]',
                  )}
                />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cg-info-text)]" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-primary)]">{t.title}</p>
                {t.description ? (
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
