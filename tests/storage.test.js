import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createId,
  loadActivity,
  loadDrafts,
  ownerKey,
  persistActivity,
  persistDrafts,
  upsertDraft,
} from '../src/lib/storage.js';

const ALICE = '0xAbCdEf0123456789abcdef0123456789ABCDEF01';
const BOB = '0x1111111111111111111111111111111111111111';

function installStorage({ failWrites = false, initial = {} } = {}) {
  const values = new Map(Object.entries(initial));
  globalThis.window = {
    localStorage: {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) {
        if (failWrites) throw new Error('QuotaExceededError');
        values.set(key, value);
      },
    },
  };
  return values;
}

test('drafts and activity round-trip through browser storage for one wallet', () => {
  installStorage();
  const drafts = [{ id: 'draft-1', name: 'Test Token' }];
  const activity = [{ id: 'tx-1', status: 'pending' }];

  assert.equal(persistDrafts(drafts, ALICE), true);
  assert.equal(persistActivity(activity, ALICE), true);
  assert.deepEqual(loadDrafts(ALICE), drafts);
  assert.deepEqual(loadActivity(ALICE), activity);
});

test('each wallet only sees its own drafts and activity', () => {
  installStorage();
  persistDrafts([{ id: 'alice-draft' }], ALICE);
  persistActivity([{ id: 'alice-tx' }], ALICE);
  persistDrafts([{ id: 'bob-draft' }], BOB);

  assert.deepEqual(loadDrafts(BOB), [{ id: 'bob-draft' }]);
  assert.deepEqual(loadActivity(BOB), []);
  assert.deepEqual(loadDrafts(ALICE), [{ id: 'alice-draft' }]);
  assert.deepEqual(loadDrafts(undefined), []);
  assert.deepEqual(loadActivity(null), []);
});

test('wallet addresses are matched regardless of letter case', () => {
  installStorage();
  persistDrafts([{ id: 'shared' }], ALICE);
  assert.deepEqual(loadDrafts(ALICE.toLowerCase()), [{ id: 'shared' }]);
  assert.deepEqual(loadDrafts(ALICE.toUpperCase().replace('0X', '0x')), [{ id: 'shared' }]);
});

test('the guest bucket is separate from every wallet', () => {
  installStorage();
  persistDrafts([{ id: 'guest-draft' }]);
  assert.deepEqual(loadDrafts(), [{ id: 'guest-draft' }]);
  assert.deepEqual(loadDrafts(ALICE), []);
  assert.equal(ownerKey('not-an-address'), 'guest');
  assert.equal(ownerKey(ALICE), ALICE.toLowerCase());
});

test('data saved by older versions without a wallet scope is not shown to anyone', () => {
  installStorage({ initial: { 'ammora-blueprint:drafts:v1': JSON.stringify([{ id: 'old' }]) } });
  assert.deepEqual(loadDrafts(ALICE), []);
  assert.deepEqual(loadDrafts(), []);
});

test('storage write failures are reported instead of treated as success', () => {
  installStorage({ failWrites: true });
  assert.equal(persistDrafts([{ id: 'draft-1' }], ALICE), false);
  assert.equal(persistActivity([{ id: 'tx-1' }], ALICE), false);
});

test('corrupt stored JSON falls back to an empty collection', () => {
  installStorage({
    initial: {
      ['ammora-blueprint:drafts:v2:' + ALICE.toLowerCase()]: '{broken',
      ['ammora-blueprint:activity:v2:' + ALICE.toLowerCase()]: 'not-json',
    },
  });
  assert.deepEqual(loadDrafts(ALICE), []);
  assert.deepEqual(loadActivity(ALICE), []);
});

test('valid JSON that is not an array of objects falls back to an empty collection', () => {
  installStorage({
    initial: {
      ['ammora-blueprint:drafts:v2:' + ALICE.toLowerCase()]: '{"id":"draft-1"}',
      ['ammora-blueprint:activity:v2:' + ALICE.toLowerCase()]: '"a string"',
    },
  });
  assert.deepEqual(loadDrafts(ALICE), []);
  assert.deepEqual(loadActivity(ALICE), []);
});

test('non-object entries are dropped from stored collections', () => {
  installStorage({
    initial: {
      ['ammora-blueprint:drafts:v2:' + ALICE.toLowerCase()]: JSON.stringify([{ id: 'ok' }, null, 7, 'x', [1]]),
    },
  });
  assert.deepEqual(loadDrafts(ALICE), [{ id: 'ok' }]);
});

test('updating a draft preserves its original creation timestamp', () => {
  const createdAt = '2026-01-01T00:00:00.000Z';
  const original = [{ id: 'draft-1', name: 'Original', createdAt, updatedAt: createdAt }];
  const updated = upsertDraft(original, { id: 'draft-1', name: 'Updated' });

  assert.equal(updated.length, 1);
  assert.equal(updated[0].name, 'Updated');
  assert.equal(updated[0].createdAt, createdAt);
  assert.notEqual(updated[0].updatedAt, createdAt);
});

test('new drafts receive stable identifiers and timestamps', () => {
  const id = createId();
  assert.equal(typeof id, 'string');
  assert.ok(id.length > 5);

  const next = upsertDraft([], { id, name: 'New Token' });
  assert.equal(next.length, 1);
  assert.ok(next[0].createdAt);
  assert.equal(next[0].createdAt, next[0].updatedAt);
});
