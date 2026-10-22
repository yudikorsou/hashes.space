import crypto from 'crypto';

/**
 * Miner login: every miner has a username and password, so nobody else on the
 * network (or with the dashboard link) can open it and change its pools or
 * settings. There is NO default login: a new miner has no login at all, and
 * nobody can log in to it until its owner (the account's API key) sets the
 * first username and password with setup().
 *
 * - Passwords are stored as salted scrypt hashes, never in plain text, and are
 *   never sent back to the page.
 * - A correct login gives a session token for that one miner (12 hours). The
 *   page sends it with every change (header x-miner-session) and when it opens
 *   the miner on the dashboard.
 * - 5 wrong passwords within 5 minutes lock that miner's login for a minute.
 * - Changing the login signs out every other session of that miner.
 */
/** passwords that are never accepted (the old factory default and other well-known ones) */
const BANNED_PASSWORDS = new Set(['123456789', '12345678', 'password', 'admin', 'admin123', 'password1', 'qwertyui']);

const SESSION_MS = 12 * 3_600_000;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 5 * 60_000;
const LOCK_MS = 60_000;
const USERNAME_RE = /^[A-Za-z0-9._@-]{1,32}$/;

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 409 | 429,
  ) {
    super(message);
  }
}

interface Credential {
  username: string;
  salt: string;
  hash: string;
}

interface Session {
  minerId: string;
  expiresAt: number;
}

export class MinerAuth {
  private creds = new Map<string, Credential>();
  private sessions = new Map<string, Session>();
  private fails = new Map<string, { n: number; first: number; lockedUntil: number }>();

  /** true while the miner has no login yet: nobody can log in until the owner sets one (setup) */
  needsSetup(minerId: string): boolean {
    return !this.creds.has(minerId);
  }

  /** kept for the pages: "default login" now means "no login set yet" */
  isDefault(minerId: string): boolean {
    return this.needsSetup(minerId);
  }

  username(minerId: string): string {
    return this.creds.get(minerId)?.username ?? '';
  }

  /** the owner sets the first username and password of a miner that has no login yet; returns a session */
  setup(minerId: string, username: string, password: string, confirm: string, now = Date.now()): { token: string; expiresAt: number } {
    if (this.creds.has(minerId)) throw new AuthError('This miner already has a login. Log in, then change it under Miner settings → Login.', 409);
    const name = String(username ?? '').trim();
    if (!USERNAME_RE.test(name)) throw new AuthError('Use 1 to 32 letters, digits or . _ @ - for the username.', 400);
    const pw = String(password ?? '');
    checkPassword(pw);
    if (pw !== String(confirm ?? '')) throw new AuthError('The two passwords are not the same.', 400);
    this.creds.set(minerId, hashed(name, pw));
    return this.newSession(minerId, now);
  }

  /** check username + password; returns a session token for this miner */
  login(minerId: string, username: string, password: string, now = Date.now()): { token: string; expiresAt: number } {
    if (this.needsSetup(minerId)) throw new AuthError('This miner has no login yet. Its owner has to set a username and password first.', 403);
    const f = this.fails.get(minerId);
    if (f && f.lockedUntil > now) throw new AuthError(`Too many wrong passwords. Try again in ${Math.ceil((f.lockedUntil - now) / 1000)} s.`, 429);
    const ok = safeEqual(String(username ?? '').trim(), this.username(minerId)) && this.matches(minerId, String(password ?? ''));
    if (!ok) {
      const cur = f && now - f.first < FAIL_WINDOW_MS ? f : { n: 0, first: now, lockedUntil: 0 };
      cur.n++;
      if (cur.n >= MAX_FAILS) {
        cur.lockedUntil = now + LOCK_MS;
        cur.n = 0;
        cur.first = now;
      }
      this.fails.set(minerId, cur);
      throw new AuthError('Wrong username or password.', 401);
    }
    this.fails.delete(minerId);
    return this.newSession(minerId, now);
  }

  private newSession(minerId: string, now: number): { token: string; expiresAt: number } {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + SESSION_MS;
    this.sessions.set(token, { minerId, expiresAt });
    this.prune(now);
    return { token, expiresAt };
  }

  /** is this a valid session for this miner? */
  check(token: string | undefined, minerId: string, now = Date.now()): boolean {
    if (!token) return false;
    const s = this.sessions.get(token);
    if (!s || s.expiresAt < now) return false;
    return s.minerId === minerId;
  }

  /** which of these tokens are still valid, and for which miner */
  valid(tokens: string[], now = Date.now()): { token: string; minerId: string; expiresAt: number }[] {
    return tokens
      .map((token) => ({ token, s: this.sessions.get(token) }))
      .filter((x): x is { token: string; s: Session } => !!x.s && x.s.expiresAt > now)
      .map(({ token, s }) => ({ token, minerId: s.minerId, expiresAt: s.expiresAt }));
  }

  logout(token: string): void {
    this.sessions.delete(token);
  }

  /** new username and/or password; the current password must be right. Other sessions are signed out. */
  change(minerId: string, currentPassword: string, username: string, newPassword: string, keepToken?: string): void {
    if (this.needsSetup(minerId)) throw new AuthError('This miner has no login yet. Set one first.', 403);
    if (!this.matches(minerId, String(currentPassword ?? ''))) throw new AuthError('The current password is not right.', 403);
    const name = String(username ?? '').trim() || this.username(minerId);
    if (!USERNAME_RE.test(name)) throw new AuthError('Use 1 to 32 letters, digits or . _ @ - for the username.', 400);
    const pw = String(newPassword ?? '');
    if (pw) checkPassword(pw);
    const current = this.creds.get(minerId)!;
    this.creds.set(minerId, pw ? hashed(name, pw) : { ...current, username: name });
    for (const [t, s] of this.sessions) if (s.minerId === minerId && t !== keepToken) this.sessions.delete(t);
  }

  /** factory reset: the login is removed; nobody can log in until the owner sets a new one */
  reset(minerId: string, keepToken?: string): void {
    this.creds.delete(minerId);
    for (const [t, s] of this.sessions) if (s.minerId === minerId && t !== keepToken) this.sessions.delete(t);
  }

  private matches(minerId: string, password: string): boolean {
    const c = this.creds.get(minerId);
    if (!c) return false; // no login set: nobody gets in
    return safeEqual(crypto.scryptSync(password, c.salt, 32).toString('hex'), c.hash);
  }

  private prune(now: number): void {
    if (this.sessions.size < 1000) return;
    for (const [t, s] of this.sessions) if (s.expiresAt < now) this.sessions.delete(t);
  }
}

function checkPassword(pw: string): void {
  if (pw.length < 8) throw new AuthError('Use a password of at least 8 characters.', 400);
  if (BANNED_PASSWORDS.has(pw.toLowerCase())) throw new AuthError('That password is too common. Pick another one.', 400);
}

function hashed(username: string, password: string): Credential {
  const salt = crypto.randomBytes(16).toString('hex');
  return { username, salt, hash: crypto.scryptSync(password, salt, 32).toString('hex') };
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
