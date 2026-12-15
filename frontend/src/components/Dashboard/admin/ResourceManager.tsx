'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useWorkspaceResource } from '@/lib/use-workspace-resource';
import type { WorkspaceCourse, WorkspacePage } from '@/lib/workspace-api';
import { WorkspaceFeedback, WorkspacePagination } from '../WorkspaceUI';
import { Action, Feedback, Field, styles } from './AuthoringUI';

interface ManagedResource {
  id: number; title: string; kind: 'file' | 'video'; description: string; instructions: string;
  price: string; courses: number[]; preview_video: string; full_video: string; file_name: string; is_published: boolean;
}

export default function ResourceManager() {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<ManagedResource | 'new' | null>(null);
  const list = useWorkspaceResource<WorkspacePage<ManagedResource>>(`/admin/resources/?page=${page}`);
  return <div className={styles.stack}>
    <div className={styles.row}><Action intent="primary" onClick={() => setEditing('new')}>Add resource</Action>
      <a className={styles.action} href="/resources/">View public library</a></div>
    {editing && <Editor key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
      close={() => setEditing(null)} onSaved={list.refresh} />}
    <WorkspaceFeedback {...list} hasData={!!list.data} onRetry={list.refresh} />
    {list.data && (list.data.results.length ? <ul className={styles.stack}>
      {list.data.results.map(item => <li key={item.id} className={styles.panel}>
        <div className={styles.row}><strong>{item.title}</strong><span>{item.is_published ? 'Published' : 'Draft'} · {item.kind === 'file' ? 'Download' : 'Video course'}</span>
          <Action onClick={() => setEditing(item)} aria-label={`Edit ${item.title}`}>Edit resource</Action></div>
      </li>)}
    </ul> : <p>Add a resource to start building the library.</p>)}
    {list.data && (page > 1 || list.data.next) && <WorkspacePagination page={page} count={list.data.count} hasNext={!!list.data.next} loading={list.loading} onPage={setPage} />}
  </div>;
}

function Editor({ initial, close, onSaved }: { initial?: ManagedResource; close: () => void; onSaved: () => void }) {
  const [saved, setSaved] = useState(initial);
  const [kind, setKind] = useState(initial?.kind ?? 'file');
  const [selected, setSelected] = useState<number[]>(initial?.courses ?? []);
  const [coursePage, setCoursePage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const courses = useWorkspaceResource<Pick<WorkspaceCourse, 'id' | 'title'>[]>('/admin/dashboard/courses/');
  const coursePageSize = 12;
  const visibleCourses = courses.data?.slice((coursePage - 1) * coursePageSize, coursePage * coursePageSize);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get('file');
    const wantsPublish = values.get('published') === 'on';
    const uploading = kind === 'file' && file instanceof File && file.size > 0;
    const payload = {
      title: values.get('title'), kind, description: values.get('description'), instructions: values.get('instructions'),
      price: values.get('price'), courses: selected, preview_video: values.get('preview') || '',
      full_video: values.get('full') || '', is_published: wantsPublish && (!uploading || !!saved?.file_name),
    };
    setBusy(true); setError(''); setMessage('');
    try {
      let item = await api.request<ManagedResource>(saved ? `/admin/resources/${saved.id}/` : '/admin/resources/',
        { method: saved ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      setSaved(item);
      if (uploading) {
        const body = new FormData();
        body.set('file', file);
        const result = await api.request<{ file_name: string }>(`/admin/resources/${item.id}/upload/`, { method: 'POST', body });
        item = { ...item, file_name: result.file_name };
        setSaved(item);
        if (wantsPublish && !item.is_published) {
          item = await api.request<ManagedResource>(`/admin/resources/${item.id}/`, {
            method: 'PATCH', body: JSON.stringify({ is_published: true }),
          });
          setSaved(item);
        }
      }
      const input = form.elements.namedItem('file');
      if (input instanceof HTMLInputElement) input.value = '';
      setMessage(item.is_published ? 'Published to the resource library.' : 'Draft saved.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The resource could not be saved.'); }
    finally { setBusy(false); onSaved(); }
  }
  return <form aria-label="Resource editor" className={`${styles.panel} ${styles.stack}`} onSubmit={event => void submit(event)}>
    <h2 className="text-xl font-bold">{initial ? `Edit ${initial.title}` : 'New resource'}</h2>
    <fieldset className={styles.stack} disabled={busy}>
      <Field label="Title"><input name="title" defaultValue={initial?.title} maxLength={200} required /></Field>
      <Field label="Public description"><textarea name="description" defaultValue={initial?.description} maxLength={10000} rows={4} required /></Field>
      <Field label="Instructions for people with access"><textarea name="instructions" defaultValue={initial?.instructions} maxLength={10000} rows={3} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Format"><select value={kind} onChange={event => setKind(event.target.value as ManagedResource['kind'])}><option value="file">Download</option><option value="video">Video course</option></select></Field>
        <Field label="Visitor price (NGN)"><input name="price" type="number" min="1" step="0.01" defaultValue={initial?.price} required /></Field>
      </div>
      <Field label="Public YouTube preview (optional)"><input name="preview" defaultValue={initial?.preview_video} placeholder="https://youtu.be/…" /></Field>
      {kind === 'video' ? <>
        <Field label="Full YouTube video"><input name="full" defaultValue={initial?.full_video} placeholder="https://youtu.be/…" /></Field>
        <p className={styles.muted}>Upload the full video to YouTube as Unlisted. Use a separate clip for the public preview. Anyone with the full YouTube link can share it.</p>
      </> : <><Field label="Private download (up to 25 MB)"><input name="file" type="file" accept=".pdf,.zip,.xlsx,.csv,.docx,.pptx,.txt" /></Field>
        {saved?.file_name && <p className={styles.muted}>Current file: {saved.file_name}</p>}</>}
      <fieldset className={styles.stack}>
        <legend className="font-semibold">Included with these courses</legend>
        <p className={styles.muted}>{selected.length} selected. Eligible students in these courses get the resource at no extra cost.</p>
        <WorkspaceFeedback {...courses} hasData={!!courses.data} onRetry={courses.refresh} />
        {visibleCourses?.map(course => <label key={course.id} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={selected.includes(course.id)} onChange={event => {
            const checked = event.target.checked;
            setSelected(current => checked ? [...current, course.id] : current.filter(id => id !== course.id));
          }} />{course.title}
        </label>)}
        {courses.data && courses.data.length > coursePageSize && <WorkspacePagination page={coursePage} count={courses.data.length} hasNext={coursePage * coursePageSize < courses.data.length} loading={courses.loading} onPage={setCoursePage} />}
      </fieldset>
      <label className="flex min-h-11 items-center gap-2"><input name="published" type="checkbox" defaultChecked={initial?.is_published} />Publish to the public library</label>
    </fieldset>
    <Feedback error={error} message={message} />
    <div className={styles.row}><Action intent="primary" type="submit" loading={busy}>Save resource</Action><Action onClick={close} disabled={busy}>Close editor</Action></div>
  </form>;
}
