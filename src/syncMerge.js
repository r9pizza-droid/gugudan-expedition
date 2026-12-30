export const MAX_APPLIED_IDS = 300;

const MISSING = Symbol('MISSING');
const VALID_OUTFITS = new Set(['default', 'school']);
const VALID_CHARACTERS = new Set(['boy', 'girl']);

export class MergeConflictError extends Error {
  constructor(message = '동일한 기록이 다른 기기에서 수정됨') {
    super(message);
    this.name = 'MergeConflictError';
    this.status = 409;
  }
}

export function createDefaultData() {
  return {
    students: {
      '학생 1': {
        passed: [],
        wrong: {},
        finalWrong: {},
        crown: false,
        outfitId: 'default',
      },
    },
    active: '학생 1',
  };
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegSafeInt(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validCounts(value) {
  if (!isPlainObject(value)) return false;
  return Object.entries(value).every(
    ([key, count]) => /^[2-9],[1-9]$/.test(key) && Number.isSafeInteger(count) && count > 0
  );
}

function validPractice(practice) {
  if (practice === undefined) return true;
  if (!isPlainObject(practice) || !isPlainObject(practice.days) || !isPlainObject(practice.items)) {
    return false;
  }
  const daysValid = Object.entries(practice.days).every(
    ([day, stat]) =>
      /^(9|1[0-9]|2[0-5])$/.test(day) &&
      isPlainObject(stat) &&
      isNonNegSafeInt(stat.attempts) &&
      isNonNegSafeInt(stat.best) &&
      stat.best <= 100
  );
  if (!daysValid) return false;
  return Object.entries(practice.items).every(
    ([item, stat]) =>
      /^[2-9],[1-9]$/.test(item) &&
      isPlainObject(stat) &&
      isNonNegSafeInt(stat.wrong) &&
      isNonNegSafeInt(stat.streak) &&
      isNonNegSafeInt(stat.correct)
  );
}

/** Validates a Gugudan expedition data snapshot. */
export function validData(value) {
  if (!isPlainObject(value) || !isPlainObject(value.students)) return false;
  if (typeof value.active !== 'string' || !Object.hasOwn(value.students, value.active)) {
    return false;
  }
  const students = Object.values(value.students);
  if (students.length === 0) return false;
  return students.every((student) => {
    if (!isPlainObject(student)) return false;
    if (!validPractice(student.practice)) return false;
    if (student.outfitId !== undefined && !VALID_OUTFITS.has(student.outfitId)) return false;
    if (student.character !== undefined && !VALID_CHARACTERS.has(student.character)) return false;
    if (typeof student.crown !== 'boolean') return false;
    if (!Array.isArray(student.passed)) return false;
    if (!student.passed.every((day) => Number.isInteger(day) && day >= 1 && day <= 23)) return false;
    if (new Set(student.passed).size !== student.passed.length) return false;
    if (!validCounts(student.wrong)) return false;
    if (student.finalWrong !== undefined && !validCounts(student.finalWrong)) return false;
    return true;
  });
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === MISSING || b === MISSING) return false;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (typeof a === 'object') {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
  }
  return false;
}

/** Three-way merges a student progress tree relative to the client's base snapshot. */
export function mergeValue(base, desired, current, path = []) {
  if (deepEqual(desired, base)) return current;
  if (path.length === 1 && path[0] === 'active') return desired;
  if (
    path.length === 3 &&
    path[0] === 'students' &&
    path[2] === 'passed' &&
    Array.isArray(base) &&
    Array.isArray(desired) &&
    Array.isArray(current)
  ) {
    const baseSet = new Set(base);
    const desiredSet = new Set(desired);
    const merged = new Set(current);
    for (const day of baseSet) {
      if (!desiredSet.has(day)) merged.delete(day);
    }
    for (const day of desiredSet) {
      if (!baseSet.has(day)) merged.add(day);
    }
    return [...merged].sort((a, b) => a - b);
  }
  if (path.length >= 4 && path[0] === 'students') {
    const isCounter =
      ((path[2] === 'wrong' || path[2] === 'finalWrong') && path.length === 4) ||
      (path[2] === 'practice' &&
        path.length === 6 &&
        (path[5] === 'attempts' || path[5] === 'wrong' || path[5] === 'correct')) ||
      (path[2] === 'timings' && path.length === 5 && path[4] === 'count') ||
      (path[2] === 'timeAttack' && path.length === 5 && path[4] === 'attempts');
    if (
      isCounter &&
      Number.isInteger(desired) &&
      (base === MISSING || Number.isInteger(base)) &&
      (current === MISSING || Number.isInteger(current))
    ) {
      const b = base === MISSING ? 0 : base;
      const c = current === MISSING ? 0 : current;
      if (desired > b) {
        if (current === MISSING && base !== MISSING) {
          throw new MergeConflictError('삭제된 기록');
        }
        return c + desired - b;
      }
    }
    if (
      path[path.length - 1] === 'best' &&
      Number.isInteger(base) &&
      Number.isInteger(desired) &&
      Number.isInteger(current) &&
      desired >= base
    ) {
      return Math.max(desired, current);
    }
    if (
      path[2] === 'timeAttack' &&
      path.length === 5 &&
      (path[4] === 'bestCorrect' || path[4] === 'bestCombo' || path[4] === 'bestAccuracy') &&
      Number.isInteger(desired) &&
      Number.isInteger(current)
    ) {
      return Math.max(desired, current);
    }
    if (
      path[2] === 'timeAttack' &&
      path.length === 5 &&
      path[4] === 'bestMs' &&
      Number.isInteger(desired) &&
      Number.isInteger(current)
    ) {
      if (current === 0) return desired;
      if (desired === 0) return current;
      return Math.min(desired, current);
    }
    if (
      path[2] === 'timings' &&
      path.length === 5 &&
      path[4] === 'bestMs' &&
      Number.isInteger(desired) &&
      Number.isInteger(current)
    ) {
      return Math.min(desired, current);
    }
    if (path[2] === 'timings' && path.length === 5 && path[4] === 'lastMs') {
      return desired;
    }
  }
  if (
    isPlainObject(desired) &&
    isPlainObject(current) &&
    (isPlainObject(base) || base === MISSING)
  ) {
    if (base === MISSING && path.length === 2 && path[0] === 'students') {
      throw new MergeConflictError('동일한 학생 이름');
    }
    const baseObj = base === MISSING ? {} : base;
    const out = {};
    const keys = new Set([
      ...Object.keys(current),
      ...Object.keys(desired),
      ...Object.keys(baseObj),
    ]);
    for (const key of keys) {
      const next = mergeValue(
        Object.hasOwn(baseObj, key) ? baseObj[key] : MISSING,
        Object.hasOwn(desired, key) ? desired[key] : MISSING,
        Object.hasOwn(current, key) ? current[key] : MISSING,
        [...path, key]
      );
      if (next !== MISSING) out[key] = next;
    }
    return out;
  }
  if (deepEqual(current, base) || deepEqual(current, desired)) return desired;
  throw new MergeConflictError('동일한 기록이 다른 기기에서 수정됨');
}

/**
 * Validates and idempotently merges one save payload into a remote document wrapper.
 * Keeps at most MAX_APPLIED_IDS (300) receipt IDs in appliedIds.
 */
export function mergeDocument(payload, remoteDoc) {
  if (!isPlainObject(payload) || !/^[a-f0-9]{32}$/.test(String(payload.id || ''))) {
    throw new Error('Invalid save ID');
  }
  const { base, data: desired } = payload;
  if (!validData(base) || !validData(desired) || '_applied' in base || '_applied' in desired) {
    throw new Error('Invalid save');
  }
  const baseDoc = isPlainObject(remoteDoc) ? remoteDoc : {};
  const appliedIds = Array.isArray(baseDoc.appliedIds) ? baseDoc.appliedIds : [];
  const currentData = validData(baseDoc.data) ? baseDoc.data : createDefaultData();
  const currentRevision = Number.isInteger(baseDoc.revision) ? baseDoc.revision : 0;

  if (appliedIds.includes(payload.id)) {
    return {
      changed: false,
      doc: {
        data: cloneJson(currentData),
        revision: currentRevision,
        appliedIds: appliedIds.slice(-MAX_APPLIED_IDS),
      },
    };
  }

  const updated = mergeValue(base, desired, currentData);
  if (!isPlainObject(updated) || !isPlainObject(updated.students)) {
    throw new MergeConflictError('저장된 학생 정보 변경');
  }
  if (!Object.hasOwn(updated.students, updated.active)) {
    updated.active = Object.keys(updated.students)[0] || '';
  }
  if (!validData(updated)) {
    throw new MergeConflictError('저장된 학생 정보 변경');
  }

  return {
    changed: true,
    doc: {
      data: cloneJson(updated),
      revision: currentRevision + 1,
      appliedIds: [...appliedIds, payload.id].slice(-MAX_APPLIED_IDS),
    },
  };
}

/** Picks a valid local snapshot to migrate on first cloud login (<uid>: first, then legacy). */
export function pickInitialSnapshot(uid, storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  const keys = uid
    ? [`gugudan-v37-snapshot:${uid}:`, 'gugudan-v37-snapshot:']
    : ['gugudan-v37-snapshot:'];
  for (const key of keys) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && validData(parsed.data)) {
        return cloneJson(parsed.data);
      }
    } catch {
      // Ignore malformed local snapshot and try fallback key.
    }
  }
  return null;
}

