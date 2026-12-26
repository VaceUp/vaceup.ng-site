'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, Download, Play } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { categories, saveLibraryFile, type LibraryAccess } from '@/lib/library';
import { useAuth } from '@/lib/auth-context';
import { useWorkspaceResource } from '@/lib/use-workspace-resource';
import type { WorkspacePage } from '@/lib/workspace-api';
import { WorkspaceFeedback, WorkspaceHeading } from '@/components/Dashboard/WorkspaceUI';
import { Action, Feedback, Field, styles } from '@/components/Dashboard/admin/AuthoringUI';

export interface Resource {
  id: number; title: string; description: string; kind: 'file' | 'video';
  access_type: LibraryAccess; category_label: string; download_count: number; file_name: string;
  summary?: string; cover_url?: string | null;
  price: string; currency: string; course_titles: string[]; preview_video: string; included: boolean;
}
export interface Delivery {
  title: string; instructions: string; video?: string; file_name?: string;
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
  </div>;
}

const publicLibrary = '/resources/';
const studentLibrary = '/dashboard/resources/';
const linkClass = 'inline-flex min-h-11 w-fit max-w-full items-center gap-2 rounded-md font-semibold text-(--workspace-text) underline-offset-4 hover:underline active:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--workspace-focus)';

function priceLabel(item: Resource) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: item.currency }).format(Number(item.price));
}

function itemFormat(item: Resource) {
  return item.kind === 'video' ? 'Video course' : 'Download';
}

type LibraryFilters = { q?: string; category?: string };

function libraryUrl(path: string, page: number, course?: string, id?: number, filters?: LibraryFilters) {
  const params = new URLSearchParams();
  if (id) params.set('id', String(id));
  if (course) params.set('course', course);
  if (page > 1) params.set('page', String(page));
  if (filters?.q) params.set('q', filters.q);
  if (filters?.category) params.set('category', filters.category);
  return params.size ? `${path}?${params}` : path;
}

function ResourceCover({ item, detail }: { item: Resource; detail?: boolean }) {
  const [failed, setFailed] = useState(false);
  const Icon = item.kind === 'video' ? Play : BookOpen;
  return <div className={`${detail ? 'aspect-square' : 'aspect-video'} grid place-items-center overflow-hidden bg-(--workspace-nav) text-gold-brand`}>
    {item.cover_url && !failed
      ? <img src={item.cover_url} alt="" loading={detail ? 'eager' : 'lazy'} decoding="async" onError={() => setFailed(true)}
          className="h-full min-h-0 w-full min-w-0 object-contain" />
      : <Icon aria-hidden="true" className="size-12" strokeWidth={1.5} />}
  </div>;
}

function ResourceCards({ items, student, page, course, filters }: { items: Resource[]; student?: boolean; page: number; course?: string; filters?: LibraryFilters }) {
  const path = student ? studentLibrary : publicLibrary;
  return <ul className="grid list-none gap-6 p-0 sm:grid-cols-2 xl:grid-cols-3">
    {items.map(item => <li key={item.id} className="flex min-w-0 max-w-lg flex-col overflow-hidden rounded-2xl border border-(--workspace-line) bg-(--workspace-surface) text-(--workspace-text)">
      <ResourceCover key={item.cover_url || 'empty'} item={item} />
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
          <span className="text-(--workspace-muted)">{itemFormat(item)}</span>
          <strong>{student ? 'Included with your course' : item.access_type === 'public' ? 'Free' : item.access_type === 'student' ? 'Student exclusive' : priceLabel(item)}</strong>
        </div>
        {item.category_label && <p className="text-sm font-semibold text-(--workspace-muted)">{item.category_label}</p>}
        <h2 className="break-words text-xl font-bold">{item.title}</h2>
        <p className="line-clamp-3 break-words text-(--workspace-muted)">{item.summary || item.description}</p>
        {item.kind === 'file' && <p className="text-sm text-(--workspace-muted)">{(item.download_count ?? 0).toLocaleString('en-NG')} {(item.download_count ?? 0) === 1 ? 'download' : 'downloads'}</p>}
        <div className="mt-auto pt-1">
          <Link className={linkClass} href={libraryUrl(`${path}detail/`, page, course, item.id, filters)} aria-label={`View details for ${item.title}`}>
            View details <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </li>)}
  </ul>;
}

