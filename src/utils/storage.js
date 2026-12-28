// LocalStorage persistence for theme, logs, PR baselines, left-side toggles, and hydration

const STORAGE_KEY = 'antigravity_fitness_state_v1';

const DEFAULT_STATE = {
  theme: 'dark', // 'dark' (Obsidian Focus) | 'light' (Warm Coastal Athletic)
  soundEnabled: true,
  dayMode: 'normal',
  disabledExtraLeft: {}, // { [exerciseId]: true } once left == right
  sipsToday: { date: '', count: 0 },
  // Verified Dec 2026 baselines & user records
  records: {
    decline_pushups: { best: '3×12', lastDate: '21/12/26' },
    overhand_pullups: { best: '3×8', lastDate: '22/12/26' },
    wide_inverted_rows: { best: '3×12', lastDate: '22/12/26' },
    close_chinups: { best: '3×8', lastDate: '22/12/26' },
    long_lever_bridge: { best: '3×12/12', lastDate: '23/12/26' },
    wall_tibialis: { best: '2×20', lastDate: '23/12/26' },
    wall_sit: { best: '2×40s', lastDate: '23/12/26' },
  },
  history: [], // recent completed workout summaries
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
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    const merged = {
      ...DEFAULT_STATE,
      ...parsed,
      records: { ...DEFAULT_STATE.records, ...(parsed.records || {}) },
      disabledExtraLeft: { ...(parsed.disabledExtraLeft || {}) },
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

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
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

export function recordWorkoutCompletion(state, { day, exercises, setLogs, modeId }) {
  const dateStr = formatShortDate();

  // Update anchor records
  for (const ex of exercises) {
    const logged = setLogs[ex.id];
    if (logged && logged.length > 0 && ex.tier === 1) {
      const suffix = ex.isIsometric ? 's' : '';
      const compact = `${logged.length}×${logged[0]}${suffix}`;
      state.records[ex.id] = {
        best: logged.map((v) => `${v}${suffix}`).join(', '),
        compact,
        lastDate: dateStr,
      };
    }
  }

  const logText = buildGeminiLog({ day, exercises, setLogs, modeId, dateStr });
  state.history.unshift({
    date: dateStr,
    dayId: day.id,
    dayLabel: day.shortLabel,
    location: day.location,
    modeId,
    logText,
  });
  state.history = state.history.slice(0, 20);
  saveState(state);
  return logText;
}

export function buildGeminiLog({ day, exercises, setLogs, modeId, dateStr = formatShortDate() }) {
  const modeSuffix = modeId && modeId !== 'normal' ? ` | מצב: ${modeId}` : '';
  const lines = [`=== ${day.shortLabel} (${day.location}) | ${dateStr}${modeSuffix} ===`];

  const tier1 = exercises.filter((e) => e.tier === 1);
  const tier2And3 = exercises.filter((e) => e.tier !== 1);

  for (const ex of tier1) {
    const logged = setLogs[ex.id];
    const suffix = ex.isIsometric ? 's' : '';
    const values =
      logged && logged.length > 0
        ? logged.map((v) => `${v}${suffix}`).join(', ')
        : Array.from({ length: ex.sets }, () => `${ex.targetLogValue}${suffix}`).join(', ');
    lines.push(`${ex.nameEn} (${ex.weightNote}): ${values}`);
  }

  const doneNames = tier2And3
    .filter((ex) => (setLogs[ex.id] && setLogs[ex.id].length > 0) || !Object.keys(setLogs).length)
    .map((ex) => ex.nameEn);

  if (doneNames.length > 0) {
    lines.push(`שכבה 2 + ליבה + Dead Hang: בוצע (${doneNames.join(', ')})`);
  }

  lines.push('מפרקים: כתפיים/מרפקים/ברכיים/גב נקיים | שמאל שווה לימין');
  return lines.join('\n');
}
