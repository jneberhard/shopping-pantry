'use client';

import { useEffect, useState } from 'react';
import styles from './join.module.css';

const inviteStorage = 'stock-simmer-invite';
const validToken = (token: string) => /^[a-zA-Z0-9_-]{43}$/.test(token);

type Account = { id: string; email: string };

export default function InvitePanel() {
  const [token, setToken] = useState('');
  const [account, setAccount] = useState<Account | null>(null);
  const [signInUrl, setSignInUrl] = useState('/login?next=join');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const fragment = location.hash.slice(1);
    let invite = fragment;
    try {
      if (fragment) {
        if (validToken(fragment)) sessionStorage.setItem(inviteStorage, fragment);
        else sessionStorage.removeItem(inviteStorage);
      } else {
        invite = sessionStorage.getItem(inviteStorage) ?? '';
      }
    } catch {
      // The current tab can still accept directly if browser storage is disabled.
      if (validToken(invite)) setSignInUrl('/login?next=join#' + invite);
    }
    if (fragment) history.replaceState(null, '', '/join');
    if (!validToken(invite)) {
      setError('This invitation link is incomplete. Ask the kitchen owner for a new link.');
      setLoading(false);
      return;
    }

    setToken(invite);
    fetch('/api/auth/get-session', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const session = await response.json();
        if (!controller.signal.aborted) setAccount(session?.user ?? null);
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not check your account. Reload this page to try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    return () => controller.abort();
  }, []);

  async function accept() {
    if (!account || !token || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/kitchens', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Kitchen-Account': account.id },
        body: JSON.stringify({ action: 'join', token }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401 || response.status === 412) {
          setAccount(null);
          return;
        }
        setError(result.error === 'OWN_INVITE'
          ? 'This is your own invitation. Send it to the person you want to invite.'
          : response.status === 404
            ? 'This invitation expired, was canceled, or has already been used. Ask the kitchen owner for a new link.'
            : 'Could not join this kitchen. Try again shortly.');
        return;
      }
      if (typeof result.kitchenId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(result.kitchenId)) throw new Error();
      try { sessionStorage.removeItem(inviteStorage); } catch {}
      location.assign('/?kitchen=' + encodeURIComponent(result.kitchenId));
    } catch {
      setError('Could not connect. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.card}>
      <h1>Join a kitchen</h1>
      <p>Share the same pantry, meal plan, and grocery list while using your own Stock &amp; Simmer account.</p>
      {loading && <p role="status">Checking your invitation…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && token && (
        account
          ? <><p>Joining as <strong>{account.email}</strong>.</p><button className="button primary" type="button" disabled={busy} onClick={accept}>{busy ? 'Joining…' : 'Accept invitation'}</button></>
          : <a className="button primary" href={signInUrl}>Sign in or create an account</a>
      )}
    </section>
  );
}
