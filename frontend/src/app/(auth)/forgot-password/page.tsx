'use client';

import * as React from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

type ForgotValues = z.infer<typeof forgotSchema>;

export default function ForgotPasswordPage() {
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
  });

  const onSubmit = async (values: ForgotValues) => {
    setServerError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CareGrid-Request': '1',
        },
        credentials: 'same-origin',
        body: JSON.stringify(values),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { message?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        setServerError(json?.error?.message || 'Unable to send recovery email right now.');
        return;
      }

      setStatusMessage(
        json.data?.message ||
          'If an account exists for that email address, reset instructions have been sent.',
      );
    } catch {
      setServerError('Network error while requesting password recovery.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Recover your password
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          We will send a secure password recovery link to your registered email address.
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
        {statusMessage ? (
          <div
            role="status"
            className="rounded-xl border border-[var(--cg-success-border)] bg-[var(--cg-success-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--cg-success-text)]"
          >
            {statusMessage}
          </div>
        ) : null}

        <FormField id="forgot-email" label="Email address" required error={errors.email?.message}>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            error={Boolean(errors.email)}
            {...register('email')}
          />
        </FormField>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          isLoading={isSubmitting}
        >
          Send Recovery Link
        </Button>
      </form>

      <p className="text-center text-xs text-[var(--text-secondary)]">
        Remembered your password?{' '}
        <Link
          href="/login"
          className="font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
