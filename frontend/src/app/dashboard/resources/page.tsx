'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { StudentLibrary } from '@/components/resources/Library';

function LibraryRoute() {
  const course = useSearchParams().get('course') || undefined;
  return <StudentLibrary key={course || 'all'} course={course} />;
}

export default function DashboardResources() {
  return <Suspense fallback={<p role="status">Loading resources…</p>}><LibraryRoute /></Suspense>;
}
