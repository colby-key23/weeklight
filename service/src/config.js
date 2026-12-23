// Settings come from environment variables (or a .env file next to package.json).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function loadEnvFile(dir) {
  const file = join(dir, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

export function readConfig(env = process.env) {
  const list = (v) => String(v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const config = {
    port: Number(env.PORT || 8787),
    publicUrl: String(env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${env.PORT || 8787}`).replace(/\/+$/, ''),
    dataDir: env.DATA_DIR || './data',
    updatesDir: env.UPDATES_DIR || '', // index.js defaults this to service/updates/
    timeZone: env.TIME_ZONE || 'America/Phoenix',
    ownerEmail: String(env.OWNER_EMAIL || '').trim().toLowerCase(),
    ownerAliases: list(env.OWNER_ALIASES),
    staffDomain: String(env.STAFF_DOMAIN || '').trim().toLowerCase().replace(/^@/, ''),
    adminEmails: list(env.ADMIN_EMAILS),
    staffEmails: list(env.STAFF_EMAILS),
    pcoClientId: env.PCO_CLIENT_ID || '',
    pcoClientSecret: env.PCO_CLIENT_SECRET || '',
    pcoOrganizationId: env.PCO_ORGANIZATION_ID || '',
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
    slackClientId: env.SLACK_CLIENT_ID || '',
    slackClientSecret: env.SLACK_CLIENT_SECRET || '',
    // Claude plans the work week (week-plan.js). Billed to the Anthropic account that owns the key.
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    // Apple Maps Server API (locations + travel time). Made in the Apple Developer account.
    mapsAuthToken: String(env.MAPS_AUTH_TOKEN || '').trim(),
    mapsKeyId: String(env.MAPS_KEY_ID || '').trim(),
    mapsTeamId: String(env.MAPS_TEAM_ID || '').trim(),
    mapsPrivateKey: env.MAPS_PRIVATE_KEY || '',
    planModel: env.PLAN_MODEL || 'claude-opus-5-5',
    planEmails: list(env.PLAN_EMAILS), // who may use Claude planning (default: OWNER_EMAIL)
  };
  config.pcoEnabled = Boolean(config.pcoClientId && config.pcoClientSecret);
  config.googleEnabled = Boolean(config.googleClientId && config.googleClientSecret);
  config.slackEnabled = Boolean(config.slackClientId && config.slackClientSecret);
  return config;
}
