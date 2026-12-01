'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { SITE, SOCIAL_LINKS } from '@/lib/site-config';
import { getAcademyProfile, type AcademyProfile } from '@/lib/website-api';
import { SocialIcon } from '@/components/ui/SocialIcon';
import TeamDirectory from '@/components/website/TeamDirectory';

export default function AboutPage() {
  const [profile, setProfile] = useState<AcademyProfile | null>(null);
  useEffect(() => {
    let active = true;
    getAcademyProfile()
      .then((data) => { if (active) setProfile(data); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const socials = [
    profile?.linkedin_url && { label: 'LinkedIn', href: profile.linkedin_url, icon: 'linkedin' },
    profile?.instagram_url && { label: 'Instagram', href: profile.instagram_url, icon: 'instagram' },
    profile?.facebook_url && { label: 'Facebook', href: profile.facebook_url, icon: 'facebook' },
  ].filter(Boolean) as { label: string; href: string; icon: string }[];

  return (
    <div>
      <section className="py-20 bg-navy-950">
        <div className="mx-auto max-w-7xl px-6 text-center">
          <span className="inline-block px-4 py-2 rounded-full bg-gold-brand/10 text-gold-brand text-sm font-semibold mb-6">
            Our Story
          </span>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-white mb-6">
            {profile?.hero_title || (
              <>Building Africa&apos;s Next Generation of <span className="text-gold-brand">Tech Innovators</span></>
            )}
          </h1>
          <p className="text-lg text-navy-200 max-w-3xl mx-auto leading-relaxed">
            {profile?.story || 'VaceUp Digital Academy was born from a simple belief: every African deserves access to world-class technology education that leads to real careers.'}
          </p>
          {profile?.tagline && (
            <p className="mt-4 text-base font-semibold text-gold-brand max-w-2xl mx-auto">{profile.tagline}</p>
          )}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
            <Link href="/apply/" className="inline-flex min-h-11 items-center rounded-xl bg-gold-brand px-6 py-3 font-bold text-navy-950 transition-colors hover:bg-gold-hover">
              Join our community
            </Link>
            <a href="#team" className="inline-flex min-h-11 items-center gap-2 font-semibold text-white underline decoration-white/60 underline-offset-4 transition-colors hover:text-gold-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Meet the team <ArrowDown aria-hidden="true" className="size-4" />
            </a>
          </div>
        </div>
      </section>

      <TeamDirectory />

      <section className="py-20 bg-white">
        <div className="mx-auto max-w-7xl px-6 text-center">
          <h2 className="text-3xl font-bold text-navy-950 mb-4">Our Values</h2>
          <p className="text-gray-600 max-w-3xl mx-auto mb-12">Our principles guide everything we do.</p>
          <div className="grid md:grid-cols-3 gap-8">
            <div className="p-6 bg-gray-50 rounded-2xl">
              <h3 className="text-xl font-bold text-navy-950 mb-2">Excellence First</h3>
              <p className="text-gray-600">Highest standards in curriculum design and instruction.</p>
            </div>
            <div className="p-6 bg-gray-50 rounded-2xl">
              <h3 className="text-xl font-bold text-navy-950 mb-2">Community Driven</h3>
              <p className="text-gray-600">Supportive communities where students grow together.</p>
            </div>
            <div className="p-6 bg-gray-50 rounded-2xl">
              <h3 className="text-xl font-bold text-navy-950 mb-2">Continuous Innovation</h3>
              <p className="text-gray-600">Evolving curriculum matching tech pace.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-gold-light py-16" aria-labelledby="kids-academy-heading">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-teal-brand">For young learners</p>
            <h2 id="kids-academy-heading" className="mt-2 text-3xl font-bold text-navy-950">Meet VaceUp Kids Tech Academy</h2>
            <p className="mt-3 leading-7 text-navy-800">A dedicated, parent-friendly space for children and teenagers to learn technology through live projects. It uses the same trusted VaceUp account and learning backend.</p>
          </div>
          <a href={SITE.kidsUrl} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-navy-950 px-5 py-3 font-bold text-white transition-colors hover:bg-navy-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-950">Visit Kids Academy <ArrowUpRight aria-hidden="true" className="size-4" /></a>
        </div>
      </section>

      <section className="py-20 bg-navy-950">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <h2 className="text-3xl font-bold text-white mb-4">Talk to the academy</h2>
          <p className="text-navy-200 mb-8">
            {SITE.address}
            {profile?.founded_year ? ` · teaching since ${profile.founded_year}` : ''}
          </p>
          <div className="flex flex-wrap justify-center gap-4 mb-8">
            <a href={`mailto:${SITE.email}`} className="rounded-xl bg-gold-brand px-6 py-3 font-bold text-navy-950 hover:bg-gold-hover transition-colors">
              {SITE.email}
            </a>
            <a href={SITE.phoneHref} className="rounded-xl border border-navy-700 px-6 py-3 font-bold text-white hover:bg-navy-900 transition-colors">
              {SITE.phone}
            </a>
            <Link href="/contact" className="rounded-xl border border-navy-700 px-6 py-3 font-bold text-white hover:bg-navy-900 transition-colors">
              Send a message
            </Link>
          </div>
          <ul className="flex flex-wrap justify-center gap-4">
            {(socials.length ? socials : SOCIAL_LINKS).map((social) => (
              <li key={social.label}>
                <a href={social.href} target="_blank" rel="noopener noreferrer" aria-label={social.label} className="flex size-11 items-center justify-center rounded-xl bg-navy-900 text-navy-200 hover:text-gold-brand transition-colors">
                  <SocialIcon icon={social.icon} size={20} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
