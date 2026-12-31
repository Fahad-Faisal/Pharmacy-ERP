'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Printer, Trash2 } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MetricCard } from '@/components/data-display/metric-card';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { useUiStore } from '@/lib/store/ui-store';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Drawer } from '@/components/ui/drawer';
import { Skeleton } from '@/components/ui/skeleton';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import { ApiClientError } from '@/lib/api/errors';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import { usePaginated } from '@/lib/hooks/use-paginated';
import {
  formatPoishaAsBdt,
  isValidDecimalString,
  parseBdtToPoisha,
} from '@/lib/formatting/money';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { formatDate } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import { CoaPanel } from '@/features/finance-hr/coa-panel';
import { slicePaginated } from '@/features/finance-hr/table-utils';

interface JournalRow {
  id: string;
  journalNumber: string;
  entryDate: string;
  description: string;
  totalDebit: string;
  totalCredit: string;
  status: string;
}

interface JournalLineDetail {
  id: string;
  lineNumber: number;
  accountCode: string;
  accountName: string;
  accountType: string;
  debitAmount: string;
  creditAmount: string;
  description?: string | null;
}

interface JournalDetail extends JournalRow {
  periodCode?: string;
  sourceEventType?: string | null;
  lines: JournalLineDetail[];
}

interface FiscalPeriodRow {
  id: string;
  periodCode: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface OperationalExpenseRow {
  id: string;
  expenseNumber: string;
  organizationId: string;
  accountCode: string;
  accountName: string;
  amount: string;
  expenseDate: string;
  description: string;
  status: string;
  createdBy?: string | null;
}

interface DraftJournalLine {
  id: string;
  accountId: string;
  debitAmount: string;
  creditAmount: string;
  description: string;
}

function ErpAccountingContent() {
  const { activeScope, hasPermission, principal } = useAuth();
  const hideAmounts = useUiStore((s) => s.hideAmounts);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('journals');
  const journalIdem = React.useRef(new IdempotencyIntentController());

  // Multi-line compound double-entry journal form
  const [entryDate, setEntryDate] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [lines, setLines] = React.useState<DraftJournalLine[]>([
    { id: 'l-1', accountId: '', debitAmount: '', creditAmount: '0.00', description: '' },
    { id: 'l-2', accountId: '', debitAmount: '0.00', creditAmount: '', description: '' },
  ]);

  // Journal detail drawer & reversal
  const [selectedJournalId, setSelectedJournalId] = React.useState<string | null>(null);
  const [reverseJournalId, setReverseJournalId] = React.useState<string | null>(null);

  // Fiscal period form & close confirm
  const [periodCode, setPeriodCode] = React.useState('');
  const [periodStart, setPeriodStart] = React.useState('');
  const [periodEnd, setPeriodEnd] = React.useState('');
  const [closePeriodRow, setClosePeriodRow] = React.useState<FiscalPeriodRow | null>(null);

  // Operational expense form & cancel confirm
  const [expOrgId, setExpOrgId] = React.useState('');
  const [expAccountId, setExpAccountId] = React.useState('');
  const [expAmount, setExpAmount] = React.useState('');
  const [expDate, setExpDate] = React.useState('');
  const [expDesc, setExpDesc] = React.useState('');
  const [cancelExpenseRow, setCancelExpenseRow] = React.useState<OperationalExpenseRow | null>(null);
  const jrPag = usePaginated({ initialLimit: 10 });
  const expPag = usePaginated({ initialLimit: 10 });

  const canRead = hasPermission(CAPABILITIES.FINANCE_READ);
  const canPost = hasPermission(CAPABILITIES.FINANCE_JOURNAL_POST);
  const canManagePeriods = hasPermission(CAPABILITIES.FINANCE_PERIODS_MANAGE);

  const journalsQuery = useQuery({
    queryKey: ['finance', 'journals', activeScope] as const,
    queryFn: () => apiRequest<JournalRow[]>('/finance/journals', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canRead,
  });

  const journalDetailQuery = useQuery({
    queryKey: ['finance', 'journals', 'detail', selectedJournalId] as const,
    queryFn: () =>
      apiRequest<JournalDetail>(`/finance/journals/${selectedJournalId}`, { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(selectedJournalId) && canRead,
  });

  const periodsQuery = useQuery({
    queryKey: ['finance', 'fiscal-periods', activeScope] as const,
    queryFn: () => apiRequest<FiscalPeriodRow[]>('/finance/fiscal-periods', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canRead,
  });

  const expensesQuery = useQuery({
    queryKey: ['finance', 'expenses', activeScope] as const,
    queryFn: () => apiRequest<OperationalExpenseRow[]>('/finance/expenses', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canRead,
  });

  const debitPoisha = lines.reduce(
    (acc, l) => acc + (isValidDecimalString(l.debitAmount) ? parseBdtToPoisha(l.debitAmount) : 0n),
    0n,
  );
  const creditPoisha = lines.reduce(
    (acc, l) => acc + (isValidDecimalString(l.creditAmount) ? parseBdtToPoisha(l.creditAmount) : 0n),
    0n,
  );
  const allLinesValid =
    lines.length >= 2 &&
    lines.every((l) => {
      const dr = isValidDecimalString(l.debitAmount) ? parseBdtToPoisha(l.debitAmount) : 0n;
      const cr = isValidDecimalString(l.creditAmount) ? parseBdtToPoisha(l.creditAmount) : 0n;
      return Boolean(l.accountId.trim()) && ((dr > 0n && cr === 0n) || (cr > 0n && dr === 0n));
    });
  const isBalanced = debitPoisha > 0n && debitPoisha === creditPoisha && allLinesValid;

  const postJournalMutation = useMutation({
    mutationFn: () => {
      if (!isBalanced) throw new Error('Journal entry must balance (Debits = Credits > 0).');
      const normalizedLines = lines.map((l) => ({
        accountId: l.accountId.trim(),
        debitAmount: l.debitAmount.trim() || '0.00',
        creditAmount: l.creditAmount.trim() || '0.00',
        description: l.description.trim() || description.trim(),
      }));
      const key = journalIdem.current.getKeyForPayload({
        entryDate,
        description: description.trim(),
        lines: normalizedLines,
      });
      return apiRequest('/finance/journals', {
        method: 'POST',
        body: {
          entryDate,
          description: description.trim(),
          idempotencyKey: key,
          lines: normalizedLines,
        },
        idempotencyKey: key,
        scope: activeScope,
      });
    },
    onSuccess: () => {
      journalIdem.current.markSucceeded();
      setDescription('');
      setLines([
        { id: `l-${Date.now()}-1`, accountId: '', debitAmount: '', creditAmount: '0.00', description: '' },
        { id: `l-${Date.now()}-2`, accountId: '', debitAmount: '0.00', creditAmount: '', description: '' },
      ]);
      void queryClient.invalidateQueries({ queryKey: ['finance', 'journals'] });
      toast({ variant: 'success', title: 'Balanced immutable journal entry posted' });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 422)) {
        journalIdem.current.markTerminalRejection();
      }
      toast({ variant: 'error', title: 'Journal posting failed', description: err instanceof Error ? err.message : '' });
    },
  });

  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/finance/journals/${id}/reverse`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setReverseJournalId(null);
      void queryClient.invalidateQueries({ queryKey: ['finance', 'journals'] });
      toast({ variant: 'success', title: 'Reversal journal entry posted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Reversal failed', description: e instanceof Error ? e.message : '' }),
  });

  const createPeriodMutation = useMutation({
    mutationFn: () =>
      apiRequest('/finance/fiscal-periods', {
        method: 'POST',
        body: { periodCode: periodCode.trim(), startDate: periodStart, endDate: periodEnd },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPeriodCode('');
      setPeriodStart('');
      setPeriodEnd('');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'fiscal-periods'] });
      toast({ variant: 'success', title: 'Fiscal period created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create period failed', description: e instanceof Error ? e.message : '' }),
  });

  const closePeriodMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/finance/fiscal-periods/${id}/close`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      setClosePeriodRow(null);
      void queryClient.invalidateQueries({ queryKey: ['finance', 'fiscal-periods'] });
      toast({ variant: 'success', title: 'Fiscal period closed' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Close period failed', description: e instanceof Error ? e.message : '' }),
  });

  const createExpenseMutation = useMutation({
    mutationFn: () =>
      apiRequest('/finance/expenses', {
        method: 'POST',
        body: {
          organizationId: expOrgId.trim(),
          expenseAccountId: expAccountId.trim(),
          amount: expAmount.trim(),
          expenseDate: expDate,
          description: expDesc.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setExpAmount('');
      setExpDesc('');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'expenses'] });
      toast({ variant: 'success', title: 'Operational expense recorded as DRAFT' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create expense failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateExpenseStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'PAID' }) =>
      apiRequest(`/finance/expenses/${id}`, {
        method: 'PATCH',
        body: { status },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['finance', 'expenses'] });
      toast({ variant: 'success', title: 'Operational expense status updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update expense failed', description: e instanceof Error ? e.message : '' }),
  });

  const cancelExpenseMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/finance/expenses/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setCancelExpenseRow(null);
      void queryClient.invalidateQueries({ queryKey: ['finance', 'expenses'] });
      toast({ variant: 'success', title: 'Operational expense cancelled' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Cancel expense failed', description: e instanceof Error ? e.message : '' }),
  });

  const journals = Array.isArray(journalsQuery.data?.data) ? journalsQuery.data.data : [];
  const periods = Array.isArray(periodsQuery.data?.data) ? periodsQuery.data.data : [];
  const expenses = Array.isArray(expensesQuery.data?.data) ? expensesQuery.data.data : [];
  const detail = journalDetailQuery.data?.data;

  const filteredJournals = journals.filter((j) => {
    if (jrPag.status && j.status !== jrPag.status) return false;
    const q = jrPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      j.journalNumber.toLowerCase().includes(q) ||
      j.description.toLowerCase().includes(q)
    );
  });
  const jrSlice = slicePaginated(filteredJournals, jrPag.page, jrPag.limit);

  const filteredExpenses = expenses.filter((e) => {
    if (expPag.status && e.status !== expPag.status) return false;
    const q = expPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      e.expenseNumber.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      e.accountName.toLowerCase().includes(q)
    );
  });
  const expSlice = slicePaginated(filteredExpenses, expPag.page, expPag.limit);

  const updateLine = (idx: number, patch: Partial<DraftJournalLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const journalCols: DataTableColumn<JournalRow>[] = [
    { id: 'num', header: 'Journal #', accessor: (r) => <span className="font-mono text-xs">{r.journalNumber}</span> },
    { id: 'date', header: 'Entry Date', accessor: (r) => <span className="tabular-nums">{formatDate(r.entryDate)}</span> },
    { id: 'desc', header: 'Description', accessor: (r) => r.description },
    { id: 'dr', header: 'Debit (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.totalDebit} className="tabular-nums" /> },
    { id: 'cr', header: 'Credit (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.totalCredit} className="tabular-nums" /> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'POSTED' ? 'positive' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setSelectedJournalId(r.id)}>
            Lines
          </Button>
          {canPost && r.status === 'POSTED' ? (
            <Button variant="danger" size="sm" onClick={() => setReverseJournalId(r.id)}>
              Reverse
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const periodCols: DataTableColumn<FiscalPeriodRow>[] = [
    { id: 'code', header: 'Period Code', accessor: (r) => <span className="font-mono text-xs">{r.periodCode}</span> },
    { id: 'start', header: 'Start', accessor: (r) => <span className="tabular-nums">{formatDate(r.startDate)}</span> },
    { id: 'end', header: 'End', accessor: (r) => <span className="tabular-nums">{formatDate(r.endDate)}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'OPEN' ? 'positive' : 'neutral'}>{r.status}</Badge> },
    ...(canManagePeriods
      ? [
          {
            id: 'act',
            header: 'Action',
            accessor: (r: FiscalPeriodRow) =>
              r.status === 'OPEN' ? (
                <Button variant="danger" size="sm" onClick={() => setClosePeriodRow(r)}>
                  Close Period
                </Button>
              ) : (
                <span className="text-xs text-[var(--text-secondary)]">Closed</span>
              ),
          },
        ]
      : []),
  ];

  const expenseCols: DataTableColumn<OperationalExpenseRow>[] = [
    { id: 'num', header: 'Expense #', accessor: (r) => <span className="font-mono text-xs">{r.expenseNumber}</span> },
    { id: 'date', header: 'Date', accessor: (r) => <span className="tabular-nums">{formatDate(r.expenseDate)}</span> },
    { id: 'acc', header: 'Account', accessor: (r) => <span className="text-xs">{r.accountCode} — {r.accountName}</span> },
    { id: 'desc', header: 'Description', accessor: (r) => r.description },
    { id: 'amt', header: 'Amount (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.amount} className="tabular-nums font-semibold" /> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.status === 'PAID' || r.status === 'APPROVED'
              ? 'positive'
              : r.status === 'CANCELLED'
                ? 'neutral'
                : 'warning'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    ...(canPost
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: OperationalExpenseRow) => (
              <div className="flex flex-wrap items-center gap-1.5">
                {r.status === 'DRAFT' ? (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={Boolean(principal?.userId && r.createdBy === principal.userId)}
                      onClick={() => updateExpenseStatusMutation.mutate({ id: r.id, status: 'APPROVED' })}
                    >
                      Approve
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => setCancelExpenseRow(r)}>
                      Cancel
                    </Button>
                  </>
                ) : r.status === 'APPROVED' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateExpenseStatusMutation.mutate({ id: r.id, status: 'PAID' })}
                  >
                    Mark Paid
                  </Button>
                ) : (
                  <span className="text-xs text-[var(--text-secondary)]">—</span>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const totalDebitPoisha = journals.reduce(
    (acc, j) => acc + (isValidDecimalString(j.totalDebit) ? parseBdtToPoisha(j.totalDebit) : 0n),
    0n,
  );
  const totalCreditPoisha = journals.reduce(
    (acc, j) => acc + (isValidDecimalString(j.totalCredit) ? parseBdtToPoisha(j.totalCredit) : 0n),
    0n,
  );

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Accounting — Double-Entry Journals, Periods &amp; Expenses
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Posted journals are strictly immutable. Supports multi-line compound entries, fiscal
            period controls, and operational expenses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand" className="tabular-nums">
            {journals.length} Journals • {periods.length} Periods
          </Badge>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print Ledger
          </Button>
        </div>
      </div>

      <div className="no-print grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricCard
          label="Total Journal Debits"
          value={formatPoishaAsBdt(totalDebitPoisha)}
          helperText={`${journals.length} posted entries`}
          tone="info"
          privacyMask
          isLoading={journalsQuery.isLoading}
        />
        <MetricCard
          label="Total Journal Credits"
          value={formatPoishaAsBdt(totalCreditPoisha)}
          helperText="Double-entry invariant"
          tone="positive"
          privacyMask
          isLoading={journalsQuery.isLoading}
        />
        <MetricCard
          label="Open Fiscal Periods"
          value={periods.filter((p) => p.status === 'OPEN').length}
          helperText={`${periods.length} total periods • ${expenses.length} expenses`}
          tone="secondary"
          isLoading={periodsQuery.isLoading}
        />
      </div>

      <div className="no-print">
        <Tabs
          activeTab={tab}
          onChange={setTab}
          items={[
            { id: 'journals', label: 'Journal Register', badge: journals.length },
            { id: 'periods', label: 'Fiscal Periods', badge: periods.length },
            { id: 'expenses', label: 'Operational Expenses', badge: expenses.length },
            { id: 'coa', label: 'Chart of Accounts' },
          ]}
        />
      </div>

      {tab === 'journals' ? (
        <div className={canPost ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={`print-sheet ${canPost ? 'lg:col-span-2' : ''}`}>
            <div className="hidden print:mb-4 print:block">
              <h2 className="text-lg font-bold">CareGrid Pharmacy ERP — Double-Entry Journal Register</h2>
              <p className="text-xs">
                Total Debits: {hideAmounts ? '•••••' : formatPoishaAsBdt(totalDebitPoisha)} | Total Credits:{' '}
                {hideAmounts ? '•••••' : formatPoishaAsBdt(totalCreditPoisha)}
              </p>
            </div>
            <DataTable
              columns={journalCols}
              rows={jrSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={journalsQuery.isLoading}
              searchValue={jrPag.search}
              onSearchChange={jrPag.setSearch}
              searchPlaceholder="Search journal # or narration…"
              page={jrSlice.safePage}
              totalPages={jrSlice.totalPages}
              totalItems={jrSlice.totalItems}
              onPageChange={jrPag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter journal status"
                    value={jrPag.status}
                    onChange={(e) => jrPag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'POSTED', label: 'Posted' },
                      { value: 'REVERSED', label: 'Reversed' },
                    ]}
                    className="w-36"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredJournals.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'accounting-journals.csv',
                        ['Journal #', 'Entry Date', 'Description', 'Debit (BDT)', 'Credit (BDT)', 'Status'],
                        filteredJournals.map((j) => [
                          j.journalNumber,
                          j.entryDate,
                          j.description,
                          j.totalDebit,
                          j.totalCredit,
                          j.status,
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No journal entries posted yet"
            />
          </div>

          {canPost ? (
            <Card className="no-print h-fit lg:sticky lg:top-20">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Post Compound Journal</CardTitle>
                  <Badge variant={isBalanced ? 'positive' : 'warning'}>
                    {isBalanced ? 'Balanced' : 'Unbalanced'}
                  </Badge>
                </div>
                <CardDescription>
                  Multi-line double-entry posting with exact BigInt poisha pre-check.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="jr-date" label="Entry Date" required>
                  <Input id="jr-date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
                </FormField>
                <FormField id="jr-desc" label="Narration / Description" required>
                  <Input id="jr-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
                </FormField>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Journal Lines ({lines.length})
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setLines((prev) => [
                          ...prev,
                          {
                            id: `l-${Date.now()}-${prev.length + 1}`,
                            accountId: '',
                            debitAmount: '0.00',
                            creditAmount: '0.00',
                            description: '',
                          },
                        ])
                      }
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Line
                    </Button>
                  </div>

                  {lines.map((line, idx) => (
                    <div
                      key={line.id}
                      className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          Line #{idx + 1}
                        </span>
                        {lines.length > 2 ? (
                          <button
                            type="button"
                            aria-label={`Remove line ${idx + 1}`}
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-[var(--kpi-negative-text)] hover:opacity-80"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                      <EntitySelect
                        endpoint="/finance/accounts"
                        value={line.accountId}
                        onChange={(val) => updateLine(idx, { accountId: val })}
                        placeholder="Select ledger account…"
                        searchPlaceholder="Search account code/name…"
                        mapItem={(item: Record<string, unknown>) => ({
                          value: String(item.id ?? ''),
                          label: `${String(item.accountCode ?? '')} — ${String(item.accountName ?? '')}`,
                          sublabel: String(item.accountType ?? ''),
                        })}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          placeholder="Debit (BDT)"
                          className="tabular-nums text-xs"
                          value={line.debitAmount}
                          onChange={(e) => updateLine(idx, { debitAmount: e.target.value })}
                        />
                        <Input
                          placeholder="Credit (BDT)"
                          className="tabular-nums text-xs"
                          value={line.creditAmount}
                          onChange={(e) => updateLine(idx, { creditAmount: e.target.value })}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                  Debits: {hideAmounts ? '•••••' : formatPoishaAsBdt(debitPoisha)} | Credits:{' '}
                  {hideAmounts ? '•••••' : formatPoishaAsBdt(creditPoisha)}
                </p>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!isBalanced || !entryDate || !description.trim()}
                  onClick={() => postJournalMutation.mutate()}
                  isLoading={postJournalMutation.isPending}
                >
                  Post Immutable Journal
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : tab === 'periods' ? (
        <div className={canManagePeriods ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={`print-sheet ${canManagePeriods ? 'lg:col-span-2' : ''}`}>
            <DataTable
              columns={periodCols}
              rows={periods}
              getRowId={(r) => r.id}
              isLoading={periodsQuery.isLoading}
              emptyTitle="No fiscal periods configured yet"
            />
          </div>
          {canManagePeriods ? (
            <Card className="no-print h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Create Fiscal Period</CardTitle>
                <CardDescription>Requires finance:periods:manage capability.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="fp-code" label="Period Code" required>
                  <Input id="fp-code" className="font-mono" placeholder="FY2027-01" value={periodCode} onChange={(e) => setPeriodCode(e.target.value)} />
                </FormField>
                <FormField id="fp-start" label="Start Date" required>
                  <Input id="fp-start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
                </FormField>
                <FormField id="fp-end" label="End Date" required>
                  <Input id="fp-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!periodCode.trim() || !periodStart || !periodEnd}
                  onClick={() => createPeriodMutation.mutate()}
                  isLoading={createPeriodMutation.isPending}
                >
                  Create Period
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : tab === 'expenses' ? (
        <div className={canPost ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canPost ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={expenseCols}
              rows={expSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={expensesQuery.isLoading}
              searchValue={expPag.search}
              onSearchChange={expPag.setSearch}
              searchPlaceholder="Search expense #, account, description…"
              page={expSlice.safePage}
              totalPages={expSlice.totalPages}
              totalItems={expSlice.totalItems}
              onPageChange={expPag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter expense status"
                    value={expPag.status}
                    onChange={(e) => expPag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'DRAFT', label: 'Draft' },
                      { value: 'APPROVED', label: 'Approved' },
                      { value: 'PAID', label: 'Paid' },
                      { value: 'CANCELLED', label: 'Cancelled' },
                    ]}
                    className="w-36"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredExpenses.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'operational-expenses.csv',
                        ['Expense #', 'Date', 'Account', 'Description', 'Amount (BDT)', 'Status'],
                        filteredExpenses.map((e) => [
                          e.expenseNumber,
                          e.expenseDate,
                          `${e.accountCode} ${e.accountName}`,
                          e.description,
                          e.amount,
                          e.status,
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No operational expenses recorded"
            />
          </div>
          {canPost ? (
            <Card className="no-print h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Record Operational Expense</CardTitle>
                <CardDescription>Creates a DRAFT expense subject to maker-checker approval.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="exp-org" label="Organization" required>
                  <EntitySelect
                    id="exp-org"
                    endpoint="/organizations"
                    value={expOrgId}
                    onChange={(val) => setExpOrgId(val)}
                    placeholder="Select organization…"
                  />
                </FormField>
                <FormField id="exp-acc" label="Expense Account" required>
                  <EntitySelect
                    id="exp-acc"
                    endpoint="/finance/accounts"
                    value={expAccountId}
                    onChange={(val) => setExpAccountId(val)}
                    placeholder="Select expense account…"
                    mapItem={(item: Record<string, unknown>) => ({
                      value: String(item.id ?? ''),
                      label: `${String(item.accountCode ?? '')} — ${String(item.accountName ?? '')}`,
                      sublabel: String(item.accountType ?? ''),
                    })}
                  />
                </FormField>
                <FormField id="exp-date" label="Expense Date" required>
                  <Input id="exp-date" type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
                </FormField>
                <FormField id="exp-amt" label="Amount (BDT)" required>
                  <Input id="exp-amt" className="tabular-nums" placeholder="12500.00" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
                </FormField>
                <FormField id="exp-desc" label="Description" required>
                  <Input id="exp-desc" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!expOrgId.trim() || !expAccountId.trim() || !expDate || !expAmount.trim() || !expDesc.trim()}
                  onClick={() => createExpenseMutation.mutate()}
                  isLoading={createExpenseMutation.isPending}
                >
                  Create Draft Expense
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : (
        <CoaPanel />
      )}

      {/* Journal Detail Drawer */}
      <Drawer
        open={Boolean(selectedJournalId)}
        onClose={() => setSelectedJournalId(null)}
        title={detail ? `Journal ${detail.journalNumber}` : 'Journal Detail'}
        side="right"
        className="w-full max-w-xl"
      >
        {journalDetailQuery.isLoading ? (
          <Skeleton className="h-32 w-full rounded-xl" />
        ) : detail ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">{detail.description}</p>
              <p className="text-[var(--text-secondary)]">
                Date: <span className="tabular-nums">{formatDate(detail.entryDate)}</span> • Period:{' '}
                <span className="font-mono">{detail.periodCode || '—'}</span> • Status:{' '}
                <Badge variant={detail.status === 'POSTED' ? 'positive' : 'warning'}>{detail.status}</Badge>
              </p>
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold text-[var(--text-primary)]">Ledger Lines</h3>
              {(detail.lines ?? []).map((line) => (
                <div
                  key={line.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
                >
                  <div>
                    <p className="font-mono font-semibold text-[var(--text-primary)]">
                      {line.accountCode} — {line.accountName}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">{line.description || line.accountType}</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-[var(--kpi-positive-text)]">
                      Dr <MoneyDisplay amount={line.debitAmount} />
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      Cr <MoneyDisplay amount={line.creditAmount} />
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">Unable to load journal lines.</p>
        )}
      </Drawer>

      <ConfirmationDialog
        open={Boolean(reverseJournalId)}
        onClose={() => setReverseJournalId(null)}
        title="Reverse Posted Accounting Journal?"
        description="Reversal posts equal and opposite accounting lines while keeping the original journal immutable."
        confirmLabel="Confirm Reversal"
        destructive
        requireReason
        reasonLabel="Mandatory accounting reversal reason"
        isSubmitting={reverseMutation.isPending}
        onConfirm={(reason) => {
          if (reverseJournalId) {
            reverseMutation.mutate({ id: reverseJournalId, reason: reason || 'Accounting correction' });
          }
        }}
      />

      <ConfirmationDialog
        open={Boolean(closePeriodRow)}
        onClose={() => setClosePeriodRow(null)}
        title={`Close Fiscal Period ${closePeriodRow?.periodCode ?? ''}?`}
        description="Closing a fiscal period permanently blocks further journal postings in this date range."
        confirmLabel="Close Period"
        destructive
        isSubmitting={closePeriodMutation.isPending}
        onConfirm={() => {
          if (closePeriodRow) closePeriodMutation.mutate(closePeriodRow.id);
        }}
      />

      <ConfirmationDialog
        open={Boolean(cancelExpenseRow)}
        onClose={() => setCancelExpenseRow(null)}
        title={`Cancel Expense ${cancelExpenseRow?.expenseNumber ?? ''}?`}
        description="Marks this unposted operational expense as CANCELLED."
        confirmLabel="Cancel Expense"
        destructive
        isSubmitting={cancelExpenseMutation.isPending}
        onConfirm={() => {
          if (cancelExpenseRow) cancelExpenseMutation.mutate(cancelExpenseRow.id);
        }}
      />
    </div>
  );
}

export default function ErpAccountingPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [
            CAPABILITIES.FINANCE_READ,
            CAPABILITIES.FINANCE_JOURNAL_POST,
            CAPABILITIES.FINANCE_COA_MANAGE,
            CAPABILITIES.FINANCE_PERIODS_MANAGE,
          ],
        },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="finance:read OR finance:journal:post (no admin bypass)"
    >
      <ErpAccountingContent />
    </RouteGuard>
  );
}
