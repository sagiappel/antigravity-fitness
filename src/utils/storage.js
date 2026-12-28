// LocalStorage persistence for theme, custom per-exercise rest timers,
// Progressive Overload memory, workout history, and 1-click full export/backup.

const STORAGE_KEY = 'antigravity_fitness_state_v2';
const LEGACY_KEY = 'antigravity_fitness_state_v1';

const DEFAULT_STATE = {
  theme: 'dark', // 'dark' (Obsidian Focus) | 'light' (Warm Coastal Athletic)
  soundEnabled: true,
  dayMode: 'normal',
  customRestSec: {}, // { [exerciseId]: number } remembered per exercise!
  disabledExtraLeft: {}, // { [exerciseId]: true } once left == right
  activeSession: null, // persisted in-progress workout for auto-resume!
  updatedAt: 0,
  sipsToday: { date: '', count: 0 },
  // Progressive Overload memory pre-seeded with verified Dec 2026 baselines
  overloadProgress: {
    decline_pushups: { stageIndex: 0, lastSessionSets: [12, 12, 12], lastDate: '21/12/26', readyToLevelUp: false },
    overhand_pullups: { stageIndex: 0, lastSessionSets: [8, 8, 8], lastDate: '22/12/26', readyToLevelUp: false },
    wide_inverted_rows: { stageIndex: 0, lastSessionSets: [12, 12, 12], lastDate: '22/12/26', readyToLevelUp: false },
    close_chinups: { stageIndex: 0, lastSessionSets: [8, 8, 8], lastDate: '22/12/26', readyToLevelUp: false },
    // Verified 23/12/26 completions ready for Stage 2 step-up!
    long_lever_bridge: { stageIndex: 1, lastSessionSets: [12, 12, 12], lastDate: '23/12/26', readyToLevelUp: false },
    wall_tibialis: { stageIndex: 1, lastSessionSets: [20, 20], lastDate: '23/12/26', readyToLevelUp: false },
    wall_sit: { stageIndex: 1, lastSessionSets: [40, 40], lastDate: '23/12/26', readyToLevelUp: false },
    hip_abduction: { stageIndex: 1, lastSessionSets: [15, 20], lastDate: '23/12/26', readyToLevelUp: false },
  },
  records: {
    decline_pushups: { best: '12, 12, 12', lastDate: '21/12/26' },
    overhand_pullups: { best: '8, 8, 8', lastDate: '22/12/26' },
    wide_inverted_rows: { best: '12, 12, 12', lastDate: '22/12/26' },
    close_chinups: { best: '8, 8, 8', lastDate: '22/12/26' },
    long_lever_bridge: { best: '12, 12, 12', lastDate: '23/12/26' },
    wall_tibialis: { best: '20, 20', lastDate: '23/12/26' },
    wall_sit: { best: '40s, 40s', lastDate: '23/12/26' },
    hip_abduction: { best: '15, 20', lastDate: '23/12/26' },
  },
  history: [], // full detailed completed workout entries
};

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function formatShortDate(date = new Date()) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yy = String(date.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    const merged = {
      ...DEFAULT_STATE,
      ...parsed,
      customRestSec: { ...(parsed.customRestSec || {}) },
      disabledExtraLeft: { ...(parsed.disabledExtraLeft || {}) },
      overloadProgress: {
        ...DEFAULT_STATE.overloadProgress,
        ...(parsed.overloadProgress || {}),
      },
      records: { ...DEFAULT_STATE.records, ...(parsed.records || {}) },
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
    if (!merged.sipsToday || merged.sipsToday.date !== todayKey()) {
      merged.sipsToday = { date: todayKey(), count: 0 };
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state, updateTimestamp = true) {
  try {
    if (updateTimestamp) state.updatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function getExerciseRestSec(state, ex) {
  if (state?.customRestSec && typeof state.customRestSec[ex.id] === 'number') {
    return state.customRestSec[ex.id];
  }
  return ex.restSec || 90;
}

export function setExerciseRestSec(state, exerciseId, seconds) {
  if (!state.customRestSec) state.customRestSec = {};
  if (seconds === null) {
    delete state.customRestSec[exerciseId];
  } else {
    state.customRestSec[exerciseId] = Math.max(15, Math.min(300, Math.round(seconds)));
  }
  saveState(state);
}

export function setExerciseOverloadStage(state, exerciseId, stageIndex) {
  if (!state.overloadProgress) state.overloadProgress = {};
  const prev = state.overloadProgress[exerciseId] || {};
  state.overloadProgress[exerciseId] = {
    ...prev,
    stageIndex: Math.max(0, stageIndex),
    readyToLevelUp: false,
  };
  saveState(state);
}

export function incrementSip(state) {
  const tk = todayKey();
  if (!state.sipsToday || state.sipsToday.date !== tk) {
    state.sipsToday = { date: tk, count: 0 };
  }
  state.sipsToday.count += 1;
  saveState(state);
  return state.sipsToday.count;
}

export function saveActiveSession(state, session) {
  state.activeSession = session;
  saveState(state);
}

export function clearActiveSession(state) {
  state.activeSession = null;
  saveState(state);
}

export function deleteHistoryEntry(state, entryId) {
  state.history = (state.history || []).filter((h) => h.id !== entryId);
  saveState(state);
}

export function recordWorkoutCompletion(state, { day, exercises, setLogs, modeId, isPartial = false }) {
  const dateStr = formatShortDate();
  const isoTimestamp = new Date().toISOString();
  const leveledUpSuggestions = [];
  const detailedExercises = [];

  // Snapshot before recording so user can 1-tap discard a test workout cleanly!
  const rollbackSnapshot = {
    records: structuredClone(state.records || {}),
    overloadProgress: structuredClone(state.overloadProgress || {}),
  };

  for (const ex of exercises) {
    const logged = setLogs[ex.id];
    const hasLogged = Array.isArray(logged) && logged.length > 0;
    if (isPartial && !hasLogged) continue;

    const suffix = ex.isIsometric ? 's' : '';
    const values = hasLogged
      ? logged
      : Array.from({ length: ex.sets }, () => Number(ex.targetLogValue) || ex.holdSec || 12);

    detailedExercises.push({
      id: ex.id,
      nameHe: ex.nameHe,
      nameEn: ex.nameEn,
      tier: ex.tier,
      anchorNum: ex.anchorNum || null,
      weightNote: ex.weightNote,
      stageLabel: ex.activeStageLabel || null,
      isIsometric: ex.isIsometric,
      setsLogged: values,
      restSecUsed: getExerciseRestSec(state, ex),
    });

    if (ex.tier === 1 || ex.overloadStages) {
      state.records[ex.id] = {
        best: values.map((v) => `${v}${suffix}`).join(', '),
        lastDate: dateStr,
      };
    }

    if (ex.overloadStages && ex.overloadStages.length > 0) {
      const currentIdx = ex.activeStageIndex ?? 0;
      const activeStage = ex.overloadStages[currentIdx];
      const targetHigh = activeStage.highRep;
      const hitAllSetsAtTop =
        modeId === 'normal' &&
        values.length >= (activeStage.sets || ex.sets) &&
        values.every((v) => Number(v) >= Number(targetHigh));

      const canAdvance = currentIdx < ex.overloadStages.length - 1;
      const readyToLevelUp = Boolean(hitAllSetsAtTop && canAdvance);

      state.overloadProgress[ex.id] = {
        stageIndex: currentIdx,
        lastSessionSets: values,
        lastDate: dateStr,
        readyToLevelUp,
      };

      if (readyToLevelUp) {
        leveledUpSuggestions.push({
          id: ex.id,
          nameHe: ex.nameHe,
          nextStageIndex: currentIdx + 1,
          nextLabel: ex.overloadStages[currentIdx + 1].label,
        });
      }
    }
  }

  const logText = buildGeminiLog({
    day,
    exercises: isPartial
      ? exercises.filter((e) => Array.isArray(setLogs[e.id]) && setLogs[e.id].length > 0)
      : exercises,
    setLogs,
    modeId,
    dateStr,
    leveledUpSuggestions,
    isPartial,
  });

  const entryId = `w_${Date.now()}`;
  state.history.unshift({
    id: entryId,
    isoTimestamp,
    date: dateStr,
    dayId: day.id,
    dayLabel: day.shortLabel,
    titleHe: day.titleHe,
    location: day.location,
    modeId,
    isPartial,
    sipsCount: state.sipsToday?.count || 0,
    exercises: detailedExercises,
    logText,
  });
  state.history = state.history.slice(0, 60);
  state.activeSession = null;
  saveState(state);
  return { entryId, logText, leveledUpSuggestions, rollbackSnapshot };
}

export function buildGeminiLog({
  day,
  exercises,
  setLogs,
  modeId,
  dateStr = formatShortDate(),
  leveledUpSuggestions = [],
  isPartial = false,
}) {
  const modeSuffix = modeId && modeId !== 'normal' ? ` | מצב: ${modeId}` : '';
  const partialSuffix = isPartial ? ' | אימון חלקי' : '';
  const lines = [`=== ${day.shortLabel} (${day.location}) | ${dateStr}${modeSuffix}${partialSuffix} ===`];

  const tier1 = exercises.filter((e) => e.tier === 1);
  const tier2And3 = exercises.filter((e) => e.tier !== 1);

  for (const ex of tier1) {
    const logged = setLogs[ex.id];
    const suffix = ex.isIsometric ? 's' : '';
    const values =
      logged && logged.length > 0
        ? logged.map((v) => `${v}${suffix}`).join(', ')
        : Array.from({ length: ex.sets }, () => `${ex.targetLogValue}${suffix}`).join(', ');
    const stageStr = ex.activeStageLabel ? ` [${ex.activeStageLabel}]` : '';
    lines.push(`${ex.nameEn} (${ex.weightNote})${stageStr}: ${values}`);
  }

  const doneNames = tier2And3.map((ex) => {
    const logged = setLogs[ex.id];
    const suffix = ex.isIsometric ? 's' : '';
    if (logged && logged.length > 0) {
      return `${ex.nameEn}: ${logged.map((v) => `${v}${suffix}`).join(',')}`;
    }
    return ex.nameEn;
  });

  if (doneNames.length > 0) {
    lines.push(`שכבה 2 + ליבה + Dead Hang: בוצע (${doneNames.join(' | ')})`);
  }

  if (leveledUpSuggestions.length > 0) {
    lines.push(
      `⬆️ מוכן לעליית שלב (Progressive Overload): ${leveledUpSuggestions
        .map((s) => `${s.nameHe} -> ${s.nextLabel}`)
        .join(', ')}`
    );
  }

  lines.push('מפרקים: כתפיים/מרפקים/ברכיים/גב נקיים | שמאל שווה לימין');
  return lines.join('\n');
}

/**
 * Generates a full, human-readable & AI-agent-ready Markdown report containing
 * ALL current Progressive Overload stages, records, custom rest timers, and complete workout history.
 */
export function buildFullExportReport(state, workoutDays) {
  const nowStr = `${formatShortDate()} ${new Date().toLocaleTimeString('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;

  const lines = [
    `# דוח נתונים מלא — אתר האימונים האישי (יוצא בתאריך ${nowStr})`,
    '',
    '## 1. סטטוס כללי והגדרות אישיות',
    `- **מצב יום נוכחי:** \`${state.dayMode || 'normal'}\``,
    `- **שלוקי מים שנרשמו היום:** ${state.sipsToday?.count || 0}`,
    `- **אימונים מלאים שתועדו באפליקציה:** ${state.history?.length || 0}`,
    `- **תרגילים בהם כובה סט שמאל אקסטרה (שמאל=ימין):** ${
      Object.keys(state.disabledExtraLeft || {}).length
        ? Object.keys(state.disabledExtraLeft).join(', ')
        : 'אין (פעיל בכל התרגילים החד-צדדיים)'
    }`,
    '',
    '## 2. מצב Progressive Overload, שיאים וזמני מנוחה מותאמים',
    '| יום | תרגיל | שלב נוכחי (Overload) | יעד נוכחי | שיא / ביצוע אחרון | מנוחה (שנ׳) | סטטוס |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const day of workoutDays) {
    for (const ex of day.exercises) {
      if (ex.tier !== 1 && !ex.overloadStages) continue;
      const prog = state.overloadProgress?.[ex.id];
      const stageIdx = prog?.stageIndex ?? 0;
      const stageObj = ex.overloadStages?.[stageIdx];
      const stageText = stageObj
        ? `${stageIdx + 1}/${ex.overloadStages.length} — ${stageObj.label}`
        : 'קבוע';
      const targetText = stageObj
        ? `${stageObj.sets}×${stageObj.reps}`
        : `${ex.sets}×${ex.reps}`;
      const rec = state.records?.[ex.id];
      const lastText = rec ? `${rec.best} (${rec.lastDate})` : ex.baseline || 'טרם תועד';
      const restUsed = getExerciseRestSec(state, ex);
      const restNote =
        state.customRestSec?.[ex.id] !== undefined ? `${restUsed} (מותאם)` : `${restUsed} (מומלץ)`;
      const statusText = prog?.readyToLevelUp ? '⬆️ מוכן לעלות שלב' : 'בתהליך';

      lines.push(
        `| ${day.shortLabel} | ${ex.nameHe} (${ex.nameEn}) | ${stageText} | ${targetText} | ${lastText} | ${restNote} | ${statusText} |`
      );
    }
  }

  lines.push('', '## 3. היסטוריית אימונים מלאה (מהחדש לישן)');
  if (!state.history || state.history.length === 0) {
    lines.push('_טרם הושלמו אימונים מלאים בתוך האתר (שיאי הבסיס מ-21–23/12/26 שמורים בטבלה למעלה)._');
  } else {
    for (const entry of state.history) {
      lines.push(
        '',
        `### ${entry.dayLabel} (${entry.location}) — ${entry.date} [מצב: ${entry.modeId || 'normal'}]`
      );
      if (Array.isArray(entry.exercises) && entry.exercises.length > 0) {
        for (const item of entry.exercises) {
          const suf = item.isIsometric ? 's' : '';
          const setsStr = (item.setsLogged || []).map((v) => `${v}${suf}`).join(', ');
          const stagePart = item.stageLabel ? ` · ${item.stageLabel}` : '';
          lines.push(
            `- **${item.nameHe}** (${item.weightNote}${stagePart}): \`${setsStr}\` (מנוחה: ${item.restSecUsed}s)`
          );
        }
      } else if (entry.logText) {
        lines.push('```text', entry.logText, '```');
      }
    }
  }

  lines.push(
    '',
    '## 4. צילום מצב JSON (לגיבוי או העברה לסוכן)',
    '```json',
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        dayMode: state.dayMode,
        customRestSec: state.customRestSec,
        disabledExtraLeft: state.disabledExtraLeft,
        overloadProgress: state.overloadProgress,
        records: state.records,
        historyCount: state.history?.length || 0,
      },
      null,
      2
    ),
    '```'
  );

  return lines.join('\n');
}

export function exportRawJsonBackup(state) {
  return JSON.stringify(state, null, 2);
}

export function importRawJsonBackup(rawStr) {
  const parsed = JSON.parse(rawStr);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('קובץ גיבוי לא תקין');
  }
  const merged = {
    ...DEFAULT_STATE,
    ...parsed,
    customRestSec: { ...(parsed.customRestSec || {}) },
    disabledExtraLeft: { ...(parsed.disabledExtraLeft || {}) },
    overloadProgress: {
      ...DEFAULT_STATE.overloadProgress,
      ...(parsed.overloadProgress || {}),
    },
    records: { ...DEFAULT_STATE.records, ...(parsed.records || {}) },
    history: Array.isArray(parsed.history) ? parsed.history : [],
  };
  saveState(merged);
  return merged;
}
