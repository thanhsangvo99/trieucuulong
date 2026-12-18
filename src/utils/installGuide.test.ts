import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectMobilePlatform,
  getStepIndexForVideoTime,
  INSTALL_GUIDES,
  isInstallGuidePath,
} from './installGuide';

test('isInstallGuidePath matches /cai-dat with or without trailing slash', () => {
  assert.equal(isInstallGuidePath('/cai-dat'), true);
  assert.equal(isInstallGuidePath('/cai-dat/'), true);
  assert.equal(isInstallGuidePath('/'), false);
  assert.equal(isInstallGuidePath('/admin'), false);
});

test('detectMobilePlatform identifies iOS devices and defaults other agents to Android', () => {
  assert.equal(
    detectMobilePlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'
    ),
    'ios'
  );
  assert.equal(
    detectMobilePlatform(
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15'
    ),
    'ios'
  );
  assert.equal(
    detectMobilePlatform(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile'
    ),
    'android'
  );
  assert.equal(detectMobilePlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'android');
});

test('getStepIndexForVideoTime maps 12s tutorial timeline into 3 chapters', () => {
  assert.equal(getStepIndexForVideoTime(0), 0);
  assert.equal(getStepIndexForVideoTime(3.9), 0);
  assert.equal(getStepIndexForVideoTime(4.0), 1);
  assert.equal(getStepIndexForVideoTime(7.9), 1);
  assert.equal(getStepIndexForVideoTime(8.0), 2);
  assert.equal(getStepIndexForVideoTime(12.2), 2);
});

test('INSTALL_GUIDES provides complete video and 3 image steps for both Android and iOS', () => {
  for (const key of ['android', 'ios'] as const) {
    const guide = INSTALL_GUIDES[key];
    assert.ok(guide.videoUrl.endsWith('.mp4'));
    assert.ok(guide.posterUrl.endsWith('.jpg'));
    assert.equal(guide.steps.length, 3);
    guide.steps.forEach((step, idx) => {
      assert.equal(step.stepNumber, idx + 1);
      assert.ok(step.imageUrl.startsWith('/src/assets/images/'));
      assert.ok(step.title.length > 0);
      assert.ok(step.description.length > 0);
    });
  }
});