function ResourceDetails({ item, student }: { item: Resource; student: boolean }) {
  const { user, isLoading } = useAuth();
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const amount = priceLabel(item);
  const included = student || item.included;
  const free = item.access_type === 'public';
  const locked = item.access_type === 'student' && !included;
  const signIn = '/login/?next=' + encodeURIComponent(libraryUrl(publicLibrary + 'detail/', 1, undefined, item.id));
  const [notice, setNotice] = useState('');
  async function download(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const data = event ? new FormData(event.currentTarget) : null;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const file = await api.request<Blob>(`/resources/${item.id}/download/`, {
        method: 'POST', responseType: 'blob', body: JSON.stringify({
          source: student ? 'portal' : 'library',
          ...(data && { full_name: data.get('full_name'), email: data.get('email'), marketing_opt_in: data.has('marketing_opt_in') }),
        }),
      });
      saveLibraryFile(file, item.file_name || 'resource');
      setNotice('Your download has started.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not download the resource.');
    } finally { setBusy(false); }
  }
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
  return <article className="grid items-start gap-8 lg:grid-cols-3">
    <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-(--workspace-line)">
      <ResourceCover key={item.cover_url || 'empty'} item={item} detail />
    </div>
    <div className={`${styles.stack} min-w-0 lg:col-span-2`}>
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-(--workspace-muted)">{itemFormat(item)}</p>
        <h1 className="break-words text-3xl font-black tracking-tight sm:text-5xl">{item.title}</h1>
      </div>
      <p className="max-w-prose whitespace-pre-wrap break-words leading-relaxed">{item.description}</p>
      {item.course_titles.length > 0 && <p className="break-words text-sm text-(--workspace-muted)">Included with {item.course_titles.join(', ')}</p>}
      {item.preview_video && <ResourceVideo id={item.preview_video} title="Watch preview" />}
      <section aria-label="Resource access" className={`${styles.panel} ${styles.stack} w-full max-w-lg`}>
        <h2 className="text-lg font-bold">{locked ? 'Student-exclusive resource' : free ? 'Free resource' : included ? 'Open this resource' : 'Buy this resource'}</h2>
        {locked ? <>
          <p className={styles.muted}>Available during an active paid programme linked to this resource.</p>
          {!user && <Link className={linkClass} href={signIn}>Sign in to check your access</Link>}
        </> : free || included ? <>
          {included && <p className={styles.muted}>Included with your programme.</p>}
          {item.kind === 'video' ? (delivery ? <ResourceDelivery item={delivery} />
            : <Action intent="primary" loading={busy} onClick={() => void open()}>Open resource</Action>)
            : isLoading && !student ? <p role="status">Checking your account…</p>
            : user || student ? <Action intent="primary" loading={busy} onClick={() => void download()} leftIcon={<Download className="size-4" />}>Download resource</Action>
            : <form onSubmit={event => void download(event)} className={styles.stack}>
              <Link className={linkClass} href={signIn}>Sign in with an existing account</Link>
              <Field label="Full name"><input name="full_name" autoComplete="name" required maxLength={150} disabled={busy} /></Field>
              <Field label="Email address"><input name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} /></Field>
              <p className={styles.muted}>We use these details to record your download and send a confirmation. <Link className="underline" href="/privacy/">Privacy policy</Link></p>
              <label className="flex items-start gap-2 text-sm">
                <input name="marketing_opt_in" type="checkbox" disabled={busy} />
                <span>Email me about VaceUp resources, courses, and events. I can unsubscribe at any time.</span>
              </label>
              <Action intent="primary" loading={busy} type="submit">Download free resource</Action>
            </form>}
        </> : <form onSubmit={event => void buy(event)} className={styles.stack}>
          <Field label="Email for your receipt"><input name="email" type="email" defaultValue={user?.email} required maxLength={254} autoComplete="email" disabled={busy} /></Field>
          <Action intent="primary" loading={busy} type="submit">Pay {amount} with Paystack</Action>
        </form>}
        <Feedback error={error} message={notice} />
      </section>
    </div>
  </article>;
}

function usePublicResources<T>(path: string | null, authenticated = false) {
  const { user } = useAuth();
  const userId = authenticated ? user?.id : undefined;
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setResult(undefined);
    api.request<T>(path, { signal: controller.signal }, authenticated).then(data => {
      if (!controller.signal.aborted) setResult({ path, data });
    }).catch(failure => {
      if (!controller.signal.aborted) setResult({ path, error: failure instanceof ApiError && failure.status === 404
        ? 'This resource is no longer available.' : 'The library is temporarily unavailable.' });
    });
    return () => controller.abort();
  }, [path, attempt, authenticated, userId]);
  return { ...(result?.path === path ? result : undefined), retry: () => setAttempt(value => value + 1) };
}

