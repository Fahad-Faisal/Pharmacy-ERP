'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Download, Pencil, Trash2 } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchInput } from '@/components/ui/search-input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/api/errors';
import type { ProductRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys } from '@/lib/query/query-client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface GenericRow {
  id: string;
  name: string;
  therapeuticClass?: string | null;
  atcCode?: string | null;
  isControlledSubstance?: boolean;
}

interface ManufacturerRow {
  id: string;
  code: string;
  name: string;
  countryCode?: string;
  dgdaLicenseNo?: string | null;
}

interface CategoryRow {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

type CatalogProductRow = ProductRecord & {
  unitSellingPrice?: string | null;
  mrpAmount?: string | null;
};

function ErpCatalogContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('products');
  const prodPaging = usePaginated({ initialLimit: 25 });
  const [rxFilter, setRxFilter] = React.useState('');

  // Create Product state
  const [sku, setSku] = React.useState('');
  const [brandName, setBrandName] = React.useState('');
  const [genericId, setGenericId] = React.useState('');
  const [manufacturerId, setManufacturerId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [dosageForm, setDosageForm] = React.useState('TABLET');
  const [strength, setStrength] = React.useState('');
  const [rxClass, setRxClass] = React.useState('OTC');

  // Create Generic state
  const [genName, setGenName] = React.useState('');
  const [genClass, setGenClass] = React.useState('');
  const [genAtc, setGenAtc] = React.useState('');

  // Create Manufacturer state
  const [mfgCode, setMfgCode] = React.useState('');
  const [mfgName, setMfgName] = React.useState('');
  const [mfgLicense, setMfgLicense] = React.useState('');

  // Create Category state
  const [catCode, setCatCode] = React.useState('');
  const [catName, setCatName] = React.useState('');

  // Edit / Archive state
  const [editProd, setEditProd] = React.useState<CatalogProductRow | null>(null);
  const [editProdBrand, setEditProdBrand] = React.useState('');
  const [editProdStrength, setEditProdStrength] = React.useState('');
  const [editProdRx, setEditProdRx] = React.useState('OTC');

  const [editGen, setEditGen] = React.useState<GenericRow | null>(null);
  const [editGenName, setEditGenName] = React.useState('');
  const [editGenClass, setEditGenClass] = React.useState('');

  const [editMfg, setEditMfg] = React.useState<ManufacturerRow | null>(null);
  const [editMfgName, setEditMfgName] = React.useState('');
  const [editMfgLic, setEditMfgLic] = React.useState('');

  const [editCat, setEditCat] = React.useState<CategoryRow | null>(null);
  const [editCatName, setEditCatName] = React.useState('');

  const [deleteTarget, setDeleteTarget] = React.useState<{
    kind: 'product' | 'generic' | 'manufacturer' | 'category';
    id: string;
    label: string;
  } | null>(null);

  const productsQuery = useQuery({
    queryKey: queryKeys.catalog.products({
      search: prodPaging.search.trim() || undefined,
      prescriptionClassification: rxFilter || undefined,
      page: prodPaging.page,
      limit: prodPaging.limit,
    }),
    queryFn: () =>
      apiRequest<{ items?: CatalogProductRow[] } | CatalogProductRow[], PaginationMeta | null>(
        '/catalog/products',
        {
          query: {
            search: prodPaging.search.trim() || undefined,
            prescriptionClassification: rxFilter || undefined,
            page: prodPaging.page,
            limit: prodPaging.limit,
          },
          scope: activeScope,
        },
      ),
  });

  const genericsQuery = useQuery({
    queryKey: ['catalog', 'generics'] as const,
    queryFn: () => apiRequest<GenericRow[]>('/catalog/generics', { scope: activeScope }),
    enabled: tab === 'generics',
  });

  const manufacturersQuery = useQuery({
    queryKey: ['catalog', 'manufacturers'] as const,
    queryFn: () => apiRequest<ManufacturerRow[]>('/catalog/manufacturers', { scope: activeScope }),
    enabled: tab === 'manufacturers',
  });

  const categoriesQuery = useQuery({
    queryKey: ['catalog', 'categories'] as const,
    queryFn: () => apiRequest<CategoryRow[]>('/catalog/categories'),
    enabled: tab === 'categories',
  });

  const invalidateCatalog = () => {
    void queryClient.invalidateQueries({ queryKey: ['catalog'] });
  };

  const createProductMutation = useMutation({
    mutationFn: () =>
      apiRequest('/catalog/products', {
        method: 'POST',
        body: {
          sku: sku.trim(),
          brandName: brandName.trim(),
          genericId: genericId || undefined,
          manufacturerId: manufacturerId || undefined,
          categoryId: categoryId || undefined,
          dosageForm,
          strength: strength.trim() || undefined,
          prescriptionClassification: rxClass,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setSku('');
      setBrandName('');
      setStrength('');
      invalidateCatalog();
      toast({ variant: 'success', title: 'Medicine product created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateProductMutation = useMutation({
    mutationFn: () => {
      if (!editProd) throw new Error('No product selected');
      return apiRequest(`/catalog/products/${editProd.id}`, {
        method: 'PATCH',
        body: {
          brandName: editProdBrand.trim() || undefined,
          strength: editProdStrength.trim() || undefined,
          prescriptionClassification: editProdRx,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditProd(null);
      invalidateCatalog();
      toast({ variant: 'success', title: 'Product updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createGenericMutation = useMutation({
    mutationFn: () =>
      apiRequest('/catalog/generics', {
        method: 'POST',
        body: {
          name: genName.trim(),
          therapeuticClass: genClass.trim() || undefined,
          atcCode: genAtc.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setGenName('');
      setGenClass('');
      setGenAtc('');
      invalidateCatalog();
      toast({ variant: 'success', title: 'Generic created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateGenericMutation = useMutation({
    mutationFn: () => {
      if (!editGen) throw new Error('No generic selected');
      return apiRequest(`/catalog/generics/${editGen.id}`, {
        method: 'PATCH',
        body: { name: editGenName.trim() || undefined, therapeuticClass: editGenClass.trim() || undefined },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditGen(null);
      invalidateCatalog();
      toast({ variant: 'success', title: 'Generic updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createMfgMutation = useMutation({
    mutationFn: () =>
      apiRequest('/catalog/manufacturers', {
        method: 'POST',
        body: {
          code: mfgCode.trim(),
          name: mfgName.trim(),
          dgdaLicenseNo: mfgLicense.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setMfgCode('');
      setMfgName('');
      setMfgLicense('');
      invalidateCatalog();
      toast({ variant: 'success', title: 'Manufacturer created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateMfgMutation = useMutation({
    mutationFn: () => {
      if (!editMfg) throw new Error('No manufacturer selected');
      return apiRequest(`/catalog/manufacturers/${editMfg.id}`, {
        method: 'PATCH',
        body: { name: editMfgName.trim() || undefined, dgdaLicenseNo: editMfgLic.trim() || undefined },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditMfg(null);
      invalidateCatalog();
      toast({ variant: 'success', title: 'Manufacturer updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const createCatMutation = useMutation({
    mutationFn: () =>
      apiRequest('/catalog/categories', {
        method: 'POST',
        body: { code: catCode.trim(), name: catName.trim() },
        scope: activeScope,
      }),
    onSuccess: () => {
      setCatCode('');
      setCatName('');
      invalidateCatalog();
      toast({ variant: 'success', title: 'Category created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateCatMutation = useMutation({
    mutationFn: () => {
      if (!editCat) throw new Error('No category selected');
      return apiRequest(`/catalog/categories/${editCat.id}`, {
        method: 'PATCH',
        body: { name: editCatName.trim() || undefined },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditCat(null);
      invalidateCatalog();
      toast({ variant: 'success', title: 'Category updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (t: { kind: 'product' | 'generic' | 'manufacturer' | 'category'; id: string }) => {
      const pathMap = {
        product: `/catalog/products/${t.id}`,
        generic: `/catalog/generics/${t.id}`,
        manufacturer: `/catalog/manufacturers/${t.id}`,
        category: `/catalog/categories/${t.id}`,
      };
      return apiRequest(pathMap[t.kind], { method: 'DELETE', scope: activeScope });
    },
    onSuccess: () => {
      setDeleteTarget(null);
      invalidateCatalog();
      toast({ variant: 'success', title: 'Record archived / removed' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Action blocked', description: e instanceof Error ? e.message : '' }),
  });

  const products: CatalogProductRow[] = Array.isArray(productsQuery.data?.data)
    ? productsQuery.data.data
    : (productsQuery.data?.data?.items ?? []);
  const generics = Array.isArray(genericsQuery.data?.data) ? genericsQuery.data.data : [];
  const manufacturers = Array.isArray(manufacturersQuery.data?.data) ? manufacturersQuery.data.data : [];
  const categories = Array.isArray(categoriesQuery.data?.data) ? categoriesQuery.data.data : [];

  const canManage = hasPermission(CAPABILITIES.CATALOG_MANAGE);

  const productCols: DataTableColumn<CatalogProductRow>[] = [
    { id: 'sku', header: 'SKU', accessor: (r) => <span className="font-mono text-xs">{r.sku}</span> },
    { id: 'brand', header: 'Brand / Generic', accessor: (r) => (
      <div>
        <div className="font-semibold text-[var(--text-primary)]">{r.brandName}</div>
        {r.genericName ? <div className="text-[11px] text-[var(--text-secondary)]">{r.genericName}</div> : null}
      </div>
    )},
    { id: 'form', header: 'Strength / Form', accessor: (r) => [r.strength, r.dosageForm].filter(Boolean).join(' • ') },
    {
      id: 'price',
      header: 'Active Price',
      align: 'right',
      accessor: (r) =>
        r.unitSellingPrice ? (
          <MoneyDisplay amount={r.unitSellingPrice} className="tabular-nums font-semibold" />
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
    {
      id: 'rx',
      header: 'Class',
      accessor: (r) => (
        <Badge variant={r.prescriptionClassification === 'OTC' ? 'positive' : 'warning'}>
          {r.prescriptionClassification}
        </Badge>
      ),
    },
    ...(canManage
      ? [
          {
            id: 'actions',
            header: 'Actions',
            accessor: (r: CatalogProductRow) => (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${r.brandName}`}
                  onClick={() => {
                    setEditProd(r);
                    setEditProdBrand(r.brandName);
                    setEditProdStrength(r.strength || '');
                    setEditProdRx(r.prescriptionClassification);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Archive ${r.brandName}`}
                  onClick={() => setDeleteTarget({ kind: 'product', id: r.id, label: r.brandName })}
                >
                  <Archive className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const genericCols: DataTableColumn<GenericRow>[] = [
    { id: 'name', header: 'Generic Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'class', header: 'Therapeutic Class', accessor: (r) => r.therapeuticClass || '—' },
    { id: 'atc', header: 'ATC Code', accessor: (r) => <span className="font-mono text-xs">{r.atcCode || '—'}</span> },
    ...(canManage
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: GenericRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditGen(r); setEditGenName(r.name); setEditGenClass(r.therapeuticClass || ''); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleteTarget({ kind: 'generic', id: r.id, label: r.name })}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const mfgCols: DataTableColumn<ManufacturerRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Manufacturer', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'lic', header: 'DGDA License', accessor: (r) => <span className="font-mono text-xs">{r.dgdaLicenseNo || '—'}</span> },
    ...(canManage
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: ManufacturerRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditMfg(r); setEditMfgName(r.name); setEditMfgLic(r.dgdaLicenseNo || ''); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleteTarget({ kind: 'manufacturer', id: r.id, label: r.name })}>
                  <Archive className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const catCols: DataTableColumn<CategoryRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Category', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    ...(canManage
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: CategoryRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditCat(r); setEditCatName(r.name); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleteTarget({ kind: 'category', id: r.id, label: r.name })}>
                  <Archive className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                </Button>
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
            Medicine Catalog
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Centrally managed SKU catalog, generics, manufacturers, categories, and regulatory classifications.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="brand" className="tabular-nums">
            {products.length} Active SKUs
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsv(
                'caregrid-catalog-products.csv',
                ['SKU', 'Brand Name', 'Generic', 'Strength', 'Dosage Form', 'Rx Class', 'Active Price (BDT)'],
                products.map((p) => [
                  p.sku,
                  p.brandName,
                  p.genericName ?? '',
                  p.strength ?? '',
                  p.dosageForm,
                  p.prescriptionClassification,
                  p.unitSellingPrice ?? '',
                ]),
              )
            }
            disabled={products.length === 0}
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
          { id: 'products', label: 'Products', badge: products.length },
          { id: 'generics', label: 'Generics' },
          { id: 'manufacturers', label: 'Manufacturers' },
          { id: 'categories', label: 'Categories' },
        ]}
      />

      {tab === 'products' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'space-y-4 lg:col-span-2' : 'space-y-4'}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex-1">
                <SearchInput
                  value={prodPaging.search}
                  onChange={(e) => prodPaging.setSearch(e.target.value)}
                  onClear={() => prodPaging.setSearch('')}
                  placeholder="Search catalog by brand, generic, or SKU..."
                />
              </div>
              <Select
                aria-label="Filter by Rx classification"
                value={rxFilter}
                onChange={(e) => {
                  setRxFilter(e.target.value);
                  prodPaging.setPage(1);
                }}
                options={[
                  { value: '', label: 'All classes' },
                  { value: 'OTC', label: 'OTC' },
                  { value: 'RX_REQUIRED', label: 'Rx Required' },
                  { value: 'CONTROLLED', label: 'Controlled' },
                  { value: 'PHARMACIST_ONLY', label: 'Pharmacist Only' },
                ]}
                className="w-full sm:w-44"
              />
            </div>
            <DataTable
              columns={productCols}
              rows={products}
              getRowId={(r) => r.id}
              isLoading={productsQuery.isLoading}
              page={prodPaging.page}
              totalPages={productsQuery.data?.meta?.totalPages ?? 1}
              onPageChange={prodPaging.setPage}
              emptyTitle="No products found"
            />
          </div>
          {canManage ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Create Medicine SKU</CardTitle>
                <CardDescription>Requires catalog:manage capability.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="cat-sku" label="SKU" required>
                  <Input id="cat-sku" className="font-mono" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="MED-NAPA-500" />
                </FormField>
                <FormField id="cat-brand" label="Brand Name" required>
                  <Input id="cat-brand" value={brandName} onChange={(e) => setBrandName(e.target.value)} />
                </FormField>
                <FormField id="cat-gen" label="Generic">
                  <EntitySelect id="cat-gen" endpoint="/catalog/generics" value={genericId} onChange={setGenericId} placeholder="Select generic…" />
                </FormField>
                <FormField id="cat-mfg" label="Manufacturer">
                  <EntitySelect id="cat-mfg" endpoint="/catalog/manufacturers" value={manufacturerId} onChange={setManufacturerId} placeholder="Select manufacturer…" />
                </FormField>
                <FormField id="cat-cat" label="Category">
                  <EntitySelect id="cat-cat" endpoint="/catalog/categories" value={categoryId} onChange={setCategoryId} placeholder="Select category…" />
                </FormField>
                <FormField id="cat-strength" label="Strength">
                  <Input id="cat-strength" value={strength} onChange={(e) => setStrength(e.target.value)} placeholder="500mg" />
                </FormField>
                <FormField id="cat-form" label="Dosage Form" required>
                  <Select
                    id="cat-form"
                    value={dosageForm}
                    onChange={(e) => setDosageForm(e.target.value)}
                    options={[
                      { value: 'TABLET', label: 'Tablet' },
                      { value: 'CAPSULE', label: 'Capsule' },
                      { value: 'SYRUP', label: 'Syrup' },
                      { value: 'INJECTION', label: 'Injection' },
                      { value: 'OINTMENT', label: 'Ointment' },
                    ]}
                  />
                </FormField>
                <FormField id="cat-rx" label="Prescription Class" required>
                  <Select
                    id="cat-rx"
                    value={rxClass}
                    onChange={(e) => setRxClass(e.target.value)}
                    options={[
                      { value: 'OTC', label: 'OTC' },
                      { value: 'RX_REQUIRED', label: 'Rx Required' },
                      { value: 'CONTROLLED', label: 'Controlled' },
                      { value: 'PHARMACIST_ONLY', label: 'Pharmacist Only' },
                    ]}
                  />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!sku.trim() || !brandName.trim()}
                  onClick={() => createProductMutation.mutate()}
                  isLoading={createProductMutation.isPending}
                >
                  Add Product
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'generics' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable columns={genericCols} rows={generics} getRowId={(r) => r.id} isLoading={genericsQuery.isLoading} emptyTitle="No generics found" />
          </div>
          {canManage ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Add Generic</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="g-name" label="Generic Name" required><Input id="g-name" value={genName} onChange={(e) => setGenName(e.target.value)} placeholder="Paracetamol" /></FormField>
                <FormField id="g-class" label="Therapeutic Class"><Input id="g-class" value={genClass} onChange={(e) => setGenClass(e.target.value)} /></FormField>
                <FormField id="g-atc" label="ATC Code"><Input id="g-atc" className="font-mono" value={genAtc} onChange={(e) => setGenAtc(e.target.value)} /></FormField>
                <Button variant="primary" className="w-full" disabled={!genName.trim()} onClick={() => createGenericMutation.mutate()} isLoading={createGenericMutation.isPending}>Add Generic</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'manufacturers' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable columns={mfgCols} rows={manufacturers} getRowId={(r) => r.id} isLoading={manufacturersQuery.isLoading} emptyTitle="No manufacturers found" />
          </div>
          {canManage ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Add Manufacturer</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="m-code" label="Code" required><Input id="m-code" className="font-mono" value={mfgCode} onChange={(e) => setMfgCode(e.target.value)} placeholder="SQUARE-BD" /></FormField>
                <FormField id="m-name" label="Manufacturer Name" required><Input id="m-name" value={mfgName} onChange={(e) => setMfgName(e.target.value)} /></FormField>
                <FormField id="m-lic" label="DGDA License No"><Input id="m-lic" className="font-mono" value={mfgLicense} onChange={(e) => setMfgLicense(e.target.value)} /></FormField>
                <Button variant="primary" className="w-full" disabled={!mfgCode.trim() || !mfgName.trim()} onClick={() => createMfgMutation.mutate()} isLoading={createMfgMutation.isPending}>Add Manufacturer</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'categories' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable columns={catCols} rows={categories} getRowId={(r) => r.id} isLoading={categoriesQuery.isLoading} emptyTitle="No categories found" />
          </div>
          {canManage ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Add Category</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="c-code" label="Code" required><Input id="c-code" className="font-mono" value={catCode} onChange={(e) => setCatCode(e.target.value)} placeholder="ANTIBIOTICS" /></FormField>
                <FormField id="c-name" label="Category Name" required><Input id="c-name" value={catName} onChange={(e) => setCatName(e.target.value)} /></FormField>
                <Button variant="primary" className="w-full" disabled={!catCode.trim() || !catName.trim()} onClick={() => createCatMutation.mutate()} isLoading={createCatMutation.isPending}>Add Category</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Dialog open={Boolean(editProd)} onClose={() => setEditProd(null)} title="Edit Product">
        <div className="space-y-3">
          <FormField id="ep-brand" label="Brand Name"><Input id="ep-brand" value={editProdBrand} onChange={(e) => setEditProdBrand(e.target.value)} /></FormField>
          <FormField id="ep-str" label="Strength"><Input id="ep-str" value={editProdStrength} onChange={(e) => setEditProdStrength(e.target.value)} /></FormField>
          <FormField id="ep-rx" label="Prescription Class">
            <Select id="ep-rx" value={editProdRx} onChange={(e) => setEditProdRx(e.target.value)} options={[
              { value: 'OTC', label: 'OTC' },
              { value: 'RX_REQUIRED', label: 'Rx Required' },
              { value: 'CONTROLLED', label: 'Controlled' },
              { value: 'PHARMACIST_ONLY', label: 'Pharmacist Only' },
            ]} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditProd(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateProductMutation.isPending} onClick={() => updateProductMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editGen)} onClose={() => setEditGen(null)} title="Edit Generic">
        <div className="space-y-3">
          <FormField id="eg-name" label="Name"><Input id="eg-name" value={editGenName} onChange={(e) => setEditGenName(e.target.value)} /></FormField>
          <FormField id="eg-class" label="Therapeutic Class"><Input id="eg-class" value={editGenClass} onChange={(e) => setEditGenClass(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditGen(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateGenericMutation.isPending} onClick={() => updateGenericMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editMfg)} onClose={() => setEditMfg(null)} title="Edit Manufacturer">
        <div className="space-y-3">
          <FormField id="em-name" label="Name"><Input id="em-name" value={editMfgName} onChange={(e) => setEditMfgName(e.target.value)} /></FormField>
          <FormField id="em-lic" label="DGDA License No"><Input id="em-lic" value={editMfgLic} onChange={(e) => setEditMfgLic(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditMfg(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateMfgMutation.isPending} onClick={() => updateMfgMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editCat)} onClose={() => setEditCat(null)} title="Edit Category">
        <div className="space-y-3">
          <FormField id="ec-name" label="Category Name"><Input id="ec-name" value={editCatName} onChange={(e) => setEditCatName(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditCat(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateCatMutation.isPending} onClick={() => updateCatMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Archive / Remove "${deleteTarget?.label ?? ''}"?`}
        description="Soft-archives catalog records while preserving existing inventory and order history."
        confirmLabel="Confirm"
        destructive
        isSubmitting={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
      />
    </div>
  );
}

export default function ErpCatalogPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.CATALOG_READ, CAPABILITIES.CATALOG_MANAGE] },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="catalog:read OR catalog:manage"
    >
      <ErpCatalogContent />
    </RouteGuard>
  );
}
