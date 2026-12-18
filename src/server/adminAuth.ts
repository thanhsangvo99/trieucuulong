import crypto from 'crypto';

export interface AdminSession {
  token: string;
  username: string;
  createdAt: number;
  expiresAt: number;
}

const DEFAULT_ADMIN_USERNAME = 'thanhsang';
const DEFAULT_ADMIN_SCRYPT_SALT = 'tcl_admin_salt_v1_9f2a8c';
const DEFAULT_ADMIN_SCRYPT_HASH_HEX =
  '9417e231e79f3aac5fcd8a08fe27e3d473d63e38fd6f76160804114beb5f3e14';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 15;

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform dummy comparison to keep timing consistent
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export class AdminAuthManager {
  private readonly sessions = new Map<string, AdminSession>();
  private readonly failedAttemptsByIp = new Map<string, number[]>();

  public isRateLimited(ipKey: string, nowMs: number = Date.now()): boolean {
    const attempts = this.failedAttemptsByIp.get(ipKey);
    if (!attempts) return false;
    const recent = attempts.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
    if (recent.length === 0) {
      this.failedAttemptsByIp.delete(ipKey);
      return false;
    }
    this.failedAttemptsByIp.set(ipKey, recent);
    return recent.length >= RATE_LIMIT_MAX_ATTEMPTS;
  }

  public recordFailedAttempt(ipKey: string, nowMs: number = Date.now()): void {
    const attempts = this.failedAttemptsByIp.get(ipKey) ?? [];
    const recent = attempts.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
    recent.push(nowMs);
    this.failedAttemptsByIp.set(ipKey, recent);
  }

  public clearFailedAttempts(ipKey: string): void {
    this.failedAttemptsByIp.delete(ipKey);
  }

  public verifyCredentials(username: string, password: string): boolean {
    if (typeof username !== 'string' || typeof password !== 'string') return false;
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) return false;

    const envUsername = process.env.ADMIN_USERNAME?.trim();
    const envPassword = process.env.ADMIN_PASSWORD;

    if (envUsername && envPassword) {
      const userOk = timingSafeStringEqual(trimmedUser, envUsername);
      const passOk = timingSafeStringEqual(password, envPassword);
      return userOk && passOk;
    }

    const expectedUser = envUsername || DEFAULT_ADMIN_USERNAME;
    const userOk = timingSafeStringEqual(trimmedUser, expectedUser);

    const derived = crypto.scryptSync(password, DEFAULT_ADMIN_SCRYPT_SALT, 32);
    const expectedHash = Buffer.from(DEFAULT_ADMIN_SCRYPT_HASH_HEX, 'hex');
    const passOk =
      derived.length === expectedHash.length && crypto.timingSafeEqual(derived, expectedHash);

    return userOk && passOk;
  }

  public createSession(username: string, nowMs: number = Date.now()): AdminSession {
    this.pruneExpiredSessions(nowMs);
    const token = crypto.randomBytes(32).toString('hex');
    const session: AdminSession = {
      token,
      username: username.trim(),
      createdAt: nowMs,
      expiresAt: nowMs + SESSION_TTL_MS,
    };
    this.sessions.set(token, session);
    return session;
  }

  public validateBearerHeader(
    authHeader: string | undefined,
    nowMs: number = Date.now()
  ): AdminSession | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= nowMs) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  public revokeBearerHeader(authHeader: string | undefined): void {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return;
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      this.sessions.delete(token);
    }
  }

  private pruneExpiredSessions(nowMs: number): void {
    for (const [token, sess] of this.sessions.entries()) {
      if (sess.expiresAt <= nowMs) {
        this.sessions.delete(token);
      }
    }
  }
}
