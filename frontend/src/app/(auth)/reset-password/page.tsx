'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const resetSchema = z
  .object({
    password: z.string().min(8, 'New password must be at least 8 characters').max(128),
    confirmPassword: z.string().min(8, 'Confirm your new password'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type ResetValues = z.infer<typeof resetSchema>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
  });

  const onSubmit = async (values: ResetValues) => {
    setServerError(null);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CareGrid-Request': '1',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ password: values.password }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        setServerError(json?.error?.message || 'Unable to update password.');
        return;
      }

      setDone(true);
      setTimeout(() => router.push('/login'), 1200);
    } catch {
      setServerError('Network error while updating password.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Set a new password
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Choose a strong password of at least 8 characters for your CareGrid account.
        </p>
      </div>

      {done ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--cg-success-border)] bg-[var(--cg-success-bg)] px-3.5 py-3 text-xs font-medium text-[var(--cg-success-text)]"
        >
          Password updated successfully. Redirecting to sign in...
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {serverError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--cg-danger-border)] bg-[var(--cg-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--cg-danger-text)]"
            >
              {serverError}
            </div>
          ) : null}

          <FormField id="reset-pw" label="New password" required error={errors.password?.message}>
            <Input
              id="reset-pw"
              type="password"
              autoComplete="new-password"
              error={Boolean(errors.password)}
              {...register('password')}
            />
          </FormField>

          <FormField
            id="reset-confirm"
            label="Confirm new password"
            required
            error={errors.confirmPassword?.message}
          >
            <Input
              id="reset-confirm"
              type="password"
              autoComplete="new-password"
              error={Boolean(errors.confirmPassword)}
              {...register('confirmPassword')}
            />
          </FormField>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            isLoading={isSubmitting}
          >
            Update Password
          </Button>
        </form>
      )}

      <p className="text-center text-xs text-[var(--text-secondary)]">
        <Link
          href="/login"
          className="font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:underline"
        >
          Return to sign in
        </Link>
      </p>
    </div>
  );
}
