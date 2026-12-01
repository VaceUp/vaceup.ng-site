'use client';

import { useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatPrice, type CatalogCourse } from '@/lib/public-catalog';
import type { AcademyIntake } from '@/lib/website-api';
import { workspaceCheckout, type WorkspaceAdmission, type WorkspacePage } from '@/lib/workspace-api';
import { useWorkspaceResource } from '@/lib/use-workspace-resource';
import { WorkspaceButton, WorkspaceEmpty, WorkspaceFeedback, WorkspaceHeading, WorkspaceLink, WorkspacePagination, WorkspacePanel, styles } from './WorkspaceUI';

export const portalCourse = (slug: string) => `/dashboard/explore/course/?slug=${encodeURIComponent(slug)}`;

export function admissionDate(date: string) {
  return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));
}

export function StudentAdmissions({ overview = false }: { overview?: boolean }) {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const resource = useWorkspaceResource<WorkspacePage<WorkspaceAdmission>>(
    user?.role === 'student' ? `/dashboard/admissions/?page=${page}` : null,
  );
  if (user?.role !== 'student') return null;
  const rows = resource.data?.results ?? [];
  if (!rows.length && !resource.loading && !resource.error) return null;
  return <WorkspacePanel>
    <div className={styles.row}><h2>My admissions</h2>{overview && <WorkspaceLink href="/dashboard/courses/#my-admissions">View all in My Courses</WorkspaceLink>}</div>
    <WorkspaceFeedback {...resource} hasData={!!resource.data} onRetry={resource.refresh} />
    <ul id="my-admissions" className={styles.records}>{rows.slice(0, overview ? 3 : rows.length).map(row => {
      const status = row.installment_number === 2 ? 'First installment paid'
        : row.status === 'closed' ? 'Closed'
        : row.enrolled ? 'Enrolled'
        : row.status === 'paid' ? 'Payment recorded'
        : row.installment_number ? 'Awaiting payment' : 'Registration saved';
      return <li key={row.id} className={styles.record}>
        <div><h3>{row.course_title}</h3><p>{row.intake_title}</p><p className={styles.muted}>Starts {admissionDate(row.starts_on)} · Ends {admissionDate(row.ends_on)}</p></div>
        <div className={styles.stack}><span className={styles.badge}>{status}</span>
          {row.installment_number && <WorkspaceLink primary href={workspaceCheckout(row.course, row.intake, row.installment_number)}>
            {row.installment_number === 2 ? 'Pay balance' : Number(row.price) === 0 ? 'Enroll for free' : 'Pay now'}
          </WorkspaceLink>}
          {!row.installment_number && row.enrolled && <WorkspaceLink href={`/dashboard/learn/?course=${row.course}`}>Open course</WorkspaceLink>}
        </div>
      </li>;
    })}</ul>
    {!overview && resource.data && (page > 1 || resource.data.next) && <WorkspacePagination page={page} count={resource.data.count}
      hasNext={!!resource.data.next} loading={resource.loading} onPage={setPage} />}
  </WorkspacePanel>;
}

export function StudentAdmissionCourse() {
  const slug = useSearchParams().get('slug') || '';
  const { user } = useAuth();
  const course = useWorkspaceResource<CatalogCourse>(slug ? `/courses/${encodeURIComponent(slug)}/` : null);
  const [page, setPage] = useState(1);
  const calendar = useWorkspaceResource<WorkspacePage<AcademyIntake>>(slug ? `/website/intakes/?course=${encodeURIComponent(slug)}&page=${page}` : null);
  if (user?.role !== 'student') return <WorkspaceEmpty title="Student admissions">Course registration is available from a student account.</WorkspaceEmpty>;
  const item = course.data;
  return <div className={`${styles.stack} grid-cols-1`}>
    <WorkspaceLink href="/dashboard/explore/">Back to Explore Courses</WorkspaceLink>
    <WorkspaceHeading title={item?.title ?? 'Course details'} description="Choose an admission to save this course and start date to your account." />
    <WorkspaceFeedback {...course} hasData={!!item} onRetry={course.refresh} />
    {item && <WorkspacePanel>
      <h2>About this course</h2><p className={styles.muted}>{item.description}</p>
      <p>Tuition: <strong>{formatPrice(item.price)}</strong></p>
      {item.installment_eligible && <p className={styles.muted}>First installment {formatPrice(item.installment_first_amount ?? 0)}. Final installment {formatPrice(item.installment_final_amount ?? 0)}.</p>}
      {item.outline && <details><summary>Course outline</summary><p className="whitespace-pre-line">{item.outline}</p></details>}
    </WorkspacePanel>}
    {item && <WorkspacePanel>
      <h2>Available admissions</h2>
      <WorkspaceFeedback {...calendar} hasData={!!calendar.data} onRetry={calendar.refresh} />
      {calendar.data && <AdmissionForm key={`${slug}:${page}`} course={item} rows={calendar.data.results} />}
      {calendar.data && (page > 1 || calendar.data.next) && <WorkspacePagination page={page} count={calendar.data.count}
        hasNext={!!calendar.data.next} loading={calendar.loading} onPage={setPage} />}
    </WorkspacePanel>}
  </div>;
}

