import {
  ATHLETE_PROFILE,
  DAY_MODES,
  MUSCLE_LABELS,
  REST_PRESETS,
  WORKOUT_DAYS,
  getAdjustedDayExercises,
  getDayWarmup,
} from './data/workouts.js?v=11';
import { renderMuscleThumbnailSVG } from './components/MuscleMiniMap.js';
import { AnatomicalViewer } from './three/AnatomicalScene.js?v=19';
import { soundEngine } from './utils/audio.js';
import { RANK_TIERS, computeAllMuscleRanks } from './utils/muscleRanks.js?v=12';
import {
  addCloudWaterSip,
  deleteWorkoutFromCloud,
  forceTwoWaySync,
  getCurrentCloudUser,
  getSyncDiagnostics,
  initFirebaseSync,
  pushStateToCloud,
  pushWorkoutToCloud,
  signInWithGoogle,
  signOutCloud,
} from './utils/firebaseSync.js?v=14';
import {
  buildFullExportReport,
  clearActiveSession,
  deleteHistoryEntry,
  exportRawJsonBackup,
  formatShortDate,
  getExerciseRestSec,
  importRawJsonBackup,
  incrementSip,
  loadState,
  recordWorkoutCompletion,
  saveActiveSession,
  saveState,
  setExerciseOverloadStage,
  setExerciseRestSec,
} from './utils/storage.js?v=8';

const CIRCUMFERENCE = 2 * Math.PI * 27; // r=27 in compact dock SVG
const BIG_CIRCUMFERENCE = 2 * Math.PI * 78; // r=78 in big timer overlay SVG

const appState = {
  persisted: loadState(),
  selectedDayId: 'push',
  selectedLocations: { push: 'home', pull: 'park', legs: 'home', fullbody: 'park' },
  viewMode: 'day', // 'day' | 'weekly'
  activeExercises: [],
  activeExIndex: 0,
  activeSetNum: 1,
  currentRepInput: 15,
  setLogs: {}, // { [exerciseId]: number[] }
  lastCompletedMeta: null, // { entryId, rollbackSnapshot } for 1-tap discard of test workouts
  isSlowMo: false,
  viewer: null,
  rankViewer: null,
  rankSelectedMuscleId: 'lats',
  rankCameraSide: 'front',
  timer: {
    mode: 'idle', // 'idle' | 'rest' | 'prep' | 'hold'
    totalSec: 90,
    remainingSec: 90,
    minimized: false,
    intervalId: null,
  },
};

const $ = (id) => document.getElementById(id);

function init() {
  applyTheme(appState.persisted.theme, false);
  soundEngine.setEnabled(appState.persisted.soundEnabled);
  updateCountdown();
  renderDayTabs();
  renderDayModes();
  renderOverview();
  updateHydrationDisplays();
  bindEvents();
  setupCloudSync();
}

function setupCloudSync() {
  const btn = $('btn-cloud-auth');
  const label = $('cloud-btn-label');

  initFirebaseSync({
    getLocalState: () => appState.persisted,
    onAuthChange: (user) => {
      if (!btn || !label) return;
      if (user) {
        const firstName = (user.displayName || '').split(' ')[0] || 'מסונכרן';
        label.textContent = `☁ ${firstName}`;
        $('cloud-account-info').textContent = `מחובר כ-${user.email || user.displayName} — סנכרון אוטומטי חי ומיזוג דו-כיווני בין הטלפון למחשב (Firebase · Tel Aviv).`;
      } else {
        label.textContent = '☁ התחבר';
        btn.classList.remove('is-synced', 'is-syncing', 'is-error');
      }
    },
    onSyncStatus: (status, errMsg) => {
      if (!btn) return;
      btn.classList.remove('is-synced', 'is-syncing', 'is-error');
      if (status === 'synced') {
        btn.classList.add('is-synced');
        const user = getCurrentCloudUser();
        const { lastSyncedAt } = getSyncDiagnostics();
        if (user && lastSyncedAt) {
          const tStr = lastSyncedAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          $('cloud-account-info').textContent = `מחובר כ-${user.email || user.displayName} · מסונכרן אוטומטית (עודכן ב-${tStr}). אימונים מהטלפון ומהמחשב מתמזגים יחד אוטומטית.`;
        }
      } else if (status === 'syncing') {
        btn.classList.add('is-syncing');
      } else if (status === 'error') {
        btn.classList.add('is-error');
        $('cloud-account-info').textContent = `⚠️ שגיאת סנכרון לענן: ${errMsg || 'בדוק חיבור אינטרנט'}`;
      }
    },
    onSyncError: (errMsg) => {
      showToast(`⚠️ שגיאת סנכרון: ${errMsg}`);
    },
    onMergedState: (merged) => {
      const prevTheme = appState.persisted.theme;
      appState.persisted = { ...appState.persisted, ...merged };
      saveState(appState.persisted, false);
      if (merged.theme && merged.theme !== prevTheme) {
        applyTheme(merged.theme, false);
      }
      soundEngine.setEnabled(appState.persisted.soundEnabled);
      const sIcon = $('sound-icon');
      if (sIcon) sIcon.textContent = appState.persisted.soundEnabled ? '🔊' : '🔇';
      renderDayModes();
      updateHydrationDisplays();
      autoClearCompletedZombieSession();
      if ($('view-overview').classList.contains('is-active')) {
        renderOverview();
      }
      if ($('view-ranks')?.classList.contains('is-active')) {
        renderRanksView();
      }
    },
    onMergedWorkouts: (mergedHistory) => {
      if (Array.isArray(mergedHistory)) {
        appState.persisted.history = mergedHistory;
        saveState(appState.persisted, false);
        autoClearCompletedZombieSession();
        if (!$('modal-history').classList.contains('is-hidden')) {
          openHistoryModal();
        }
        if ($('view-ranks')?.classList.contains('is-active')) {
          renderRanksView();
        }
      }
    },
  });
}

/**
 * Auto-clears any stale activeSession left over from an already-completed workout
 * (e.g. if a completed workout for the same dayId was recorded at/after activeSession.updatedAt).
 */
function autoClearCompletedZombieSession() {
  const sess = appState.persisted.activeSession;
  if (!sess || !sess.dayId || !sess.updatedAt) return;
  const sessMs = Date.parse(sess.updatedAt);
  if (!Number.isFinite(sessMs)) return;

  const alreadyFinished = (appState.persisted.history || []).some((h) => {
    if (!h || h.dayId !== sess.dayId || !h.isoTimestamp) return false;
    const hMs = Date.parse(h.isoTimestamp);
    return Number.isFinite(hMs) && hMs >= sessMs - 2000;
  });

  if (alreadyFinished) {
    clearActiveSession(appState.persisted);
    syncStateNow(true, { clearSession: true });
    renderResumeBanner();
  }
}

function syncStateNow(immediate = false, opts = {}) {
  pushStateToCloud(appState.persisted, immediate, opts);
}

function applyTheme(theme, shouldSync = true) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  appState.persisted.theme = safeTheme;
  saveState(appState.persisted);
  if (shouldSync) syncStateNow();
  document.documentElement.setAttribute('data-theme', safeTheme);

  const metaTheme = $('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', safeTheme === 'dark' ? '#0D1117' : '#F4F1EA');

  const label = $('theme-toggle-label');
  if (label) label.textContent = safeTheme === 'dark' ? 'מצב בהיר' : 'מצב כהה';

  const activeIcon = $('active-theme-icon');
  if (activeIcon) activeIcon.textContent = safeTheme === 'dark' ? '☀️' : '🌙';

  const ranksIcon = $('ranks-theme-icon');
  if (ranksIcon) ranksIcon.textContent = safeTheme === 'dark' ? '☀️' : '🌙';

  if (appState.viewer) {
    appState.viewer.setTheme(safeTheme);
  }
  if (appState.rankViewer) {
    appState.rankViewer.setTheme(safeTheme);
    if ($('view-ranks')?.classList.contains('is-active')) {
      renderRanksView();
    }
  }
}

function toggleTheme() {
  soundEngine.tap();
  applyTheme(appState.persisted.theme === 'dark' ? 'light' : 'dark');
}

function updateCountdown() {
  const target = new Date(ATHLETE_PROFILE.gudauriTargetDate + 'T00:00:00');
  const now = new Date();
  const diffDays = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
  const el = $('gudauri-countdown');
  if (!el) return;
  if (diffDays > 0) {
    el.textContent = `הכנה לגודאורי · עוד ${diffDays} ימים | ${ATHLETE_PROFILE.proteinReminder}`;
  } else {
    el.textContent = ATHLETE_PROFILE.proteinReminder;
  }
}

function updateHydrationDisplays() {
  const count = appState.persisted.sipsToday?.count || 0;
  const ov = $('overview-sip-count');
  if (ov) ov.textContent = `${count} שלוקים`;
  const ac = $('active-sip-count');
  if (ac) ac.textContent = String(count);
}

async function handleSip() {
  soundEngine.tap();
  const count = incrementSip(appState.persisted);
  updateHydrationDisplays();
  $('btn-active-water')?.classList.remove('is-reminding');
  showToast(`💧 נרשם שלוק מים (${count} היום)`);

  // Atomic Firestore transaction so Phone + PC truly SUM (0 never overwrites 5!)
  if (getCurrentCloudUser() && appState.persisted.sipsToday?.date) {
    const cloudCount = await addCloudWaterSip(appState.persisted.sipsToday.date, 1);
    if (typeof cloudCount === 'number' && cloudCount > appState.persisted.sipsToday.count) {
      appState.persisted.sipsToday.count = cloudCount;
      saveState(appState.persisted, false);
      updateHydrationDisplays();
    }
  }
}

function renderDayTabs() {
  const container = $('day-tabs');
  container.innerHTML = WORKOUT_DAYS.map(
    (d) => `
      <button
        type="button"
        class="day-tab ${d.id === appState.selectedDayId ? 'is-active' : ''}"
        data-day-id="${d.id}"
      >${d.shortLabel}</button>
    `
  ).join('');
}

function renderDayModes() {
  const container = $('day-mode-bar');
  container.innerHTML = DAY_MODES.map(
    (m) => `
      <button
        type="button"
        role="radio"
        aria-checked="${m.id === appState.persisted.dayMode}"
        class="mode-chip ${m.id === appState.persisted.dayMode ? 'is-active' : ''}"
        data-mode-id="${m.id}"
      >${m.label}</button>
    `
  ).join('');
}

