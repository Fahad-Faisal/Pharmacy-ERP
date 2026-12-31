'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MetricCard } from '@/components/data-display/metric-card';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useUiStore } from '@/lib/store/ui-store';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Tabs } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequest } from '@/lib/api/client';
import type { AccountRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { useAuth } from '@/providers/auth-provider';
import { CoaPanel } from '@/features/finance-hr/coa-panel';

interface StatementAccountLine {
  accountCode: string;
  accountName: string;
  accountType: string;
  normalBalance: string;
  totalDebit: string;
  totalCredit: string;
}

interface TrialBalanceData {
  currency?: string;
  isBalanced?: boolean;
  totalDebits?: string;
  totalCredits?: string;
  accounts?: StatementAccountLine[];
}

interface ProfitAndLossData {
  currency?: string;
  totalRevenue?: string;
  totalExpenses?: string;
  netProfit?: string;
  revenues?: StatementAccountLine[];
  expenses?: StatementAccountLine[];
}

interface BalanceSheetData {
  currency?: string;
  totalAssets?: string;
  totalLiabilities?: string;
  totalEquity?: string;
  assets?: StatementAccountLine[];
  liabilities?: StatementAccountLine[];
  equity?: StatementAccountLine[];
}

interface FiscalPeriodOption {
  id: string;
  periodCode: string;
  startDate: string;
  endDate: string;
  status: string;
}

function ErpFinanceContent() {
  const { activeScope, hasPermission } = useAuth();
  const hideAmounts = useUiStore((s) => s.hideAmounts);
  const [tab, setTab] = React.useState('coa');
  const [selectedPeriod, setSelectedPeriod] = React.useState('');
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };

  const accountsQuery = useQuery({
    queryKey: queryKeys.finance.accounts(scopeKey),
    queryFn: () => apiRequest<AccountRecord[]>('/finance/accounts', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.FINANCE_READ) || hasPermission(CAPABILITIES.FINANCE_COA_MANAGE),
  });

  const periodsQuery = useQuery({
    queryKey: ['finance', 'fiscal-periods', activeScope] as const,
    queryFn: () => apiRequest<FiscalPeriodOption[]>('/finance/fiscal-periods', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.FINANCE_READ),
  });

  const tbQuery = useQuery({
    queryKey: [...queryKeys.finance.trialBalance(scopeKey), selectedPeriod] as const,
    queryFn: () =>
      apiRequest<TrialBalanceData>('/finance/reports/trial-balance', {
        query: selectedPeriod ? { periodId: selectedPeriod } : undefined,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'statements' && hasPermission(CAPABILITIES.FINANCE_READ),
  });

  const pnlQuery = useQuery({
    queryKey: [...queryKeys.finance.profitAndLoss(scopeKey), selectedPeriod] as const,
    queryFn: () =>
      apiRequest<ProfitAndLossData>('/finance/reports/profit-and-loss', {
        query: selectedPeriod ? { periodId: selectedPeriod } : undefined,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'statements' && hasPermission(CAPABILITIES.FINANCE_READ),
  });

  const bsQuery = useQuery({
    queryKey: [...queryKeys.finance.balanceSheet(scopeKey), selectedPeriod] as const,
    queryFn: () =>
      apiRequest<BalanceSheetData>('/finance/reports/balance-sheet', {
        query: selectedPeriod ? { periodId: selectedPeriod } : undefined,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: tab === 'statements' && hasPermission(CAPABILITIES.FINANCE_READ),
  });

  const accounts = Array.isArray(accountsQuery.data?.data) ? accountsQuery.data.data : [];
  const periods = Array.isArray(periodsQuery.data?.data) ? periodsQuery.data.data : [];
  const assetCount = accounts.filter((a) => a.accountType === 'ASSET').length;
  const revExpCount = accounts.filter((a) => a.accountType === 'REVENUE' || a.accountType === 'EXPENSE').length;

  const tb = tbQuery.data?.data;
  const pnl = pnlQuery.data?.data;
  const bs = bsQuery.data?.data;

  const statementCols: DataTableColumn<StatementAccountLine>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.accountCode}</span> },
    { id: 'name', header: 'Account', accessor: (r) => <span className="font-medium">{r.accountName}</span> },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="neutral">{r.accountType}</Badge> },
    {
      id: 'dr',
      header: 'Debit (BDT)',
      align: 'right',
      accessor: (r) =>
        hideAmounts ? (
          <span className="font-mono text-xs text-[var(--text-secondary)]">•••••</span>
        ) : (
          <MoneyDisplay amount={r.totalDebit} className="tabular-nums" />
        ),
    },
    {
      id: 'cr',
      header: 'Credit (BDT)',
      align: 'right',
      accessor: (r) =>
        hideAmounts ? (
          <span className="font-mono text-xs text-[var(--text-secondary)]">•••••</span>
        ) : (
          <MoneyDisplay amount={r.totalCredit} className="tabular-nums" />
        ),
    },
  ];

  const pnlRows = [...(pnl?.revenues ?? []), ...(pnl?.expenses ?? [])];
  const bsRows = [...(bs?.assets ?? []), ...(bs?.liabilities ?? []), ...(bs?.equity ?? [])];

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Finance — Chart of Accounts &amp; Financial Statements
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Double-entry BDT accounting foundation separating company-owned and partner-owned
            balances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand" className="tabular-nums">
            {accounts.length} Ledger Accounts
          </Badge>
          {tab === 'statements' ? (
            <>
              <Select
                aria-label="Filter fiscal period"
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
                options={[
                  { value: '', label: 'All Posted Periods' },
                  ...periods.map((p) => ({
                    value: p.id,
                    label: `${p.periodCode} (${p.status})`,
                  })),
                ]}
                className="w-48"
              />
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print Statements
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="no-print grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricCard
          label="Chart of Accounts"
          value={accounts.length}
          helperText="Active BDT ledger heads"
          tone="info"
          isLoading={accountsQuery.isLoading}
        />
        <MetricCard
          label="Asset Accounts"
          value={assetCount}
          helperText="Cash, bank & inventory heads"
          tone="positive"
          isLoading={accountsQuery.isLoading}
        />
        <MetricCard
          label="P&L Accounts"
          value={revExpCount}
          helperText="Revenue & expense accounts"
          tone="secondary"
          isLoading={accountsQuery.isLoading}
        />
      </div>

      <div className="no-print">
        <Tabs
          activeTab={tab}
          onChange={setTab}
          items={[
            { id: 'coa', label: 'Chart of Accounts', badge: accounts.length },
            { id: 'statements', label: 'Trial Balance, P&L & Balance Sheet' },
          ]}
        />
      </div>

      {tab === 'coa' ? (
        <CoaPanel />
      ) : (
        <div className="print-sheet space-y-5">
          <div className="hidden print:mb-4 print:block">
            <h2 className="text-lg font-bold">CareGrid Pharmacy ERP — Financial Statements (BDT)</h2>
          </div>

          {/* Trial Balance */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Trial Balance</CardTitle>
                  <CardDescription>
                    Total Debits: {hideAmounts ? '•••••' : `৳ ${tb?.totalDebits ?? '0.00'}`} • Total Credits:{' '}
                    {hideAmounts ? '•••••' : `৳ ${tb?.totalCredits ?? '0.00'}`}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={tb?.isBalanced ? 'positive' : 'warning'}>
                    {tb?.isBalanced ? 'Balanced' : 'Unbalanced'}
                  </Badge>
                  <Button
                    variant="outline"
                    size="sm"
                    className="no-print"
                    disabled={!tb?.accounts?.length}
                    onClick={() =>
                      downloadCsv(
                        'trial-balance.csv',
                        ['Account Code', 'Account Name', 'Type', 'Debit (BDT)', 'Credit (BDT)'],
                        (tb?.accounts ?? []).map((a) => [
                          a.accountCode,
                          a.accountName,
                          a.accountType,
                          a.totalDebit,
                          a.totalCredit,
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {tbQuery.isLoading ? (
                <Skeleton className="h-32 w-full rounded-xl" />
              ) : (
                <DataTable
                  columns={statementCols}
                  rows={tb?.accounts ?? []}
                  getRowId={(r) => r.accountCode}
                  emptyTitle="No posted balances yet"
                />
              )}
            </CardContent>
          </Card>

          {/* Profit & Loss */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Profit &amp; Loss Statement</CardTitle>
                  <CardDescription>
                    Revenue: {hideAmounts ? '•••••' : `৳ ${pnl?.totalRevenue ?? '0.00'}`} • Expenses:{' '}
                    {hideAmounts ? '•••••' : `৳ ${pnl?.totalExpenses ?? '0.00'}`} • Net Profit:{' '}
                    {hideAmounts ? '•••••' : `৳ ${pnl?.netProfit ?? '0.00'}`}
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="no-print"
                  disabled={pnlRows.length === 0}
                  onClick={() =>
                    downloadCsv(
                      'profit-and-loss.csv',
                      ['Account Code', 'Account Name', 'Type', 'Debit (BDT)', 'Credit (BDT)'],
                      pnlRows.map((a) => [
                        a.accountCode,
                        a.accountName,
                        a.accountType,
                        a.totalDebit,
                        a.totalCredit,
                      ]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {pnlQuery.isLoading ? (
                <Skeleton className="h-32 w-full rounded-xl" />
              ) : (
                <DataTable
                  columns={statementCols}
                  rows={pnlRows}
                  getRowId={(r) => r.accountCode}
                  emptyTitle="No revenue or expense entries yet"
                />
              )}
            </CardContent>
          </Card>

          {/* Balance Sheet */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Balance Sheet</CardTitle>
                  <CardDescription>
                    Assets: {hideAmounts ? '•••••' : `৳ ${bs?.totalAssets ?? '0.00'}`} • Liabilities:{' '}
                    {hideAmounts ? '•••••' : `৳ ${bs?.totalLiabilities ?? '0.00'}`} • Equity:{' '}
                    {hideAmounts ? '•••••' : `৳ ${bs?.totalEquity ?? '0.00'}`}
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="no-print"
                  disabled={bsRows.length === 0}
                  onClick={() =>
                    downloadCsv(
                      'balance-sheet.csv',
                      ['Account Code', 'Account Name', 'Type', 'Debit (BDT)', 'Credit (BDT)'],
                      bsRows.map((a) => [
                        a.accountCode,
                        a.accountName,
                        a.accountType,
                        a.totalDebit,
                        a.totalCredit,
                      ]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {bsQuery.isLoading ? (
                <Skeleton className="h-32 w-full rounded-xl" />
              ) : (
                <DataTable
                  columns={statementCols}
                  rows={bsRows}
                  getRowId={(r) => r.accountCode}
                  emptyTitle="No asset, liability, or equity balances yet"
                />
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function ErpFinancePage() {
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
      requiredLabel="finance:* capability (no admin bypass)"
    >
      <ErpFinanceContent />
    </RouteGuard>
  );
}
