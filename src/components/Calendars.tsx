/**
 * "Calendars": what is connected to SMAC, and adding more.
 *
 *  - Google: sign in. SMAC keeps its own calendar in the account's hidden app storage, so every device
 *    that signs in shows it, and adds the Google calendars the user picks. Edits go back to Google.
 *  - Outlook, iCloud (and Google, if preferred): paste the calendar's secret link. The source can't be
 *    changed through it, so edits of its events stay in SMAC (see lib/editing.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { focusFirst } from '../lib/arrowNav';
import { useEscape } from '../lib/escape';
import type { AccountsState, AccountStatus, CopyProvider, Provider } from '../lib/accounts';
import {
  accountStatus, connect, disconnect, loadAccounts, PROVIDER_NAMES, setAccountClient, setHolder, syncAccounts, updateRemoteCalendar,
} from '../lib/accounts';
import { COLORS } from '../lib/model';
import { isTauri } from '../lib/platform';
import type { Subscription } from '../lib/subscriptions';
import { addSubscription, loadSubscriptions, removeSubscription, syncAll, updateSubscription } from '../lib/subscriptions';
import type { IconName } from './Icon';
import { Icon } from './Icon';

/** Sign-in where SMAC has it; Outlook (personal Microsoft accounts) and iCloud connect by link. */
const PROVIDERS: { id: Provider; icon: IconName; title: string; signIn?: string }[] = [
  { id: 'google', icon: 'google', title: 'Google Calendar', signIn: 'Sign in with Google' },
  { id: 'microsoft', icon: 'microsoft', title: 'Outlook' },
  { id: 'apple', icon: 'apple', title: 'Apple iCloud' },
];

type Adding = { provider: Provider; how: 'signin' | 'link' } | null;

export function Calendars({ onClose, onToast }: { onClose: () => void; onToast: (s: string) => void }) {
  const [accounts, setAccounts] = useState<AccountsState>(loadAccounts);
  const [subs, setSubs] = useState<Subscription[]>(loadSubscriptions);
  const [status, setStatus] = useState<Partial<Record<Provider, AccountStatus>>>({});
  const [adding, setAdding] = useState<Adding>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Esc: a half-filled "add" form first, then the dialog.
  useEscape(true, () => (adding ? setAdding(null) : onClose()));

  const refreshStatus = () => {
    for (const p of PROVIDERS) if (p.signIn) void accountStatus(p.id).then((s) => setStatus((old) => ({ ...old, [p.id]: s })));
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
  // Opened with the keyboard or not, the focus goes into the dialog, so Tab and the arrows work in it.
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => focusFirst(dialog.current, '.cal-body button:not([disabled])'), []);
  const copyHolders = signedIn.filter((p): p is CopyProvider => p !== 'apple');
  const nothing = !signedIn.length && !subs.length;

  return (
    <div className="qa cal-dialog" role="dialog" aria-label="Calendars" ref={dialog}>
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

        <div className={`conn-home ${accounts.holder ? 'on' : ''} ${accounts.holder && accounts.copy.lastError ? 'bad' : ''}`}>
          <span className="conn-dot" />
          <div>
            <b>Your SMAC calendar</b>
            <small>
              {accounts.holder
                ? `Kept in your ${PROVIDER_NAMES[accounts.holder]} account${accounts.accounts[accounts.holder]?.email ? ` (${accounts.accounts[accounts.holder]!.email})` : ''}, hidden from your other calendars. ${
                    accounts.copy.lastError ? '' : accounts.copy.lastSync ? `Synced ${relativePast(new Date(accounts.copy.lastSync))}.` : 'Syncing…'
                  }`
                : 'On this device only. Sign in with Google to have it on all your devices.'}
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
                <span className="chip">{accounts.holder === p ? 'keeps SMAC · adds its events' : 'adds its events'}</span>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => void act(`out-${p}`, () => disconnect(p), `Disconnected ${meta.title}`)}>
                  Sign out
                </button>
              </div>
              {acc.calendars.length > 0 && (
                <div className="cal-list">
                  <small className="g-pick">Add to your SMAC calendar:</small>
                  {acc.calendars.map((c) => (
                    <label key={c.id} className={`g-toggle g-pick-row ${c.on ? '' : 'off'}`}>
                      <input type="checkbox" checked={c.on} onChange={(e) => updateRemoteCalendar(p, c.id, { on: e.target.checked })} />
                      <span className="cal-name-text">{c.name}</span>
                      {c.primary && c.name !== 'Main calendar' && <small>main</small>}
                      {c.on && c.count !== undefined && <small>{c.count} events</small>}
                    </label>
                  ))}
                </div>
              )}
              <p className="g-note">Their events show in your SMAC calendar. Change or delete one in SMAC and it changes in {meta.title} too.</p>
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
                    {s.lastError ? s.lastError : `link · ${s.lastSync ? `${s.count ?? 0} events, updated ${relativePast(new Date(s.lastSync))}` : 'not synced yet'}`}
                  </small>
                </div>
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
                {p.signIn && (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={on || !!busy}
                  onClick={() => {
                    setError(null);
                    if (!isTauri) {
                      // The browser preview has no way to finish a Google sign-in: say so where they clicked.
                      setError(`Signing in with ${p.title} works in the installed SMAC app, not in this browser preview. Install SMAC and sign in there.`);
                      return;
                    }
                    if (status[p.id]?.configured) {
                      void act(`in-${p.id}`, () => connect(p.id), `Connected to ${p.title}`);
                      setAdding({ provider: p.id, how: 'signin' });
                    } else setAdding(adding?.provider === p.id && adding.how === 'signin' ? null : { provider: p.id, how: 'signin' });
                  }}
                >
                  {on ? 'Signed in' : busy === `in-${p.id}` ? 'Finish in your browser…' : acct ? 'Sign in again' : p.signIn}
                </button>
                )}
                <button
                  className={`btn btn-sm ${p.signIn ? '' : 'btn-primary'}`}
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
        {isTauri && adding?.how === 'signin' && adding.provider !== 'apple' && status[adding.provider] && !status[adding.provider]!.configured && (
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
        <li>Paste it here. SMAC checks it every 15 minutes (the provider may take a little while to update it). You can change its events in SMAC; the changes stay in SMAC, on all your devices.</li>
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

function relativePast(d: Date): string {
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
