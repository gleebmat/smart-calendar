import type { Chrono } from 'chrono-node';
import * as chronoEn from 'chrono-node/en';
import type { LanguagePack } from '../types';
import { withDottedDates, words } from './common';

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

export const en: LanguagePack = {
  code: 'en',
  label: 'English',
  chrono: withDottedDates(europeanEnglish()),
  deadlineBefore: new RegExp(`\\b(?:${words(deadlineCues)})\\s*[:\\-–]?\\s*(?:on\\s+|the\\s+)?$`, 'i'),
  deadlineNouns: /\b(?:deadline|due date|submission|hand[- ]?in|expir(?:es|y|ation))\b/i,
  labels: {
    title: ['subject', 'title', 'event', 'what', 'topic', 'summary'],
    when: ['date', 'time', 'when', 'date and time', 'date & time', 'start', 'starts', 'begins'],
    location: ['location', 'where', 'place', 'venue', 'address', 'room'],
  },
  locationPrepositions: ['at', 'in', '@'],
  edgeWords: [
    'on', 'at', 'from', 'by', 'until', 'till', 'to', 'for', 'in', 'is', 'are', 'and', 'due', 'starts',
    'starting', 'between', 'this', 'next', 'coming', 'scheduled', 'will', 'be', 'take', 'place', 'takes',
    'of', 'about', 'around', 'approx', 'approximately',
  ],
  duration: /^\s*[,(]?\s*(?:for|lasting|duration:?)?\s*(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)(?![\p{L}])\s*\)?/iu,
  hourUnits: /^h/i,
  leadingNoise:
    /^(?:(?:just\s+)?(?:a\s+)?(?:quick\s+|friendly\s+)?reminder(?:\s*[:\-–,]|\s+that|\s+about|\s+of|\s+for)?|don'?t forget(?:\s+(?:about|that))?|please note(?:\s+that)?|fyi[:,]?|we(?:'ll| will)? have|there(?:'s| is| will be)|i(?:'d| would) like to invite you to|you(?:'re| are) invited to|join us for|invitation(?:\s+to|\s*:)?)\s+/i,
  greeting: /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|thanks|thank you|best|regards|kind regards|best regards|cheers|sincerely)\b/i,
  hints: [
    'the', 'and', 'with', 'at', 'on', 'for', 'meeting', 'tomorrow', 'today', 'next', 'pm', 'am', 'due',
    'call', 'lunch', 'dinner', 'deadline', 'week', 'from', 'until', 'room',
  ],
  calendarWords:
    /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|today|tomorrow|tonight|noon|midnight|night|morning|evening|afternoon)$/i,
};
