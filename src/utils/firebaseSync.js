// Firebase Authentication (Google Sign-In) + Cloud Firestore Smart Two-Way Merge Sync
// Automatically merges Phone + Computer data (additive union of workouts, max sips, highest overload stage,
// newest records, merged custom rest timers) with zero manual action required.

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
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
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
let lastSyncError = null;
let lastSyncedAt = null;
const recentlyDeletedIds = new Set();
const SYNCED_IDS_KEY = 'antigravity_synced_workout_ids_v1';

function loadSyncedWorkoutIds() {
  try {
    const raw = localStorage.getItem(SYNCED_IDS_KEY);
    return new Set(Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveSyncedWorkoutIds(idSet) {
  try {
    localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify(Array.from(idSet).slice(-200)));
  } catch {
    // ignore quota errors
  }
}

function stripUndefined(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripUndefined).filter((v) => v !== undefined);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = stripUndefined(v);
  }
  return out;
}

function parseShortDateScore(ddmmyy) {
  // Converts "28/12/26" -> 20261228 for reliable date comparison
  if (!ddmmyy || typeof ddmmyy !== 'string') return 0;
  const parts = ddmmyy.split('/');
  if (parts.length !== 3) return 0;
  const dd = parseInt(parts[0], 10) || 0;
  const mm = parseInt(parts[1], 10) || 0;
  const yy = parseInt(parts[2], 10) || 0;
  return (2000 + yy) * 10000 + mm * 100 + dd;
}

function parseTodayDateScore(ymd) {
  // Converts "2026-12-28" -> 20261228
  if (!ymd || typeof ymd !== 'string') return 0;
  const parts = ymd.split('-');
  if (parts.length !== 3) return 0;
  return (parseInt(parts[0], 10) || 0) * 10000 + (parseInt(parts[1], 10) || 0) * 100 + (parseInt(parts[2], 10) || 0);
}

