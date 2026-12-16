// Turns Gmail API messages into Weeklight suggestions.
// Keeps: calendar invitations sent to you, and direct requests addressed to you.
// Drops: mailing lists, newsletters, marketing and event promotions, automated mail, anything you sent,
// and messages that don't ask you to do something.
import { isPromotional, looksLikeRequest } from './request-filter.js';

const header = (message, name) =>
  (message.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

const decode = (data) => Buffer.from(String(data || ''), 'base64url').toString('utf8');

function parts(payload, out = []) {
  if (!payload) return out;
  out.push(payload);
  for (const part of payload.parts || []) parts(part, out);
  return out;
}

const emailsIn = (value) => (String(value).toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []);

function stripHtml(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

export function bodyText(message) {
  const all = parts(message.payload);
  const plain = all.find((p) => p.mimeType === 'text/plain' && p.body?.data);
  const html = all.find((p) => p.mimeType === 'text/html' && p.body?.data);
  let text = plain ? decode(plain.body.data) : html ? stripHtml(decode(html.body.data)) : message.snippet || '';
  // Drop quoted replies and signatures.
  text = text.split(/\n\s*On .{5,200}wrote:\s*\n|\n-{2,}\s*Original Message|\n>|\n--\s*\n|\nFrom: .*\nSent: /i)[0];
  return text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function calendarPart(message) {
  const part = parts(message.payload).find(
    (p) => p.mimeType === 'text/calendar' || /\.ics$/i.test(p.filename || ''),
  );
  if (!part) return null;
  if (part.body?.data) return decode(part.body.data);
  return null; // Attachment bodies need another request; the invitation's text/calendar part is usually inline.
}

export function parseIcs(text) {
  if (!text) return null;
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const method = (lines.find((l) => l.startsWith('METHOD:')) || '').slice(7).trim().toUpperCase();
  const start = lines.indexOf('BEGIN:VEVENT');
  if (start < 0) return null;
  const event = {};
  for (const line of lines.slice(start + 1)) {
    if (line === 'END:VEVENT') break;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const [name, ...params] = line.slice(0, colon).split(';');
    const value = line.slice(colon + 1);
    const key = name.toUpperCase();
    if (!(key in event)) event[key] = { value, params: params.join(';') };
  }
  const unescape = (v) => String(v || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  return {
    method,
    summary: unescape(event.SUMMARY?.value),
    location: unescape(event.LOCATION?.value),
    description: unescape(event.DESCRIPTION?.value),
    start: event.DTSTART,
    end: event.DTEND,
  };
}

// Converts an iCalendar date or date-time into { date: 'YYYY-MM-DD', time: 'HH:MM' | '' } in timeZone.
export function icsDateTime(field, timeZone) {
  if (!field?.value) return null;
  const m = field.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (!h) return { date: `${y}-${mo}-${d}`, time: '' };
  if (!z) return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}` }; // Floating or TZID time: keep the wall clock.
  const instant = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi));
  return localParts(instant, timeZone);
}

function localParts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export const REQUEST_PATTERNS = [
  /\b(can|could|would|will) you\b/i,
  /\bplease\b/i,
  /\bneed(s|ed)? (you|your|to|from you)\b/i,
  /\blet me know\b/i,
  /\b(reminder|deadline|due|rsvp|sign[- ]?up|confirm|approve|review|send (me|us|over))\b/i,
  /\b(are|is) you(r)? (available|able|free)\b/i,
  /\bby (mon|tues|wednes|thurs|fri|satur|sun)day\b/i,
];

export function classifyMessage(message, ownerAddresses) {
  const owners = ownerAddresses.map((a) => String(a).toLowerCase()).filter(Boolean);
  const from = emailsIn(header(message, 'From'))[0] || '';
  const to = emailsIn(header(message, 'To'));
  const cc = emailsIn(header(message, 'Cc'));
  const labels = message.labelIds || [];
  const precedence = header(message, 'Precedence').toLowerCase();
  const autoSubmitted = header(message, 'Auto-Submitted').toLowerCase();
  const bulk =
    Boolean(header(message, 'List-Id') || header(message, 'List-Unsubscribe')) ||
    ['bulk', 'list', 'junk'].includes(precedence) ||
    (autoSubmitted && autoSubmitted !== 'no') ||
    /(^|[._-])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|newsletter)([._-]|@)/i.test(from) ||
    labels.some((l) => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'CATEGORY_UPDATES'].includes(l));
  if (owners.includes(from)) return { keep: false, bulk: false };
  // Mass mail and promotions are dropped first, even when they carry a calendar invitation.
  if (bulk) return { keep: false, bulk: true };
  const ics = parseIcs(calendarPart(message));
  const subject = header(message, 'Subject');
  const body = bodyText(message);
  if (isPromotional(`${subject}\n${body}\n${ics?.description || ''}`)) return { keep: false, bulk: true };
  const toMe = to.some((a) => owners.includes(a));
  const ccMe = cc.some((a) => owners.includes(a)) && to.length + cc.length <= 6;
  if (ics && ics.method !== 'CANCEL' && ics.method !== 'REPLY' && (toMe || ccMe)) {
    return { keep: true, bulk: false, kind: 'event', ics };
  }
  if (!toMe && !ccMe) return { keep: false, bulk: false };
  // Sent to a big group: only keep it when it clearly asks you by name or is a direct ask.
  if (to.length + cc.length > 8) return { keep: false, bulk: true };
  return looksLikeRequest(`${subject}\n${body}`)
    ? { keep: true, bulk: false, kind: 'task' }
    : { keep: false, bulk: false };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const pad = (n) => String(n).padStart(2, '0');

// Finds the first date mentioned in text, relative to the email's date.
export function findDate(text, received, timeZone) {
  const today = localParts(received, timeZone).date;
  const [ty, tm, td] = today.split('-').map(Number);
  const base = new Date(Date.UTC(ty, tm - 1, td));
  const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const future = (m, d, y) => {
    let year = y ? (y < 100 ? 2000 + y : y) : ty;
    let date = new Date(Date.UTC(year, m - 1, d));
    if (!y && date < base - 30 * 86400000) date = new Date(Date.UTC(year + 1, m - 1, d));
    return date.getUTCMonth() === m - 1 ? iso(date) : null;
  };
  let m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = text.match(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i,
  );
  if (m) return future(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2], m[3] ? +m[3] : 0);
  m = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m && +m[1] <= 12 && +m[2] <= 31) return future(+m[1], +m[2], m[3] ? +m[3] : 0);
  if (/\btomorrow\b/i.test(text)) return iso(new Date(base.getTime() + 86400000));
  if (/\btoday\b|\btonight\b/i.test(text)) return today;
  m = text.match(/\b(?:by|on|this|next|before)\s+(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/i);
  if (m) {
    const target = WEEKDAYS.indexOf(m[1].slice(0, 3).toLowerCase());
    let diff = (target - base.getUTCDay() + 7) % 7 || 7;
    return iso(new Date(base.getTime() + diff * 86400000));
  }
  return '';
}

const cleanSubject = (s) => String(s || '').replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, '').trim() || 'Email request';

export function buildSuggestion(message, verdict, { timeZone }) {
  const received = new Date(Number(message.internalDate || Date.now()));
  const subject = header(message, 'Subject');
  const fromHeader = header(message, 'From');
  const from = fromHeader.replace(/\s*<[^>]+>\s*/, '').replace(/"/g, '').trim() || emailsIn(fromHeader)[0] || '';
  const body = bodyText(message).slice(0, 1200);
  const base = {
    id: message.id,
    threadId: message.threadId,
    subject,
    from,
    snippet: message.snippet || '',
    body,
    receivedAt: received.getTime(),
    url: `https://mail.google.com/mail/u/0/#all/${message.id}`,
  };
  if (verdict.kind === 'event') {
    const ics = verdict.ics;
    const start = icsDateTime(ics.start, timeZone);
    const end = icsDateTime(ics.end, timeZone);
    const allDay = Boolean(start && !start.time);
    return {
      ...base,
      request: {
        kind: allDay ? 'task' : 'event',
        title: ics.summary || cleanSubject(subject),
        date: start?.date || '',
        start: start?.time || '',
        end: end && end.date === start?.date ? end.time : '',
        allDay,
        location: ics.location || '',
        notes: (ics.description || body).slice(0, 600),
      },
    };
  }
  return {
    ...base,
    request: {
      kind: 'task',
      title: cleanSubject(subject),
      date: findDate(`${subject}\n${body}`, received, timeZone),
      start: '',
      end: '',
      allDay: false,
      location: '',
      notes: body.slice(0, 600),
    },
  };
}