function getSelectedDay() {
  return WORKOUT_DAYS.find((d) => d.id === appState.selectedDayId) || WORKOUT_DAYS[0];
}

function getSelectedLocation() {
  const day = getSelectedDay();
  return appState.selectedLocations[day.id] || day.defaultLocation || 'home';
}

function renderLocationSwitcher() {
  const loc = getSelectedLocation();
  const seg = $('location-segmented');
  if (!seg) return;
  seg.querySelectorAll('.loc-btn').forEach((btn) => {
    const active = btn.dataset.loc === loc;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });
}

function countLoggedSets(setLogs = {}) {
  return Object.values(setLogs).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
}

function persistCurrentSession() {
  const day = getSelectedDay();
  const totalLogged = countLoggedSets(appState.setLogs);
  if (totalLogged === 0) return;
  saveActiveSession(appState.persisted, {
    dayId: day.id,
    dayLabel: day.shortLabel,
    modeId: appState.persisted.dayMode,
    activeExIndex: appState.activeExIndex,
    activeSetNum: appState.activeSetNum,
    setLogs: appState.setLogs,
    updatedAt: new Date().toISOString(),
  });
  syncStateNow();
}

function renderResumeBanner() {
  const banner = $('resume-session-banner');
  const sess = appState.persisted.activeSession;
  if (!banner) return;
  if (!sess || countLoggedSets(sess.setLogs) === 0) {
    banner.classList.add('is-hidden');
    return;
  }
  const setsDone = countLoggedSets(sess.setLogs);
  const dayObj = WORKOUT_DAYS.find((d) => d.id === sess.dayId);
  $('resume-banner-title').textContent = `אימון ${dayObj?.shortLabel || sess.dayLabel} בהשהיה`;
  $('resume-banner-sub').textContent = `נרשמו ${setsDone} סטים · תרגיל ${(sess.activeExIndex || 0) + 1}`;
  banner.classList.remove('is-hidden');
}

function renderWeeklyBoard() {
  const grid = $('weekly-grid');
  if (!grid) return;
  const modeId = appState.persisted.dayMode;

  grid.innerHTML = WORKOUT_DAYS.map((day) => {
    const loc = appState.selectedLocations[day.id] || day.defaultLocation || 'home';
    const warmupItems = getDayWarmup(day.id, loc);
    const exercises = getAdjustedDayExercises(
      day.id,
      modeId,
      appState.persisted.overloadProgress,
      loc
    );

    const renderGroup = (tier, cssClass, titleText) => {
      const items = exercises.filter((e) => e.tier === tier);
      if (!items.length) return '';
      const rows = items
        .map((ex) => {
          const exIdx = exercises.indexOf(ex);
          const extraLeftActive = ex.extraLeftSet && !appState.persisted.disabledExtraLeft[ex.id];
          const tagParts = [];
          if (ex.anchorNum) tagParts.push(`עוגן #${ex.anchorLabel || ex.anchorNum}`);
          if (ex.unilateral && extraLeftActive) tagParts.push('שמאל קודם +1');
          else if (ex.unilateral) tagParts.push('שמאל קודם');
          else if (extraLeftActive) tagParts.push('+1 סט שמאל');
          if (ex.circuitGroup) tagParts.push(`סבב ${ex.circuitPos}/3`);
          const primaryStr = ex.primaryMuscles
            .slice(0, 2)
            .map((m) => MUSCLE_LABELS[m] || m)
            .join(' · ');

          return `
            <button type="button" class="wb-item-btn" data-wb-day="${day.id}" data-wb-ex-idx="${exIdx}">
              <div style="min-width:0;">
                <div class="wb-item-name">${ex.nameHe}</div>
                <div class="wb-item-meta">${tagParts.length ? `${tagParts.join(' · ')} | ` : ''}${primaryStr}</div>
              </div>
              <span class="wb-item-sets">${ex.sets}×${ex.reps.replace(' שנ׳', 's').replace('/צד', '').replace(' החלפות', '').replace(' קפיצות', '')}</span>
            </button>
          `;
        })
        .join('');

      return `
        <div class="wb-group ${cssClass}">
          <div class="wb-group-title">
            <span>${titleText}</span>
            <span>${items.length}</span>
          </div>
          ${rows}
        </div>
      `;
    };

    const warmupHtml = `
      <div class="wb-group wb-warmup">
        <div class="wb-group-title">
          <span>חימום ומוביליטי</span>
          <span>3–4 דק׳</span>
        </div>
        <ul class="wb-warmup-list">
          ${warmupItems.map((w) => `<li>• ${w}</li>`).join('')}
        </ul>
      </div>
    `;

    return `
      <article class="weekly-col">
        <header class="weekly-col-header">
          <div>
            <h3 class="weekly-col-title">${day.shortLabel}</h3>
            <div class="weekly-col-sub">${day.durationEst} · ${exercises.length} תרגילים</div>
          </div>
          <div class="weekly-loc-mini" role="radiogroup" aria-label="מיקום ל-${day.shortLabel}">
            <button type="button" class="weekly-loc-btn ${loc === 'home' ? 'is-active' : ''}" data-wb-loc-day="${day.id}" data-wb-loc="home">🏠 בית</button>
            <button type="button" class="weekly-loc-btn ${loc === 'park' ? 'is-active' : ''}" data-wb-loc-day="${day.id}" data-wb-loc="park">🌳 גינה</button>
          </div>
        </header>

        ${warmupHtml}
        ${renderGroup(0, 'wb-power', '⚡ Power & אלסטיות')}
        ${renderGroup(1, 'wb-anchor', 'שכבה 1 · תרגילי העוגן')}
        ${renderGroup(2, 'wb-support', 'שכבה 2 · תמיכה ואיזון')}
        ${renderGroup(3, 'wb-core', 'פינישר בטן 3×3 + Dead Hang')}

        <button type="button" class="weekly-start-day-btn" data-wb-start-day="${day.id}">
          ▶ התחל ${day.shortLabel} (${loc === 'park' ? 'גינה' : 'בית'})
        </button>
      </article>
    `;
  }).join('');
}

function applyOverviewViewMode() {
  const isWeekly = appState.viewMode === 'weekly';
  const ov = $('view-overview');
  ov.classList.toggle('is-weekly', isWeekly);

  $('day-tabs').classList.toggle('is-hidden', isWeekly);
  document.querySelector('.day-hero-card')?.classList.toggle('is-hidden', isWeekly);
  $('exercise-list').classList.toggle('is-hidden', isWeekly);
  document.querySelector('.sticky-cta-bar')?.classList.toggle('is-hidden', isWeekly);
  $('weekly-board-section').classList.toggle('is-hidden', !isWeekly);

  const toggleBtn = $('btn-toggle-weekly');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-pressed', String(isWeekly));
    toggleBtn.querySelector('span').textContent = isWeekly ? '📋 תצוגת יום' : '📅 מבט שבועי';
  }
}

