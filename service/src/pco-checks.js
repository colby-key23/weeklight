// The to-do list for each upcoming Planning Center plan, one line per group of the order of service,
// plus one line per team. Colby chose the groups and the rules (2026-12-20):
//
// Traditional: Hymns, Readings, Sermon, Creed, Confession, Greeting
// Mid-Week:    Hymns, Readings, Sermon, Creed, Confession, Greeting, Welcome
// Contemporary: Songs, Readings, Sermon, Creed, Confession, Welcome
// Blended:     Songs, Readings, Sermon, Creed, Confession
//
// Hymns/Songs: done when every slot has a song (a song item, or a hymn with its verses in the notes).
// Readings: done when each reading has text (description or details) that differs from the template's
//   starting text, or a Bible reference in its title.
// Sermon: done when a .pptx file is attached to the Sermon item.
// Creed: Traditional and Mid-Week check it off by hand; Contemporary and Blended are done once the
//   "Creed" placeholder is replaced.
// Confession and Greeting: Traditional is done when the title ends with a dash and a number
//   ("Confession and Absolution - 2"); elsewhere when text is filled in (different from the template's).
// Welcome (Welcome or Stationary Slides): done when its text differs from the template's starting text.
// Teams: done when nobody is still needed, nobody is waiting to accept, and someone accepted.
// Due (Colby, 2026-12-20), counted back from the service day, Mid-Week included:
//   Servants: the Thursday before. Confession and Creed: the Monday before.
//   Sermon slides: the Wednesday before. Contemporary readings: the Monday before.
//   Everything else: the Thursday two weeks before (Thursday, Dec 31 for Sunday, Jan 10).

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');

export function localDate(iso, timeZone) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(new Date(iso)); // YYYY-MM-DD
}

function shift(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + days * DAY);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function twoWeeksBefore(serviceDate) {
  return shift(serviceDate, -14);
}

export function mondayBefore(serviceDate) {
  const [y, m, d] = serviceDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sunday … 6 Saturday
  return shift(serviceDate, -((dow - 1 + 7) % 7 || 7));
}

// The Thursday before the service, and the Thursday a week before that.
export function thursdayBefore(serviceDate) {
  const [y, m, d] = serviceDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return shift(serviceDate, -((dow - 4 + 7) % 7 || 7));
}
export const thursdayTwoWeeksBefore = (serviceDate) => shift(thursdayBefore(serviceDate), -7);

// The Wednesday before the service (a week earlier when the service itself is on a Wednesday).
export function wednesdayBefore(serviceDate) {
  const [y, m, d] = serviceDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return shift(serviceDate, -((dow - 3 + 7) % 7 || 7));
}

export function ruleSetFor(serviceTypeName) {
  const name = String(serviceTypeName || '');
  if (/traditional/i.test(name)) return 'traditional';
  if (/contemporary/i.test(name)) return 'contemporary';
  if (/mid-?\s*week/i.test(name)) return 'midweek';
  if (/blended/i.test(name)) return 'blended';
  return 'other';
}

