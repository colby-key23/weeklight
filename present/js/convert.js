// Weeklight Present: reads ProPresenter files and turns them into Weeklight songs.
//
// Supported:
//   .pro            ProPresenter 7 (binary protocol buffers)
//   .pro6 .pro5 .pro4   ProPresenter 6, 5 and 4 (XML)
//   .probundle .proplaylist .pro6plx .zip   zip files; every presentation inside is converted
//
// Works in the browser (classic script, sets window.WLP) and in Node (require()).
// No dependencies. Unzipping needs an inflateRaw(bytes) function: the browser uses
// DecompressionStream, Node passes zlib.inflateRawSync.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WLP = Object.assign(root.WLP || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const utf8 = new TextDecoder('utf-8');
  const latin1 = new TextDecoder('latin1');

  function base64ToBytes(text) {
    const clean = String(text || '').replace(/[^A-Za-z0-9+/=_-]/g, '');
    if (typeof atob === 'function') {
      const bin = atob(clean.replace(/-/g, '+').replace(/_/g, '/'));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }

  // ---------------------------------------------------------------------------
  // Protocol buffers (wire format only; field numbers come from ProPresenter 7's schema)

  function readFields(bytes) {
    const fields = [];
    let i = 0;
    const varint = () => {
      let result = 0;
      let scale = 1;
      for (;;) {
        if (i >= bytes.length) throw new Error('truncated');
        const b = bytes[i++];
        result += (b & 0x7f) * scale;
        if (!(b & 0x80)) return result;
        scale *= 128;
        if (scale > 2 ** 63) throw new Error('bad varint');
      }
    };
    while (i < bytes.length) {
      const key = varint();
      const field = Math.floor(key / 8);
      const wire = key % 8;
      if (field < 1) throw new Error('bad field');
      if (wire === 0) fields.push({ field, wire, value: varint() });
      else if (wire === 1) {
        if (i + 8 > bytes.length) throw new Error('truncated');
        fields.push({ field, wire, value: bytes.subarray(i, i + 8) });
        i += 8;
      } else if (wire === 2) {
        const length = varint();
        if (i + length > bytes.length) throw new Error('truncated');
        fields.push({ field, wire, value: bytes.subarray(i, i + length) });
        i += length;
      } else if (wire === 5) {
        if (i + 4 > bytes.length) throw new Error('truncated');
        fields.push({ field, wire, value: bytes.subarray(i, i + 4) });
        i += 4;
      } else throw new Error('unsupported wire type ' + wire);
    }
    return fields;
  }

  class Message {
    constructor(bytes) {
      this.bytes = bytes;
      try {
        this.fields = readFields(bytes);
      } catch {
        this.fields = [];
      }
    }
    all(n) {
      return this.fields.filter((f) => f.field === n);
    }
    has(n) {
      return this.fields.some((f) => f.field === n);
    }
    raw(n) {
      const f = this.all(n).pop();
      return f && f.wire === 2 ? f.value : null;
    }
    str(n) {
      const raw = this.raw(n);
      return raw ? utf8.decode(raw) : '';
    }
    num(n) {
      const f = this.all(n).pop();
      if (!f) return 0;
      if (f.wire === 0) return f.value;
      const view = new DataView(f.value.buffer, f.value.byteOffset, f.value.byteLength);
      return f.wire === 5 ? view.getFloat32(0, true) : view.getFloat64(0, true);
    }
    msg(n) {
      const raw = this.raw(n);
      return raw ? new Message(raw) : null;
    }
    msgs(n) {
      return this.all(n)
        .filter((f) => f.wire === 2)
        .map((f) => new Message(f.value));
    }
  }

  // ---------------------------------------------------------------------------
  // RTF → plain text

  const CP1252 = {
    0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
    0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018,
    0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc,
    0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
  };
  const SKIP_DESTINATIONS = new Set([
    'fonttbl', 'colortbl', 'expandedcolortbl', 'stylesheet', 'info', 'pict', 'listtable', 'listoverridetable',
    'rsidtbl', 'generator', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'themedata',
    'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'filetbl', 'revtbl', 'object', 'fldinst',
    'shppict', 'nonshppict', 'pgdsctbl', 'operator', 'author', 'title', 'company', 'falt',
  ]);
  const WORD_CHARS = {
    par: '\n', line: '\n', sect: '\n', tab: '\t', emdash: '—', endash: '–', lquote: '‘',
    rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•', emspace: ' ',
    enspace: ' ',
  };

  function rtfToText(rtf) {
    rtf = String(rtf || '');
    if (!rtf.startsWith('{\\rtf')) return rtf.replace(/\r\n?/g, '\n');
    let out = '';
    let state = { skip: false, uc: 1 };
    const stack = [];
    let fallback = 0; // characters to drop after \uN
    const word = /\\([a-zA-Z]+)(-?\d+)? ?/y;
    let i = 0;
    const emit = (text) => {
      if (fallback > 0) {
        fallback--;
        return;
      }
      if (!state.skip) out += text;
    };
    while (i < rtf.length) {
      const ch = rtf[i];
      if (ch === '{') {
        stack.push(state);
        state = { ...state };
        fallback = 0;
        i++;
      } else if (ch === '}') {
        state = stack.pop() || state;
        fallback = 0;
        i++;
      } else if (ch === '\\') {
        const next = rtf[i + 1];
        if (next === undefined) break;
        if (/[a-zA-Z]/.test(next)) {
          word.lastIndex = i;
          const m = word.exec(rtf);
          i = word.lastIndex;
          const name = m[1];
          const param = m[2] === undefined ? null : Number(m[2]);
          if (SKIP_DESTINATIONS.has(name)) state.skip = true;
          else if (name === 'uc') state.uc = param ?? 1;
          else if (name === 'u') {
            fallback = 0;
            if (!state.skip) out += String.fromCharCode(param < 0 ? param + 65536 : param);
            fallback = state.uc;
          } else if (WORD_CHARS[name]) {
            fallback = 0;
            if (!state.skip) out += WORD_CHARS[name];
          }
        } else if (next === '*') {
          state.skip = true;
          i += 2;
        } else if (next === "'") {
          const code = parseInt(rtf.substr(i + 2, 2), 16);
          i += 4;
          if (!Number.isNaN(code)) emit(String.fromCharCode(CP1252[code] || code));
        } else if (next === '\n' || next === '\r') {
          fallback = 0;
          if (!state.skip) out += '\n';
          i += 2;
        } else {
          i += 2;
          if (next === '~') emit(' ');
          else if (next === '_') emit('‑');
          else if (next !== '-') emit(next);
        }
      } else if (ch === '\r' || ch === '\n') {
        i++;
      } else {
        emit(ch);
        i++;
      }
    }
    return out;
  }

  function cleanText(text) {
    return String(text || '')
      .replace(/\r\n?|\u2028|\u2029|\v/g, '\n')
      .replace(/ /g, ' ')
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, '').replace(/^\t+/, ''))
      .join('\n')
      .replace(/^\n+|\n+$/g, '');
  }

  // ---------------------------------------------------------------------------
  // A small XML reader (enough for ProPresenter 4–6 documents)

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decodeEntities = (s) =>
    s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : all;
      }
      return ENTITIES[e.toLowerCase()] ?? all;
    });

  function parseXml(text) {
    const rootNode = { name: '#root', attrs: {}, children: [], text: '' };
    const stack = [rootNode];
    const tag = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
    const attr = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let last = 0;
    let m;
    while ((m = tag.exec(text))) {
      const top = stack[stack.length - 1];
      if (m.index > last) top.text += decodeEntities(text.slice(last, m.index));
      last = tag.lastIndex;
      if (m[1] !== undefined) top.text += m[1];
      else if (m[2]) {
        if (stack.length > 1) stack.pop();
      } else if (m[3]) {
        const node = { name: m[3], attrs: {}, children: [], text: '' };
        let a;
        attr.lastIndex = 0;
        while ((a = attr.exec(m[4] || ''))) node.attrs[a[1]] = decodeEntities(a[3] ?? a[4] ?? '');
        top.children.push(node);
        if (!m[5]) stack.push(node);
      }
    }
    return rootNode;
  }

  function* descendants(node, name) {
    for (const child of node.children) {
      if (!name || child.name === name) yield child;
      yield* descendants(child, name);
    }
  }
  const first = (node, name) => descendants(node, name).next().value || null;

  // ---------------------------------------------------------------------------
  // Zip files

  async function readZip(bytes, inflateRaw, wanted = () => true) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('This zip file looks damaged.');
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    if (p === 0xffffffff) throw new Error('This zip is too large (ZIP64). Export the presentations without media.');
    const files = [];
    for (let n = 0; n < count; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLength = view.getUint16(p + 28, true);
      const extraLength = view.getUint16(p + 30, true);
      const commentLength = view.getUint16(p + 32, true);
      const offset = view.getUint32(p + 42, true);
      const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLength));
      p += 46 + nameLength + extraLength + commentLength;
      if (name.endsWith('/') || !wanted(name)) continue;
      const localName = view.getUint16(offset + 26, true);
      const localExtra = view.getUint16(offset + 28, true);
      const start = offset + 30 + localName + localExtra;
      const data = bytes.subarray(start, start + size);
      if (method === 0) files.push({ name, data });
      else if (method === 8) files.push({ name, data: await inflateRaw(data) });
    }
    return files;
  }

  let crcTable;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  // Stored (uncompressed) zip: plenty for text files.
  function writeZip(entries) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const entry of entries) {
      const name = enc.encode(entry.name);
      const data = typeof entry.data === 'string' ? enc.encode(entry.data) : entry.data;
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      parts.push(new Uint8Array(local.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const centralSize = central.reduce((n, b) => n + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
    let at = 0;
    for (const b of all) {
      out.set(b, at);
      at += b.length;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Shared helpers for building a song

  const titleFromFile = (fileName) =>
    String(fileName || 'Untitled')
      .split(/[\\/]/)
      .pop()
      .replace(/\.(pro\d?|txt)$/i, '')
      .trim() || 'Untitled';

  // Group names must be unique so an Order line can name them.
  function uniqueName(name, used) {
    let base = String(name || '').trim() || 'Slides';
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})`;
    used.add(candidate.toLowerCase());
    return candidate;
  }

  const rgbHex = (r, g, b) =>
    '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v || 0)) * 255).toString(16).padStart(2, '0')).join('');

  function finishSong({ title, meta, groups, arrangements, selectedArrangement, warnings, source }) {
    const used = new Set();
    const byId = new Map();
    const outGroups = [];
    for (const g of groups) {
      const name = uniqueName(g.name, used);
      byId.set(g.id, name);
      outGroups.push({ name, color: g.color || '', slides: g.slides });
    }
    const outArrangements = [];
    const usedArr = new Set();
    for (const a of arrangements) {
      const order = a.groupIds.map((id) => byId.get(id)).filter(Boolean);
      if (!order.length) continue;
      outArrangements.push({ id: a.id, name: uniqueName(a.name || 'Arrangement', usedArr), order });
    }
    // The arrangement ProPresenter had selected becomes the default "Order".
    outArrangements.sort((a, b) => (b.id === selectedArrangement) - (a.id === selectedArrangement));
    for (const a of outArrangements) delete a.id;
    return {
      title,
      author: meta.author || '',
      copyright: meta.copyright || '',
      ccli: meta.ccli ? String(meta.ccli) : '',
      notes: meta.notes || '',
      groups: outGroups.filter((g) => g.slides.length),
      arrangements: outArrangements,
      source,
      warnings,
    };
  }

  // ---------------------------------------------------------------------------
  // ProPresenter 7 (.pro)

  function looksLikePro7(bytes) {
    try {
      const fields = readFields(bytes);
      const has = (n) => fields.some((f) => f.field === n && f.wire === 2);
      return has(1) && (has(12) || has(13) || has(3));
    } catch {
      return false;
    }
  }

  function convertPro7(bytes, fileName) {
    const doc = new Message(bytes);
    const warnings = [];
    const ccli = doc.msg(14);
    const title = doc.str(3) || (ccli && ccli.str(3)) || titleFromFile(fileName);
    const meta = {
      author: ccli ? ccli.str(1) || ccli.str(2) : '',
      copyright: ccli ? [ccli.num(5) || '', ccli.str(4)].filter(Boolean).join(' ') : '',
      ccli: ccli ? ccli.num(6) || '' : '',
      notes: doc.str(7),
    };

    const cues = new Map();
    let mediaCues = 0;
    for (const cue of doc.msgs(13)) {
      const id = cue.msg(1)?.str(1) || '';
      let slide = null;
      for (const action of cue.msgs(10)) {
        const presentationSlide = action.msg(23)?.msg(2);
        if (presentationSlide) {
          const base = presentationSlide.msg(1);
          const texts = [];
          for (const element of base ? base.msgs(1) : []) {
            const graphics = element.msg(1);
            const rtf = graphics?.msg(13)?.raw(5);
            if (!rtf) continue;
            const text = cleanText(rtfToText(latin1.decode(rtf)));
            if (text) texts.push(text);
          }
          const notesRtf = presentationSlide.msg(2)?.raw(1);
          slide = { text: texts.join('\n'), notes: notesRtf ? cleanText(rtfToText(latin1.decode(notesRtf))) : '' };
        } else if (action.has(20)) mediaCues++;
      }
      if (slide) cues.set(id, slide);
    }

    const groups = [];
    const seen = new Set();
    for (const cueGroup of doc.msgs(12)) {
      const group = cueGroup.msg(1);
      const color = group?.msg(3);
      const slides = cueGroup
        .msgs(2)
        .map((u) => u.str(1))
        .map((id) => {
          seen.add(id);
          return cues.get(id);
        })
        .filter(Boolean)
        .map(({ text, notes }) => ({ text, notes }));
      groups.push({
        id: group?.msg(1)?.str(1) || String(groups.length),
        name: group?.str(2) || '',
        color: color ? rgbHex(color.num(1), color.num(2), color.num(3)) : '',
        slides,
      });
    }
    // Slides that belong to no group still matter.
    const loose = [...cues.entries()].filter(([id]) => !seen.has(id)).map(([, s]) => ({ text: s.text, notes: s.notes }));
    if (loose.length) groups.push({ id: '#loose', name: groups.length ? 'Other slides' : 'Slides', slides: loose });

    const arrangements = doc.msgs(11).map((a) => ({
      id: a.msg(1)?.str(1) || '',
      name: a.str(2),
      groupIds: a.msgs(3).map((u) => u.str(1)),
    }));
    if (mediaCues) warnings.push(`${mediaCues} picture or video cue${mediaCues === 1 ? ' was' : 's were'} skipped (text only).`);
    if (!cues.size) warnings.push('No text slides were found in this presentation.');
    return finishSong({
      title,
      meta,
      groups,
      arrangements,
      selectedArrangement: doc.msg(10)?.str(1) || '',
      warnings,
      source: 'ProPresenter 7',
    });
  }

  // ---------------------------------------------------------------------------
  // ProPresenter 4, 5 and 6 (.pro4 .pro5 .pro6)

  function textOfElement(el) {
    let rtf = el.attrs.RTFData || '';
    let plain = el.attrs.PlainText || '';
    for (const s of el.children) {
      const key = s.attrs.rvXMLIvarName;
      if (key === 'RTFData') rtf = s.text;
      else if (key === 'PlainText') plain = s.text;
    }
    if (rtf) {
      const text = cleanText(rtfToText(latin1.decode(base64ToBytes(rtf))));
      if (text) return text;
    }
    return plain ? cleanText(utf8.decode(base64ToBytes(plain))) : '';
  }

  const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;
  const colorFromPro6 = (value) => {
    const parts = String(value || '').trim().split(/\s+/).map(Number);
    return parts.length >= 3 && parts.every(Number.isFinite) ? rgbHex(parts[0], parts[1], parts[2]) : '';
  };

  function convertPro6(text, fileName) {
    const doc = first(parseXml(text), 'RVPresentationDocument');
    if (!doc) throw new Error('This is not a ProPresenter presentation.');
    const a = doc.attrs;
    const version = Number(a.versionNumber || 0);
    const warnings = [];
    let mediaSlides = 0;
    const groups = [];
    for (const grouping of descendants(doc, 'RVSlideGrouping')) {
      const slides = [];
      for (const slide of descendants(grouping, 'RVDisplaySlide')) {
        const texts = [...descendants(slide, 'RVTextElement')].map(textOfElement).filter(Boolean);
        if (!texts.length && (first(slide, 'RVImageElement') || first(slide, 'RVVideoElement') || first(slide, 'RVMediaCue'))) mediaSlides++;
        slides.push({ text: texts.join('\n'), notes: cleanText(slide.attrs.notes || '') });
      }
      groups.push({ id: grouping.attrs.uuid || String(groups.length), name: grouping.attrs.name || '', color: colorFromPro6(grouping.attrs.color), slides });
    }
    const arrangements = [...descendants(doc, 'RVSongArrangement')].map((arr) => ({
      id: arr.attrs.uuid || '',
      name: arr.attrs.name || '',
      groupIds: [...descendants(arr)].map((n) => n.text.trim()).filter((t) => UUID.test(t)),
    }));
    if (mediaSlides) warnings.push(`${mediaSlides} picture or video slide${mediaSlides === 1 ? ' was' : 's were'} skipped (text only).`);
    return finishSong({
      title: a.CCLISongTitle || titleFromFile(fileName),
      meta: {
        author: a.CCLIAuthor || a.CCLIArtistCredits || '',
        copyright: [a.CCLICopyrightYear || a.CCLICopyrightInfo || '', a.CCLIPublisher || ''].filter(Boolean).join(' '),
        ccli: a.CCLISongNumber || a.CCLILicenseNumber || '',
        notes: a.notes || '',
      },
      groups,
      arrangements,
      selectedArrangement: a.selectedArrangementID || '',
      warnings,
      source: version >= 600 ? 'ProPresenter 6' : version >= 500 ? 'ProPresenter 5' : 'ProPresenter 4',
    });
  }

  // ---------------------------------------------------------------------------
  // Entry point: one file in, a list of songs (and problems) out.

  const PRESENTATION_FILE = /\.(pro|pro4|pro5|pro6)$/i;
  const isZip = (b) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  const isXml = (b) => {
    const head = utf8.decode(b.subarray(0, 400)).replace(/^﻿/, '').trimStart();
    return head.startsWith('<?xml') || head.startsWith('<RVPresentationDocument');
  };

  async function convertProPresenter(fileName, bytes, { inflateRaw } = {}) {
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const results = [];
    const errors = [];
    const one = (name, data) => {
      try {
        if (isXml(data)) results.push({ file: name, song: convertPro6(utf8.decode(data), name) });
        else if (looksLikePro7(data)) results.push({ file: name, song: convertPro7(data, name) });
        else errors.push({ file: name, error: 'Not a ProPresenter presentation this app can read.' });
      } catch (error) {
        errors.push({ file: name, error: error.message || String(error) });
      }
    };
    if (isZip(bytes)) {
      if (!inflateRaw) throw new Error('Unzipping is not available here.');
      const entries = await readZip(bytes, inflateRaw, (n) => PRESENTATION_FILE.test(n) && !n.split('/').pop().startsWith('._'));
      if (!entries.length) errors.push({ file: fileName, error: 'No ProPresenter presentations were found in this zip.' });
      for (const entry of entries) one(entry.name.split('/').pop(), entry.data);
    } else one(fileName, bytes);
    return { songs: results, errors };
  }

  return {
    readFields,
    rtfToText,
    cleanText,
    parseXml,
    readZip,
    writeZip,
    base64ToBytes,
    convertPro7,
    convertPro6,
    convertProPresenter,
  };
});
