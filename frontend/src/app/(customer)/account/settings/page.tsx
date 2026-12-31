'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RouteGuard } from '@/components/shared/route-guard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { FormField } from '@/components/ui/form-field';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequest } from '@/lib/api/client';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/formatting/date';
import { useToast } from '@/components/ui/toast';

interface ConsentRecord {
  id: string;
  consentType: string;
  consentVersion: string;
  granted: boolean;
  grantedAt: string;
}

function CustomerSettingsContent() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [consentType, setConsentType] = React.useState('PRESCRIPTION_PROCESSING');
  const [granted, setGranted] = React.useState(true);
  const [channel, setChannel] = React.useState('IN_APP');
  const [eventCategory, setEventCategory] = React.useState('ORDER_UPDATES');
  const [notifEnabled, setNotifEnabled] = React.useState(true);

  const consentsQuery = useQuery({
    queryKey: ['customers', 'me', 'consents'],
    queryFn: () => apiRequest<ConsentRecord[]>('/customers/me/consents'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const consentMutation = useMutation({
    mutationFn: () =>
      apiRequest('/customers/me/consents', {
        method: 'POST',
        body: {
          consentType,
          consentVersion: 'v1.0',
          granted,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customers', 'me', 'consents'] });
      toast({ variant: 'success', title: 'Consent preference recorded' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to record consent',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const prefMutation = useMutation({
    mutationFn: () =>
      apiRequest('/notifications/preferences', {
        method: 'POST',
        body: {
          channel,
          eventCategory,
          enabled: notifEnabled,
        },
      }),
    onSuccess: () => {
      toast({ variant: 'success', title: 'Notification preference updated' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to update notification preference',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Privacy Consents &amp; Notification Settings
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Control how CareGrid processes your prescription records and sends order alerts.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Record Data Privacy Consent</CardTitle>
            <CardDescription className="text-xs text-[var(--text-secondary)]">
              Stored as an auditable consent record in PostgreSQL.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField id="consent-type" label="Consent Category">
              <Select
                id="consent-type"
                value={consentType}
                onChange={(e) => setConsentType(e.target.value)}
                options={[
                  { value: 'PRESCRIPTION_PROCESSING', label: 'Prescription Clinical Review' },
                  { value: 'FAMILY_ORDERING', label: 'Family Member Ordering' },
                  { value: 'SERVICE_NOTIFICATIONS', label: 'Order & Delivery Alerts' },
                ]}
              />
            </FormField>
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                className="accent-[var(--brand-primary)]"
                checked={granted}
                onChange={(e) => setGranted(e.target.checked)}
              />
              Grant consent (version v1.0)
            </label>
            <Button
              variant="primary"
              className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-dark)]"
              onClick={() => consentMutation.mutate()}
              isLoading={consentMutation.isPending}
            >
              Save Consent Decision
            </Button>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Notification Preferences</CardTitle>
            <CardDescription className="text-xs text-[var(--text-secondary)]">
              Choose channels for order and prescription updates.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField id="notif-channel" label="Channel">
              <Select
                id="notif-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                options={[
                  { value: 'IN_APP', label: 'In-App Notifications' },
                  { value: 'EMAIL', label: 'Email' },
                  { value: 'SMS', label: 'SMS (when configured)' },
                ]}
              />
            </FormField>
            <FormField id="notif-cat" label="Event Category">
              <Select
                id="notif-cat"
                value={eventCategory}
                onChange={(e) => setEventCategory(e.target.value)}
                options={[
                  { value: 'ORDER_UPDATES', label: 'Order Status & Fulfillment' },
                  { value: 'PRESCRIPTION_REVIEW', label: 'Prescription Review Decisions' },
                  { value: 'DELIVERY_ALERTS', label: 'Delivery & Pickup Alerts' },
                ]}
              />
            </FormField>
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                className="accent-[var(--brand-primary)]"
                checked={notifEnabled}
                onChange={(e) => setNotifEnabled(e.target.checked)}
              />
              Enable alerts for this category
            </label>
            <Button
              variant="primary"
              className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-dark)]"
              onClick={() => prefMutation.mutate()}
              isLoading={prefMutation.isPending}
            >
              Update Notification Preference
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Recorded Consents History */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="text-[var(--text-primary)]">Recorded Consent Audit Trail</CardTitle>
          <CardDescription className="text-xs text-[var(--text-secondary)]">
            Immutable history of your privacy and clinical data consents.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {consentsQuery.isLoading ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : !Array.isArray(consentsQuery.data?.data) || consentsQuery.data.data.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No consent records found yet.</p>
          ) : (
            consentsQuery.data.data.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">{c.consentType}</p>
                  <p className="text-[var(--text-secondary)]">
                    Version {c.consentVersion} • {formatDateTime(c.grantedAt)}
                  </p>
                </div>
                <Badge variant={c.granted ? 'success' : 'warning'} className="rounded-full">
                  {c.granted ? 'Granted' : 'Revoked'}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CustomerSettingsPage() {
  return (
    <RouteGuard
      predicate={{ capability: CAPABILITIES.CUSTOMERS_SELF, allowedScopes: ['SELF'] }}
      requiredLabel="customers:self (SELF scope)"
    >
      <CustomerSettingsContent />
    </RouteGuard>
  );
}