function renderOverview() {
  renderResumeBanner();
  applyOverviewViewMode();
  if (appState.viewMode === 'weekly') {
    renderWeeklyBoard();
    return;
  }
  renderLocationSwitcher();
  const day = getSelectedDay();
  const loc = getSelectedLocation();
  const locLabelHe = loc === 'park' ? 'גינה 🌳' : 'בית 🏠';
  const modeId = appState.persisted.dayMode;
  const modeObj = DAY_MODES.find((m) => m.id === modeId) || DAY_MODES[0];
  const exercises = getAdjustedDayExercises(
    day.id,
    modeId,
    appState.persisted.overloadProgress,
    loc
  );

  $('day-title').textContent = day.titleHe;
  $('day-location-pill').textContent = locLabelHe;
  $('day-duration-pill').textContent = day.durationEst;
  $('day-count-pill').textContent = `${exercises.length} תרגילים`;
  $('cta-workout-sub').textContent = `${day.shortLabel} · ${loc === 'park' ? 'גינה' : 'בית'}`;
  $('prep-fuel-text').textContent = ATHLETE_PROFILE.preWorkoutFuel;

  const noticeEl = $('day-mode-notice');
  if (modeId !== 'normal') {
    noticeEl.textContent = `${modeObj.badge}: ${modeObj.desc}`;
    noticeEl.classList.remove('is-hidden');
  } else {
    noticeEl.classList.add('is-hidden');
  }

  $('warmup-list').innerHTML = getDayWarmup(day.id, loc).map((w) => `<li>${w}</li>`).join('');

  const listEl = $('exercise-list');
  const tierGroups = [
    { tier: 0, title: '⚡ בלוק Power & Elasticity (6–8 דק׳ · לפני הכוח, מערכת עצבים רעננה)' },
    { tier: 1, title: 'שכבה 1 — תרגילי העוגן (שוברים שיאים)' },
    { tier: 2, title: 'שכבה 2 — תמיכה, איזון ובריאות' },
    { tier: 3, title: 'פינישר בטן וליבה (3 תרגילים ברצף × 3 סבבים) + שחרור' },
  ];

  let html = '';
  for (const grp of tierGroups) {
    const items = exercises.filter((ex) => ex.tier === grp.tier);
    if (!items.length) continue;
    html += `<div class="section-divider-label">${grp.title}</div>`;
    for (const ex of items) {
      const idx = exercises.indexOf(ex);
      const svg = renderMuscleThumbnailSVG(ex.primaryMuscles, ex.secondaryMuscles);
      const musclesHtml = ex.primaryMuscles
        .slice(0, 2)
        .map((m) => `<span class="muscle-mini-tag">${MUSCLE_LABELS[m] || m}</span>`)
        .join('');
      const extraLeftActive = ex.extraLeftSet && !appState.persisted.disabledExtraLeft[ex.id];
      const record = appState.persisted.records[ex.id];
      const stageBadge =
        ex.totalStages > 1
          ? `<span class="stage-badge-mini ${ex.readyToLevelUp ? 'stage-badge-ready' : ''}">${
              ex.readyToLevelUp
                ? '⬆️ מוכן לשלב הבא'
                : `שלב ${(ex.activeStageIndex ?? 0) + 1}/${ex.totalStages}`
            }</span>`
          : '';
      const restSec = getExerciseRestSec(appState.persisted, ex);
      const isCustomRest = appState.persisted.customRestSec?.[ex.id] !== undefined;

      const circuitBadge = ex.circuitGroup
        ? `<span class="stage-badge-mini" style="background:var(--accent-primary-soft);color:var(--accent-primary)">סבב בטן ${ex.circuitPos || ''}/3 · ×${ex.sets}</span>`
        : '';

      const powerBadge = ex.tier === 0 ? `<span class="power-badge-mini">⚡ Power / Plyo</span>` : '';

      html += `
        <button type="button" class="exercise-card" data-ex-index="${idx}">
          <div class="ex-thumb-wrap" aria-hidden="true">${svg}</div>
          <div class="ex-card-main">
            <div class="ex-card-top">
              ${powerBadge}
              ${ex.anchorNum ? `<span class="anchor-badge">עוגן #${ex.anchorLabel || ex.anchorNum}</span>` : ''}
              ${circuitBadge}
              ${stageBadge}
              ${
                ex.unilateral
                  ? `<span class="left-badge-mini">שמאל קודם${extraLeftActive ? ' +1' : ''}</span>`
                  : extraLeftActive
                  ? `<span class="left-badge-mini">+1 סט שמאל</span>`
                  : ''
              }
            </div>
            <h3 class="ex-card-title">${ex.nameHe}</h3>
            <div class="ex-card-sub">
              <span>${ex.weightNote}</span>
              ${record ? `<span>· אחרון: ${record.best}</span>` : ''}
              ${isCustomRest ? `<span>· מנוחה ${formatMMSS(restSec)}</span>` : ''}
              ${ex.modeNote ? `<span>· ${ex.modeNote}</span>` : ''}
            </div>
            <div class="ex-card-muscles">${musclesHtml}</div>
          </div>
          <div class="ex-card-sets">
            <span class="ex-sets-big">${ex.sets}×${ex.reps.replace(' שנ׳', 's').replace('/צד', '')}</span>
            <span class="ex-sets-label">${ex.isIsometric ? 'החזקה' : 'יעד'}</span>
          </div>
        </button>
      `;
    }
  }

  listEl.innerHTML = html;
}

/* ==================== PRE-WORKOUT WARMUP MODAL ==================== */
function openWarmupModal() {
  const day = getSelectedDay();
  const loc = getSelectedLocation();
  $('warmup-modal-title').textContent = `חימום ומוביליטי · ${day.shortLabel} (${loc === 'park' ? 'גינה' : 'בית'})`;
  $('warmup-modal-fuel').textContent = `💧 ${ATHLETE_PROFILE.preWorkoutFuel}`;
  $('warmup-modal-checklist').innerHTML = getDayWarmup(day.id, loc)
    .map(
      (item, i) => `
        <button type="button" class="warmup-check-item" data-warmup-idx="${i}">
          <span class="warmup-checkbox-box">✓</span>
          <span>${item}</span>
        </button>
      `
    )
    .join('');
  $('modal-warmup').classList.remove('is-hidden');
}

/* ==================== ACTIVE WORKOUT MODE ==================== */
function openActiveWorkout(startIndex = 0, resumeSession = null) {
  soundEngine.tap();
  if (resumeSession && resumeSession.dayId) {
    appState.selectedDayId = resumeSession.dayId;
    renderDayTabs();
  }
  const day = getSelectedDay();
  const loc = getSelectedLocation();
  appState.activeExercises = getAdjustedDayExercises(
    day.id,
    resumeSession?.modeId || appState.persisted.dayMode,
    appState.persisted.overloadProgress,
    loc
  );
  if (!appState.activeExercises.length) {
    showToast('אין תרגילים זמינים במצב זה');
    return;
  }

  if (resumeSession) {
    appState.activeExIndex = Math.max(
      0,
      Math.min(resumeSession.activeExIndex || 0, appState.activeExercises.length - 1)
    );
    appState.activeSetNum = resumeSession.activeSetNum || 1;
    appState.setLogs = structuredClone(resumeSession.setLogs || {});
  } else {
    appState.activeExIndex = Math.max(0, Math.min(startIndex, appState.activeExercises.length - 1));
    appState.activeSetNum = 1;
    appState.setLogs = {};
  }

  stopTimer();
  $('rest-picker-bar').classList.add('is-hidden');
  $('modal-warmup').classList.add('is-hidden');

  $('view-overview').classList.remove('is-active');
  $('view-active').classList.add('is-active');
  $('view-active').setAttribute('aria-hidden', 'false');

  if (!appState.viewer) {
    appState.viewer = new AnatomicalViewer($('three-stage-container'), {
      theme: appState.persisted.theme,
      onPhaseChange: (phaseLabel) => {
        const pill = $('stage-phase-pill');
        if (pill && phaseLabel) pill.textContent = phaseLabel;
      },
    });
  } else {
    appState.viewer.setTheme(appState.persisted.theme);
    setTimeout(() => appState.viewer?.resize(), 60);
  }

  renderActiveExercise();
}

function refreshCurrentActiveExercises() {
  const day = getSelectedDay();
  const prevId = getCurrentExercise()?.id;
  appState.activeExercises = getAdjustedDayExercises(
    day.id,
    appState.persisted.dayMode,
    appState.persisted.overloadProgress,
    getSelectedLocation()
  );
  if (prevId) {
    const foundIdx = appState.activeExercises.findIndex((e) => e.id === prevId);
    if (foundIdx >= 0) appState.activeExIndex = foundIdx;
  }
}

function requestExitActiveWorkout() {
  const loggedCount = countLoggedSets(appState.setLogs);
  if (loggedCount === 0) {
    exitActiveWorkout(false);
    return;
  }
  $('exit-modal-sub').textContent = `נרשמו כבר ${loggedCount} סטים באימון זה — מה תרצה לעשות איתם?`;
  $('modal-exit-workout').classList.remove('is-hidden');
}

function discardCurrentActiveWorkout() {
  stopTimer();
  appState.setLogs = {};
  clearActiveSession(appState.persisted);
  syncStateNow(true, { clearSession: true });
  $('modal-exit-workout').classList.add('is-hidden');
  exitActiveWorkout(false);
  showToast('🗑 האימון הנוכחי נמחק ולא נספר');
}

function exitActiveWorkout(keepPaused = false) {
  stopTimer();
  if (keepPaused) {
    persistCurrentSession();
  }
  $('rest-picker-bar').classList.add('is-hidden');
  $('modal-exit-workout').classList.add('is-hidden');
  $('view-active').classList.remove('is-active');
  $('view-active').setAttribute('aria-hidden', 'true');
  $('view-overview').classList.add('is-active');
  renderOverview();
}

function getCurrentExercise() {
  return appState.activeExercises[appState.activeExIndex];
}

function parseHighRangeDefault(ex) {
  // Always pre-fill the HIGH END of the target range!
  if (ex.isIsometric) return Number(ex.holdSec || ex.targetLogValue) || 45;
  const fromTarget = parseInt(String(ex.targetLogValue || ''), 10);
  if (Number.isFinite(fromTarget) && fromTarget > 0) return fromTarget;
  const nums = String(ex.reps || '').match(/\d+/g);
  if (nums && nums.length > 0) return parseInt(nums[nums.length - 1], 10);
  return 12;
}

function renderRestPicker(ex) {
  const currentRest = getExerciseRestSec(appState.persisted, ex);
  const recommended = ex.restSec || 90;
  const isCustom = appState.persisted.customRestSec?.[ex.id] !== undefined;

  $('rest-picker-title').textContent = `זמן מנוחה ל-${ex.nameHe} (מומלץ: ${formatMMSS(recommended)}):`;
  $('btn-rest-reset').classList.toggle('is-hidden', !isCustom);

  const presets = Array.from(new Set([...REST_PRESETS, recommended])).sort((a, b) => a - b);
  $('rest-presets-row').innerHTML = presets
    .map((sec) => {
      const active = sec === currentRest;
      const isRec = sec === recommended;
      return `
        <button
          type="button"
          class="rest-preset-btn ${active ? 'is-active' : ''}"
          data-rest-sec="${sec}"
        >
          <span>${formatMMSS(sec)}</span>
          ${isRec ? '<span class="rest-rec-tag">מומלץ</span>' : ''}
        </button>
      `;
    })
    .join('');
}

function renderActiveExercise() {
  const ex = getCurrentExercise();
  if (!ex) return;

  stopTimer();
  $('rest-picker-bar').classList.add('is-hidden');
  const totalEx = appState.activeExercises.length;
  const totalSets = ex.sets;

  if (ex.circuitGroup) {
    const cIndices = appState.activeExercises
      .map((item, idx) => (item.circuitGroup === ex.circuitGroup ? idx : -1))
      .filter((idx) => idx >= 0);
    const cPos = cIndices.indexOf(appState.activeExIndex) + 1;
    $('active-ex-counter').textContent = `סבב בטן · תרגיל ${cPos} מתוך ${cIndices.length}`;
    $('active-set-counter').textContent = `סבב ${appState.activeSetNum} / ${totalSets}`;
  } else {
    $('active-ex-counter').textContent = `תרגיל ${appState.activeExIndex + 1} מתוך ${totalEx}`;
    $('active-set-counter').textContent = `סט ${appState.activeSetNum} / ${totalSets}`;
  }

  const progressPct = ((appState.activeExIndex + (appState.activeSetNum - 1) / totalSets) / totalEx) * 100;
  $('active-progress-fill').style.width = `${Math.max(8, Math.min(100, progressPct))}%`;

  $('active-ex-title').textContent = ex.nameHe;
  $('active-ex-en').textContent = ex.nameEn;
  $('active-ex-target').textContent = ex.isIsometric
    ? `יעד: ${ex.holdSec} שנ׳`
    : `יעד: ${ex.reps} חזרות`;
  $('active-ex-weight').textContent = ex.weightNote;
  $('stage-tempo-pill').textContent = ex.tempo?.label || 'טמפו מבוקר';

  const q = encodeURIComponent(ex.videoQuery || `${ex.nameEn} proper form`);
  $('btn-video-backup').href = `https://www.youtube.com/results?search_query=${q}`;

  $('btn-prev-ex').disabled = appState.activeExIndex === 0;
  $('btn-next-ex').disabled = appState.activeExIndex === totalEx - 1;

  // Muscle tags + Left-first + Overload Stage
  const tags = [];
  for (const m of ex.primaryMuscles) {
    tags.push(`<span class="muscle-tag muscle-tag-primary">● ${MUSCLE_LABELS[m] || m}</span>`);
  }
  for (const m of ex.secondaryMuscles.slice(0, 2)) {
    tags.push(`<span class="muscle-tag muscle-tag-secondary">${MUSCLE_LABELS[m] || m}</span>`);
  }
  if (ex.unilateral) {
    tags.push(`<span class="muscle-tag muscle-tag-left">שמאל קודם</span>`);
  }
  if (ex.activeStageLabel) {
    tags.push(
      `<span class="muscle-tag" style="background:var(--bg-subtle);color:var(--text-secondary)">${ex.activeStageLabel}</span>`
    );
  }
  $('active-muscle-tags').innerHTML = tags.join('');

  // Max 3 ultra-short cues
  $('active-cues-row').innerHTML = ex.cues
    .slice(0, 3)
    .map((cue) => `<span class="cue-chip"><span class="cue-check">✓</span><span>${cue}</span></span>`)
    .join('');

  // Progressive Overload Ready-to-Advance banner
  const readyBar = $('overload-ready-bar');
  if (ex.readyToLevelUp && ex.overloadStages) {
    const nextStage = ex.overloadStages[(ex.activeStageIndex ?? 0) + 1];
    $('overload-ready-text').textContent = `⬆️ סגרת את הטווח הגבוה! השלב הבא: ${nextStage.label}`;
    readyBar.classList.remove('is-hidden');
  } else {
    readyBar.classList.add('is-hidden');
  }

  // Extra left set bar
  const extraLeftBar = $('left-extra-bar');
  const isExtraLeftEnabled = ex.extraLeftSet && !appState.persisted.disabledExtraLeft[ex.id];
  extraLeftBar.classList.toggle('is-hidden', !isExtraLeftEnabled);

  // Pre-fill HIGH END of range!
  appState.currentRepInput = parseHighRangeDefault(ex);
  $('recorder-label').textContent = ex.isIsometric
    ? 'זמן החזקה (שנ׳ · גבוה בטווח):'
    : 'חזרות (ברירת מחדל = גבוה בטווח):';
  $('active-rep-val').textContent = ex.isIsometric
    ? `${appState.currentRepInput}s`
    : String(appState.currentRepInput);

  // Safety & Progressive Overload drawer
  const safetyEl = $('safety-drawer');
  safetyEl.classList.add('is-hidden');
  const lastSetsStr = ex.lastSessionSets
    ? ex.lastSessionSets.map((v) => `${v}${ex.isIsometric ? 's' : ''}`).join(', ')
    : ex.baseline || 'טרם תועד';

  let stageControlsHtml = '';
  if (ex.overloadStages && ex.overloadStages.length > 1) {
    const idx = ex.activeStageIndex ?? 0;
    stageControlsHtml = `
      <div class="stage-controls-drawer">
        <span><strong>שלב Overload:</strong> ${idx + 1}/${ex.overloadStages.length} (${ex.activeStageLabel})</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="text-mini-btn" id="btn-drawer-stage-prev" ${idx === 0 ? 'disabled' : ''}>שלב קודם</button>
          <button type="button" class="text-mini-btn" id="btn-drawer-stage-next" ${idx >= ex.overloadStages.length - 1 ? 'disabled' : ''}>שלב הבא ⬆️</button>
        </div>
      </div>
    `;
  }

  safetyEl.innerHTML = `
    <div><strong>דגש בטיחות:</strong> ${ex.safetyNote}</div>
    <div><strong>ביצוע אחרון:</strong> ${lastSetsStr}</div>
    <div><strong>מסלול Progressive Overload:</strong> ${ex.progression}</div>
    ${ex.modeNote ? `<div><strong>מצב יום פעיל:</strong> ${ex.modeNote}</div>` : ''}
    ${stageControlsHtml}
  `;

  renderRestPicker(ex);
  resetTimerDisplayForExercise(ex);
  updatePrimaryCtaLabel();

  if (appState.viewer) {
    appState.viewer.setExercise({
      animId: ex.animId,
      primaryMuscles: ex.primaryMuscles,
      secondaryMuscles: ex.secondaryMuscles,
      tempo: ex.tempo,
      isIsometric: ex.isIsometric,
    });
  }
}

function updatePrimaryCtaLabel() {
  const ex = getCurrentExercise();
  const btnLabel = $('btn-complete-label');
  if (!ex || !btnLabel) return;

  if (appState.timer.mode === 'prep' || appState.timer.mode === 'hold') {
    btnLabel.textContent = 'סיים החזקה ורשום סט';
    return;
  }

  if (appState.timer.mode === 'rest') {
    btnLabel.textContent = ex.circuitGroup
      ? `המשך (סבב ${appState.activeSetNum}/${ex.sets})`
      : `המשך לסט ${appState.activeSetNum}`;
    return;
  }

  if (ex.isIsometric) {
    btnLabel.textContent = ex.circuitGroup
      ? `התחל החזקה · סבב ${appState.activeSetNum}/${ex.sets} (${appState.currentRepInput} שנ׳)`
      : `התחל החזקה · סט ${appState.activeSetNum} (${appState.currentRepInput} שנ׳)`;
  } else if (
    appState.activeExIndex === appState.activeExercises.length - 1 &&
    appState.activeSetNum === ex.sets
  ) {
    btnLabel.textContent = 'סיים אימון והפק לוג';
  } else {
    btnLabel.textContent = ex.circuitGroup
      ? `סיימתי (סבב ${appState.activeSetNum}/${ex.sets}) → הבא ברצף`
      : `סיימתי סט ${appState.activeSetNum}`;
  }
}

/* ==================== SMART TIMERS (EDITABLE REST & ISOMETRIC HOLD) ==================== */
function formatMMSS(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function setTimerVisual(remaining, total, subLabel, isHolding = false) {
  const formatted = formatMMSS(remaining);
  $('timer-digits').textContent = formatted;
  $('timer-sub').textContent = subLabel;
  const ring = $('timer-progress-ring');
  const box = $('timer-ring-box');
  const ratio = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - ratio));
  box.classList.toggle('is-holding', isHolding);

  // Sync BIG prominent timer overlay whenever timer is active and not minimized!
  const overlay = $('big-timer-overlay');
  const isRunning = appState.timer.mode !== 'idle';
  if (overlay) {
    overlay.classList.toggle('is-hidden', !isRunning || appState.timer.minimized);
    overlay.classList.toggle('is-holding', appState.timer.mode === 'hold');
    overlay.classList.toggle('is-prep', appState.timer.mode === 'prep');

    if (isRunning) {
      $('big-timer-digits').textContent =
        appState.timer.mode === 'prep' ? String(Math.max(1, Math.ceil(remaining))) : formatted;
      $('big-timer-progress').style.strokeDashoffset = String(BIG_CIRCUMFERENCE * (1 - ratio));

      const ex = getCurrentExercise();
      const setTxt = ex
        ? ex.circuitGroup
          ? `סבב ${appState.activeSetNum} מתוך ${ex.sets}`
          : `סט ${appState.activeSetNum} מתוך ${ex.sets}`
        : '';
      $('big-timer-next').textContent = setTxt;

      if (appState.timer.mode === 'rest') {
        $('big-timer-status').textContent = 'מנוחה · קח שלוק מים 💧';
        $('btn-big-add15').classList.remove('is-hidden');
        $('btn-big-water').classList.remove('is-hidden');
        $('btn-big-skip').textContent = 'דלג והמשך';
      } else if (appState.timer.mode === 'prep') {
        $('big-timer-status').textContent = 'התמקם! מתחילים בעוד...';
        $('btn-big-add15').classList.add('is-hidden');
        $('btn-big-water').classList.add('is-hidden');
        $('btn-big-skip').textContent = 'סיים ורשום';
      } else if (appState.timer.mode === 'hold') {
        $('big-timer-status').textContent = 'החזק! נשימות רציפות 🔥';
        $('btn-big-add15').classList.add('is-hidden');
        $('btn-big-water').classList.add('is-hidden');
        $('btn-big-skip').textContent = 'סיים החזקה ורשום';
      }
    }
  }
}

function resetTimerDisplayForExercise(ex) {
  const restSec = getExerciseRestSec(appState.persisted, ex);
  $('btn-timer-add15').classList.add('is-hidden');
  $('btn-timer-skip').classList.add('is-hidden');
  $('btn-toggle-rest-picker').classList.remove('is-hidden');
  $('btn-toggle-rest-picker').textContent = `⏱ מנוחה: ${formatMMSS(restSec)} ✎`;
  $('big-timer-overlay')?.classList.add('is-hidden');

  if (ex.isIsometric) {
    setTimerVisual(appState.currentRepInput || ex.holdSec || 45, appState.currentRepInput || ex.holdSec || 45, 'החזקה', true);
  } else {
    setTimerVisual(restSec, restSec, 'מנוחה ✎', false);
  }
}

function stopTimer() {
  if (appState.timer.intervalId) {
    clearInterval(appState.timer.intervalId);
    appState.timer.intervalId = null;
  }
  appState.timer.mode = 'idle';
  appState.timer.minimized = false;
  $('big-timer-overlay')?.classList.add('is-hidden');
  $('btn-timer-add15')?.classList.add('is-hidden');
  $('btn-timer-skip')?.classList.add('is-hidden');
  $('btn-active-water')?.classList.remove('is-reminding');
}

function startRestTimer(seconds) {
  stopTimer();
  appState.timer.mode = 'rest';
  appState.timer.minimized = false;
  appState.timer.totalSec = seconds;
  appState.timer.remainingSec = seconds;

  $('btn-timer-add15').classList.remove('is-hidden');
  $('btn-timer-skip').classList.remove('is-hidden');
  $('btn-active-water')?.classList.add('is-reminding');
  setTimerVisual(seconds, seconds, 'מנוחה', false);
  updatePrimaryCtaLabel();

  appState.timer.intervalId = setInterval(() => {
    appState.timer.remainingSec -= 1;
    if (appState.timer.remainingSec <= 3 && appState.timer.remainingSec > 0) {
      soundEngine.tick();
    }
    if (appState.timer.remainingSec <= 0) {
      soundEngine.complete();
      if (navigator.vibrate) navigator.vibrate([140, 80, 140]);
      stopTimer();
      const ex = getCurrentExercise();
      if (ex) resetTimerDisplayForExercise(ex);
      updatePrimaryCtaLabel();
      showToast('⏱ המנוחה הסתיימה — קדימה לסט הבא!', { prominent: true, duration: 4200 });
      return;
    }
    setTimerVisual(appState.timer.remainingSec, appState.timer.totalSec, 'מנוחה', false);
  }, 1000);
}

function startIsometricHoldFlow(holdSeconds) {
  stopTimer();
  $('rest-picker-bar').classList.add('is-hidden');
  appState.timer.mode = 'prep';
  appState.timer.totalSec = 5;
  appState.timer.remainingSec = 5;
  setTimerVisual(5, 5, 'התמקם', true);
  updatePrimaryCtaLabel();
  soundEngine.tick();

  appState.timer.intervalId = setInterval(() => {
    appState.timer.remainingSec -= 1;

    if (appState.timer.mode === 'prep') {
      if (appState.timer.remainingSec > 0) {
        if (appState.timer.remainingSec <= 3) soundEngine.tick();
        setTimerVisual(appState.timer.remainingSec, 5, 'התמקם', true);
      } else {
        soundEngine.complete();
        appState.timer.mode = 'hold';
        appState.timer.totalSec = holdSeconds;
        appState.timer.remainingSec = holdSeconds;
        setTimerVisual(holdSeconds, holdSeconds, 'החזק!', true);
      }
      return;
    }

    if (appState.timer.mode === 'hold') {
      if (appState.timer.remainingSec <= 3 && appState.timer.remainingSec > 0) {
        soundEngine.tick();
      }
      if (appState.timer.remainingSec <= 0) {
        soundEngine.complete();
        if (navigator.vibrate) navigator.vibrate([140, 80, 140]);
        appState.currentRepInput = holdSeconds;
        finishCurrentSetAndAdvance();
        if ($('modal-summary')?.classList.contains('is-hidden')) {
          showToast('🔥 ההחזקה הסתיימה — מעולה!', { prominent: true, duration: 4000 });
        }
        return;
      }
      setTimerVisual(appState.timer.remainingSec, appState.timer.totalSec, 'החזק!', true);
    }
  }, 1000);
}

function handlePrimaryCtaClick() {
  const ex = getCurrentExercise();
  if (!ex) return;

  if (appState.timer.mode === 'rest') {
    soundEngine.tap();
    stopTimer();
    resetTimerDisplayForExercise(ex);
    updatePrimaryCtaLabel();
    return;
  }

  if (ex.isIsometric && appState.timer.mode === 'idle') {
    startIsometricHoldFlow(appState.currentRepInput || ex.holdSec || 45);
    return;
  }

  if (ex.isIsometric && (appState.timer.mode === 'hold' || appState.timer.mode === 'prep')) {
    if (appState.timer.mode === 'hold') {
      const held = Math.max(5, appState.timer.totalSec - appState.timer.remainingSec);
      appState.currentRepInput = held;
    }
    finishCurrentSetAndAdvance();
    return;
  }

  finishCurrentSetAndAdvance();
}

function finishCurrentSetAndAdvance() {
  const ex = getCurrentExercise();
  if (!ex) return;
  soundEngine.complete();

  if (!appState.setLogs[ex.id]) appState.setLogs[ex.id] = [];
  appState.setLogs[ex.id].push(appState.currentRepInput);
  persistCurrentSession(); // Auto-save every set immediately!

  const restToUse = getExerciseRestSec(appState.persisted, ex);

  // REAL BACK-TO-BACK CIRCUIT FLOW (3 core exercises back-to-back × 3 rounds!)
  if (ex.circuitGroup) {
    const circuitIndices = appState.activeExercises
      .map((item, idx) => (item.circuitGroup === ex.circuitGroup ? idx : -1))
      .filter((idx) => idx >= 0);
    const posInCircuit = circuitIndices.indexOf(appState.activeExIndex);
    const isLastInCircuit = posInCircuit === circuitIndices.length - 1;

    stopTimer();
    if (!isLastInCircuit) {
      // Advance immediately to the NEXT exercise in the circuit (same round!)
      appState.activeExIndex = circuitIndices[posInCircuit + 1];
      persistCurrentSession();
      renderActiveExercise();
      startRestTimer(restToUse); // Short ~15s transition rest (or user's custom rest)
      showToast(`🔥 ברצף לתרגיל הבא בסבב ${appState.activeSetNum}/${ex.sets}!`);
      return;
    }

    // Finished the last exercise of the current round!
    if (appState.activeSetNum < ex.sets) {
      appState.activeSetNum += 1;
      appState.activeExIndex = circuitIndices[0]; // Loop back to 1st core exercise!
      persistCurrentSession();
      renderActiveExercise();
      startRestTimer(restToUse); // ~45s rest between full rounds!
      showToast(`✅ סיימת סבב ${appState.activeSetNum - 1}! מנוחה קצרה ומתחילים סבב ${appState.activeSetNum}/${ex.sets}`);
      return;
    }

    // Finished ALL 3 rounds of the 3-exercise circuit -> advance to next exercise after circuit (Dead Hang)
    const afterCircuitIdx = circuitIndices[circuitIndices.length - 1] + 1;
    if (afterCircuitIdx < appState.activeExercises.length) {
      appState.activeExIndex = afterCircuitIdx;
      appState.activeSetNum = 1;
      persistCurrentSession();
      renderActiveExercise();
      startRestTimer(getExerciseRestSec(appState.persisted, getCurrentExercise()));
      showToast(`💪 כל 3 סבבי הבטן הושלמו! עוברים ל-${getCurrentExercise().nameHe}`);
      return;
    }

    completeEntireWorkout(false);
    return;
  }

  if (appState.activeSetNum < ex.sets) {
    appState.activeSetNum += 1;
    persistCurrentSession();
    $('active-set-counter').textContent = `סט ${appState.activeSetNum} / ${ex.sets}`;
    const totalEx = appState.activeExercises.length;
    const pct = ((appState.activeExIndex + (appState.activeSetNum - 1) / ex.sets) / totalEx) * 100;
    $('active-progress-fill').style.width = `${Math.max(8, Math.min(100, pct))}%`;
    startRestTimer(restToUse);
    return;
  }

  stopTimer();
  if (appState.activeExIndex < appState.activeExercises.length - 1) {
    appState.activeExIndex += 1;
    appState.activeSetNum = 1;
    persistCurrentSession();
    renderActiveExercise();
    startRestTimer(getExerciseRestSec(appState.persisted, getCurrentExercise()));
    showToast(`מעולה! עברת ל-${getCurrentExercise().nameHe}`);
  } else {
    completeEntireWorkout(false);
  }
}

function completeEntireWorkout(isPartial = false) {
  stopTimer();
  $('modal-exit-workout').classList.add('is-hidden');
  const day = getSelectedDay();
  const { entryId, logText, leveledUpSuggestions, rollbackSnapshot } = recordWorkoutCompletion(
    appState.persisted,
    {
      day,
      exercises: appState.activeExercises,
      setLogs: appState.setLogs,
      modeId: appState.persisted.dayMode,
      isPartial,
    }
  );
  // Push completed workout & force-clear activeSession in Firestore so it can NEVER resurrect!
  const savedEntry = appState.persisted.history.find((h) => h.id === entryId);
  appState.setLogs = {};
  if (savedEntry) pushWorkoutToCloud(savedEntry);
  syncStateNow(true, { clearSession: true });
  renderResumeBanner();
  appState.lastCompletedMeta = { entryId, rollbackSnapshot };
  $('summary-title').textContent = isPartial
    ? 'אימון חלקי נשמר!'
    : 'כל הכבוד! האימון הושלם';

  const levelBox = $('summary-levelup-box');
  if (leveledUpSuggestions.length > 0) {
    levelBox.classList.remove('is-hidden');
    levelBox.innerHTML =
      `<strong>⬆️ סגרת את הטווח הגבוה! אפשר לעלות שלב ל-Progressive Overload:</strong>` +
      leveledUpSuggestions
        .map(
          (s) => `
            <div class="summary-levelup-item">
              <span>${s.nameHe} → <strong>${s.nextLabel}</strong></span>
              <button type="button" class="text-mini-btn btn-summary-advance" data-ex-id="${s.id}" data-next-stage="${s.nextStageIndex}">אשר עליית שלב</button>
            </div>
          `
        )
        .join('');
  } else {
    levelBox.classList.add('is-hidden');
  }

  $('gemini-log-output').value = logText;
  $('modal-summary').classList.remove('is-hidden');
}

/* ==================== HISTORY, OVERLOAD MEMORY & FULL EXPORT ==================== */
function openHistoryModal() {
  const container = $('history-content');
  const tracked = WORKOUT_DAYS.flatMap((d) =>
    d.exercises.filter((e) => e.tier === 1 || e.overloadStages)
  );

  let html = '<div class="section-divider-label">זיכרון Progressive Overload (עוגנים ותרגילי מפתח)</div>';
  for (const ex of tracked) {
    const rec = appState.persisted.records[ex.id];
    const prog = appState.persisted.overloadProgress?.[ex.id];
    const stageIdx = prog?.stageIndex ?? 0;
    const stageObj = ex.overloadStages?.[stageIdx];
    const customRest = appState.persisted.customRestSec?.[ex.id];

    html += `
      <div class="record-row">
        <div>
          <strong>${ex.anchorNum ? `#${ex.anchorLabel || ex.anchorNum} ` : ''}${ex.nameHe}</strong>
          <div style="font-size:0.74rem;color:var(--text-secondary)">
            ${stageObj ? `שלב ${stageIdx + 1}/${ex.overloadStages.length}: ${stageObj.label}` : ex.nameEn}
            ${customRest ? ` · מנוחה מותאמת: ${formatMMSS(customRest)}` : ''}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
          <span class="record-best">${rec ? rec.best : ex.baseline || 'טרם תועד'}</span>
          ${
            prog?.readyToLevelUp && ex.overloadStages && stageIdx < ex.overloadStages.length - 1
              ? `<button type="button" class="text-mini-btn btn-hist-advance" data-ex-id="${ex.id}" data-next-stage="${stageIdx + 1}">⬆️ עלה לשלב ${stageIdx + 2}</button>`
              : ''
          }
        </div>
      </div>
    `;
  }

  if (appState.persisted.history.length > 0) {
    html += '<div class="section-divider-label">אימונים שהושלמו</div>';
    for (const item of appState.persisted.history.slice(0, 10)) {
      let timeStr = '';
      if (item.isoTimestamp) {
        const dt = new Date(item.isoTimestamp);
        if (!Number.isNaN(dt.getTime())) {
          timeStr = ` · ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
        }
      }
      const totalLoggedSets = Array.isArray(item.exercises)
        ? item.exercises.reduce((s, ex) => s + (Array.isArray(ex.setsLogged) ? ex.setsLogged.length : 0), 0)
        : 0;
      html += `
        <div class="record-row">
          <div>
            <strong>${item.dayLabel} (${item.location})${item.isPartial ? ' · חלקי' : ''}</strong>
            <div style="font-size:0.74rem;color:var(--text-secondary)">${item.date}${timeStr}${totalLoggedSets ? ` · ${totalLoggedSets} סטים` : ''} · מצב: ${item.modeId || 'normal'}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <button type="button" class="text-mini-btn copy-hist-btn" data-log="${encodeURIComponent(item.logText)}">העתק לוג</button>
            <button type="button" class="text-mini-btn danger-btn delete-hist-btn" data-entry-id="${item.id}" title="מחק אימון">🗑</button>
          </div>
        </div>
      `;
    }
  }

  container.innerHTML = html;
  $('modal-history').classList.remove('is-hidden');
}

