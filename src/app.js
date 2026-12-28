import {
  ATHLETE_PROFILE,
  DAY_MODES,
  MUSCLE_LABELS,
  WORKOUT_DAYS,
  getAdjustedDayExercises,
} from './data/workouts.js';
import { renderMuscleThumbnailSVG } from './components/MuscleMiniMap.js';
import { AnatomicalViewer } from './three/AnatomicalScene.js';
import { soundEngine } from './utils/audio.js';
import {
  incrementSip,
  loadState,
  recordWorkoutCompletion,
  saveState,
} from './utils/storage.js';

const CIRCUMFERENCE = 2 * Math.PI * 27; // r=27 in timer SVG

const appState = {
  persisted: loadState(),
  selectedDayId: 'push',
  activeExercises: [],
  activeExIndex: 0,
  activeSetNum: 1,
  currentRepInput: 12,
  setLogs: {}, // { [exerciseId]: number[] }
  isSlowMo: false,
  viewer: null,
  timer: {
    mode: 'idle', // 'idle' | 'rest' | 'prep' | 'hold'
    totalSec: 90,
    remainingSec: 90,
    intervalId: null,
  },
};

// DOM references
const $ = (id) => document.getElementById(id);

function init() {
  applyTheme(appState.persisted.theme);
  soundEngine.setEnabled(appState.persisted.soundEnabled);
  updateCountdown();
  renderDayTabs();
  renderDayModes();
  renderOverview();
  updateHydrationDisplays();
  bindEvents();
}

