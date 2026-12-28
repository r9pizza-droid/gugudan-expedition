import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_APPLIED_IDS,
  MergeConflictError,
  createDefaultData,
  mergeDocument,
  pickInitialSnapshot,
  resolveDesktopSyncAction,
  validData,
} from '../src/syncMerge.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeReceiptId(hexChar) {
  return hexChar.repeat(32);
}

test('concurrent manual passes merge cleanly and replay is idempotent', () => {
  const base = createDefaultData();
  const desiredA = clone(base);
  desiredA.students['학생 1'].passed = [1];
  const desiredB = clone(base);
  desiredB.students['학생 1'].passed = [2];

  const first = mergeDocument(
    { id: makeReceiptId('a'), base, data: desiredA },
    { data: clone(base), revision: 1, appliedIds: [] }
  );
  assert.equal(first.changed, true);
  assert.equal(first.doc.revision, 2);

  const second = mergeDocument(
    { id: makeReceiptId('b'), base, data: desiredB },
    first.doc
  );
  assert.equal(second.changed, true);
  assert.equal(second.doc.revision, 3);
  assert.deepEqual(second.doc.data.students['학생 1'].passed, [1, 2]);

  const replay = mergeDocument(
    { id: makeReceiptId('b'), base, data: desiredB },
    second.doc
  );
  assert.equal(replay.changed, false);
  assert.equal(replay.doc.revision, 3);
  assert.deepEqual(replay.doc.data.students['학생 1'].passed, [1, 2]);
});

test('appliedIds keeps at most 300 entries', () => {
  const base = createDefaultData();
  const desired = clone(base);
  desired.students['학생 1'].passed = [1];

  const existingIds = Array.from({ length: MAX_APPLIED_IDS }, (_, index) =>
    index.toString(16).padStart(32, '0')
  );
  const newId = makeReceiptId('f');

  const result = mergeDocument(
    { id: newId, base, data: desired },
    { data: clone(base), revision: 300, appliedIds: existingIds }
  );

  assert.equal(result.changed, true);
  assert.equal(result.doc.appliedIds.length, MAX_APPLIED_IDS);
  assert.equal(result.doc.appliedIds[0], existingIds[1]);
  assert.equal(result.doc.appliedIds[MAX_APPLIED_IDS - 1], newId);
});

test('counter deltas and practice best scores merge across concurrent updates', () => {
  const base = createDefaultData();
  base.students['학생 1'].practice = {
    days: { '9': { attempts: 0, best: 0 } },
    items: { '2,3': { wrong: 0, streak: 0, correct: 0 } },
  };
  const desiredA = clone(base);
  desiredA.students['학생 1'].wrong = { '2,3': 2 };
  desiredA.students['학생 1'].practice = {
    days: { '9': { attempts: 1, best: 80 } },
    items: { '2,3': { wrong: 1, streak: 0, correct: 2 } },
  };

  const desiredB = clone(base);
  desiredB.students['학생 1'].wrong = { '2,3': 1 };
  desiredB.students['학생 1'].practice = {
    days: { '9': { attempts: 2, best: 95 } },
    items: { '2,3': { wrong: 0, streak: 3, correct: 4 } },
  };

  const first = mergeDocument(
    { id: makeReceiptId('1'), base, data: desiredA },
    { data: clone(base), revision: 1, appliedIds: [] }
  );
  const second = mergeDocument(
    { id: makeReceiptId('2'), base, data: desiredB },
    first.doc
  );

  assert.equal(second.doc.data.students['학생 1'].wrong['2,3'], 3);
  assert.equal(second.doc.data.students['학생 1'].practice.days['9'].attempts, 3);
  assert.equal(second.doc.data.students['학생 1'].practice.days['9'].best, 95);
});

