'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Lock } from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import type { PageAccessPredicate } from '@/lib/permissions/capabilities';
import { PermissionDenied } from '@/components/feedback/permission-denied';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export interface RouteGuardProps {
  predicate: PageAccessPredicate;
  requiredLabel?: string;
  children: React.ReactNode;
}

/**
 * UX-layer route access guard.
 * NEVER acts as the sole security control — backend RBAC and PostgreSQL RLS enforce
 * authorization independently on every API request.
 */
export function RouteGuard({ predicate, requiredLabel, children }: RouteGuardProps) {
  const pathname = usePathname();
  const { authenticated, isLoading, accountInactiveError, canAccess } = useAuth();

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Verifying session">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (accountInactiveError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <Lock className="h-8 w-8 text-[var(--cg-danger-text)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            Account Inactive
          </h2>
          <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
            {accountInactiveError}
          </p>
          <div className="mt-4">
            <Link href="/login">
              <Button variant="secondary" size="sm">
                Return to Sign In
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!authenticated && !predicate.allowedScopes.includes('PUBLIC')) {
    const loginHref = pathname ? `/login?next=${encodeURIComponent(pathname)}` : '/login';
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
            Sign in required
          </h2>
          <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
            Sign in with your verified CareGrid account to access this workspace.
          </p>
          <div className="mt-5 flex gap-2">
            <Link href={loginHref}>
              <Button variant="primary" size="sm">
                Sign In
              </Button>
            </Link>
            <Link href="/">
              <Button variant="secondary" size="sm">
                Public Storefront
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!canAccess(predicate)) {
    return (
      <PermissionDenied
        title="Access Restricted"
        description="Your current verified permissions or organization/location scope do not authorize access to this view. All API operations are independently enforced by the CareGrid backend."
        requiredCapability={requiredLabel}
      />
    );
  }

  return <>{children}</>;
}