function applyTheme(theme) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  appState.persisted.theme = safeTheme;
  saveState(appState.persisted);
  document.documentElement.setAttribute('data-theme', safeTheme);

  const metaTheme = $('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', safeTheme === 'dark' ? '#0D1117' : '#F4F1EA');

  const label = $('theme-toggle-label');
  if (label) label.textContent = safeTheme === 'dark' ? 'מצב בהיר' : 'מצב כהה';

  const activeIcon = $('active-theme-icon');
  if (activeIcon) activeIcon.textContent = safeTheme === 'dark' ? '☀️' : '🌙';

  if (appState.viewer) {
    appState.viewer.setTheme(safeTheme);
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

function handleSip() {
  soundEngine.tap();
  const count = incrementSip(appState.persisted);
  updateHydrationDisplays();
  $('btn-active-water')?.classList.remove('is-reminding');
  showToast(`💧 נרשם שלוק מים (${count} היום)`);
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

function renderOverview() {
  const day = getSelectedDay();
  const modeId = appState.persisted.dayMode;
  const modeObj = DAY_MODES.find((m) => m.id === modeId) || DAY_MODES[0];
  const exercises = getAdjustedDayExercises(day.id, modeId);

  $('day-title').textContent = day.titleHe;
  $('day-location-pill').textContent = day.location;
  $('day-duration-pill').textContent = day.durationEst;
  $('day-count-pill').textContent = `${exercises.length} תרגילים`;
  $('cta-workout-sub').textContent = day.shortLabel;
  $('prep-fuel-text').textContent = ATHLETE_PROFILE.preWorkoutFuel;

  const noticeEl = $('day-mode-notice');
  if (modeId !== 'normal') {
    noticeEl.textContent = `${modeObj.badge}: ${modeObj.desc}`;
    noticeEl.classList.remove('is-hidden');
  } else {
    noticeEl.classList.add('is-hidden');
  }

  $('warmup-list').innerHTML = day.warmup.map((w) => `<li>${w}</li>`).join('');

  const listEl = $('exercise-list');
  const tierGroups = [
    { tier: 1, title: 'שכבה 1 — תרגילי העוגן (שוברים שיאים)' },
    { tier: 2, title: 'שכבה 2 — תמיכה, איזון ובריאות' },
    { tier: 3, title: 'ליבה ושחרור חובה' },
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

      html += `
        <button type="button" class="exercise-card" data-ex-index="${idx}">
          <div class="ex-thumb-wrap" aria-hidden="true">${svg}</div>
          <div class="ex-card-main">
            <div class="ex-card-top">
              ${ex.anchorNum ? `<span class="anchor-badge">עוגן #${ex.anchorNum}</span>` : ''}
              ${ex.unilateral ? `<span class="left-badge-mini">שמאל קודם${extraLeftActive ? ' +1' : ''}</span>` : ''}
            </div>
            <h3 class="ex-card-title">${ex.nameHe}</h3>
            <div class="ex-card-sub">
              <span>${ex.weightNote}</span>
              ${record ? `<span>· שיא: ${record.best}</span>` : ''}
              ${ex.modeNote ? `<span>· ${ex.modeNote}</span>` : ''}
            </div>
            <div class="ex-card-muscles">${musclesHtml}</div>
          </div>
          <div class="ex-card-sets">
            <span class="ex-sets-big">${ex.sets}×${ex.reps.replace(' שנ׳', 's')}</span>
            <span class="ex-sets-label">${ex.isIsometric ? 'החזקה' : 'סטים'}</span>
          </div>
        </button>
      `;
    }
  }

  listEl.innerHTML = html;
}

/* ==================== ACTIVE WORKOUT MODE ==================== */
function openActiveWorkout(startIndex = 0) {
  soundEngine.tap();
  const day = getSelectedDay();
  appState.activeExercises = getAdjustedDayExercises(day.id, appState.persisted.dayMode);
  if (!appState.activeExercises.length) {
    showToast('אין תרגילים זמינים במצב זה');
    return;
  }

  appState.activeExIndex = Math.max(0, Math.min(startIndex, appState.activeExercises.length - 1));
  appState.activeSetNum = 1;
  appState.setLogs = {};
  stopTimer();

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

function exitActiveWorkout() {
  stopTimer();
  $('view-active').classList.remove('is-active');
  $('view-active').setAttribute('aria-hidden', 'true');
  $('view-overview').classList.add('is-active');
  renderOverview();
}

function getCurrentExercise() {
  return appState.activeExercises[appState.activeExIndex];
}

function parseDefaultRepValue(ex) {
  if (ex.isIsometric) return ex.holdSec || 45;
  const parsed = parseInt(String(ex.targetLogValue || ex.reps), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 12;
}

function renderActiveExercise() {
  const ex = getCurrentExercise();
  if (!ex) return;

  stopTimer();
  const totalEx = appState.activeExercises.length;
  const totalSets = ex.sets;

  $('active-ex-counter').textContent = `תרגיל ${appState.activeExIndex + 1} מתוך ${totalEx}`;
  $('active-set-counter').textContent = `סט ${appState.activeSetNum} / ${totalSets}`;

  const progressPct = ((appState.activeExIndex + (appState.activeSetNum - 1) / totalSets) / totalEx) * 100;
  $('active-progress-fill').style.width = `${Math.max(8, Math.min(100, progressPct))}%`;

  $('active-ex-title').textContent = ex.nameHe;
  $('active-ex-en').textContent = ex.nameEn;
  $('active-ex-target').textContent = ex.isIsometric
    ? `יעד: ${ex.holdSec} שנ׳ החזקה`
    : `יעד: ${ex.reps} חזרות`;
  $('active-ex-weight').textContent = ex.weightNote;
  $('stage-tempo-pill').textContent = ex.tempo?.label || 'טמפו מבוקר';

  // Video backup search link
  const q = encodeURIComponent(ex.videoQuery || `${ex.nameEn} proper form`);
  $('btn-video-backup').href = `https://www.youtube.com/results?search_query=${q}`;

  // Prev/Next buttons
  $('btn-prev-ex').disabled = appState.activeExIndex === 0;
  $('btn-next-ex').disabled = appState.activeExIndex === totalEx - 1;

  // Muscle tags + Left-first badge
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
  $('active-muscle-tags').innerHTML = tags.join('');

  // Max 3 ultra-short cues
  $('active-cues-row').innerHTML = ex.cues
    .slice(0, 3)
    .map((cue) => `<span class="cue-chip"><span class="cue-check">✓</span><span>${cue}</span></span>`)
    .join('');

  // Extra left set bar
  const extraLeftBar = $('left-extra-bar');
  const isExtraLeftEnabled = ex.extraLeftSet && !appState.persisted.disabledExtraLeft[ex.id];
  if (isExtraLeftEnabled) {
    extraLeftBar.classList.remove('is-hidden');
  } else {
    extraLeftBar.classList.add('is-hidden');
  }

  // Rep / hold stepper
  appState.currentRepInput = parseDefaultRepValue(ex);
  $('recorder-label').textContent = ex.isIsometric ? 'זמן החזקה (שנ׳):' : 'חזרות בסט זה:';
  $('active-rep-val').textContent = ex.isIsometric
    ? `${appState.currentRepInput}s`
    : String(appState.currentRepInput);

  // Safety & progression drawer (collapsed by default so zero text clutter!)
  const safetyEl = $('safety-drawer');
  safetyEl.classList.add('is-hidden');
  safetyEl.innerHTML = `
    <div><strong>דגש בטיחות:</strong> ${ex.safetyNote}</div>
    <div><strong>מסלול התקדמות:</strong> ${ex.progression}</div>
    ${ex.modeNote ? `<div><strong>מצב יום פעיל:</strong> ${ex.modeNote}</div>` : ''}
  `;

  // Configure Timer Display & Primary CTA
  resetTimerDisplayForExercise(ex);
  updatePrimaryCtaLabel();

  // Load into Live 3D Anatomical Viewer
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
    btnLabel.textContent = `המשך לסט ${appState.activeSetNum}`;
    return;
  }

  if (ex.isIsometric) {
    btnLabel.textContent = `התחל החזקה · סט ${appState.activeSetNum} (${ex.holdSec} שנ׳)`;
  } else if (
    appState.activeExIndex === appState.activeExercises.length - 1 &&
    appState.activeSetNum === ex.sets
  ) {
    btnLabel.textContent = 'סיים אימון והפק לוג';
  } else {
    btnLabel.textContent = `סיימתי סט ${appState.activeSetNum}`;
  }
}

/* ==================== SMART TIMERS (REST & ISOMETRIC HOLD) ==================== */
function formatMMSS(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function setTimerVisual(remaining, total, subLabel, isHolding = false) {
  $('timer-digits').textContent = formatMMSS(remaining);
  $('timer-sub').textContent = subLabel;
  const ring = $('timer-progress-ring');
  const box = $('timer-ring-box');
  const ratio = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - ratio));
  box.classList.toggle('is-holding', isHolding);
}

function resetTimerDisplayForExercise(ex) {
  $('timer-quick-actions').classList.add('is-hidden');
  if (ex.isIsometric) {
    setTimerVisual(ex.holdSec || 45, ex.holdSec || 45, 'החזקה', true);
  } else {
    setTimerVisual(ex.restSec || 90, ex.restSec || 90, 'מנוחה', false);
  }
}

function stopTimer() {
  if (appState.timer.intervalId) {
    clearInterval(appState.timer.intervalId);
    appState.timer.intervalId = null;
  }
  appState.timer.mode = 'idle';
  $('timer-quick-actions')?.classList.add('is-hidden');
  $('btn-active-water')?.classList.remove('is-reminding');
}

function startRestTimer(seconds) {
  stopTimer();
  appState.timer.mode = 'rest';
  appState.timer.totalSec = seconds;
  appState.timer.remainingSec = seconds;

  $('timer-quick-actions').classList.remove('is-hidden');
  $('btn-active-water')?.classList.add('is-reminding'); // Gentle hydration reminder during rest!
  setTimerVisual(seconds, seconds, 'מנוחה', false);
  updatePrimaryCtaLabel();

  appState.timer.intervalId = setInterval(() => {
    appState.timer.remainingSec -= 1;
    if (appState.timer.remainingSec <= 3 && appState.timer.remainingSec > 0) {
      soundEngine.tick();
    }
    if (appState.timer.remainingSec <= 0) {
      soundEngine.complete();
      stopTimer();
      const ex = getCurrentExercise();
      if (ex) resetTimerDisplayForExercise(ex);
      updatePrimaryCtaLabel();
      showToast('⏱ המנוחה הסתיימה — קדימה לסט הבא!');
      return;
    }
    setTimerVisual(appState.timer.remainingSec, appState.timer.totalSec, 'מנוחה', false);
  }, 1000);
}

function startIsometricHoldFlow(holdSeconds) {
  stopTimer();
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
        // Transition to actual Hold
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
        appState.currentRepInput = holdSeconds;
        finishCurrentSetAndAdvance();
        return;
      }
      setTimerVisual(appState.timer.remainingSec, appState.timer.totalSec, 'החזק!', true);
    }
  }, 1000);
}

