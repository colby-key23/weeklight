// Weeklight Present: ProPresenter conversion, the song text format and the service rundown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const { convertProPresenter, rtfToText, readZip, writeZip } = require('../../present/js/convert.js');
const { parseSongText, formatSongText, songSlides, lyricsToSong, buildRundown } = require('../../present/js/songs.js');

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const inflateRaw = (b) => new Uint8Array(inflateRawSync(b));

test('ProPresenter 7 (.pro): groups, slides, notes, arrangements and CCLI', async () => {
  const { songs, errors } = await convertProPresenter('Goodness Of God.pro', fixture('Goodness Of God.pro'));
  assert.deepEqual(errors, []);
  const song = songs[0].song;
  assert.equal(song.title, 'Goodness Of God');
  assert.equal(song.ccli, '7117726');
  assert.equal(song.author, 'Ed Cash and Jenn Johnson');
  assert.equal(song.copyright, '2018 Alletrop Music');
  assert.equal(song.source, 'ProPresenter 7');
  assert.deepEqual(song.groups.map((g) => [g.name, g.slides.length]), [['Verse 1', 2], ['Chorus', 1]]);
  assert.equal(song.groups[0].color, '#0078de');
  assert.equal(song.groups[0].slides[0].text, 'I love You Lord\nOh Your mercy never fails me');
  assert.equal(song.groups[0].slides[0].notes, 'Soft start');
  assert.equal(song.groups[0].slides[1].text, 'All my days I’ve been held in Your hands');
  assert.equal(song.groups[1].slides[0].text, 'All my life You have been faithful — café 🙌');
  // The arrangement ProPresenter had selected comes first.
  assert.deepEqual(song.arrangements, [{ name: 'Short', order: ['Chorus'] }, { name: 'Sunday', order: ['Verse 1', 'Chorus', 'Verse 1'] }]);
  assert.match(song.warnings[0], /1 picture or video cue was skipped/);
});

test('ProPresenter 6 (.pro6) and a zipped library', async () => {
  const six = (await convertProPresenter('Amazing Grace.pro6', fixture('Amazing Grace.pro6'))).songs[0].song;
  assert.equal(six.title, 'Amazing Grace');
  assert.equal(six.ccli, '22025');
  assert.equal(six.source, 'ProPresenter 6');
  assert.deepEqual(six.groups.map((g) => g.name), ['Verse 1', 'Verse 2']);
  assert.equal(six.groups[0].slides[0].notes, 'Start soft & slow');
  assert.equal(six.groups[1].slides[0].text, '‘Twas grace that taught my heart to fear');
  assert.deepEqual(six.arrangements, [{ name: 'Main', order: ['Verse 2', 'Verse 1'] }]);

  const zipped = await convertProPresenter('Library.zip', fixture('Library.zip'), { inflateRaw });
  assert.deepEqual(zipped.songs.map((s) => s.song.title).sort(), ['Amazing Grace', 'Goodness Of God']);
  assert.deepEqual(zipped.errors, []);

  const junk = await convertProPresenter('notes.pro', new TextEncoder().encode('hello there'));
  assert.equal(junk.songs.length, 0);
  assert.match(junk.errors[0].error, /Not a ProPresenter presentation/);
});

test('RTF text: escapes, unicode and line breaks', () => {
  assert.equal(rtfToText('{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}{\\*\\expandedcolortbl;;}\\f0 Line one\\\nLine \\{two\\}\\par \\uc1\\u8220?Hi\\u8221?}'), 'Line one\nLine {two}\n“Hi”');
});

