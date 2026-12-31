'use client';

import * as React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import { Select } from '@/components/ui/select';

export function ScopeMismatchBanner({ message }: { message?: string }) {
  const { scopeOptions, selectedScopeKey, setSelectedScopeKey } = useAuth();

  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-2xl border border-[var(--cg-warning-border)] bg-[var(--cg-warning-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert
          className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cg-warning-text)]"
          aria-hidden="true"
        />
        <div>
          <p className="text-xs font-semibold text-[var(--cg-warning-text)]">
            Organization / Location Scope Mismatch (403 FORBIDDEN_SCOPE)
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-primary)]">
            {message ||
              'Your active session remains valid, but the requested resource belongs to a different organization or warehouse scope. Select an authorized scope below.'}
          </p>
        </div>
      </div>
      {scopeOptions.length > 0 ? (
        <Select
          aria-label="Switch active organization or location scope"
          value={selectedScopeKey}
          onChange={(e) => setSelectedScopeKey(e.target.value)}
          options={scopeOptions.map((o) => ({ value: o.key, label: o.label }))}
          className="w-full sm:w-56"
        />
      ) : null}
    </div>
  );
}
