'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Tag } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { apiRequest } from '@/lib/api/client';

interface CategoryRecord {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

export default function CategoriesPage() {
  const query = useQuery({
    queryKey: ['catalog', 'categories'] as const,
    queryFn: () => apiRequest<CategoryRecord[]>('/catalog/categories'),
  });

  const categories = Array.isArray(query.data?.data) ? query.data.data : [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Medicine Categories
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Browse active therapeutic categories from the CareGrid catalog API.
        </p>
      </div>

      {query.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          title="Unable to load categories"
          description={query.error instanceof Error ? query.error.message : 'Backend request failed.'}
          onRetry={() => void query.refetch()}
        />
      ) : categories.length === 0 ? (
        <EmptyState
          title="No categories published yet"
          description="Browse all active medicines directly in the medicine directory."
          action={
            <Link href="/medicines">
              <Button
                variant="primary"
                size="sm"
                className="rounded-full bg-[var(--brand-primary)] px-5 text-white hover:bg-[var(--brand-primary-dark)]"
              >
                Browse All Medicines
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((cat) => (
            <Card
              key={cat.id}
              className="flex flex-col justify-between rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <CardHeader className="border-b-0">
                <CardTitle className="flex items-center gap-2 text-base text-[var(--text-primary)]">
                  <Tag className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                  {cat.name}
                </CardTitle>
                <CardDescription className="text-xs text-[var(--text-secondary)]">
                  {cat.description || (
                    <span>
                      Code: <span className="font-mono">{cat.code}</span>
                    </span>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <Link href={`/medicines?categoryId=${encodeURIComponent(cat.id)}`}>
                  <Button variant="outline" size="sm" className="w-full rounded-full">
                    View Medicines
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