function openFullExportModal() {
  const report = buildFullExportReport(appState.persisted, WORKOUT_DAYS);
  $('full-export-output').value = report;
  $('modal-history').classList.add('is-hidden');
  $('modal-export').classList.remove('is-hidden');
}

function downloadTextFile(filename, content, mimeType = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

let toastTimer = null;
function showToast(msg, { prominent = false, duration = 2500 } = {}) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('is-hidden', 'toast-timer-done');
  if (prominent) {
    // Trigger reflow so pop + pulse animations replay cleanly
    void el.offsetWidth;
    el.classList.add('toast-timer-done');
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('is-hidden');
    el.classList.remove('toast-timer-done');
  }, duration);
}

/* ==================== 3D MUSCLE STRENGTH RANK EXPLORER ==================== */
function openRanksView() {
  soundEngine.tap();
  $('view-overview').classList.remove('is-active');
  $('view-overview').setAttribute('aria-hidden', 'true');
  $('view-ranks').classList.add('is-active');
  $('view-ranks').setAttribute('aria-hidden', 'false');
  window.scrollTo({ top: 0, behavior: 'instant' });

  const data = computeAllMuscleRanks(appState.persisted);
  if (!data.byId[appState.rankSelectedMuscleId]) {
    appState.rankSelectedMuscleId = 'lats';
  }
  const initialSide = data.byId[appState.rankSelectedMuscleId]?.sideView || 'front';
  appState.rankCameraSide = initialSide;

  if (!appState.rankViewer) {
    appState.rankViewer = new AnatomicalViewer($('rank-three-container'), {
      theme: appState.persisted.theme,
    });
  }
  appState.rankViewer.setRankMode({
    rankMap: data.byId,
    selectedMuscleId: appState.rankSelectedMuscleId,
    onSelectMuscle: (muscleId) => {
      soundEngine.tap();
      selectRankMuscle(muscleId, false);
    },
  });
  appState.rankViewer.setRankCameraSide(initialSide);

  requestAnimationFrame(() => appState.rankViewer?.resize());
  renderRanksView(data);
}

