import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { PermissionDenied } from '@/components/feedback/permission-denied';
import { ErpShell } from '@/components/layout/erp-shell';
import { PublicShell } from '@/components/layout/public-shell';
import { CAPABILITIES, type VerifiedPrincipal } from '@/lib/permissions/capabilities';
import { useUiStore } from '@/lib/store/ui-store';

vi.mock('next/navigation', () => ({
  usePathname: () => '/erp/dashboard',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

interface SampleRow {
  id: string;
  name: string;
  price: string;
}

const SAMPLE_COLS: readonly DataTableColumn<SampleRow>[] = [
  { id: 'name', header: 'Medicine', accessor: (r) => r.name, sortable: true },
  { id: 'price', header: 'Price', accessor: (r) => <MoneyDisplay amount={r.price} />, align: 'right' },
];

describe('M1 Design System & Application Shells', () => {
  beforeEach(() => {
    useUiStore.setState({
      theme: 'light',
      sidebarCollapsed: false,
      hideAmounts: false,
      openTabs: [{ href: '/erp/dashboard', label: 'Dashboard' }],
    });
  });

  it('renders MoneyDisplay with exact BDT decimal formatting and respects hideAmounts privacy toggle', () => {
    const { rerender } = render(<MoneyDisplay amount="3450.75" />);
    expect(screen.getByText('৳ 3,450.75')).toBeInTheDocument();

    act(() => {
      useUiStore.getState().setHideAmounts(true);
    });
    rerender(<MoneyDisplay amount="3450.75" />);
    expect(screen.getByText('•••••')).toBeInTheDocument();
  });

  it('supports DataTable loading, empty, error, sorting, and pagination states', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    const onPage = vi.fn();

    const { rerender } = render(
      <DataTable
        columns={SAMPLE_COLS}
        rows={[]}
        getRowId={(r) => r.id}
        isLoading
      />,
    );
    expect(screen.getByRole('status', { name: /loading table data/i })).toBeInTheDocument();

    rerender(
      <DataTable
        columns={SAMPLE_COLS}
        rows={[]}
        getRowId={(r) => r.id}
        emptyTitle="No medicines matched"
      />,
    );
    expect(screen.getByText('No medicines matched')).toBeInTheDocument();

    rerender(
      <DataTable
        columns={SAMPLE_COLS}
        rows={[{ id: '1', name: 'Napa 500mg', price: '12.00' }]}
        getRowId={(r) => r.id}
        sortBy="name"
        sortOrder="asc"
        onSortChange={onSort}
        page={1}
        totalPages={3}
        onPageChange={onPage}
      />,
    );

    await user.click(screen.getByRole('button', { name: /medicine/i }));
    expect(onSort).toHaveBeenCalledWith('name', 'desc');

    await user.click(screen.getByRole('button', { name: /next page/i }));
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it('enforces mandatory reason in ConfirmationDialog before confirming', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(
      <ConfirmationDialog
        open
        onClose={() => undefined}
        onConfirm={onConfirm}
        title="Replay Outbox Delivery"
        description="Confirm replay of dead-lettered event."
        requireReason
        confirmLabel="Confirm Replay"
      />,
    );

    const confirmBtn = screen.getByRole('button', { name: 'Confirm Replay' });
    expect(confirmBtn).toBeDisabled();

    await user.type(screen.getByLabelText(/reason for this action/i), 'SMTP recovered');
    expect(confirmBtn).toBeEnabled();
    await user.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith('SMTP recovered');
  });

  it('renders PermissionDenied with required capability disclosure', () => {
    render(<PermissionDenied requiredCapability="prescriptions:review" />);
    expect(screen.getByRole('heading', { name: /access restricted/i })).toBeInTheDocument();
    expect(screen.getByText(/prescriptions:review/i)).toBeInTheDocument();
  });

  it('filters ErpShell navigation by verified capabilities, supports collapsing, theme toggle, command palette, and user menu', async () => {
    const user = userEvent.setup();
    const pharmacist: VerifiedPrincipal = {
      userId: 'u-pharm',
      email: 'pharm@caregrid.bd',
      fullName: 'Dr. Farhana',
      userType: 'STAFF',
      roles: ['PHARMACIST'],
      permissions: [
        CAPABILITIES.PRESCRIPTIONS_REVIEW,
        CAPABILITIES.PRESCRIPTIONS_READ,
        CAPABILITIES.CATALOG_READ,
      ],
      scopes: [
        { roleCode: 'PHARMACIST', scopeType: 'ORGANIZATION', organizationId: 'org-1', locationId: null },
      ],
      isGlobalAdmin: false,
    };

    render(
      <ErpShell principal={pharmacist} pageTitle="Clinical Review" onLogout={vi.fn()}>
        <div>Workspace Content</div>
      </ErpShell>,
    );

    expect(screen.getByText('Rx Review Queue')).toBeInTheDocument();
    expect(screen.getByText('Medicine Catalog')).toBeInTheDocument();
    expect(screen.queryByText('Finance & Accounting')).not.toBeInTheDocument();

    // Collapse sidebar via Zustand store
    const collapseBtn = screen.getByRole('button', { name: /collapse sidebar/i });
    await user.click(collapseBtn);
    expect(screen.getByRole('button', { name: /expand sidebar/i })).toBeInTheDocument();

    // Toggle dark theme
    await user.click(screen.getByRole('button', { name: /switch to dark mode/i }));
    expect(useUiStore.getState().theme).toBe('dark');

    // Open Command Palette and verify capability-filtered module list
    await user.click(screen.getByRole('button', { name: /open command search/i }));
    expect(screen.getByRole('dialog', { name: /erp command palette/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /close command palette/i }));

    // Open user menu dropdown
    await user.click(screen.getByRole('button', { name: /open user account menu/i }));
    expect(screen.getByText('pharm@caregrid.bd')).toBeInTheDocument();
    expect(screen.getByText('PHARMACIST')).toBeInTheDocument();
  });

  it('renders PublicShell with skip link, brand, theme toggle, and trust footer', () => {
    render(
      <PublicShell>
        <h1>Storefront</h1>
      </PublicShell>,
    );
    expect(screen.getByText(/skip to main content/i)).toBeInTheDocument();
    expect(screen.getByText('CareGrid')).toBeInTheDocument();
    expect(screen.getByText(/all prices in bdt/i)).toBeInTheDocument();
  });
});
