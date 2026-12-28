import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { getFirebaseDb } from './firebase.ts';
import {
  createDefaultData,
  mergeDocument,
  pickInitialSnapshot,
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