function exitRanksView() {
  soundEngine.tap();
  if (appState.rankViewer) {
    appState.rankViewer.destroy();
    appState.rankViewer = null;
  }
  $('view-ranks').classList.remove('is-active');
  $('view-ranks').setAttribute('aria-hidden', 'true');
  $('view-overview').classList.add('is-active');
  $('view-overview').setAttribute('aria-hidden', 'false');
  renderOverview();
}

function selectRankMuscle(muscleId, autoFlipCamera = true) {
  const data = computeAllMuscleRanks(appState.persisted);
  if (!data.byId[muscleId]) return;
  appState.rankSelectedMuscleId = muscleId;
  if (autoFlipCamera) {
    const side = data.byId[muscleId].sideView || 'front';
    appState.rankCameraSide = side;
    appState.rankViewer?.setRankCameraSide(side);
  }
  appState.rankViewer?.updateRankData(data.byId, muscleId);
  renderRanksView(data);
}

function toggleRankCameraSide() {
  soundEngine.tap();
  appState.rankCameraSide = appState.rankCameraSide === 'front' ? 'back' : 'front';
  appState.rankViewer?.setRankCameraSide(appState.rankCameraSide);
  updateRankSideLabels();
}

function updateRankSideLabels() {
  const isBack = appState.rankCameraSide === 'back';
  const sidePill = $('rank-side-pill');
  if (sidePill) sidePill.textContent = isBack ? 'תצוגת גב' : 'תצוגת חזית';
  const flipBtn = $('btn-rank-flip');
  if (flipBtn) flipBtn.querySelector('span').textContent = isBack ? '🔄 סובב לחזית' : '🔄 סובב לגב';
}

