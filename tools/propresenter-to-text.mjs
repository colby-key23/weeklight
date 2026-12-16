#!/usr/bin/env node
// Convert ProPresenter presentations to Weeklight song text files.
//
//   node tools/propresenter-to-text.mjs <file or folder> [...more] --out <folder>
//
// Reads .pro (ProPresenter 7), .pro6/.pro5/.pro4, .probundle, .proplaylist,
// .pro6plx and .zip files. Folders are searched recursively. Each song is written
// as "<Title>.txt" in the output folder, ready to import into Weeklight Present
// (or to read and edit in any text editor). Nothing is uploaded anywhere.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const { convertProPresenter } = require('../present/js/convert.js');
const { formatSongText } = require('../present/js/songs.js');

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outDir = outIndex >= 0 ? args[outIndex + 1] : 'converted-songs';
const inputs = args.filter((a, i) => a !== '--out' && i !== outIndex + 1);
if (!inputs.length || args.includes('--help')) {
  console.log('Usage: node tools/propresenter-to-text.mjs <file or folder> [...] --out <folder>');
  process.exit(inputs.length ? 0 : 1);
}

const ACCEPT = /\.(pro|pro4|pro5|pro6|probundle|proplaylist|pro6plx|zip)$/i;
function* walk(path) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const name of readdirSync(path).sort()) {
      if (name.startsWith('.')) continue;
      yield* walk(join(path, name));
    }
  } else if (ACCEPT.test(path)) yield path;
}

const safeName = (title) => String(title).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

mkdirSync(outDir, { recursive: true });
const written = new Set();
let ok = 0;
let failed = 0;
for (const input of inputs) {
  for (const file of walk(input)) {
    const { songs, errors } = await convertProPresenter(basename(file), readFileSync(file), { inflateRaw: (b) => new Uint8Array(inflateRawSync(b)) });
    for (const { file: inner, song } of songs) {
      // Two presentations with the same title get "Title (2).txt" rather than overwriting each other.
      const base = safeName(song.title);
      let name = base;
      for (let n = 2; written.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      written.add(name.toLowerCase());
      writeFileSync(join(outDir, name + '.txt'), formatSongText(song));
      const slides = song.groups.reduce((n, g) => n + g.slides.length, 0);
      console.log(`✓ ${inner} → ${name}.txt (${slides} slides)${song.warnings.length ? '  — ' + song.warnings.join(' ') : ''}`);
      ok++;
    }
    for (const { file: inner, error } of errors) {
      console.log(`✗ ${inner}: ${error}`);
      failed++;
    }
  }
}
console.log(`\n${ok} song${ok === 1 ? '' : 's'} written to ${outDir}${failed ? `, ${failed} file${failed === 1 ? '' : 's'} skipped` : ''}.`);
