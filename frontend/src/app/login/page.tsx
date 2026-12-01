'use client';

import { useState, type FormEvent } from 'react';
import { LockKeyhole, Mail } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthError, AuthInput, AuthShell, AuthSwitch } from '@/components/auth/AuthShell';
import styles from '@/components/auth/AuthShell.module.css';
import { Button } from '@/components/ui/Button';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

function getReturnPath() {
  const next = new URLSearchParams(window.location.search).get('next');
  if (!next?.startsWith('/') || next.startsWith('//')) return '/dashboard/';
  try {
    const destination = new URL(next, window.location.origin);
    return destination.origin === window.location.origin ? next : '/dashboard/';
  } catch {
    return '/dashboard/';
  }
}

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsVerification, setNeedsVerification] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading) return;
    const data = new FormData(event.currentTarget);
    setIsLoading(true);
    setError('');
    setNeedsVerification(false);

    try {
      await login({ email: String(data.get('email')).trim(), password: String(data.get('password')) });
      router.push(getReturnPath());
    } catch (err) {
      const message = err instanceof ApiError ? err.message : '';
      const unverified = /not verified/i.test(message);
      setNeedsVerification(unverified);
      setError(
        unverified
          ? 'Verify your email before signing in. Check your inbox or request a new link.'
          : err instanceof ApiError && err.status === 401
            ? 'The email or password is incorrect. Try again or reset your password.'
            : message || 'We could not sign you in. Try again in a moment.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <AuthShell
      title="Sign in"
      description="Use your VaceUp account to open your dashboard."
      footer={<>New to VaceUp? <AuthSwitch href="/register/">Create an account</AuthSwitch></>}
    >
      <form className={styles.form} onSubmit={handleSubmit} aria-label="Sign in" aria-busy={isLoading}>
        {error && (
          <AuthError>
            {error}{needsVerification && <> <Link href="/verify-email/">Request a verification link</Link></>}
          </AuthError>
        )}
        <AuthInput id="email" name="email" label="Email address" type="email" autoComplete="username"
          placeholder="you@example.com" icon={<Mail />} required disabled={isLoading} />
        <AuthInput id="password" name="password" label="Password" type="password" autoComplete="current-password"
          icon={<LockKeyhole />} required disabled={isLoading} />
        <p className={styles.recovery}><Link href="/forgot-password/">Forgot password?</Link></p>
        <Button type="submit" size="lg" loading={isLoading} className={styles.submit}>
          {isLoading ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </AuthShell>
  );
}
