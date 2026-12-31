import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <Badge variant="brand" className="rounded-full px-3 py-1">
          CareGrid Mission
        </Badge>
        <h1 className="text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Improving medicine affordability &amp; clinical safety in Bangladesh
        </h1>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          CareGrid operates a hybrid online pharmacy and multi-warehouse ERP serving Dhaka, Gazipur,
          and surrounding medical college hospital corridors.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Clinical Integrity</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Every prescription-only medicine requires review by a licensed pharmacist before
            dispensing. CareGrid never performs autonomous clinical diagnosis or unverified medicine
            substitutions.
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <CardHeader className="border-[var(--border-subtle)]">
            <CardTitle className="text-[var(--text-primary)]">Batch &amp; Expiry Safety (FEFO)</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Company warehouses and partner pharmacies maintain strict batch-level FEFO tracking,
            expiry blocking, quarantine controls, and recall traceability.
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
