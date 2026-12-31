'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { apiRequest } from '@/lib/api/client';
import type { NotificationRecord } from '@/lib/api/contracts/types';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import { slicePaginated } from '@/features/finance-hr/table-utils';

interface ProviderStatusRow {
  channel: 'EMAIL' | 'SMS';
  provider: string;
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  message: string;
}

interface PreferenceRow {
  id: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  eventCategory: string;
  enabled: boolean;
}

interface TemplateRow {
  id: string;
  code: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  subjectTemplate?: string | null;
  bodyTemplate: string;
  isActive: boolean;
}

const EVENT_CATEGORIES = ['ORDER', 'DELIVERY', 'PAYMENT', 'REFUND', 'PRESCRIPTION'] as const;

function ErpNotificationsContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('inbox');

  // Dispatch form
  const [targetUserId, setTargetUserId] = React.useState('');
  const [channel, setChannel] = React.useState('IN_APP');
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');

  // Preferences form
  const [prefChannel, setPrefChannel] = React.useState<'IN_APP' | 'EMAIL' | 'SMS'>('IN_APP');
  const [prefCategory, setPrefCategory] = React.useState<string>('ORDER');
  const [prefEnabled, setPrefEnabled] = React.useState('true');

  // Templates form & edit/deactivate
  const [tplCode, setTplCode] = React.useState('');
  const [tplChannel, setTplChannel] = React.useState<'IN_APP' | 'EMAIL' | 'SMS'>('IN_APP');
  const [tplSubject, setTplSubject] = React.useState('');
  const [tplBody, setTplBody] = React.useState('');
  const [editingTpl, setEditingTpl] = React.useState<TemplateRow | null>(null);
  const [editTplSubject, setEditTplSubject] = React.useState('');
  const [editTplBody, setEditTplBody] = React.useState('');
  const [editTplActive, setEditTplActive] = React.useState('true');
  const [deactivatingTpl, setDeactivatingTpl] = React.useState<TemplateRow | null>(null);
  const tplPag = usePaginated({ initialLimit: 10 });

  const canSend = hasPermission(CAPABILITIES.NOTIFICATIONS_SEND);

  const listQuery = useQuery({
    queryKey: queryKeys.notifications.me(),
    queryFn: () => apiRequest<NotificationRecord[]>('/notifications/me'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const prefsQuery = useQuery({
    queryKey: ['notifications', 'preferences'] as const,
    queryFn: () => apiRequest<PreferenceRow[]>('/notifications/preferences'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const providersQuery = useQuery({
    queryKey: ['notifications', 'providers-status'] as const,
    queryFn: () => apiRequest<ProviderStatusRow[]>('/notifications/providers/status', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canSend,
  });

  const templatesQuery = useQuery({
    queryKey: ['notifications', 'templates'] as const,
    queryFn: () => apiRequest<TemplateRow[]>('/notifications/templates', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canSend,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.me() }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiRequest('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.me() });
      toast({ variant: 'success', title: 'All notifications marked as read' });
    },
  });

  const deleteNotificationMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.me() });
      toast({ variant: 'success', title: 'Notification deleted' });
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: () =>
      apiRequest('/notifications/dispatch', {
        method: 'POST',
        body: {
          userId: targetUserId.trim(),
          channel,
          title: title.trim(),
          body: body.trim(),
          idempotencyKey: crypto.randomUUID(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      toast({ variant: 'success', title: 'Notification dispatched' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Dispatch failed', description: e instanceof Error ? e.message : '' }),
  });

  const savePrefMutation = useMutation({
    mutationFn: () =>
      apiRequest('/notifications/preferences', {
        method: 'POST',
        body: {
          channel: prefChannel,
          eventCategory: prefCategory,
          enabled: prefEnabled === 'true',
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'preferences'] });
      toast({ variant: 'success', title: 'Notification preference saved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Save preference failed', description: e instanceof Error ? e.message : '' }),
  });

  const createTplMutation = useMutation({
    mutationFn: () =>
      apiRequest('/notifications/templates', {
        method: 'POST',
        body: {
          code: tplCode.trim(),
          channel: tplChannel,
          subjectTemplate: tplSubject.trim() || undefined,
          bodyTemplate: tplBody.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setTplCode('');
      setTplSubject('');
      setTplBody('');
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'templates'] });
      toast({ variant: 'success', title: 'Notification template created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create template failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateTplMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/notifications/templates/${id}`, {
        method: 'PATCH',
        body: {
          subjectTemplate: editTplSubject.trim() || undefined,
          bodyTemplate: editTplBody.trim(),
          isActive: editTplActive === 'true',
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEditingTpl(null);
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'templates'] });
      toast({ variant: 'success', title: 'Template updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update template failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateTplMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/notifications/templates/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivatingTpl(null);
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'templates'] });
      toast({ variant: 'success', title: 'Template deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivate failed', description: e instanceof Error ? e.message : '' }),
  });

  const items = Array.isArray(listQuery.data?.data) ? listQuery.data.data : [];
  const prefs = Array.isArray(prefsQuery.data?.data) ? prefsQuery.data.data : [];
  const providers = Array.isArray(providersQuery.data?.data) ? providersQuery.data.data : [];
  const templates = Array.isArray(templatesQuery.data?.data) ? templatesQuery.data.data : [];
  const unreadCount = items.filter((n) => !n.readAt).length;
  const filteredTemplates = templates.filter((t) => {
    if (tplPag.status && t.channel !== tplPag.status) return false;
    const q = tplPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.code.toLowerCase().includes(q) ||
      t.bodyTemplate.toLowerCase().includes(q)
    );
  });
  const tplSlice = slicePaginated(filteredTemplates, tplPag.page, tplPag.limit);

  const prefCols: DataTableColumn<PreferenceRow>[] = [
    { id: 'cat', header: 'Event Category', accessor: (r) => <span className="font-mono text-xs">{r.eventCategory}</span> },
    { id: 'ch', header: 'Channel', accessor: (r) => <Badge variant="info">{r.channel}</Badge> },
    { id: 'en', header: 'Enabled', accessor: (r) => <Badge variant={r.enabled ? 'positive' : 'neutral'}>{r.enabled ? 'ENABLED' : 'MUTED'}</Badge> },
  ];

  const tplCols: DataTableColumn<TemplateRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'ch', header: 'Channel', accessor: (r) => <Badge variant="info">{r.channel}</Badge> },
    { id: 'subj', header: 'Subject', accessor: (r) => r.subjectTemplate || '—' },
    { id: 'body', header: 'Body Template', accessor: (r) => <span className="text-xs">{r.bodyTemplate}</span> },
    { id: 'st', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'neutral'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingTpl(r);
              setEditTplSubject(r.subjectTemplate || '');
              setEditTplBody(r.bodyTemplate);
              setEditTplActive(r.isActive ? 'true' : 'false');
            }}
          >
            Edit
          </Button>
          {r.isActive ? (
            <Button variant="danger" size="sm" onClick={() => setDeactivatingTpl(r)}>
              Deactivate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Notification Center
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Inbox, channel preferences, notification templates, and honest SMTP/SMS provider status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={unreadCount > 0 ? 'warning' : 'positive'} className="tabular-nums">
            {unreadCount} Unread • {items.length} Total
          </Badge>
          {unreadCount > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => markAllReadMutation.mutate()}
              isLoading={markAllReadMutation.isPending}
            >
              Mark All Read
            </Button>
          ) : null}
        </div>
      </div>

      {canSend && providers.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {providers.map((p) => (
            <div
              key={p.channel}
              className="flex items-start justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
            >
              <div>
                <p className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {p.channel} ({p.provider})
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{p.message}</p>
              </div>
              <Badge variant={p.configured ? 'positive' : 'warning'}>
                {p.configured ? 'Configured' : 'Not Configured'}
              </Badge>
            </div>
          ))}
        </div>
      ) : null}

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'inbox', label: 'Inbox', badge: unreadCount },
          { id: 'preferences', label: 'Preferences', badge: prefs.length },
          ...(canSend ? [{ id: 'templates', label: 'Templates', badge: templates.length }] : []),
        ]}
      />

      {tab === 'inbox' ? (
        <div className={canSend ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <Card className={canSend ? 'lg:col-span-2' : undefined}>
            <CardHeader>
              <CardTitle>Your Inbox</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {listQuery.isLoading ? (
                <Skeleton className="h-24 w-full rounded-xl" />
              ) : items.length === 0 ? (
                <EmptyState title="All caught up" description="No notifications in your inbox." />
              ) : (
                items.map((n) => (
                  <div
                    key={n.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">{n.title}</p>
                      <p className="text-xs text-[var(--text-secondary)]">{n.body}</p>
                      <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                        {n.channel} • {formatDateTime(n.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {n.readAt ? (
                        <Badge variant="neutral">Read</Badge>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => markReadMutation.mutate(n.id)}
                          isLoading={markReadMutation.isPending}
                        >
                          Mark Read
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => deleteNotificationMutation.mutate(n.id)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {canSend ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Dispatch Notification</CardTitle>
                <CardDescription>Requires notifications:send capability.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="nt-user" label="Recipient User" required>
                  <EntitySelect
                    id="nt-user"
                    endpoint="/identity/users"
                    serverSearch
                    value={targetUserId}
                    onChange={(val) => setTargetUserId(val)}
                    placeholder="Select recipient user…"
                    searchPlaceholder="Search by name or email…"
                    mapItem={(item: Record<string, unknown>) => ({
                      value: String(item.id ?? ''),
                      label: String(item.fullName ?? item.email ?? item.id ?? ''),
                      sublabel: String(item.email ?? ''),
                    })}
                  />
                </FormField>
                <FormField id="nt-ch" label="Channel" required>
                  <Select
                    id="nt-ch"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    options={[
                      { value: 'IN_APP', label: 'In-App' },
                      { value: 'EMAIL', label: 'Email' },
                      { value: 'SMS', label: 'SMS' },
                    ]}
                  />
                </FormField>
                <FormField id="nt-title" label="Title" required>
                  <Input id="nt-title" value={title} onChange={(e) => setTitle(e.target.value)} />
                </FormField>
                <FormField id="nt-body" label="Message Body" required>
                  <Input id="nt-body" value={body} onChange={(e) => setBody(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!targetUserId || !title || !body}
                  onClick={() => dispatchMutation.mutate()}
                  isLoading={dispatchMutation.isPending}
                >
                  Send Notification
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : tab === 'preferences' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable
              columns={prefCols}
              rows={prefs}
              getRowId={(r) => r.id}
              isLoading={prefsQuery.isLoading}
              emptyTitle="Using default notification preferences (all enabled)"
            />
          </div>
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Update Channel Preference</CardTitle>
              <CardDescription>Control which outbox events notify you per channel.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="pref-cat" label="Event Category" required>
                <Select
                  id="pref-cat"
                  value={prefCategory}
                  onChange={(e) => setPrefCategory(e.target.value)}
                  options={EVENT_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </FormField>
              <FormField id="pref-ch" label="Channel" required>
                <Select
                  id="pref-ch"
                  value={prefChannel}
                  onChange={(e) => setPrefChannel(e.target.value as 'IN_APP' | 'EMAIL' | 'SMS')}
                  options={[
                    { value: 'IN_APP', label: 'In-App' },
                    { value: 'EMAIL', label: 'Email' },
                    { value: 'SMS', label: 'SMS' },
                  ]}
                />
              </FormField>
              <FormField id="pref-en" label="Delivery" required>
                <Select
                  id="pref-en"
                  value={prefEnabled}
                  onChange={(e) => setPrefEnabled(e.target.value)}
                  options={[
                    { value: 'true', label: 'Enabled' },
                    { value: 'false', label: 'Muted' },
                  ]}
                />
              </FormField>
              <Button
                variant="primary"
                className="w-full"
                onClick={() => savePrefMutation.mutate()}
                isLoading={savePrefMutation.isPending}
              >
                Save Preference
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable
              columns={tplCols}
              rows={tplSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={templatesQuery.isLoading}
              searchValue={tplPag.search}
              onSearchChange={tplPag.setSearch}
              searchPlaceholder="Search template code or body…"
              page={tplSlice.safePage}
              totalPages={tplSlice.totalPages}
              totalItems={tplSlice.totalItems}
              onPageChange={tplPag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter template channel"
                    value={tplPag.status}
                    onChange={(e) => tplPag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Channels' },
                      { value: 'IN_APP', label: 'In-App' },
                      { value: 'EMAIL', label: 'Email' },
                      { value: 'SMS', label: 'SMS' },
                    ]}
                    className="w-36"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredTemplates.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'notification-templates.csv',
                        ['Code', 'Channel', 'Subject', 'Body', 'Status'],
                        filteredTemplates.map((t) => [
                          t.code,
                          t.channel,
                          t.subjectTemplate ?? '',
                          t.bodyTemplate,
                          t.isActive ? 'ACTIVE' : 'INACTIVE',
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No notification templates configured"
            />
          </div>
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Create Notification Template</CardTitle>
              <CardDescription>Reusable channel template for automated alerts.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="tpl-code" label="Template Code" required>
                <Input id="tpl-code" className="font-mono" placeholder="ORDER_CONFIRMED_SMS" value={tplCode} onChange={(e) => setTplCode(e.target.value)} />
              </FormField>
              <FormField id="tpl-ch" label="Channel" required>
                <Select
                  id="tpl-ch"
                  value={tplChannel}
                  onChange={(e) => setTplChannel(e.target.value as 'IN_APP' | 'EMAIL' | 'SMS')}
                  options={[
                    { value: 'IN_APP', label: 'In-App' },
                    { value: 'EMAIL', label: 'Email' },
                    { value: 'SMS', label: 'SMS' },
                  ]}
                />
              </FormField>
              <FormField id="tpl-subj" label="Subject Template">
                <Input id="tpl-subj" value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} />
              </FormField>
              <FormField id="tpl-body" label="Body Template" required>
                <Input id="tpl-body" value={tplBody} onChange={(e) => setTplBody(e.target.value)} />
              </FormField>
              <Button
                variant="primary"
                className="w-full"
                disabled={!tplCode.trim() || !tplBody.trim()}
                onClick={() => createTplMutation.mutate()}
                isLoading={createTplMutation.isPending}
              >
                Create Template
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog
        open={Boolean(editingTpl)}
        onClose={() => setEditingTpl(null)}
        title={`Edit Template ${editingTpl?.code ?? ''}`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditingTpl(null)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!editTplBody.trim() || updateTplMutation.isPending}
              isLoading={updateTplMutation.isPending}
              onClick={() => {
                if (editingTpl) updateTplMutation.mutate(editingTpl.id);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="edit-tpl-subj" label="Subject Template">
            <Input id="edit-tpl-subj" value={editTplSubject} onChange={(e) => setEditTplSubject(e.target.value)} />
          </FormField>
          <FormField id="edit-tpl-body" label="Body Template" required>
            <Input id="edit-tpl-body" value={editTplBody} onChange={(e) => setEditTplBody(e.target.value)} />
          </FormField>
          <FormField id="edit-tpl-active" label="Status">
            <Select
              id="edit-tpl-active"
              value={editTplActive}
              onChange={(e) => setEditTplActive(e.target.value)}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivatingTpl)}
        onClose={() => setDeactivatingTpl(null)}
        title={`Deactivate Template ${deactivatingTpl?.code ?? ''}?`}
        description="Soft-deactivates this notification template."
        confirmLabel="Deactivate Template"
        destructive
        isSubmitting={deactivateTplMutation.isPending}
        onConfirm={() => {
          if (deactivatingTpl) deactivateTplMutation.mutate(deactivatingTpl.id);
        }}
      />
    </div>
  );
}

export default function ErpNotificationsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: null,
        allowedScopes: ['SELF', 'ORGANIZATION', 'LOCATION', 'PARTNER', 'RIDER_ASSIGNED', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="Authenticated ERP user"
    >
      <ErpNotificationsContent />
    </RouteGuard>
  );
}
