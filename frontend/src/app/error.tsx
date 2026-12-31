'use client';

import * as React from 'react';
import { ErrorState } from '@/components/feedback/error-state';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg items-center justify-center p-6">
      <ErrorState
        title="Unable to render this view"
        message="An unexpected application error occurred. No sensitive details are shown. Please try reloading."
        onRetry={reset}
      />
    </div>
  );
}
