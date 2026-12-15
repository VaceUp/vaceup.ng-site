'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { BookOpen, Download, Play } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useWorkspaceResource } from '@/lib/use-workspace-resource';
import type { WorkspacePage } from '@/lib/workspace-api';
import { WorkspaceFeedback, WorkspaceHeading } from '@/components/Dashboard/WorkspaceUI';
import { Action, Feedback, Field, styles } from '@/components/Dashboard/admin/AuthoringUI';

export interface Resource {
  id: number; title: string; description: string; kind: 'file' | 'video';
  price: string; currency: string; course_titles: string[]; preview_video: string; included: boolean;
}
export interface Delivery {
  title: string; instructions: string; video?: string; download_url?: string; file_name?: string;
}

const proofKey = (reference: string) => `vaceup:resource:${reference}`;
const videoId = /^[A-Za-z0-9_-]{11}$/;

export function ResourceVideo({ id, title }: { id: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  if (!videoId.test(id)) return null;
  const video = `https://www.youtube-nocookie.com/embed/${id}`;
  return playing ? <div className="w-full">
    <iframe title={title} src={video} className="aspect-video w-full rounded-xl bg-ink" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
    <a className="inline-flex min-h-11 items-center underline underline-offset-4" href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">Open on YouTube</a>
  </div> : <Action onClick={() => setPlaying(true)} leftIcon={<Play aria-hidden="true" />}>{title}</Action>;
}

export function ResourceDelivery({ item }: { item: Delivery }) {
  return <div className={styles.stack}>
    {item.instructions && <p className="whitespace-pre-wrap break-words">{item.instructions}</p>}
    {item.video && <ResourceVideo key={item.video} id={item.video} title="Watch full video" />}
    {item.download_url && <a className={`${styles.action} ${styles.primary} inline-flex max-w-full items-center gap-2 break-words`} href={item.download_url} referrerPolicy="no-referrer"><Download aria-hidden="true" className="size-4 shrink-0" />Download {item.file_name || 'resource'}</a>}
  </div>;
}

function ResourceCard({ item, student }: { item: Resource; student: boolean }) {
  const { user } = useAuth();
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const amount = new Intl.NumberFormat('en-NG', { style: 'currency', currency: item.currency }).format(Number(item.price));
  async function open() {
    setBusy(true);
    setError('');
    try { setDelivery(await api.request<Delivery>(`/resources/${item.id}/access/`, { method: 'POST' })); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not open the resource.'); }
    finally { setBusy(false); }
  }
  async function buy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const email = String(new FormData(event.currentTarget).get('email')).trim().toLowerCase();
    const attemptKey = `vaceup:resource-checkout:${item.id}:${email}`;
    try {
      const accessKey = sessionStorage.getItem(attemptKey) || crypto.randomUUID();
      sessionStorage.setItem(attemptKey, accessKey);
      const order = await api.request<{ reference: string; authorization_url: string; paid: boolean }>(
        `/resources/${item.id}/checkout/`, { method: 'POST', body: JSON.stringify({ email, access_key: accessKey, expected_total: item.price }) },
      );
      localStorage.setItem(proofKey(order.reference), accessKey);
      if (order.paid) {
        window.location.assign(`/resources/receipt/?reference=${encodeURIComponent(order.reference)}`);
      } else {
        const checkout = new URL(order.authorization_url);
        if (checkout.origin !== 'https://checkout.paystack.com') throw new Error('The checkout link could not be verified.');
        window.location.assign(checkout.href);
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.data?.error?.code === 'resource_checkout_closed') sessionStorage.removeItem(attemptKey);
      setError(failure instanceof Error ? failure.message : 'Checkout could not open. Try again.');
    }
    finally { setBusy(false); }
  }
  return <article className={`${styles.panel} ${styles.stack} min-w-0`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2 text-sm font-semibold">{item.kind === 'video' ? <Play className="size-4" aria-hidden="true" /> : <BookOpen className="size-4" aria-hidden="true" />}{item.kind === 'video' ? 'Video course' : 'Download'}</span>
      <strong>{student ? 'Included' : amount}</strong>
    </div>
    <h2 className="break-words text-xl font-bold">{item.title}</h2>
    <p className="whitespace-pre-wrap break-words">{item.description}</p>
    {item.course_titles.length > 0 && <p className={styles.muted}>Courses: {item.course_titles.join(', ')}</p>}
    {item.preview_video && <ResourceVideo id={item.preview_video} title="Watch preview" />}
    {student ? <>
      <Action intent="primary" loading={busy} onClick={() => void open()}>{delivery?.download_url ? 'Refresh download link' : 'Open resource'}</Action>
      {delivery && <ResourceDelivery item={delivery} />}
    </> : <details>
      <summary className="cursor-pointer py-3 font-semibold underline underline-offset-4">Buy resource</summary>
      <form onSubmit={event => void buy(event)} className={styles.stack}>
        <Field label="Email for your receipt"><input name="email" type="email" defaultValue={user?.email} required maxLength={254} autoComplete="email" disabled={busy} /></Field>
        <Action intent="primary" loading={busy} type="submit">Pay {amount} with Paystack</Action>
      </form>
    </details>}
    <Feedback error={error} />
  </article>;
}

export function PublicLibrary() {
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState<WorkspacePage<Resource> | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setCatalog(null); setError('');
    api.request<WorkspacePage<Resource>>(`/resources/?page=${page}`, { signal: controller.signal }, false)
      .then(setCatalog).catch(() => { if (!controller.signal.aborted) setError('The resource library is temporarily unavailable.'); });
    return () => controller.abort();
  }, [page, attempt]);
  return <div className="bg-surface-subtle text-ink">
    <header className="bg-navy-950 text-white">
      <div className="mx-auto grid max-w-7xl gap-5 px-5 py-14 sm:px-8 sm:py-20">
        <h1 className="text-4xl font-black tracking-tight sm:text-6xl">Resource library</h1>
        <p className="max-w-xl text-lg text-navy-100">Browse practical guides and video courses. Preview a resource before buying, or find what’s included with your course.</p>
        <Link className="w-fit rounded-xl bg-gold-brand px-5 py-3 font-semibold text-navy-950 hover:bg-gold-hover" href="/dashboard/resources/">Open My resources</Link>
      </div>
    </header>
    <section aria-label="Available resources" className="mx-auto grid min-h-64 max-w-7xl gap-6 px-5 py-10 sm:px-8">
      {error && <><Feedback error={error} /><Action onClick={() => setAttempt(value => value + 1)}>Try again</Action></>}
      {!catalog && !error && <p role="status">Loading resources…</p>}
      {catalog && (catalog.results.length ? <div className="grid items-start gap-5 md:grid-cols-2">{catalog.results.map(item => <ResourceCard key={item.id} item={item} student={false} />)}</div>
        : <p>Resources will appear here when the academy publishes them.</p>)}
      {catalog && <PageButtons page={page} next={!!catalog.next} onPage={setPage} />}
    </section>
  </div>;
}

