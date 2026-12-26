'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { accessTypes, categories, saveLibraryFile, type LibraryAccess } from '@/lib/library';
import { failureMessage } from '@/lib/course-management';
import { useWorkspaceResource } from '@/lib/use-workspace-resource';
import type { WorkspaceCourse, WorkspacePage } from '@/lib/workspace-api';
import { WorkspaceFeedback } from '../WorkspaceUI';
import {
  Action, AdminList, AdminRow, AdminSection, CheckRow, Drawer, EmptyState, Field, FileField,
  FormGrid, FormGroup, LinkAction, Pager, Pill, StatusNote, TextInput, adminStyles, controlClass,
  formClass, useToast,
} from './AdminUI';

interface ManagedResource {
  id: number; title: string; kind: 'file' | 'video'; description: string; instructions: string;
  access_type: LibraryAccess; category: keyof typeof categories; keywords: string;
  download_count: number; visitor_downloads: number; student_downloads: number;
  summary?: string; cover_url?: string | null;
  price: string; courses: number[]; preview_video: string; full_video: string; file_name: string; is_published: boolean;
}

export default function ResourceManager() {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<ManagedResource | 'new' | null>(null);
  const list = useWorkspaceResource<WorkspacePage<ManagedResource>>(`/admin/resources/?page=${page}`);
  return <div className={adminStyles.stack}><AdminSection title="Library catalogue" description="Manage covers, details, and access for each resource."
    actions={<><LinkAction href="/resources/">View public Library</LinkAction><Action intent="primary" onClick={() => setEditing('new')}>Add resource</Action></>}>
    {editing && <Editor key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
      close={() => setEditing(null)} onSaved={list.refresh} />}
    <WorkspaceFeedback {...list} hasData={!!list.data} onRetry={list.refresh} />
    {list.data && (list.data.results.length ? <AdminList label="Library resources">
      {list.data.results.map(item => <AdminRow key={item.id} title={item.title} thumbnail={item.cover_url || undefined}
        placeholder="bi-book" meta={`${item.kind === 'file' ? 'Download' : 'Video course'} · ${item.courses.length} linked ${item.courses.length === 1 ? 'course' : 'courses'}`}
        description={<>
          {categories[item.category]} / {accessTypes[item.access_type]}<br />
          {item.download_count ?? 0} total downloads / {item.visitor_downloads ?? 0} visitor / {item.student_downloads ?? 0} student
        </>} badges={<Pill tone={item.is_published ? 'live' : 'draft'}>{item.is_published ? 'Published' : 'Draft'}</Pill>}
        actions={<>
          {item.is_published && <LinkAction href={`/resources/detail/?id=${item.id}`} external>View on site</LinkAction>}
          <Action onClick={() => setEditing(item)} aria-label={`Edit ${item.title}`}>Edit</Action>
        </>} />)}
    </AdminList> : <EmptyState icon="bi-book" title="The library is empty" description="Add a download or video course to start your catalogue." />)}
    {list.data && <Pager label="Library resources" page={page} count={list.data.count} hasNext={!!list.data.next}
      busy={list.loading} onPrev={() => setPage(page - 1)} onNext={() => setPage(page + 1)} />}
  </AdminSection><DownloadLog /></div>;
}

