import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_UPLOAD_BYTES, createRateLimiter, detectImageType } from '../src/lib/upload.js';

const pad = (bytes) => Uint8Array.from([...bytes, ...new Array(Math.max(0, 16 - bytes.length)).fill(0)]);

test('JPEG, PNG and WebP pictures are recognised from their file signature', () => {
  assert.deepEqual(detectImageType(pad([0xff, 0xd8, 0xff, 0xe0])), { mime: 'image/jpeg', extension: 'jpg' });
  assert.deepEqual(detectImageType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), { mime: 'image/png', extension: 'png' });
  const webp = pad([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
  assert.deepEqual(detectImageType(webp), { mime: 'image/webp', extension: 'webp' });
});

test('anything else is refused, whatever its name or declared type', () => {
  assert.equal(detectImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageType(new TextEncoder().encode('<html><script>alert(1)</script></html>')), null);
  assert.equal(detectImageType(pad([0x47, 0x49, 0x46, 0x38])), null);
  assert.equal(detectImageType(pad([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45])), null);
  assert.equal(detectImageType(new Uint8Array(4)), null);
  assert.equal(detectImageType(null), null);
});

test('the upload size limit is 256 KB', () => {
  assert.equal(MAX_UPLOAD_BYTES, 262144);
});

test('the rate limiter allows a fixed number of uploads per key and window', () => {
  let clock = 1_000;
  const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => clock });
  assert.equal(limiter.allow('a'), true);
  assert.equal(limiter.allow('a'), true);
  assert.equal(limiter.allow('a'), true);
  assert.equal(limiter.allow('a'), false);
  assert.equal(limiter.allow('b'), true);
  clock += 61_000;
  assert.equal(limiter.allow('a'), true);
});