function useLibraryLocation() {
  const params = useSearchParams();
  const page = params.get('page') ?? '';
  const id = params.get('id') ?? '';
  const course = params.get('course') ?? '';
  const identifier = /^[1-9][0-9]{0,9}$/;
  return { page: identifier.test(page) ? Number(page) : 1, id: identifier.test(id) ? Number(id) : null,
    course: identifier.test(course) ? course : undefined,
    filters: { q: (params.get('q') || '').slice(0, 120), category: params.get('category') || '' } };
}

function PublicCatalog() {
  const { page, filters } = useLibraryLocation();
  const router = useRouter();
  const endpoint = libraryUrl('/resources/', page, undefined, undefined, filters);
  const { data, error, retry } = usePublicResources<WorkspacePage<Resource>>(endpoint);
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    router.push(libraryUrl(publicLibrary, 1, undefined, undefined, {
      q: String(form.get('q') || '').trim(), category: String(form.get('category') || ''),
    }));
  }
  return <>
    <form aria-label="Filter Library resources" onSubmit={filter} className={`${styles.panel} grid items-end gap-4 md:grid-cols-[1fr_1fr_auto]`} key={endpoint}>
      <Field label="Search resources"><input name="q" type="search" maxLength={120} defaultValue={filters.q} placeholder="Title or keyword" /></Field>
      <Field label="Category"><select name="category" defaultValue={filters.category}>
        <option value="">All categories</option>
        {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></Field>
      <Action type="submit" intent="primary">Search</Action>
    </form>
    {error && <><Feedback error={error} /><Action onClick={retry}>Try again</Action></>}
    {!data && !error && <LibraryLoading />}
    {data && (data.results.length ? <ResourceCards items={data.results} page={page} filters={filters} />
      : <p>{filters.q || filters.category ? 'No resources match these filters.' : 'Resources will appear here when the academy publishes them.'}{(filters.q || filters.category) && <> <Link className="underline" href={publicLibrary}>Clear filters</Link></>}</p>)}
    {(data || page > 1) && <PageButtons path={publicLibrary} page={page} next={!!data?.next} filters={filters} />}
  </>;
}

export function PublicLibrary() {
  return <div className="min-h-screen bg-surface-subtle text-ink">
    <header className="bg-navy-950 text-white">
      <div className="mx-auto grid max-w-7xl justify-items-center gap-4 px-5 py-14 text-center sm:px-8 sm:py-20">
        <h1 className="text-4xl font-black tracking-tight sm:text-6xl">Library</h1>
        <p className="max-w-xl text-lg text-navy-100">Browse practical guides, downloads, and video courses from VaceUp.</p>
        <Link className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl bg-gold-brand px-5 py-2 font-semibold text-navy-950 hover:bg-gold-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white" href={studentLibrary}>Open My resources <ArrowRight className="size-4 shrink-0" aria-hidden="true" /></Link>
      </div>
    </header>
    <section aria-label="Available resources" className="mx-auto grid max-w-7xl content-start gap-6 px-5 py-10 sm:px-8">
      <Suspense fallback={<LibraryLoading />}><PublicCatalog /></Suspense>
    </section>
  </div>;
}

function PageButtons({ path, page, next, course, filters }: { path: string; page: number; next: boolean; course?: string; filters?: LibraryFilters }) {
  if (page === 1 && !next) return null;
  return <nav aria-label="Resource pages" className="flex flex-wrap items-center gap-3">
    {page > 1 && <Link className={linkClass} href={libraryUrl(path, page - 1, course, undefined, filters)}>Previous page</Link>}
    <span>Page {page}</span>
    {next && <Link className={linkClass} href={libraryUrl(path, page + 1, course, undefined, filters)}>Next page</Link>}
  </nav>;
}

