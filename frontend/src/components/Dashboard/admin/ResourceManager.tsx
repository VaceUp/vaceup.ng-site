'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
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
  summary?: string; cover_url?: string | null;
  price: string; courses: number[]; preview_video: string; full_video: string; file_name: string; is_published: boolean;
}

export default function ResourceManager() {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<ManagedResource | 'new' | null>(null);
  const list = useWorkspaceResource<WorkspacePage<ManagedResource>>(`/admin/resources/?page=${page}`);
  return <AdminSection title="Library catalogue" description="Manage covers, details, and access for each resource."
    actions={<><LinkAction href="/resources/">View public Library</LinkAction><Action intent="primary" onClick={() => setEditing('new')}>Add resource</Action></>}>
    {editing && <Editor key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
      close={() => setEditing(null)} onSaved={list.refresh} />}
    <WorkspaceFeedback {...list} hasData={!!list.data} onRetry={list.refresh} />
    {list.data && (list.data.results.length ? <AdminList label="Library resources">
      {list.data.results.map(item => <AdminRow key={item.id} title={item.title} thumbnail={item.cover_url || undefined}
        placeholder="bi-book" meta={`${item.kind === 'file' ? 'Download' : 'Video course'} · ${item.courses.length} linked ${item.courses.length === 1 ? 'course' : 'courses'}`}
        description={item.summary || item.description} badges={<Pill tone={item.is_published ? 'live' : 'draft'}>{item.is_published ? 'Published' : 'Draft'}</Pill>}
        actions={<>
          {item.is_published && <LinkAction href={`/resources/detail/?id=${item.id}`} external>View on site</LinkAction>}
          <Action onClick={() => setEditing(item)} aria-label={`Edit ${item.title}`}>Edit</Action>
        </>} />)}
    </AdminList> : <EmptyState icon="bi-book" title="The library is empty" description="Add a download or video course to start your catalogue." />)}
    {list.data && <Pager label="Library resources" page={page} count={list.data.count} hasNext={!!list.data.next}
      busy={list.loading} onPrev={() => setPage(page - 1)} onNext={() => setPage(page + 1)} />}
  </AdminSection>;
}

function Editor({ initial, close, onSaved }: { initial?: ManagedResource; close: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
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
      price: String(values.get('price') ?? ''), preview_video: String(values.get('preview') ?? ''),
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
            <Field label="Visitor price (NGN)" required><TextInput name="price" type="number" min="1" step="0.01" defaultValue={initial?.price} required /></Field>
          </FormGrid>
          {kind === 'video' ? <Field label="Full YouTube video" hint="Use an unlisted video and a separate clip for the public preview.">
            <TextInput name="full" defaultValue={initial?.full_video} placeholder="https://youtu.be/…" />
          </Field> : <Field label="Private download" hint={saved?.file_name ? `Current file: ${saved.file_name}. To replace it, choose a new file up to 25 MB.` : 'Upload a PDF, ZIP, spreadsheet, document, slide deck, or text file up to 25 MB.'}>
            <TextInput name="file" type="file" accept=".pdf,.zip,.xlsx,.csv,.docx,.pptx,.txt" />
          </Field>}
          <Field label="Instructions for people with access" optional>
            <textarea name="instructions" className={controlClass} defaultValue={initial?.instructions} maxLength={10000} rows={3} />
          </Field>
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