const text = (value) => String(value || '').trim();
const plain = (value) =>
  text(String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
const itemText = (item) => plain([item.description, item.htmlDetails].filter(Boolean).join(' '));

// Traditional hymns are plain items named for the hymn, with the verses in the notes ("vs. 1,3").
const VERSES = /^\s*(vs?|verses?)\.?\s*\d/i;
const SONG_WORD = /\b(song|hymn)s?\b/i;
const NOT_A_SONG = /song of thanksgiving/i;

const OT_BOOKS =
  'genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|[12] samuel|[12] kings|[12] chronicles|ezra|nehemiah|esther|job|proverbs|ecclesiastes|song of (solomon|songs)|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi';
const NT_LETTERS =
  'acts|romans|[12] corinthians|galatians|ephesians|philippians|colossians|[12] thessalonians|[12] timothy|titus|philemon|hebrews|james|[12] peter|[123] john|jude|revelation';
const REF = '\\s+\\d+(\\s*:\\s*\\d+)?';
const OT_REF = new RegExp(`^(${OT_BOOKS})${REF}`, 'i');
const PSALM_REF = new RegExp(`^psalms?${REF}`, 'i');
const GOSPEL_REF = new RegExp(`^(matthew|mark|luke|john)${REF}`, 'i');
const EPISTLE_REF = new RegExp(`^(${NT_LETTERS})${REF}`, 'i');

const READINGS = [
  { pattern: /sermon (text|reading)/i },
  { pattern: /old testament|first reading/i, ref: OT_REF },
  { pattern: /^psalm (reading|of the day)$|^psalm$/i, ref: PSALM_REF },
  { pattern: /^(holy )?gospel\b|gospel reading/i, ref: GOSPEL_REF },
  { pattern: /epistle|second reading/i, ref: EPISTLE_REF },
];

// The name an item goes by, steady from week to week ("Confession and Absolution - 2" → "Confession and Absolution").
export function elementName(title) {
  const cleaned = text(title)
    .split(/\s[-–—]\s|:\s/)[0]
    .replace(/\s*[-–—]\s*\d*\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled item';
}
export const nameKey = (title) =>
  elementName(title)
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const GROUPS = {
  traditional: ['songs', 'readings', 'sermon', 'creed', 'confession', 'greeting'],
  midweek: ['songs', 'readings', 'sermon', 'creed', 'confession', 'greeting', 'welcome'],
  contemporary: ['songs', 'readings', 'sermon', 'creed', 'confession', 'welcome'],
  blended: ['songs', 'readings', 'sermon', 'creed', 'confession'],
  other: ['songs', 'readings', 'sermon', 'creed', 'confession'],
};
export const groupsFor = (serviceType) => GROUPS[ruleSetFor(serviceType)];
const hymnKinds = new Set(['traditional', 'midweek']);
export const groupLabel = (key, serviceType) =>
  ({
    songs: hymnKinds.has(ruleSetFor(serviceType)) ? 'Hymns' : 'Songs',
    readings: 'Readings',
    sermon: 'Sermon',
    creed: 'Creed',
    confession: 'Confession',
    greeting: 'Greeting',
    welcome: 'Welcome',
  })[key];

export function groupOf(item) {
  if (item.itemType === 'header') return null;
  const title = text(item.title);
  if (item.itemType === 'song') return 'songs';
  if (READINGS.some((r) => r.pattern.test(title) || (r.ref && r.ref.test(title)))) return 'readings';
  if (/^sermon$/i.test(title)) return 'sermon';
  if (/creed/i.test(title)) return 'creed';
  if (/confession/i.test(title)) return 'confession';
  if (/^greeting/i.test(title)) return 'greeting';
  if (/^welcome$|^stationary slides?$/i.test(title)) return 'welcome';
  if (VERSES.test(text(item.description))) return 'songs';
  if (SONG_WORD.test(title) && !NOT_A_SONG.test(title)) return 'songs';
  return null;
}

// Text counts as filled in only when it is more than the template's starting text.
function hasOwnText(item, starters) {
  const own = itemText(item);
  if (!own) return false;
  const start = starters?.get(nameKey(item.title)) || [];
  return !start.some((t) => plain(t) === own);
}
const dashNumber = (title) => /[-–—]\s*\d+\s*$/.test(text(title));
const pickedSong = (item) => item.itemType === 'song' || VERSES.test(text(item.description));
const hasRef = (title) => READINGS.some((r) => r.ref && r.ref.test(text(title)));

function line(key, serviceType, due, parts) {
  return { id: `group:${key}`, key, group: groupLabel(key, serviceType), title: groupLabel(key, serviceType), due, ...parts };
}
const countDetail = (done, total, word) => (total === 1 ? null : `${done} of ${total} ${word}`);

// items: [{ id, title, itemType, description, htmlDetails, hasSlides }] in service order
// starters: Map of item name → template starting texts
export function tasksForPlan({ serviceType, serviceDate, items, people, needed, teamNames = [], starters = new Map() }) {
  if (!serviceDate) return { elements: [], teams: [] };
  const kind = ruleSetFor(serviceType);
  const early = thursdayTwoWeeksBefore(serviceDate);
  const monday = mondayBefore(serviceDate);
  const lateKind = kind === 'contemporary';
  const byGroup = new Map();
  for (const item of items) {
    const key = groupOf(item);
    if (!key || !GROUPS[kind].includes(key)) continue;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(item);
  }
  const elements = [];
  for (const key of GROUPS[kind]) {
    const list = byGroup.get(key);
    if (!list) continue;
    if (key === 'songs') {
      const done = list.filter(pickedSong).length;
      const word = groupLabel(key, serviceType).toLowerCase();
      elements.push(line(key, serviceType, early, {
        done: done === list.length,
        detail: `${done} of ${list.length} ${word} picked`,
      }));
    } else if (key === 'readings') {
      const done = list.filter((i) => hasRef(i.title) || hasOwnText(i, starters)).length;
      elements.push(line(key, serviceType, lateKind ? monday : early, {
        done: done === list.length,
        detail: countDetail(done, list.length, 'readings in') || (done ? 'Reading is in' : 'Reading text not added yet'),
      }));
    } else if (key === 'sermon') {
      const done = list.every((i) => i.hasSlides);
      elements.push(line(key, serviceType, wednesdayBefore(serviceDate), {
        done,
        detail: done ? 'Slides attached' : 'No .pptx slides on the Sermon yet',
      }));
    } else if (key === 'creed') {
      if (kind === 'traditional' || kind === 'midweek') {
        elements.push(line(key, serviceType, monday, { done: false, manual: true, detail: '' }));
      } else {
        const placeholder = list.some((i) => /^creed$/i.test(text(i.title)));
        elements.push(line(key, serviceType, monday, {
          done: !placeholder,
          detail: placeholder ? '“Creed” is still the placeholder' : 'Chosen',
        }));
      }
    } else if (key === 'confession' || key === 'greeting') {
      const byTitle = kind === 'traditional';
      const done = list.filter((i) => (byTitle ? dashNumber(i.title) : hasOwnText(i, starters))).length;
      elements.push(line(key, serviceType, key === 'confession' ? monday : early, {
        done: done === list.length,
        detail:
          done === list.length
            ? 'Ready'
            : byTitle
              ? 'Title needs a dash and number, like “- 2”'
              : 'Text not filled in yet',
      }));
    } else if (key === 'welcome') {
      const done = list.some((i) => hasOwnText(i, starters));
      elements.push(line(key, serviceType, early, { done, detail: done ? 'Ready' : 'Text not filled in yet' }));
    }
  }
  return { elements, teams: teamsFor(teamNames, people, needed, thursdayBefore(serviceDate)) };
}

function teamsFor(teamNames, people, needed, due) {
  const names = [];
  const add = (name) => {
    const clean = text(name) || 'Other';
    if (!names.some((n) => n.toLowerCase() === clean.toLowerCase())) names.push(clean);
  };
  teamNames.forEach(add);
  people.forEach((p) => add(p.team));
  needed.forEach((n) => add(n.team));
  const same = (a, b) => text(a || 'Other').toLowerCase() === b.toLowerCase();
  return names.map((name) => {
    const members = people.filter((p) => same(p.team, name));
    const accepted = members.filter((p) => p.status === 'C').length;
    const waiting = members.filter((p) => p.status !== 'C' && p.status !== 'D').length;
    const declined = members.filter((p) => p.status === 'D').length;
    const open = needed
      .filter((n) => same(n.team, name))
      .reduce((sum, n) => sum + Math.max(0, Number(n.quantity || 0)), 0);
    const parts = [];
    if (accepted) parts.push(`${accepted} accepted`);
    if (waiting) parts.push(`${waiting} waiting to accept`);
    if (open) parts.push(`${open} still needed`);
    if (declined) parts.push(`${declined} declined`);
    return {
      id: `team:${name.toLowerCase()}`,
      key: `team:${name.toLowerCase()}`,
      group: name,
      title: name,
      due,
      done: accepted > 0 && waiting === 0 && open === 0,
      detail: parts.join(' · ') || 'Nobody scheduled yet',
    };
  });
}
