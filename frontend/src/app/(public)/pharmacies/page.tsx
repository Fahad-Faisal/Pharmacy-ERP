'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, MapPin } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { apiRequest } from '@/lib/api/client';
import { BANGLADESH_AREA_PRESETS, getActiveMapProvider } from '@/lib/maps/adapter';
import { queryKeys } from '@/lib/query/query-client';

interface PickupPointMatch {
  id?: string;
  locationId?: string;
  name?: string;
  addressLine1?: string;
  area?: string;
  city?: string;
  distanceKm?: number;
}

interface DeliveryZoneMatch {
  id?: string;
  code?: string;
  name?: string;
  baseDeliveryFee?: string;
  expressDeliveryFee?: string;
}

export default function PharmaciesAndPickupPage() {
  const [selectedPresetId, setSelectedPresetId] = React.useState(BANGLADESH_AREA_PRESETS[0]!.id);
  const preset =
    BANGLADESH_AREA_PRESETS.find((p) => p.id === selectedPresetId) ?? BANGLADESH_AREA_PRESETS[0]!;
  const mapProvider = getActiveMapProvider();

  const pickupQuery = useQuery({
    queryKey: queryKeys.pickupPoints.nearby(preset.latitude, preset.longitude, 10),
    queryFn: () =>
      apiRequest<PickupPointMatch[]>('/pickup-points/nearby', {
        query: {
          latitude: preset.latitude,
          longitude: preset.longitude,
          radiusKm: 10,
        },
      }),
  });

  const zoneQuery = useQuery({
    queryKey: queryKeys.organizations.deliveryZoneMatch(preset.latitude, preset.longitude),
    queryFn: () =>
      apiRequest<DeliveryZoneMatch | DeliveryZoneMatch[] | null>(
        '/organizations/delivery-zones/match',
        {
          query: {
            latitude: preset.latitude,
            longitude: preset.longitude,
          },
        },
      ),
  });

  const pickupPoints = Array.isArray(pickupQuery.data?.data) ? pickupQuery.data.data : [];
  const rawZone = zoneQuery.data?.data;
  const matchedZones = Array.isArray(rawZone) ? rawZone : rawZone ? [rawZone] : [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Partner Pharmacies, Pickup Points &amp; Delivery Coverage
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Verify Dhaka and Gazipur PostGIS delivery zone eligibility and locate nearby CareGrid
            pickup hubs.
          </p>
        </div>
        <Badge variant="neutral" className="rounded-full px-3 py-1">
          Map Adapter: {mapProvider}
        </Badge>
      </div>

      {/* Manual Dhaka/Gazipur Area Selector Fallback */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="text-[var(--text-primary)]">Select Your Area (Dhaka &amp; Gazipur)</CardTitle>
          <CardDescription className="text-xs text-[var(--text-secondary)]">
            Manual area selection is always supported without requiring external map tile servers.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Select
            aria-label="Select Dhaka or Gazipur area"
            value={selectedPresetId}
            onChange={(e) => setSelectedPresetId(e.target.value)}
            options={BANGLADESH_AREA_PRESETS.map((p) => ({
              value: p.id,
              label: `${p.label} (${p.district})`,
            }))}
            className="w-full sm:w-80"
          />
          <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
            Lat {preset.latitude.toFixed(4)}, Lng {preset.longitude.toFixed(4)}
          </span>
        </CardContent>
      </Card>

      {/* Delivery Zone Eligibility */}
      <section className="space-y-3">
        <h2 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
          Delivery Zone Eligibility
        </h2>
        {zoneQuery.isLoading ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : zoneQuery.isError ? (
          <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <CardContent className="py-5 text-sm text-[var(--text-secondary)]">
              Unable to query PostGIS delivery zone match from backend. Check API availability.
            </CardContent>
          </Card>
        ) : matchedZones.length === 0 ? (
          <EmptyState
            title="No configured delivery zone covers this point yet"
            description="Select another Dhaka/Gazipur area or verify configured PostGIS zones in ERP Organizations."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {matchedZones.map((zone, idx) => (
              <Card
                key={zone.id || idx}
                className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              >
                <CardContent className="flex items-start gap-3 py-4">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {zone.name || zone.code || 'Active Delivery Zone'}
                    </p>
                    <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                      Standard fee: ৳ {zone.baseDeliveryFee ?? '—'} • Express fee: ৳{' '}
                      {zone.expressDeliveryFee ?? '—'}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Nearby Pickup Points */}
      <section className="space-y-3">
        <h2 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
          Nearby Pickup Points (10 km radius)
        </h2>
        {pickupQuery.isLoading ? (
          <Skeleton className="h-28 w-full rounded-2xl" />
        ) : pickupQuery.isError ? (
          <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <CardContent className="py-5 text-sm text-[var(--text-secondary)]">
              Unable to load nearby pickup points from the backend API.
            </CardContent>
          </Card>
        ) : pickupPoints.length === 0 ? (
          <EmptyState
            title="No pickup points returned for this area"
            description="Configure pickup-enabled pharmacy locations in ERP Pickup Points to appear here."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {pickupPoints.map((pt, idx) => (
              <Card
                key={pt.id || pt.locationId || idx}
                className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              >
                <CardContent className="flex items-start gap-3 py-4">
                  <MapPin
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {pt.name || 'CareGrid Pickup Hub'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {[pt.addressLine1, pt.area, pt.city].filter(Boolean).join(', ')}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