function countSessionSets(sess) {
  if (!sess || !sess.setLogs || typeof sess.setLogs !== 'object') return 0;
  return Object.values(sess.setLogs).reduce(
    (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
    0
  );
}

/**
 * Smart conflict-free merge of local & remote fitness state (Phone <-> Computer).
 * Never lets an empty/older device overwrite progress from the other device!
 */
export function mergeFitnessStates(local, remote) {
  if (!remote || typeof remote !== 'object') return local;
  const merged = structuredClone(local);

  const remoteTs = Number(remote.updatedAt) || 0;
  const localTs = Number(local.updatedAt) || 0;
  const remoteIsNewer = remoteTs >= localTs;

  // Preferences (theme, sound, dayMode): take newer device's choice
  if (remoteIsNewer) {
    if (remote.theme === 'dark' || remote.theme === 'light') merged.theme = remote.theme;
    if (typeof remote.soundEnabled === 'boolean') merged.soundEnabled = remote.soundEnabled;
    if (['normal', 'post_surf', 'tight_calves', 'gudauri_taper'].includes(remote.dayMode)) {
      merged.dayMode = remote.dayMode;
    }
  }

  // Hydration sipsToday: same day -> MAX (additive-safe); different day -> NEWER date
  const lSips = local.sipsToday || { date: '', count: 0 };
  const rSips = remote.sipsToday || { date: '', count: 0 };
  const lScore = parseTodayDateScore(lSips.date);
  const rScore = parseTodayDateScore(rSips.date);
  if (lSips.date && lSips.date === rSips.date) {
    merged.sipsToday = {
      date: lSips.date,
      count: Math.max(Number(lSips.count) || 0, Number(rSips.count) || 0),
    };
  } else if (rScore > lScore) {
    merged.sipsToday = { date: rSips.date, count: Number(rSips.count) || 0 };
  }

  // Custom Rest Timers: union keys from both devices (remote wins on conflict only if newer)
  merged.customRestSec = remoteIsNewer
    ? { ...(local.customRestSec || {}), ...(remote.customRestSec || {}) }
    : { ...(remote.customRestSec || {}), ...(local.customRestSec || {}) };

  // Disabled Extra Left: union
  merged.disabledExtraLeft = {
    ...(local.disabledExtraLeft || {}),
    ...(remote.disabledExtraLeft || {}),
  };

  // Progressive Overload Progress: NEVER downgrade a stage! Keep highest stageIndex (or newer date on tie)
  const allOverloadKeys = new Set([
    ...Object.keys(local.overloadProgress || {}),
    ...Object.keys(remote.overloadProgress || {}),
  ]);
  merged.overloadProgress = {};
  for (const exId of allOverloadKeys) {
    const l = local.overloadProgress?.[exId];
    const r = remote.overloadProgress?.[exId];
    if (!l) {
      merged.overloadProgress[exId] = structuredClone(r);
    } else if (!r) {
      merged.overloadProgress[exId] = structuredClone(l);
    } else {
      const lStage = Number(l.stageIndex) || 0;
      const rStage = Number(r.stageIndex) || 0;
      if (rStage > lStage) {
        merged.overloadProgress[exId] = structuredClone(r);
      } else if (lStage > rStage) {
        merged.overloadProgress[exId] = structuredClone(l);
      } else {
        const lDateScore = parseShortDateScore(l.lastDate);
        const rDateScore = parseShortDateScore(r.lastDate);
        const pick = rDateScore > lDateScore || (rDateScore === lDateScore && remoteIsNewer) ? r : l;
        merged.overloadProgress[exId] = structuredClone(pick);
      }
    }
  }

  // Personal Records: keep newest date per exercise across both devices
  const allRecKeys = new Set([
    ...Object.keys(local.records || {}),
    ...Object.keys(remote.records || {}),
  ]);
  merged.records = {};
  for (const exId of allRecKeys) {
    const l = local.records?.[exId];
    const r = remote.records?.[exId];
    if (!l) {
      merged.records[exId] = structuredClone(r);
    } else if (!r) {
      merged.records[exId] = structuredClone(l);
    } else {
      const lScoreD = parseShortDateScore(l.lastDate);
      const rScoreD = parseShortDateScore(r.lastDate);
      merged.records[exId] = structuredClone(
        rScoreD > lScoreD || (rScoreD === lScoreD && remoteIsNewer) ? r : l
      );
    }
  }

  // Active in-progress session: STRICTLY trust the newer device's state (including explicit null!).
  // NEVER resurrect a cleared session after a workout was finished or discarded!
  if (remoteTs > localTs) {
    merged.activeSession = remote.activeSession ? structuredClone(remote.activeSession) : null;
  } else if (localTs > remoteTs) {
    merged.activeSession = local.activeSession ? structuredClone(local.activeSession) : null;
  } else {
    const lSets = countSessionSets(local.activeSession);
    const rSets = countSessionSets(remote.activeSession);
    merged.activeSession =
      rSets > lSets
        ? structuredClone(remote.activeSession)
        : local.activeSession
        ? structuredClone(local.activeSession)
        : null;
  }

  merged.updatedAt = Math.max(localTs, remoteTs, Date.now());
  return merged;
}

/**
 * Ensure every workout entry has a deterministic non-empty ID & valid fields for Firestore rules.
 */
export function ensureWorkoutId(entry, fallbackIdx = 0) {
  if (entry.id && typeof entry.id === 'string' && entry.id.trim()) return entry.id.trim().slice(0, 64);
  const safeDate = String(entry.date || 'legacy').replace(/[^0-9a-zA-Z]/g, '');
  const safeDay = String(entry.dayId || 'workout').replace(/[^0-9a-zA-Z]/g, '');
  return `w_${safeDate}_${safeDay}_${fallbackIdx}`.slice(0, 64);
}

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
    cleanSession = stripUndefined({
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
    });
  }

  return stripUndefined({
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
    updatedAt: Math.max(0, Math.round(Number(state.updatedAt) || Date.now())),
  });
}

/**
 * Strip a workout history item to the exact schema validated by `firestore.rules` (`users/{uid}/workouts/{id}`).
 */