function AdmissionForm({ course, rows }: { course: CatalogCourse; rows: AcademyIntake[] }) {
  const router = useRouter();
  const { user } = useAuth();
  const options = rows.flatMap(row => {
    const option = row.available_courses.find(item => item.id === course.id);
    return option ? [{ row, full: option.status === 'waitlist_open' }] : [];
  });
  const [intake, setIntake] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const selected = options.find(item => String(item.row.id) === intake);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selected || !user) return;
    const data = new FormData(event.currentTarget);
    const preference = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'pay_now' ? 'pay_now' : 'pay_later';
    setBusy(true); setError(''); setSaved('');
    try {
      const result = await api.request<{ payment_url?: string; detail: string }>(
        `/website/intakes/${selected.row.id}/${selected.full ? 'waitlist' : 'register'}/`, {
          method: 'POST', body: JSON.stringify({
            full_name: String(data.get('full_name')).trim(), email: user.email, phone: String(data.get('phone')).trim(),
            course: course.id, preferred_course: course.id, payment_preference: preference,
            consent_reminders: data.get('consent') === 'on',
          }),
        },
      );
      if (selected.full) {
        setSaved('Your waitlist request is saved. We’ll email you if a place opens.');
      } else {
        router.push(preference === 'pay_now' && result.payment_url ? workspaceCheckout(course.id, selected.row.id) : '/dashboard/courses/#my-admissions');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'We could not save your registration. Try again.');
    } finally { setBusy(false); }
  }

  if (!options.length) return <p className={styles.muted}>There are no open admissions for this course right now.</p>;
  return <form className={`${styles.stack} grid-cols-1`} onSubmit={register} aria-label="Register for an admission">
    <label className={styles.field}>Admission and start date
      <select required value={intake} onChange={event => { setIntake(event.target.value); setSaved(''); setError(''); }} disabled={busy}>
        <option value="">Choose a start date</option>
        {options.map(({ row, full }) => <option key={row.id} value={row.id}>{row.title} · {admissionDate(row.starts_on)}{full ? ' · Waitlist' : ''}</option>)}
      </select>
    </label>
    {selected && <>
      <p className={styles.muted}>Classes run from {admissionDate(selected.row.starts_on)} to {admissionDate(selected.row.ends_on)}.</p>
      <label className={styles.field}>Full name<input name="full_name" required minLength={2} maxLength={150} defaultValue={user?.full_name} autoComplete="name" disabled={busy} /></label>
      <label className={styles.field}>Phone number<input name="phone" type="tel" required minLength={7} maxLength={40} defaultValue={user?.phone_number} autoComplete="tel" disabled={busy} /></label>
      {!selected.full && <label><input name="consent" type="checkbox" defaultChecked /> Email me admissions and class reminders</label>}
      {selected.full ? <WorkspaceButton primary type="submit" loading={busy}>Join the waitlist</WorkspaceButton>
        : <div className={styles.row}><WorkspaceButton type="submit" value="pay_later" disabled={busy}>Save and pay later</WorkspaceButton>
          <WorkspaceButton primary type="submit" value="pay_now" loading={busy}>{Number(course.price) === 0 ? 'Save and enroll' : 'Save and pay now'}</WorkspaceButton></div>}
    </>}
    {saved && <p role="status">{saved}</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </form>;
}
