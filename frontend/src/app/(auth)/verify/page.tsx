'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/providers/auth-provider';

const verifySchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  token: z.string().trim().min(4, 'Enter the verification code sent to your email'),
});

type VerifyValues = z.infer<typeof verifySchema>;

function VerifyFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshSession } = useAuth();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VerifyValues>({
    resolver: zodResolver(verifySchema),
    defaultValues: {
      email: searchParams.get('email') || '',
      token: '',
    },
  });

  const onSubmit = async (values: VerifyValues) => {
    setServerError(null);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CareGrid-Request': '1',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ ...values, type: 'signup' }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        setServerError(json?.error?.message || 'Verification failed. Check your code and try again.');
        return;
      }

      await refreshSession();
      router.push('/account');
      router.refresh();
    } catch {
      setServerError('Network error while verifying code.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Verify your email
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Enter the one-time verification code sent to your email address.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--cg-danger-border)] bg-[var(--cg-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--cg-danger-text)]"
          >
            {serverError}
          </div>
        ) : null}

        <FormField id="verify-email" label="Email address" required error={errors.email?.message}>
          <Input
            id="verify-email"
            type="email"
            error={Boolean(errors.email)}
            {...register('email')}
          />
        </FormField>

        <FormField
          id="verify-token"
          label="Verification code"
          required
          error={errors.token?.message}
        >
          <Input
            id="verify-token"
            inputMode="numeric"
            placeholder="6-digit code"
            error={Boolean(errors.token)}
            {...register('token')}
          />
        </FormField>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          isLoading={isSubmitting}
        >
          Verify Account
        </Button>
      </form>

      <p className="text-center text-xs text-[var(--text-secondary)]">
        <Link
          href="/login"
          className="font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:underline"
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
          Loading verification...
        </div>
      }
    >
      <VerifyFormContent />
    </React.Suspense>
  );
}