function handlePrimaryCtaClick() {
  const ex = getCurrentExercise();
  if (!ex) return;

  // If resting -> skip rest immediately
  if (appState.timer.mode === 'rest') {
    soundEngine.tap();
    stopTimer();
    resetTimerDisplayForExercise(ex);
    updatePrimaryCtaLabel();
    return;
  }

  // If isometric and idle -> start 5s prep + hold timer
  if (ex.isIsometric && appState.timer.mode === 'idle') {
    startIsometricHoldFlow(appState.currentRepInput || ex.holdSec || 45);
    return;
  }

  // If isometric and holding -> record elapsed seconds & finish set
  if (ex.isIsometric && (appState.timer.mode === 'hold' || appState.timer.mode === 'prep')) {
    if (appState.timer.mode === 'hold') {
      const held = Math.max(5, appState.timer.totalSec - appState.timer.remainingSec);
      appState.currentRepInput = held;
    }
    finishCurrentSetAndAdvance();
    return;
  }

  // Regular rep exercise -> log set and advance
  finishCurrentSetAndAdvance();
}

function finishCurrentSetAndAdvance() {
  const ex = getCurrentExercise();
  if (!ex) return;
  soundEngine.complete();

  if (!appState.setLogs[ex.id]) appState.setLogs[ex.id] = [];
  appState.setLogs[ex.id].push(appState.currentRepInput);

  if (appState.activeSetNum < ex.sets) {
    appState.activeSetNum += 1;
    $('active-set-counter').textContent = `סט ${appState.activeSetNum} / ${ex.sets}`;
    const totalEx = appState.activeExercises.length;
    const pct = ((appState.activeExIndex + (appState.activeSetNum - 1) / ex.sets) / totalEx) * 100;
    $('active-progress-fill').style.width = `${Math.max(8, Math.min(100, pct))}%`;
    startRestTimer(ex.restSec || 90);
    return;
  }

  // Finished all sets of this exercise
  stopTimer();
  if (appState.activeExIndex < appState.activeExercises.length - 1) {
    appState.activeExIndex += 1;
    appState.activeSetNum = 1;
    renderActiveExercise();
    startRestTimer(ex.restSec || 75);
    showToast(`מעולה! עברת ל-${getCurrentExercise().nameHe}`);
  } else {
    completeEntireWorkout();
  }
}

