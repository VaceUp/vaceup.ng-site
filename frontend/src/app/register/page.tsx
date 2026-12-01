'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, LockKeyhole, Mail, Phone, UserRound } from 'lucide-react';
import Link from 'next/link';
import { AuthError, AuthInput, AuthShell, AuthSwitch } from '@/components/auth/AuthShell';
import styles from '@/components/auth/AuthShell.module.css';
import RegistrationNotice from '@/components/landing/RegistrationNotice';
import { Button } from '@/components/ui/Button';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

const steps = [
  { id: 'name', title: 'Your name' },
  { id: 'contact', title: 'Contact details' },
  { id: 'security', title: 'Set your password' },
] as const;

type Step = (typeof steps)[number]['id'];
const initialValues = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
  agreeTerms: false,
};
type Field = keyof typeof initialValues;

export default function RegisterPage() {
  const { register } = useAuth();
  const [step, setStep] = useState<Step>('name');
  const [values, setValues] = useState(initialValues);
  const [showPhone, setShowPhone] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [duplicateEmail, setDuplicateEmail] = useState(false);
  const [registration, setRegistration] = useState<{ email: string; queued: boolean } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<Field | 'heading' | null>(null);
  const stepIndex = steps.findIndex(item => item.id === step);

  useEffect(() => {
    if (registration) notice.current?.focus();
  }, [registration]);

  useEffect(() => {
    if (!pendingFocus.current || isLoading) return;
    const target = pendingFocus.current === 'heading'
      ? heading.current
      : formRef.current?.elements.namedItem(pendingFocus.current);
    if (target instanceof HTMLElement) {
      target.focus();
      pendingFocus.current = null;
    }
  }, [step, showPhone, showConfirmation, isLoading]);

  function update<K extends Field>(field: K, value: (typeof initialValues)[K]) {
    setValues(previous => ({ ...previous, [field]: value }));
    setFieldErrors(previous => ({
      ...previous,
      [field]: undefined,
      ...(field === 'password' ? { confirmPassword: undefined } : {}),
    }));
    if (field === 'email' && duplicateEmail) {
      setError('');
      setDuplicateEmail(false);
    }
  }

  function moveTo(next: Step, focus: Field | 'heading' = 'heading') {
    pendingFocus.current = focus;
    setStep(next);
  }

  function goBack() {
    setError('');
    setDuplicateEmail(false);
    moveTo(step === 'security' ? 'contact' : 'name');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (field: Field) => String(data.get(field) ?? '');
    const fieldError = (field: Field, message: string) => {
      setFieldErrors(previous => ({ ...previous, [field]: message }));
      (form.elements.namedItem(field) as HTMLInputElement | null)?.focus();
    };
    setError('');
    setDuplicateEmail(false);

    if (step === 'name') {
      const fullName = text('fullName').trim();
      if (!fullName) return fieldError('fullName', 'Enter your full name.');
      setValues(previous => ({ ...previous, fullName }));
      moveTo('contact');
      return;
    }

    if (step === 'contact') {
      const email = text('email').trim();
      if (!showPhone) {
        setValues(previous => ({ ...previous, email }));
        pendingFocus.current = 'phone';
        setShowPhone(true);
        return;
      }
      const phone = text('phone').trim();
      if (!phone) return fieldError('phone', 'Enter your phone number.');
      setValues(previous => ({ ...previous, email, phone }));
      moveTo('security');
      return;
    }

    const password = text('password');
    if (password.length < 8) return fieldError('password', 'Use at least 8 characters.');
    if (!showConfirmation) {
      setValues(previous => ({ ...previous, password }));
      pendingFocus.current = 'confirmPassword';
      setShowConfirmation(true);
      return;
    }
    if (password !== text('confirmPassword')) {
      return fieldError('confirmPassword', 'Enter the same password in both fields.');
    }

    setIsLoading(true);
    try {
      const result = await register({
        email: values.email,
        full_name: values.fullName,
        phone_number: values.phone,
        password,
      });
      setValues(initialValues);
      setRegistration({ email: values.email, queued: result.verification_email_queued !== false });
    } catch (err) {
      if (err instanceof ApiError && /already exists/i.test(err.message)) {
        setDuplicateEmail(true);
        setError('There is already a VaceUp account with this email.');
        moveTo('contact', 'email');
      } else if (err instanceof ApiError && err.data?.email) {
        setFieldErrors(previous => ({ ...previous, email: err.message }));
        moveTo('contact', 'email');
      } else if (err instanceof ApiError && err.data?.password) {
        setFieldErrors(previous => ({ ...previous, password: err.message }));
        pendingFocus.current = 'password';
      } else {
        setError(err instanceof ApiError && err.message
          ? err.message
          : 'We could not create your account. Try again in a moment.');
        pendingFocus.current = 'heading';
      }
    } finally {
      setIsLoading(false);
    }
  }

  if (registration) {
    return (
      <AuthShell title="Account created" description="Verify your email to finish setting up your account.">
        <div className={styles.notice} ref={notice} tabIndex={-1}>
          <RegistrationNotice email={registration.email} queued={registration.queued} />
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create an account"
      description="Set up your VaceUp Digital Academy account."
      footer={<>Already have an account? <AuthSwitch href="/login/">Sign in</AuthSwitch></>}
    >
      <form ref={formRef} className={styles.form} onSubmit={handleSubmit} aria-label="Create an account" aria-busy={isLoading}>
        <div className={styles.stepProgress}>
          <h2 ref={heading} tabIndex={-1} className={styles.stepTitle}>
            <span className={styles.stepCount}>Step {stepIndex + 1} of {steps.length}</span>
            {steps[stepIndex].title}
          </h2>
          <div className={styles.stepTrack} aria-hidden="true">
            {steps.map((item, index) => <span key={item.id} data-reached={index <= stepIndex} />)}
          </div>
        </div>
        {error && (
          <AuthError>
            {error}{duplicateEmail && <> <AuthSwitch href="/login/">Sign in</AuthSwitch> or <Link href="/verify-email/">request a verification link</Link>.</>}
          </AuthError>
        )}
        <div key={step} className={styles.stepFields}>
          {step === 'name' && (
            <AuthInput id="fullName" name="fullName" label="Full name" type="text" autoComplete="name"
              maxLength={150} icon={<UserRound />} required value={values.fullName}
              error={fieldErrors.fullName} onChange={event => update('fullName', event.target.value)} />
          )}
          {step === 'contact' && (
            <>
              <AuthInput id="email" name="email" label="Email address" type="email" autoComplete="email"
                placeholder="you@example.com" icon={<Mail />} required value={values.email}
                error={fieldErrors.email} onChange={event => {
                  update('email', event.target.value);
                  if (event.target.validity.valid) setShowPhone(true);
                }} />
              {showPhone && (
                <div className={styles.revealField}>
                  <AuthInput id="phone" name="phone" label="Phone number" type="tel" autoComplete="tel"
                    icon={<Phone />} required value={values.phone}
                    error={fieldErrors.phone} onChange={event => update('phone', event.target.value)} />
                </div>
              )}
            </>
          )}
          {step === 'security' && (
            <>
              <AuthInput id="password" name="password" label="Password" type="password" autoComplete="new-password"
                minLength={8} hint="Use at least 8 characters. Avoid common or all-number passwords."
                icon={<LockKeyhole />} required disabled={isLoading} value={values.password}
                error={fieldErrors.password} onChange={event => {
                  update('password', event.target.value);
                  if (event.target.value.length >= 8) setShowConfirmation(true);
                }} />
              {showConfirmation && (
                <div className={styles.revealField}>
                  <AuthInput id="confirmPassword" name="confirmPassword" label="Confirm password" type="password"
                    autoComplete="new-password" icon={<LockKeyhole />} required disabled={isLoading}
                    value={values.confirmPassword} error={fieldErrors.confirmPassword}
                    onChange={event => update('confirmPassword', event.target.value)} />
                  <div className={styles.consent}>
                    <input id="agreeTerms" name="agreeTerms" type="checkbox" required disabled={isLoading}
                      checked={values.agreeTerms} onChange={event => update('agreeTerms', event.target.checked)} />
                    <div>
                      <label htmlFor="agreeTerms">I agree to the following policies.</label>
                      <p><Link href="/terms/" target="_blank" rel="noopener noreferrer">Terms of Service</Link> and <Link href="/privacy/" target="_blank" rel="noopener noreferrer">Privacy Policy</Link></p>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        <div className={styles.stepActions}>
          {step !== 'name' && (
            <Button type="button" variant="outline" size="lg" className={styles.backButton}
              leftIcon={<ArrowLeft size={16} />} onClick={goBack} disabled={isLoading}>
              Back
            </Button>
          )}
          <Button type="submit" size="lg" loading={isLoading} className={styles.submit}
            rightIcon={<ArrowRight size={18} />}>
            {isLoading ? 'Creating account...' : step === 'security' && showConfirmation ? 'Create account' : 'Continue'}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