function sanitizeWorkoutForFirestore(entry, fallbackIdx = 0) {
  const validDayId = ['push', 'pull', 'legs', 'fullbody'].includes(entry.dayId)
    ? entry.dayId
    : 'push';
  const validModeId = ['normal', 'post_surf', 'tight_calves', 'gudauri_taper'].includes(entry.modeId)
    ? entry.modeId
    : 'normal';

  const cleanExercises = Array.isArray(entry.exercises)
    ? entry.exercises.slice(0, 30).map((ex) =>
        stripUndefined({
          id: String(ex?.id || 'ex').slice(0, 64),
          nameHe: String(ex?.nameHe || ex?.nameEn || 'תרגיל').slice(0, 160),
          nameEn: String(ex?.nameEn || ex?.nameHe || 'Exercise').slice(0, 160),
          tier: Number(ex?.tier) || 2,
          anchorNum: ex?.anchorNum ?? null,
          weightNote: String(ex?.weightNote || '').slice(0, 160),
          stageLabel: ex?.stageLabel ? String(ex.stageLabel).slice(0, 120) : null,
          isIsometric: Boolean(ex?.isIsometric),
          setsLogged: Array.isArray(ex?.setsLogged) ? ex.setsLogged.slice(0, 20) : [],
          restSecUsed: Number(ex?.restSecUsed) || 60,
        })
      )
    : [];

  return stripUndefined({
    id: ensureWorkoutId(entry, fallbackIdx),
    isoTimestamp: String(entry.isoTimestamp || new Date().toISOString()).slice(0, 40),
    date: String(entry.date || '28/12/26').slice(0, 32),
    dayId: validDayId,
    dayLabel: String(entry.dayLabel || validDayId.toUpperCase()).slice(0, 40),
    titleHe: String(entry.titleHe || entry.dayLabel || validDayId).slice(0, 160),
    location: String(entry.location || 'בית').slice(0, 80),
    modeId: validModeId,
    isPartial: Boolean(entry.isPartial),
    sipsCount: Math.max(0, Math.min(500, Math.round(Number(entry.sipsCount) || 0))),
    exercises: cleanExercises,
    logText: String(entry.logText || '').slice(0, 8000),
    createdAt: Math.max(0, Math.round(Number(entry.createdAt) || Date.now())),
  });
}

export function getCurrentCloudUser() {
  return currentUser;
}

export function getSyncDiagnostics() {
  return { lastSyncError, lastSyncedAt };
}

export async function signInWithGoogle() {
  try {
    const res = await signInWithPopup(auth, googleProvider);
    return res.user;
  } catch (err) {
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

let statusCallbackRef = null;
let errorCallbackRef = null;
let forceTwoWayMergeFn = null;

function notifyStatus(status, err = null) {
  if (err) {
    lastSyncError = err?.code || err?.message || String(err);
    errorCallbackRef?.(lastSyncError);
  } else if (status === 'synced') {
    lastSyncError = null;
    lastSyncedAt = new Date();
  }
  statusCallbackRef?.(status, lastSyncError);
}

/**
 * Atomically add +delta water sips in Firestore via Transaction (Phone + Computer TRUE SUM!).
 * Prevents a device showing 0 from ever overwriting 5 in the cloud.
 */
export async function addCloudWaterSip(todayDateStr, delta = 1) {
  if (!currentUser || !todayDateStr) return null;
  notifyStatus('syncing');
  try {
    const stateRef = doc(db, 'users', currentUser.uid, 'fitness', 'state');
    const finalCount = await runTransaction(db, async (tx) => {
      const snap = await tx.get(stateRef);
      const existing = snap.exists() ? snap.data() : {};
      const prevSips = existing.sipsToday || { date: '', count: 0 };
      const baseCount = prevSips.date === todayDateStr ? Number(prevSips.count) || 0 : 0;
      const nextCount = Math.max(0, Math.min(500, Math.round(baseCount + delta)));
      tx.set(
        stateRef,
        {
          sipsToday: { date: String(todayDateStr).slice(0, 32), count: nextCount },
          updatedAt: Date.now(),
        },
        { merge: true }
      );
      return nextCount;
    });
    notifyStatus('synced');
    return finalCount;
  } catch (err) {
    console.error('[FirebaseSync] atomic sip add failed:', err);
    notifyStatus('error', err);
    return null;
  }
}

/**
 * Trigger a full safe two-way merge (Read Cloud -> Merge with Local -> Push Merged).
 * Never blindly overwrites cloud with stale local 0s!
 */
export async function forceTwoWaySync() {
  if (!currentUser || !forceTwoWayMergeFn) return false;
  await forceTwoWayMergeFn(currentUser);
  return true;
}

export function pushStateToCloud(localState, immediate = false, { clearSession = false } = {}) {
  if (!currentUser || isApplyingRemote) return;
  clearTimeout(statePushTimer);
  const run = async () => {
    if (!currentUser) return;
    notifyStatus('syncing');
    try {
      const ref = doc(db, 'users', currentUser.uid, 'fitness', 'state');
      // Always perform safe read-merge-write transaction so two devices NEVER clobber each other!
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const remote = snap.exists() ? snap.data() : null;
        const remoteTs = Number(remote?.updatedAt) || 0;
        const nextTs = Math.max(Date.now(), remoteTs + 1);
        localState.updatedAt = nextTs;
        const safeMerged = remote ? mergeFitnessStates(localState, remote) : localState;
        if (clearSession) safeMerged.activeSession = null;
        safeMerged.updatedAt = nextTs;
        tx.set(ref, sanitizeStateForFirestore(safeMerged), { merge: true });
      });
      notifyStatus('synced');
    } catch (err) {
      console.error('[FirebaseSync] state push failed:', err);
      notifyStatus('error', err);
    }
  };
  if (immediate) {
    run();
  } else {
    statePushTimer = setTimeout(run, 350);
  }
}

