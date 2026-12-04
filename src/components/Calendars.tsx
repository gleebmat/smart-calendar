/**
 * "Calendars": what is connected to SMAC, and adding more.
 *
 * Two ways for Google, Outlook and Apple:
 *  - Sign in (Apple: Apple ID + app-specific password). Google and Microsoft also keep SMAC's own
 *    calendar in the account's hidden app storage, so every device that signs in shows it.
 *  - Paste the calendar's secret link: read-only, no account needed.
 */
import { useEffect, useState } from 'react';
import type { AccountsState, AccountStatus, CopyProvider, Provider } from '../lib/accounts';
import {
  accountStatus, connect, disconnect, loadAccounts, PROVIDER_NAMES, setAccountClient, setHolder, syncAccounts, updateRemoteCalendar,
} from '../lib/accounts';
import type { ColorKey } from '../lib/model';
import { COLOR_KEYS, COLORS } from '../lib/model';
import { isTauri } from '../lib/platform';
import type { Subscription } from '../lib/subscriptions';
import { addSubscription, loadSubscriptions, removeSubscription, syncAll, updateSubscription } from '../lib/subscriptions';
import type { IconName } from './Icon';
import { Icon } from './Icon';

const PROVIDERS: { id: Provider; icon: IconName; title: string; signIn: string }[] = [
  { id: 'google', icon: 'google', title: 'Google Calendar', signIn: 'Sign in with Google' },
  { id: 'microsoft', icon: 'microsoft', title: 'Outlook', signIn: 'Sign in with Microsoft' },
  { id: 'apple', icon: 'apple', title: 'Apple iCloud', signIn: 'Connect iCloud' },
];

type Adding = { provider: Provider; how: 'signin' | 'link' } | null;

