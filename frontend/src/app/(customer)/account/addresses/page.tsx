'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MapPin, Pencil, Star, Trash2 } from 'lucide-react';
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
import { apiRequest } from '@/lib/api/client';
import type { CustomerAddressRecord } from '@/lib/api/contracts/types';
import { BANGLADESH_AREA_PRESETS } from '@/lib/maps/adapter';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { useToast } from '@/components/ui/toast';

const addressSchema = z.object({
  label: z.string().trim().min(1, 'Address label required (e.g. Home)'),
  recipientName: z.string().trim().min(2, 'Recipient name required'),
  recipientPhone: z.string().trim().min(6, 'Recipient phone required'),
  addressLine1: z.string().trim().min(4, 'Street / house / road details required'),
  area: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required'),
  district: z.string().trim().min(2, 'District is required'),
  presetId: z.string().optional(),
  isDefault: z.boolean().optional(),
});

type AddressValues = z.infer<typeof addressSchema>;

function CustomerAddressesContent() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const addressesQuery = useQuery({
    queryKey: queryKeys.customers.addresses(),
    queryFn: () => apiRequest<CustomerAddressRecord[]>('/customers/me/addresses'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddressValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      city: 'Dhaka',
      district: 'Dhaka',
      presetId: BANGLADESH_AREA_PRESETS[0]?.id,
      isDefault: true,
    },
  });

  const createAddressMutation = useMutation({
    mutationFn: (values: AddressValues) => {
      const preset = BANGLADESH_AREA_PRESETS.find((p) => p.id === values.presetId);
      return apiRequest<CustomerAddressRecord>('/customers/me/addresses', {
        method: 'POST',
        body: {
          label: values.label,
          recipientName: values.recipientName,
          recipientPhone: values.recipientPhone,
          addressLine1: values.addressLine1,
          area: values.area || preset?.label || undefined,
          city: values.city,
          district: values.district,
          latitude: preset?.latitude,
          longitude: preset?.longitude,
          isDefault: values.isDefault ?? false,
        },
      });
    },
    onSuccess: () => {
      reset();
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.addresses() });
      toast({ variant: 'success', title: 'Delivery address saved' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to save address',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const [editingAddress, setEditingAddress] = React.useState<CustomerAddressRecord | null>(null);
  const [editLabel, setEditLabel] = React.useState('');
  const [editRecipient, setEditRecipient] = React.useState('');
  const [editPhone, setEditPhone] = React.useState('');
  const [editLine1, setEditLine1] = React.useState('');
  const [editCity, setEditCity] = React.useState('');
  const [editDistrict, setEditDistrict] = React.useState('');
  const [deleteTarget, setDeleteTarget] = React.useState<CustomerAddressRecord | null>(null);

  const updateAddressMutation = useMutation({
    mutationFn: (payload: { id: string; body: Record<string, unknown> }) =>
      apiRequest<CustomerAddressRecord>(`/customers/me/addresses/${payload.id}`, {
        method: 'PATCH',
        body: payload.body,
      }),
    onSuccess: () => {
      setEditingAddress(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.addresses() });
      toast({ variant: 'success', title: 'Address updated' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to update address',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const deleteAddressMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/customers/me/addresses/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.addresses() });
      toast({ variant: 'success', title: 'Address deleted' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to delete address',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const addresses = Array.isArray(addressesQuery.data?.data) ? addressesQuery.data.data : [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Saved Delivery Addresses
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Manage your Dhaka &amp; Gazipur delivery addresses for faster checkout.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Your Addresses</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {addressesQuery.isLoading ? (
              <Skeleton className="h-28 w-full rounded-xl" />
            ) : addresses.length === 0 ? (
              <EmptyState
                title="No saved addresses"
                description="Add a delivery address to place scheduled or express medicine orders."
              />
            ) : (
              addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                      <MapPin className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                      {addr.label}
                    </span>
                    <div className="flex items-center gap-1">
                      {addr.isDefault ? (
                        <Badge variant="brand" className="rounded-full">
                          Default
                        </Badge>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Set as default"
                          onClick={() =>
                            updateAddressMutation.mutate({
                              id: addr.id,
                              body: { isDefault: true },
                            })
                          }
                        >
                          <Star className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${addr.label}`}
                        onClick={() => {
                          setEditingAddress(addr);
                          setEditLabel(addr.label);
                          setEditRecipient(addr.recipientName);
                          setEditPhone(addr.recipientPhone);
                          setEditLine1(addr.addressLine1);
                          setEditCity(addr.city);
                          setEditDistrict(addr.district);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${addr.label}`}
                        onClick={() => setDeleteTarget(addr)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                      </Button>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {addr.recipientName} (<span className="font-mono">{addr.recipientPhone}</span>)
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {[addr.addressLine1, addr.area, addr.city, addr.district]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="h-fit rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Add Delivery Address</CardTitle>
            <CardDescription className="text-xs text-[var(--text-secondary)]">
              Manual area preset provides safe PostGIS coordinates.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit((v) => createAddressMutation.mutate(v))}
              className="space-y-3"
              noValidate
            >
              <FormField id="addr-label" label="Label" required error={errors.label?.message}>
                <Input id="addr-label" className="text-xs" placeholder="Home / Hospital Gate" {...register('label')} />
              </FormField>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField
                  id="addr-recipient"
                  label="Recipient Name"
                  required
                  error={errors.recipientName?.message}
                >
                  <Input id="addr-recipient" className="text-xs" {...register('recipientName')} />
                </FormField>
                <FormField
                  id="addr-phone"
                  label="Recipient Phone"
                  required
                  error={errors.recipientPhone?.message}
                >
                  <Input id="addr-phone" className="text-xs" placeholder="+880 1XXX-XXXXXX" {...register('recipientPhone')} />
                </FormField>
              </div>
              <FormField
                id="addr-line1"
                label="House, Road, Ward / Flat"
                required
                error={errors.addressLine1?.message}
              >
                <Input id="addr-line1" className="text-xs" {...register('addressLine1')} />
              </FormField>
              <FormField id="addr-preset" label="Dhaka / Gazipur Area Preset">
                <Select
                  id="addr-preset"
                  options={BANGLADESH_AREA_PRESETS.map((p) => ({
                    value: p.id,
                    label: `${p.label} (${p.district})`,
                  }))}
                  {...register('presetId')}
                />
              </FormField>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField id="addr-city" label="City" required error={errors.city?.message}>
                  <Input id="addr-city" className="text-xs" {...register('city')} />
                </FormField>
                <FormField id="addr-district" label="District" required error={errors.district?.message}>
                  <Input id="addr-district" className="text-xs" {...register('district')} />
                </FormField>
              </div>
              <Button
                type="submit"
                variant="primary"
                className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-dark)]"
                isLoading={createAddressMutation.isPending}
              >
                Save Address
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
      <Dialog
        open={Boolean(editingAddress)}
        onClose={() => setEditingAddress(null)}
        title="Edit Delivery Address"
      >
        <div className="space-y-3">
          <FormField id="edit-addr-label" label="Label">
            <Input id="edit-addr-label" className="text-xs" value={editLabel} onChange={(e) => setEditLabel(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="edit-addr-rec" label="Recipient Name">
              <Input id="edit-addr-rec" className="text-xs" value={editRecipient} onChange={(e) => setEditRecipient(e.target.value)} />
            </FormField>
            <FormField id="edit-addr-phone" label="Recipient Phone">
              <Input id="edit-addr-phone" className="text-xs" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </FormField>
          </div>
          <FormField id="edit-addr-line1" label="Address Line 1">
            <Input id="edit-addr-line1" className="text-xs" value={editLine1} onChange={(e) => setEditLine1(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="edit-addr-city" label="City">
              <Input id="edit-addr-city" className="text-xs" value={editCity} onChange={(e) => setEditCity(e.target.value)} />
            </FormField>
            <FormField id="edit-addr-district" label="District">
              <Input id="edit-addr-district" className="text-xs" value={editDistrict} onChange={(e) => setEditDistrict(e.target.value)} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditingAddress(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={updateAddressMutation.isPending}
              onClick={() => {
                if (!editingAddress) return;
                updateAddressMutation.mutate({
                  id: editingAddress.id,
                  body: {
                    label: editLabel.trim() || undefined,
                    recipientName: editRecipient.trim() || undefined,
                    recipientPhone: editPhone.trim() || undefined,
                    addressLine1: editLine1.trim() || undefined,
                    city: editCity.trim() || undefined,
                    district: editDistrict.trim() || undefined,
                  },
                });
              }}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete delivery address?"
        description={`Delete "${deleteTarget?.label ?? ''}"? Addresses linked to past orders cannot be deleted.`}
        confirmLabel="Delete Address"
        destructive
        isSubmitting={deleteAddressMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteAddressMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}

export default function CustomerAddressesPage() {
  return (
    <RouteGuard
      predicate={{ capability: CAPABILITIES.CUSTOMERS_SELF, allowedScopes: ['SELF'] }}
      requiredLabel="customers:self (SELF scope)"
    >
      <CustomerAddressesContent />
    </RouteGuard>
  );
}
