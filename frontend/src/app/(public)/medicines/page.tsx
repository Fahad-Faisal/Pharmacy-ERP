'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { apiRequest } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/api/errors';
import type { ProductRecord } from '@/lib/api/contracts/types';
import { queryKeys } from '@/lib/query/query-client';
import { useCart } from '@/providers/cart-provider';
import { useToast } from '@/components/ui/toast';

function MedicinesCatalogContent() {
  const searchParams = useSearchParams();
  const [search, setSearch] = React.useState(searchParams.get('search') || '');
  const categoryId = searchParams.get('categoryId') || undefined;
  const [classification, setClassification] = React.useState('');
  const [page, setPage] = React.useState(1);
  const { addItem } = useCart();
  const { toast } = useToast();

  const query = useQuery({
    queryKey: queryKeys.catalog.products({
      search: search.trim() || undefined,
      categoryId,
      prescriptionClassification: classification || undefined,
      page,
      limit: 12,
    }),
    queryFn: () =>
      apiRequest<{ items?: ProductRecord[] } | ProductRecord[], PaginationMeta | null>(
        '/catalog/products',
        {
          query: {
            search: search.trim() || undefined,
            categoryId,
            prescriptionClassification: classification || undefined,
            page,
            limit: 12,
          },
        },
      ),
  });

  const products: ProductRecord[] = Array.isArray(query.data?.data)
    ? query.data.data
    : (query.data?.data?.items ?? []);
  const meta = query.data?.meta;

  const handleAddToCart = (product: ProductRecord & { unitSellingPrice?: string | null }) => {
    const activePrice = product.unitSellingPrice ?? product.sellingPrice ?? null;
    addItem(
      {
        productId: product.id,
        brandName: product.brandName,
        strength: product.strength,
        dosageForm: product.dosageForm,
        requiresPrescription: product.prescriptionClassification !== 'OTC',
        indicativeUnitPriceBdt: activePrice,
      },
      1,
    );
    toast({
      variant: 'success',
      title: 'Added to cart',
      description: `${product.brandName} added. Final availability and BDT total are confirmed server-side.`,
    });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Medicine Directory
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Search verified medicines by brand or generic. Listing presence does not guarantee
          immediate stock—live FEFO availability is verified during order confirmation.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center">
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
            placeholder="Search by brand name, generic, or SKU..."
          />
        </div>
        <Select
          aria-label="Filter by prescription classification"
          value={classification}
          onChange={(e) => {
            setClassification(e.target.value);
            setPage(1);
          }}
          options={[
            { value: '', label: 'All classifications' },
            { value: 'OTC', label: 'OTC (Over the Counter)' },
            { value: 'RX_REQUIRED', label: 'Prescription Required (Rx)' },
            { value: 'CONTROLLED', label: 'Controlled Medicine' },
          ]}
          className="w-full sm:w-60"
        />
      </div>

      {query.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-44 w-full rounded-2xl" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          title="Unable to load medicine catalog"
          description={query.error instanceof Error ? query.error.message : 'Backend request failed.'}
          onRetry={() => void query.refetch()}
        />
      ) : products.length === 0 ? (
        <EmptyState
          title="No medicines matched your filters"
          description="Try a different search term or reset your prescription classification filter."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <Card
                key={product.id}
                className="flex flex-col justify-between rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-shadow hover:shadow-md"
              >
                <CardHeader className="border-b-0">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base text-[var(--text-primary)]">
                      {product.brandName}
                    </CardTitle>
                    <Badge
                      variant={
                        product.prescriptionClassification === 'OTC' ? 'success' : 'warning'
                      }
                      className="rounded-full"
                    >
                      {product.prescriptionClassification}
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-[var(--text-secondary)]">
                    {[product.genericName, product.strength, product.dosageForm]
                      .filter(Boolean)
                      .join(' • ') || product.sku}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span className="font-mono">SKU: {product.sku}</span>
                    {(() => {
                      const p = product as ProductRecord & {
                        unitSellingPrice?: string | null;
                        mrpAmount?: string | null;
                      };
                      const activePrice = p.unitSellingPrice ?? p.sellingPrice ?? null;
                      return activePrice ? (
                        <span className="flex items-center gap-1.5">
                          {p.mrpAmount && p.mrpAmount !== activePrice ? (
                            <span className="tabular-nums text-[11px] line-through opacity-60">
                              <MoneyDisplay amount={p.mrpAmount} respectPrivacy={false} />
                            </span>
                          ) : null}
                          <MoneyDisplay
                            amount={activePrice}
                            respectPrivacy={false}
                            className="tabular-nums text-sm font-bold text-[var(--text-primary)]"
                          />
                        </span>
                      ) : (
                        <span>Price on quote</span>
                      );
                    })()}
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/medicines/${product.id}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full rounded-full">
                        View Details
                      </Button>
                    </Link>
                    <Button
                      variant="primary"
                      size="sm"
                      className="rounded-full bg-[var(--brand-primary)] px-4 text-white hover:bg-[var(--brand-primary-dark)]"
                      onClick={() => handleAddToCart(product)}
                    >
                      <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                      Add
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {meta && meta.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
              <span className="tabular-nums">
                Page {meta.page} of {meta.totalPages} ({meta.totalItems} items)
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function MedicinesPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <Skeleton className="h-10 w-64" />
        </div>
      }
    >
      <MedicinesCatalogContent />
    </React.Suspense>
  );
}