test('Song text round-trips and stays readable', () => {
  const text = `Title: Amazing Grace
CCLI: 22025
Order: Verse 1, Chorus, Verse 1
Order (Short): Chorus

[Verse 1] #4285f5
Amazing grace how sweet the sound
That saved a wretch like me
// start soft

I once was lost

[Chorus]
(blank)
`;
  const song = parseSongText(text);
  assert.equal(song.title, 'Amazing Grace');
  assert.deepEqual(song.groups.map((g) => [g.name, g.color, g.slides.length]), [['Verse 1', '#4285f5', 2], ['Chorus', '', 1]]);
  assert.equal(song.groups[0].slides[0].notes, 'start soft');
  assert.equal(song.groups[1].slides[0].text, '');
  assert.equal(formatSongText(song), text);
  assert.deepEqual(songSlides(song).map((s) => s.group), ['Verse 1', 'Verse 1', 'Chorus', 'Verse 1', 'Verse 1']);
  // Planning Center's sequence wins when every name matches ("V1" = "Verse 1").
  assert.deepEqual(songSlides(song, ['C', 'V1']).map((s) => s.group), ['Chorus', 'Verse 1', 'Verse 1']);
  assert.deepEqual(songSlides(song, ['Chorus', 'Ending']).map((s) => s.group), ['Verse 1', 'Verse 1', 'Chorus', 'Verse 1', 'Verse 1']);
});

test('Planning Center lyrics become slides', () => {
  const song = lyricsToSong({ title: 'X', lyrics: 'VERSE 1\nOne\nTwo\nThree\nFour\nFive\nSix\n\nCHORUS:\n[G]Sing it\n' });
  assert.deepEqual(song.groups.map((g) => [g.name, g.slides.map((s) => s.text)]), [['Verse 1', ['One\nTwo\nThree', 'Four\nFive\nSix']], ['Chorus', ['Sing it']]]);
});

test('Rundown matches songs by CCLI number, then title, and remembers choices', () => {
  const library = [
    { id: 'lib1', title: 'Goodness of God (Live)', ccli: '7117726', groups: [{ name: 'Verse 1', slides: [{ text: 'I love You Lord' }] }], arrangements: [] },
    { id: 'lib2', title: 'Welcome', ccli: '', groups: [{ name: 'Slides', slides: [{ text: 'Welcome home' }] }], arrangements: [] },
  ];
  const detail = {
    items: [
      { id: 'h', type: 'header', title: 'Worship' },
      { id: 'a', type: 'song', title: 'Goodness Of God', song: { id: 's1', title: 'Goodness Of God', ccli: '7117726' }, arrangement: { lyrics: 'ignored' } },
      { id: 'b', type: 'song', title: 'Behold', song: { id: 's2', title: 'Behold', ccli: '1' }, arrangement: { lyrics: 'CHORUS\nBehold' } },
      { id: 'c', type: 'song', title: 'Unknown', song: { id: 's3', title: 'Unknown' }, arrangement: { lyrics: '' } },
      { id: 'd', type: 'item', title: 'Goodbye Slide', description: 'L: Go in peace\r\n\r\nC: Thanks be to God!' },
      { id: 'e', type: 'item', title: 'Stationary Slide' },
    ],
  };
  let rundown = buildRundown(detail, library, {});
  assert.deepEqual(rundown.map((r) => [r.kind, r.source, r.slides.length]), [
    ['header', undefined, 0], ['song', 'library', 1], ['song', 'pco', 1], ['song', 'missing', 0], ['item', 'none', 0], ['item', 'none', 0],
  ]);
  rundown = buildRundown(detail, library, { 'item:goodbyeslide': '#description', 'item:stationaryslide': 'lib2', 'song:s1': '#none' });
  assert.deepEqual(rundown[4].slides.map((s) => s.text), ['L: Go in peace', 'C: Thanks be to God!']);
  assert.equal(rundown[5].slides[0].text, 'Welcome home');
  assert.equal(rundown[1].slides.length, 0);
});

test('Exported zip can be read back', async () => {
  const zip = writeZip([{ name: 'Songs/A.txt', data: 'Title: A\n' }, { name: 'Songs/B.txt', data: 'Title: B\n' }]);
  const files = await readZip(zip, inflateRaw);
  assert.deepEqual(files.map((f) => [f.name, new TextDecoder().decode(f.data)]), [['Songs/A.txt', 'Title: A\n'], ['Songs/B.txt', 'Title: B\n']]);
});
