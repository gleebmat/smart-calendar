/**
 * The quick-add card: the selected text on top, coloured by which field each part went into,
 * and the fields below, already filled. Enter saves. Editing the text re-fills every field you
 * have not touched yourself; a field you edited is never overwritten.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { normalize, occurrences, parseEvent, parseWhen } from '../parser';
import type { EventKind, Repeat, Span, SpanRole } from '../parser';
import { addMinutes, defaultStart, formatWhen, nudgeWhen, startOfDay } from '../lib/dates';
import type { CalendarEvent, ColorKey, EventDraft } from '../lib/model';
import { COLOR_KEYS, COLORS, autoColor, newId } from '../lib/model';
import { describeRepeat } from '../lib/repeatText';
import { store } from '../lib/store';
import { buildSuggestions } from '../lib/suggest';
import { useEscape } from '../lib/escape';
import { deleteEdit, editMode, saveEdit, visible } from '../lib/editing';
import { sourceLabel } from '../lib/subscriptions';
import { Icon } from './Icon';
import { RepeatField } from './RepeatField';
import { SuggestInput } from './SuggestInput';
import { WhenPicker } from './WhenPicker';

export interface QuickAddProps {
  /** Text captured from another app, or typed into the capture bar. */
  initialText?: string;
  /** Opened by clicking a free slot in the week grid. */
  slot?: { start: Date; end: Date; allDay: boolean };
  /** Opened by clicking an existing event. */
  existing?: CalendarEvent;
  onClose: () => void;
  onSaved: (ev: CalendarEvent) => void;
}

type Field = 'title' | 'when' | 'location' | 'description' | 'kind' | 'color' | 'repeat';

