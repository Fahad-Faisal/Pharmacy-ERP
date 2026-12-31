import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Customer Support &amp; Pharmacist Desk
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Need help with a prescription clarification, partial order decision, or pickup handover?
        </p>
      </div>

      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="text-[var(--text-primary)]">Support Channels</CardTitle>
          <CardDescription className="text-xs text-[var(--text-secondary)]">
            Operational regions: Dhaka &amp; Gazipur, Bangladesh
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
          <p>
            <strong className="text-[var(--text-primary)]">Order &amp; Delivery Support:</strong> Sign in to your customer portal under{' '}
            <code className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">
              /account/orders
            </code>{' '}
            to inspect live fulfillment status, partial availability proposals, and tracking events.
          </p>
          <p>
            <strong className="text-[var(--text-primary)]">Prescription Privacy Notice:</strong> Never email prescription scans or medical
            records over unsecured channels. Always upload prescriptions strictly through your
            authenticated{' '}
            <code className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">
              /account/prescriptions
            </code>{' '}
            workspace.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