test('conflicting overlapping edits throw MergeConflictError with status 409', () => {
  const base = createDefaultData();
  const desiredA = clone(base);
  desiredA.students['학생 1'].outfitId = 'school';
  const current = clone(base);
  current.students['학생 1'].crown = true;
  current.students['학생 1'].outfitId = 'default';

  const desiredB = clone(base);
  desiredB.students['학생 1'].crown = false;
  desiredB.students['학생 1'].outfitId = 'school';

  // Both sides changed outfitId differently vs current? Test conflicting crown/outfitId.
  const remoteCurrent = clone(base);
  remoteCurrent.students['학생 1'].outfitId = 'school';
  const conflicting = clone(base);
  conflicting.students['학생 1'].outfitId = 'default';
  // Same base->desired vs current where both modified character
  const baseChar = clone(base);
  baseChar.students['학생 1'].character = 'boy';
  const desiredChar = clone(base);
  desiredChar.students['학생 1'].character = 'girl';

  assert.throws(
    () =>
      mergeDocument(
        { id: makeReceiptId('c'), base, data: desiredChar },
        { data: baseChar, revision: 1, appliedIds: [] }
      ),
    (error) => error instanceof MergeConflictError && error.status === 409
  );
});

test('pickInitialSnapshot prefers uid-scoped snapshot and falls back to legacy key', () => {
  const uidSnap = createDefaultData();
  uidSnap.students['학생 1'].passed = [1, 2, 3];
  const legacySnap = createDefaultData();
  legacySnap.students['학생 1'].passed = [1];

  const storageWithBoth = {
    map: new Map([
      ['gugudan-v37-snapshot:user123:', JSON.stringify({ revision: '5', data: uidSnap })],
      ['gugudan-v37-snapshot:', JSON.stringify({ revision: '2', data: legacySnap })],
    ]),
    getItem(k) {
      return this.map.get(k) ?? null;
    },
  };

  const pickedScoped = pickInitialSnapshot('user123', storageWithBoth);
  assert.deepEqual(pickedScoped.students['학생 1'].passed, [1, 2, 3]);

  const pickedFallback = pickInitialSnapshot('otherUser', storageWithBoth);
  assert.deepEqual(pickedFallback.students['학생 1'].passed, [1]);

  const emptyStorage = { getItem: () => null };
  assert.equal(pickInitialSnapshot('user123', emptyStorage), null);
  assert.equal(validData(createDefaultData()), true);
});

test('resolveDesktopSyncAction handles push, pull, noop, and updatedAt conflicts', () => {
  const localData = createDefaultData();
  const remoteData = createDefaultData();
  remoteData.students['학생 1'].passed = [1, 2];

  assert.equal(
    resolveDesktopSyncAction({ localData, remoteExists: false }).action,
    'push'
  );

  assert.equal(
    resolveDesktopSyncAction({
      localData,
      remoteExists: true,
      remoteData: clone(localData),
      remoteUpdatedAtMs: 2000,
      lastSyncedUpdatedAtMs: 1000,
    }).action,
    'noop'
  );

  const pullDecision = resolveDesktopSyncAction({
    localData,
    localDirty: false,
    remoteExists: true,
    remoteData,
    remoteUpdatedAtMs: 2000,
    lastSyncedUpdatedAtMs: 1000,
  });
  assert.equal(pullDecision.action, 'pull');
  assert.deepEqual(pullDecision.data.students['학생 1'].passed, [1, 2]);

  assert.equal(
    resolveDesktopSyncAction({
      localData,
      localDirty: true,
      remoteExists: true,
      remoteData,
      remoteUpdatedAtMs: 1000,
      lastSyncedUpdatedAtMs: 1000,
    }).action,
    'push'
  );

  const conflictDecision = resolveDesktopSyncAction({
    localData,
    localDirty: true,
    localModifiedAtMs: 1500,
    remoteExists: true,
    remoteData,
    remoteUpdatedAtMs: 2000,
    lastSyncedUpdatedAtMs: 1000,
  });
  assert.equal(conflictDecision.action, 'conflict');
  assert.equal(conflictDecision.reason, 'remote_newer');

  assert.equal(
    resolveDesktopSyncAction({
      localData,
      localDirty: true,
      remoteExists: true,
      remoteData,
      remoteUpdatedAtMs: 2000,
      lastSyncedUpdatedAtMs: 1000,
      preferDirection: 'pull',
    }).action,
    'pull'
  );
});
