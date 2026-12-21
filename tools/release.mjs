// Publishes a signed update of the planner (the web/ folder) for the Mac app.
//
//   node tools/release.mjs --key /path/to/update-signing-key.pem [--notes "What changed"]
//
// Reads the version from web/js/config.js, zips web/, signs the zip with the
// Ed25519 private key, and writes service/updates/weeklight-web-<version>.zip and
// service/updates/latest.json. Commit and push those files to publish the update.
// Never commit the private key.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const keyPath = arg('--key') || process.env.WEEKLIGHT_SIGNING_KEY;
if (!keyPath) throw new Error('Pass --key /path/to/update-signing-key.pem');
// Updates are served by the Weeklight service (from service/updates/, inside the service folder Render deploys).
const baseUrl = (arg('--base-url') || 'https://weeklight-service.onrender.com/updates').replace(/\/+$/, '');

const config = readFileSync(join(root, 'web/js/config.js'), 'utf8');
const version = (config.match(/version:\s*'([\d.]+)'/) || [])[1];
if (!version) throw new Error('No version found in web/js/config.js');
const minAppVersion = (config.match(/minAppVersion:\s*'([\d.]+)'/) || [])[1] || '1.2.0';

const outDir = join(root, 'service', 'updates');
mkdirSync(outDir, { recursive: true });
const zipName = `weeklight-web-${version}.zip`;
const zipPath = join(outDir, zipName);
rmSync(zipPath, { force: true });
// -X leaves out extra file attributes so the archive only depends on file contents.
execFileSync('zip', ['-q', '-r', '-X', zipPath, '.', '-x', '.*', '-x', '*/.*'], { cwd: join(root, 'web') });

const bytes = readFileSync(zipPath);
const key = createPrivateKey(readFileSync(keyPath));
const manifest = {
  version,
  minAppVersion,
  url: `${baseUrl}/${zipName}`,
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  signature: sign(null, bytes, key).toString('base64'),
  notes: arg('--notes') || '',
  publishedAt: new Date().toISOString(),
};
writeFileSync(join(outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');

// Keep the three newest archives so the repository stays small.
const semver = (v) => v.split('.').map(Number);
const older = readdirSync(outDir)
  .filter((f) => /^weeklight-web-[\d.]+\.zip$/.test(f))
  .sort((a, b) => {
    const [x, y] = [semver(a.slice(14, -4)), semver(b.slice(14, -4))];
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
    return 0;
  })
  .slice(3);
for (const f of older) rmSync(join(outDir, f));
console.log(`Signed ${zipName} (${bytes.length} bytes). Commit service/updates/ to publish.`);
