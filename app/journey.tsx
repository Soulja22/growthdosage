'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, BookCheck, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CloudCheck, CloudOff, LogOut, ShieldCheck, Bookmark, CircleCheck } from 'lucide-react';
import { PLAN, readingLabel, summarize, type Progress, type RecordValue } from '../lib/plan';

type Pending = { id: number; checked: boolean; revision: number };
type Props = { user: { id: string; name: string } | null; signIn: string; signOut: string; googleReady: boolean };
function GoogleLink({ href, ready, className = '' }: { href: string; ready: boolean; className?: string }) {
  return ready ? <a className={`google-signin ${className}`} href={href} target="_top"><span className="google-letter" aria-hidden="true">G</span>Continue with Google</a> : <button className={`google-signin ${className}`} disabled><span className="google-letter" aria-hidden="true">G</span>Google sign-in coming soon</button>;
}
export default function Journey({ user, signIn, signOut, googleReady }: Props) {
  const [progress, setProgress] = useState<Progress>({});
  const [ready, setReady] = useState(!user);
  const [pending, setPending] = useState<Record<number, Pending>>({});
  const [error, setError] = useState('');
  const [storageWarning, setStorageWarning] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [openDay, setOpenDay] = useState<number | null>(1);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const records = useRef<Progress>({});
  const queue = useRef<Record<number, Pending>>({});
  const syncing = useRef(false);
  const loaded = useRef(false);
  const generation = useRef(0);
  const prefix = `bible-journey:v1:${user?.id}:pending:`;
  const updateRecords = useCallback((value: Progress) => { records.current = value; setProgress(value); }, []);

  const sync = useCallback(async () => {
    if (!user || syncing.current || !loaded.current) return;
    syncing.current = true;
    setBusy(true);
    setError('');
    try {
      for (const item of Object.values(queue.current)) {
        const response = await fetch('/api/progress', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...item, userId: user.id }), signal: AbortSignal.timeout(15000),
        });
        if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Connection interrupted. Your ticks are waiting to sync.');
        const data = await response.json() as { error?: string; userId?: string; value?: RecordValue };
        if (response.status === 409 && data.value) {
          setError(data.error ?? 'The latest saved value has been restored.');
        } else if (!response.ok || data.userId !== user.id) {
          throw new Error(data.error ?? 'Your account changed. Reload to continue.');
        }
        updateRecords({ ...records.current, [item.id]: data.value as RecordValue });
        delete queue.current[item.id];
        try {
          if (localStorage.getItem(prefix + item.id) === JSON.stringify(item)) localStorage.removeItem(prefix + item.id);
        } catch { /* Server saved successfully. */ }
        setPending({ ...queue.current });
        generation.current++;
      }
    } catch (e) {
      setError(e instanceof Error && e.name !== 'TypeError' && e.name !== 'TimeoutError' ? e.message : 'Connection interrupted. Your ticks are waiting to sync.');
    } finally { syncing.current = false; setBusy(false); }
  }, [user, prefix, updateRecords]);

  const refresh = useCallback(async () => {
    if (!user) return;
    if (syncing.current || Object.keys(queue.current).length) { void sync(); return; }
    const start = generation.current;
    try {
      const response = await fetch('/api/progress', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await response.json() as { error?: string; userId?: string; progress: Progress };
      if (!response.ok || data.userId !== user.id) throw new Error(data.error ?? 'Your account changed. Reload to continue.');
      if (start !== generation.current || Object.keys(queue.current).length) return;
      updateRecords(data.progress);
      setError('');
      if (!loaded.current) {
        const restored: Record<number, Pending> = {};
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key?.startsWith(prefix)) continue;
            const item = JSON.parse(localStorage.getItem(key) ?? 'null');
            if (item && Number.isInteger(item.id) && item.id >= 0 && item.id < 1800 && typeof item.checked === 'boolean' && Number.isInteger(item.revision)) restored[item.id] = item;
          }
        } catch { setStorageWarning('Device storage is unavailable. Keep this page open until your changes are saved.'); }
        queue.current = restored;
        setPending(restored);
        const merged = { ...data.progress };
        for (const item of Object.values(restored)) merged[item.id] = item;
        updateRecords(merged);
        const current = summarize(merged).currentDay ?? 360;
        setOpenDay(current); setPage(Math.floor((current - 1) / 15));
        loaded.current = true;
        setReady(true);
        void sync();
      }
    } catch (e) { setError(e instanceof Error && e.name === 'Error' ? e.message : 'Could not load your saved progress. Check your connection and retry.'); }
  }, [user, prefix, updateRecords, sync]);

  useEffect(() => {
    const messages: Record<string,string> = {
      not_configured: 'Google sign-in is being set up. You can browse the reading plan in the meantime.',
      invalid_state: 'This sign-in link expired. Please try signing in with Google again.',
      cancelled: 'Google sign-in was cancelled. You can try again whenever you are ready.',
      failed: 'Google sign-in could not be completed. Please try again.',
      unavailable: 'Sign-in is temporarily unavailable. Please try again shortly.',
    };
    const url = new URL(window.location.href);
    const code = url.searchParams.get('auth_error');
    if (code) {
      setAuthNotice(messages[code] ?? messages.failed);
      url.searchParams.delete('auth_error');
      window.history.replaceState(null,'',url.pathname + url.search + url.hash);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh(); };
    const interval = setInterval(onFocus, 30000);
    window.addEventListener('online', onFocus);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { clearInterval(interval); window.removeEventListener('online', onFocus); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [refresh]);

  const toggle = (id: number, checked: boolean) => {
    if (!user || !ready || queue.current[id]) return;
    const item = { id, checked, revision: records.current[id]?.revision ?? 0 };
    try { localStorage.setItem(prefix + id, JSON.stringify(item)); }
    catch { setStorageWarning('Device storage is unavailable. Keep this page open until your changes are saved.'); }
    queue.current[id] = item;
    generation.current++;
    setPending({ ...queue.current });
    updateRecords({ ...records.current, [id]: item });
    setError('');
    void sync();
  };

  // Drain ticks added while a previous batch was being saved.
  useEffect(() => { if (!busy && !error && Object.keys(pending).length) void sync(); }, [pending, busy, error, sync]);
  const stats = summarize(progress);
  const pendingCount = Object.keys(pending).length;
  const current = stats.currentDay ? PLAN[stats.currentDay - 1] : null;
  const jump = () => {
    const day = stats.currentDay ?? 360;
    setFilter('all'); setPage(Math.floor((day - 1) / 15)); setOpenDay(day);
    setTimeout(() => {
      const selectedDay = document.getElementById(`day-${day}`);
      selectedDay?.querySelector<HTMLButtonElement>('.day-summary')?.focus({ preventScroll: true });
      selectedDay?.scrollIntoView({ block: 'center', behavior: 'instant' });
    }, 30);
  };
  const filtered = PLAN.filter(d => {
    const count = d.chapters.filter(c => progress[c.id]?.checked).length;
    return filter === 'all' || (filter === 'unfinished' && count < 5) || (filter === 'completed' && count === 5);
  });
  const pages = Math.max(1, Math.ceil(filtered.length / 15));
  const safePage = Math.min(page, pages - 1);
  const visible = filtered.slice(safePage * 15, safePage * 15 + 15);
  const percent = stats.percent === 100 ? '100' : stats.percent.toFixed(1).replace(/\.0$/, '');
  const unknown = user && !ready;

  return <>
    <a className="skip-link" href="#main-content">Skip to reading journey</a>
    <header className="site-header">
      <div className="header-inner">
        <a className="brand" href="/" aria-label="growthdosage home">
          <span className="brand-icon"><BookOpen size={23} strokeWidth={1.7} aria-hidden="true"/></span>
          <span>growthdosage<small>READ. TICK. TRACK. CONTINUE.</small></span>
        </a>
        <nav className="header-nav" aria-label="Journey navigation">
          <a href="#reading-plan">Reading plan</a>
          <a href="#your-progress">Your progress</a>
        </nav>
        {user ? <div className="account">
          <span title={user.name}>{user.name}</span>
          <form action={signOut} method="post" target="_top">
            <button aria-label="Sign out" title="Sign out"><LogOut size={18}/></button>
          </form>
        </div> : <GoogleLink className="header-google" href={signIn} ready={googleReady}/>}
      </div>
    </header>

    <main id="main-content" tabIndex={-1}>
      <section className="intro">
        <div>
          <p className="eyebrow">A LITTLE EACH DAY. A JOURNEY FOR LIFE.</p>
          <h1>One chapter closer.</h1>
          <p className="subtitle">Your Bible. Your pace. Your progress.</p>
        </div>
        <span className="plan-badge"><BookOpen size={17} aria-hidden="true"/>360-day reading plan</span>
      </section>

      {authNotice && <div className="notice" role="alert">
        <span>{authNotice}</span>
        <button onClick={() => setAuthNotice('')}>Dismiss</button>
      </div>}
      {(error || storageWarning) && <div className="notice" role="alert">
        <CloudOff size={20} aria-hidden="true"/>
        <span>{error || storageWarning}</span>
        <button onClick={() => { setError(''); void (pendingCount ? sync() : refresh()); }} disabled={busy}>Retry</button>
        {user && <a href={signIn} target="_top">Sign in again</a>}
      </div>}

      <div className="journey-overview">
        <section className="continue-card" aria-label="Continue reading">
          <div className="continue-heading">
            <span className="bookmark"><Bookmark size={22} strokeWidth={1.7} aria-hidden="true"/></span>
            <p className="eyebrow">{stats.currentDay ? 'PICK UP WHERE YOU LEFT OFF' : 'ALL 360 DAYS COMPLETED'}</p>
          </div>
          <div className="continue-copy">
            <h2>{unknown ? 'Finding your place…' : current ? `Day ${current.day}` : 'You finished your journey.'}</h2>
            <p>{unknown ? 'Your saved reading record is on its way.' : current ? <>
              {readingLabel(current.chapters.slice(0,4))}
              <span className="reading-separator">·</span>
              {readingLabel(current.chapters.slice(4))}
            </> : '1,800 readings. All 66 books. Well done.'}</p>
          </div>
          <button className="primary" onClick={jump} disabled={Boolean(unknown)}>
            <BookOpen size={18} aria-hidden="true"/>
            {stats.currentDay ? 'Continue reading' : 'View completed days'}
          </button>
        </section>

        <section className="progress-card" id="your-progress" tabIndex={-1} aria-label="Reading progress" aria-busy={Boolean(unknown)}>
          <div className="progress-top">
            <h2>Your journey so far</h2>
            <span className={`save-state ${pendingCount || error ? 'waiting' : ''}`} role="status">
              {user ? <>
                {error ? <CloudOff size={15} aria-hidden="true"/> : <CloudCheck size={15} aria-hidden="true"/>}
                {unknown ? 'Loading progress…' : pendingCount ? `${pendingCount} ${pendingCount === 1 ? 'change' : 'changes'} ${busy ? 'saving…' : 'waiting to sync'}` : error ? 'Sync unavailable' : 'All changes saved'}
              </> : 'A fresh beginning'}
            </span>
          </div>
          <div className="progress-body">
            <div className="overall">
              <div
                className="ring"
                role="progressbar"
                aria-label="Reading plan completed"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={unknown ? undefined : stats.percent}
                aria-valuetext={unknown ? 'Loading progress' : `${percent}% of reading plan completed`}
                style={{ '--percent': `${stats.percent}%` } as React.CSSProperties}
              >
                <div><strong>{unknown ? '—' : `${percent}%`}</strong><span>complete</span></div>
              </div>
              <div className="overall-copy">
                <strong>{unknown ? 'Loading your journey' : stats.completed === 1800 ? 'Journey completed' : stats.completed ? 'Keep going' : 'Every chapter counts'}</strong>
                <span>{unknown ? 'Retrieving saved progress' : `${stats.unique.toLocaleString()} of 1,189 unique chapters read`}</span>
              </div>
            </div>
            <div className="stat">
              <span className="stat-label"><BookCheck size={17} aria-hidden="true"/>Chapters completed</span>
              <strong>{unknown ? '—' : stats.completed.toLocaleString()}<small> / 1,800</small></strong>
            </div>
            <div className="stat">
              <span className="stat-label"><CalendarDays size={17} aria-hidden="true"/>Reading days completed</span>
              <strong>{unknown ? '—' : stats.completedDays}<small> / 360</small></strong>
            </div>
            <div className="stat">
              <span className="stat-label"><BookOpen size={17} aria-hidden="true"/>Chapters remaining</span>
              <strong>{unknown ? '—' : stats.remaining.toLocaleString()}</strong>
            </div>
          </div>
          <div className="progress-bottom">
            <span>4 Old Testament + 1 New Testament chapter each day</span>
            <span className="plan-note">Includes repeat readings</span>
          </div>
        </section>
      </div>

      {!user && <div className="welcome">
        <div>
          <ShieldCheck size={23} aria-hidden="true"/>
          <span><strong>Make this journey yours.</strong>
            {googleReady ? 'Use your Google account to save your progress across devices.' : 'Google sign-in is being set up. The reading plan is ready to browse.'}
          </span>
        </div>
        <GoogleLink href={signIn} ready={googleReady}/>
      </div>}

      <section className="tracker" id="reading-plan" tabIndex={-1} aria-label="360-day reading tracker">
        <div className="tracker-heading">
          <div><h2>Your reading plan</h2><p>Open a day. Tick each chapter as you read.</p></div>
        </div>
        <div className="tracker-toolbar">
          <div className="filters" aria-label="Filter reading days">
            {[['all','All days'],['unfinished','Unfinished'],['completed','Completed']].map(([value,label]) =>
              <button key={value} aria-pressed={filter === value} className={filter === value ? 'active' : ''} onClick={() => {setFilter(value);setPage(0);}}>
                {label}
              </button>
            )}
          </div>
          <div className="plan-navigation">
            <span className="tracker-count">{filtered.length} days</span>
            <label className="range-picker">
              <span className="sr-only">Jump to reading days</span>
              <select value={safePage} disabled={!filtered.length} onChange={e => { setPage(Number(e.target.value)); setOpenDay(null); }}>
                {!filtered.length ? <option value={0}>No reading days</option> : Array.from({length: pages}, (_, i) =>
                  <option key={i} value={i}>Days {filtered[i*15]?.day ?? 1}–{filtered[Math.min(i*15+14, filtered.length-1)]?.day ?? 360}</option>
                )}
              </select>
              <ChevronDown size={16} aria-hidden="true"/>
            </label>
          </div>
        </div>

        <div className="table-head" aria-hidden="true">
          <span>READING DAY</span><span>OLD TESTAMENT</span><span>NEW TESTAMENT</span><span>PROGRESS</span><span/>
        </div>
        <div className="days">
          {visible.map(day => {
            const count = day.chapters.filter(c => progress[c.id]?.checked).length;
            const completed = count === 5;
            const expanded = openDay === day.day;
            const isCurrent = stats.currentDay === day.day;
            return <article className={`day ${expanded ? 'expanded' : ''} ${completed ? 'completed' : ''} ${isCurrent ? 'current' : ''}`} id={`day-${day.day}`} key={day.day}>
              <button
                className="day-summary"
                aria-expanded={expanded}
                aria-current={isCurrent ? 'step' : undefined}
                aria-controls={`chapters-${day.day}`}
                onClick={() => setOpenDay(expanded ? null : day.day)}
              >
                <span className="day-name">
                  <span className={`day-symbol ${completed ? 'done' : ''}`} aria-hidden="true">
                    {completed ? <Check size={17}/> : String(day.day).padStart(2,'0')}
                  </span>
                  <span className="day-label"><strong>Day {day.day}</strong>{isCurrent && <span className="current-label">Your place</span>}</span>
                </span>
                <span className="reading-title"><span className="sr-only">Old Testament: </span>{readingLabel(day.chapters.slice(0,4))}</span>
                <span className="reading-title nt-title"><span className="sr-only">New Testament: </span>{readingLabel(day.chapters.slice(4))}</span>
                <span className={`day-status ${completed ? 'done' : count ? 'started' : ''}`}>
                  {completed ? <><Check size={14} aria-hidden="true"/>Completed</> : <>
                    <span className="mini-dots" aria-hidden="true">{[0,1,2,3,4].map(i => <i key={i} className={i<count?'filled':''}/>)}</span>
                    <span>{count} / 5<span className="sr-only"> chapters completed</span></span>
                  </>}
                </span>
                <ChevronDown className="day-chevron" size={18} aria-hidden="true"/>
              </button>

              {expanded && <div className="chapter-panel" id={`chapters-${day.day}`}>
                <div className="chapter-groups">
                  {(['OT','NT'] as const).map(testament => <fieldset key={testament}>
                    <legend>{testament === 'OT' ? 'Old Testament' : 'New Testament'}<span>{testament === 'OT' ? '4 chapters' : '1 chapter'}</span></legend>
                    <div className="chapter-options">
                      {day.chapters.filter(c => c.testament === testament).map(c =>
                        <label key={c.id} className={`chapter ${progress[c.id]?.checked ? 'checked' : ''} ${!user ? 'locked' : ''}`}>
                          <input
                            type="checkbox"
                            aria-label={`Day ${day.day}, ${c.book} chapter ${c.chapter}${c.pass > 1 ? ', repeat reading' : ''}`}
                            checked={Boolean(progress[c.id]?.checked)}
                            disabled={!user || !ready || Boolean(pending[c.id])}
                            onChange={e => toggle(c.id,e.target.checked)}
                          />
                          <span>{c.book} {c.chapter}{c.pass > 1 && <small>Repeat reading</small>}</span>
                        </label>
                      )}
                    </div>
                  </fieldset>)}
                </div>
                <div className="day-foot">
                  {!user ? googleReady ?
                    <a href={signIn} target="_top">Sign in with Google to start tracking</a> :
                    <span>Tracking will be available when Google sign-in is connected.</span> :
                    completed ? <span className="completed-note"><CircleCheck size={16} aria-hidden="true"/>Day complete{day.chapters.some(c => pending[c.id]) ? ' · Saving…' : ' · Saved to your journey'}</span> :
                    <span>Tick all five chapters to complete this day.</span>}
                  {completed && user && <button className="next-reading" onClick={jump}>Continue journey</button>}
                </div>
              </div>}
            </article>;
          })}
          {!visible.length && <div className="empty">
            <BookOpen size={30} aria-hidden="true"/>
            <h3>{filter === 'completed' ? 'Your first completed day is ahead.' : 'Every day is complete.'}</h3>
            <p>{filter === 'completed' ? 'Tick all five chapters in a day to see it here.' : 'You have finished all 360 reading days.'}</p>
            <button onClick={() => {setFilter('all');setPage(0);}}>View all days</button>
          </div>}
        </div>

        <div className="pagination">
          <span>{visible.length ? `Days ${visible[0].day}–${visible.at(-1)!.day}` : 'No days'}<span className="pagination-total"> · {filter === 'all' ? '360' : filtered.length} total</span></span>
          <div>
            <button aria-label="Previous days" disabled={safePage === 0} onClick={() => {setPage(safePage-1);setOpenDay(null);}}>
              <ChevronLeft size={17} aria-hidden="true"/><span>Previous</span>
            </button>
            <button aria-label="Next days" disabled={safePage === pages-1} onClick={() => {setPage(safePage+1);setOpenDay(null);}}>
              <span>Next</span><ChevronRight size={17} aria-hidden="true"/>
            </button>
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <span><BookOpen size={16} aria-hidden="true"/>Read. Tick. Track. Continue.</span>
        <span>66 books · 1,189 unique chapters · 360 days</span>
        <details>
          <summary>About this reading plan</summary>
          <p>Read four Old Testament chapters and one New Testament chapter each day. Each testament restarts after its final chapter, so this plan includes 1,800 reading assignments and covers every one of the Bible’s 1,189 unique chapters. Repeat readings have separate checkboxes. Your reading day advances only when you complete its chapters.</p>
        </details>
      </footer>
    </main>
  </>;
}