function PageButtons({ page, next, onPage }: { page: number; next: boolean; onPage: (page: number) => void }) {
  if (page === 1 && !next) return null;
  return <nav aria-label="Resource pages" className="flex flex-wrap items-center gap-3">
    <Action disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</Action>
    <span>Page {page}</span>
    <Action disabled={!next} onClick={() => onPage(page + 1)}>Next</Action>
  </nav>;
}

export function StudentLibrary({ course }: { course?: string }) {
  const [page, setPage] = useState(1);
  const data = useWorkspaceResource<WorkspacePage<Resource>>(`/resources/included/?page=${page}${course ? `&course=${encodeURIComponent(course)}` : ''}`);
  return <>
    <WorkspaceHeading title={course ? 'Course resources' : 'My resources'} description="Open materials included with your current courses at no extra cost." />
    {course && <Link className={styles.action} href="/dashboard/resources/">See resources for all my courses</Link>}
    <WorkspaceFeedback {...data} hasData={!!data.data} onRetry={data.refresh} />
    {data.data && (data.data.results.length
      ? <div className="grid items-start gap-5 xl:grid-cols-2">{data.data.results.map(item => <ResourceCard key={item.id} item={item} student />)}</div>
      : <p>No resources are linked to {course ? 'this course' : 'your courses'} yet.</p>)}
    {data.data && <PageButtons page={page} next={!!data.data.next} onPage={setPage} />}
  </>;
}

export function GuestReceipt() {
  const [attempt, setAttempt] = useState(0);
  const [info, setInfo] = useState<Delivery | null>(null);
  const [status, setStatus] = useState('Checking with Paystack…');
  const [reference, setReference] = useState('');
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const location = new URL(window.location.href);
    const ref = location.searchParams.get('reference') || location.searchParams.get('trxref') || '';
    setReference(ref);
    const fromEmail = new URLSearchParams(location.hash.slice(1)).get('access');
    let accessKey = fromEmail;
    try {
      accessKey ||= localStorage.getItem(proofKey(ref));
      if (fromEmail && /^resource_[0-9a-f]{32}$/.test(ref)) {
        localStorage.setItem(proofKey(ref), fromEmail);
        window.history.replaceState(window.history.state, '', location.pathname + location.search);
      }
    } catch { /* The emailed link remains usable when browser storage is blocked. */ }
    if (!accessKey || !/^resource_[0-9a-f]{32}$/.test(ref)) {
      setStatus('Open the private link in your receipt email, or return on the device you paid with.');
      setChecking(false);
      return;
    }
    const controller = new AbortController();
    setChecking(true); setStatus('Checking with Paystack…');
    api.request<{ status: 'pending' | 'success' } & Delivery>('/resource-orders/verify/', {
      method: 'POST', body: JSON.stringify({ reference: ref, access_key: accessKey }), signal: controller.signal,
    }, false).then(result => {
      if (controller.signal.aborted) return;
      setStatus(result.status === 'success' ? 'Payment confirmed.' : 'Your payment is still processing. Check again shortly.');
      if (result.status === 'success') setInfo(result);
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('We could not confirm the payment yet. If you were debited, share the reference with support.');
    }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [attempt]);
  return <main className="mx-auto grid max-w-3xl gap-5 px-5 py-12 text-ink">
    <h1 className="text-3xl font-bold">{info?.title || 'Resource receipt'}</h1>
    <p role="status">{status}</p>
    {reference && <p className="break-all text-sm text-content-secondary">Reference: {reference}</p>}
    {info ? <ResourceDelivery item={info} /> : <Action loading={checking} onClick={() => setAttempt(value => value + 1)}>Check payment again</Action>}
    <div className="flex flex-wrap gap-4"><Link className={styles.action} href="/resources/">Resource library</Link><Link className={styles.action} href="/contact/">Contact support</Link></div>
  </main>;
}
