import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { getFirebaseDb } from './firebase.ts';
import {
  createDefaultData,
  mergeDocument,
  pickInitialSnapshot,
  resolveDesktopSyncAction,
  validData,
} from './syncMerge.js';

function progressDocRef(uid: string) {
  return doc(getFirebaseDb(), 'users', uid, 'progress', 'gugudan');
}

export interface SyncResponse {
  ok?: boolean;
  data: Record<string, unknown>;
  revision: string;
}

/**
 * Fetches the user's cloud progress document, migrating any valid local snapshot
 * on first login when the remote document is absent or empty.
 */
export async function fetchCloudData(uid: string): Promise<SyncResponse> {
  const db = getFirebaseDb();
  const ref = progressDocRef(uid);

  const fastSnap = await getDoc(ref);
  if (fastSnap.exists()) {
    const remote = fastSnap.data();
    if (remote && validData(remote.data)) {
      return {
        data: remote.data as Record<string, unknown>,
        revision: String(remote.revision ?? 1),
      };
    }
  }

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) {
      const remote = snap.data();
      if (remote && validData(remote.data)) {
        return {
          data: remote.data as Record<string, unknown>,
          revision: String(remote.revision ?? 1),
        };
      }
    }

    const initialData = pickInitialSnapshot(uid) ?? createDefaultData();
    tx.set(ref, {
      data: initialData,
      revision: 1,
      appliedIds: [],
      updatedAt: serverTimestamp(),
    });
    return {
      data: initialData,
      revision: '1',
    };
  });
}

/**
 * Atomically merges a pending save entry into users/{uid}/progress/gugudan
 * via Firestore runTransaction, preserving up to 300 appliedIds.
 */
export async function commitCloudChanges(
  uid: string,
  payload: { id: string; base: unknown; data: unknown }
): Promise<SyncResponse> {
  const db = getFirebaseDb();
  const ref = progressDocRef(uid);

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists() ? snap.data() : null;
    const hasValidRemote = Boolean(existing && validData(existing.data));
    const remoteDoc = hasValidRemote
      ? {
          data: existing!.data,
          revision: Number.isInteger(existing!.revision) ? existing!.revision : 0,
          appliedIds: Array.isArray(existing!.appliedIds) ? existing!.appliedIds : [],
        }
      : {
          data: pickInitialSnapshot(uid) ?? createDefaultData(),
          revision: 0,
          appliedIds: [],
        };

    const result = mergeDocument(payload, remoteDoc);
    if (result.changed || !hasValidRemote) {
      tx.set(ref, {
        data: result.doc.data,
        revision: result.doc.revision,
        appliedIds: result.doc.appliedIds,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      ok: true,
      data: result.doc.data,
      revision: String(result.doc.revision),
    };
  });
}

function toMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (value && typeof value === 'object' && 'seconds' in value && typeof (value as { seconds: number }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export interface DesktopSyncResult {
  status: 'pushed' | 'pulled' | 'synced' | 'conflict';
  data?: Record<string, unknown>;
  updatedAtMs: number;
  reason?: string;
}

/**
 * Synchronizes the packaged desktop app's local data with users/{uid}/progress/gugudan
 * using Firestore updatedAt timestamps for conflict detection.
 */
export async function syncDesktopProgress(
  uid: string,
  localData: Record<string, unknown>,
  options: {
    localDirty?: boolean;
    localModifiedAtMs?: number;
    lastSyncedUpdatedAtMs?: number;
    preferDirection?: 'push' | 'pull' | null;
  } = {}
): Promise<DesktopSyncResult> {
  const db = getFirebaseDb();
  const ref = progressDocRef(uid);

  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists() ? snap.data() : null;
    const remoteExists = Boolean(existing && validData(existing.data));
    const remoteUpdatedAtMs = remoteExists ? toMillis(existing?.updatedAt) : 0;

    const decision = resolveDesktopSyncAction({
      localData,
      localDirty: Boolean(options.localDirty),
      localModifiedAtMs: options.localModifiedAtMs ?? 0,
      remoteExists,
      remoteData: remoteExists ? existing!.data : null,
      remoteUpdatedAtMs,
      lastSyncedUpdatedAtMs: options.lastSyncedUpdatedAtMs ?? 0,
      preferDirection: options.preferDirection ?? null,
    });

    if (decision.action === 'push') {
      const nextRevision = remoteExists && Number.isInteger(existing?.revision) ? existing!.revision + 1 : 1;
      const appliedIds = remoteExists && Array.isArray(existing?.appliedIds) ? existing!.appliedIds : [];
      tx.set(ref, {
        data: localData,
        revision: nextRevision,
        appliedIds,
        updatedAt: serverTimestamp(),
      });
      return { status: 'pushed' as const, updatedAtMs: 0 };
    }

    if (decision.action === 'pull') {
      return {
        status: 'pulled' as const,
        data: decision.data as Record<string, unknown>,
        updatedAtMs: decision.updatedAtMs ?? remoteUpdatedAtMs,
      };
    }

    if (decision.action === 'conflict') {
      return {
        status: 'conflict' as const,
        data: decision.remoteData as Record<string, unknown>,
        updatedAtMs: decision.remoteUpdatedAtMs ?? remoteUpdatedAtMs,
        reason: decision.reason,
      };
    }

    return {
      status: 'synced' as const,
      updatedAtMs: decision.updatedAtMs ?? remoteUpdatedAtMs,
    };
  });

  if (outcome.status === 'pushed') {
    const freshSnap = await getDoc(ref);
    const freshUpdatedAt = freshSnap.exists() ? toMillis(freshSnap.data()?.updatedAt) : 0;
    return {
      status: 'pushed',
      updatedAtMs: freshUpdatedAt || Date.now(),
    };
  }

  return outcome;
}
