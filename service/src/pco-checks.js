// The to-do list for each upcoming Planning Center plan.
// Every element of the order of service (headers aside) and every team becomes one line.
//
// Elements:
//   Songs: done once a song is picked (an empty "Opening Song" style slot is not done).
//   Readings (Old Testament, Psalm, Epistle, Gospel, Sermon text): done once the reading text is added.
//   Contemporary "Creed": not done while the placeholder is still there.
//   Everything else: the person checks it off by hand in Weeklight.
// Teams: done when nobody is still needed, nobody is waiting to accept, and at least one person accepted.
// Due: two weeks before the service. Contemporary sermon reading and announcements: the Monday before.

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

export function ruleSetFor(serviceTypeName) {
  const name = String(serviceTypeName || '');
  if (/traditional/i.test(name)) return 'traditional';
  if (/contemporary/i.test(name)) return 'contemporary';
  if (/mid-?\s*week/i.test(name)) return 'midweek';
  if (/blended/i.test(name)) return 'blended';
  return 'other';
}

const text = (value) => String(value || '').trim();
const firstLine = (value) => text(value).split(/\n/)[0].slice(0, 80);
const filled = (item) => Boolean(item && (text(item.description) || /\d+\s*:\s*\d+/.test(item.title)));

const SONG_SLOT =
  /^((opening|closing|sending|gathering|offering|communion|worship|sermon( wrap[- ]?up)?|entrance|recessional) (song|hymn)s?|song|hymn|hymn of the day)(\s*#?\s*\d+)?$/i;
// Traditional hymns are plain items named for the hymn, with the verses in the notes ("vs. 1,3").
const VERSES = /^\s*(vs?|verses?)\.?\s*\d/i;

const OT_BOOKS =
  'genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|[12] samuel|[12] kings|[12] chronicles|ezra|nehemiah|esther|job|proverbs|ecclesiastes|song of (solomon|songs)|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi';
const NT_LETTERS =
  'acts|romans|[12] corinthians|galatians|ephesians|philippians|colossians|[12] thessalonians|[12] timothy|titus|philemon|hebrews|james|[12] peter|[123] john|jude|revelation';
const REF = '\\s+\\d+(\\s*:\\s*\\d+)?';
const OT_REF = new RegExp(`^(${OT_BOOKS})${REF}`, 'i');
const PSALM_REF = new RegExp(`^psalms?${REF}`, 'i');
const GOSPEL_REF = new RegExp(`^(matthew|mark|luke|john)${REF}`, 'i');
const EPISTLE_REF = new RegExp(`^(${NT_LETTERS})${REF}`, 'i');

// A reading is found by its name ("Epistle Reading") or by a Bible reference in its title ("John 1:14-18").
const READINGS = [
  { key: 'reading:sermon', group: 'Sermon reading', pattern: /sermon (text|reading)/i },
  { key: 'reading:ot', group: 'Old Testament reading', pattern: /old testament|first reading/i, ref: OT_REF },
  { key: 'reading:psalm', group: 'Psalm', pattern: /^psalm (reading|of the day)$|^psalm$/i, ref: PSALM_REF },
  { key: 'reading:gospel', group: 'Gospel reading', pattern: /^(holy )?gospel\b|gospel reading/i, ref: GOSPEL_REF },
  { key: 'reading:epistle', group: 'Epistle reading', pattern: /epistle|second reading/i, ref: EPISTLE_REF },
];

// The name an element is filed under in each person's filter, steady from week to week.
export function elementName(title) {
  const cleaned = text(title)
    .split(/\s[-–—]\s|:\s/)[0]
    .replace(/\s*-\s*\d+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled item';
}

// Small spelling differences ("Prayer's" and "Prayers") file under the same name.
export const elementKey = (name) =>
  `el:${name
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()}`;

function elementFor(item, ruleSet, early, monday) {
  if (item.itemType === 'header') return null;
  const base = { id: `item:${item.id}`, title: item.title || 'Untitled item', due: early };
  if (item.itemType === 'song') {
    return { ...base, key: 'songs', group: 'Songs', done: true, detail: 'Song picked' };
  }
  if (SONG_SLOT.test(text(item.title))) {
    return { ...base, key: 'songs', group: 'Songs', done: false, detail: 'Song not picked yet' };
  }
  if (VERSES.test(text(item.description))) {
    return { ...base, key: 'songs', group: 'Songs', done: true, detail: `Hymn picked · ${firstLine(item.description)}` };
  }
  const title = text(item.title);
  const reading = READINGS.find((r) => r.pattern.test(title) || (r.ref && r.ref.test(title)));
  if (reading) {
    const due = reading.key === 'reading:sermon' && ruleSet === 'contemporary' ? monday : early;
    const done = filled(item) || Boolean(reading.ref && reading.ref.test(title));
    return {
      ...base,
      key: reading.key,
      group: reading.group,
      due,
      done,
      detail: done ? firstLine(item.description) || item.title : 'Reading not added yet',
    };
  }
  if (ruleSet === 'contemporary' && /^creed$/i.test(text(item.title))) {
    return {
      ...base,
      key: 'creed',
      group: 'Creed / liturgical movement',
      done: false,
      detail: '“Creed” is still the placeholder. Replace it with the liturgical movement.',
    };
  }
  const name = elementName(item.title);
  const lateDue = ruleSet === 'contemporary' && /announcement/i.test(name) ? monday : early;
  return {
    ...base,
    key: elementKey(name),
    group: name,
    due: lateDue,
    done: false,
    manual: true,
    detail: firstLine(item.description) || 'Check it off when it’s ready',
  };
}

function teamsFor(teamNames, people, needed, early) {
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
    const label = (p) => (p.position ? `${p.name} (${p.position})` : p.name);
    const confirmed = members.filter((p) => p.status === 'C').map(label);
    const pending = members.filter((p) => p.status !== 'C' && p.status !== 'D').map(label);
    const declined = members.filter((p) => p.status === 'D').map(label);
    const openSpots = needed.filter((n) => same(n.team, name));
    const open = openSpots.reduce((sum, n) => sum + Math.max(0, Number(n.quantity || 0)), 0);
    const parts = [];
    if (confirmed.length) parts.push(`${confirmed.length} accepted`);
    if (pending.length) parts.push(`${pending.length} waiting to accept`);
    if (open) parts.push(`${open} still needed`);
    if (declined.length) parts.push(`${declined.length} declined`);
    return {
      id: `team:${name.toLowerCase()}`,
      key: `team:${name.toLowerCase()}`,
      group: name,
      title: name,
      due: early,
      done: confirmed.length > 0 && pending.length === 0 && open === 0,
      detail: parts.join(' · ') || 'Nobody scheduled yet',
      confirmed,
      pending,
      declined,
      openPositions: openSpots
        .filter((n) => Number(n.quantity) > 0)
        .map((n) => (Number(n.quantity) > 1 ? `${n.position} ×${n.quantity}` : n.position)),
    };
  });
}

// items: [{ id, title, itemType, description }] in service order
// people: [{ name, status: 'C'|'U'|'D', position, team }]
// needed: [{ quantity, position, team }]
// teamNames: the teams set up for this service type, so empty teams still show
export function tasksForPlan({ serviceType, serviceDate, items, people, needed, teamNames = [] }) {
  if (!serviceDate) return { elements: [], teams: [] };
  const ruleSet = ruleSetFor(serviceType);
  const early = twoWeeksBefore(serviceDate);
  const monday = mondayBefore(serviceDate);
  const elements = items.map((item) => elementFor(item, ruleSet, early, monday)).filter(Boolean);
  return { elements, teams: teamsFor(teamNames, people, needed, early) };
}
