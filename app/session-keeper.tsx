'use client';

import { useEffect } from 'react';

// Keep the server-issued HttpOnly cookie alive during normal use. A short
// debounce limits duplicate focus events; the server throttles expiry writes.
export default function SessionKeeper() {
  useEffect(() => {
    let pending: AbortController | undefined;
    let lastCheck = 0;
    let disposed = false;

    const keepSession = async (restored = false) => {
      if (disposed || document.visibilityState !== 'visible') return;
      if (restored) pending?.abort();
      else if (pending || Date.now() - lastCheck < 5000) return;
      lastCheck = Date.now();
      const controller = new AbortController();
      pending = controller;
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch('/auth/session', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        });
        if (!disposed && response.status === 401) window.location.replace('/?auth_error=session_expired');
      } catch {
        // An offline connection or temporary server failure must not erase
        // the reader's account-scoped queue of unsaved chapter ticks.
      } finally {
        window.clearTimeout(timeout);
        if (pending === controller) pending = undefined;
      }
    };

    void keepSession();
    const check = () => { void keepSession(); };
    const onPageShow = (event: PageTransitionEvent) => { void keepSession(event.persisted); };
    const interval = window.setInterval(check, 60 * 60 * 1000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', check);

    return () => {
      disposed = true;
      pending?.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  return null;
}
