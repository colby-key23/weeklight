// A small JSON-file store. Weeklight has one owner, so a single file is plenty.
// Device tokens are stored only as SHA-256 hashes.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const empty = () => ({
  pco: null, // legacy single connection; moved into pcoAccounts on load
  pcoAccounts: {}, // personId -> { accessToken, refreshToken, expiresAt, personId, organizationId, organizationName, name }
  google: null, // { refreshToken, accessToken, expiresAt, email }
  slack: null, // { token, userId, teamId, teamName }
  pairCodes: [], // { codeHash, kinds: ['pco'] | ['email','planner'], account?, expiresAt }
  devices: [], // { tokenHash, kind: 'pco'|'email'|'planner'|'slack', account?, createdAt }
  planner: { revision: 0, data: null, updatedAt: null },
  oauthStates: [], // { state, provider, expiresAt }
});

export const hash = (value) => createHash('sha256').update(String(value)).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newPairCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'weeklight-store.json');
    mkdirSync(dir, { recursive: true });
    try {
      this.state = { ...empty(), ...JSON.parse(readFileSync(this.file, 'utf8')) };
    } catch {
      this.state = empty();
    }
    this.state.pcoAccounts ||= {};
    // Before each person had their own Planning Center, one connection was shared by every device.
    const legacy = this.state.pco;
    if (legacy) {
      const id = String(legacy.personId || 'owner');
      this.state.pcoAccounts[id] = { ...legacy, personId: id };
      for (const d of this.state.devices) if (d.kind === 'pco' && !d.account) d.account = id;
      this.state.pco = null;
    }
  }

  save() {
    const now = Date.now();
    this.state.pairCodes = this.state.pairCodes.filter((c) => c.expiresAt > now && c.kinds.length);
    this.state.oauthStates = this.state.oauthStates.filter((s) => s.expiresAt > now);
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  // OAuth "state" values guard the sign-in callbacks against forged requests.
  createOAuthState(provider) {
    const state = randomBytes(16).toString('hex');
    this.state.oauthStates.push({ state, provider, expiresAt: Date.now() + 15 * 60 * 1000 });
    this.save();
    return state;
  }

  consumeOAuthState(state, provider) {
    const index = this.state.oauthStates.findIndex(
      (s) => s.state === state && s.provider === provider && s.expiresAt > Date.now(),
    );
    if (index < 0) return false;
    this.state.oauthStates.splice(index, 1);
    this.save();
    return true;
  }

  // A one-time code shown after sign-in. Each kind it covers can be redeemed once.
  createPairCode(kinds, account = null) {
    const code = newPairCode();
    this.state.pairCodes.push({
      codeHash: hash(code),
      kinds: [...kinds],
      ...(account ? { account } : {}),
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
    this.save();
    return code;
  }

  redeemPairCode(code, kind) {
    const codeHash = hash(String(code || '').trim().toUpperCase());
    const entry = this.state.pairCodes.find((c) => c.codeHash === codeHash && c.expiresAt > Date.now());
    if (!entry || !entry.kinds.includes(kind)) return null;
    entry.kinds = entry.kinds.filter((k) => k !== kind);
    const token = newToken();
    this.state.devices.push({
      tokenHash: hash(token),
      kind,
      ...(entry.account ? { account: entry.account } : {}),
      createdAt: new Date().toISOString(),
    });
    this.save();
    return token;
  }

  deviceFor(token, kind) {
    if (!token) return null;
    const tokenHash = hash(token);
    return this.state.devices.find((d) => d.tokenHash === tokenHash && d.kind === kind) || null;
  }

  removeDevices(kind, account = null) {
    this.state.devices = this.state.devices.filter((d) => d.kind !== kind || (account && d.account !== account));
    this.save();
  }
}
