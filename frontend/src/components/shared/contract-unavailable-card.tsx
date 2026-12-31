import * as React from 'react';
import { AlertCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export interface ContractUnavailableCardProps {
  title: string;
  endpoint: string;
  classification?: 'PLANNED' | 'BLOCKED' | 'CONTRACT_INCOMPLETE';
  reason: string;
}

/**
 * Explicit unavailable/planned state shown when a backend endpoint or contract
 * is not present in openapi.generated.json. Never fabricates data or fake success.
 */
export function ContractUnavailableCard({
  title,
  endpoint,
  classification = 'PLANNED',
  reason,
}: ContractUnavailableCardProps) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex items-start gap-3 py-5">
        <AlertCircle
          className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cg-warning-text)]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
            <Badge variant="warning">{classification}</Badge>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">{reason}</p>
          <p className="font-mono text-[11px] text-[var(--text-secondary)]">
            Backend dependency: {endpoint}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
