'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Header } from '@/components/landing/Header';
import { Footer } from '@/components/landing/Footer';
import { isAppPage } from '@/lib/app-routes';

/**
 * Shows the marketing Header/Footer on site pages, and hides them on
 * app pages (dashboard, messaging, editor tools) where each page provides
 * its own full-height chrome.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [mobilePortal, setMobilePortal] = useState(false);
  const appPage = isAppPage(pathname);

  useEffect(() => {
    const queryMobile = new URLSearchParams(window.location.search).get('mobile') === '1';
    let enabled = queryMobile;
    try {
      enabled = enabled || window.localStorage.getItem('vaceup:mobile-portal') === '1';
      if (queryMobile) window.localStorage.setItem('vaceup:mobile-portal', '1');
    } catch {
      // The portal still works when storage is unavailable.
    }
    setMobilePortal(enabled);
    if (enabled && (pathname === '/' || pathname === '/index.html')) {
      router.replace('/login/?mobile=1');
    }
  }, [pathname, router]);

  if (mobilePortal && (pathname === '/' || pathname === '/index.html')) {
    return <main className="grid min-h-screen place-items-center bg-surface-subtle p-6" aria-busy="true">Opening sign in…</main>;
  }

  if (appPage) {
    return <>{children}</>;
  }

  return (
    <>
      <Header />
      <main className="min-h-screen">{children}</main>
      <Footer />
    </>
  );
}

export default AppShell;
