import type { Chrono } from 'chrono-node';
import * as chronoEn from 'chrono-node/en';
import type { LanguagePack } from '../types';
import { withDottedDates, withExtraGrammar, withStrictTimezones, words } from './common';

/**
 * English as written in Europe. chrono's en.GB reads 12/03 as 12 March (good) but also reads
 * "January 15" as January 2015 (bad). So: start from US English and swap in only the GB slash-date
 * parser. It is found by position and its own fields, not by class name, which minifiers rename.
 */
function europeanEnglish(): Chrono {
  const us = chronoEn.casual.clone();
  const gb = chronoEn.GB.clone();
  us.parsers = us.parsers.map((p, k) => {
    const q = gb.parsers[k];
    const slash = q && q.constructor === p.constructor && 'groupNumberDay' in q;
    return slash ? q : p;
  });
  return us;
}

// Only words that can be cut from the title. Nouns like "deadline" stay in it (see deadlineNouns).
const deadlineCues = ['due', 'due on', 'due by', 'by', 'before', 'no later than', 'expires', 'expires on'];

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const WEEKDAYS = [
  ['monday', 'mon'], ['tuesday', 'tue', 'tues'], ['wednesday', 'wed'], ['thursday', 'thu', 'thurs'],
  ['friday', 'fri'], ['saturday', 'sat'], ['sunday', 'sun'],
];

const DAY = `(?:${WEEKDAYS.flat().join('|')})s?`;
const DAY_LIST = `${DAY}(?:\\s*(?:,|and|&|\\+|/)\\s*${DAY})*`;
const NUMBER = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an';