export async function pushWorkoutToCloud(workoutEntry, fallbackIdx = 0) {
  if (!currentUser || !workoutEntry) return;
  notifyStatus('syncing');
  try {
    const clean = sanitizeWorkoutForFirestore(workoutEntry, fallbackIdx);
    const ref = doc(db, 'users', currentUser.uid, 'workouts', clean.id);
    await setDoc(ref, clean);
    const known = loadSyncedWorkoutIds();
    known.add(clean.id);
    saveSyncedWorkoutIds(known);
    notifyStatus('synced');
  } catch (err) {
    console.error('[FirebaseSync] workout push failed:', err);
    notifyStatus('error', err);
  }
}

export async function deleteWorkoutFromCloud(entryId) {
  if (!entryId) return;
  const idStr = String(entryId);
  recentlyDeletedIds.add(idStr);
  const known = loadSyncedWorkoutIds();
  known.add(idStr);
  saveSyncedWorkoutIds(known);
  if (!currentUser) return;
  notifyStatus('syncing');
  try {
    const ref = doc(db, 'users', currentUser.uid, 'workouts', idStr);
    await deleteDoc(ref);
    notifyStatus('synced');
  } catch (err) {
    console.error('[FirebaseSync] workout delete failed:', err);
    notifyStatus('error', err);
  }
}

/**
 * Union-merge local & remote workouts:
 * - Uploads genuinely new local-only offline workouts to Firestore.
 * - NEVER resurrects a workout that was previously synced and then deleted on another device!
 */
async function mergeAndSyncWorkouts(localHistory = [], remoteWorkouts = []) {
  const knownSyncedIds = loadSyncedWorkoutIds();
  const byId = new Map();

  for (const rw of remoteWorkouts) {
    if (!rw || !rw.id || recentlyDeletedIds.has(String(rw.id))) continue;
    const idStr = String(rw.id);
    byId.set(idStr, rw);
    knownSyncedIds.add(idStr);
  }

  const missingInCloud = [];
  localHistory.forEach((lw, idx) => {
    if (!lw) return;
    const id = ensureWorkoutId(lw, idx);
    if (recentlyDeletedIds.has(id)) return;
    if (!byId.has(id)) {
      // If this workout was already synced before and is now gone from Firestore, it was DELETED — don't resurrect it!
      if (knownSyncedIds.has(id)) return;
      const clean = sanitizeWorkoutForFirestore({ ...lw, id }, idx);
      byId.set(id, clean);
      missingInCloud.push(clean);
    }
  });

  // Upload any genuinely new offline workouts automatically
  for (const w of missingInCloud) {
    await pushWorkoutToCloud(w);
    knownSyncedIds.add(w.id);
  }

  saveSyncedWorkoutIds(knownSyncedIds);

  return Array.from(byId.values())
    .sort((a, b) => String(b.isoTimestamp || '').localeCompare(String(a.isoTimestamp || '')))
    .slice(0, 60);
}

