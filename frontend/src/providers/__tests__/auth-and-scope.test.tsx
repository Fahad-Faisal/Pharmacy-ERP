import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../auth-provider';
import { CartProvider, useCart } from '../cart-provider';
import { RouteGuard } from '@/components/shared/route-guard';
import { CAPABILITIES, type VerifiedPrincipal } from '@/lib/permissions/capabilities';

vi.mock('next/navigation', () => ({
  usePathname: () => '/erp/prescriptions',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const MULTI_ORG_PRINCIPAL: VerifiedPrincipal = {
  userId: 'u-ops',
  email: 'ops@caregrid.bd',
  fullName: 'Operations Lead',
  userType: 'STAFF',
  roles: ['OPS_MANAGER'],
  permissions: [CAPABILITIES.INVENTORY_READ, CAPABILITIES.ORDERS_READ_ALL],
  scopes: [
    { roleCode: 'OPS_MANAGER', scopeType: 'ORGANIZATION', organizationId: 'org-alpha', locationId: null },
    { roleCode: 'OPS_MANAGER', scopeType: 'ORGANIZATION', organizationId: 'org-beta', locationId: null },
  ],
  isGlobalAdmin: false,
};

function ScopeAndLogoutHarness({ queryClient }: { queryClient: QueryClient }) {
  const { scopeOptions, selectedScopeKey, setSelectedScopeKey, logout } = useAuth();
  return (
    <div>
      <span data-testid="active-scope">{selectedScopeKey}</span>
      <button
        type="button"
        onClick={() => {
          queryClient.setQueryData(['inventory', 'balances', { orgId: 'org-alpha' }], ['secret-alpha-stock']);
          const second = scopeOptions[1];
          if (second) setSelectedScopeKey(second.key);
        }}
      >
        Switch Org Scope
      </button>
      <button type="button" onClick={() => void logout()}>
        Logout Now
      </button>
    </div>
  );
}

function CartHarness() {
  const cart = useCart();
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          cart.addItem({
            productId: 'p1',
            brandName: 'Med A',
            requiresPrescription: false,
            indicativeUnitPriceBdt: '0.10',
          });
          cart.addItem({
            productId: 'p2',
            brandName: 'Med B',
            requiresPrescription: true,
            indicativeUnitPriceBdt: '0.20',
          });
        }}
      >
        Add Two
      </button>
      <span data-testid="subtotal">{cart.estimatedSubtotalBdt ?? 'none'}</span>
    </div>
  );
}

describe('AuthProvider Scope Isolation, Logout Cache Clearing & RouteGuard', () => {
  it('clears cached non-identity queries when switching organization scope and on logout', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { signedOut: true }, meta: null, correlationId: 'c1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider initialPrincipal={MULTI_ORG_PRINCIPAL}>
          <ScopeAndLogoutHarness queryClient={qc} />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Switch Org Scope' }));
    expect(qc.getQueryData(['inventory', 'balances', { orgId: 'org-alpha' }])).toBeUndefined();

    qc.setQueryData(['orders', 'list'], ['cached-order']);
    await user.click(screen.getByRole('button', { name: 'Logout Now' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/logout',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ 'X-CareGrid-Request': '1' }),
        }),
      );
    });
    expect(qc.getQueryData(['orders', 'list'])).toBeUndefined();
    fetchSpy.mockRestore();
  });

  it('blocks global admin without explicit prescriptions:review capability from pharmacist queue', () => {
    const adminNoRx: VerifiedPrincipal = {
      userId: 'u-admin',
      email: 'admin@caregrid.bd',
      fullName: 'Global Admin',
      userType: 'STAFF',
      roles: ['SYSTEM_ADMIN'],
      permissions: [CAPABILITIES.AUDIT_READ],
      scopes: [{ roleCode: 'SYSTEM_ADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
      isGlobalAdmin: true,
    };

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider initialPrincipal={adminNoRx}>
          <RouteGuard
            predicate={{
              capability: { allOf: [CAPABILITIES.PRESCRIPTIONS_REVIEW, CAPABILITIES.PRESCRIPTIONS_READ] },
              allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
              denyCustomerOnly: true,
            }}
          >
            <div>Sensitive Clinical Queue</div>
          </RouteGuard>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByText('Sensitive Clinical Queue')).not.toBeInTheDocument();
    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
  });

  it('computes CartProvider estimated subtotal using exact BigInt poisha math', async () => {
    const user = userEvent.setup();
    render(
      <CartProvider>
        <CartHarness />
      </CartProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Add Two' }));
    expect(screen.getByTestId('subtotal')).toHaveTextContent('0.30');
  });
});
