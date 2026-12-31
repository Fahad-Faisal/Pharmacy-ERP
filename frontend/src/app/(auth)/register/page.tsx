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

/**
 * Customer-only self-registration.
 * No privileged role or organization selection is exposed on public registration.
 */
const registerFormSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(120),
    email: z.string().trim().email('Enter a valid email address'),
    phone: z.string().trim().max(24).optional(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    confirmPassword: z.string().min(8, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type RegisterFormValues = z.infer<typeof registerFormSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CareGrid-Request': '1',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: values.fullName,
          email: values.email,
          phone: values.phone || undefined,
          password: values.password,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { requiresEmailVerification?: boolean };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        setServerError(json?.error?.message || 'Registration failed. Please check your details.');
        return;
      }

      if (json.data?.requiresEmailVerification) {
        setSuccessMessage('Account created! Check your email for your verification code.');
        router.push(`/verify?email=${encodeURIComponent(values.email)}`);
      } else {
        router.push('/account');
        router.refresh();
      }
    } catch {
      setServerError('Network error during registration. Please try again.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Create Customer Account
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Register to order medicines, manage family patient profiles, and track prescriptions.
          Staff and partner accounts are provisioned strictly by administrators.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
        {serverError ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--cg-danger-border)] bg-[var(--cg-danger-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--cg-danger-text)]"
          >
            {serverError}
          </div>
        ) : null}
        {successMessage ? (
          <div
            role="status"
            className="rounded-xl border border-[var(--cg-success-border)] bg-[var(--cg-success-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--cg-success-text)]"
          >
            {successMessage}
          </div>
        ) : null}

        <FormField id="reg-name" label="Full name" required error={errors.fullName?.message}>
          <Input
            id="reg-name"
            autoComplete="name"
            placeholder="e.g. Ayesha Rahman"
            error={Boolean(errors.fullName)}
            {...register('fullName')}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FormField id="reg-email" label="Email address" required error={errors.email?.message}>
            <Input
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              error={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField
            id="reg-phone"
            label="Bangladesh mobile"
            hint="Optional — delivery updates"
            error={errors.phone?.message}
          >
            <Input
              id="reg-phone"
              type="tel"
              autoComplete="tel"
              placeholder="+880 1XXX-XXXXXX"
              {...register('phone')}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <FormField id="reg-password" label="Password" required error={errors.password?.message}>
            <Input
              id="reg-password"
              type="password"
              autoComplete="new-password"
              error={Boolean(errors.password)}
              {...register('password')}
            />
          </FormField>

          <FormField
            id="reg-confirm"
            label="Confirm password"
            required
            error={errors.confirmPassword?.message}
          >
            <Input
              id="reg-confirm"
              type="password"
              autoComplete="new-password"
              error={Boolean(errors.confirmPassword)}
              {...register('confirmPassword')}
            />
          </FormField>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          isLoading={isSubmitting}
        >
          Create Customer Account
        </Button>
      </form>

      <p className="text-center text-xs text-[var(--text-secondary)]">
        Already registered?{' '}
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
