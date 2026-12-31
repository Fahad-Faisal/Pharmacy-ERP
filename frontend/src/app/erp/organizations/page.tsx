'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, PowerOff } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/api/errors';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { usePaginated } from '@/lib/hooks/use-paginated';
import type { LocationRecord, OrganizationRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys } from '@/lib/query/query-client';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface RegionRow {
  id: string;
  code: string;
  name: string;
  division: string;
  district: string;
  isActive: boolean;
}

interface DeliveryZoneRow {
  id: string;
  code: string;
  name: string;
  regionId?: string | null;
  regionName?: string | null;
  warehouseLocationId?: string | null;
  warehouseName?: string | null;
  centerLatitude: string | number;
  centerLongitude: string | number;
  radiusKm: string | number;
  baseDeliveryFee: string;
  expressDeliveryFee: string;
  isActive: boolean;
}

function ErpOrganizationsContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('orgs');
  const orgPaging = usePaginated({ initialLimit: 25 });
  const locPaging = usePaginated({ initialLimit: 25 });
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };

  // Create Org form state
  const [orgCode, setOrgCode] = React.useState('');
  const [orgName, setOrgName] = React.useState('');
  const [orgType, setOrgType] = React.useState('COMPANY');

  // Create Location form state
  const [locOrgId, setLocOrgId] = React.useState('');
  const [locCode, setLocCode] = React.useState('');
  const [locName, setLocName] = React.useState('');
  const [locType, setLocType] = React.useState('WAREHOUSE');
  const [addressLine1, setAddressLine1] = React.useState('');
  const [city, setCity] = React.useState('Dhaka');
  const [district, setDistrict] = React.useState('Dhaka');

  // Create Region form state
  const [regCode, setRegCode] = React.useState('');
  const [regName, setRegName] = React.useState('');
  const [regDivision, setRegDivision] = React.useState('Dhaka');
  const [regDistrict, setRegDistrict] = React.useState('Dhaka');

  // Create Delivery Zone form state
  const [dzCode, setDzCode] = React.useState('');
  const [dzName, setDzName] = React.useState('');
  const [dzLat, setDzLat] = React.useState('23.7259');
  const [dzLng, setDzLng] = React.useState('90.3976');
  const [dzRadius, setDzRadius] = React.useState('10');
  const [dzBaseFee, setDzBaseFee] = React.useState('40.00');
  const [dzExpressFee, setDzExpressFee] = React.useState('80.00');

  // Edit / Deactivate modals
  const [editOrg, setEditOrg] = React.useState<OrganizationRecord | null>(null);
  const [editOrgName, setEditOrgName] = React.useState('');
  const [editOrgStatus, setEditOrgStatus] = React.useState('ACTIVE');
  const [deactivateTarget, setDeactivateTarget] = React.useState<{
    kind: 'org' | 'loc' | 'region' | 'zone';
    id: string;
    label: string;
  } | null>(null);

  const [editLoc, setEditLoc] = React.useState<LocationRecord | null>(null);
  const [editLocName, setEditLocName] = React.useState('');
  const [editLocAddress, setEditLocAddress] = React.useState('');
  const [editLocCity, setEditLocCity] = React.useState('');
  const [editLocStatus, setEditLocStatus] = React.useState('ACTIVE');

  const [editRegion, setEditRegion] = React.useState<RegionRow | null>(null);
  const [editRegName, setEditRegName] = React.useState('');
  const [editRegDiv, setEditRegDiv] = React.useState('');
  const [editRegDist, setEditRegDist] = React.useState('');

  const [editZone, setEditZone] = React.useState<DeliveryZoneRow | null>(null);
  const [editZoneName, setEditZoneName] = React.useState('');
  const [editZoneRadius, setEditZoneRadius] = React.useState('');
  const [editZoneBase, setEditZoneBase] = React.useState('');
  const [editZoneExpress, setEditZoneExpress] = React.useState('');

  const orgsQuery = useQuery({
    queryKey: queryKeys.organizations.list(scopeKey, { page: orgPaging.page, limit: orgPaging.limit }),
    queryFn: () =>
      apiRequest<{ items?: OrganizationRecord[] } | OrganizationRecord[], PaginationMeta | null>(
        '/organizations',
        {
          query: { page: orgPaging.page, limit: orgPaging.limit },
          scope: activeScope,
        },
      ),
    enabled: hasPermission(CAPABILITIES.ORGANIZATIONS_READ),
  });

  const locationsQuery = useQuery({
    queryKey: queryKeys.organizations.locations(scopeKey, { page: locPaging.page, limit: locPaging.limit }),
    queryFn: () =>
      apiRequest<{ items?: LocationRecord[] } | LocationRecord[], PaginationMeta | null>(
        '/organizations/locations',
        {
          query: { page: locPaging.page, limit: locPaging.limit },
          scope: activeScope,
        },
      ),
    enabled: hasPermission(CAPABILITIES.LOCATIONS_READ),
  });

  const regionsQuery = useQuery({
    queryKey: ['organizations', 'regions'] as const,
    queryFn: () => apiRequest<RegionRow[]>('/organizations/regions'),
  });

  const zonesQuery = useQuery({
    queryKey: ['organizations', 'delivery-zones', scopeKey] as const,
    queryFn: () =>
      apiRequest<DeliveryZoneRow[]>('/organizations/delivery-zones', { scope: activeScope }),
    enabled: hasPermission(CAPABILITIES.LOCATIONS_READ),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['organizations'] });
  };

  const createOrgMutation = useMutation({
    mutationFn: () =>
      apiRequest('/organizations', {
        method: 'POST',
        body: { code: orgCode.trim(), name: orgName.trim(), orgType },
        scope: activeScope,
      }),
    onSuccess: () => {
      setOrgCode('');
      setOrgName('');
      invalidateAll();
      toast({ variant: 'success', title: 'Organization created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateOrgMutation = useMutation({
    mutationFn: () => {
      if (!editOrg) throw new Error('No organization selected');
      return apiRequest(`/organizations/${editOrg.id}`, {
        method: 'PATCH',
        body: { name: editOrgName.trim() || undefined, status: editOrgStatus },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditOrg(null);
      invalidateAll();
      toast({ variant: 'success', title: 'Organization updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createLocationMutation = useMutation({
    mutationFn: () =>
      apiRequest('/organizations/locations', {
        method: 'POST',
        body: {
          organizationId: locOrgId.trim(),
          code: locCode.trim(),
          name: locName.trim(),
          locationType: locType,
          addressLine1: addressLine1.trim(),
          city: city.trim(),
          district: district.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setLocCode('');
      setLocName('');
      setAddressLine1('');
      invalidateAll();
      toast({ variant: 'success', title: 'Location created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateLocMutation = useMutation({
    mutationFn: () => {
      if (!editLoc) throw new Error('No location selected');
      return apiRequest(`/organizations/locations/${editLoc.id}`, {
        method: 'PATCH',
        body: {
          name: editLocName.trim() || undefined,
          addressLine1: editLocAddress.trim() || undefined,
          city: editLocCity.trim() || undefined,
          status: editLocStatus,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditLoc(null);
      invalidateAll();
      toast({ variant: 'success', title: 'Location updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createRegionMutation = useMutation({
    mutationFn: () =>
      apiRequest('/organizations/regions', {
        method: 'POST',
        body: {
          code: regCode.trim(),
          name: regName.trim(),
          division: regDivision.trim(),
          district: regDistrict.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRegCode('');
      setRegName('');
      invalidateAll();
      toast({ variant: 'success', title: 'Operational region created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateRegionMutation = useMutation({
    mutationFn: () => {
      if (!editRegion) throw new Error('No region selected');
      return apiRequest(`/organizations/regions/${editRegion.id}`, {
        method: 'PATCH',
        body: {
          name: editRegName.trim() || undefined,
          division: editRegDiv.trim() || undefined,
          district: editRegDist.trim() || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditRegion(null);
      invalidateAll();
      toast({ variant: 'success', title: 'Region updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createZoneMutation = useMutation({
    mutationFn: () =>
      apiRequest('/organizations/delivery-zones', {
        method: 'POST',
        body: {
          code: dzCode.trim(),
          name: dzName.trim(),
          centerLatitude: Number(dzLat),
          centerLongitude: Number(dzLng),
          radiusKm: Number(dzRadius),
          baseDeliveryFee: dzBaseFee.trim(),
          expressDeliveryFee: dzExpressFee.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setDzCode('');
      setDzName('');
      invalidateAll();
      toast({ variant: 'success', title: 'Delivery zone created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateZoneMutation = useMutation({
    mutationFn: () => {
      if (!editZone) throw new Error('No zone selected');
      return apiRequest(`/organizations/delivery-zones/${editZone.id}`, {
        method: 'PATCH',
        body: {
          name: editZoneName.trim() || undefined,
          radiusKm: editZoneRadius ? Number(editZoneRadius) : undefined,
          baseDeliveryFee: editZoneBase.trim() || undefined,
          expressDeliveryFee: editZoneExpress.trim() || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditZone(null);
      invalidateAll();
      toast({ variant: 'success', title: 'Delivery zone updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (target: { kind: 'org' | 'loc' | 'region' | 'zone'; id: string }) => {
      const pathMap = {
        org: `/organizations/${target.id}`,
        loc: `/organizations/locations/${target.id}`,
        region: `/organizations/regions/${target.id}`,
        zone: `/organizations/delivery-zones/${target.id}`,
      };
      return apiRequest(pathMap[target.kind], { method: 'DELETE', scope: activeScope });
    },
    onSuccess: () => {
      setDeactivateTarget(null);
      invalidateAll();
      toast({ variant: 'success', title: 'Record deactivated' });
    },
    onError: (e) =>
      toast({
        variant: 'error',
        title: 'Deactivation blocked',
        description: e instanceof Error ? e.message : '',
      }),
  });

  const orgs: OrganizationRecord[] = Array.isArray(orgsQuery.data?.data)
    ? orgsQuery.data.data
    : (orgsQuery.data?.data?.items ?? []);
  const locations: LocationRecord[] = Array.isArray(locationsQuery.data?.data)
    ? locationsQuery.data.data
    : (locationsQuery.data?.data?.items ?? []);
  const regions = Array.isArray(regionsQuery.data?.data) ? regionsQuery.data.data : [];
  const zones = Array.isArray(zonesQuery.data?.data) ? zonesQuery.data.data : [];

  const canManageOrgs = hasPermission(CAPABILITIES.ORGANIZATIONS_MANAGE);
  const canManageLocs = hasPermission(CAPABILITIES.LOCATIONS_MANAGE);

  const orgColumns: DataTableColumn<OrganizationRecord>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Organization Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="neutral">{r.orgType}</Badge> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={(r.status || 'ACTIVE') === 'ACTIVE' ? 'positive' : 'negative'}>
          {r.status || 'ACTIVE'}
        </Badge>
      ),
    },
    ...(canManageOrgs
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: OrganizationRecord) => (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${r.name}`}
                  onClick={() => {
                    setEditOrg(r);
                    setEditOrgName(r.name);
                    setEditOrgStatus(r.status || 'ACTIVE');
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {r.status !== 'INACTIVE' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Deactivate ${r.name}`}
                    onClick={() => setDeactivateTarget({ kind: 'org', id: r.id, label: r.name })}
                  >
                    <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  const locColumns: DataTableColumn<LocationRecord>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Location', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="brand">{r.locationType}</Badge> },
    { id: 'city', header: 'City / District', accessor: (r) => `${r.city}, ${r.district}` },
    ...(canManageLocs
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: LocationRecord) => (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${r.name}`}
                  onClick={() => {
                    setEditLoc(r);
                    setEditLocName(r.name);
                    setEditLocAddress(r.addressLine1 || '');
                    setEditLocCity(r.city || '');
                    setEditLocStatus(r.status || 'ACTIVE');
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Deactivate ${r.name}`}
                  onClick={() => setDeactivateTarget({ kind: 'loc', id: r.id, label: r.name })}
                >
                  <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const regionColumns: DataTableColumn<RegionRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Region Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'div', header: 'Division / District', accessor: (r) => `${r.division} / ${r.district}` },
    ...(canManageOrgs
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: RegionRow) => (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditRegion(r);
                    setEditRegName(r.name);
                    setEditRegDiv(r.division);
                    setEditRegDist(r.district);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeactivateTarget({ kind: 'region', id: r.id, label: r.name })}
                >
                  <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const zoneColumns: DataTableColumn<DeliveryZoneRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Zone Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'radius', header: 'Radius', align: 'right', accessor: (r) => <span className="tabular-nums">{r.radiusKm} km</span> },
    {
      id: 'fees',
      header: 'Base / Express',
      accessor: (r) => (
        <span className="tabular-nums text-xs">
          <MoneyDisplay amount={r.baseDeliveryFee} /> / <MoneyDisplay amount={r.expressDeliveryFee} />
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'negative'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>,
    },
    ...(canManageLocs
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: DeliveryZoneRow) => (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditZone(r);
                    setEditZoneName(r.name);
                    setEditZoneRadius(String(r.radiusKm));
                    setEditZoneBase(String(r.baseDeliveryFee));
                    setEditZoneExpress(String(r.expressDeliveryFee));
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {r.isActive ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeactivateTarget({ kind: 'zone', id: r.id, label: r.name })}
                  >
                    <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Organizations, Warehouses, Regions &amp; Delivery Zones
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Multi-organization structure for company warehouses, partner pharmacies, pickup hubs, and coverage zones.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="info" className="tabular-nums">
            {orgs.length} Orgs • {locations.length} Locations • {zones.length} Zones
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === 'orgs') {
                downloadCsv(
                  'caregrid-organizations.csv',
                  ['Code', 'Name', 'Type', 'Status'],
                  orgs.map((o) => [o.code, o.name, o.orgType, o.status || 'ACTIVE']),
                );
              } else if (tab === 'locations') {
                downloadCsv(
                  'caregrid-locations.csv',
                  ['Code', 'Name', 'Type', 'City', 'District', 'Status'],
                  locations.map((l) => [l.code, l.name, l.locationType, l.city, l.district, l.status || 'ACTIVE']),
                );
              } else if (tab === 'regions') {
                downloadCsv(
                  'caregrid-regions.csv',
                  ['Code', 'Name', 'Division', 'District'],
                  regions.map((r) => [r.code, r.name, r.division, r.district]),
                );
              } else {
                downloadCsv(
                  'caregrid-delivery-zones.csv',
                  ['Code', 'Name', 'Radius km', 'Base Fee', 'Express Fee', 'Active'],
                  zones.map((z) => [z.code, z.name, z.radiusKm, z.baseDeliveryFee, z.expressDeliveryFee, z.isActive]),
                );
              }
            }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'orgs', label: 'Organizations', badge: orgs.length },
          { id: 'locations', label: 'Locations', badge: locations.length },
          { id: 'regions', label: 'Regions', badge: regions.length },
          { id: 'zones', label: 'Delivery Zones', badge: zones.length },
        ]}
      />

      {tab === 'orgs' ? (
        <div className={canManageOrgs ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageOrgs ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={orgColumns}
              rows={orgs}
              getRowId={(r) => r.id}
              isLoading={orgsQuery.isLoading}
              page={orgPaging.page}
              totalPages={orgsQuery.data?.meta?.totalPages ?? 1}
              onPageChange={orgPaging.setPage}
              emptyTitle="No organizations returned"
            />
          </div>
          {canManageOrgs ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Register Organization</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="org-code" label="Code" required>
                  <Input id="org-code" className="font-mono" value={orgCode} onChange={(e) => setOrgCode(e.target.value)} placeholder="CG-DHAKA" />
                </FormField>
                <FormField id="org-name" label="Name" required>
                  <Input id="org-name" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                </FormField>
                <FormField id="org-type" label="Organization Type" required>
                  <Select
                    id="org-type"
                    value={orgType}
                    onChange={(e) => setOrgType(e.target.value)}
                    options={[
                      { value: 'COMPANY', label: 'Company' },
                      { value: 'PARTNER_PHARMACY', label: 'Partner Pharmacy' },
                      { value: 'SUPPLIER_ORG', label: 'Supplier Organization' },
                      { value: 'LOGISTICS_PARTNER', label: 'Logistics Partner' },
                    ]}
                  />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!orgCode.trim() || !orgName.trim()}
                  onClick={() => createOrgMutation.mutate()}
                  isLoading={createOrgMutation.isPending}
                >
                  Create Organization
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'locations' ? (
        <div className={canManageLocs ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageLocs ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={locColumns}
              rows={locations}
              getRowId={(r) => r.id}
              isLoading={locationsQuery.isLoading}
              page={locPaging.page}
              totalPages={locationsQuery.data?.meta?.totalPages ?? 1}
              onPageChange={locPaging.setPage}
              emptyTitle="No locations returned"
            />
          </div>
          {canManageLocs ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Add Warehouse / Branch / Pickup</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="loc-org" label="Organization" required>
                  <EntitySelect
                    id="loc-org"
                    endpoint="/organizations"
                    value={locOrgId}
                    onChange={setLocOrgId}
                    placeholder="Select organization…"
                  />
                </FormField>
                <FormField id="loc-code" label="Location Code" required>
                  <Input id="loc-code" className="font-mono" value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="WH-DHK-01" />
                </FormField>
                <FormField id="loc-name" label="Location Name" required>
                  <Input id="loc-name" value={locName} onChange={(e) => setLocName(e.target.value)} />
                </FormField>
                <FormField id="loc-type" label="Type" required>
                  <Select
                    id="loc-type"
                    value={locType}
                    onChange={(e) => setLocType(e.target.value)}
                    options={[
                      { value: 'WAREHOUSE', label: 'Warehouse' },
                      { value: 'BRANCH', label: 'Branch' },
                      { value: 'PARTNER_BRANCH', label: 'Partner Branch' },
                      { value: 'PICKUP_POINT', label: 'Pickup Point' },
                      { value: 'HEAD_OFFICE', label: 'Head Office' },
                    ]}
                  />
                </FormField>
                <FormField id="loc-addr" label="Address Line 1" required>
                  <Input id="loc-addr" value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} />
                </FormField>
                <FormField id="loc-city" label="City / District" required>
                  <div className="flex gap-2">
                    <Input value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" />
                    <Input value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="District" />
                  </div>
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!locOrgId.trim() || !locCode.trim() || !locName.trim() || !addressLine1.trim()}
                  onClick={() => createLocationMutation.mutate()}
                  isLoading={createLocationMutation.isPending}
                >
                  Create Location
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'regions' ? (
        <div className={canManageOrgs ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageOrgs ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={regionColumns}
              rows={regions}
              getRowId={(r) => r.id}
              isLoading={regionsQuery.isLoading}
              emptyTitle="No operational regions found"
            />
          </div>
          {canManageOrgs ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Create Operational Region</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="reg-code" label="Region Code" required>
                  <Input id="reg-code" className="font-mono" value={regCode} onChange={(e) => setRegCode(e.target.value)} placeholder="BD-DHK-NORTH" />
                </FormField>
                <FormField id="reg-name" label="Region Name" required>
                  <Input id="reg-name" value={regName} onChange={(e) => setRegName(e.target.value)} />
                </FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="reg-div" label="Division" required>
                    <Input id="reg-div" value={regDivision} onChange={(e) => setRegDivision(e.target.value)} />
                  </FormField>
                  <FormField id="reg-dist" label="District" required>
                    <Input id="reg-dist" value={regDistrict} onChange={(e) => setRegDistrict(e.target.value)} />
                  </FormField>
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!regCode.trim() || !regName.trim()}
                  onClick={() => createRegionMutation.mutate()}
                  isLoading={createRegionMutation.isPending}
                >
                  Create Region
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'zones' ? (
        <div className={canManageLocs ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageLocs ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={zoneColumns}
              rows={zones}
              getRowId={(r) => r.id}
              isLoading={zonesQuery.isLoading}
              emptyTitle="No delivery zones configured"
            />
          </div>
          {canManageLocs ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Create Delivery Zone</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="dz-code" label="Zone Code" required>
                  <Input id="dz-code" className="font-mono" value={dzCode} onChange={(e) => setDzCode(e.target.value)} placeholder="ZONE-DHK-NORTH" />
                </FormField>
                <FormField id="dz-name" label="Zone Name" required>
                  <Input id="dz-name" value={dzName} onChange={(e) => setDzName(e.target.value)} />
                </FormField>
                <div className="grid grid-cols-3 gap-2">
                  <FormField id="dz-lat" label="Lat" required>
                    <Input id="dz-lat" className="tabular-nums" value={dzLat} onChange={(e) => setDzLat(e.target.value)} />
                  </FormField>
                  <FormField id="dz-lng" label="Lng" required>
                    <Input id="dz-lng" className="tabular-nums" value={dzLng} onChange={(e) => setDzLng(e.target.value)} />
                  </FormField>
                  <FormField id="dz-rad" label="Radius km" required>
                    <Input id="dz-rad" className="tabular-nums" value={dzRadius} onChange={(e) => setDzRadius(e.target.value)} />
                  </FormField>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="dz-base" label="Base Fee (BDT)" required>
                    <Input id="dz-base" className="tabular-nums" value={dzBaseFee} onChange={(e) => setDzBaseFee(e.target.value)} />
                  </FormField>
                  <FormField id="dz-exp" label="Express Fee (BDT)" required>
                    <Input id="dz-exp" className="tabular-nums" value={dzExpressFee} onChange={(e) => setDzExpressFee(e.target.value)} />
                  </FormField>
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!dzCode.trim() || !dzName.trim()}
                  onClick={() => createZoneMutation.mutate()}
                  isLoading={createZoneMutation.isPending}
                >
                  Create Delivery Zone
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* Edit Dialogs */}
      <Dialog open={Boolean(editOrg)} onClose={() => setEditOrg(null)} title="Edit Organization">
        <div className="space-y-3">
          <FormField id="e-org-name" label="Organization Name">
            <Input id="e-org-name" value={editOrgName} onChange={(e) => setEditOrgName(e.target.value)} />
          </FormField>
          <FormField id="e-org-status" label="Status">
            <Select
              id="e-org-status"
              value={editOrgStatus}
              onChange={(e) => setEditOrgStatus(e.target.value)}
              options={[
                { value: 'ACTIVE', label: 'ACTIVE' },
                { value: 'INACTIVE', label: 'INACTIVE' },
                { value: 'SUSPENDED', label: 'SUSPENDED' },
              ]}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditOrg(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateOrgMutation.isPending} onClick={() => updateOrgMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editLoc)} onClose={() => setEditLoc(null)} title="Edit Location">
        <div className="space-y-3">
          <FormField id="e-loc-name" label="Location Name">
            <Input id="e-loc-name" value={editLocName} onChange={(e) => setEditLocName(e.target.value)} />
          </FormField>
          <FormField id="e-loc-addr" label="Address Line 1">
            <Input id="e-loc-addr" value={editLocAddress} onChange={(e) => setEditLocAddress(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="e-loc-city" label="City">
              <Input id="e-loc-city" value={editLocCity} onChange={(e) => setEditLocCity(e.target.value)} />
            </FormField>
            <FormField id="e-loc-status" label="Status">
              <Select
                id="e-loc-status"
                value={editLocStatus}
                onChange={(e) => setEditLocStatus(e.target.value)}
                options={[
                  { value: 'ACTIVE', label: 'ACTIVE' },
                  { value: 'MAINTENANCE', label: 'MAINTENANCE' },
                  { value: 'INACTIVE', label: 'INACTIVE' },
                  { value: 'CLOSED', label: 'CLOSED' },
                ]}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditLoc(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateLocMutation.isPending} onClick={() => updateLocMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editRegion)} onClose={() => setEditRegion(null)} title="Edit Operational Region">
        <div className="space-y-3">
          <FormField id="e-reg-name" label="Region Name">
            <Input id="e-reg-name" value={editRegName} onChange={(e) => setEditRegName(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="e-reg-div" label="Division">
              <Input id="e-reg-div" value={editRegDiv} onChange={(e) => setEditRegDiv(e.target.value)} />
            </FormField>
            <FormField id="e-reg-dist" label="District">
              <Input id="e-reg-dist" value={editRegDist} onChange={(e) => setEditRegDist(e.target.value)} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditRegion(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateRegionMutation.isPending} onClick={() => updateRegionMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editZone)} onClose={() => setEditZone(null)} title="Edit Delivery Zone">
        <div className="space-y-3">
          <FormField id="e-dz-name" label="Zone Name">
            <Input id="e-dz-name" value={editZoneName} onChange={(e) => setEditZoneName(e.target.value)} />
          </FormField>
          <FormField id="e-dz-rad" label="Radius (km)">
            <Input id="e-dz-rad" className="tabular-nums" value={editZoneRadius} onChange={(e) => setEditZoneRadius(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="e-dz-base" label="Base Fee (BDT)">
              <Input id="e-dz-base" className="tabular-nums" value={editZoneBase} onChange={(e) => setEditZoneBase(e.target.value)} />
            </FormField>
            <FormField id="e-dz-exp" label="Express Fee (BDT)">
              <Input id="e-dz-exp" className="tabular-nums" value={editZoneExpress} onChange={(e) => setEditZoneExpress(e.target.value)} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditZone(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateZoneMutation.isPending} onClick={() => updateZoneMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        title={`Deactivate ${deactivateTarget?.label ?? 'record'}?`}
        description="Soft-deactivates this record while preserving historical audit and transactional integrity."
        confirmLabel="Confirm Deactivate"
        destructive
        isSubmitting={deactivateMutation.isPending}
        onConfirm={() => {
          if (deactivateTarget) deactivateMutation.mutate(deactivateTarget);
        }}
      />
    </div>
  );
}

export default function ErpOrganizationsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.ORGANIZATIONS_READ, CAPABILITIES.LOCATIONS_READ] },
        allowedScopes: ['ORGANIZATION', 'LOCATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="organizations:read OR locations:read"
    >
      <ErpOrganizationsContent />
    </RouteGuard>
  );
}