/**
 * Resolves desktop-app vs Firestore sync direction using updatedAt timestamps.
 * Returns { action: 'push' | 'pull' | 'noop' | 'conflict', ... }.
 */
export function resolveDesktopSyncAction({
  localData,
  localDirty = false,
  localModifiedAtMs = 0,
  remoteExists = false,
  remoteData = null,
  remoteUpdatedAtMs = 0,
  lastSyncedUpdatedAtMs = 0,
  preferDirection = null,
}) {
  if (!validData(localData)) {
    throw new Error('로컬 학습 기록 형식이 올바르지 않습니다.');
  }
  if (!remoteExists || !validData(remoteData)) {
    return { action: 'push', reason: 'remote_empty' };
  }
  if (deepEqual(localData, remoteData)) {
    return { action: 'noop', reason: 'in_sync', updatedAtMs: remoteUpdatedAtMs };
  }
  if (preferDirection === 'pull') {
    return {
      action: 'pull',
      reason: 'user_confirmed_pull',
      data: cloneJson(remoteData),
      updatedAtMs: remoteUpdatedAtMs,
    };
  }
  if (preferDirection === 'push') {
    return { action: 'push', reason: 'user_confirmed_push' };
  }

  const remoteChanged = remoteUpdatedAtMs > lastSyncedUpdatedAtMs;
  if (lastSyncedUpdatedAtMs === 0) {
    return {
      action: 'conflict',
      reason: remoteUpdatedAtMs >= localModifiedAtMs ? 'remote_newer' : 'local_newer',
      remoteData: cloneJson(remoteData),
      remoteUpdatedAtMs,
      localModifiedAtMs,
    };
  }
  if (remoteChanged && !localDirty) {
    return {
      action: 'pull',
      reason: 'remote_newer',
      data: cloneJson(remoteData),
      updatedAtMs: remoteUpdatedAtMs,
    };
  }
  if (!remoteChanged && localDirty) {
    return { action: 'push', reason: 'local_newer' };
  }
  return {
    action: 'conflict',
    reason: remoteUpdatedAtMs >= localModifiedAtMs ? 'remote_newer' : 'local_newer',
    remoteData: cloneJson(remoteData),
    remoteUpdatedAtMs,
    localModifiedAtMs,
  };
}
