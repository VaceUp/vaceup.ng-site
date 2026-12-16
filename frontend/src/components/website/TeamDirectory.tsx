'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { NativeDialog } from '@/components/ui/Modal';
import { getPublishedTeam, type TeamMember } from '@/lib/website-api';
import { TeamPortrait } from './TeamPortrait';
import styles from './team.module.css';

function MemberBio({ member }: { member: TeamMember }) {
  const [overflows, setOverflows] = useState(false);
  const preview = useRef<HTMLParagraphElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = preview.current;
    if (!element) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    document.fonts.addEventListener('loadingdone', measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [member.bio]);

  return (
    <div className={member.is_founder ? 'mt-5' : 'mt-4 text-sm'}>
      <p ref={preview} className="line-clamp-4 whitespace-pre-line wrap-anywhere leading-relaxed text-content-secondary">
        {member.bio}
      </p>
      {overflows && (
        <Button
          ref={trigger}
          variant="link"
          className="mt-1 rounded-md px-0"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
          rightIcon={<ArrowRight className="size-4" />}
        >
          Read more<span className="sr-only"> about {member.name}</span>
        </Button>
      )}
      <NativeDialog
        ref={dialog}
        role="dialog"
        aria-labelledby={titleId}
        className={styles.bioDialog}
        onClose={() => trigger.current?.focus({ preventScroll: true })}
      >
        <header className={styles.bioHeader}>
          <div className="min-w-0 wrap-anywhere">
            <h2 id={titleId} className="text-xl font-bold text-navy-950 sm:text-2xl">{member.name}</h2>
            <p className="mt-1 text-sm font-semibold text-navy-700">{member.role_title}</p>
          </div>
          <Button variant="outline" className="shrink-0 rounded-lg" onClick={() => dialog.current?.close()}>
            Close
          </Button>
        </header>
        <div className={styles.bioBody} tabIndex={0} role="region" aria-label="Biography">
          <p className="whitespace-pre-line wrap-anywhere leading-relaxed text-content-secondary">{member.bio}</p>
        </div>
      </NativeDialog>
    </div>
  );
}

function MemberLinks({ member }: { member: TeamMember }) {
  const links = [
    { label: 'LinkedIn', href: member.linkedin_url },
    { label: 'Instagram', href: member.instagram_url },
    { label: 'Website', href: member.website_url },
  ].filter((link) => link.href);
  if (!links.length) return null;

  return (
    <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-navy-900">
      {links.map((link) => (
        <li key={link.label}>
          <a href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center underline decoration-gold-brand decoration-2 underline-offset-4 hover:text-navy-700">
            {link.label}<span className="sr-only"> for {member.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function TeamDirectory() {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    getPublishedTeam()
      .then((rows) => {
        if (!active) return;
        setTeam(rows);
        setStatus('ready');
      })
      .catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, []);

  const founders = team.filter((member) => member.is_founder);
  const teammates = team.filter((member) => !member.is_founder);

  return (
    <section id="team" className="scroll-mt-20 bg-navy-50 py-14 sm:py-20 md:scroll-mt-28" aria-labelledby="team-heading">
      <div className="mx-auto max-w-7xl px-5 sm:px-6">
        <div className="max-w-2xl">
          <h2 id="team-heading" className="text-3xl font-bold text-navy-950 sm:text-4xl">Meet the team</h2>
          <p className="mt-3 leading-relaxed text-content-secondary">
            Our tutors, mentors and the staff who support learners throughout their training.
          </p>
        </div>

        {status === 'loading' && (
          <p className="mt-8 text-content-secondary" role="status">Loading team profiles…</p>
        )}

        {(status === 'error' || (status === 'ready' && !team.length)) && (
          <div className="mt-8 rounded-2xl border border-line bg-surface p-5 sm:p-6">
            <p className="text-content-secondary" role="status">
              {status === 'error'
                ? 'We couldn’t load the team profiles. Refresh the page or contact the academy.'
                : 'Team profiles are being updated. Contact the academy to learn more.'}
            </p>
            <Link href="/contact/" className="mt-2 inline-flex min-h-11 items-center font-semibold text-navy-900 underline underline-offset-4 hover:text-navy-700">
              Contact the academy
            </Link>
          </div>
        )}

        {founders.length > 0 && (
          <div className="mt-10">
            <h3 className="mb-5 text-xl font-bold text-navy-950">Leadership</h3>
            <div className="space-y-6">
              {founders.map((member) => (
                <article key={member.id} className="grid items-start gap-6 rounded-2xl border border-line bg-surface p-5 md:grid-cols-[minmax(0,1fr)_2fr] md:gap-10 md:p-8">
                  <TeamPortrait src={member.image || undefined} name={member.name} role={member.role_title} variant="lead" />
                  <div className="min-w-0 break-words">
                    <h4 className="text-2xl font-bold text-navy-950">{member.name}</h4>
                    <p className="mt-1 text-sm font-semibold text-navy-700">{member.role_title}</p>
                    {member.quote && <blockquote className="mt-5 border-s-2 border-gold-brand ps-4 text-lg leading-relaxed text-navy-900">{member.quote}</blockquote>}
                    {member.bio && <MemberBio member={member} />}
                    <MemberLinks member={member} />
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        {teammates.length > 0 && (
          <div className="mt-10">
            <h3 className="mb-5 text-xl font-bold text-navy-950">Tutors and academy staff</h3>
            <div className="grid items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {teammates.map((member) => (
                <article key={member.id} className="min-w-0 break-words rounded-2xl border border-line bg-surface p-5 sm:p-6">
                  <TeamPortrait src={member.image || undefined} name={member.name} role={member.role_title} />
                  <h4 className="mt-4 text-lg font-bold text-navy-950">{member.name}</h4>
                  <p className="mt-1 text-sm font-semibold text-navy-700">{member.role_title}</p>
                  {member.quote && <blockquote className="mt-4 border-s-2 border-gold-brand ps-3 text-sm leading-relaxed text-navy-900">{member.quote}</blockquote>}
                  {member.bio && <MemberBio member={member} />}
                  <MemberLinks member={member} />
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
