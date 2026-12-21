import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile, readConfig } from './config.js';
import { createApp } from './server.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(root);
const config = readConfig();
config.dataDir = resolve(root, config.dataDir);
// updates/ sits inside service/ because Render only deploys the service folder.
config.updatesDir = resolve(root, config.updatesDir || 'updates');
const app = createApp(config);
app.weekPlanner.start();
app.server().listen(config.port, () => {
  console.log(`Weeklight connection service on port ${config.port} (public URL ${config.publicUrl})`);
  console.log(`Planning Center: ${config.pcoEnabled ? 'ready' : 'not configured'} · Google: ${config.googleEnabled ? 'ready' : 'not configured'} · Slack: ${config.slackEnabled ? 'ready' : 'not configured'} · Claude planning: ${config.anthropicApiKey ? 'ready' : 'not configured'}`);
  if (!config.ownerEmail) console.warn('OWNER_EMAIL is not set. Set it so only your Google account can connect.');
});
