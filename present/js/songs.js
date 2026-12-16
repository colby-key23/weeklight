// Weeklight Present: songs as plain, readable text, and the run of slides for a service.
//
// A song file looks like this. A blank line starts a new slide; [Name] starts a group.
//
//   Title: Amazing Grace
//   Author: John Newton
//   CCLI: 22025
//   Copyright: Public Domain
//   Order: Verse 1, Verse 2, Chorus, Verse 2
//   Order (Short): Verse 1, Chorus
//
//   [Verse 1]
//   Amazing grace how sweet the sound
//   That saved a wretch like me
//
//   I once was lost but now am found
//   Was blind but now I see
//   // a line starting with // is a note only the operator sees
//
//   [Chorus]
//   ...
//
// (blank) on its own makes an empty slide.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WLP = Object.assign(root.WLP || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HEADER_KEYS = { title: 'title', author: 'author', ccli: 'ccli', copyright: 'copyright', notes: 'notes', order: 'order', source: 'source' };
  const BLANK = '(blank)';

  function parseSongText(text, fallbackTitle = 'Untitled') {
    const lines = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
    const song = { title: '', author: '', copyright: '', ccli: '', notes: '', source: '', groups: [], arrangements: [] };
    let i = 0;
    for (; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const m = line.match(/^([A-Za-z]+)(?:\s*\(([^)]*)\))?\s*:\s*(.*)$/);
      const key = m && HEADER_KEYS[m[1].toLowerCase()];
      if (!key) break;
      if (key === 'order') {
        const order = m[3].split(',').map((s) => s.trim()).filter(Boolean);
        if (order.length) song.arrangements.push({ name: (m[2] || '').trim() || 'Default', order });
      } else song[key] = m[3].trim();
    }
    let group = null;
    let slide = null;
    const endSlide = () => {
      if (slide && (slide.lines.length || slide.blank)) {
        if (!group) {
          group = { name: 'Slides', color: '', slides: [] };
          song.groups.push(group);
        }
        group.slides.push({ text: slide.lines.join('\n'), notes: slide.notes.join('\n') });
      }
      slide = null;
    };
    for (; i < lines.length; i++) {
      const raw = lines[i].replace(/\s+$/, '');
      const trimmed = raw.trim();
      const groupMatch = trimmed.match(/^\[([^\]]+)\](?:\s+(#[0-9a-f]{6}))?$/i);
      if (groupMatch) {
        endSlide();
        group = { name: groupMatch[1].trim(), color: groupMatch[2] || '', slides: [] };
        song.groups.push(group);
      } else if (!trimmed) endSlide();
      else {
        slide = slide || { lines: [], notes: [], blank: false };
        if (trimmed.startsWith('//')) slide.notes.push(trimmed.replace(/^\/\/\s?/, ''));
        else if (trimmed.toLowerCase() === BLANK) slide.blank = true;
        else slide.lines.push(raw.replace(/^\s+/, ''));
      }
    }
    endSlide();
    song.groups = song.groups.filter((g) => g.slides.length);
    song.title = song.title || fallbackTitle;
    return song;
  }

  function formatSongText(song) {
    const out = [`Title: ${song.title || 'Untitled'}`];
    if (song.author) out.push(`Author: ${song.author}`);
    if (song.ccli) out.push(`CCLI: ${song.ccli}`);
    if (song.copyright) out.push(`Copyright: ${song.copyright}`);
    if (song.notes) out.push(`Notes: ${String(song.notes).replace(/\s*\n\s*/g, ' ')}`);
    (song.arrangements || []).forEach((a, index) => {
      const label = index === 0 && /^default$/i.test(a.name) ? '' : ` (${a.name})`;
      out.push(`Order${label}: ${a.order.join(', ')}`);
    });
    for (const group of song.groups || []) {
      out.push('', `[${group.name}]${group.color ? ' ' + group.color : ''}`);
      group.slides.forEach((slide, index) => {
        if (index) out.push('');
        const text = String(slide.text || '').replace(/\n{2,}/g, '\n');
        out.push(text.trim() ? text : BLANK);
        for (const note of String(slide.notes || '').split('\n').filter((n) => n.trim())) out.push(`// ${note.trim()}`);
      });
    }
    return out.join('\n') + '\n';
  }

  // "V1", "Verse", "verse 1" and "VERSE 1:" all name the same group.
  const ABBREVIATIONS = { v: 'verse', c: 'chorus', ch: 'chorus', pc: 'prechorus', pre: 'prechorus', b: 'bridge', br: 'bridge', t: 'tag', i: 'intro', o: 'outro', e: 'ending', end: 'ending', inst: 'instrumental', int: 'interlude', r: 'refrain' };
  function groupKey(name) {
    let key = String(name || '').toLowerCase().replace(/\(\d+\)$/, '').replace(/[^a-z0-9]/g, '');
    const m = key.match(/^([a-z]+?)(\d*)$/);
    if (m && ABBREVIATIONS[m[1]]) key = ABBREVIATIONS[m[1]] + m[2];
    return key;
  }

  function findGroup(song, name) {
    const key = groupKey(name);
    const groups = song.groups || [];
    return (
      groups.find((g) => groupKey(g.name) === key) ||
      groups.find((g) => groupKey(g.name) === key.replace(/1$/, '')) ||
      groups.find((g) => groupKey(g.name).replace(/1$/, '') === key) ||
      null
    );
  }

  // The slides of a song in the order they are sung.
  // order: names from Planning Center; used only if every name matches a group.
  function songSlides(song, order) {
    let groups = null;
    if (order && order.length) {
      const found = order.map((name) => findGroup(song, name));
      if (found.every(Boolean)) groups = found;
    }
    if (!groups && song.arrangements && song.arrangements.length) {
      groups = song.arrangements[0].order.map((name) => findGroup(song, name)).filter(Boolean);
    }
    if (!groups || !groups.length) groups = song.groups || [];
    const slides = [];
    for (const group of groups) {
      group.slides.forEach((slide, index) =>
        slides.push({ group: group.name, color: group.color || '', text: slide.text, notes: slide.notes || '', first: index === 0 }),
      );
    }
    return slides;
  }

  // Plain lyrics (for example from Planning Center) to a song.
  const SECTION = /^\s*[\[(]?\s*((?:verse|chorus|pre[- ]?chorus|bridge|tag|intro|outro|ending|interlude|refrain|vamp|turnaround|instrumental|hook|coda|misc|channel)(?:\s*\d+[a-z]?)?)\s*[\])]?\s*:?\s*(?:\(?x\d\)?)?\s*$/i;
  function splitLines(lines, maxLines) {
    const count = Math.ceil(lines.length / maxLines);
    const size = Math.ceil(lines.length / count);
    const out = [];
    for (let i = 0; i < lines.length; i += size) out.push(lines.slice(i, i + size));
    return out;
  }
  function lyricsToSong({ title, lyrics, author = '', copyright = '', ccli = '' }, maxLines = 4) {
    const song = { title: title || 'Untitled', author, copyright, ccli: ccli ? String(ccli) : '', notes: '', source: 'Planning Center', groups: [], arrangements: [] };
    let group = null;
    let stanza = [];
    const used = new Set();
    const flush = () => {
      if (!stanza.length) return;
      if (!group) {
        group = { name: 'Lyrics', color: '', slides: [] };
        song.groups.push(group);
      }
      for (const chunk of splitLines(stanza, maxLines)) group.slides.push({ text: chunk.join('\n'), notes: '' });
      stanza = [];
    };
    for (const raw of String(lyrics || '').replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.replace(/\[[A-G][^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
      const section = line.match(SECTION);
      if (section) {
        flush();
        const base = section[1].replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
        let name = base;
        for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
        used.add(name.toLowerCase());
        group = { name, color: '', slides: [] };
        song.groups.push(group);
      } else if (!line) flush();
      else stanza.push(line);
    }
    flush();
    song.groups = song.groups.filter((g) => g.slides.length);
    return song;
  }

  // ---------------------------------------------------------------------------
  // Matching Planning Center items to the library

  const titleKey = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\(.*?\)|\[.*?\]/g, '')
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '');

  function findSong(library, { ccli, title }) {
    if (ccli) {
      const byNumber = library.find((s) => s.ccli && String(s.ccli).trim() === String(ccli).trim());
      if (byNumber) return byNumber;
    }
    const key = titleKey(title);
    return key ? library.find((s) => titleKey(s.title) === key) || null : null;
  }

  const linkKey = (item) => (item.type === 'song' && item.song?.id ? `song:${item.song.id}` : `item:${titleKey(item.title)}`);

  // One service plan → the rundown the operator runs.
  // links: { [linkKey]: songId | '#description' | '#none' } chosen by the operator; they stick week to week.
  function buildRundown(detail, library, links = {}) {
    const byId = new Map(library.map((s) => [s.id, s]));
    return (detail.items || []).map((item) => {
      const base = { id: item.id, key: linkKey(item), title: item.title || 'Untitled', type: item.type, description: item.description || '', keyName: item.keyName || '', servicePosition: item.servicePosition || '' };
      if (item.type === 'header') return { ...base, kind: 'header', slides: [] };
      const link = links[base.key];
      const order = item.customSequence && item.customSequence.length ? item.customSequence : item.arrangement?.sequence || [];
      if (link === '#description') {
        const slides = String(item.description || '')
          .replace(/\r\n?/g, '\n')
          .split(/\n\s*\n/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text) => ({ group: '', color: '', text, notes: '' }));
        return { ...base, kind: 'item', source: 'description', slides };
      }
      if (link && link !== '#none' && byId.has(link)) {
        const song = byId.get(link);
        return { ...base, kind: item.type === 'song' ? 'song' : 'item', source: 'library', songId: song.id, linked: true, slides: songSlides(song, order) };
      }
      if (item.type === 'song' && link !== '#none') {
        const song = findSong(library, { ccli: item.song?.ccli, title: item.song?.title || item.title });
        if (song) return { ...base, kind: 'song', source: 'library', songId: song.id, slides: songSlides(song, order) };
        if (item.arrangement?.lyrics && item.arrangement.lyrics.trim()) {
          const fromPco = lyricsToSong({ title: item.song?.title || item.title, lyrics: item.arrangement.lyrics, author: item.song?.author, copyright: item.song?.copyright, ccli: item.song?.ccli });
          return { ...base, kind: 'song', source: 'pco', song: fromPco, slides: songSlides(fromPco, order) };
        }
        return { ...base, kind: 'song', source: 'missing', slides: [] };
      }
      return { ...base, kind: item.type === 'song' ? 'song' : 'item', source: 'none', slides: [] };
    });
  }

  return { parseSongText, formatSongText, songSlides, lyricsToSong, findSong, buildRundown, groupKey, titleKey, linkKey };
});
