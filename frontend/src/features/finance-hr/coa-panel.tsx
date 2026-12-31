'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import type { AccountRecord } from '@/lib/api/contracts/types';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import { slicePaginated } from '@/features/finance-hr/table-utils';

export interface CoaAccountRow extends AccountRecord {
  isSystemAccount?: boolean;
  isActive?: boolean;
  parentAccountId?: string | null;
}

export function CoaPanel() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };
  const canCoaManage = hasPermission(CAPABILITIES.FINANCE_COA_MANAGE);

  // Create form state
  const [accountCode, setAccountCode] = React.useState('');
  const [accountName, setAccountName] = React.useState('');
  const [accountType, setAccountType] = React.useState('ASSET');
  const [normalBalance, setNormalBalance] = React.useState('DEBIT');

  // Edit dialog state
  const [editingAccount, setEditingAccount] = React.useState<CoaAccountRow | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editType, setEditType] = React.useState('ASSET');
  const [editNormalBalance, setEditNormalBalance] = React.useState('DEBIT');
  const [editIsActive, setEditIsActive] = React.useState('true');

  // Deactivate confirm state
  const [deactivatingAccount, setDeactivatingAccount] = React.useState<CoaAccountRow | null>(null);
  const coaPag = usePaginated({ initialLimit: 15 });

  const accountsQuery = useQuery({
    queryKey: queryKeys.finance.accounts(scopeKey),
    queryFn: () => apiRequest<CoaAccountRow[]>('/finance/accounts', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.FINANCE_READ) || canCoaManage,
  });

  const createAccountMutation = useMutation({
    mutationFn: () =>
      apiRequest('/finance/accounts', {
        method: 'POST',
        body: {
          accountCode: accountCode.trim(),
          accountName: accountName.trim(),
          accountType,
          normalBalance,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setAccountCode('');
      setAccountName('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts(scopeKey) });
      toast({ variant: 'success', title: 'Chart of Accounts entry created' });
    },
    onError: (e) =>
      toast({
        variant: 'error',
        title: 'Create account failed',
        description: e instanceof Error ? e.message : '',
      }),
  });

  const updateAccountMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/finance/accounts/${id}`, {
        method: 'PATCH',
        body: {
          accountName: editName.trim(),
          accountType: editType,
          normalBalance: editNormalBalance,
          isActive: editIsActive === 'true',
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEditingAccount(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts(scopeKey) });
      toast({ variant: 'success', title: 'Chart of Accounts entry updated' });
    },
    onError: (e) =>
      toast({
        variant: 'error',
        title: 'Update account failed',
        description: e instanceof Error ? e.message : '',
      }),
  });

  const deactivateAccountMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/finance/accounts/${id}`, {
        method: 'DELETE',
        scope: activeScope,
      }),
    onSuccess: () => {
      setDeactivatingAccount(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts(scopeKey) });
      toast({ variant: 'success', title: 'Account deactivated' });
    },
    onError: (e) =>
      toast({
        variant: 'error',
        title: 'Deactivation blocked',
        description: e instanceof Error ? e.message : '',
      }),
  });

  const accounts = Array.isArray(accountsQuery.data?.data) ? accountsQuery.data.data : [];
  const filteredAccounts = accounts.filter((a) => {
    if (coaPag.status && a.accountType !== coaPag.status) return false;
    const q = coaPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.accountCode.toLowerCase().includes(q) ||
      a.accountName.toLowerCase().includes(q) ||
      a.accountType.toLowerCase().includes(q)
    );
  });
  const coaSlice = slicePaginated(filteredAccounts, coaPag.page, coaPag.limit);

  const openEdit = (acc: CoaAccountRow) => {
    setEditingAccount(acc);
    setEditName(acc.accountName);
    setEditType(acc.accountType);
    setEditNormalBalance(acc.normalBalance);
    setEditIsActive(acc.isActive === false ? 'false' : 'true');
  };

  const columns: DataTableColumn<CoaAccountRow>[] = [
    {
      id: 'code',
      header: 'Account Code',
      accessor: (r) => <span className="font-mono text-xs">{r.accountCode}</span>,
    },
    {
      id: 'name',
      header: 'Account Name',
      accessor: (r) => (
        <span className="font-semibold text-[var(--text-primary)]">{r.accountName}</span>
      ),
    },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="neutral">{r.accountType}</Badge> },
    {
      id: 'bal',
      header: 'Normal Balance',
      accessor: (r) => <Badge variant="brand">{r.normalBalance}</Badge>,
    },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.isActive === false ? 'neutral' : 'positive'}>
          {r.isActive === false ? 'INACTIVE' : 'ACTIVE'}
        </Badge>
      ),
    },
    ...(canCoaManage
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: CoaAccountRow) => (
              <div className="flex items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={() => openEdit(r)}>
                  Edit
                </Button>
                {r.isActive !== false && !r.isSystemAccount ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setDeactivatingAccount(r)}
                  >
                    Deactivate
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <div className={canCoaManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
        <div className={canCoaManage ? 'lg:col-span-2' : undefined}>
          <DataTable
            columns={columns}
            rows={coaSlice.pageRows}
            getRowId={(r) => r.id}
            isLoading={accountsQuery.isLoading}
            searchValue={coaPag.search}
            onSearchChange={coaPag.setSearch}
            searchPlaceholder="Search account code or name…"
            page={coaSlice.safePage}
            totalPages={coaSlice.totalPages}
            totalItems={coaSlice.totalItems}
            onPageChange={coaPag.setPage}
            toolbarExtra={
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Filter account type"
                  value={coaPag.status}
                  onChange={(e) => coaPag.setStatus(e.target.value)}
                  options={[
                    { value: '', label: 'All Types' },
                    { value: 'ASSET', label: 'Asset' },
                    { value: 'LIABILITY', label: 'Liability' },
                    { value: 'EQUITY', label: 'Equity' },
                    { value: 'REVENUE', label: 'Revenue' },
                    { value: 'EXPENSE', label: 'Expense' },
                  ]}
                  className="w-36"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={filteredAccounts.length === 0}
                  onClick={() =>
                    downloadCsv(
                      'chart-of-accounts.csv',
                      ['Account Code', 'Account Name', 'Type', 'Normal Balance', 'Status'],
                      filteredAccounts.map((a) => [
                        a.accountCode,
                        a.accountName,
                        a.accountType,
                        a.normalBalance,
                        a.isActive === false ? 'INACTIVE' : 'ACTIVE',
                      ]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  CSV
                </Button>
              </div>
            }
            emptyTitle="No accounts returned"
            emptyDescription="Chart of accounts entries appear here once seeded or created."
          />
        </div>

        {canCoaManage ? (
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Add Account to Chart of Accounts</CardTitle>
              <CardDescription>Requires finance:coa:manage capability.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="acc-code" label="Account Code" required>
                <Input
                  id="acc-code"
                  className="font-mono"
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value)}
                  placeholder="1100"
                />
              </FormField>
              <FormField id="acc-name" label="Account Name" required>
                <Input
                  id="acc-name"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="Cash at Bank (BDT)"
                />
              </FormField>
              <FormField id="acc-type" label="Account Type" required>
                <Select
                  id="acc-type"
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value)}
                  options={[
                    { value: 'ASSET', label: 'Asset' },
                    { value: 'LIABILITY', label: 'Liability' },
                    { value: 'EQUITY', label: 'Equity' },
                    { value: 'REVENUE', label: 'Revenue' },
                    { value: 'EXPENSE', label: 'Expense' },
                  ]}
                />
              </FormField>
              <FormField id="acc-bal" label="Normal Balance" required>
                <Select
                  id="acc-bal"
                  value={normalBalance}
                  onChange={(e) => setNormalBalance(e.target.value)}
                  options={[
                    { value: 'DEBIT', label: 'Debit' },
                    { value: 'CREDIT', label: 'Credit' },
                  ]}
                />
              </FormField>
              <Button
                variant="primary"
                className="w-full"
                disabled={!accountCode.trim() || !accountName.trim()}
                onClick={() => createAccountMutation.mutate()}
                isLoading={createAccountMutation.isPending}
              >
                Create Account
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Dialog
        open={Boolean(editingAccount)}
        onClose={() => setEditingAccount(null)}
        title={`Edit Account ${editingAccount?.accountCode ?? ''}`}
        description="Update ledger account metadata. Accounts with posted journal lines cannot be deactivated."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditingAccount(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!editName.trim() || updateAccountMutation.isPending}
              isLoading={updateAccountMutation.isPending}
              onClick={() => {
                if (editingAccount) updateAccountMutation.mutate(editingAccount.id);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="edit-acc-name" label="Account Name" required>
            <Input
              id="edit-acc-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="edit-acc-type" label="Account Type" required>
              <Select
                id="edit-acc-type"
                value={editType}
                onChange={(e) => setEditType(e.target.value)}
                options={[
                  { value: 'ASSET', label: 'Asset' },
                  { value: 'LIABILITY', label: 'Liability' },
                  { value: 'EQUITY', label: 'Equity' },
                  { value: 'REVENUE', label: 'Revenue' },
                  { value: 'EXPENSE', label: 'Expense' },
                ]}
              />
            </FormField>
            <FormField id="edit-acc-bal" label="Normal Balance" required>
              <Select
                id="edit-acc-bal"
                value={editNormalBalance}
                onChange={(e) => setEditNormalBalance(e.target.value)}
                options={[
                  { value: 'DEBIT', label: 'Debit' },
                  { value: 'CREDIT', label: 'Credit' },
                ]}
              />
            </FormField>
          </div>
          <FormField id="edit-acc-active" label="Status">
            <Select
              id="edit-acc-active"
              value={editIsActive}
              onChange={(e) => setEditIsActive(e.target.value)}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivatingAccount)}
        onClose={() => setDeactivatingAccount(null)}
        title={`Deactivate Account ${deactivatingAccount?.accountCode ?? ''}?`}
        description="Soft-deactivates this ledger account. Backend blocks deactivation (409) if posted journal lines reference it."
        confirmLabel="Deactivate Account"
        destructive
        isSubmitting={deactivateAccountMutation.isPending}
        onConfirm={() => {
          if (deactivatingAccount) deactivateAccountMutation.mutate(deactivatingAccount.id);
        }}
      />
    </>
  );
}