export const en: LanguagePack = {
  code: 'en',
  label: 'English',
  chrono: withExtraGrammar(withDottedDates(withStrictTimezones(europeanEnglish())), {
    dayOnly: new RegExp(`(?<![\\w])(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s*(?:of\\s+)?(?:${MONTHS}))`, 'i'),
    nextWeekDay: new RegExp(`(?<![\\w])next\\s+week(?:'s)?\\s+(?:on\\s+)?(${WEEKDAYS.flat().join('|')})\\b`, 'i'),
    twelveHour: true,
    clock: 'en',
    weekend: /(?<![\p{L}])(?:on\s+|over\s+)?(?:the\s+|this\s+|(next|coming)\s+)weekend(?![\p{L}])/iu,
    between: /(?<![\w])between\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s+and\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i,
    weekdays: WEEKDAYS,
  }),
  deadlineBefore: new RegExp(`\\b(?:${words(deadlineCues)})\\s*[:\\-–]?\\s*(?:on\\s+|the\\s+)?$`, 'i'),
  deadlineNouns: /\b(?:deadline|due date|submission|hand[- ]?in|expir(?:es|y|ation))\b/i,
  labels: {
    title: ['subject', 'title', 'event', 'what', 'topic', 'summary', 'course', 'meeting', 'appointment'],
    when: ['date', 'time', 'when', 'date and time', 'date & time', 'start', 'starts', 'begins'],
    location: ['location', 'where', 'place', 'venue', 'address', 'room'],
  },
  locationPrepositions: ['at', 'in', '@'],
  edgeWords: [
    'on', 'at', 'from', 'by', 'until', 'till', 'to', 'for', 'in', 'is', 'are', 'and', 'due', 'starts',
    'starting', 'between', 'this', 'next', 'coming', 'scheduled', 'will', 'be', 'take', 'place', 'takes',
    'of', 'about', 'around', 'approx', 'approximately', 'the',
  ],
  duration: /^\s*[,(]?\s*(?:for|lasting|duration:?)?\s*(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)(?![\p{L}])\s*\)?/iu,
  hourUnits: /^h/i,
  durationAnywhere:
    /(?<![\p{L}])(?:takes?|will take|lasts?|will last|lasting|duration:?)\s+(?:about|around|approximately|approx\.?|roughly|up to|ca\.?)?\s*(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)(?![\p{L}])/iu,
  leadingNoise:
    /^(?:(?:just\s+)?(?:a\s+)?(?:quick\s+|friendly\s+)?reminder(?:\s*[:\-–,]|\s+that|\s+about|\s+of|\s+for)?|don'?t forget(?:\s+(?:about|that))?[:,]?|please note(?:\s+that)?|fyi[:,]?|we(?:'ll| will)? have|there(?:'s| is| will be)|i(?:'d| would) like to invite you to|you(?:'re| are) invited to|join us for|invitation(?:\s+to|\s*:)?|(?:can|could|shall|should)\s+we\s+(?:do|have|schedule|grab|get|set up|book|plan)|(?:let'?s|wanna|want to)\s+(?:do|have|schedule|grab|get|set up|book|plan))\s+/i,
  pleasantry:
    /^(?:i\s+)?hope\s+(?:you(?:'re| are)\s+(?:doing\s+)?(?:well|good|fine)|this\s+(?:e-?mail|message)\s+finds\s+you\s+well|all\s+is\s+well|you\s+(?:had|have)\s+a\s+(?:good|great|nice)\s+\w+)|how\s+are\s+you|thanks?\s+(?:you\s+)?(?:for|again)\b|nice\s+to\s+(?:meet|hear)/i,
  leadingArticle: { re: /^(?:the|a|an)\s+(?=\S)/i, maxWords: 99 },
  phrases: [],
  venues: [
    'place', 'office', 'house', 'home', 'flat', 'apartment', 'canteen', 'cafeteria', 'gym', 'library', 'cafe', 'café',
    'park', 'station', 'cinema', 'restaurant', 'bar', 'pub', 'court', 'pitch', 'field', 'pool', 'campus', 'lab',
    'studio', 'hall', 'church', 'school', 'university', 'uni', 'hospital', 'clinic', 'airport', 'beach', 'mall',
    'center', 'centre', 'stadium', 'arena', 'garden', 'square', 'lobby', 'kitchen', 'reception', 'entrance', 'dentist',
    'floor', 'level', 'wing', 'basement', 'rooftop', 'terrace',
  ],
  repeat: {
    daily: /(?<![\p{L}])(?:every\s*day|each\s+day|daily)(?![\p{L}])/iu,
    weekdays:
      /(?<![\p{L}])(?:(?:(?:every|each|on)\s+)?(?:weekdays?|workdays?|working\s+days|business\s+days)|(?:(?:every|each)\s+)?mon(?:day)?\s*(?:-|–|—|to|through|thru|till|until)\s*fri(?:day)?)(?![\p{L}])/iu,
    weekly: /(?<![\p{L}])(?:weekly|every\s+week|each\s+week|once\s+a\s+week)(?![\p{L}])/iu,
    biweekly: /(?<![\p{L}])(?:bi-?weekly|fortnightly|every\s+(?:other|second|2nd|two|2)\s+weeks?)(?![\p{L}])/iu,
    biweeklyOn: new RegExp(`(?<![\\p{L}])(?:bi-?weekly|fortnightly|every\\s+(?:other|second|2nd|two|2)\\s+weeks?)\\s+(?:on\\s+)?(${DAY_LIST})(?![\\p{L}])`, 'iu'),
    yearly: /(?<![\p{L}])(?:yearly|annually|every\s+year|each\s+year|once\s+a\s+year)(?![\p{L}])/iu,
    monthly: /(?<![\p{L}])(?:monthly|every\s+month|each\s+month|once\s+a\s+month)(?![\p{L}])/iu,
    everyDay: new RegExp(`(?<![\\p{L}])(?:every|each)\\s+(?:(other|second|2nd)\\s+)?(${DAY_LIST})(?![\\p{L}])`, 'iu'),
    pluralDays: new RegExp(
      `(?<![\\p{L}])(?:on\\s+)?((?:mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)(?:\\s*(?:,|and|&|\\+|/)\\s*${DAY})*)(?![\\p{L}])`,
      'iu',
    ),
    dayNames: WEEKDAYS,
    until: /(?:until|till|til|through|thru|up\s+to|ending(?:\s+on)?|ends(?:\s+on)?)\s*$/i,
    forPeriod: new RegExp(`(?<![\\p{L}])for\\s+(?:the\\s+(?:next|coming)\\s+)?(\\d+|${NUMBER})\\s+(weeks?|months?|years?)(?![\\p{L}])`, 'iu'),
    count: /(?<![\p{L}\d])(\d+)\s+times(?![\p{L}])/iu,
    numbers: { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 },
    weekUnit: /^week/i,
    monthUnit: /^month/i,
  },
  greeting: /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|thanks|thank you|best|regards|kind regards|best regards|cheers|sincerely)\b/i,
  hints: [
    'the', 'and', 'with', 'at', 'on', 'for', 'meeting', 'tomorrow', 'today', 'next', 'pm', 'am', 'due',
    'call', 'lunch', 'dinner', 'deadline', 'week', 'from', 'until', 'room',
  ],
  calendarWords:
    /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|today|tomorrow|tonight|noon|midnight|night|morning|evening|afternoon)$/i,
};
