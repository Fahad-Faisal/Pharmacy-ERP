'use client';

import * as React from 'react';
import { cn } from '@/lib/utilities/cn';

export interface TabItem {
  id: string;
  label: string;
  badge?: string | number;
  content?: React.ReactNode;
}

export interface TabsProps {
  items: readonly TabItem[];
  defaultTabId?: string;
  activeTab?: string;
  onChange?: (tabId: string) => void;
  variant?: 'pill' | 'underline';
  className?: string;
}

export function Tabs({
  items,
  defaultTabId,
  activeTab,
  onChange,
  variant = 'pill',
  className,
}: TabsProps) {
  const [internalActiveId, setInternalActiveId] = React.useState(defaultTabId ?? items[0]?.id ?? '');
  const currentId = activeTab ?? internalActiveId;
  const activeItem = items.find((i) => i.id === currentId) ?? items[0];

  const handleSelect = (id: string) => {
    if (onChange) {
      onChange(id);
    } else {
      setInternalActiveId(id);
    }
  };

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div
        role="tablist"
        className={cn(
          variant === 'pill'
            ? 'inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-[var(--cg-shadow-xs)]'
            : 'flex flex-wrap gap-1 border-b border-[var(--border-subtle)]',
        )}
      >
        {items.map((item) => {
          const isActive = item.id === activeItem?.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSelect(item.id)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium transition-all',
                variant === 'pill'
                  ? cn(
                      'rounded-full px-3.5 py-1.5',
                      isActive
                        ? 'bg-[var(--brand-primary)] text-white shadow-[var(--cg-shadow-xs)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                    )
                  : cn(
                      'border-b-2 px-3 py-2',
                      isActive
                        ? 'border-[var(--brand-primary)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    ),
              )}
            >
              <span>{item.label}</span>
              {item.badge !== undefined ? (
                <span
                  className={cn(
                    'tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                    variant === 'pill' && isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]',
                  )}
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {activeItem?.content !== undefined ? <div role="tabpanel">{activeItem.content}</div> : null}
    </div>
  );
}

export function PillTabs(props: Omit<TabsProps, 'variant'>) {
  return <Tabs {...props} variant="pill" />;
}