export function Calendars({ onClose, onToast }: { onClose: () => void; onToast: (s: string) => void }) {
  const [accounts, setAccounts] = useState<AccountsState>(loadAccounts);
  const [subs, setSubs] = useState<Subscription[]>(loadSubscriptions);
  const [status, setStatus] = useState<Partial<Record<Provider, AccountStatus>>>({});
  const [adding, setAdding] = useState<Adding>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = () => {
    for (const p of PROVIDERS) void accountStatus(p.id).then((s) => setStatus((old) => ({ ...old, [p.id]: s })));
  };
  useEffect(() => {
    refreshStatus();
    const a = () => setAccounts(loadAccounts());
    const s = () => setSubs(loadSubscriptions());
    window.addEventListener('smac:accounts', a);
    window.addEventListener('smac:subscriptions', s);
    return () => {
      window.removeEventListener('smac:accounts', a);
      window.removeEventListener('smac:subscriptions', s);
    };
  }, []);

  async function act(key: string, f: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setError(null);
    try {
      await f();
      if (done) onToast(done);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
      refreshStatus();
    }
  }

  async function syncEverything() {
    setBusy('sync');
    const errors = [...(await syncAccounts({ calendars: true })), ...(await syncAll())];
    setBusy(null);
    onToast(errors[0] ?? 'Everything is up to date');
  }

  const signedIn = (Object.keys(accounts.accounts) as Provider[]).filter((p) => accounts.accounts[p]);
  const copyHolders = signedIn.filter((p): p is CopyProvider => p !== 'apple');
  const nothing = !signedIn.length && !subs.length;

  return (
    <div className="qa cal-dialog" role="dialog" aria-label="Calendars" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="qa-head">
        <span className="qa-dot">
          <Icon name="sync" />
        </span>
        <b>Calendars</b>
        <span className="spacer" />
        <button className="qa-close" onClick={onClose} aria-label="Close">
          <kbd>Esc</kbd>
          <Icon name="close" />
        </button>
      </div>

      <div className="cal-body">
        <div className="cal-sub-row">
          <h3 className="cal-sub">Connected</h3>
          {!nothing && (
            <button className="btn btn-sm" disabled={!!busy} onClick={() => void syncEverything()}>
              <Icon name="sync" /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </button>
          )}
        </div>

        <div className={`conn-home ${accounts.holder ? 'on' : ''}`}>
          <span className="conn-dot" />
          <div>
            <b>Your SMAC calendar</b>
            <small>
              {accounts.holder
                ? `Kept in your ${PROVIDER_NAMES[accounts.holder]} account${accounts.accounts[accounts.holder]?.email ? ` (${accounts.accounts[accounts.holder]!.email})` : ''}, hidden from your other calendars. ${
                    accounts.copy.lastError ? '' : accounts.copy.lastSync ? `Synced ${relativePast(new Date(accounts.copy.lastSync))}.` : 'Syncing…'
                  }`
                : 'On this device only. Sign in with Google or Microsoft to have it on all your devices.'}
            </small>
            {accounts.copy.lastError && accounts.holder && <small className="bad">{accounts.copy.lastError}</small>}
          </div>
          {copyHolders.length > 1 && (
            <div className="seg seg-sm" role="group" aria-label="Keep SMAC's calendar in">
              {copyHolders.map((p) => (
                <button key={p} className={accounts.holder === p ? 'on' : ''} onClick={() => setHolder(p)}>
                  {PROVIDER_NAMES[p]}
                </button>
              ))}
            </div>
          )}
        </div>

        {signedIn.map((p) => {
          const acc = accounts.accounts[p]!;
          const meta = PROVIDERS.find((x) => x.id === p)!;
          return (
            <section key={p} className="conn-card">
              <div className="conn-head">
                <span className={`g-logo logo-${p}`}>
                  <Icon name={meta.icon} />
                </span>
                <div>
                  <b>{meta.title}</b>
                  <small className={acc.lastError ? 'bad' : ''}>
                    {acc.lastError ?? `${acc.email ?? 'Connected'} · ${acc.lastSync ? `updated ${relativePast(new Date(acc.lastSync))}` : 'syncing…'}`}
                  </small>
                </div>
                <span className="chip">{accounts.holder === p ? 'keeps SMAC · shows calendars' : 'shows calendars'}</span>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => void act(`out-${p}`, () => disconnect(p), `Disconnected ${meta.title}`)}>
                  Sign out
                </button>
              </div>
              {acc.calendars.length > 0 && (
                <div className="cal-list">
                  {acc.calendars.map((c) => (
                    <div key={c.id} className={`cal-row g-cal ${c.on ? '' : 'off'}`} style={{ ['--c' as string]: COLORS[c.color] }}>
                      <span className="bar" />
                      <label className="g-toggle">
                        <input type="checkbox" checked={c.on} onChange={(e) => updateRemoteCalendar(p, c.id, { on: e.target.checked })} />
                        <span className="cal-name-text">{c.name}</span>
                        {c.primary && <small>main</small>}
                        {c.on && c.count !== undefined && <small>{c.count}</small>}
                      </label>
                      <Swatches value={c.color} onPick={(k) => updateRemoteCalendar(p, c.id, { color: k })} />
                    </div>
                  ))}
                </div>
              )}
              <p className="g-note">Shown read-only: change these events in {meta.title}. SMAC never writes to them.</p>
            </section>
          );
        })}

        {subs.length > 0 && (
          <div className="cal-list">
            {subs.map((s) => (
              <div key={s.id} className="cal-row" style={{ ['--c' as string]: COLORS[s.color] }}>
                <span className="bar" />
                <div className="cal-info">
                  <input className="cal-name" value={s.name} aria-label="Calendar name" onChange={(e) => updateSubscription(s.id, { name: e.target.value })} />
                  <small className={s.lastError ? 'bad' : ''}>
                    {s.lastError ? s.lastError : `link · read-only · ${s.lastSync ? `${s.count ?? 0} events, updated ${relativePast(new Date(s.lastSync))}` : 'not synced yet'}`}
                  </small>
                </div>
                <Swatches
                  value={s.color}
                  onPick={(k) => {
                    updateSubscription(s.id, { color: k });
                    void syncAll();
                  }}
                />
                <button
                  className="icon-btn"
                  aria-label={`Remove ${s.name}`}
                  title="Remove this calendar from SMAC (nothing changes where it comes from)"
                  onClick={() => void removeSubscription(s.id)}
                >
                  <Icon name="trash" />
                </button>
              </div>
            ))}
          </div>
        )}

        {nothing && <div className="list-empty">Nothing connected yet.</div>}

        <h3 className="cal-sub">Add a calendar</h3>
        <div className="prov-grid">
          {PROVIDERS.map((p) => {
            const acct = accounts.accounts[p.id];
            const on = !!acct && !acct.lastError;
            return (
              <div key={p.id} className={`prov ${adding?.provider === p.id ? 'open' : ''}`}>
                <div className="prov-title">
                  <span className={`g-logo logo-${p.id}`}>
                    <Icon name={p.icon} />
                  </span>
                  <b>{p.title}</b>
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={on || !!busy}
                  onClick={() => {
                    setError(null);
                    if (p.id !== 'apple' && status[p.id]?.configured) {
                      void act(`in-${p.id}`, () => connect(p.id), `Connected to ${p.title}`);
                      setAdding({ provider: p.id, how: 'signin' });
                    } else setAdding(adding?.provider === p.id && adding.how === 'signin' ? null : { provider: p.id, how: 'signin' });
                  }}
                >
                  {on ? 'Signed in' : busy === `in-${p.id}` ? 'Finish in your browser…' : acct ? 'Sign in again' : p.signIn}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setError(null);
                    setAdding(adding?.provider === p.id && adding.how === 'link' ? null : { provider: p.id, how: 'link' });
                  }}
                >
                  <Icon name="link" /> Paste a link
                </button>
              </div>
            );
          })}
        </div>

        {adding?.how === 'link' && <LinkForm provider={adding.provider} onDone={(name) => onToast(`Added ${name}`)} />}
        {adding?.how === 'signin' && adding.provider === 'apple' && !accounts.accounts.apple && (
          <AppleForm busy={busy === 'in-apple'} onSubmit={(email, password) => act('in-apple', () => connect('apple', { email, password }), 'Connected to iCloud').then((ok) => ok && setAdding(null))} />
        )}
        {adding?.how === 'signin' && adding.provider !== 'apple' && status[adding.provider] && !status[adding.provider]!.configured && (
          <ClientForm provider={adding.provider} onSaved={() => refreshStatus()} />
        )}
        {adding?.how === 'signin' && adding.provider !== 'apple' && busy === `in-${adding.provider}` && (
          <div className="cal-note">
            Your browser opened {PROVIDER_NAMES[adding.provider]}'s sign-in page. Choose your account and allow SMAC; then come back here.
          </div>
        )}

        {error && <div className="cal-error">{error}</div>}
        {!isTauri && <div className="cal-note">Accounts and links work in the SMAC app (Windows, macOS, Linux, Android), not in this browser preview.</div>}
      </div>
    </div>
  );
}

