'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ErpShell } from '@/components/layout/erp-shell';
import { useAuth } from '@/providers/auth-provider';
import { getErpNavItemByPath } from '@/lib/permissions/navigation';

export default function ErpLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { principal, scopeOptions, selectedScopeKey, setSelectedScopeKey, logout } = useAuth();

  const activeNav = getErpNavItemByPath(pathname || '/erp/dashboard');
  const breadcrumbs = React.useMemo(() => {
    const items = [{ label: 'ERP', href: '/erp/dashboard' }];
    if (activeNav && activeNav.href !== '/erp/dashboard') {
      items.push({ label: activeNav.label, href: activeNav.href });
    } else {
      items.push({ label: 'Dashboard', href: '/erp/dashboard' });
    }
    return items;
  }, [activeNav]);

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <ErpShell
      principal={principal}
      breadcrumbs={breadcrumbs}
      scopeOptions={scopeOptions.map((o) => ({ value: o.key, label: o.label }))}
      selectedScopeId={selectedScopeKey}
      onScopeChange={setSelectedScopeKey}
      onLogout={() => void handleLogout()}
    >
      {children}
    </ErpShell>
  );
}
