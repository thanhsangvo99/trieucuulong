import test from 'node:test';
import assert from 'node:assert/strict';
import { AdminAuthManager } from './adminAuth';

test('AdminAuthManager verifies configured credentials and rejects invalid ones', () => {
  const auth = new AdminAuthManager();
  assert.equal(auth.verifyCredentials('thanhsang', '260499'), true);
  assert.equal(auth.verifyCredentials('thanhsang', 'wrong'), false);
  assert.equal(auth.verifyCredentials('admin', '260499'), false);
  assert.equal(auth.verifyCredentials('', ''), false);
});

test('AdminAuthManager issues, validates, expires, and revokes Bearer sessions', () => {
  const auth = new AdminAuthManager();
  const now = 1_700_000_000_000;
  const session = auth.createSession('thanhsang', now);

  const valid = auth.validateBearerHeader(`Bearer ${session.token}`, now + 1000);
  assert.ok(valid);
  assert.equal(valid.username, 'thanhsang');

  assert.equal(auth.validateBearerHeader('Bearer invalid-token', now + 1000), null);
  assert.equal(auth.validateBearerHeader(`Bearer ${session.token}`, session.expiresAt + 1), null);

  const session2 = auth.createSession('thanhsang', now);
  auth.revokeBearerHeader(`Bearer ${session2.token}`);
  assert.equal(auth.validateBearerHeader(`Bearer ${session2.token}`, now + 1000), null);
});

test('AdminAuthManager enforces per-IP login rate limit', () => {
  const auth = new AdminAuthManager();
  const now = 1_700_000_000_000;
  const ip = '192.0.2.10';

  for (let i = 0; i < 15; i += 1) {
    assert.equal(auth.isRateLimited(ip, now + i * 100), false);
    auth.recordFailedAttempt(ip, now + i * 100);
  }
  assert.equal(auth.isRateLimited(ip, now + 5000), true);

  auth.clearFailedAttempts(ip);
  assert.equal(auth.isRateLimited(ip, now + 6000), false);
});
