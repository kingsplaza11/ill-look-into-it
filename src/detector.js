/**
 * "I'll Look Into It" — commitment detector.
 *
 * Finds casual promises in comment text ("I'll check", "let me look into it",
 * "will follow up by Friday") and estimates when they're due. Also detects
 * when a later comment from the same person likely fulfils a promise.
 *
 * Pure JavaScript, no Forge dependencies, so it can be unit-tested anywhere.
 */

// ---------------------------------------------------------------------------
// Commitment patterns. Each has a kind (used for UI labels) and a base weight.
// Patterns are matched against a single sentence, case-insensitive.
// ---------------------------------------------------------------------------
// Optional filler words between "I'll" and the verb ("I'll also check", "I'll quickly fix").
const F = "(?:\\s+(?:also|just|quickly|definitely|then|now|first|personally|try to|go ahead and))*";
const SUBJ = `(?:i'?ll|i will|i'?m going to|i am going to|let me)${F}`;
const SUBJ_WILL = `(?:i'?ll|i will|i'?m going to|i am going to|will)${F}`;
const SUBJ_NOLET = `(?:i'?ll|i will|i'?m going to|i am going to)${F}`;
const rx = (src) => new RegExp(src, 'i');

const PATTERNS = [
  // Investigation promises
  { kind: 'investigate', weight: 0.95, re: rx(`\\b${SUBJ}\\s+(take a look|have a look|look into|look at|dig into|investigate|check|double[- ]check|verify|confirm|find out|figure out|debug|test|review|triage)\\b`) },
  // Follow-up / reply promises
  { kind: 'follow-up', weight: 0.9, re: rx(`\\b${SUBJ_WILL}\\s+(follow up|circle back|get back to (you|you all|everyone|the team)|revert|update (you|this|the ticket|the thread)|keep (you|everyone) (posted|updated|in the loop)|report back|loop back)\\b`) },
  // Delivery promises
  { kind: 'deliver', weight: 0.85, re: rx(`\\b${SUBJ_NOLET}\\s+(send|share|write|draft|prepare|create|open|raise|file|add|fix|patch|update|deploy|ship|merge|push|upload|document|schedule|book|set up|setup|handle|sort out|take care of)\\b`) },
  // Ownership claims
  { kind: 'ownership', weight: 0.85, re: /\b(i'?ll take (this|it|that|care of (it|this|that))|leave it with me|i'?ve got (this|it)|on it\b|assign (it|this) to me|i can take (this|it|that)|i'?ll own (this|it))/i },
  // Shorthand with an explicit time ("will do by EOD", "will check tomorrow")
  { kind: 'follow-up', weight: 0.7, re: /^\s*(will (do|check|look|update|fix|send|share)|noted,? will)\b/i },
];

// Sentences that look like commitments but aren't.
const NEGATIONS = /\b(i won'?t|i will not|i'?ll not|i can'?t|i cannot|i'?m not going to|i am not going to|never)\b/i;
const HYPOTHETICAL = /\b(i would|i'?d|i could|i might|maybe i'?ll|perhaps i'?ll)\b/i;
const CONDITIONAL = /^\s*(if|unless|once|when|in case)\b|\b(if you|if it|if this|if that|if we|if needed|if possible|if nobody|if no one)\b/i;
const PAST_DONE = /\b(i looked into|i checked|i fixed|i sent|i shared|i updated|i investigated|already (did|done|fixed|sent|checked))\b/i;

// Signals that a later comment fulfils an earlier promise.
const FULFILMENT = /\b(done|fixed|checked|verified|tested|reviewed|investigated|confirmed|looks (fine|good)|works now|working now|resolved|updated|deployed|merged|shipped|sent|shared|attached|written|wrote|added|created|posted|published|linked|completed|finished|wrapped up|set up|delivered|uploaded|documented|scheduled|booked|here'?s|here is|found (it|the|that)|looked into (it|this)|checked (it|this|and)|turns out|root cause|pr\s*#?\d+|pull request|closing (this|it)|all good|sorted)\b/i;

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

/** Remove quoted replies, code blocks and inline code so we don't match them. */
function cleanText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')        // fenced code
    .replace(/\{code[^}]*\}[\s\S]*?\{code\}/g, ' ') // Jira wiki code
    .replace(/\{quote\}[\s\S]*?\{quote\}/g, ' ')    // Jira wiki quote
    .replace(/`[^`]*`/g, ' ')               // inline code
    .split('\n')
    .filter((line) => !/^\s*>/.test(line))  // email/markdown quotes
    .join('\n')
    .replace(/[’‘]/g, "'");                  // smart apostrophes
}

/** Split text into sentences, keeping it simple and predictable. */
// "I'll check the logs today and I'll also update the runbook by Friday" is two
// promises with two due dates, so split before a joined second commitment.
const CLAUSE_SPLIT = /\s*[,;]?\s+(?:and|then|plus|also|but)\s+(?=(?:also\s+|then\s+)?(?:i'?ll|i will|i'?m going to|i am going to|let me)\b)|\s*;\s*/i;

function splitSentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .flatMap((s) => s.split(CLAUSE_SPLIT))
    .map((s) => (s || '').trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Due-date hints
// ---------------------------------------------------------------------------
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// --- Time-zone helpers (no libraries; uses the runtime's Intl data) ---------

/** Calendar parts of an instant as seen in a time zone. */
function localParts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23', weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour, minute: +p.minute, second: +p.second, weekday };
}

/** The UTC instant for a wall-clock time in a time zone (handles DST). */
function zonedTime(y, m, d, hour, minute, timeZone) {
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  const offsetAt = (t) => {
    const p = localParts(new Date(t), timeZone);
    return Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute, p.second) - t;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t); // second pass settles DST edges
  return new Date(t);
}

/** 5 pm local, `days` calendar days after the comment's local date. */
function endOfLocalDay(now, days, timeZone) {
  const p = localParts(now, timeZone);
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d + days)); // normalizes month/year rollover
  return zonedTime(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 17, 0, timeZone);
}

function safeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

/**
 * Extract a due date from a sentence relative to when the comment was made,
 * in the commenter's time zone. Deadlines are 5 pm local; a deadline is never
 * earlier than the comment itself ("today" said at 9 pm means 11:59 pm).
 * Returns { due: Date, hint: string|null, explicit: boolean }.
 * With no hint, defaults to `defaultDays` days (a casual-promise window).
 */
function extractDue(sentence, createdAt, defaultDays = 3, timeZone = 'UTC') {
  const tz = safeZone(timeZone || 'UTC');
  const now = new Date(createdAt);
  const s = sentence.toLowerCase();
  const weekday = localParts(now, tz).weekday;
  const at = (days, hint, explicit = true) => {
    let due = endOfLocalDay(now, days, tz);
    if (due <= now) {
      const p = localParts(now, tz);
      due = zonedTime(p.y, p.m, p.d, 23, 59, tz);
      if (due <= now) due = new Date(now.getTime() + 2 * 3600 * 1000);
    }
    return { due, hint, explicit };
  };

  if (/\b(asap|right away|right now|shortly|in a bit|in a few (mins|minutes))\b/.test(s)) {
    return { due: new Date(now.getTime() + 24 * 3600 * 1000), hint: 'asap', explicit: true };
  }
  if (/\b(today|tonight|this (morning|afternoon|evening)|eod|end of (the )?day|cob)\b/.test(s)) {
    return at(0, 'today');
  }
  if (/\b(tomorrow|tmrw|tmr)\b/.test(s)) return at(1, 'tomorrow');

  const inN = s.match(/\bin (\d+|a couple of|a few) (day|days|week|weeks)\b/);
  if (inN) {
    const n = /^\d+$/.test(inN[1]) ? parseInt(inN[1], 10) : inN[1] === 'a few' ? 3 : 2;
    return at(inN[2].startsWith('week') ? n * 7 : n, inN[0]);
  }
  if (/\b(eow|end of (the )?week|this week|by the weekend)\b/.test(s)) {
    return at((5 - weekday + 7) % 7, 'end of week');
  }
  if (/\bnext week\b/.test(s)) {
    return at(((5 - weekday + 7) % 7) + 7, 'next week');
  }
  for (let i = 0; i < WEEKDAYS.length; i++) {
    const m = s.match(new RegExp(`\\b(by |on |before |this |next )?${WEEKDAYS[i]}\\b`));
    if (m) {
      let diff = (i - weekday + 7) % 7;
      if (diff === 0) diff = 7;
      if (m[1] && m[1].trim() === 'next' && diff < 7) diff += 7;
      return at(diff, m[0].trim());
    }
  }
  return at(defaultDays, null, false);
}

// ---------------------------------------------------------------------------
// Main API
// ---------------------------------------------------------------------------

/**
 * Detect commitments in one comment.
 * @param {string} text        Plain-text comment body.
 * @param {object} [opts]
 * @param {string|Date} [opts.createdAt]  When the comment was posted.
 * @param {number} [opts.minConfidence=0.6]
 * @param {number} [opts.defaultDays=3]   Due window when no time is mentioned.
 * @param {string} [opts.timeZone='UTC']  Commenter's IANA time zone, e.g. 'Africa/Lagos'.
 * @returns {Array<{kind, sentence, confidence, due, dueHint, explicitDue}>}
 */
function detectCommitments(text, opts = {}) {
  const createdAt = opts.createdAt ? new Date(opts.createdAt) : new Date();
  const minConfidence = opts.minConfidence ?? 0.6;
  const results = [];

  for (const sentence of splitSentences(cleanText(text))) {
    if (sentence.endsWith('?')) continue;          // "Should I look into it?"
    if (NEGATIONS.test(sentence)) continue;
    if (PAST_DONE.test(sentence)) continue;

    const match = PATTERNS.find((p) => p.re.test(sentence));
    if (!match) continue;
    // Shorthand pattern only counts when a time is attached ("will do by EOD").
    const dueInfo = extractDue(sentence, createdAt, opts.defaultDays, opts.timeZone);
    if (match.weight < 0.75 && !dueInfo.explicit) continue;

    let confidence = match.weight;
    if (HYPOTHETICAL.test(sentence)) confidence -= 0.35;
    if (CONDITIONAL.test(sentence)) confidence -= 0.25;
    if (dueInfo.explicit) confidence += 0.05;
    confidence = Math.max(0, Math.min(1, Number(confidence.toFixed(2))));
    if (confidence < minConfidence) continue;

    results.push({
      kind: match.kind,
      sentence,
      confidence,
      due: dueInfo.due.toISOString(),
      dueHint: dueInfo.hint,
      explicitDue: dueInfo.explicit,
    });
  }
  // "Leave it with me. I'll dig into the logs today." is one commitment: the
  // specific promise replaces the generic ownership claim.
  const specific = results.filter((r) => r.kind !== 'ownership');
  return specific.length ? specific : results;
}

/**
 * Does a later comment look like it fulfils an earlier promise?
 * Only call this for comments by the same author on the same issue/page.
 */
function looksFulfilled(laterText) {
  // Ignore sentences that are themselves promises ("I'm going to set up…"):
  // a promise about the future isn't evidence that past work is done.
  const text = splitSentences(cleanText(laterText))
    .filter((sentence) => !PATTERNS.some((p) => p.re.test(sentence)))
    .join(' ');
  if (!FULFILMENT.test(text)) return false;
  // "Not fixed yet" / "haven't checked" shouldn't count.
  if (/\b(not|n't|still)\s+(yet\s+)?(done|fixed|resolved|checked|sent|sorted)\b/i.test(text)) return false;
  return true;
}

// Words too generic to tell promises apart ("update" stays: it's often the topic).
const STOP = new Set(('i ill will im going let me my we our you your the a an and also then to of in on at by for with ' +
  'from into it its this that these those is was be been are were have has had do did done just now all good ' +
  'look looked looking check checked dig take took get got make made sure fixed fix fixes resolved sorted here heres ' +
  'today tonight tomorrow week next monday tuesday wednesday thursday friday saturday sunday eod asap ' +
  'follow followed up back found turns out root cause pr pull request thanks thank ok okay yes no not').split(' '));

const stem = (w) => w.replace(/(ing|ed|es|s)$/, '');

/** Content words of a text, lightly stemmed. */
export function topicWords(text) {
  return new Set(
    cleanText(text)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w))
      .map(stem)
  );
}

/**
 * What a follow-up comment does to a person's open promises on the same issue.
 *  - Mentions what some promises were about ("Dashboard updated") → those are kept.
 *  - Vague ("Fixed!", "Done, PR #142") with exactly one open promise → that one is kept.
 *  - Vague with several open promises → none are closed; they're flagged
 *    "Looks done?" for the person to confirm, so we never guess wrong.
 * @returns {{kept: object[], maybe: object[]}}
 */
export function fulfilmentTargets(laterText, openPromises) {
  if (!openPromises.length || !looksFulfilled(laterText)) return { kept: [], maybe: [] };
  const words = topicWords(laterText);
  const matched = openPromises.filter((p) => [...topicWords(p.sentence)].some((w) => words.has(w)));
  if (matched.length) return { kept: matched, maybe: [] };
  if (openPromises.length === 1) return { kept: openPromises, maybe: [] };
  return { kept: [], maybe: openPromises };
}

/**
 * Commitment status for UI and nudges.
 * @returns 'open' | 'due-soon' | 'overdue'
 */
function statusOf(commitment, now = new Date(), dueSoonHours = 24) {
  const due = new Date(commitment.due).getTime();
  const t = new Date(now).getTime();
  if (t > due) return 'overdue';
  if (due - t <= dueSoonHours * 3600 * 1000) return 'due-soon';
  return 'open';
}

export { detectCommitments, looksFulfilled, statusOf, extractDue, cleanText, splitSentences, localParts };