'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bell, Pencil, Trash2, UserPlus } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { apiRequest } from '@/lib/api/client';
import type {
  CustomerProfileRecord,
  NotificationRecord,
  PatientRecord,
} from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/formatting/date';
import { useToast } from '@/components/ui/toast';

const patientSchema = z.object({
  fullName: z.string().trim().min(2, 'Patient full name is required'),
  relationshipToCustomer: z.enum(['SELF', 'SPOUSE', 'PARENT', 'CHILD', 'DEPENDENT', 'OTHER']),
  dateOfBirth: z.string().optional(),
  gender: z.enum(['', 'FEMALE', 'MALE', 'OTHER']).optional(),
  knownAllergiesSummary: z.string().max(300).optional(),
});

type PatientFormValues = z.infer<typeof patientSchema>;

function CustomerAccountOverviewContent() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const profileQuery = useQuery({
    queryKey: queryKeys.customers.profile(),
    queryFn: () => apiRequest<CustomerProfileRecord>('/customers/me/profile'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const patientsQuery = useQuery({
    queryKey: queryKeys.customers.patients(),
    queryFn: () => apiRequest<PatientRecord[]>('/customers/me/patients'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const notificationsQuery = useQuery({
    queryKey: queryKeys.notifications.me(),
    queryFn: () => apiRequest<NotificationRecord[]>('/notifications/me'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientSchema),
    defaultValues: { relationshipToCustomer: 'SELF', gender: '' },
  });

  const createPatientMutation = useMutation({
    mutationFn: (values: PatientFormValues) =>
      apiRequest<PatientRecord>('/customers/me/patients', {
        method: 'POST',
        body: {
          fullName: values.fullName,
          relationshipToCustomer: values.relationshipToCustomer,
          dateOfBirth: values.dateOfBirth || undefined,
          gender: values.gender || undefined,
          knownAllergiesSummary: values.knownAllergiesSummary || undefined,
        },
      }),
    onSuccess: () => {
      reset({ fullName: '', relationshipToCustomer: 'SELF', dateOfBirth: '', gender: '', knownAllergiesSummary: '' });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.patients() });
      toast({ variant: 'success', title: 'Patient profile added' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to add patient profile',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const [editProfileOpen, setEditProfileOpen] = React.useState(false);
  const [profileFullName, setProfileFullName] = React.useState('');
  const [profilePhone, setProfilePhone] = React.useState('');
  const [profileLang, setProfileLang] = React.useState<'bn' | 'en'>('bn');
  const [editingPatient, setEditingPatient] = React.useState<PatientRecord | null>(null);
  const [editPtName, setEditPtName] = React.useState('');
  const [editPtRel, setEditPtRel] = React.useState<'SELF' | 'SPOUSE' | 'PARENT' | 'CHILD' | 'DEPENDENT' | 'OTHER'>('SELF');
  const [editPtAllergies, setEditPtAllergies] = React.useState('');
  const [deletePatientTarget, setDeletePatientTarget] = React.useState<PatientRecord | null>(null);

  const updateProfileMutation = useMutation({
    mutationFn: () =>
      apiRequest<CustomerProfileRecord>('/customers/me/profile', {
        method: 'PATCH',
        body: {
          fullName: profileFullName.trim() || undefined,
          phone: profilePhone.trim() || undefined,
          preferredLanguage: profileLang,
        },
      }),
    onSuccess: () => {
      setEditProfileOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.profile() });
      toast({ variant: 'success', title: 'Profile updated' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to update profile',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const updatePatientMutation = useMutation({
    mutationFn: () => {
      if (!editingPatient) throw new Error('No patient selected');
      return apiRequest<PatientRecord>(`/customers/me/patients/${editingPatient.id}`, {
        method: 'PATCH',
        body: {
          fullName: editPtName.trim() || undefined,
          relationshipToCustomer: editPtRel,
          knownAllergiesSummary: editPtAllergies.trim() || undefined,
        },
      });
    },
    onSuccess: () => {
      setEditingPatient(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.patients() });
      toast({ variant: 'success', title: 'Patient profile updated' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to update patient',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const deletePatientMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/customers/me/patients/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeletePatientTarget(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.patients() });
      toast({ variant: 'success', title: 'Patient profile deactivated' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to deactivate patient',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.me() });
    },
  });

  const patients = Array.isArray(patientsQuery.data?.data) ? patientsQuery.data.data : [];
  const notifications = Array.isArray(notificationsQuery.data?.data)
    ? notificationsQuery.data.data
    : [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Customer Account Overview
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Manage your profile, family patient records, and order/prescription alerts. All records
          are strictly scoped to your authenticated account (SELF scope).
        </p>
      </div>

      {/* Profile Summary */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-[var(--text-primary)]">Profile Details</CardTitle>
              <CardDescription className="text-xs text-[var(--text-secondary)]">
                Verified customer identity record from CareGrid backend.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                const p = profileQuery.data?.data as
                  | (CustomerProfileRecord & { preferredLanguage?: 'bn' | 'en' })
                  | undefined;
                setProfileFullName(p?.fullName || '');
                setProfilePhone(p?.phone || '');
                setProfileLang(p?.preferredLanguage === 'en' ? 'en' : 'bn');
                setEditProfileOpen(true);
              }}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Profile
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {profileQuery.isLoading ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : profileQuery.isError ? (
            <ErrorState
              title="Unable to load customer profile"
              description={profileQuery.error instanceof Error ? profileQuery.error.message : ''}
              onRetry={() => void profileQuery.refetch()}
            />
          ) : (
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Full Name</dt>
                <dd className="font-semibold text-[var(--text-primary)]">
                  {profileQuery.data?.data?.fullName || '—'}
                </dd>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Email</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {profileQuery.data?.data?.email || '—'}
                </dd>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <dt className="text-xs text-[var(--text-secondary)]">Phone</dt>
                <dd className="font-mono text-xs font-medium text-[var(--text-primary)]">
                  {profileQuery.data?.data?.phone || 'Not provided'}
                </dd>
              </div>
            </dl>
          )}
        </CardContent>
      </Card>

      {/* Patient Profiles (Self + Family Members) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Patient Profiles</CardTitle>
            <CardDescription className="text-xs text-[var(--text-secondary)]">
              Registered patients linked to your account for prescription ordering.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {patientsQuery.isLoading ? (
              <Skeleton className="h-24 w-full rounded-xl" />
            ) : patients.length === 0 ? (
              <EmptyState
                title="No patient profiles yet"
                description="Add yourself or a family member to upload prescriptions."
              />
            ) : (
              patients.map((pt) => (
                <div
                  key={pt.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {pt.fullName}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      ID: <span className="font-mono">{pt.id.slice(0, 8)}</span>
                      {pt.knownAllergiesSummary ? ` • Allergies: ${pt.knownAllergiesSummary}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="neutral" className="rounded-full">
                      {pt.relationshipToCustomer}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit ${pt.fullName}`}
                      onClick={() => {
                        setEditingPatient(pt);
                        setEditPtName(pt.fullName);
                        setEditPtRel(
                          (pt.relationshipToCustomer as 'SELF' | 'SPOUSE' | 'PARENT' | 'CHILD' | 'DEPENDENT' | 'OTHER') ||
                            'SELF',
                        );
                        setEditPtAllergies(pt.knownAllergiesSummary || '');
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${pt.fullName}`}
                      onClick={() => setDeletePatientTarget(pt)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="h-fit rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="flex items-center gap-2 text-[var(--text-primary)]">
              <UserPlus className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Add Patient Profile
            </CardTitle>
            <CardDescription className="text-xs text-[var(--text-secondary)]">
              Minimize medical data—only include allergy notes relevant for pharmacist safety.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit((v) => createPatientMutation.mutate(v))}
              className="space-y-3"
              noValidate
            >
              <FormField id="pt-name" label="Patient Full Name" required error={errors.fullName?.message}>
                <Input id="pt-name" className="text-xs" {...register('fullName')} error={Boolean(errors.fullName)} />
              </FormField>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField id="pt-rel" label="Relationship" required>
                  <Select
                    id="pt-rel"
                    options={[
                      { value: 'SELF', label: 'Self' },
                      { value: 'SPOUSE', label: 'Spouse' },
                      { value: 'PARENT', label: 'Parent' },
                      { value: 'CHILD', label: 'Child' },
                      { value: 'DEPENDENT', label: 'Dependent' },
                      { value: 'OTHER', label: 'Other' },
                    ]}
                    {...register('relationshipToCustomer')}
                  />
                </FormField>
                <FormField id="pt-dob" label="Date of Birth">
                  <Input id="pt-dob" type="date" className="text-xs" {...register('dateOfBirth')} />
                </FormField>
              </div>
              <FormField id="pt-allergies" label="Known Allergies Summary (optional)">
                <Input
                  id="pt-allergies"
                  className="text-xs"
                  placeholder="e.g. Penicillin allergy"
                  {...register('knownAllergiesSummary')}
                />
              </FormField>
              <Button
                type="submit"
                variant="primary"
                className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-dark)]"
                isLoading={createPatientMutation.isPending}
              >
                Save Patient Profile
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Customer Notifications */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="flex items-center gap-2 text-[var(--text-primary)]">
            <Bell className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            Recent Notifications
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {notificationsQuery.isLoading ? (
            <Skeleton className="h-20 w-full rounded-xl" />
          ) : notifications.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No notifications yet.</p>
          ) : (
            notifications.slice(0, 8).map((n) => (
              <div
                key={n.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{n.title}</p>
                  <p className="text-xs text-[var(--text-secondary)]">{n.body}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {formatDateTime(n.createdAt)}
                  </p>
                </div>
                {!n.readAt ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => markReadMutation.mutate(n.id)}
                    isLoading={markReadMutation.isPending}
                  >
                    Mark Read
                  </Button>
                ) : (
                  <Badge variant="neutral" className="rounded-full">
                    Read
                  </Badge>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
      <Dialog
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        title="Edit Customer Profile"
        description="Update your contact details and language preference."
      >
        <div className="space-y-3">
          <FormField id="edit-profile-name" label="Full Name">
            <Input
              id="edit-profile-name"
              className="text-xs"
              value={profileFullName}
              onChange={(e) => setProfileFullName(e.target.value)}
            />
          </FormField>
          <FormField id="edit-profile-phone" label="Phone Number">
            <Input
              id="edit-profile-phone"
              className="text-xs"
              value={profilePhone}
              onChange={(e) => setProfilePhone(e.target.value)}
            />
          </FormField>
          <FormField id="edit-profile-lang" label="Preferred Language">
            <Select
              id="edit-profile-lang"
              value={profileLang}
              onChange={(e) => setProfileLang(e.target.value as 'bn' | 'en')}
              options={[
                { value: 'bn', label: 'Bangla (bn)' },
                { value: 'en', label: 'English (en)' },
              ]}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditProfileOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={updateProfileMutation.isPending}
              onClick={() => updateProfileMutation.mutate()}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(editingPatient)}
        onClose={() => setEditingPatient(null)}
        title="Edit Patient Profile"
      >
        <div className="space-y-3">
          <FormField id="edit-pt-name" label="Full Name">
            <Input
              id="edit-pt-name"
              className="text-xs"
              value={editPtName}
              onChange={(e) => setEditPtName(e.target.value)}
            />
          </FormField>
          <FormField id="edit-pt-rel" label="Relationship">
            <Select
              id="edit-pt-rel"
              value={editPtRel}
              onChange={(e) =>
                setEditPtRel(
                  e.target.value as 'SELF' | 'SPOUSE' | 'PARENT' | 'CHILD' | 'DEPENDENT' | 'OTHER',
                )
              }
              options={[
                { value: 'SELF', label: 'Self' },
                { value: 'SPOUSE', label: 'Spouse' },
                { value: 'PARENT', label: 'Parent' },
                { value: 'CHILD', label: 'Child' },
                { value: 'DEPENDENT', label: 'Dependent' },
                { value: 'OTHER', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField id="edit-pt-allergies" label="Known Allergies">
            <Input
              id="edit-pt-allergies"
              className="text-xs"
              value={editPtAllergies}
              onChange={(e) => setEditPtAllergies(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditingPatient(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={updatePatientMutation.isPending}
              onClick={() => updatePatientMutation.mutate()}
            >
              Save Patient
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deletePatientTarget)}
        onClose={() => setDeletePatientTarget(null)}
        title="Deactivate patient profile?"
        description={`Remove ${deletePatientTarget?.fullName ?? 'this patient'} from your active patient list? Historical prescriptions remain preserved.`}
        confirmLabel="Deactivate"
        destructive
        isSubmitting={deletePatientMutation.isPending}
        onConfirm={() => {
          if (deletePatientTarget) deletePatientMutation.mutate(deletePatientTarget.id);
        }}
      />
    </div>
  );
}

export default function CustomerAccountPage() {
  return (
    <RouteGuard
      predicate={{ capability: CAPABILITIES.CUSTOMERS_SELF, allowedScopes: ['SELF'] }}
      requiredLabel="customers:self (SELF scope)"
    >
      <CustomerAccountOverviewContent />
    </RouteGuard>
  );
}
