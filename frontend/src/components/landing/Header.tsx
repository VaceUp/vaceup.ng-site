'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SITE, SOCIAL_LINKS } from '@/lib/site-config';
import { SocialIcon } from '@/components/ui/SocialIcon';
import { LordIconComponent, LordIcons } from '@/components/ui/LordIcon';

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/courses', label: 'Courses' },
  { href: '/resources/', label: 'Resources' },
  { href: '/admissions', label: 'Admissions' },
  { href: SITE.kidsUrl, label: 'Kids Academy', external: true },
  { href: '/about', label: 'About' },
  { href: '/events', label: 'Events' },
  { href: '/challenge', label: 'Challenge' },
  { href: '/blog', label: 'Blog' },
  { href: '/contact', label: 'Contact' },
];

export const Header = () => {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstMenuLink = useRef<HTMLAnchorElement>(null);

  // Auto-close the mobile menu whenever the route changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  // Prevent body scroll while the mobile menu is open
  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileMenuOpen]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsMobileMenuOpen(false);
    if (restoreFocus) toggleRef.current?.focus();
  }, []);

  // Escape closes the menu; Tab stays inside the open panel.
  const onMenuKeys = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    }
  };

  useEffect(() => {
    if (isMobileMenuOpen) firstMenuLink.current?.focus();
  }, [isMobileMenuOpen]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)');
    const dismissOnDesktop = () => {
      if (desktop.matches) closeMenu();
    };
    desktop.addEventListener('change', dismissOnDesktop);
    return () => desktop.removeEventListener('change', dismissOnDesktop);
  }, [closeMenu]);

  const isActive = (href: string) => {
    const route = href.replace(/\/$/, '');
    return href === '/' ? pathname === '/' : pathname === route || pathname.startsWith(`${route}/`);
  };

  return (
    <header className="sticky top-0 z-40 w-full">
      {/* Top information bar (PRD §1) */}
      <div className="hidden md:block bg-navy-950 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-2 text-xs">
          <div className="flex items-center gap-5">
            <a href={SITE.phoneHref} className="flex items-center gap-1.5 hover:text-gold-brand transition-colors">
              <i className="bi bi-telephone" aria-hidden="true" />
              {SITE.phone}
            </a>
            <a href={`mailto:${SITE.email}`} className="flex items-center gap-1.5 hover:text-gold-brand transition-colors">
              <i className="bi bi-envelope" aria-hidden="true" />
              {SITE.email}
            </a>
            <a
              href={SITE.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 hover:text-gold-brand transition-colors"
            >
              <i className="bi bi-whatsapp" aria-hidden="true" />
              Chat with us
            </a>
          </div>
          <div className="flex items-center gap-3">
            {SOCIAL_LINKS.filter((s) => s.icon !== 'whatsapp').map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={s.label}
                className="text-white/80 hover:text-gold-brand transition-colors"
              >
                <SocialIcon icon={s.icon} size={14} />
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* Main navigation. Solid background on purpose: backdrop-filter on a
          sticky bar is what made the nav visibly detach and "jump" mid-scroll
          on mobile; an opaque bar scrolls cleanly on cheap devices. */}
      <div className="w-full border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-2.5 sm:px-6 sm:py-3">
          {/* Brand Logo */}
          <Link href="/" aria-label="VaceUp home">
            <img src="/logo.webp" alt="VaceUp Digital Academy" className="h-9 w-9 object-contain" />
          </Link>

          {/* Desktop Navigation */}
          <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-3 xl:gap-6 text-sm font-semibold text-gray-700">
            {NAV_LINKS.map((link) => link.external ? (
              <a key={link.label} href={link.href} className="inline-flex min-h-9 items-center transition-colors whitespace-nowrap hover:text-navy-700">{link.label}</a>
            ) : (
              <Link key={link.label} href={link.href} aria-current={isActive(link.href) ? 'page' : undefined} className={`inline-flex min-h-9 items-center transition-colors whitespace-nowrap ${isActive(link.href) ? 'text-navy-950 underline decoration-gold-brand decoration-2 underline-offset-4' : 'hover:text-navy-700'}`}>
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Action Buttons */}
          <div className="hidden lg:flex items-center gap-3 whitespace-nowrap">
            <Link
              href="/login/"
              className="rounded-lg bg-gray-100 px-5 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200 transition-colors"
            >
              Sign In
            </Link>
            <Link
              href="/apply"
              className="rounded-lg bg-gold-brand px-5 py-2 text-sm font-bold text-navy-950 shadow-md transition-all active:scale-95"
            >
              <LordIconComponent
                src={LordIcons.arrowRight}
                trigger="hover"
                colors="primary:#00088A,secondary:#FFC72C"
                size={18}
                className="mr-2"
              />
              Enroll Now
            </Link>
          </div>

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            ref={toggleRef}
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-menu"
            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden -mr-1.5 grid h-11 w-11 place-items-center rounded-lg text-gray-700 hover:bg-gray-100 hover:text-navy-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-950 transition-colors"
          >
            <i className={cnMenuIcon(isMobileMenuOpen)} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mobile Menu — auto-closes on navigation, Escape, or link activation */}
      {isMobileMenuOpen && (
        <div
          id="mobile-menu"
          className="lg:hidden border-t border-gray-200 bg-white shadow-lg motion-safe:animate-slide-down max-h-[calc(100dvh-64px)] overflow-y-auto"
        >
          <nav aria-label="Mobile navigation" className="flex flex-col px-6 py-4" onKeyDown={onMenuKeys}>
            {NAV_LINKS.map((link, index) => link.external ? (
              <a key={link.label} href={link.href} ref={index === 0 ? firstMenuLink : undefined} onClick={() => closeMenu()} className="py-3 border-b border-gray-50 font-semibold transition-colors text-gray-700 hover:text-navy-700">{link.label}</a>
            ) : (
              <Link key={link.label} href={link.href} ref={index === 0 ? firstMenuLink : undefined} onClick={() => closeMenu()} aria-current={isActive(link.href) ? 'page' : undefined} className={`py-3 border-b border-gray-50 font-semibold transition-colors ${isActive(link.href) ? 'text-navy-950 underline decoration-gold-brand decoration-2 underline-offset-4' : 'text-gray-700 hover:text-navy-700'}`}>
                {link.label}
              </Link>
            ))}
            <div className="flex flex-col gap-3 pt-4 pb-2">
              <Link
                href="/login/"
                onClick={() => closeMenu()}
                className="rounded-lg bg-gray-100 px-5 py-3 text-sm font-semibold text-gray-700 text-center"
              >
                Sign In
              </Link>
              <Link
                href="/apply"
                onClick={() => closeMenu()}
                className="rounded-lg bg-gold-brand px-5 py-3 text-sm font-bold text-navy-950 text-center shadow-md active:scale-95 transition-transform"
              >
                Enroll Now
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
};

function cnMenuIcon(open: boolean): string {
  return open ? 'bi bi-x-lg text-xl' : 'bi bi-list text-2xl';
}

export default Header;
