import * as chronoDe from 'chrono-node/de';
import type { LanguagePack } from '../types';
import { withDottedDates, withExtraGrammar, withStrictTimezones, words } from './common';

// Only words that can be cut from the title. Nouns like "Abgabe" stay in it (see deadlineNouns).
const deadlineCues = [
  'bis', 'bis zum', 'bis zur', 'bis spätestens', 'spätestens', 'spätestens am', 'spätestens bis', 'fällig',
  'fällig am', 'vor',
];

const MONATE = 'jan|feb|mär|apr|mai|jun|jul|aug|sep|okt|nov|dez';
const WOCHENTAGE = [
  ['montag'], ['dienstag'], ['mittwoch'], ['donnerstag'], ['freitag'], ['samstag', 'sonnabend'], ['sonntag'],
];

// In repeat rules short names count too ("jeden Mo und Do"); "so" only where it can't be the word "so".
const KURZ = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
const TAG_R = `(?:(?:${WOCHENTAGE.flat().join('|')})s?|(?:mo|di|mi|do|fr|sa)\\.?|so(?:\\.|(?!\\s+(?:weiter|wie|dass|viel|lange|bald|oft|gut|sehr)(?![\\p{L}]))))`;
const TAGE = `${TAG_R}(?:\\s*(?:,|und|&|\\+|/)\\s*${TAG_R})*`;
const REPEAT_TAGE = WOCHENTAGE.map((alts, i) => [...alts, KURZ[i]]);
const ZAHL = 'ein|einen|eine|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf';

