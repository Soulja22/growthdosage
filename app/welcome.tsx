'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BookOpen, BookCheck, Bookmark, CalendarDays, Check, ShieldCheck, X } from 'lucide-react';
import styles from './welcome.module.css';

type WelcomeProps = { googleReady: boolean; authError?: string };

const authMessages: Record<string, string> = {
  not_configured: 'Google sign-in is being connected. Please check back soon to begin your journey.',
  invalid_state: 'This sign-in link expired. Please try signing in with Google again.',
  cancelled: 'Google sign-in was cancelled. You can try again whenever you are ready.',
  failed: 'Google sign-in could not be completed. Please try again.',
  unavailable: 'Sign-in is temporarily unavailable. Please try again shortly.',
  expired: 'Your session has ended. Sign in with Google to continue your journey.',
  session_expired: 'Your session has ended. Sign in with Google to continue your journey.',
};

export default function Welcome({ googleReady, authError }: WelcomeProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  const isSignIn = mode === 'signin';
  const noticeText = authError && Object.hasOwn(authMessages, authError)
    ? authMessages[authError]
    : authMessages.failed;
  const notice = authError && dismissedNotice !== authError
    ? noticeText
    : null;
  const googleLabel = isSignIn ? 'Sign in with Google' : 'Sign up with Google';

  const dismissNotice = () => {
    setDismissedNotice(authError ?? null);
    const url = new URL(window.location.href);
    url.searchParams.delete('auth_error');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  };

  return <div className={styles.page}>
    <a className="skip-link" href="#welcome-content">Skip to welcome</a>
    <header className={styles.header}>
      <Link className={styles.brand} href="/" aria-label="growthdosage home">
        <span className={styles.brandIcon}><BookOpen size={23} strokeWidth={1.7} aria-hidden="true"/></span>
        <span>growthdosage<small>READ. TICK. TRACK. CONTINUE.</small></span>
      </Link>
    </header>

    <main className={styles.main} id="welcome-content">
      <section className={styles.intro} aria-labelledby="welcome-title">
        <p className={styles.eyebrow}>YOUR DAILY DOSE OF SCRIPTURE</p>
        <h1 id="welcome-title">One chapter closer.</h1>
        <p className={styles.purpose}>Build a steady Bible-reading habit with a guided 360-day plan. Track each chapter and pick up exactly where you left off.</p>
      </section>

      <section className={styles.accessCard} aria-labelledby="access-title">
        <div className={styles.modeSelector} role="group" aria-label="Choose how to continue">
          <button type="button" className={styles.modeButton} aria-pressed={isSignIn} onClick={() => setMode('signin')}>Sign in</button>
          <button type="button" className={styles.modeButton} aria-pressed={!isSignIn} onClick={() => setMode('signup')}>Create account</button>
        </div>

        {notice && <div className={styles.notice} role="alert">
          <p>{notice}</p>
          <button type="button" onClick={dismissNotice} aria-label="Dismiss sign-in notice"><X size={18} aria-hidden="true"/></button>
        </div>}

        <div className={styles.accessCopy} aria-live="polite" aria-atomic="true">
          <h2 id="access-title">{isSignIn ? 'Welcome back.' : 'Begin your journey.'}</h2>
          <p>{isSignIn ? 'Sign in to continue your reading journey.' : 'Create your account and make room to grow.'}</p>
        </div>

        {googleReady ? <a className={styles.googleButton} href="/auth/google" target="_top">
          <Image src="/google-g.png" alt="" width={20} height={20} unoptimized aria-hidden="true"/>
          <span>{googleLabel}</span>
        </a> : <button type="button" className={styles.googleButton} disabled aria-describedby="google-setup-note">
          <Image src="/google-g.png" alt="" width={20} height={20} unoptimized aria-hidden="true"/>
          <span>{googleLabel}</span>
        </button>}

        {!googleReady && <p className={styles.configurationNote} id="google-setup-note">Google sign-in is being connected. Please check back soon.</p>}

        <p className={styles.accountNote}><ShieldCheck size={16} aria-hidden="true"/><span>Your reading progress stays with your account.</span></p>
        <div className={styles.rememberedNote}><Check size={14} aria-hidden="true"/><span>Your sign-in is remembered on this device.</span></div>
      </section>

      <section className={styles.benefits} aria-label="A little each day, a journey for life">
        <article className={styles.benefit}>
          <span className={styles.benefitIcon}><CalendarDays size={21} strokeWidth={1.7} aria-hidden="true"/></span>
          <h2>A guided daily plan</h2>
          <p>Four Old Testament chapters and one New Testament chapter each day.</p>
        </article>
        <article className={styles.benefit}>
          <span className={styles.benefitIcon}><BookCheck size={21} strokeWidth={1.7} aria-hidden="true"/></span>
          <h2>Progress you can see</h2>
          <p>Tick off each reading and see your journey grow, one chapter at a time.</p>
        </article>
        <article className={styles.benefit}>
          <span className={styles.benefitIcon}><Bookmark size={21} strokeWidth={1.7} aria-hidden="true"/></span>
          <h2>A place to return to</h2>
          <p>Open your next unfinished reading and continue at your own pace.</p>
        </article>
      </section>
    </main>

    <footer className={styles.footer}>growthdosage · Read. Tick. Track. Continue.</footer>
  </div>;
}
