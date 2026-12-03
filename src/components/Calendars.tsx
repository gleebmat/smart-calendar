/**
 * "Calendars": subscribe to a Google or Outlook calendar by its secret iCal link. Events made there
 * appear here by themselves (on start and every 15 minutes), in that calendar's colour.
 */
import { useEffect, useState } from 'react';
import { COLOR_KEYS, COLORS } from '../lib/model';
import type { ColorKey } from '../lib/model';
import { isTauri } from '../lib/platform';
import type { Subscription } from '../lib/subscriptions';
import { addSubscription, loadSubscriptions, removeSubscription, syncAll, updateSubscription } from '../lib/subscriptions';
import { GoogleSection } from './GoogleSection';
import { Icon } from './Icon';

export function Calendars({ onClose, onToast }: { onClose: () => void; onToast: (s: string) => void }) {
  const [list, setList] = useState<Subscription[]>(loadSubscriptions);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState<'google' | 'outlook' | null>(null);

  useEffect(() => {
    const h = () => setList(loadSubscriptions());
    window.addEventListener('smac:subscriptions', h);
    return () => window.removeEventListener('smac:subscriptions', h);
  }, []);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const sub = await addSubscription(url, name);
      setUrl('');
      setName('');
      onToast(`Subscribed to ${sub.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setBusy(true);
    const errors = await syncAll();
    setBusy(false);
    onToast(errors.length ? errors[0] : 'Calendars are up to date');
  }

  async function recolor(id: string, color: ColorKey) {
    updateSubscription(id, { color });
    await syncAll(); // repaints the events of that calendar
  }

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
        <GoogleSection onToast={onToast} />

        <h3 className="cal-sub">Subscribe by link (any calendar, one way)</h3>
        <p className="cal-intro">
          Paste the <b>secret iCal link</b> of an Outlook, Google or school calendar. Everything you add there shows up here by
          itself, in its own colour. SMAC checks every 15 minutes; Google and Outlook can take a few hours to update the
          link on their side. Nothing is sent anywhere: SMAC only downloads the calendar.
        </p>

        {list.length > 0 && (
          <div className="cal-list">
            {list.map((s) => (
              <div key={s.id} className="cal-row" style={{ ['--c' as string]: COLORS[s.color] }}>
                <span className="bar" />
                <div className="cal-info">
                  <input
                    className="cal-name"
                    value={s.name}
                    aria-label="Calendar name"
                    onChange={(e) => updateSubscription(s.id, { name: e.target.value })}
                  />
                  <small className={s.lastError ? 'bad' : ''}>
                    {s.lastError
                      ? s.lastError
                      : s.lastSync
                        ? `${s.count ?? 0} events · synced ${relativePast(new Date(s.lastSync))}`
                        : 'not synced yet'}
                  </small>
                </div>
                <div className="swatches small">
                  {COLOR_KEYS.filter((k) => k !== 'rose').map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-label={k}
                      className={`swatch ${s.color === k ? 'on' : ''}`}
                      style={{ ['--c' as string]: COLORS[k] }}
                      onClick={() => void recolor(s.id, k)}
                    />
                  ))}
                </div>
                <button
                  className="icon-btn"
                  aria-label={`Remove ${s.name}`}
                  title="Remove this calendar and its events from SMAC (nothing changes in Google or Outlook)"
                  onClick={() => void removeSubscription(s.id)}
                >
                  <Icon name="trash" />
                </button>
              </div>
            ))}
            <button className="btn btn-sm cal-sync" disabled={busy} onClick={() => void syncNow()}>
              <Icon name="sync" /> {busy ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
        )}

        <div className="cal-add">
          <input
            value={url}
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            spellCheck={false}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && url && void add()}
          />
          <input value={name} placeholder="Name (optional)" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url && void add()} />
          <button className="btn btn-primary" disabled={!url.trim() || busy} onClick={() => void add()}>
            {busy ? 'Checking…' : 'Add'}
          </button>
        </div>
        {error && <div className="cal-error">{error}</div>}
        {!isTauri && <div className="cal-note">In the browser preview Google blocks the download; subscriptions work in the SMAC app.</div>}

        <div className="cal-help">
          <button className={help === 'google' ? 'on' : ''} onClick={() => setHelp(help === 'google' ? null : 'google')}>
            Where do I find the link in Google Calendar?
          </button>
          <button className={help === 'outlook' ? 'on' : ''} onClick={() => setHelp(help === 'outlook' ? null : 'outlook')}>
            …in Outlook?
          </button>
        </div>
        {help === 'google' && (
          <ol className="cal-steps">
            <li>Open Google Calendar on a computer, then Settings (gear icon) → Settings.</li>
            <li>On the left, under “Settings for my calendars”, click your calendar.</li>
            <li>Scroll to “Integrate calendar” and copy <b>Secret address in iCal format</b>.</li>
            <li>Paste it above. Google refreshes this link every few hours on its side.</li>
          </ol>
        )}
        {help === 'outlook' && (
          <ol className="cal-steps">
            <li>Open Outlook on the web, then Settings (gear icon) → Calendar → Shared calendars.</li>
            <li>Under “Publish a calendar”, pick the calendar and “Can view all details”, then Publish.</li>
            <li>Copy the <b>ICS</b> link and paste it above.</li>
          </ol>
        )}
      </div>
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
