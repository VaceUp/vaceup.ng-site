import { Suspense } from 'react';
import { StudentAdmissionCourse } from '@/components/Dashboard/StudentAdmissions';

export default function CoursePage() {
  return <Suspense fallback={<p role="status">Loading course...</p>}><StudentAdmissionCourse /></Suspense>;
}