function getTierTextColor(tier) {
  if (!tier) return '#94a3b8';
  return appState.persisted.theme === 'light' && tier.lightTextHex ? tier.lightTextHex : tier.colorHex;
}

function renderRanksView(precomputed = null) {
  const data = precomputed || computeAllMuscleRanks(appState.persisted);
  const selected = data.byId[appState.rankSelectedMuscleId] || data.list[0];

  // Overall athlete rank pill
  const overallPill = $('rank-overall-pill');
  if (overallPill) {
    const ov = data.overall.tier;
    const ovText = getTierTextColor(ov);
    overallPill.textContent = `${ov.icon} כללי: ${ov.nameHe}`;
    overallPill.style.borderColor = ovText;
    overallPill.style.color = ovText;
  }
  const overallSub = $('rank-overall-sub');
  if (overallSub) {
    const nextTxt = data.overall.nextTier
      ? ` · ${data.overall.progressPct}% בדרך ל-${data.overall.nextTier.icon} ${data.overall.nextTier.nameHe}`
      : ' · רמת שיא!';
    overallSub.textContent = `${data.rankedCount}/${data.totalCount} שרירים מדורגים${nextTxt}`;
  }

  // Tier legend strip (Iron -> Diamond)
  const legendEl = $('ranks-legend-bar');
  if (legendEl) {
    legendEl.innerHTML = RANK_TIERS.filter((t) => t.level > 0)
      .map(
        (t) => `
          <span class="rank-legend-chip">
            <span class="rank-legend-dot" style="background:${t.colorHex}"></span>
            <span>${t.icon} ${t.nameHe}</span>
          </span>
        `
      )
      .join('');
  }

  updateRankSideLabels();
  appState.rankViewer?.updateRankData(data.byId, selected.id);

  // Selected Muscle Detail Card
  const detailEl = $('rank-detail-card');
  if (detailEl && selected) {
    const t = selected.tier;
    const nt = selected.nextTier;
    const tText = getTierTextColor(t);
    const ntText = nt ? getTierTextColor(nt) : tText;
    const ladderHtml = selected.ladder
      .map((stepText, idx) => {
        const tierObj = RANK_TIERS[idx + 1];
        const tierObjText = getTierTextColor(tierObj);
        const isCurrent = t.level === idx + 1;
        const isUnlocked = t.level > idx + 1;
        const isNext = t.level === idx;
        const cls = isCurrent
          ? 'is-current'
          : isUnlocked
          ? 'is-unlocked'
          : isNext
          ? 'is-next'
          : '';
        const statusTag = isCurrent
          ? `<span class="rank-ladder-tag" style="background:${tierObj.colorHex}26;color:${tierObjText}">◀ כאן אתה</span>`
          : isUnlocked
          ? `<span class="rank-ladder-tag" style="color:var(--success)">✓ נפתח</span>`
          : isNext
          ? `<span class="rank-ladder-tag" style="background:rgba(16,185,129,0.16);color:var(--success)">היעד הבא</span>`
          : '';
        return `
          <div class="rank-ladder-row ${cls}">
            <span class="rank-legend-dot" style="background:${tierObj.colorHex}"></span>
            <span>${stepText}</span>
            ${statusTag}
          </div>
        `;
      })
      .join('');

    detailEl.innerHTML = `
      <div class="rank-detail-top">
        <div>
          <h3 class="rank-muscle-title">${selected.nameHe}</h3>
          <div class="rank-muscle-en">${selected.nameEn} · ${t.percentile}</div>
        </div>
        <span class="rank-tier-badge" style="background:${t.colorHex}22;color:${tText};border-color:${tText}80">
          <span>${t.icon}</span>
          <span>${t.nameHe}</span>
        </span>
      </div>

      <div class="rank-progress-block">
        <div class="rank-progress-labels">
          <span>התקדמות לדרגה הבאה</span>
          <span style="color:${ntText}">
            ${nt ? `${selected.progressPct}% בדרך ל-${nt.icon} ${nt.nameHe}` : '💎 דרגת שיא!'}
          </span>
        </div>
        <div class="rank-progress-track">
          <div class="rank-progress-fill" style="width:${selected.progressPct}%;background:linear-gradient(90deg, ${t.colorHex}, ${nt ? nt.colorHex : t.colorHex})"></div>
        </div>
      </div>

      <div class="rank-info-box">
        <span class="rank-info-label">📊 למה זה הדירוג שלי?</span>
        <span class="rank-info-val">${selected.basis}</span>
      </div>

      <div class="rank-info-box rank-next-box">
        <span class="rank-info-label">🎯 איך לפתוח ${nt ? `${nt.icon} ${nt.nameHe}` : 'רמה עליונה'}?</span>
        <span class="rank-info-val">${selected.nextGoalText}</span>
      </div>

      <div class="rank-ladder-list">
        <span class="rank-info-label" style="margin-bottom:2px;">🏆 סולם הדרגות לשריר זה (ברזל → יהלום):</span>
        ${ladderHtml}
      </div>
    `;
  }

  // Interactive Quick-Select Muscle Grid
  const gridEl = $('ranks-muscle-grid');
  if (gridEl) {
    gridEl.innerHTML = data.list
      .map((m) => {
        const isSel = m.id === selected.id;
        const mText = getTierTextColor(m.tier);
        return `
          <button
            type="button"
            class="rank-muscle-pill ${isSel ? 'is-selected' : ''}"
            data-rank-muscle-id="${m.id}"
            style="${isSel ? `border-color:${mText};background:${m.tier.colorHex}18` : ''}"
          >
            <span class="rank-pill-left">
              <span class="rank-legend-dot" style="background:${m.tier.colorHex}"></span>
              <span class="rank-pill-name">${m.nameHe}</span>
            </span>
            <span class="rank-pill-tier" style="color:${mText}">${m.tier.icon} ${m.tier.nameHe}</span>
          </button>
        `;
      })
      .join('');
  }
}