function Swatches({ value, onPick }: { value: ColorKey; onPick: (k: ColorKey) => void }) {
  return (
    <div className="swatches small">
      {COLOR_KEYS.filter((k) => k !== 'rose').map((k) => (
        <button key={k} type="button" aria-label={k} className={`swatch ${value === k ? 'on' : ''}`} style={{ ['--c' as string]: COLORS[k] }} onClick={() => onPick(k)} />
      ))}
    </div>
  );
}

const LINK_HELP: Record<Provider, { placeholder: string; steps: string[] }> = {
  google: {
    placeholder: 'https://calendar.google.com/calendar/ical/…/basic.ics',
    steps: [
      'Open Google Calendar on a computer: gear icon → Settings.',
      'On the left under “Settings for my calendars”, click the calendar.',
      'Under “Integrate calendar”, copy “Secret address in iCal format”.',
    ],
  },
  microsoft: {
    placeholder: 'https://outlook.office365.com/owa/calendar/…/calendar.ics',
    steps: [
      'Open Outlook on the web: gear icon → Calendar → Shared calendars.',
      'Under “Publish a calendar”, pick the calendar and “Can view all details”, then Publish.',
      'Copy the ICS link.',
    ],
  },
  apple: {
    placeholder: 'webcal://p…-caldav.icloud.com/published/…',
    steps: [
      'Open the Calendar app on iPhone or Mac (or icloud.com/calendar).',
      'Tap the ⓘ next to the calendar, switch on “Public Calendar”.',
      'Tap “Share Link” and copy it.',
    ],
  },
};