function Editor({ initial, close, onSaved }: { initial?: ManagedResource; close: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
  const [access, setAccess] = useState<LibraryAccess>(initial?.access_type ?? 'paid');
  const [kind, setKind] = useState(initial?.kind ?? 'file');
  const [selected, setSelected] = useState<number[]>(initial?.courses ?? []);
  const [cover, setCover] = useState<File | null>(null);
  const [published, setPublished] = useState(initial?.is_published ?? false);
  const [dirty, setDirty] = useState(false);
  const [coursePage, setCoursePage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const courses = useWorkspaceResource<Pick<WorkspaceCourse, 'id' | 'title'>[]>('/admin/dashboard/courses/');
  const coursePageSize = 12;
  const visibleCourses = courses.data?.slice((coursePage - 1) * coursePageSize, coursePage * coursePageSize);

  function closeEditor() {
    if (!busy && (!dirty || window.confirm('Discard unsaved resource changes?'))) close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get('file');
    const uploading = kind === 'file' && file instanceof File && file.size > 0;
    const payload = {
      title: String(values.get('title') ?? ''), kind, summary: String(values.get('summary') ?? ''),
      description: String(values.get('description') ?? ''), instructions: String(values.get('instructions') ?? ''),
      access_type: access, category: String(values.get('category') || 'other'), keywords: String(values.get('keywords') || ''),
      price: access === 'paid' ? String(values.get('price') || '') : '0', preview_video: String(values.get('preview') ?? ''),
      full_video: String(values.get('full') ?? ''), is_published: published && (!uploading || !!saved?.file_name),
    };
    if (cover && cover.size > 5 * 1024 * 1024) {
      setError('Choose a cover image up to 5 MB.');
      return;
    }
    let body: string | FormData = JSON.stringify({ ...payload, courses: selected });
    if (cover) {
      const multipart = new FormData();
      for (const [name, value] of Object.entries(payload)) multipart.set(name, String(value));
      if (!selected.length) multipart.append('courses', '');
      for (const course of selected) multipart.append('courses', String(course));
      multipart.set('cover_image', cover);
      body = multipart;
    }
    setBusy(true); setError('');
    try {
      let item = await api.request<ManagedResource>(saved ? `/admin/resources/${saved.id}/` : '/admin/resources/',
        { method: saved ? 'PATCH' : 'POST', body });
      setSaved(item);
      setCover(null);
      const coverInput = form.elements.namedItem('cover');
      if (coverInput instanceof HTMLInputElement) coverInput.value = '';
      if (uploading) {
        const uploadBody = new FormData();
        uploadBody.set('file', file);
        const result = await api.request<{ file_name: string }>(`/admin/resources/${item.id}/upload/`, { method: 'POST', body: uploadBody });
        item = { ...item, file_name: result.file_name };
        setSaved(item);
        const input = form.elements.namedItem('file');
        if (input instanceof HTMLInputElement) input.value = '';
        if (published && !item.is_published) {
          item = await api.request<ManagedResource>(`/admin/resources/${item.id}/`, {
            method: 'PATCH', body: JSON.stringify({ is_published: true }),
          });
          setSaved(item);
        }
      }
      toast.push(item.is_published ? 'Published to the Library.' : 'Draft saved.', 'success');
      close();
    } catch (failure) { setError(failureMessage(failure)); }
    finally { setBusy(false); onSaved(); }
  }

  return <Drawer open title={saved ? `Edit ${saved.title}` : 'New resource'}
    description="Set what readers see on the Library page and what they receive when they get access."
    onClose={closeEditor} footer={<>
      {error && <div className="w-full"><StatusNote tone="error">{error}</StatusNote></div>}
      <Pill tone={saved?.is_published ? 'live' : 'draft'}>{saved?.is_published ? 'Published' : 'Draft'}</Pill>
      <Action form="resource-editor" intent="primary" type="submit" loading={busy}>
        {published ? (saved?.is_published ? 'Save changes' : 'Publish resource') : 'Save draft'}
      </Action>
    </>}>
    <form id="resource-editor" aria-label="Resource editor" aria-busy={busy} onChange={() => setDirty(true)} onSubmit={event => void submit(event)}>
      <fieldset className={formClass} disabled={busy}>
        <FormGroup title="Library listing">
          <Field label="Title" required><TextInput name="title" defaultValue={initial?.title} maxLength={200} required /></Field>
          <FileField name="cover" label="Cover image" hint="JPG, PNG or WebP up to 5 MB. The whole cover will be visible."
            accept="image/jpeg,image/png,image/webp" currentUrl={saved?.cover_url || undefined} file={cover} onFile={setCover} />
          <FormGrid>
            <Field label="Category"><select name="category" className={controlClass} defaultValue={initial?.category ?? 'other'}>
              {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></Field>
            <Field label="Search keywords" hint="Add terms readers might use to find this resource.">
              <TextInput name="keywords" maxLength={300} defaultValue={initial?.keywords} />
            </Field>
          </FormGrid>
          <Field label="Card summary" optional hint="Up to 240 characters. If blank, the card uses the start of the description.">
            <textarea name="summary" className={controlClass} defaultValue={initial?.summary} maxLength={240} rows={2} />
          </Field>
          <Field label="Full description" required hint="Appears when readers open the resource details.">
            <textarea name="description" className={controlClass} defaultValue={initial?.description} maxLength={10000} rows={5} required />
          </Field>
          <Field label="YouTube preview" optional><TextInput name="preview" defaultValue={initial?.preview_video} placeholder="https://youtu.be/…" /></Field>
        </FormGroup>
        <FormGroup title="Content and access">
          <FormGrid>
            <Field label="Format"><select className={controlClass} value={kind} onChange={event => setKind(event.target.value as ManagedResource['kind'])}><option value="file">Download</option><option value="video">Video course</option></select></Field>
            <Field label="Access type">
              <select className={controlClass} value={access} onChange={event => setAccess(event.target.value as LibraryAccess)}>
                {Object.entries(accessTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            {access === 'paid' && <Field label="Visitor price (NGN)" required>
              <TextInput name="price" type="number" min="0.01" step="0.01" defaultValue={Number(initial?.price) > 0 ? initial?.price : undefined} required />
            </Field>}
          </FormGrid>
          {kind === 'video' ? <Field label="Full YouTube video" hint="Use an unlisted video and a separate clip for the public preview.">
            <TextInput name="full" defaultValue={initial?.full_video} placeholder="https://youtu.be/…" />
          </Field> : <Field label="Private download" hint={saved?.file_name ? `Current file: ${saved.file_name}. To replace it, choose a new file up to 25 MB.` : 'Upload a PDF, ZIP, spreadsheet, document, slide deck, or text file up to 25 MB.'}>
            <TextInput name="file" type="file" accept=".pdf,.zip,.xlsx,.csv,.docx,.pptx,.txt" />
          </Field>}
          <Field label="Instructions for people with access" optional>
            <textarea name="instructions" className={controlClass} defaultValue={initial?.instructions} maxLength={10000} rows={3} />
          </Field>
          {access === 'student' && <p className={adminStyles.hint}>Publish a private file and link the qualifying courses. Access ends when the paid programme ends or is completed.</p>}
          <fieldset className={adminStyles.group}>
            <legend className={adminStyles.groupLabel}>Included with these courses</legend>
            <p className={adminStyles.hint}>{selected.length} selected. Eligible students in these courses get the resource at no extra cost.</p>
            <WorkspaceFeedback {...courses} hasData={!!courses.data} onRetry={courses.refresh} />
            {visibleCourses?.map(course => <CheckRow key={course.id} label={course.title} checked={selected.includes(course.id)} onChange={event => {
              const checked = event.target.checked;
              setSelected(current => checked ? [...current, course.id] : current.filter(id => id !== course.id));
            }} />)}
            {courses.data && <Pager label="Courses" page={coursePage} count={courses.data.length} hasNext={coursePage * coursePageSize < courses.data.length}
              busy={courses.loading} onPrev={() => setCoursePage(coursePage - 1)} onNext={() => setCoursePage(coursePage + 1)} />}
          </fieldset>
        </FormGroup>
        <FormGroup title="Publishing">
          <CheckRow checked={published} onChange={event => setPublished(event.target.checked)} label="Publish to the Library"
            hint="Published items are visible on the website and to students with access." />
        </FormGroup>
      </fieldset>
    </form>
  </Drawer>;
}


interface DownloadRecord {
  id: number; resource_title: string; full_name: string; email: string;
  group: 'visitor' | 'student'; source: 'library' | 'portal' | 'receipt'; started_at: string; marketing_opt_in: boolean;
}

function DownloadLog() {
  const [page, setPage] = useState(1);
  const [onlyOptedIn, setOnlyOptedIn] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const filter = onlyOptedIn ? 'opted_in=true' : 'opted_in=false';
  const list = useWorkspaceResource<WorkspacePage<DownloadRecord>>(`/admin/resource-downloads/?page=${page}&${filter}`);
  async function exportRecords() {
    setExporting(true);
    setError('');
    try {
      const file = await api.request<Blob>(`/admin/resource-downloads/export/?${filter}`, { responseType: 'blob' });
      saveLibraryFile(file, onlyOptedIn ? 'library-marketing-opt-ins.csv' : 'library-downloads.csv');
    } catch (failure) { setError(failureMessage(failure)); }
    finally { setExporting(false); }
  }
  return <AdminSection title="Download activity" description="Downloads started from the public Library, student portal and purchase receipts."
    actions={<Action loading={exporting} onClick={() => void exportRecords()}>Export CSV</Action>}>
    <CheckRow label="Marketing opt-ins only" hint="Excludes addresses on the existing suppression list or opted out of marketing."
      checked={onlyOptedIn} onChange={event => { setPage(1); setOnlyOptedIn(event.target.checked); }} />
    {error && <StatusNote tone="error">{error}</StatusNote>}
    <WorkspaceFeedback {...list} hasData={!!list.data} onRetry={list.refresh} />
    {list.data && (list.data.results.length ? <AdminList label="Download records">
      {list.data.results.map(row => <AdminRow key={row.id} title={row.resource_title}
        description={row.full_name ? `${row.full_name} · ${row.email}` : row.email}
        meta={`${new Date(row.started_at).toLocaleString()} / ${row.group === 'student' ? 'Student' : 'Visitor'} / ${row.source === 'portal' ? 'Student portal' : row.source === 'receipt' ? 'Purchase receipt' : 'Public Library'}`}
        badges={row.marketing_opt_in && <Pill tone="live">Marketing opt-in</Pill>} />)}
    </AdminList> : <EmptyState title="No downloads in this view" description="Download records appear here after a reader starts a file download." />)}
    {list.data && <Pager label="Downloads" page={page} count={list.data.count} hasNext={!!list.data.next}
      busy={list.loading} onPrev={() => setPage(page - 1)} onNext={() => setPage(page + 1)} />}
  </AdminSection>;
}