function StudentCatalog() {
  const { course, page } = useLibraryLocation();
  const data = useWorkspaceResource<WorkspacePage<Resource>>(`/resources/included/?page=${page}${course ? `&course=${course}` : ''}`);
  return <>
    <WorkspaceHeading title={course ? 'Course resources' : 'My resources'} description="Open materials included with your current courses at no extra cost." />
    {course && <Link className={linkClass} href={studentLibrary}>See resources for all my courses</Link>}
    <WorkspaceFeedback {...data} hasData={!!data.data} onRetry={data.refresh} />
    {data.data && (data.data.results.length
      ? <ResourceCards items={data.data.results} page={page} course={course} student />
      : <p>No resources are linked to {course ? 'this course' : 'your courses'} yet.</p>)}
    {(data.data || page > 1) && <PageButtons path={studentLibrary} page={page} next={!!data.data?.next} course={course} />}
  </>;
}

function LibraryLoading() { return <p role="status">Loading resources…</p>; }

export function StudentLibrary() { return <Suspense fallback={<LibraryLoading />}><StudentCatalog /></Suspense>; }

function PublicDetails() {
  const { id, page, filters } = useLibraryLocation();
  const { data, error, retry } = usePublicResources<Resource>(id ? `/resources/${id}/` : null, true);
  return <div className="mx-auto grid max-w-6xl gap-6 px-5 py-8 text-ink sm:px-8 sm:py-12">
    <BackToLibrary href={libraryUrl(publicLibrary, page, undefined, undefined, filters)} />
    {!id && <Feedback error="Choose a resource from the Library." />}
    {id && !data && !error && <LibraryLoading />}
    {error && <><Feedback error={error} /><Action onClick={retry}>Try again</Action></>}
    {data && <ResourceDetails key={data.id} item={data} student={false} />}
  </div>;
}

function StudentDetails() {
  const { id, page, course } = useLibraryLocation();
  const data = useWorkspaceResource<Resource>(id ? `/resources/${id}/included-detail/` : null);
  return <>
    <BackToLibrary href={libraryUrl(studentLibrary, page, course)} student />
    {!id ? <Feedback error="Choose a resource from My resources." />
      : <WorkspaceFeedback {...data} hasData={!!data.data} onRetry={data.refresh} />}
    {data.data && !data.error && <ResourceDetails key={data.data.id} item={data.data} student />}
  </>;
}

function BackToLibrary({ href, student }: { href: string; student?: boolean }) {
  return <Link className={linkClass} href={href}><ArrowLeft className="size-4 shrink-0" aria-hidden="true" />{student ? 'Back to my resources' : 'Back to Library'}</Link>;
}

export function LibraryDetail({ student = false }: { student?: boolean }) {
  return <Suspense fallback={<LibraryLoading />}>{student ? <StudentDetails /> : <PublicDetails />}</Suspense>;
}

export function GuestReceipt() {
  const [attempt, setAttempt] = useState(0);
  const [info, setInfo] = useState<Delivery | null>(null);
  const [status, setStatus] = useState('Checking with Paystack…');
  const [reference, setReference] = useState('');
  const [checking, setChecking] = useState(true);
  const [proof, setProof] = useState<{ reference: string; access_key: string }>();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  async function downloadPurchase() {
    setDownloading(true);
    setDownloadError('');
    try {
      const file = await api.request<Blob>('/resource-orders/download/', {
        method: 'POST', body: JSON.stringify(proof), responseType: 'blob',
      });
      saveLibraryFile(file, info?.file_name || 'resource');
    } catch (failure) {
      setDownloadError(failure instanceof Error ? failure.message : 'Could not download the resource.');
    } finally { setDownloading(false); }
  }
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
      if (result.status === 'success') {
        setInfo(result);
        setProof({ reference: ref, access_key: accessKey });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('We could not confirm the payment yet. If you were debited, share the reference with support.');
    }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [attempt]);
  return <main className="mx-auto grid max-w-3xl gap-5 px-5 py-12 text-ink">
    <h1 className="text-3xl font-bold">{info?.title || 'Resource receipt'}</h1>
    <p role="status">{status}</p>
    {reference && <p className="break-all text-sm text-content-secondary">Reference: {reference}</p>}
    {info ? <>
      <ResourceDelivery item={info} />
      {info.file_name && <Action intent="primary" loading={downloading} onClick={() => void downloadPurchase()}>Download {info.file_name}</Action>}
      <Feedback error={downloadError} />
    </> : <Action loading={checking} onClick={() => setAttempt(value => value + 1)}>Check payment again</Action>}
    <div className="flex flex-wrap gap-4"><Link className={styles.action} href="/resources/">Library</Link><Link className={styles.action} href="/contact/">Contact support</Link></div>
  </main>;
}