function LinkForm({ provider, onDone }: { provider: Provider; onDone: (name: string) => void }) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const help = LINK_HELP[provider];

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const sub = await addSubscription(url, name);
      setUrl('');
      setName('');
      onDone(sub.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="g-setup">
      <ol className="cal-steps">
        {help.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
        <li>Paste it here. SMAC checks it every 15 minutes (read-only; the provider may take a little while to update it).</li>
      </ol>
      <div className="cal-add">
        <input value={url} placeholder={help.placeholder} spellCheck={false} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url && void add()} />
        <input value={name} placeholder="Name (optional)" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url && void add()} />
        <button className="btn btn-primary" disabled={!url.trim() || busy} onClick={() => void add()}>
          {busy ? 'Checking…' : 'Add'}
        </button>
      </div>
      {error && <div className="cal-error">{error}</div>}
    </div>
  );
}

function AppleForm({ busy, onSubmit }: { busy: boolean; onSubmit: (email: string, password: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <div className="g-setup">
      <p>
        Apple lets other apps into iCloud Calendar only with an <b>app-specific password</b> (not your Apple ID password). It takes a minute:
      </p>
      <ol className="cal-steps">
        <li>
          Open{' '}
          <button className="link-btn" type="button" onClick={() => void openHelp('apple-passwords')}>
            account.apple.com
          </button>{' '}
          and sign in.
        </li>
        <li>Sign-In and Security → App-Specific Passwords → “+”, name it “SMAC”.</li>
        <li>Copy the password (xxxx-xxxx-xxxx-xxxx) and paste it below.</li>
      </ol>
      <form
        className="g-fields"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim() && password.trim()) onSubmit(email, password);
        }}
      >
        <input value={email} type="email" autoComplete="username" placeholder="Apple ID email" spellCheck={false} onChange={(e) => setEmail(e.target.value)} />
        <input value={password} type="password" autoComplete="off" placeholder="App-specific password" spellCheck={false} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn btn-primary" disabled={!email.trim() || !password.trim() || busy}>
          {busy ? 'Checking…' : 'Connect'}
        </button>
      </form>
      <p className="g-note">SMAC keeps the password on this device only and uses it just to read your iCloud calendars. You can revoke it at account.apple.com any time.</p>
    </div>
  );
}

/** Builds without a built-in sign-in: the publisher's (or your own) OAuth client. Rarely needed. */
function ClientForm({ provider, onSaved }: { provider: CopyProvider; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="g-setup">
      <p>
        Sign-in with {PROVIDER_NAMES[provider]} is not set up in this build of SMAC yet. Until it is, add your calendar with <b>Paste a link</b>.
      </p>
      <button className="link-btn" type="button" onClick={() => setOpen((v) => !v)}>
        I publish SMAC / have my own {PROVIDER_NAMES[provider]} client ID
      </button>
      {open && (
        <form
          className="g-fields"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await setAccountClient(provider, id, secret);
              onSaved();
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        >
          <input value={id} placeholder={provider === 'google' ? 'Client ID (…apps.googleusercontent.com)' : 'Application (client) ID'} spellCheck={false} onChange={(e) => setId(e.target.value)} />
          {provider === 'google' ? (
            <input value={secret} placeholder="Client secret" spellCheck={false} onChange={(e) => setSecret(e.target.value)} />
          ) : (
            <span />
          )}
          <button className="btn btn-primary" disabled={!id.trim() || (provider === 'google' && !secret.trim())}>
            Save
          </button>
        </form>
      )}
      {error && <div className="cal-error">{error}</div>}
    </div>
  );
}

async function openHelp(page: 'apple-passwords') {
  if (!isTauri) {
    window.open('https://account.apple.com/account/manage', '_blank', 'noopener');
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_help', { page });
}

function relativePast(d: Date): string {
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
