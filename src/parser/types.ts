import type { Chrono } from 'chrono-node';

/** What a piece of the source text was used for. The quick-add card colours the text by role. */
export type SpanRole = 'when' | 'location' | 'title' | 'deadline';

export interface Span {
  start: number;
  end: number;
  role: SpanRole;
}

/** high: taken from an explicit label or an unambiguous pattern. low: a guess the user should glance at. */
export type Confidence = 'high' | 'medium' | 'low';

export type EventKind = 'event' | 'deadline';

/** How an event repeats. Weekdays use JavaScript numbering: 0 = Sunday, 1 = Monday ... 6 = Saturday. */
export interface Repeat {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  /** Every n days / weeks / months / years. */
  interval: number;
  /** Weekly only: the days it falls on. Empty means the start's weekday. */
  days: number[];
  /** Last day it may fall on (inclusive), or null. */
  until: Date | null;
  /** Number of occurrences, or null. */
  count: number | null;
}

/** Words that describe repetition in one language. Day lists are Monday first. */
export interface RepeatWords {
  daily: RegExp;
  weekdays: RegExp;
  weekly: RegExp;
  biweekly: RegExp;
  /** "every 2 weeks on Friday", "alle zwei Wochen freitags": group 1 = the list of days. */
  biweeklyOn: RegExp;
  monthly: RegExp;
  yearly: RegExp;
  /** "every (other) Monday and Thursday": group 1 = the "other" word, group 2 = the list of days. */
  everyDay: RegExp;
  /** "on Mondays and Thursdays", "montags": group 1 = the list of days. */
  pluralDays: RegExp;
  /** Day names per weekday, Monday first; plural forms included. */
  dayNames: string[][];
  /** Right before an end date: "until", "bis zum". Anchored at the end. */
  until: RegExp;
  /** "for 3 months": group 1 = number, group 2 = unit. */
  forPeriod: RegExp;
  /** "10 times": group 1 = number. */
  count: RegExp;
  /** Number words for forPeriod ("three" -> 3). */
  numbers: Record<string, number>;
  weekUnit: RegExp;
  monthUnit: RegExp;
}

export interface ParsedEvent {
  title: string;
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  kind: EventKind;
  location: string;
  description: string;
  /** Character ranges of the source text and the field each one went into. */
  spans: Span[];
  confidence: { title: Confidence; when: Confidence; location: Confidence };
  /** Language pack that matched best, or null when the text had nothing to go on. */
  lang: string | null;
  /** Set when the text says the event repeats ("every Monday", "täglich", "Mo–Fr bis 31.03."). */
  repeat: Repeat | null;
  /** What the spans index: the normalised text (default) or the input as given (line-by-line typing). */
  spanBase?: 'normalized' | 'raw';
  /** Line-by-line typing only: which line holds which field (0-based line numbers). */
  lineRoles?: LineRoles;
}

/** Which line of text typed line by line holds which field. */
export interface LineRoles {
  title: number;
  /** The line read as the time, or null when there is none. */
  when: number | null;
  location: number | null;
  notes: number[];
}

/**
 * Everything the parser needs to understand one language. Adding a language means adding one of these:
 * the date grammar comes from chrono-node, the rest is word lists.
 */
export interface LanguagePack {
  code: string;
  label: string;
  chrono: Chrono;
  /** Matches when the text right before a date makes it a deadline ("due", "bis"). Anchored at the end. */
  deadlineBefore: RegExp;
  /** Nouns that make the whole line a deadline ("deadline", "Abgabe"). */
  deadlineNouns: RegExp;
  /** Field labels in emails and invitations, lower case, without the colon. */
  labels: {
    title: string[];
    when: string[];
    location: string[];
  };
  /** Words before a place name ("at Cafe Luna", "im Büro"). */
  locationPrepositions: string[];
  /** Words to trim from the start or end of a title once the date and place are cut out. */
  edgeWords: string[];
  /** Duration after a time ("for 2 hours", "für 90 Minuten"). Group 1 = number, group 2 = unit. */
  duration: RegExp;
  /** Unit words of `duration` that mean hours (anything else means minutes). */
  hourUnits: RegExp;
  /** Duration anywhere in the text ("The interview will take about 45 minutes"). Groups as in `duration`. */
  durationAnywhere: RegExp;
  /** Filler at the start of a title ("Reminder:", "Nicht vergessen"). */
  leadingNoise: RegExp;
  /** Small-talk sentences that are never a title ("I hope you're doing well!"). Tested on one sentence. */
  pleasantry: RegExp;
  /** An article to drop from the start of a title, only when at most `maxWords` words are left. */
  leadingArticle: { re: RegExp; maxWords: number };
  /** Whole-title rewrites for set phrases ("treffen wir uns" -> "Treffen"). */
  phrases: [RegExp, string][];
  /** Lower-case nouns that name a place: "at the canteen", "at my place", "Hasseris court". */
  venues: string[];
  repeat: RepeatWords;
  /** Greeting and sign-off lines that are never a title. */
  greeting: RegExp;
  /** Common short words, used to guess the language. */
  hints: string[];
  /** Month and weekday names, never taken as a place. */
  calendarWords: RegExp;
}
