'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { apiRequest } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/api/errors';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface CustomerSupportRow {
  id: string;
  customerCode: string;
  fullName: string;
  email: string;
  phone?: string | null;
  orderCount?: number;
  status: string;
  createdAt?: string;
}

function ErpCustomersContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  const query = useQuery({
    queryKey: ['customers', 'directory', activeScope, { page, limit: 25, search, statusFilter }] as const,
    queryFn: () =>
      apiRequest<{ items?: CustomerSupportRow[] } | CustomerSupportRow[], PaginationMeta | null>(
        '/customers',
        {
          query: {
            page,
            limit: 25,
            search: search.trim() || undefined,
            status: statusFilter || undefined,
          },
          scope: activeScope,
        },
      ),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED' }) =>
      apiRequest(`/customers/${id}/status`, {
        method: 'PATCH',
        body: { status },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customers', 'directory'] });
      toast({ variant: 'success', title: 'Customer status updated' });
    },
    onError: (e) =>
      toast({
        variant: 'error',
        title: 'Status update failed',
        description: e instanceof Error ? e.message : '',
      }),
  });

  const rows: CustomerSupportRow[] = Array.isArray(query.data?.data)
    ? query.data.data
    : (query.data?.data?.items ?? []);
  const totalPages = query.data?.meta?.totalPages ?? 1;
  const canManage = hasPermission(CAPABILITIES.ORDERS_MANAGE);

  const handleExportCsv = () => {
    downloadCsv(
      'caregrid-customers.csv',
      ['Customer Code', 'Full Name', 'Email', 'Phone', 'Orders', 'Status', 'Joined'],
      rows.map((r) => [
        r.customerCode,
        r.fullName,
        r.email,
        r.phone ?? '',
        r.orderCount ?? 0,
        r.status,
        r.createdAt ?? '',
      ]),
    );
  };

  const columns: DataTableColumn<CustomerSupportRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.customerCode}</span> },
    { id: 'name', header: 'Customer Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.fullName}</span> },
    { id: 'email', header: 'Email', accessor: (r) => r.email },
    { id: 'phone', header: 'Phone', accessor: (r) => <span className="font-mono text-xs">{r.phone || '—'}</span> },
    { id: 'orders', header: 'Orders', align: 'right', accessor: (r) => <span className="tabular-nums font-semibold">{String(r.orderCount ?? 0)}</span> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.status === 'ACTIVE' ? 'positive' : 'negative'}>{r.status}</Badge>
      ),
    },
    { id: 'joined', header: 'Joined', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    ...(canManage
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: CustomerSupportRow) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  statusMutation.mutate({
                    id: r.id,
                    status: r.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                  })
                }
              >
                {r.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Customer Support Directory
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Commercial customer records from <code className="font-mono">GET /api/v1/customers</code>. Private clinical
            prescription documents are strictly excluded from support views.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="info" className="tabular-nums">
            {rows.length} Customers
          </Badge>
          <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={rows.length === 0}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Link href="/erp/orders">
            <Button variant="outline" size="sm">
              Open ERP Orders
            </Button>
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <SearchInput
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearch('');
              setPage(1);
            }}
            placeholder="Search by customer code, name, email, or phone..."
          />
        </div>
        <Select
          aria-label="Filter by customer status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'ACTIVE', label: 'ACTIVE' },
            { value: 'SUSPENDED', label: 'SUSPENDED' },
            { value: 'CLOSED', label: 'CLOSED' },
          ]}
          className="w-full sm:w-44"
        />
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        isLoading={query.isLoading}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        emptyTitle="No customers matched"
        emptyDescription="Customer accounts created via /register appear here automatically."
      />
    </div>
  );
}

export default function ErpCustomersPage() {
  return (
    <RouteGuard
      predicate={{
        capability: CAPABILITIES.ORDERS_READ_ALL,
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="orders:read:all"
    >
      <ErpCustomersContent />
    </RouteGuard>
  );
}
