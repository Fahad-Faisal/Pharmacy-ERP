import * as React from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { Button } from '../ui/button';

export interface PermissionDeniedProps {
  title?: string;
  description?: string;
  requiredCapability?: string;
  returnHref?: string;
  returnLabel?: string;
}

export function PermissionDenied({
  title = 'Access Restricted',
  description = 'Your CareGrid account does not have permission or organization scope to view this resource.',
  requiredCapability,
  returnHref = '/',
  returnLabel = 'Return to home',
}: PermissionDeniedProps) {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[var(--cg-warning-border)] bg-[var(--cg-warning-bg)] text-[var(--cg-warning-text)]">
        <ShieldAlert className="h-7 w-7" aria-hidden="true" />
      </div>
      <h1 className="mt-4 text-xl font-semibold text-[var(--text-primary)]">{title}</h1>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">{description}</p>
      {requiredCapability ? (
        <p className="mt-3 rounded-full bg-[var(--bg-surface-subtle)] px-3 py-1 font-mono text-xs text-[var(--text-primary)]">
          Required capability: {requiredCapability}
        </p>
      ) : null}
      <div className="mt-6">
        <Link href={returnHref}>
          <Button variant="primary">{returnLabel}</Button>
        </Link>
      </div>
    </div>
  );
}
