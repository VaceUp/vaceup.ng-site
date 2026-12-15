import type { WebsiteEvent } from './website-api';
import type { WorkspaceClass } from './workspace-api';

/** Calendar-file export for public events. */

const stamp = (iso: string) =>
  new Date(iso).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

// RFC 5545: commas, semicolons and backslashes are escaped, newlines flattened.
const fold = (value: string) => value.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, ' ');

export function buildEventIcs(event: WebsiteEvent): string | null {
  const start = new Date(event.starts_at);
  if (!Number.isFinite(start.getTime())) return null;
  const end = event.ends_at && Number.isFinite(new Date(event.ends_at).getTime())
    ? new Date(event.ends_at)
    : new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const venue = event.is_online ? 'Online' : event.location || 'Venue to be confirmed';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VaceUp Digital Academy//EN',
    'BEGIN:VEVENT',
    `UID:${event.slug}@vaceup.ng`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(event.starts_at)}`,
    `DTEND:${stamp(end.toISOString())}`,
    `SUMMARY:${fold(event.title)}`,
    `DESCRIPTION:${fold(event.summary || event.description)}`,
    `LOCATION:${fold(venue)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadEventIcs(event: WebsiteEvent) {
  downloadIcs(buildEventIcs(event), event.slug);
}

export function buildClassIcs(item: Pick<WorkspaceClass, 'id' | 'title' | 'course_title' | 'scheduled_start' | 'scheduled_end' | 'duration_minutes'>) {
  const start = new Date(item.scheduled_start);
  if (!Number.isFinite(start.getTime())) return null;
  const end = item.scheduled_end || new Date(start.getTime() + item.duration_minutes * 60000).toISOString();
  if (!Number.isFinite(new Date(end).getTime())) return null;
  const url = `https://vaceup.ng/classroom/?class=${item.id}`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VaceUp Digital Academy//EN',
    'BEGIN:VEVENT', `UID:vaceup-${item.id}@vaceup.ng`, `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(item.scheduled_start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${fold(item.title)}`, `DESCRIPTION:${fold(item.course_title)}`, `URL:${url}`,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY',
    'DESCRIPTION:Your VaceUp class starts in 15 minutes.', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ];
  const encode = new TextEncoder();
  return lines.map(line => {
    let result = '', octets = 0;
    for (const character of line) {
      const size = encode.encode(character).length;
      if (octets + size > 75) { result += '\r\n '; octets = 1; }
      result += character;
      octets += size;
    }
    return result;
  }).join('\r\n');
}

export function downloadClassIcs(item: WorkspaceClass) {
  downloadIcs(buildClassIcs(item), `VaceUp-class-${item.id}`);
}

function downloadIcs(ics: string | null, name: string) {
  if (!ics) return;
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.ics`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
