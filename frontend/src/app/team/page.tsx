import { redirect } from 'next/navigation';

export const metadata = {
  alternates: { canonical: '/about/' },
};

export default function TeamPage() {
  redirect('/about/#team');
}