function completeEntireWorkout() {
  stopTimer();
  const day = getSelectedDay();
  const logText = recordWorkoutCompletion(appState.persisted, {
    day,
    exercises: appState.activeExercises,
    setLogs: appState.setLogs,
    modeId: appState.persisted.dayMode,
  });

  $('gemini-log-output').value = logText;
  $('modal-summary').classList.remove('is-hidden');
}

function openHistoryModal() {
  const container = $('history-content');
  const allAnchors = WORKOUT_DAYS.flatMap((d) => d.exercises).filter((e) => e.tier === 1);

  let html = '<div class="section-divider-label">9 תרגילי העוגן</div>';
  for (const ex of allAnchors) {
    const rec = appState.persisted.records[ex.id];
    html += `
      <div class="record-row">
        <div>
          <strong>#${ex.anchorNum || ''} ${ex.nameHe}</strong>
          <div style="font-size:0.74rem;color:var(--text-secondary)">${ex.nameEn} ${rec ? `· ${rec.lastDate}` : ''}</div>
        </div>
        <span class="record-best">${rec ? rec.best : ex.baseline || 'טרם תועד'}</span>
      </div>
    `;
  }

  if (appState.persisted.history.length > 0) {
    html += '<div class="section-divider-label">אימונים אחרונים</div>';
    for (const item of appState.persisted.history.slice(0, 5)) {
      html += `
        <div class="record-row">
          <div>
            <strong>${item.dayLabel} (${item.location})</strong>
            <div style="font-size:0.74rem;color:var(--text-secondary)">${item.date}</div>
          </div>
          <button type="button" class="text-mini-btn copy-hist-btn" data-log="${encodeURIComponent(item.logText)}">העתק לוג</button>
        </div>
      `;
    }
  }

  container.innerHTML = html;
  $('modal-history').classList.remove('is-hidden');
}

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('is-hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('is-hidden'), 2400);
}

/* ==================== EVENT LISTENERS ==================== */
function bindEvents() {
  $('btn-theme-toggle').addEventListener('click', toggleTheme);
  $('btn-active-theme').addEventListener('click', toggleTheme);

  $('btn-hydration-quick').addEventListener('click', handleSip);
  $('btn-active-water').addEventListener('click', handleSip);

  $('btn-open-log-history').addEventListener('click', openHistoryModal);

  $('day-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-day-id]');
    if (!btn) return;
    soundEngine.tap();
    appState.selectedDayId = btn.dataset.dayId;
    renderDayTabs();
    renderOverview();
  });

  $('day-mode-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode-id]');
    if (!btn) return;
    soundEngine.tap();
    appState.persisted.dayMode = btn.dataset.modeId;
    saveState(appState.persisted);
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

  $('btn-start-workout').addEventListener('click', () => openActiveWorkout(0));
  $('btn-exit-active').addEventListener('click', exitActiveWorkout);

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
  });

  $('btn-rep-plus').addEventListener('click', () => {
    const ex = getCurrentExercise();
    const step = ex?.isIsometric ? 5 : 1;
    appState.currentRepInput += step;
    $('active-rep-val').textContent = ex?.isIsometric
      ? `${appState.currentRepInput}s`
      : String(appState.currentRepInput);
  });

  $('btn-toggle-safety').addEventListener('click', () => {
    $('safety-drawer').classList.toggle('is-hidden');
  });

  $('btn-toggle-extra-left').addEventListener('click', () => {
    const ex = getCurrentExercise();
    if (!ex) return;
    appState.persisted.disabledExtraLeft[ex.id] = true;
    saveState(appState.persisted);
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

  $('timer-ring-box').addEventListener('click', () => {
    const ex = getCurrentExercise();
    if (!ex) return;
    if (appState.timer.mode === 'idle') {
      if (ex.isIsometric) startIsometricHoldFlow(appState.currentRepInput || ex.holdSec || 45);
      else startRestTimer(ex.restSec || 90);
    }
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

  document.addEventListener('click', async (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      const modalId = closeBtn.dataset.closeModal;
      $(modalId)?.classList.add('is-hidden');
      if (modalId === 'modal-summary') exitActiveWorkout();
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