/* ==================== EVENT LISTENERS ==================== */
function bindEvents() {
  $('btn-open-ranks')?.addEventListener('click', openRanksView);
  $('btn-exit-ranks')?.addEventListener('click', exitRanksView);
  $('btn-rank-flip')?.addEventListener('click', toggleRankCameraSide);
  $('btn-rank-reset-cam')?.addEventListener('click', () => {
    soundEngine.tap();
    appState.rankViewer?.setRankCameraSide(appState.rankCameraSide);
  });
  $('btn-ranks-theme')?.addEventListener('click', () => {
    soundEngine.tap();
    applyTheme(appState.persisted.theme === 'dark' ? 'light' : 'dark');
  });
  $('ranks-muscle-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rank-muscle-id]');
    if (!btn) return;
    soundEngine.tap();
    selectRankMuscle(btn.dataset.rankMuscleId, true);
  });
  $('toast')?.addEventListener('click', () => {
    clearTimeout(toastTimer);
    $('toast')?.classList.add('is-hidden');
    $('toast')?.classList.remove('toast-timer-done');
  });
  $('btn-toggle-weekly').addEventListener('click', () => {
    soundEngine.tap();
    appState.viewMode = appState.viewMode === 'weekly' ? 'day' : 'weekly';
    renderOverview();
  });

  $('weekly-grid').addEventListener('click', (e) => {
    const locBtn = e.target.closest('[data-wb-loc-day]');
    if (locBtn) {
      soundEngine.tap();
      const dId = locBtn.dataset.wbLocDay;
      const loc = locBtn.dataset.wbLoc;
      appState.selectedLocations[dId] = loc;
      renderWeeklyBoard();
      return;
    }
    const exBtn = e.target.closest('[data-wb-day]');
    if (exBtn) {
      appState.selectedDayId = exBtn.dataset.wbDay;
      renderDayTabs();
      openActiveWorkout(Number(exBtn.dataset.wbExIdx));
      return;
    }
    const startBtn = e.target.closest('[data-wb-start-day]');
    if (startBtn) {
      soundEngine.tap();
      appState.selectedDayId = startBtn.dataset.wbStartDay;
      renderDayTabs();
      openWarmupModal();
    }
  });

  $('btn-cloud-auth').addEventListener('click', async () => {
    soundEngine.tap();
    if (getCurrentCloudUser()) {
      $('modal-cloud').classList.remove('is-hidden');
      return;
    }
    try {
      showToast('☁ פותח התחברות Google...');
      const user = await signInWithGoogle();
      if (user) showToast(`☁ מחובר! סנכרון פעיל עבור ${user.displayName || user.email}`);
    } catch (err) {
      if (err?.code === 'auth/popup-closed-by-user') return;
      if (err?.code === 'auth/unauthorized-domain') {
        showToast('⚠️ הדומיין עדיין לא אושר ב-Firebase Auth');
      } else {
        showToast(`⚠️ שגיאת התחברות: ${err?.code || 'נסה שוב'}`);
      }
    }
  });

  $('btn-cloud-force-sync').addEventListener('click', async () => {
    soundEngine.tap();
    showToast('🔄 מסנכרן וממזג עם הענן...');
    await forceTwoWaySync();
    $('modal-cloud').classList.add('is-hidden');
    showToast('☁ סונכרן ומוזג בהצלחה בין המכשירים!');
  });

  $('btn-cloud-signout').addEventListener('click', async () => {
    soundEngine.tap();
    await signOutCloud();
    $('modal-cloud').classList.add('is-hidden');
    showToast('התנתקת מהענן (הנתונים שמורים מקומית)');
  });

  $('btn-theme-toggle').addEventListener('click', toggleTheme);
  $('btn-active-theme').addEventListener('click', toggleTheme);

  $('btn-hydration-quick').addEventListener('click', handleSip);
  $('btn-active-water').addEventListener('click', handleSip);

  $('btn-open-log-history').addEventListener('click', openHistoryModal);
  $('btn-export-all').addEventListener('click', openFullExportModal);
  $('btn-history-open-export').addEventListener('click', openFullExportModal);
  $('btn-summary-export-full').addEventListener('click', () => {
    $('modal-summary').classList.add('is-hidden');
    openFullExportModal();
  });

  $('day-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-day-id]');
    if (!btn) return;
    soundEngine.tap();
    appState.selectedDayId = btn.dataset.dayId;
    renderDayTabs();
    renderOverview();
  });

  $('location-segmented').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-loc]');
    if (!btn) return;
    soundEngine.tap();
    const day = getSelectedDay();
    appState.selectedLocations[day.id] = btn.dataset.loc;
    renderOverview();
    showToast(btn.dataset.loc === 'park' ? '🌳 הותאם לאימון בגינת כושר' : '🏠 הותאם לאימון בבית (כולל גומייה ומשקולות)');
  });

  $('day-mode-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode-id]');
    if (!btn) return;
    soundEngine.tap();
    appState.persisted.dayMode = btn.dataset.modeId;
    saveState(appState.persisted);
    syncStateNow();
    renderDayModes();
    renderOverview();
  });

  $('btn-toggle-warmup').addEventListener('click', () => {
    const btn = $('btn-toggle-warmup');
    const drawer = $('warmup-drawer');
    const expanded = btn.getAttribute('aria-expanded') === 'true';
    btn.setAttribute('aria-expanded', String(!expanded));
    drawer.classList.toggle('is-hidden', expanded);
  });

  $('exercise-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-ex-index]');
    if (!card) return;
    openActiveWorkout(Number(card.dataset.exIndex));
  });

  // Start Workout opens Warmup & Mobility modal first (unless resuming saved session!)
  $('btn-start-workout').addEventListener('click', () => {
    soundEngine.tap();
    openWarmupModal();
  });

  $('warmup-modal-checklist').addEventListener('click', (e) => {
    const item = e.target.closest('.warmup-check-item');
    if (!item) return;
    soundEngine.tap();
    item.classList.toggle('is-checked');
  });

  $('btn-warmup-start-now').addEventListener('click', () => openActiveWorkout(0));
  $('btn-warmup-skip').addEventListener('click', () => openActiveWorkout(0));

  // Resume & Discard saved session on Overview
  $('btn-resume-session').addEventListener('click', () => {
    const sess = appState.persisted.activeSession;
    if (sess) openActiveWorkout(sess.activeExIndex || 0, sess);
  });

  $('btn-discard-saved-session').addEventListener('click', () => {
    soundEngine.tap();
    clearActiveSession(appState.persisted);
    syncStateNow(true, { clearSession: true });
    renderResumeBanner();
    showToast('🗑 האימון הפעיל נמחק ולא נספר');
  });

  // Active Mode Exit / Pause / Partial / Discard
  $('btn-exit-active').addEventListener('click', requestExitActiveWorkout);
  $('btn-discard-active-top').addEventListener('click', discardCurrentActiveWorkout);
  $('btn-exit-pause').addEventListener('click', () => {
    soundEngine.tap();
    exitActiveWorkout(true);
    showToast('⏸ האימון הושהה ונשמר — אפשר להמשיך בכל רגע');
  });
  $('btn-exit-finish-partial').addEventListener('click', () => completeEntireWorkout(true));
  $('btn-exit-discard').addEventListener('click', discardCurrentActiveWorkout);

  // Rollback & Discard test workout from Summary Modal
  $('btn-summary-discard').addEventListener('click', () => {
    if (appState.lastCompletedMeta) {
      deleteHistoryEntry(appState.persisted, appState.lastCompletedMeta.entryId);
      deleteWorkoutFromCloud(appState.lastCompletedMeta.entryId);
      if (appState.lastCompletedMeta.rollbackSnapshot) {
        appState.persisted.records = appState.lastCompletedMeta.rollbackSnapshot.records;
        appState.persisted.overloadProgress =
          appState.lastCompletedMeta.rollbackSnapshot.overloadProgress;
        saveState(appState.persisted);
      }
      syncStateNow(true, { clearSession: true });
      appState.lastCompletedMeta = null;
    }
    $('modal-summary').classList.add('is-hidden');
    exitActiveWorkout(false);
    showToast('🗑 האימון נמחק לחלוטין (לא נספר בשיאים/דוח)');
  });

  // Big Timer Overlay Controls
  $('btn-minimize-big-timer').addEventListener('click', () => {
    soundEngine.tap();
    appState.timer.minimized = true;
    $('big-timer-overlay').classList.add('is-hidden');
  });
  $('btn-big-water').addEventListener('click', handleSip);
  $('btn-big-add15').addEventListener('click', () => {
    if (appState.timer.mode === 'rest') {
      soundEngine.tap();
      appState.timer.remainingSec += 15;
      appState.timer.totalSec = Math.max(appState.timer.totalSec, appState.timer.remainingSec);
      setTimerVisual(appState.timer.remainingSec, appState.timer.totalSec, 'מנוחה', false);
    }
  });
  $('btn-big-skip').addEventListener('click', handlePrimaryCtaClick);

  $('btn-prev-ex').addEventListener('click', () => {
    if (appState.activeExIndex > 0) {
      soundEngine.tap();
      appState.activeExIndex -= 1;
      appState.activeSetNum = 1;
      renderActiveExercise();
    }
  });

  $('btn-next-ex').addEventListener('click', () => {
    if (appState.activeExIndex < appState.activeExercises.length - 1) {
      soundEngine.tap();
      appState.activeExIndex += 1;
      appState.activeSetNum = 1;
      renderActiveExercise();
    }
  });

  $('btn-reset-cam').addEventListener('click', () => {
    soundEngine.tap();
    appState.viewer?.resetCamera();
  });

  $('btn-slow-mo').addEventListener('click', () => {
    soundEngine.tap();
    appState.isSlowMo = !appState.isSlowMo;
    $('btn-slow-mo').setAttribute('aria-pressed', String(appState.isSlowMo));
    appState.viewer?.setSlowMo(appState.isSlowMo);
    showToast(appState.isSlowMo ? 'הילוך איטי 0.5× מופעל' : 'מהירות רגילה 1×');
  });

  $('btn-active-sound').addEventListener('click', () => {
    appState.persisted.soundEnabled = !appState.persisted.soundEnabled;
    soundEngine.setEnabled(appState.persisted.soundEnabled);
    saveState(appState.persisted);
    $('sound-icon').textContent = appState.persisted.soundEnabled ? '🔊' : '🔇';
    showToast(appState.persisted.soundEnabled ? 'צלילי טיימר פעילים' : 'צלילים מושתקים');
  });

  $('btn-rep-minus').addEventListener('click', () => {
    const ex = getCurrentExercise();
    const step = ex?.isIsometric ? 5 : 1;
    appState.currentRepInput = Math.max(1, appState.currentRepInput - step);
    $('active-rep-val').textContent = ex?.isIsometric
      ? `${appState.currentRepInput}s`
      : String(appState.currentRepInput);
    if (ex?.isIsometric && appState.timer.mode === 'idle') {
      resetTimerDisplayForExercise(ex);
      updatePrimaryCtaLabel();
    }
  });

  $('btn-rep-plus').addEventListener('click', () => {
    const ex = getCurrentExercise();
    const step = ex?.isIsometric ? 5 : 1;
    appState.currentRepInput += step;
    $('active-rep-val').textContent = ex?.isIsometric
      ? `${appState.currentRepInput}s`
      : String(appState.currentRepInput);
    if (ex?.isIsometric && appState.timer.mode === 'idle') {
      resetTimerDisplayForExercise(ex);
      updatePrimaryCtaLabel();
    }
  });

  $('btn-toggle-safety').addEventListener('click', () => {
    $('safety-drawer').classList.toggle('is-hidden');
  });

  // Editable Rest Picker toggle & selection
  const toggleRestPicker = () => {
    const ex = getCurrentExercise();
    if (!ex) return;
    soundEngine.tap();
    renderRestPicker(ex);
    $('rest-picker-bar').classList.toggle('is-hidden');
  };

  $('btn-toggle-rest-picker').addEventListener('click', toggleRestPicker);
  $('timer-ring-box').addEventListener('click', () => {
    // If timer is actively running & minimized -> expand BIG timer overlay! Otherwise open rest picker!
    if (appState.timer.mode !== 'idle' && appState.timer.minimized) {
      soundEngine.tap();
      appState.timer.minimized = false;
      $('big-timer-overlay').classList.remove('is-hidden');
      return;
    }
    toggleRestPicker();
  });

  $('rest-presets-row').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rest-sec]');
    if (!btn) return;
    const ex = getCurrentExercise();
    if (!ex) return;
    const sec = Number(btn.dataset.restSec);
    soundEngine.tap();
    setExerciseRestSec(appState.persisted, ex.id, sec);
    syncStateNow();
    renderRestPicker(ex);
    if (appState.timer.mode === 'rest') {
      startRestTimer(sec);
    } else if (appState.timer.mode === 'idle') {
      resetTimerDisplayForExercise(ex);
    }
    $('rest-picker-bar').classList.add('is-hidden');
    showToast(`⏱ נשמרה מנוחה של ${formatMMSS(sec)} ל-${ex.nameHe}`);
  });

  $('btn-rest-reset').addEventListener('click', () => {
    const ex = getCurrentExercise();
    if (!ex) return;
    soundEngine.tap();
    setExerciseRestSec(appState.persisted, ex.id, null);
    syncStateNow();
    renderRestPicker(ex);
    if (appState.timer.mode === 'rest') {
      startRestTimer(ex.restSec || 90);
    } else if (appState.timer.mode === 'idle') {
      resetTimerDisplayForExercise(ex);
    }
    $('rest-picker-bar').classList.add('is-hidden');
    showToast(`⏱ אופס למומלץ (${formatMMSS(ex.restSec || 90)})`);
  });

  // Advance stage directly from active banner
  $('btn-advance-stage').addEventListener('click', () => {
    const ex = getCurrentExercise();
    if (!ex || !ex.overloadStages) return;
    const nextIdx = Math.min((ex.activeStageIndex ?? 0) + 1, ex.overloadStages.length - 1);
    setExerciseOverloadStage(appState.persisted, ex.id, nextIdx);
    syncStateNow();
    refreshCurrentActiveExercises();
    renderActiveExercise();
    showToast(`⬆️ עלית ל-${getCurrentExercise().activeStageLabel}!`);
  });

  $('btn-toggle-extra-left').addEventListener('click', () => {
    const ex = getCurrentExercise();
    if (!ex) return;
    appState.persisted.disabledExtraLeft[ex.id] = true;
    saveState(appState.persisted);
    syncStateNow();
    $('left-extra-bar').classList.add('is-hidden');
    showToast('כובה סט האקסטרה לשמאל בתרגיל זה');
  });

  $('btn-complete-set').addEventListener('click', handlePrimaryCtaClick);

  $('btn-timer-add15').addEventListener('click', () => {
    if (appState.timer.mode === 'rest') {
      appState.timer.remainingSec += 15;
      appState.timer.totalSec = Math.max(appState.timer.totalSec, appState.timer.remainingSec);
      setTimerVisual(appState.timer.remainingSec, appState.timer.totalSec, 'מנוחה', false);
    }
  });

  $('btn-timer-skip').addEventListener('click', () => {
    soundEngine.tap();
    stopTimer();
    const ex = getCurrentExercise();
    if (ex) resetTimerDisplayForExercise(ex);
    updatePrimaryCtaLabel();
  });

  $('btn-copy-log').addEventListener('click', async () => {
    const text = $('gemini-log-output').value;
    try {
      await navigator.clipboard.writeText(text);
      showToast('📋 הלוג הועתק! מוכן להדבקה ב-Gemini');
    } catch {
      $('gemini-log-output').select();
      document.execCommand('copy');
      showToast('📋 הלוג הועתק!');
    }
  });

  $('btn-copy-full-export').addEventListener('click', async () => {
    const text = $('full-export-output').value;
    try {
      await navigator.clipboard.writeText(text);
      showToast('📋 הדוח המלא הועתק! אפשר להדביק ישירות לסוכן');
    } catch {
      $('full-export-output').select();
      document.execCommand('copy');
      showToast('📋 הדוח המלא הועתק!');
    }
  });

  $('btn-download-md').addEventListener('click', () => {
    const dateTag = formatShortDate().replace(/\//g, '-');
    downloadTextFile(`fitness-report-${dateTag}.md`, $('full-export-output').value);
    showToast('⬇ קובץ הדוח (.md) ירד בהצלחה');
  });

  $('btn-download-json').addEventListener('click', () => {
    const dateTag = formatShortDate().replace(/\//g, '-');
    downloadTextFile(
      `fitness-backup-${dateTag}.json`,
      exportRawJsonBackup(appState.persisted),
      'application/json;charset=utf-8'
    );
    showToast('💾 קובץ הגיבוי (.json) ירד בהצלחה');
  });

  $('input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      appState.persisted = importRawJsonBackup(text);
      syncStateNow(true);
      applyTheme(appState.persisted.theme, false);
      renderDayModes();
      renderOverview();
      updateHydrationDisplays();
      $('full-export-output').value = buildFullExportReport(appState.persisted, WORKOUT_DAYS);
      showToast('📂 הגיבוי שוחזר בהצלחה!');
    } catch {
      showToast('❌ שגיאה: קובץ גיבוי לא תקין');
    }
    e.target.value = '';
  });

  // Delegated clicks for modals, safety drawer stage buttons, and history buttons
  document.addEventListener('click', async (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      const modalId = closeBtn.dataset.closeModal;
      $(modalId)?.classList.add('is-hidden');
      if (modalId === 'modal-summary') exitActiveWorkout();
      return;
    }

    const drawerPrev = e.target.closest('#btn-drawer-stage-prev');
    if (drawerPrev) {
      const ex = getCurrentExercise();
      if (!ex) return;
      const nextIdx = Math.max(0, (ex.activeStageIndex ?? 0) - 1);
      setExerciseOverloadStage(appState.persisted, ex.id, nextIdx);
      syncStateNow();
      refreshCurrentActiveExercises();
      renderActiveExercise();
      showToast(`עברת ל-${getCurrentExercise().activeStageLabel}`);
      return;
    }

    const drawerNext = e.target.closest('#btn-drawer-stage-next');
    if (drawerNext) {
      const ex = getCurrentExercise();
      if (!ex || !ex.overloadStages) return;
      const nextIdx = Math.min((ex.activeStageIndex ?? 0) + 1, ex.overloadStages.length - 1);
      setExerciseOverloadStage(appState.persisted, ex.id, nextIdx);
      syncStateNow();
      refreshCurrentActiveExercises();
      renderActiveExercise();
      showToast(`⬆️ עברת ל-${getCurrentExercise().activeStageLabel}`);
      return;
    }

    const sumAdv = e.target.closest('.btn-summary-advance, .btn-hist-advance');
    if (sumAdv) {
      const exId = sumAdv.dataset.exId;
      const nextStage = Number(sumAdv.dataset.nextStage);
      setExerciseOverloadStage(appState.persisted, exId, nextStage);
      syncStateNow();
      sumAdv.disabled = true;
      sumAdv.textContent = '✓ עודכן!';
      renderOverview();
      showToast('⬆️ שלב ה-Progressive Overload עודכן לאימון הבא!');
      return;
    }

    const deleteHist = e.target.closest('.delete-hist-btn');
    if (deleteHist) {
      const id = deleteHist.dataset.entryId;
      deleteHistoryEntry(appState.persisted, id);
      deleteWorkoutFromCloud(id);
      openHistoryModal();
      showToast('🗑 האימון נמחק מההיסטוריה');
      return;
    }

    const copyHist = e.target.closest('.copy-hist-btn');
    if (copyHist) {
      const txt = decodeURIComponent(copyHist.dataset.log || '');
      try {
        await navigator.clipboard.writeText(txt);
        showToast('📋 הלוג הועתק!');
      } catch {
        showToast('לא ניתן להעתיק אוטומטית');
      }
    }
  });
}

init();
