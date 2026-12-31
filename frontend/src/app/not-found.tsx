import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-wider text-[var(--cg-brand-700)]">
        404 — Not Found
      </p>
      <h1 className="mt-2 text-2xl font-semibold text-[var(--cg-ink-primary)]">
        Page could not be found
      </h1>
      <p className="mt-2 text-sm text-[var(--cg-ink-muted)]">
        The CareGrid route you requested does not exist or is scheduled for an upcoming milestone.
      </p>
      <Link href="/" className="mt-6">
        <Button variant="primary">Back to CareGrid Home</Button>
      </Link>
    </div>
  );
}
