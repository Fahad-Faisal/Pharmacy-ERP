'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FileCheck2, MapPin, Pill, ShieldCheck, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { apiRequest } from '@/lib/api/client';
import type { OperationalRegion, ProductRecord } from '@/lib/api/contracts/types';
import { queryKeys } from '@/lib/query/query-client';

const CARE_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Centrally Governed Pricing',
    description:
      'Transparent BDT pricing controlled centrally to keep essential medicines affordable near hospitals and underserved communities.',
  },
  {
    icon: FileCheck2,
    title: 'Pharmacist-Verified Prescriptions',
    description:
      'Private prescription uploads reviewed by licensed pharmacists before dispensing—never auto-approved or exposed to delivery staff.',
  },
  {
    icon: Truck,
    title: 'Dhaka & Gazipur Fulfillment',
    description:
      'Split fulfillment across company warehouses, verified partner pharmacies, and convenient local pickup points.',
  },
];

export default function PublicLandingPage() {
  const featuredProducts = useQuery({
    queryKey: queryKeys.catalog.products({ page: 1, limit: 6 }),
    queryFn: () =>
      apiRequest<{ items?: ProductRecord[] } | ProductRecord[]>('/catalog/products', {
        query: { page: 1, limit: 6 },
      }),
  });

  const regionsQuery = useQuery({
    queryKey: queryKeys.organizations.regions(),
    queryFn: () => apiRequest<OperationalRegion[]>('/organizations/regions'),
  });

  const products: Array<ProductRecord & { unitSellingPrice?: string | null }> = Array.isArray(
    featuredProducts.data?.data,
  )
    ? featuredProducts.data.data
    : (featuredProducts.data?.data?.items ?? []);

  const regions: OperationalRegion[] = Array.isArray(regionsQuery.data?.data)
    ? regionsQuery.data.data
    : [];

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      {/* Hero */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm sm:p-10">
        <div className="max-w-2xl space-y-4">
          <Badge variant="brand" className="rounded-full px-3 py-1 text-xs font-semibold">
            Serving Dhaka &amp; Gazipur, Bangladesh
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
            Affordable, verified medicines powered by one unified pharmacy network.
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            CareGrid connects patients with centrally priced medicines, FEFO-tracked multi-warehouse
            inventory, verified partner pharmacies, and licensed pharmacist review.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/medicines">
              <Button
                variant="primary"
                size="lg"
                className="rounded-full bg-[var(--brand-primary)] px-6 text-white hover:bg-[var(--brand-primary-dark)]"
              >
                Browse Medicines
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>
            <Link href="/account/prescriptions">
              <Button
                variant="outline"
                size="lg"
                className="rounded-full border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              >
                Upload Prescription
              </Button>
            </Link>
            <Link href="/pharmacies">
              <Button
                variant="ghost"
                size="lg"
                className="rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
              >
                <MapPin className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                Pickup Points &amp; Coverage
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Core Pillars */}
      <section aria-labelledby="pillars-heading" className="space-y-4">
        <h2 id="pillars-heading" className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Built for clinical safety and medicine accessibility
        </h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {CARE_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <Card
                key={pillar.title}
                className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              >
                <CardHeader className="border-b-0 pb-5">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-[var(--text-primary)]">{pillar.title}</CardTitle>
                  <CardDescription className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {pillar.description}
                  </CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Featured Catalog from Live API */}
      <section aria-labelledby="featured-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="featured-heading" className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]">
              Catalog Preview
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Live products from the CareGrid catalog API. Final availability and BDT totals are
              confirmed server-side at checkout.
            </p>
          </div>
          <Link href="/medicines">
            <Button variant="outline" size="sm" className="rounded-full">
              View All Medicines
            </Button>
          </Link>
        </div>

        {featuredProducts.isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-36 w-full rounded-2xl" />
            ))}
          </div>
        ) : featuredProducts.isError ? (
          <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <CardContent className="py-6 text-sm text-[var(--text-secondary)]">
              Live catalog preview is currently unreachable. Check backend connectivity or browse
              the{' '}
              <Link href="/medicines" className="font-semibold text-[var(--brand-primary)] underline">
                medicine directory
              </Link>
              .
            </CardContent>
          </Card>
        ) : products.length === 0 ? (
          <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <CardContent className="flex items-center gap-3 py-6 text-sm text-[var(--text-secondary)]">
              <Pill className="h-5 w-5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>No medicines have been published in the connected backend catalog yet.</span>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                    {[product.strength, product.dosageForm].filter(Boolean).join(' • ') || (
                      <span className="font-mono">{product.sku}</span>
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between pt-0">
                  {product.unitSellingPrice ?? product.sellingPrice ? (
                    <MoneyDisplay
                      amount={product.unitSellingPrice ?? product.sellingPrice ?? '0.00'}
                      respectPrivacy={false}
                      className="tabular-nums text-sm font-bold text-[var(--text-primary)]"
                    />
                  ) : (
                    <span className="text-xs text-[var(--text-secondary)]">Price on product page</span>
                  )}
                  <Link href={`/medicines/${product.id}`}>
                    <Button variant="outline" size="sm" className="rounded-full">
                      Details
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Operational Regions */}
      <section aria-labelledby="regions-heading" className="space-y-3">
        <h2 id="regions-heading" className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
          Active Operational Regions
        </h2>
        {regionsQuery.isLoading ? (
          <Skeleton className="h-12 w-full rounded-2xl" />
        ) : regions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {regions.map((region) => (
              <Badge key={region.id} variant="neutral" className="rounded-full px-3 py-1">
                {region.name} ({region.district})
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">
            Initial coverage regions: Dhaka &amp; Gazipur. Verify exact delivery zone eligibility on
            the{' '}
            <Link href="/pharmacies" className="font-semibold text-[var(--brand-primary)] underline">
              Pharmacies &amp; Pickup
            </Link>{' '}
            page.
          </p>
        )}
      </section>
    </div>
  );
}