/**
 * Initialize Auth observer, automatic two-way merge on sign-in / reconnect / focus,
 * and real-time Firestore listeners.
 */
export function initFirebaseSync({
  getLocalState,
  onAuthChange,
  onMergedState,
  onMergedWorkouts,
  onSyncStatus,
  onSyncError,
}) {
  statusCallbackRef = onSyncStatus;
  errorCallbackRef = onSyncError;

  getRedirectResult(auth).catch((err) => {
    console.warn('[FirebaseSync] redirect sign-in note:', err?.code || err);
  });

  async function runTwoWayMergeSync(user) {
    if (!user) return;
    notifyStatus('syncing');
    try {
      const stateRef = doc(db, 'users', user.uid, 'fitness', 'state');
      const workoutsQ = query(
        collection(db, 'users', user.uid, 'workouts'),
        orderBy('isoTimestamp', 'desc'),
        limit(60)
      );

      const [stateSnap, workoutsSnap] = await Promise.all([getDoc(stateRef), getDocs(workoutsQ)]);
      const local = getLocalState();

      // 1. Smart merge state (Phone <-> Computer) and push unified state back to cloud!
      const remoteData = stateSnap.exists() ? stateSnap.data() : null;
      const mergedState = remoteData ? mergeFitnessStates(local, remoteData) : { ...local, updatedAt: Date.now() };

      isApplyingRemote = true;
      try {
        onMergedState?.(mergedState);
      } finally {
        isApplyingRemote = false;
      }
      await setDoc(stateRef, sanitizeStateForFirestore(mergedState), { merge: true });

      // 2. Union-merge workouts (upload any local-only workouts & pull any remote-only workouts!)
      const remoteWorkouts = [];
      workoutsSnap.forEach((d) => remoteWorkouts.push(d.data()));
      const mergedHistory = await mergeAndSyncWorkouts(local.history || [], remoteWorkouts);

      isApplyingRemote = true;
      try {
        onMergedWorkouts?.(mergedHistory);
      } finally {
        isApplyingRemote = false;
      }

      notifyStatus('synced');
    } catch (err) {
      console.error('[FirebaseSync] two-way merge failed:', err);
      notifyStatus('error', err);
    }
  }

  forceTwoWayMergeFn = runTwoWayMergeSync;

  // Re-sync automatically when returning from background or regaining internet connection!
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      if (currentUser) runTwoWayMergeSync(currentUser);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && currentUser) {
        runTwoWayMergeSync(currentUser);
      }
    });
  }

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    stopListeners();
    onAuthChange?.(user);

    if (!user) {
      notifyStatus('offline');
      return;
    }

    // Immediate two-way additive merge on sign-in!
    await runTwoWayMergeSync(user);

    // Real-time live listeners for instant Phone <-> Computer updates!
    const stateRef = doc(db, 'users', user.uid, 'fitness', 'state');
    unsubState = onSnapshot(
      stateRef,
      (docSnap) => {
        if (!docSnap.exists()) return;
        const remote = docSnap.data();
        const merged = mergeFitnessStates(getLocalState(), remote);
        isApplyingRemote = true;
        try {
          onMergedState?.(merged);
        } finally {
          isApplyingRemote = false;
        }
        notifyStatus('synced');
      },
      (err) => {
        console.error('[FirebaseSync] state snapshot error:', err);
        notifyStatus('error', err);
      }
    );

    const workoutsQ = query(
      collection(db, 'users', user.uid, 'workouts'),
      orderBy('isoTimestamp', 'desc'),
      limit(60)
    );
    unsubWorkouts = onSnapshot(
      workoutsQ,
      async (qSnap) => {
        const remoteItems = [];
        qSnap.forEach((d) => remoteItems.push(d.data()));
        const mergedHistory = await mergeAndSyncWorkouts(getLocalState().history || [], remoteItems);
        isApplyingRemote = true;
        try {
          onMergedWorkouts?.(mergedHistory);
        } finally {
          isApplyingRemote = false;
        }
        notifyStatus('synced');
      },
      (err) => {
        console.error('[FirebaseSync] workouts snapshot error:', err);
        notifyStatus('error', err);
      }
    );
  });
}
