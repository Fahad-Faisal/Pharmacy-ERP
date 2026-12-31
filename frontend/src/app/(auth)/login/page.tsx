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
import { sanitizeRedirectPath } from '@/lib/auth/redirect';

const loginFormSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginFormSchema>;

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshSession } = useAuth();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const res = await fetch('/api/auth/login', {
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
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        setServerError(json?.error?.message || 'Unable to sign in. Verify your credentials.');
        return;
      }

      await refreshSession();
      const target = sanitizeRedirectPath(searchParams.get('next'), '/account');
      router.push(target);
      router.refresh();
    } catch {
      setServerError('Network error while signing in. Please try again.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Sign in to CareGrid
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Access your patient prescriptions, orders, or authorized ERP workspace.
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

        <FormField id="login-email" label="Email address" required error={errors.email?.message}>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            error={Boolean(errors.email)}
            {...register('email')}
          />
        </FormField>

        <FormField id="login-password" label="Password" required error={errors.password?.message}>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            error={Boolean(errors.password)}
            {...register('password')}
          />
        </FormField>

        <div className="flex items-center justify-between text-xs">
          <Link
            href="/forgot-password"
            className="font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:underline"
          >
            Forgot password?
          </Link>
          <Link
            href="/verify"
            className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
          >
            Verify code
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          isLoading={isSubmitting}
        >
          Sign In
        </Button>
      </form>

      <p className="text-center text-xs text-[var(--text-secondary)]">
        New patient or customer?{' '}
        <Link
          href="/register"
          className="font-semibold text-[var(--brand-primary)] dark:text-[var(--cg-brand-800)] hover:underline"
        >
          Create a customer account
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
          Loading sign-in form...
        </div>
      }
    >
      <LoginFormContent />
    </React.Suspense>
  );
}
