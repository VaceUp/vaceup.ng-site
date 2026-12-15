'use client';

import { useState, type FormEvent } from 'react';
import { publishRecording } from '@/lib/room-recordings';
import { WorkspaceButton, styles } from '@/components/Dashboard/WorkspaceUI';

export default function UploadClassReplay({ id, title, onSaved }: { id: number; title: string; onSaved: () => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('recording');
    setMessage(''); setError('');
    if (!(file instanceof File) || !/\.(mp4|webm)$/i.test(file.name) || !file.size || file.size > 5 * 1024 ** 3) {
      setError('Choose a non-empty MP4 or WebM up to 5 GB.');
      return;
    }
    setProgress(0);
    try {
      const video = file.slice(0, file.size, /\.mp4$/i.test(file.name) ? 'video/mp4' : 'video/webm');
      await publishRecording({ kind: 'class', id: String(id) }, video, title, setProgress);
      form.reset();
      setMessage('Replay published for enrolled students.');
      onSaved();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The replay could not be published.'); }
    finally { setProgress(null); }
  }
  return <details>
    <summary className="cursor-pointer py-3 font-semibold">Upload a saved replay</summary>
    <form className={styles.stack} onSubmit={event => void upload(event)}>
      <label className={styles.field}>Recording file<input name="recording" type="file" accept=".mp4,.webm" required disabled={progress !== null} /></label>
      <WorkspaceButton primary type="submit" loading={progress !== null}>Publish replay</WorkspaceButton>
      {progress !== null && <p role="status">{progress < 100 ? `Uploading ${progress}%` : 'Verifying upload…'}</p>}
      {message && <p role="status">{message}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </form>
  </details>;
}