export const de: LanguagePack = {
  code: 'de',
  label: 'Deutsch',
  chrono: withExtraGrammar(withDottedDates(withStrictTimezones(chronoDe.casual.clone())), {
    dayOnly: new RegExp(`(?<![\\p{L}])am\\s+(\\d{1,2})\\.(?!\\d)(?!\\s*(?:${MONATE}|\\d{1,2}\\.\\s*\\d|\\d{4}))`, 'iu'),
    nextWeekDay: new RegExp(
      `(?<![\\p{L}])(?:(?:nächste|kommende)n?\\s+Woche\\s+(?:am\\s+)?(${WOCHENTAGE.flat().join('|')})|(${WOCHENTAGE.flat().join('|')})\\s+(?:der\\s+)?(?:nächsten|kommenden)\\s+Woche)(?![\\p{L}])`,
      'iu',
    ),
    twelveHour: false,
    clock: 'de',
    weekend: /(?<![\p{L}])(?:am\s+|übers?\s+)?(?:(nächste[sn]?|kommende[sn]?)\s+|diese[sm]?\s+)?Wochenende(?![\p{L}])/iu,
    between: /(?<![\p{L}])zwischen\s+(\d{1,2})(?:[:.](\d{2}))?\s*()(?:uhr\s+)?und\s+(\d{1,2})(?:[:.](\d{2}))?\s*()(?:uhr)?/iu,
    weekdays: WOCHENTAGE,
  }),
  deadlineBefore: new RegExp(`(?:^|[^\\p{L}])(?:${words(deadlineCues)})\\s*[:\\-–]?\\s*(?:zum\\s+|am\\s+|den\\s+)?$`, 'iu'),
  deadlineNouns: /(?:^|[^\p{L}])(?:abgabe|frist|deadline|einsendeschluss|anmeldeschluss|abgabetermin|fällig)/iu,
  labels: {
    title: ['betreff', 'titel', 'thema', 'was', 'veranstaltung', 'termin', 'anlass', 'kurs', 'vorlesung'],
    when: ['datum', 'zeit', 'uhrzeit', 'wann', 'beginn', 'datum und uhrzeit', 'datum/uhrzeit', 'start'],
    location: ['ort', 'wo', 'raum', 'adresse', 'treffpunkt', 'veranstaltungsort'],
  },
  // "bei"/"beim" are left out on purpose: "Termin beim Zahnarzt" is a title, not a place.
  locationPrepositions: ['im', 'in der', 'in dem', '@'],
  edgeWords: [
    'am', 'um', 'ab', 'von', 'vom', 'bis', 'zum', 'zur', 'an', 'für', 'im', 'in', 'und', 'ist', 'findet', 'statt',
    'nächsten', 'nächste', 'nächster', 'diesen', 'diese', 'dieser', 'kommenden', 'kommende', 'gegen', 'ca',
    'spätestens', 'fällig', 'den', 'beginnt', 'startet', 'früh', 'morgens', 'abends', 'mittags', 'nachmittags',
    'vormittags',
  ],
  duration: /^\s*[,(]?\s*(?:für|dauer:?|ca\.?)?\s*(\d+(?:[.,]\d+)?)\s*(stunden?|std\.?|h|minuten|min\.?)(?![\p{L}])\s*\)?/iu,
  hourUnits: /^(?:h|std|stunde)/i,
  durationAnywhere:
    /(?<![\p{L}])(?:dauert|dauer:?)\s+(?:ca\.?|etwa|rund|ungefähr|circa|bis zu)?\s*(\d+(?:[.,]\d+)?)\s*(stunden?|std\.?|h|minuten|min\.?)(?![\p{L}])/iu,
  leadingNoise:
    /^(?:(?:kurze\s+|kleine\s+)?erinnerung(?:\s*[:\-–,]|\s+an)?|nicht vergessen[:,]?|wie (?:besprochen|vereinbart|abgesprochen),?|denk(?:t)?\s+(?:bitte\s+)?an|wir haben|es gibt|hiermit lade ich (?:dich|euch|sie) (?:herzlich )?(?:ein\s+)?(?:zu|zum|zur)|einladung(?:\s+(?:zu|zum|zur)|\s*:)?)\s+/iu,
  pleasantry:
    /^(?:ich\s+)?hoffe,?\s+(?:es\s+geht\s+(?:dir|euch|ihnen)\s+gut|(?:du|ihr|sie)\s+hatte(?:st|t|n)?\s+)|wie\s+geht'?s|danke\s+(?:für|nochmal)/iu,
  leadingArticle: { re: /^(?:der|die|das|ein|eine)\s+(?=\S)/i, maxWords: 3 },
  phrases: [
    [/^treffen\s+wir\s+uns$/i, 'Treffen'],
    [/^(?:lass(?:t)?\s+uns|wollen\s+wir\s+uns|können\s+wir\s+uns|sollen\s+wir\s+uns)\s+treffen$/i, 'Treffen'],
  ],
  venues: [],
  repeat: {
    daily: /(?<![\p{L}])(?:täglich|jeden\s+tag|alle\s+tage)(?![\p{L}])/iu,
    weekdays:
      /(?<![\p{L}])(?:(?:an\s+)?werktags?|an\s+werktagen|(?:jeweils\s+)?mo(?:ntag)?\.?\s*(?:-|–|—|bis)\s*fr(?:eitag)?\.?)(?![\p{L}])/iu,
    weekly: /(?<![\p{L}])(?:wöchentlich|jede\s+woche|einmal\s+(?:pro|die|in\s+der)\s+woche)(?![\p{L}])/iu,
    biweekly: /(?<![\p{L}])(?:zweiwöchentlich|alle\s+(?:zwei|2)\s+wochen|jede\s+zweite\s+woche)(?![\p{L}])/iu,
    biweeklyOn: new RegExp(
      `(?<![\\p{L}])(?:zweiwöchentlich|alle\\s+(?:zwei|2)\\s+wochen|jede\\s+zweite\\s+woche)\\s+(?:(?:am|immer)\\s+)?(${TAGE})(?![\\p{L}])`,
      'iu',
    ),
    yearly: /(?<![\p{L}])(?:jährlich|jaehrlich|jedes\s+jahr|einmal\s+(?:im|pro)\s+jahr)(?![\p{L}])/iu,
    monthly: /(?<![\p{L}])(?:monatlich|jeden\s+monat|einmal\s+(?:im|pro)\s+monat)(?![\p{L}])/iu,
    everyDay: new RegExp(`(?<![\\p{L}])(?:jeden|immer)\\s+(?:(zweiten|2\\.)\\s+)?(${TAGE})(?![\\p{L}])`, 'iu'),
    pluralDays: new RegExp(
      `(?<![\\p{L}])(?:immer\\s+)?((?:montags|dienstags|mittwochs|donnerstags|freitags|samstags|sonnabends|sonntags)(?:\\s*(?:,|und|&|\\+|/)\\s*${TAG_R})*)(?![\\p{L}])`,
      'iu',
    ),
    dayNames: REPEAT_TAGE,
    until: /(?:bis(?:\s+(?:zum|einschließlich|inkl\.?))?|endet(?:\s+am)?)\s*$/iu,
    forPeriod: new RegExp(`(?<![\\p{L}])für\\s+(?:die\\s+(?:nächsten|kommenden)\\s+)?(\\d+|${ZAHL})\\s+(wochen?|monate?n?|jahre?n?)(?![\\p{L}])`, 'iu'),
    count: /(?<![\p{L}\d])(\d+)\s*-?\s*(?:mal|termine)(?![\p{L}])/iu,
    numbers: { ein: 1, einen: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12 },
    weekUnit: /^woche/i,
    monthUnit: /^monat/i,
  },
  greeting: /^(?:hallo|hi|hey|liebe[rs]?|sehr geehrte[rs]?|guten (?:tag|morgen|abend)|moin|servus|viele grüße|liebe grüße|beste grüße|mit freundlichen grüßen|mfg|vg|lg|danke|gruß)(?![\p{L}])/iu,
  hints: [
    'der', 'die', 'das', 'und', 'mit', 'um', 'uhr', 'am', 'im', 'morgen', 'nächsten', 'termin', 'bis', 'bei', 'für',
    'abgabe', 'treffen', 'besprechung', 'heute', 'übermorgen', 'woche', 'raum', 'ist', 'ein', 'eine',
  ],
  calendarWords:
    /^(?:jan(?:uar)?|jän(?:ner)?|feb(?:ruar)?|mär(?:z)?|apr(?:il)?|mai|jun[i]?|jul[i]?|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|nov(?:ember)?|dez(?:ember)?|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|mo|di|mi|do|fr|sa|so|heute|morgen|übermorgen|mittag|abend|nachmittag|vormittag)$/i,
};
