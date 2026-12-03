/**
 * "Google Calendar" in the Calendars dialog: set up once, sign in, then SMAC and Google stay in step.
 */
import { useEffect, useState } from 'react';
import { connectGoogle, disconnectGoogle, googleStatus, loadGoogle, setGoogleClient, syncGoogle, updateGoogleCalendar } from '../lib/google';
import type { GoogleStatus } from '../lib/google';
import { COLOR_KEYS, COLORS } from '../lib/model';
import { Icon } from './Icon';

export function GoogleSection({ onToast }: { onToast: (s: string) => void }) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [state, setState] = useState(loadGoogle);
  const [busy, setBusy] = useState<null | 'signin' | 'sync' | 'save'>(null);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');

  const refresh = () => void googleStatus().then(setStatus);
  useEffect(() => {
    refresh();
    const h = () => setState(loadGoogle());
    window.addEventListener('smac:google', h);
    return () => window.removeEventListener('smac:google', h);
  }, []);

  async function act(kind: 'signin' | 'sync' | 'save', f: () => Promise<unknown>, done?: string) {
    setBusy(kind);
    setError(null);
    try {
      await f();
      if (done) onToast(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      refresh();
    }
  }

  if (!status) return null;

  return (
    <section className="g-section">
      <div className="g-head">
        <span className="g-logo">
          <Icon name="google" />
        </span>
        <div>
          <b>Google Calendar</b>
          <small>
            {status.signedIn
              ? state.lastError
                ? state.lastError
                : `${state.email ?? 'Connected'} · ${state.lastSync ? `synced ${relativePast(new Date(state.lastSync))}` : 'syncing…'}`
              : 'Both ways: events made in SMAC appear in Google, and changes there come back. Phone and laptop stay in step.'}
          </small>
        </div>
        <span className="spacer" />
        {status.signedIn && (
          <>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => act('sync', () => syncGoogle({ imports: true }), 'Google Calendar is up to date')}>
              <Icon name="sync" /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </button>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => act('signin', disconnectGoogle, 'Signed out of Google')}>
              Sign out
            </button>
          </>
        )}
      </div>

      {!status.available && <div className="cal-note">Google sync works in the SMAC app (Windows, macOS, Linux, Android).</div>}

      {status.available && !status.signedIn && status.configured && (
        <div className="g-row">
          <button className="btn btn-primary" disabled={!!busy} onClick={() => act('signin', connectGoogle, 'Connected to Google Calendar')}>
            <Icon name="google" /> {busy === 'signin' ? 'Finish signing in in your browser…' : 'Sign in with Google'}
          </button>
          {!status.builtIn && (
            <button className="link-btn" onClick={() => setSetup((v) => !v)}>
              Use another Google client
            </button>
          )}
        </div>
      )}

      {status.available && !status.signedIn && (!status.configured || setup) && (
        <div className="g-setup">
          <p>
            <b>One-time setup, about 5 minutes.</b> Google lets an app into your calendar only through a “client” that you own.
            Make one in your Google account and paste its two values here; nobody else sees them.
          </p>
          <ol className="cal-steps">
            <li>
              Open <b>console.cloud.google.com</b> and create a project, e.g. “SMAC”.
            </li>
            <li>
              <b>APIs &amp; Services → Library</b>: search <b>Google Calendar API</b> and press <b>Enable</b>.
            </li>
            <li>
              <b>Google Auth Platform</b> (OAuth consent screen) → <b>Get started</b>: app name “SMAC”, your email, audience <b>External</b>.
            </li>
            <li>
              <b>Audience → Publish app</b>. Otherwise Google signs SMAC out every 7 days. At sign-in Google will say the app is not
              verified: that is your own app, choose <i>Advanced → Go to SMAC</i>.
            </li>
            <li>
              <b>Clients → Create client</b>, type <b>Desktop app</b>. Copy the <b>Client ID</b> and <b>Client secret</b> below.
            </li>
          </ol>
          <div className="g-fields">
            <input value={clientId} placeholder="Client ID (…apps.googleusercontent.com)" spellCheck={false} onChange={(e) => setClientId(e.target.value)} />
            <input value={secret} placeholder="Client secret" spellCheck={false} onChange={(e) => setSecret(e.target.value)} />
            <button
              className="btn btn-primary"
              disabled={!clientId.trim() || !secret.trim() || !!busy}
              onClick={() =>
                act('save', async () => {
                  await setGoogleClient(clientId, secret);
                  setSetup(false);
                  setClientId('');
                  setSecret('');
                }, 'Saved. Now sign in with Google.')
              }
            >
              Save
            </button>
          </div>
        </div>
      )}

      {status.signedIn && (
        <>
          <p className="g-note">
            Events you make in SMAC are saved in the <b>SMAC</b> calendar of your Google account. Your other calendars can be shown here,
            read-only:
          </p>
          <div className="cal-list">
            {state.calendars.map((c) => (
              <div key={c.id} className={`cal-row g-cal ${c.on ? '' : 'off'}`} style={{ ['--c' as string]: COLORS[c.color] }}>
                <span className="bar" />
                <label className="g-toggle">
                  <input type="checkbox" checked={c.on} onChange={(e) => updateGoogleCalendar(c.id, { on: e.target.checked })} />
                  <span className="cal-name-text">{c.name}</span>
                  {c.primary && <small>main</small>}
                </label>
                <div className="swatches small">
                  {COLOR_KEYS.filter((k) => k !== 'rose').map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-label={k}
                      className={`swatch ${c.color === k ? 'on' : ''}`}
                      style={{ ['--c' as string]: COLORS[k] }}
                      onClick={() => updateGoogleCalendar(c.id, { color: k })}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {error && <div className="cal-error">{error}</div>}
    </section>
  );
}

function relativePast(d: Date): string {
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
