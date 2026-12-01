'use client';

import { ArrowDown, ArrowRight, CalendarDays } from 'lucide-react';
import Link from 'next/link';
import { formatCohortDate, useAcademyProfile } from '@/lib/use-academy-profile';
import styles from './Hero.module.css';

export function Hero() {
  const nextStart = useAcademyProfile()?.next_cohort_start;
  const cohortDate = formatCohortDate(nextStart);

  return (
    <section className={styles.hero} aria-labelledby="home-hero-title">
      <picture className={styles.photograph} aria-hidden="true">
        <source media="(max-width: 63.99rem)" srcSet="/img/anniversary-classroom-compact.webp" />
        {/* The two local WebP files are pre-sized and art-directed for their respective layouts. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/img/anniversary-classroom.webp" alt="" width={1536} height={1024} fetchPriority="high" />
      </picture>
      <div className={styles.scrim} aria-hidden="true" />

      <div className={styles.layout}>
        <div className={styles.content}>
          <h1 id="home-hero-title" className={styles.title}>
            Build skills.
            <span>Build what’s next.</span>
          </h1>
          <p className={styles.description}>
            Practical tech training, guided by tutors.
          </p>
          <div className={styles.actions}>
            <a href="#courses" className={styles.primary}>
              Explore courses <ArrowRight aria-hidden="true" />
            </a>
            <a href="#how-it-works" className={styles.secondary}>
              How it works <ArrowDown aria-hidden="true" />
            </a>
          </div>
        </div>

        <Link className={styles.admissions} href="/admissions/">
          <span className={styles.calendar}><CalendarDays aria-hidden="true" /></span>
          <span className={styles.admissionsCopy}>
            <span className={styles.admissionsLabel}>{cohortDate ? 'Next cohort' : 'Admissions'}</span>
            {cohortDate && nextStart
              ? <time dateTime={nextStart}>{cohortDate}</time>
              : <span>See upcoming cohorts</span>}
          </span>
          <ArrowRight className={styles.admissionsArrow} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
