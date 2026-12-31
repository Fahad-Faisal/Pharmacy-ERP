'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/ui/form-field';
import { EntitySelect } from '@/components/forms/entity-select';
import { QuantityInput } from '@/components/ui/quantity-input';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { apiRequest } from '@/lib/api/client';
import { ApiClientError } from '@/lib/api/errors';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import type {
  CustomerAddressRecord,
  OrderRecord,
  PatientRecord,
} from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { useCart } from '@/providers/cart-provider';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/formatting/date';

function CustomerOrdersContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const cart = useCart();

  const [deliveryMode, setDeliveryMode] = React.useState<'STANDARD' | 'EXPRESS' | 'PICKUP_POINT'>('STANDARD');
  const [deliveryAddressId, setDeliveryAddressId] = React.useState('');
  const [pickupLocationId, setPickupLocationId] = React.useState('');
  const [patientId, setPatientId] = React.useState('');
  const [prescriptionId, setPrescriptionId] = React.useState('');
  const [promoCode, setPromoCode] = React.useState('');
  const [notes, setNotes] = React.useState('');

  // Per-intent Idempotency-Key controller (reuses exact key on retries of unchanged payload)
  const idempotencyRef = React.useRef(new IdempotencyIntentController());

  const ordersQuery = useQuery({
    queryKey: queryKeys.orders.list({}, { page: 1, limit: 20 }),
    queryFn: () =>
      apiRequest<{ items?: OrderRecord[] } | OrderRecord[]>('/orders', {
        query: { page: 1, limit: 20 },
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const addressesQuery = useQuery({
    queryKey: queryKeys.customers.addresses(),
    queryFn: () => apiRequest<CustomerAddressRecord[]>('/customers/me/addresses'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const patientsQuery = useQuery({
    queryKey: queryKeys.customers.patients(),
    queryFn: () => apiRequest<PatientRecord[]>('/customers/me/patients'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const pickupPointsQuery = useQuery({
    queryKey: ['pickup-points', 'nearby', 'checkout'],
    queryFn: () =>
      apiRequest<Array<{ id: string; locationId?: string; name?: string; locationName?: string; area?: string; city?: string }>>(
        '/pickup-points/nearby',
        { query: { latitude: 23.7259, longitude: 90.3976, radiusKm: 50 } },
      ),
    enabled: deliveryMode === 'PICKUP_POINT',
  });

  const createOrderMutation = useMutation({
    mutationFn: () => {
      if (cart.items.length === 0) {
        throw new Error('Add at least one medicine to your cart first.');
      }
      if (deliveryMode === 'PICKUP_POINT' && !pickupLocationId) {
        throw new Error('Please select a pickup point location.');
      }
      const payload = {
        patientId: patientId || undefined,
        deliveryAddressId: deliveryMode === 'PICKUP_POINT' ? undefined : deliveryAddressId || undefined,
        pickupLocationId: deliveryMode === 'PICKUP_POINT' ? pickupLocationId || undefined : undefined,
        deliveryMode,
        prescriptionId: prescriptionId.trim() || undefined,
        promoCode: promoCode.trim() || undefined,
        notes: notes.trim() || undefined,
        lines: cart.items.map((item) => ({
          productId: item.productId,
          quantity: String(item.quantity),
        })),
      };
      const idempotencyKey = idempotencyRef.current.getKeyForPayload(payload);
      return apiRequest<OrderRecord>('/orders', {
        method: 'POST',
        body: payload,
        idempotencyKey,
      });
    },
    onSuccess: (res) => {
      idempotencyRef.current.markSucceeded();
      cart.clearCart();
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.list({}, { page: 1, limit: 20 }) });
      toast({
        variant: 'success',
        title: 'Order created',
        description: 'Backend has calculated the authoritative BDT total. Confirm availability next.',
      });
      if (res.data?.id) {
        router.push(`/account/orders/${res.data.id}`);
      }
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 422)) {
        idempotencyRef.current.markTerminalRejection();
      } else {
        idempotencyRef.current.preserveForUncertainOutcome();
      }
      toast({
        variant: 'error',
        title: 'Order submission failed',
        description:
          err instanceof Error
            ? `${err.message} (Safe retry preserves your Idempotency-Key.)`
            : 'Unable to submit order.',
      });
    },
  });

  const orders: OrderRecord[] = Array.isArray(ordersQuery.data?.data)
    ? ordersQuery.data.data
    : (ordersQuery.data?.data?.items ?? []);
  const addresses = Array.isArray(addressesQuery.data?.data) ? addressesQuery.data.data : [];
  const patients = Array.isArray(patientsQuery.data?.data) ? patientsQuery.data.data : [];
  const pickupPoints = Array.isArray(pickupPointsQuery.data?.data) ? pickupPointsQuery.data.data : [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Cart Checkout &amp; My Orders
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Submit idempotent orders, track split fulfillment, and confirm partial availability
          proposals.
        </p>
      </div>

      {/* Active Cart Checkout */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="text-[var(--text-primary)]">
            Active Cart (<span className="tabular-nums">{cart.totalItemCount}</span> items)
          </CardTitle>
          <CardDescription className="text-xs text-[var(--text-secondary)]">
            Authoritative prices, discounts, delivery fees, and FEFO stock reservations are
            computed strictly by the CareGrid backend upon order creation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {cart.items.length === 0 ? (
            <EmptyState
              title="Your cart is empty"
              description="Browse the medicine catalog to add medicines to your order."
              action={
                <Link href="/medicines">
                  <Button
                    variant="primary"
                    size="sm"
                    className="rounded-full bg-[var(--brand-primary)] px-5 text-white hover:bg-[var(--brand-primary-dark)]"
                  >
                    Browse Medicines
                  </Button>
                </Link>
              }
            />
          ) : (
            <>
              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                {cart.items.map((item) => (
                  <div
                    key={item.productId}
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.brandName}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        {item.requiresPrescription ? (
                          <Badge variant="warning" className="rounded-full">
                            Rx Required
                          </Badge>
                        ) : (
                          <Badge variant="success" className="rounded-full">
                            OTC
                          </Badge>
                        )}
                        {item.indicativeUnitPriceBdt ? (
                          <span>
                            Indicative: <MoneyDisplay amount={item.indicativeUnitPriceBdt} className="tabular-nums" />
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <QuantityInput
                        value={item.quantity}
                        onChange={(q) => cart.updateQuantity(item.productId, q)}
                        min={1}
                        max={99}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        className="rounded-full"
                        aria-label={`Remove ${item.brandName}`}
                        onClick={() => cart.removeItem(item.productId)}
                      >
                        <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {cart.estimatedSubtotalBdt ? (
                <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs">
                  <span className="text-[var(--text-secondary)]">
                    Estimated subtotal (non-authoritative preview — backend calculates final payable
                    BDT):
                  </span>
                  <MoneyDisplay amount={cart.estimatedSubtotalBdt} className="tabular-nums font-bold text-[var(--text-primary)]" />
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField id="order-delivery-mode" label="Delivery Mode" required>
                  <Select
                    id="order-delivery-mode"
                    value={deliveryMode}
                    onChange={(e) =>
                      setDeliveryMode(e.target.value as 'STANDARD' | 'EXPRESS' | 'PICKUP_POINT')
                    }
                    options={[
                      { value: 'STANDARD', label: 'Standard Delivery' },
                      { value: 'EXPRESS', label: 'Express Delivery' },
                      { value: 'PICKUP_POINT', label: 'Pickup Point Handover' },
                    ]}
                  />
                </FormField>

                {deliveryMode !== 'PICKUP_POINT' ? (
                  <FormField id="order-address" label="Delivery Address">
                    <Select
                      id="order-address"
                      value={deliveryAddressId}
                      onChange={(e) => setDeliveryAddressId(e.target.value)}
                      options={[
                        { value: '', label: addresses.length ? 'Select saved address...' : 'No saved addresses yet' },
                        ...addresses.map((a) => ({
                          value: a.id,
                          label: `${a.label} — ${a.addressLine1}, ${a.city}`,
                        })),
                      ]}
                    />
                  </FormField>
                ) : (
                  <FormField id="order-pickup-point" label="Pickup Point Location" required>
                    <Select
                      id="order-pickup-point"
                      value={pickupLocationId}
                      onChange={(e) => setPickupLocationId(e.target.value)}
                      options={[
                        {
                          value: '',
                          label: pickupPointsQuery.isLoading
                            ? 'Loading pickup points...'
                            : pickupPoints.length
                              ? 'Select pickup point...'
                              : 'No active pickup points found',
                        },
                        ...pickupPoints.map((pp) => ({
                          value: pp.locationId || pp.id,
                          label: `${pp.name || pp.locationName || pp.id.slice(0, 8)}${pp.area || pp.city ? ` — ${[pp.area, pp.city].filter(Boolean).join(', ')}` : ''}`,
                        })),
                      ]}
                    />
                  </FormField>
                )}

                <FormField id="order-patient" label="Patient Profile (optional)">
                  <Select
                    id="order-patient"
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    options={[
                      { value: '', label: 'Select patient...' },
                      ...patients.map((p) => ({
                        value: p.id,
                        label: `${p.fullName} (${p.relationshipToCustomer})`,
                      })),
                    ]}
                  />
                </FormField>

                <FormField
                  id="order-rx-id"
                  label="Approved Prescription"
                  required={cart.hasPrescriptionItems}
                >
                  <EntitySelect
                    id="order-rx-id"
                    endpoint="/prescriptions"
                    value={prescriptionId}
                    onChange={setPrescriptionId}
                    placeholder="Select approved prescription…"
                    mapItem={(item) => {
                      const rx = item as {
                        id: string;
                        prescriptionNumber?: string;
                        status?: string;
                        prescriberName?: string;
                      };
                      return {
                        value: rx.id,
                        label: rx.prescriptionNumber || rx.id.slice(0, 8),
                        sublabel: [rx.status, rx.prescriberName].filter(Boolean).join(' · '),
                      };
                    }}
                  />
                </FormField>

                <FormField id="order-promo" label="Promo Code (optional)">
                  <Input
                    id="order-promo"
                    className="text-xs"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                  />
                </FormField>

                <FormField id="order-notes" label="Delivery Notes (optional)">
                  <Input
                    id="order-notes"
                    className="text-xs"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Gate instructions..."
                  />
                </FormField>
              </div>

              <Button
                variant="primary"
                className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-dark)]"
                onClick={() => createOrderMutation.mutate()}
                isLoading={createOrderMutation.isPending}
              >
                Place Order (Idempotent)
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      {/* Order History */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="text-[var(--text-primary)]">Order History</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {ordersQuery.isLoading ? (
            <Skeleton className="h-28 w-full rounded-xl" />
          ) : orders.length === 0 ? (
            <EmptyState
              title="No orders yet"
              description="Your submitted orders and fulfillment tracking will appear here."
            />
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {order.orderNumber || order.id.slice(0, 8)}
                    </span>
                    <Badge variant="brand" className="rounded-full">
                      {order.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {order.deliveryMode} • {formatDateTime(order.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <MoneyDisplay
                    amount={order.totalAmount}
                    currency={order.currency || 'BDT'}
                    className="tabular-nums text-sm font-bold text-[var(--text-primary)]"
                  />
                  <Link href={`/account/orders/${order.id}`}>
                    <Button variant="outline" size="sm" className="rounded-full">
                      View &amp; Track
                    </Button>
                  </Link>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CustomerOrdersPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { allOf: [CAPABILITIES.ORDERS_READ, CAPABILITIES.ORDERS_CREATE] },
        allowedScopes: ['SELF'],
      }}
      requiredLabel="orders:read AND orders:create (SELF scope)"
    >
      <CustomerOrdersContent />
    </RouteGuard>
  );
}
