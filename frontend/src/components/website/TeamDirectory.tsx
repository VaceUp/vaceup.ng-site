'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getPublishedTeam, type TeamMember } from '@/lib/website-api';
import { TeamPortrait } from './TeamPortrait';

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
                    {member.bio && <p className="mt-5 whitespace-pre-line leading-relaxed text-content-secondary">{member.bio}</p>}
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
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {teammates.map((member) => (
                <article key={member.id} className="min-w-0 break-words rounded-2xl border border-line bg-surface p-5 sm:p-6">
                  <TeamPortrait src={member.image || undefined} name={member.name} role={member.role_title} />
                  <h4 className="mt-4 text-lg font-bold text-navy-950">{member.name}</h4>
                  <p className="mt-1 text-sm font-semibold text-navy-700">{member.role_title}</p>
                  {member.quote && <blockquote className="mt-4 border-s-2 border-gold-brand ps-3 text-sm leading-relaxed text-navy-900">{member.quote}</blockquote>}
                  {member.bio && <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-content-secondary">{member.bio}</p>}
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
