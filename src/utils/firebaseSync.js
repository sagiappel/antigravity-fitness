// Firebase Authentication (Google Sign-In) + Cloud Firestore Real-Time Sync
// Uses official Modular Firebase Web SDK v11 via Google CDN ES Modules (zero build step).

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js';

export const FIREBASE_CONFIG = {
  projectId: 'antigravity-fitness-4c50e',
  appId: '1:243784480441:web:c810d0604a2312a6210d68',
  storageBucket: 'antigravity-fitness-4c50e.firebasestorage.app',
  apiKey: 'AIzaSyDiuR14i4COkNnTPWVVqFGLLsHpUEW5Sy0',
  authDomain: 'antigravity-fitness-4c50e.firebaseapp.com',
  messagingSenderId: '243784480441',
  measurementId: 'G-NPDDM2PWWZ',
};

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let currentUser = null;
let unsubState = null;
let unsubWorkouts = null;
let statePushTimer = null;
let isApplyingRemote = false;

/**
 * Strip local state down to the exact schema validated by `firestore.rules` (`users/{uid}/fitness/state`).
 */
function sanitizeStateForFirestore(state) {
  const cleanSips = {
    date: String(state.sipsToday?.date || '').slice(0, 32),
    count: Math.max(0, Math.min(500, Math.round(Number(state.sipsToday?.count) || 0))),
  };

  let cleanSession = null;
  if (state.activeSession && typeof state.activeSession === 'object') {
    cleanSession = {
      dayId: ['push', 'pull', 'legs', 'fullbody'].includes(state.activeSession.dayId)
        ? state.activeSession.dayId
        : 'push',
      dayLabel: String(state.activeSession.dayLabel || '').slice(0, 40),
      modeId: ['normal', 'post_surf', 'tight_calves', 'gudauri_taper'].includes(
        state.activeSession.modeId
      )
        ? state.activeSession.modeId
        : 'normal',
      activeExIndex: Math.max(0, Math.min(50, Math.round(Number(state.activeSession.activeExIndex) || 0))),
      activeSetNum: Math.max(0, Math.min(20, Math.round(Number(state.activeSession.activeSetNum) || 1))),
      setLogs:
        state.activeSession.setLogs && typeof state.activeSession.setLogs === 'object'
          ? state.activeSession.setLogs
          : {},
      updatedAt: String(state.activeSession.updatedAt || new Date().toISOString()).slice(0, 40),
    };
  }

  return {
    theme: state.theme === 'light' ? 'light' : 'dark',
    soundEnabled: Boolean(state.soundEnabled),
    dayMode: ['normal', 'post_surf', 'tight_calves', 'gudauri_taper'].includes(state.dayMode)
      ? state.dayMode
      : 'normal',
    customRestSec: state.customRestSec || {},
    disabledExtraLeft: state.disabledExtraLeft || {},
    sipsToday: cleanSips,
    overloadProgress: state.overloadProgress || {},
    records: state.records || {},
    activeSession: cleanSession,
    updatedAt: Date.now(),
  };
}

/**
 * Strip a workout history item to the exact schema validated by `firestore.rules` (`users/{uid}/workouts/{id}`).
 */
function sanitizeWorkoutForFirestore(entry) {
  const validDayId = ['push', 'pull', 'legs', 'fullbody'].includes(entry.dayId)
    ? entry.dayId
    : 'push';
  const validModeId = ['normal', 'post_surf', 'tight_calves', 'gudauri_taper'].includes(entry.modeId)
    ? entry.modeId
    : 'normal';
  return {
    id: String(entry.id || `w_${Date.now()}`).slice(0, 64),
    isoTimestamp: String(entry.isoTimestamp || new Date().toISOString()).slice(0, 40),
    date: String(entry.date || '').slice(0, 32),
    dayId: validDayId,
    dayLabel: String(entry.dayLabel || validDayId.toUpperCase()).slice(0, 40),
    titleHe: String(entry.titleHe || validDayId).slice(0, 160),
    location: String(entry.location || 'בית').slice(0, 80),
    modeId: validModeId,
    isPartial: Boolean(entry.isPartial),
    sipsCount: Math.max(0, Math.min(500, Math.round(Number(entry.sipsCount) || 0))),
    exercises: Array.isArray(entry.exercises) ? entry.exercises.slice(0, 30) : [],
    logText: String(entry.logText || '').slice(0, 8000),
    createdAt: Date.now(),
  };
}

