import * as chronoDe from 'chrono-node/de';
import type { LanguagePack } from '../types';
import { withDottedDates, words } from './common';

// Only words that can be cut from the title. Nouns like "Abgabe" stay in it (see deadlineNouns).
const deadlineCues = [
  'bis', 'bis zum', 'bis zur', 'bis spätestens', 'spätestens', 'spätestens am', 'spätestens bis', 'fällig',
  'fällig am', 'vor',
];

export const de: LanguagePack = {
  code: 'de',
  label: 'Deutsch',
  chrono: withDottedDates(chronoDe.casual.clone()),
  deadlineBefore: new RegExp(`(?:^|[^\\p{L}])(?:${words(deadlineCues)})\\s*[:\\-–]?\\s*(?:zum\\s+|am\\s+|den\\s+)?$`, 'iu'),
  deadlineNouns: /(?:^|[^\p{L}])(?:abgabe|frist|deadline|einsendeschluss|anmeldeschluss|abgabetermin|fällig)/iu,
  labels: {
    title: ['betreff', 'titel', 'thema', 'was', 'veranstaltung', 'termin', 'anlass'],
    when: ['datum', 'zeit', 'uhrzeit', 'wann', 'beginn', 'datum und uhrzeit', 'datum/uhrzeit', 'start'],
    location: ['ort', 'wo', 'raum', 'adresse', 'treffpunkt', 'veranstaltungsort'],
  },
  // "bei"/"beim" are left out on purpose: "Termin beim Zahnarzt" is a title, not a place.
  locationPrepositions: ['im', 'in der', 'in dem', '@'],
  edgeWords: [
    'am', 'um', 'ab', 'von', 'vom', 'bis', 'zum', 'zur', 'an', 'für', 'im', 'in', 'und', 'ist', 'findet', 'statt',
    'nächsten', 'nächste', 'nächster', 'diesen', 'diese', 'dieser', 'kommenden', 'kommende', 'gegen', 'ca',
    'spätestens', 'fällig', 'den', 'beginnt', 'startet',
  ],
  duration: /^\s*[,(]?\s*(?:für|dauer:?|ca\.?)?\s*(\d+(?:[.,]\d+)?)\s*(stunden?|std\.?|h|minuten|min\.?)(?![\p{L}])\s*\)?/iu,
  hourUnits: /^(?:h|std|stunde)/i,
  leadingNoise:
    /^(?:(?:kurze\s+|kleine\s+)?erinnerung(?:\s*[:\-–,]|\s+an)?|nicht vergessen[:,]?|denk(?:t)?\s+(?:bitte\s+)?an|wir haben|es gibt|hiermit lade ich (?:dich|euch|sie) (?:herzlich )?(?:ein\s+)?(?:zu|zum|zur)|einladung(?:\s+(?:zu|zum|zur)|\s*:)?)\s+/iu,
  greeting: /^(?:hallo|hi|hey|liebe[rs]?|sehr geehrte[rs]?|guten (?:tag|morgen|abend)|moin|servus|viele grüße|liebe grüße|beste grüße|mit freundlichen grüßen|mfg|vg|lg|danke|gruß)(?![\p{L}])/iu,
  hints: [
    'der', 'die', 'das', 'und', 'mit', 'um', 'uhr', 'am', 'im', 'morgen', 'nächsten', 'termin', 'bis', 'bei', 'für',
    'abgabe', 'treffen', 'besprechung', 'heute', 'übermorgen', 'woche', 'raum', 'ist', 'ein', 'eine',
  ],
  calendarWords:
    /^(?:jan(?:uar)?|jän(?:ner)?|feb(?:ruar)?|mär(?:z)?|apr(?:il)?|mai|jun[i]?|jul[i]?|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|nov(?:ember)?|dez(?:ember)?|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|mo|di|mi|do|fr|sa|so|heute|morgen|übermorgen|mittag|abend|nachmittag|vormittag)$/i,
};
