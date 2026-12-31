'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Calculator, ShieldAlert, ShoppingBag } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QuantityInput } from '@/components/ui/quantity-input';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/feedback/error-state';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { apiRequest } from '@/lib/api/client';
import type { PriceCalculationResult, ProductRecord } from '@/lib/api/contracts/types';
import { queryKeys } from '@/lib/query/query-client';
import { useCart } from '@/providers/cart-provider';
import { useToast } from '@/components/ui/toast';

export default function MedicineDetailPage() {
  const params = useParams<{ id: string }>();
  const productId = params.id;
  const [quantity, setQuantity] = React.useState(1);
  const [promoCode, setPromoCode] = React.useState('');
  const { addItem } = useCart();
  const { toast } = useToast();

  const productQuery = useQuery({
    queryKey: queryKeys.catalog.productDetail(productId),
    queryFn: () => apiRequest<ProductRecord>(`/catalog/products/${productId}`),
    enabled: Boolean(productId),
  });

  const priceMutation = useMutation({
    mutationFn: () =>
      apiRequest<PriceCalculationResult>('/pricing/calculate', {
        method: 'POST',
        body: {
          productId,
          quantity,
          promoCode: promoCode.trim() || undefined,
        },
      }),
  });

  if (productQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8 sm:px-6 lg:px-8">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (productQuery.isError || !productQuery.data?.data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <ErrorState
          title="Medicine details unavailable"
          description={
            productQuery.error instanceof Error
              ? productQuery.error.message
              : 'Could not load this product.'
          }
          onRetry={() => void productQuery.refetch()}
        />
      </div>
    );
  }

  const product = productQuery.data.data as ProductRecord & {
    unitSellingPrice?: string | null;
    mrpAmount?: string | null;
  };
  const requiresRx = product.prescriptionClassification !== 'OTC';
  const calculated = priceMutation.data?.data as
    | (PriceCalculationResult & { unitSellingPrice?: string; mrpAmount?: string })
    | undefined;
  const activeUnitPrice =
    calculated?.unitSellingPrice ??
    calculated?.unitPrice ??
    product.unitSellingPrice ??
    product.sellingPrice ??
    null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/medicines"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-primary)] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Medicine Directory
      </Link>

      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-2xl font-extrabold text-[var(--text-primary)]">
                {product.brandName}
              </CardTitle>
              <CardDescription className="mt-1 text-xs text-[var(--text-secondary)]">
                {[product.genericName, product.strength, product.dosageForm]
                  .filter(Boolean)
                  .join(' • ')}
              </CardDescription>
            </div>
            <Badge variant={requiresRx ? 'warning' : 'success'} className="rounded-full">
              {product.prescriptionClassification}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {requiresRx ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Prescription Required:</strong> A valid prescription reviewed and approved
                by a licensed CareGrid pharmacist is mandatory before dispensing.
              </p>
            </div>
          ) : null}

          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">SKU</dt>
              <dd className="font-mono font-semibold text-[var(--text-primary)]">{product.sku}</dd>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Packaging &amp; Unit</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {product.packSize ? `${product.packSize} ${product.unitOfMeasure || 'units'}` : 'Standard pack'}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Storage Requirement</dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {product.storageRequirement || 'Standard ambient storage'}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">DGDA DAR Registration</dt>
              <dd className="font-mono font-medium text-[var(--text-primary)]">
                {product.dgdaDarNo || 'Not listed'}
              </dd>
            </div>
            {activeUnitPrice ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 sm:col-span-2">
                <dt className="text-xs text-[var(--text-secondary)]">Active Approved Retail Price</dt>
                <dd className="mt-0.5 flex items-baseline gap-2">
                  <MoneyDisplay
                    amount={activeUnitPrice}
                    respectPrivacy={false}
                    className="tabular-nums text-lg font-bold text-[var(--brand-primary)]"
                  />
                  {product.mrpAmount && product.mrpAmount !== activeUnitPrice ? (
                    <span className="tabular-nums text-xs text-[var(--text-secondary)] line-through">
                      MRP <MoneyDisplay amount={product.mrpAmount} respectPrivacy={false} />
                    </span>
                  ) : null}
                </dd>
              </div>
            ) : null}
          </dl>

          {/* Authoritative Server-Side Price Quote */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Check Server-Authoritative BDT Price
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <span className="block text-xs text-[var(--text-secondary)]">Quantity</span>
                <QuantityInput value={quantity} onChange={setQuantity} min={1} max={99} />
              </div>
              <div className="min-w-[160px] flex-1 space-y-1">
                <label htmlFor="promo-code" className="block text-xs text-[var(--text-secondary)]">
                  Promo code (optional)
                </label>
                <Input
                  id="promo-code"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="Enter promo code"
                  className="text-xs"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => priceMutation.mutate()}
                isLoading={priceMutation.isPending}
              >
                <Calculator className="h-4 w-4" aria-hidden="true" />
                Calculate Price
              </Button>
            </div>

            {priceMutation.isError ? (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {priceMutation.error instanceof Error
                  ? priceMutation.error.message
                  : 'Unable to calculate server price.'}
              </p>
            ) : null}

            {calculated ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brand-primary)]/25 bg-[var(--brand-primary)]/10 px-3.5 py-2.5 text-sm">
                <span className="text-[var(--text-primary)]">
                  Server quote ({calculated.quantity ?? quantity} ×{' '}
                  <MoneyDisplay
                    amount={calculated.unitSellingPrice ?? calculated.unitPrice}
                    currency={calculated.currency}
                    respectPrivacy={false}
                    className="tabular-nums"
                  />
                  ):
                </span>
                <MoneyDisplay
                  amount={calculated.lineTotal}
                  currency={calculated.currency}
                  respectPrivacy={false}
                  className="tabular-nums text-base font-bold text-[var(--brand-primary)]"
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button
              variant="primary"
              size="lg"
              className="rounded-full bg-[var(--brand-primary)] px-6 text-white hover:bg-[var(--brand-primary-dark)]"
              onClick={() => {
                addItem(
                  {
                    productId: product.id,
                    brandName: product.brandName,
                    strength: product.strength,
                    dosageForm: product.dosageForm,
                    requiresPrescription: requiresRx,
                    indicativeUnitPriceBdt: activeUnitPrice,
                  },
                  quantity,
                );
                toast({
                  variant: 'success',
                  title: 'Added to cart',
                  description: `${quantity} × ${product.brandName} added to your order cart.`,
                });
              }}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Add to Cart
            </Button>
            <Link href="/account/orders">
              <Button variant="outline" size="lg" className="rounded-full">
                Proceed to Checkout
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