export function getCurrentCloudUser() {
  return currentUser;
}

export async function signInWithGoogle() {
  try {
    const res = await signInWithPopup(auth, googleProvider);
    return res.user;
  } catch (err) {
    // Fallback cleanly to redirect on mobile Safari / restricted popup browsers
    if (
      err?.code === 'auth/popup-blocked' ||
      err?.code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function signOutCloud() {
  stopListeners();
  await signOut(auth);
}

function stopListeners() {
  if (unsubState) {
    unsubState();
    unsubState = null;
  }
  if (unsubWorkouts) {
    unsubWorkouts();
    unsubWorkouts = null;
  }
}

export function pushStateToCloud(localState, immediate = false) {
  if (!currentUser || isApplyingRemote) return;
  clearTimeout(statePushTimer);
  const run = async () => {
    if (!currentUser) return;
    try {
      const ref = doc(db, 'users', currentUser.uid, 'fitness', 'state');
      await setDoc(ref, sanitizeStateForFirestore(localState), { merge: true });
    } catch (err) {
      console.warn('[FirebaseSync] state push failed:', err);
    }
  };
  if (immediate) {
    run();
  } else {
    statePushTimer = setTimeout(run, 450);
  }
}

export async function pushWorkoutToCloud(workoutEntry) {
  if (!currentUser || !workoutEntry?.id) return;
  try {
    const clean = sanitizeWorkoutForFirestore(workoutEntry);
    const ref = doc(db, 'users', currentUser.uid, 'workouts', clean.id);
    await setDoc(ref, clean);
  } catch (err) {
    console.warn('[FirebaseSync] workout push failed:', err);
  }
}

export async function deleteWorkoutFromCloud(entryId) {
  if (!currentUser || !entryId) return;
  try {
    const ref = doc(db, 'users', currentUser.uid, 'workouts', String(entryId));
    await deleteDoc(ref);
  } catch (err) {
    console.warn('[FirebaseSync] workout delete failed:', err);
  }
}

/**
 * Initialize auth observer & real-time Firestore sync.
 */
export function initFirebaseSync({
  getLocalState,
  onAuthChange,
  onRemoteState,
  onRemoteWorkouts,
  onSyncStatus,
}) {
  // Handle redirect result silently if mobile browser used signInWithRedirect
  getRedirectResult(auth).catch((err) => {
    console.warn('[FirebaseSync] redirect sign-in note:', err?.code || err);
  });

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    stopListeners();
    onAuthChange?.(user);

    if (!user) {
      onSyncStatus?.('offline');
      return;
    }

    onSyncStatus?.('syncing');
    const stateRef = doc(db, 'users', user.uid, 'fitness', 'state');

    // First-time bootstrap: if cloud has no state doc yet, seed it with existing local progress!
    try {
      const snap = await getDoc(stateRef);
      if (!snap.exists()) {
        const local = getLocalState();
        await setDoc(stateRef, sanitizeStateForFirestore(local));
        if (Array.isArray(local.history)) {
          for (const w of local.history.slice(0, 20)) {
            if (w && w.id) {
              await pushWorkoutToCloud(w);
            }
          }
        }
      }
    } catch (err) {
      console.warn('[FirebaseSync] bootstrap check failed:', err);
      onSyncStatus?.('error');
    }

    // Live listener for fitness/state
    unsubState = onSnapshot(
      stateRef,
      (docSnap) => {
        if (!docSnap.exists()) return;
        const data = docSnap.data();
        isApplyingRemote = true;
        try {
          onRemoteState?.(data);
        } finally {
          isApplyingRemote = false;
        }
        onSyncStatus?.('synced');
      },
      (err) => {
        console.warn('[FirebaseSync] state snapshot error:', err);
        onSyncStatus?.('error');
      }
    );

    // Live listener for workout history collection
    const workoutsQ = query(
      collection(db, 'users', user.uid, 'workouts'),
      orderBy('isoTimestamp', 'desc'),
      limit(60)
    );
    unsubWorkouts = onSnapshot(
      workoutsQ,
      (qSnap) => {
        const items = [];
        qSnap.forEach((d) => items.push(d.data()));
        isApplyingRemote = true;
        try {
          onRemoteWorkouts?.(items);
        } finally {
          isApplyingRemote = false;
        }
        onSyncStatus?.('synced');
      },
      (err) => {
        console.warn('[FirebaseSync] workouts snapshot error:', err);
      }
    );
  });
}