const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export function QuickAdd({ initialText = '', slot, existing, onClose, onSaved }: QuickAddProps) {
  const [source, setSource] = useState(() => (existing ? existing.source : normalize(initialText)));
  // One reading for the whole text, however many lines it has: a new line changes nothing about how it is read.
  const parsed = useMemo(() => parseEvent(source), [source]);

  // Fields edited by hand in this card; the text on top never overwrites them. An existing event starts
  // with none, so retyping its text ("Gym fri 18:00") changes title, date and time in one go.
  const [touched, setTouched] = useState<Set<Field>>(() => new Set<Field>());
  const touch = (f: Field) => setTouched((t) => (t.has(f) ? t : new Set(t).add(f)));

  const initial = existing ? fromExisting(existing) : fromParsed(parsed, slot);
  const [title, setTitle] = useState(initial.title);
  const [start, setStart] = useState<Date | null>(initial.start);
  const [end, setEnd] = useState<Date | null>(initial.end);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [kind, setKind] = useState<EventKind>(initial.kind);
  const [location, setLocation] = useState(initial.location);
  const [description, setDescription] = useState(initial.description);
  const [color, setColor] = useState<ColorKey>(initial.color);
  const [whenText, setWhenText] = useState<string | null>(null); // null = show the formatted value
  const [whenBad, setWhenBad] = useState(false);
  const [missingWhen, setMissingWhen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [repeat, setRepeat] = useState<Repeat | null>(existing ? null : parsed.repeat);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [suggestions, setSuggestions] = useState(() => buildSuggestions([]));
  // A series SMAC made itself; one from elsewhere is edited one occurrence at a time.
  const series = existing?.seriesId && editMode(existing) === 'own' ? existing : null;
  // Where an edit goes: SMAC itself, Google Calendar, or (for links) SMAC's own stand-in. See editing.ts.
  const mode = editMode(existing);
  const elsewhere = mode !== 'own';
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void store.all().then((evs) => alive && setSuggestions(buildSuggestions(visible(evs))));
    return () => {
      alive = false;
    };
  }, []);

  // Re-fill untouched fields whenever the source text changes.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const next = fromParsed(parsed, slot);
    // Editing an existing event: take only what the new text actually says and keep the rest, so
    // typing just "fri 18:00" moves the event without wiping its title or place.
    const keep = !!existing;
    const may = (f: Field, found: unknown) => !touched.has(f) && (!keep || !!found);
    if (may('title', next.title)) setTitle(next.title);
    if (may('location', next.location)) setLocation(next.location);
    if (may('description', next.description)) setDescription(next.description);
    if (may('kind', parsed.start)) setKind(next.kind);
    const autoColored = !existing || existing.color === autoColor(existing.title, existing.kind);
    if (!touched.has('color') && !touched.has('kind') && autoColored && (!keep || next.title || parsed.start)) {
      setColor(keep ? autoColor(next.title || title, parsed.start ? next.kind : kind) : next.color);
    }
    if (may('repeat', parsed.repeat) && !series) setRepeat(parsed.repeat);
    if (may('when', next.start)) {
      setStart(next.start);
      setEnd(next.end);
      setAllDay(next.allDay);
      setWhenText(null);
      setWhenBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed]);

  // Put the cursor where attention is needed: no date -> When, unsure title -> Title, else Title.
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const whenRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    // On a touch screen, opening an event to look at it must not pop up the keyboard.
    if (TOUCH && (existing || source.trim())) return;
    const focus = () => {
      if (!existing && !source.trim()) sourceRef.current?.focus();
      else if (!start) whenRef.current?.focus();
      else {
        titleRef.current?.focus();
        if (!existing && parsed.confidence.title === 'low') titleRef.current?.select();
      }
    };
    focus();
    const t = setTimeout(focus, 40); // again once a freshly shown window really has focus
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const whenDisplay = whenText ?? formatWhen(start, end, allDay, kind === 'deadline');
  const lowFields = existing || !source.trim()
    ? new Set<string>()
    : new Set(
        (['title', 'when', 'location'] as const).filter(
          (f) => !touched.has(f) && parsed.confidence[f] === 'low' && (f !== 'location' || location),
        ),
      );

  function onWhenInput(v: string) {
    touch('when');
    setWhenText(v);
    setMissingWhen(false);
    const r = parseWhen(v, start);
    if (!r) {
      setWhenBad(v.trim().length > 0);
      return;
    }
    setWhenBad(false);
    setStart(r.start);
    setAllDay(r.allDay);
    setEnd(kind === 'deadline' ? r.start : r.end);
  }

  function onPick(s: Date, e: Date, isAllDay: boolean) {
    touch('when');
    setWhenText(null);
    setWhenBad(false);
    setMissingWhen(false);
    setStart(s);
    setAllDay(isAllDay);
    setEnd(kind === 'deadline' ? s : e);
  }

  function setKindTo(k: EventKind) {
    touch('kind');
    setKind(k);
    if (!touched.has('color')) setColor(autoColor(title, k));
    if (!start) return;
    let e = end;
    if (k === 'deadline') e = start;
    else if (!allDay && (!end || end.getTime() === start.getTime())) e = addMinutes(start, 60);
    setEnd(e);
  }

  function setAllDayTo(v: boolean) {
    touch('when');
    setWhenText(null);
    setAllDay(v);
    if (!start) return;
    if (v) {
      setStart(startOfDay(start));
      setEnd(startOfDay(end ?? start));
    } else {
      const s = new Date(start);
      s.setHours(9, 0, 0, 0);
      setStart(s);
      setEnd(kind === 'deadline' ? s : addMinutes(s, 60));
    }
  }

  // One save per card: a held or repeated Enter (or a double click) must not add the event twice.
  const saved = useRef(false);
  async function save(scope: 'one' | 'following' = 'one') {
    if (saved.current) return;
    if (!start) {
      setMissingWhen(true);
      whenRef.current?.focus();
      return;
    }
    saved.current = true;
    try {
      await saveNow(scope, start);
    } catch (e) {
      saved.current = false; // nothing was saved: Enter may try again
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  }

  async function saveNow(scope: 'one' | 'following', start: Date) {
    const finalEnd = kind === 'deadline' ? start : (end ?? start);
    const duration = Math.max(0, finalEnd.getTime() - start.getTime());
    const draft: EventDraft = {
      id: existing?.id,
      title: title.trim() || parsed.title || 'New event',
      start: start.toISOString(),
      end: new Date(start.getTime() + duration).toISOString(),
      allDay,
      kind,
      location: location.trim(),
      description: description.trim(),
      color,
      source,
      externalId: existing?.externalId,
      externalSource: existing?.externalSource,
      seriesId: existing?.seriesId,
      repeatLabel: existing?.repeatLabel,
      replaces: existing?.replaces,
    };

    // From Google or a link: one event, saved where it belongs (Google, or a stand-in here).
    if (existing && elsewhere) {
      setSaving(true);
      setSaveError(null);
      try {
        onSaved(await saveEdit(existing, draft));
      } finally {
        setSaving(false);
      }
      return;
    }

    // A new repeating event: every occurrence becomes an event of its own, tied by seriesId.
    if (repeat && !series) {
      const seriesId = newId();
      const repeatLabel = describeRepeat(repeat, start);
      const [first, ...rest] = occurrences(start, repeat).map((d) => ({
        ...draft,
        id: undefined,
        seriesId,
        repeatLabel,
        start: d.toISOString(),
        end: new Date(d.getTime() + duration).toISOString(),
      }));
      const ev = await store.save({ ...(first ?? draft), id: existing?.id, seriesId, repeatLabel });
      if (rest.length) await store.putMany(rest.map((r) => ({ ...r, id: newId() })));
      onSaved(ev);
      return;
    }

    // Editing one occurrence of a series and applying it to the rest: same fields, same shift in time.
    if (series && scope === 'following') {
      const shift = start.getTime() - new Date(series.start).getTime();
      const others = (await store.all()).filter((e) => e.seriesId === series.seriesId && e.start > series.start);
      await store.putMany(
        others.map((e) => {
          const s = new Date(new Date(e.start).getTime() + shift);
          return { ...e, ...draft, id: e.id, source: e.source, start: s.toISOString(), end: new Date(s.getTime() + duration).toISOString() };
        }),
      );
    }
    const ev = await store.save(draft);
    onSaved(ev);
  }

  async function remove(scope: 'one' | 'following' = 'one') {
    if (!existing) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaveError(null);
    try {
      if (scope === 'following' && existing.seriesId) await store.removeSeries(existing.seriesId, existing.start);
      else await deleteEdit(existing);
      onClose();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setConfirmDelete(false);
    }
  }

  // Esc: the open month and times first, then a pending delete question, then the card.
  useEscape(true, () => {
    if (pickerOpen) setPickerOpen(false);
    else if (confirmDelete) setConfirmDelete(false);
    else onClose();
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !saving) {
      // The month and times are open: Enter takes what they show and closes them; the next Enter saves.
      if (pickerOpen && !(e.ctrlKey || e.metaKey) && (e.target as HTMLElement).closest('.when-field')) {
        e.preventDefault();
        setPickerOpen(false);
        whenRef.current?.focus();
        return;
      }
      const tag = (e.target as HTMLElement).tagName;
      const inNotes = (e.target as HTMLElement).dataset.notes !== undefined;
      if (tag === 'BUTTON') return;
      if (inNotes && !(e.ctrlKey || e.metaKey)) return; // Enter in notes = new line, Ctrl+Enter saves
      e.preventDefault();
      void save();
    }
  }

  return (
    <div className="qa" role="dialog" aria-label={existing ? 'Edit event' : 'New event'} onKeyDown={onKey}>
      <div className="qa-head">
        <span className="qa-dot">
          <Icon name={kind === 'deadline' ? 'flag' : 'spark'} />
        </span>
        <b>{existing ? 'Edit event' : 'New event'}</b>
        {elsewhere && <span className="lang-chip">{sourceLabel(existing?.externalSource)}</span>}
        {parsed.lang && source && <span className="lang-chip">{parsed.lang.toUpperCase()}</span>}
        <span className="spacer" />
        <button className="qa-close" onClick={onClose} aria-label="Close">
          <kbd>Esc</kbd>
          <Icon name="close" />
        </button>
      </div>

      <>
          <SourceInput
            ref={sourceRef}
            value={source}
            spans={parsed.spans}
            onChange={setSource}
            placeholder={
              existing
                ? 'Retype to change it all at once: “Gym fri 18:00 at FitX”'
                : 'Type or paste anything: “Dentist Tue 14:00”, “Abgabe bis 15.12.”'
            }
          />
          <div className="qa-legend" aria-hidden="true">
            <span className="title"><i />title</span>
            <span className="when"><i />when</span>
            <span className="location"><i />where</span>
          </div>
      </>

      <fieldset className="qa-fields" disabled={saving}>
        <div className={`field title ${lowFields.has('title') ? 'low' : ''}`}>
          <span className="field-label">Title</span>
          <SuggestInput
            inputRef={titleRef}
            value={title}
            placeholder="What is it?"
            suggestions={suggestions.titles}
            unsure={lowFields.has('title')}
            onChange={(v) => {
              touch('title');
              setTitle(v);
              if (!touched.has('color')) setColor(autoColor(v, kind));
            }}
          />
          {lowFields.has('title') && <span className="check">check</span>}
        </div>

        <div className={`field when-field ${whenText !== null || missingWhen ? 'with-hint' : lowFields.has('when') ? 'with-check' : ''} ${lowFields.has('when') || missingWhen ? 'low' : ''}`}>
          <span className="field-label">When</span>
          <input
            ref={whenRef}
            value={whenDisplay}
            // Touch screens: the picker below is the way in, so no keyboard covering it.
            inputMode={TOUCH ? 'none' : undefined}
            placeholder="Pick below, or type: fri 14:00, morgen 9 Uhr"
            spellCheck={false}
            onChange={(e) => onWhenInput(e.target.value)}
            onFocus={(e) => {
              if (!TOUCH) e.target.select();
              setPickerOpen(true);
            }}
            // A tap on the field opens the picker again, also when it still has the focus (after Enter).
            onClick={() => setPickerOpen(true)}
            onKeyDown={(e) => {
              if (e.altKey || e.ctrlKey || e.metaKey) return;
              if (!start) {
                // Nothing picked yet: the first arrow takes the time the wheels already show.
                if (!nudgeWhen(e.key, false, new Date(), new Date(), false, false)) return;
                e.preventDefault();
                const d = defaultStart(new Date());
                onPick(d, kind === 'deadline' ? d : addMinutes(d, 60), false);
                setPickerOpen(true);
                return;
              }
              const n = nudgeWhen(e.key, e.shiftKey, start, end ?? start, allDay, kind === 'deadline');
              if (!n) return;
              e.preventDefault();
              onPick(n.start, n.end, allDay);
              setPickerOpen(true);
            }}
            onBlur={() => {
              if (!whenBad) setWhenText(null);
              setPickerOpen(false);
            }}
          />
          <button
            type="button"
            className={`picker-toggle ${pickerOpen ? 'on' : ''}`}
            aria-label="Pick date and time"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (pickerOpen) setPickerOpen(false);
              else whenRef.current?.focus();
            }}
          >
            <Icon name="cal" />
          </button>
          {whenText !== null && (
            <span className={`when-preview ${whenBad ? 'bad' : ''}`}>
              {whenBad ? "can't read that" : `→ ${formatWhen(start, end, allDay, kind === 'deadline')}`}
            </span>
          )}
          {whenText === null && missingWhen && <span className="check">when is it?</span>}
          {whenText === null && !missingWhen && lowFields.has('when') && <span className="check">check</span>}
          {pickerOpen && (
            <div className="field-panel">
              <WhenPicker start={start} end={end} allDay={allDay} deadline={kind === 'deadline'} now={new Date()} onChange={onPick} />
            </div>
          )}
        </div>

        <div className={`field ${lowFields.has('location') ? 'low' : ''}`}>
          <span className="field-label">Where</span>
          <SuggestInput
            value={location}
            placeholder="Room, address or link"
            suggestions={suggestions.places}
            unsure={lowFields.has('location')}
            onChange={(v) => {
              touch('location');
              setLocation(v);
            }}
          />
          {lowFields.has('location') && <span className="check">check</span>}
        </div>

        <div className="field">
          <span className="field-label">Type</span>
          <div className="field-row">
            <div className="seg" role="radiogroup" aria-label="Type">
              <button type="button" className={kind === 'event' ? 'on' : ''} onClick={() => setKindTo('event')}>
                <Icon name="cal" />
                Event
              </button>
              <button type="button" className={kind === 'deadline' ? 'on' : ''} onClick={() => setKindTo('deadline')}>
                <Icon name="flag" />
                Deadline
              </button>
            </div>
            <label className="toggle">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDayTo(e.target.checked)} />
              All day
            </label>
            <span className="spacer" />
            <div className="swatches" role="radiogroup" aria-label="Colour">
              {COLOR_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-label={k}
                  className={`swatch ${color === k ? 'on' : ''}`}
                  style={{ ['--c' as string]: COLORS[k] }}
                  onClick={() => {
                    touch('color');
                    setColor(k);
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {elsewhere ? null : series ? (
          <div className="field">
            <span className="field-label">Repeat</span>
            <span className="repeat-summary">{series.repeatLabel ?? 'Part of a series'}</span>
          </div>
        ) : (
          <RepeatField
            value={repeat}
            start={start}
            now={new Date()}
            onChange={(r) => {
              touch('repeat');
              setRepeat(r);
            }}
          />
        )}

        <label className="field">
          <span className="field-label">Notes</span>
          <textarea
            data-notes
            rows={description ? 3 : 2}
            value={description}
            placeholder="Anything else"
            onChange={(e) => {
              touch('description');
              setDescription(e.target.value);
            }}
          />
        </label>
      </fieldset>

      {saveError && <p className="qa-error">{saveError}</p>}
      {mode === 'google' && <p className="synced-note">Changes are saved to Google Calendar too.</p>}
      {mode === 'local' && (
        <p className="synced-note">
          From {sourceLabel(existing?.externalSource)}: your changes stay in SMAC, on all your devices. {sourceLabel(existing?.externalSource)} keeps the original.
        </p>
      )}
      {mode === 'own' && existing?.replaces && <p className="synced-note">Changed in SMAC; the original calendar keeps its version.</p>}

      <div className="qa-foot">
        <span className="hints">
          <kbd>↵</kbd> save <kbd>Esc</kbd> close <kbd>↑</kbd><kbd>↓</kbd> fields <kbd>←</kbd><kbd>→</kbd> choose
        </span>
        <span className="spacer" />
        {existing && !(series && confirmDelete) && (
          <button className={`btn btn-sm btn-danger ${confirmDelete ? 'confirm' : ''}`} onClick={() => void remove()}>
            <Icon name="trash" />
            {confirmDelete ? 'Really delete?' : 'Delete'}
          </button>
        )}
        {series && confirmDelete && (
          <>
            <button className="btn btn-sm btn-danger confirm" onClick={() => void remove('one')}>
              Delete this one
            </button>
            <button className="btn btn-sm btn-danger confirm" onClick={() => void remove('following')}>
              This and following
            </button>
          </>
        )}
        {series && !confirmDelete && (
          <button className="btn btn-sm" onClick={() => void save('following')} title="Apply the changes to this and every later occurrence">
            Save all following
          </button>
        )}
        <button className="btn btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : existing ? (series ? 'Save this one' : 'Save') : repeat ? `Add ${repeatCount(repeat, start)} events` : kind === 'deadline' ? 'Add deadline' : 'Add event'}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------

/** How many events a repeat rule will create from this start (shown on the button before saving). */
function repeatCount(r: Repeat, start: Date | null): number {
  return start ? occurrences(start, r).length : 0;
}

function fromParsed(p: ReturnType<typeof parseEvent>, slot?: QuickAddProps['slot']) {
  const useSlot = !p.start && slot;
  return {
    title: p.confidence.title === 'low' ? '' : p.title, // a fallback title shows as the placeholder instead
    start: useSlot ? slot.start : p.start,
    end: useSlot ? slot.end : p.end,
    allDay: useSlot ? slot.allDay : p.allDay,
    kind: p.kind,
    location: p.location,
    description: p.description,
    color: autoColor(p.title, p.kind),
  };
}

function fromExisting(e: CalendarEvent) {
  return {
    title: e.title,
    start: new Date(e.start),
    end: new Date(e.end),
    allDay: e.allDay,
    kind: e.kind,
    location: e.location,
    description: e.description,
    color: e.color,
  };
}

// ------------------------------------------------------------------------------------------------

const PRIORITY: Record<SpanRole, number> = { deadline: 4, when: 3, location: 2, title: 1 };

/** A textarea with the parser's spans painted behind the text. */
function SourceInput({
  ref,
  value,
  spans,
  onChange,
  placeholder,
}: {
  ref: React.Ref<HTMLTextAreaElement>;
  value: string;
  spans: Span[];
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const mirror = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);

  // Grow with the text, up to the CSS max-height.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 3}px`;
  }, [value]);

  const pieces = useMemo(() => paint(value, spans), [value, spans]);

  return (
    <div className="qa-source">
      <div className="qa-mirror" ref={mirror} aria-hidden="true">
        {pieces.map((p, i) =>
          p.role ? (
            <mark key={i} className={p.role}>
              {p.text}
            </mark>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
        {'​'}
      </div>
      <textarea
        ref={(el) => {
          area.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) (ref as React.RefObject<HTMLTextAreaElement | null>).current = el;
        }}
        className="qa-input"
        value={value}
        rows={1}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // A phone keyboard has no Shift+Enter: there Enter starts a new line, and Save saves.
          if (e.key === 'Enter' && TOUCH && !e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
        }}
        onScroll={(e) => mirror.current && (mirror.current.scrollTop = e.currentTarget.scrollTop)}
      />
    </div>
  );
}

/**
 * Spans index the parser's normalised text; the textarea shows the raw text. Walk both strings to map
 * one onto the other (normalising only drops characters or swaps a space-like one for a space).
 */
function paint(raw: string, spans: Span[]): { text: string; role: SpanRole | null }[] {
  const norm = normalize(raw);
  const toRaw: number[] = [];
  for (let i = 0, j = 0; i < raw.length && j < norm.length; i++) {
    const same = raw[i] === norm[j] || (norm[j] === ' ' && /\s/.test(raw[i]) && raw[i] !== '\n');
    if (same) toRaw[j++] = i;
  }
  const roles: (SpanRole | null)[] = new Array(raw.length).fill(null);
  for (const s of spans) {
    // A deadline word ("due", "bis") is part of the time: it is painted as the time, not on its own.
    const role: SpanRole = s.role === 'deadline' ? 'when' : s.role;
    for (let j = s.start; j < s.end; j++) {
      const i = toRaw[j];
      if (i === undefined) continue;
      const cur = roles[i];
      if (!cur || PRIORITY[role] > PRIORITY[cur]) roles[i] = role;
    }
  }
  // "due Friday": the spaces between two parts of the time belong to it, so it reads as one piece.
  for (let i = 0; i < raw.length; i++) {
    if (roles[i] || !/[ 	]/.test(raw[i])) continue;
    let k = i;
    while (k < raw.length && /[ 	]/.test(raw[k])) k++;
    if (i > 0 && roles[i - 1] === 'when' && roles[k] === 'when') for (let j = i; j < k; j++) roles[j] = 'when';
    i = k - 1;
  }
  const out: { text: string; role: SpanRole | null }[] = [];
  for (let i = 0; i < raw.length; i++) {
    const last = out[out.length - 1];
    if (last && last.role === roles[i]) last.text += raw[i];
    else out.push({ text: raw[i], role: roles[i] });
  }
  return out;
}
