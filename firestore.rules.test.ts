import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces Eight Pillars and matches firebase-blueprint.json collections', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
    firestore: Record<string, unknown>;
  };

  // Global default-deny safety net
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Every collection in blueprint has a matching block in firestore.rules
  for (const colPath of Object.keys(blueprint.firestore)) {
    const cleanPath = colPath.replace(/^\//, '');
    assert.ok(
      rules.includes(`match /${cleanPath}`),
      `Missing match block in firestore.rules for ${colPath}`
    );
  }

  // Email spoofing guard: email_verified == true MUST accompany admin email check
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /request\.auth\.token\.email == 'thanhsang\.vo\.1999@gmail\.com'/);

  // PII isolation on siteVisits: only isAdmin() may get/list/delete; updates forbidden
  assert.match(rules, /allow get: if isSignedIn\(\) && isValidId\(visitId\) && isAdmin\(\);/);
  assert.match(rules, /allow list: if isSignedIn\(\) && isAdmin\(\);/);
  assert.match(rules, /allow update: if false;/);

  // Singleton adSettings: no list, admin-only create/update with affectedKeys().hasOnly()
  assert.match(rules, /allow get: if isValidId\(slotId\) && slotId == 'main';/);
  assert.match(rules, /allow list: if false;/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /data\.monetagInPagePushEnabled is bool/);
  assert.match(rules, /data\.monetagVignetteEnabled is bool/);
  assert.match(rules, /data\.monetagPushNotificationsEnabled is bool/);

  // Temporal integrity via request.time
  assert.match(rules, /data\.createdAt == request\.time/);
  assert.match(rules, /data\.updatedAt == request\.time/);
});
