import { PermissionDenied } from '@/components/feedback/permission-denied';

export default function ForbiddenPage() {
  return <PermissionDenied returnHref="/" returnLabel="Return to CareGrid Home" />;
}
