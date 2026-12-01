import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { CircleAlert, Eye, EyeOff } from 'lucide-react';
import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import styles from './AuthShell.module.css';

type AuthShellProps = {
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <main className={styles.page}>
      <div className={styles.frame}>
        <aside className={styles.brandPanel} aria-label="VaceUp Digital Academy">
          <div className={styles.brand}>
            <Image src="/logo.webp" width={44} height={44} alt="" />
            <span>VaceUp <small>Digital Academy</small></span>
          </div>
          <div className={styles.brandCopy}>
            <p>Your learning workspace</p>
            <span>Find your courses, join live classes and keep track of your progress.</span>
          </div>
        </aside>
        <section className={styles.card} aria-labelledby="auth-title">
          <header className={styles.heading}>
            <h1 id="auth-title">{title}</h1>
            <p>{description}</p>
          </header>
          {children}
          {footer && <div className={styles.footer}>{footer}</div>}
        </section>
      </div>
    </main>
  );
}

type AuthInputProps = ComponentPropsWithoutRef<'input'> & {
  id: string;
  label: string;
  icon: ReactNode;
  hint?: string;
  error?: string;
};

export function AuthInput({ id, label, icon, hint, error, type, disabled, ...props }: AuthInputProps) {
  const [visible, setVisible] = useState(false);
  const password = type === 'password';
  const noteId = hint || error ? `${id}-note` : undefined;

  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.inputWrap}>
        <span className={styles.inputIcon} aria-hidden="true">{icon}</span>
        <input
          {...props}
          id={id}
          type={password && visible ? 'text' : type}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={noteId}
          className={password ? styles.password : undefined}
        />
        {password && (
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setVisible(current => !current)}
            aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            aria-controls={id}
            disabled={disabled}
          >
            {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </button>
        )}
      </div>
      {noteId && <p id={noteId} className={error ? styles.fieldError : styles.hint} aria-live={error ? 'polite' : undefined}>{error || hint}</p>}
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div className={styles.alert} role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function AuthSwitch({ href, children }: { href: '/login/' | '/register/'; children: ReactNode }) {
  const [search, setSearch] = useState('');
  useEffect(() => {
    const current = new URLSearchParams(window.location.search);
    const next = current.get('next');
    const query = new URLSearchParams();
    if (next) query.set('next', next);
    if (current.get('mobile') === '1') query.set('mobile', '1');
    const params = query.toString();
    setSearch(params ? `?${params}` : '');
  }, []);
  return <Link href={`${href}${search}`}>{children}</Link>;
}
