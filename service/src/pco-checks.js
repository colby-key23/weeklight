// Accountability checks for upcoming Planning Center plans.
// Each rule looks at a plan's order of service and roster and says whether a job is done,
// with a due date counted back from the service date.
//
// Traditional Worship (due 2 weeks before): Old Testament, Epistle and Gospel readings filled in;
//   a Media Screens person scheduled.
// Contemporary (due 2 weeks before): songs chosen for every song slot; Band and AVL Team scheduled;
//   the "Creed" placeholder replaced with the liturgical movement.
//   Due the Monday before: Sermon reading filled in; announcements decided (checked off by hand).
// Mid-week and Blended services have no rules yet.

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
  return null;
}

const text = (value) => String(value || '').trim();
const filled = (item) => Boolean(item && (text(item.description) || /\d+\s*:\s*\d+/.test(item.title)));

function findItem(items, pattern) {
  return items.find((item) => item.itemType !== 'header' && pattern.test(item.title));
}

function readingCheck(items, id, label, pattern, due) {
  const item = findItem(items, pattern);
  if (!item) return { id, label, due, done: false, detail: `No “${label}” item in the plan` };
  return {
    id,
    label,
    due,
    done: filled(item),
    detail: filled(item) ? firstLine(item.description) || item.title : 'Reading text not added yet',
  };
}

const firstLine = (value) => text(value).split(/\n/)[0].slice(0, 80);

function teamCheck(people, needed, id, label, teamPattern, due) {
  const onTeam = people.filter((p) => teamPattern.test(p.team) && p.status !== 'D');
  const open = needed
    .filter((n) => teamPattern.test(n.team))
    .reduce((sum, n) => sum + Math.max(0, Number(n.quantity || 0)), 0);
  const declined = people.filter((p) => teamPattern.test(p.team) && p.status === 'D').length;
  const done = onTeam.length > 0 && open === 0;
  const parts = [];
  if (onTeam.length) parts.push(`${onTeam.length} scheduled`);
  if (open) parts.push(`${open} still needed`);
  if (declined) parts.push(`${declined} declined`);
  return { id, label, due, done, detail: parts.join(' · ') || 'Nobody scheduled yet' };
}

const SONG_SLOT =
  /^(opening song|song\s*\d+|closing song|sending song|sermon (wrap[- ]?up )?song|communion song.*|offering song|worship song.*)$/i;

export function checksForPlan({ ruleSet, serviceDate, items, people, needed }) {
  if (!ruleSet || !serviceDate) return [];
  const early = twoWeeksBefore(serviceDate);
  const monday = mondayBefore(serviceDate);
  if (ruleSet === 'traditional') {
    const media = people.filter((p) => /media\s*screen/i.test(p.position) && p.status !== 'D');
    const mediaOpen = needed.some((n) => /media\s*screen/i.test(n.position) && Number(n.quantity) > 0);
    return [
      readingCheck(items, 'ot', 'Old Testament reading', /old testament/i, early),
      readingCheck(items, 'epistle', 'Epistle reading', /epistle/i, early),
      readingCheck(items, 'gospel', 'Gospel reading', /^gospel|gospel reading/i, early),
      {
        id: 'media',
        label: 'Media Screens person scheduled',
        due: early,
        done: media.length > 0 && !mediaOpen,
        detail: media.length ? media.map((p) => p.name).join(', ') : 'Nobody scheduled yet',
      },
    ];
  }
  if (ruleSet === 'contemporary') {
    const songs = items.filter((item) => item.itemType === 'song');
    const emptySlots = items.filter((item) => item.itemType !== 'song' && SONG_SLOT.test(item.title));
    const creed = items.find((item) => item.itemType !== 'header' && /^creed$/i.test(item.title));
    const sermonText = findItem(items, /sermon (text|reading)/i);
    return [
      {
        id: 'songs',
        label: 'Songs chosen',
        due: early,
        done: songs.length > 0 && emptySlots.length === 0,
        detail: emptySlots.length
          ? `${emptySlots.length} song ${emptySlots.length === 1 ? 'slot' : 'slots'} still empty (${emptySlots
              .map((i) => i.title)
              .slice(0, 3)
              .join(', ')})`
          : songs.length
            ? `${songs.length} songs in the plan`
            : 'No songs in the plan yet',
      },
      teamCheck(people, needed, 'band', 'Band scheduled', /^band$/i, early),
      teamCheck(people, needed, 'avl', 'AVL Team scheduled', /^avl/i, early),
      {
        id: 'creed',
        label: 'Liturgical movement chosen (in place of “Creed”)',
        due: early,
        done: !creed,
        detail: creed ? '“Creed” is still the placeholder' : 'Decided',
      },
      sermonText
        ? {
            id: 'sermon',
            label: 'Sermon reading',
            due: monday,
            done: filled(sermonText),
            detail: filled(sermonText)
              ? firstLine(sermonText.description) || sermonText.title
              : 'Reading not added yet',
          }
        : {
            id: 'sermon',
            label: 'Sermon reading',
            due: monday,
            done: false,
            manual: true,
            detail: 'Check it off when it’s in',
          },
      {
        id: 'announcements',
        label: 'Announcements decided',
        due: monday,
        done: false,
        manual: true,
        detail: 'Check it off when they’re set',
      },
    ];
  }
  return [];
}
