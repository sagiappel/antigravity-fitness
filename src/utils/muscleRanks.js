// Strength Tier & Muscle Rank Engine (Bodyweight, Calisthenics & 7-9kg DB Standards for ~66-68kg athlete)
// Evaluates every muscle group from REAL persisted data (records, overloadProgress, history)
// and computes exact Iron -> Bronze -> Silver -> Gold -> Platinum -> Diamond rank + unlock target!

export const RANK_TIERS = [
  {
    id: 'unranked',
    level: 0,
    nameHe: 'טרם נמדד',
    nameEn: 'Unranked',
    icon: '○',
    colorHex: '#64748b',
    threeHex: 0x5c697a,
    emissiveHex: 0x111827,
    roughness: 0.65,
    metalness: 0.08,
    percentile: 'ממתין לבסיס',
  },
  {
    id: 'iron',
    level: 1,
    nameHe: 'ברזל',
    nameEn: 'Iron',
    icon: '🛡️',
    colorHex: '#94a3b8',
    lightTextHex: '#475569',
    threeHex: 0x7e8a9c,
    emissiveHex: 0x1e293b,
    roughness: 0.52,
    metalness: 0.48,
    percentile: 'בסיס · מתחיל',
  },
  {
    id: 'bronze',
    level: 2,
    nameHe: 'ארד',
    nameEn: 'Bronze',
    icon: '🥉',
    colorHex: '#cd7f32',
    threeHex: 0xc8742b,
    emissiveHex: 0x451c04,
    roughness: 0.40,
    metalness: 0.58,
    percentile: 'Novice · טופ 65%',
  },
  {
    id: 'silver',
    level: 3,
    nameHe: 'כסף',
    nameEn: 'Silver',
    icon: '🥈',
    colorHex: '#cbd5e1',
    lightTextHex: '#475569',
    threeHex: 0xd8e1ec,
    emissiveHex: 0x263447,
    roughness: 0.28,
    metalness: 0.72,
    percentile: 'Intermediate · טופ 40%',
  },
  {
    id: 'gold',
    level: 4,
    nameHe: 'זהב',
    nameEn: 'Gold',
    icon: '🥇',
    colorHex: '#f59e0b',
    lightTextHex: '#b45309',
    threeHex: 0xf0aa14,
    emissiveHex: 0x5c3400,
    roughness: 0.26,
    metalness: 0.74,
    percentile: 'Athletic · טופ 20%',
  },
  {
    id: 'platinum',
    level: 5,
    nameHe: 'פלטינה',
    nameEn: 'Platinum',
    icon: '💠',
    colorHex: '#22d3ee',
    lightTextHex: '#0e7490',
    threeHex: 0x1ecce8,
    emissiveHex: 0x064457,
    roughness: 0.22,
    metalness: 0.62,
    percentile: 'Advanced · טופ 8%',
  },
  {
    id: 'diamond',
    level: 6,
    nameHe: 'יהלום',
    nameEn: 'Diamond',
    icon: '💎',
    colorHex: '#a855f7',
    lightTextHex: '#7e22ce',
    threeHex: 0xa64ef5,
    emissiveHex: 0x3b0d6e,
    roughness: 0.18,
    metalness: 0.52,
    percentile: 'Elite · טופ 2%',
  },
];

export const TIER_BY_LEVEL = Object.fromEntries(RANK_TIERS.map((t) => [t.level, t]));

/**
 * Parses recorded strings like "12, 12, 12" or "40s, 40s" into numeric stats.
 */
function parseRecordValues(bestStr) {
  if (!bestStr || typeof bestStr !== 'string') return [];
  return bestStr
    .split(',')
    .map((part) => parseFloat(String(part).replace(/[^\d.]/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * Pulls the best verified performance for an exercise across records, overloadProgress, and history.
 */
function getBestExerciseStats(state, exId) {
  const rec = state?.records?.[exId];
  const prog = state?.overloadProgress?.[exId];
  const stageIdx = typeof prog?.stageIndex === 'number' ? prog.stageIndex : 0;

  let sets = [];
  if (Array.isArray(prog?.lastSessionSets) && prog.lastSessionSets.length > 0) {
    sets = prog.lastSessionSets.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  }
  if (!sets.length && rec?.best) {
    sets = parseRecordValues(rec.best);
  }

  // Also scan workout history for exercises that aren't in `records` (e.g. core / Tier 2)
  let bestHistDate = rec?.lastDate || prog?.lastDate || null;
  if (Array.isArray(state?.history)) {
    for (const h of state.history) {
      const found = Array.isArray(h?.exercises) ? h.exercises.find((e) => e.id === exId) : null;
      if (found && Array.isArray(found.setsLogged) && found.setsLogged.length > 0) {
        const vals = found.setsLogged.map(Number).filter((n) => Number.isFinite(n) && n > 0);
        const curMax = sets.length ? Math.max(...sets) : 0;
        const newMax = vals.length ? Math.max(...vals) : 0;
        if (newMax > curMax || (!sets.length && vals.length)) {
          sets = vals;
          bestHistDate = h.date || bestHistDate;
        }
      }
    }
  }

  if (!sets.length) return null;

  const avg = sets.reduce((a, b) => a + b, 0) / sets.length;
  const maxVal = Math.max(...sets);
  return {
    sets,
    avg,
    maxVal,
    stageIdx,
    lastDate: bestHistDate,
    bestStr: rec?.best || sets.join(', '),
  };
}

/**
 * Calibrated muscle benchmarks for a ~66-68 kg athlete (Bodyweight + 7/9kg DBs).
 * Score scale: 0 = unranked, 10..24 = Iron, 25..41 = Bronze, 42..58 = Silver,
 * 59..75 = Gold, 76..90 = Platinum, 91..100 = Diamond.
 */
const TIER_SCORE_BOUNDS = [
  { level: 1, min: 10, nextMin: 25 }, // Iron
  { level: 2, min: 25, nextMin: 42 }, // Bronze
  { level: 3, min: 42, nextMin: 59 }, // Silver
  { level: 4, min: 59, nextMin: 76 }, // Gold
  { level: 5, min: 76, nextMin: 91 }, // Platinum
  { level: 6, min: 91, nextMin: 100 }, // Diamond
];

function scoreToTierInfo(score) {
  if (!score || score < 10) {
    return {
      tier: TIER_BY_LEVEL[0],
      nextTier: TIER_BY_LEVEL[1],
      progressPct: 0,
      score: 0,
    };
  }
  const clamped = Math.max(10, Math.min(100, Math.round(score)));
  for (let i = TIER_SCORE_BOUNDS.length - 1; i >= 0; i--) {
    const b = TIER_SCORE_BOUNDS[i];
    if (clamped >= b.min) {
      const tier = TIER_BY_LEVEL[b.level];
      const nextTier = b.level < 6 ? TIER_BY_LEVEL[b.level + 1] : null;
      const progressPct = nextTier
        ? Math.max(4, Math.min(98, Math.round(((clamped - b.min) / (b.nextMin - b.min)) * 100)))
        : 100;
      return { tier, nextTier, progressPct, score: clamped };
    }
  }
  return { tier: TIER_BY_LEVEL[1], nextTier: TIER_BY_LEVEL[2], progressPct: 10, score: clamped };
}

/**
 * Evaluates a staged exercise strictly inside its stage's calibrated [low, high] score range:
 * Prevents premature tier-jumping (e.g., Stage 1-2 foundational leg/rehab work jumping to Gold!)
 * while rewarding rep progress smoothly up to the stage's real athletic ceiling.
 */
function evalStaged(stats, stageRanges, repTargetForStage) {
  if (!stats) return 0;
  const idx = Math.min(stats.stageIdx, stageRanges.length - 1);
  const [low, high] = stageRanges[idx];
  const repTarget = repTargetForStage[idx] || 12;
  const repRatio = Math.max(0.15, Math.min(1.0, stats.avg / repTarget));
  return Math.min(100, low + (high - low) * repRatio);
}

export const MUSCLE_RANK_DEFINITIONS = [
  {
    id: 'upper_chest',
    nameHe: 'חזה עליון',
    nameEn: 'Upper Chest',
    sideView: 'front',
    trackedExercises: [{ id: 'decline_pushups', nameHe: 'שכיבות סמיכה שיפוע שלילי' }],
    evaluate(state) {
      const st = getBestExerciseStats(state, 'decline_pushups');
      if (!st) return { score: 0, basis: null };
      // Stage 0 (base): 3x12 -> ~34 (Bronze), 3x15 -> 38 (high Bronze)
      // Stage 1 (3-1-1 tempo): -> 42..56 (Silver), Stage 2 (Deficit): -> 58..74 (Gold), Stage 3 (Weighted): -> 76..90 (Platinum)
      const score = evalStaged(st, [[16, 38], [38, 56], [58, 74], [76, 90]], [15, 15, 15, 12]);
      return {
        score,
        basis: `שכיבות סמיכה שיפוע שלילי (עוגן #1): ${st.bestStr} · שלב ${st.stageIdx + 1}/4${st.lastDate ? ` (${st.lastDate})` : ''}`,
      };
    },
    ladder: [
      'ברזל: 3×8 שכיבות סמיכה שיפוע שלילי',
      'ארד: 3×12 שיפוע שלילי נקי',
      'כסף: 3×15 שיפוע שלילי / שלב 2 (טמפו 3-1-1)',
      'זהב: שלב 3 — Deficit (מתיחה עמוקה על ספרים) 3×12–15',
      'פלטינה: שלב 4 — עם תיק גב (+5–9 ק"ג) 3×10–12',
      'יהלום: +10 ק"ג ומעלה ב-Deficit ל-3×12 נקיות',
    ],
  },
  {
    id: 'chest',
    nameHe: 'חזה אמצעי ותחתון',
    nameEn: 'Pectoralis Major',
    sideView: 'front',
    trackedExercises: [
      { id: 'db_floor_press', nameHe: 'DB Floor Press 9 ק"ג' },
      { id: 'lean_dips', nameHe: 'מקבילים בהטיה' },
      { id: 'decline_pushups', nameHe: 'שכיבות סמיכה שיפוע שלילי' },
    ],
    evaluate(state) {
      const fp = getBestExerciseStats(state, 'db_floor_press');
      const dips = getBestExerciseStats(state, 'lean_dips') || getBestExerciseStats(state, 'push_park_dips');
      const dec = getBestExerciseStats(state, 'decline_pushups');

      const candidates = [];
      if (dips) {
        const s = evalStaged(dips, [[22, 46], [46, 66], [68, 86]], [12, 12, 10]);
        candidates.push({ score: s, basis: `מקבילים בהטיה: ${dips.bestStr} · שלב ${dips.stageIdx + 1}/3` });
      }
      if (fp) {
        const s = evalStaged(fp, [[18, 40], [40, 58], [58, 74]], [15, 15, 12]);
        candidates.push({ score: s, basis: `DB Floor Press (9 ק"ג): ${fp.bestStr} · שלב ${fp.stageIdx + 1}/3` });
      }
      if (dec) {
        const s = evalStaged(dec, [[16, 38], [38, 56], [58, 74], [76, 90]], [15, 15, 15, 12]);
        candidates.push({ score: s, basis: `שכיבות סמיכה שיפוע שלילי: ${dec.bestStr} · שלב ${dec.stageIdx + 1}/4` });
      }
      if (!candidates.length) return { score: 0, basis: null };
      candidates.sort((a, b) => b.score - a.score);
      return candidates[0];
    },
    ladder: [
      'ברזל: 3×8 DB Floor Press (9 ק"ג) או 3×5 מקבילים',
      'ארד: 3×12 Floor Press (9 ק"ג) או 3×8 מקבילים',
      'כסף: 3×15 Floor Press / 3×12 מקבילים נקיים',
      'זהב: מקבילים טמפו 3-1-1 (3×12) או Floor Press עצירה 2 שנ׳',
      'פלטינה: מקבילים עם תיק גב (+5–7 ק"ג) 3×10 / לחיצה ביד אחת 9 ק"ג',
      'יהלום: מקבילים עם +15 ק"ג ומעלה 3×10 נקיים',
    ],
  },
  {
    id: 'front_delts',
    nameHe: 'כתף קדמית',
    nameEn: 'Front Delts',
    sideView: 'front',
    trackedExercises: [{ id: 'pike_pushups', nameHe: 'שכיבות סמיכה פייק' }],
    evaluate(state) {
      const pk = getBestExerciseStats(state, 'pike_pushups');
      if (!pk) return { score: 0, basis: null };
      const score = evalStaged(pk, [[18, 41], [41, 58], [59, 75], [76, 90]], [8, 12, 10, 10]);
      return {
        score,
        basis: `Pike Push-ups (עוגן #2): ${pk.bestStr} · שלב ${pk.stageIdx + 1}/4${pk.lastDate ? ` (${pk.lastDate})` : ''}`,
      };
    },
    ladder: [
      'ברזל: 3×4 Pike Push-ups נקיות',
      'ארד: 3×6–8 Pike Push-ups (שלב 1)',
      'כסף: 3×10–12 Pike Push-ups (שלב 2)',
      'זהב: שלב 3 — Deficit Pike (ידיים על ספרים, 3×8–10)',
      'פלטינה: שלב 4 — Elevated Pike (רגליים על כיסא, 3×8–10)',
      'יהלום: Elevated Deficit Pike / דחיפת עמידת ידיים מלאה',
    ],
  },
  {
    id: 'side_delts',
    nameHe: 'כתף צידית (רוחב)',
    nameEn: 'Lateral Delts',
    sideView: 'front',
    trackedExercises: [
      { id: 'lateral_raises', nameHe: 'הרחקות כתף בהטיה' },
      { id: 'fb_lateral_raises', nameHe: 'הרחקות כתף (Full Body)' },
    ],
    evaluate(state) {
      const lr = getBestExerciseStats(state, 'lateral_raises') || getBestExerciseStats(state, 'fb_lateral_raises');
      if (!lr) return { score: 0, basis: null };
      const score = evalStaged(lr, [[18, 38], [38, 55], [56, 73], [74, 90]], [15, 15, 12, 15]);
      return {
        score,
        basis: `הרחקות כתף ביד אחת (עוגן #3): ${lr.bestStr} · שלב ${lr.stageIdx + 1}/4${lr.lastDate ? ` (${lr.lastDate})` : ''}`,
      };
    },
    ladder: [
      'ברזל: 3×10 ב-7 ק"ג בהטיה',
      'ארד: 3×12–15 ב-7 ק"ג בהטיה (שלב 1)',
      'כסף: שלב 2 — 7 ק"ג + עצירה 1.5 שנ׳ למעלה (3×15)',
      'זהב: שלב 3 — מעבר נקי ל-9 ק"ג (3×10–12)',
      'פלטינה: שלב 4 — 9 ק"ג + עצירה למעלה (3×15)',
      'יהלום: 9 ק"ג+ בטמפו 3-2-1 ל-18+ חזרות נקיות',
    ],
  },
  {
    id: 'rear_delts',
    nameHe: 'כתף אחורית',
    nameEn: 'Rear Delts',
    sideView: 'back',
    trackedExercises: [
      { id: 'wide_inverted_rows', nameHe: 'חתירה הפוכה רחבה' },
      { id: 'band_face_pulls', nameHe: 'Band Face Pulls' },
      { id: 'prone_wy_pull', nameHe: 'הרמות W-Y' },
    ],
    evaluate(state) {
      const wr = getBestExerciseStats(state, 'wide_inverted_rows');
      const fp = getBestExerciseStats(state, 'band_face_pulls');
      const wy = getBestExerciseStats(state, 'prone_wy_pull');
      if (wr) {
        const score = evalStaged(wr, [[20, 41], [42, 58], [59, 75]], [15, 15, 14]);
        return { score, basis: `חתירה הפוכה רחבה (עוגן #5): ${wr.bestStr} · שלב ${wr.stageIdx + 1}/3` };
      }
      if (fp) return { score: Math.min(58, 22 + fp.avg * 1.4), basis: `Band Face Pulls: ${fp.bestStr}` };
      if (wy) return { score: Math.min(52, 20 + wy.avg * 1.5), basis: `הרמות W-Y: ${wy.bestStr}` };
      return { score: 0, basis: null };
    },
    ladder: [
      'ברזל: 3×8 חתירה רחבה / 3×12 Face Pulls',
      'ארד: 3×12 חתירה רחבה (שלב 1)',
      'כסף: 3×15 חתירה רחבה + עצירה 2 שנ׳ (שלב 2)',
      'זהב: שלב 3 — חתירה רחבה רגליים על ספסל (3×12–14)',
      'פלטינה: רגליים על ספסל + 2 שנ׳ כיווץ (3×15)',
      'יהלום: חתירה רחבה מוגבהת עם תיק גב (+8 ק"ג) 3×12+',
    ],
  },
  {
    id: 'lats',
    nameHe: 'רחב-גבי (V-Taper)',
    nameEn: 'Latissimus Dorsi',
    sideView: 'back',
    trackedExercises: [
      { id: 'overhand_pullups', nameHe: 'מתח באחיזה עילית' },
      { id: 'supported_db_row', nameHe: 'חתירה נתמכת 9 ק"ג' },
    ],
    evaluate(state) {
      const pu = getBestExerciseStats(state, 'overhand_pullups');
      const sr = getBestExerciseStats(state, 'supported_db_row');
      if (pu) {
        // Real 66kg calisthenics standard: 3x8 = Silver (~45), 3x9-10 = Gold (~60-63), tempo = high Gold (~74), Weighted +5kg = Platinum (~86)
        let score = evalStaged(pu, [[24, 48], [46, 63], [63, 75], [76, 90]], [9, 10, 10, 8]);
        if (pu.stageIdx === 0 && pu.avg >= 8) score = Math.max(score, 45);
        return {
          score,
          basis: `מתח באחיזה עילית (עוגן #4): ${pu.bestStr} · שלב ${pu.stageIdx + 1}/4${pu.lastDate ? ` (${pu.lastDate})` : ''}`,
        };
      }
      if (sr) {
        const score = evalStaged(sr, [[20, 42], [42, 58]], [15, 14]);
        return { score, basis: `חתירה נתמכת 9 ק"ג: ${sr.bestStr}` };
      }
      return { score: 0, basis: null };
    },
    ladder: [
      'ברזל: 3×3–5 מתח עילי נקי',
      'ארד: 3×6–7 מתח עילי נקי',
      'כסף: 3×8–9 מתח עילי נקי (שלב 1–2)',
      'זהב: 3×10–12 מתח עילי / שלב 3 (ירידה 3 שנ׳ + עצירה בחזה)',
      'פלטינה: שלב 4 — מתח עם תיק גב (+5–7 ק"ג) 3×8',
      'יהלום: מתח עם +15 ק"ג ומעלה או 18+ חזרות נקיות',
    ],
  },
  {
    id: 'upper_back',
    nameHe: 'גב עליון ושכמות',
    nameEn: 'Upper Back & Rhomboids',
    sideView: 'back',
    trackedExercises: [
      { id: 'wide_inverted_rows', nameHe: 'חתירה הפוכה רחבה' },
      { id: 'supported_db_row', nameHe: 'חתירה נתמכת 9 ק"ג' },
    ],
    evaluate(state) {
      const wr = getBestExerciseStats(state, 'wide_inverted_rows');
      const sr = getBestExerciseStats(state, 'supported_db_row');
      if (wr) {
        const score = evalStaged(wr, [[20, 41], [42, 58], [59, 75]], [15, 15, 14]);
        return {
          score,
          basis: `חתירה הפוכה רחבה (עוגן #5): ${wr.bestStr} · שלב ${wr.stageIdx + 1}/3${wr.lastDate ? ` (${wr.lastDate})` : ''}`,
        };
      }
      if (sr) {
        const score = evalStaged(sr, [[20, 42], [42, 58]], [15, 14]);
        return { score, basis: `חתירה נתמכת 9 ק"ג: ${sr.bestStr} · שלב ${sr.stageIdx + 1}/2` };
      }
      return { score: 0, basis: null };
    },
    ladder: [
      'ברזל: 3×8 חתירה הפוכה רחבה',
      'ארד: 3×12 חתירה רחבה נקייה (שלב 1)',
      'כסף: 3×15 חתירה רחבה + 2 שנ׳ כיווץ שכמות (שלב 2)',
      'זהב: שלב 3 — רגליים על ספסל (3×12–14)',
      'פלטינה: רגליים על ספסל + עצירה 2 שנ׳ (3×15)',
      'יהלום: חתירה אופקית מלאה עם תיק גב (+8 ק"ג) 3×12+',
    ],
  },
  {
    id: 'traps',
    nameHe: 'טרפז',
    nameEn: 'Trapezius',
    sideView: 'back',
    trackedExercises: [
      { id: 'wide_inverted_rows', nameHe: 'חתירה רחבה' },
      { id: 'overhand_pullups', nameHe: 'מתח עילי' },
    ],
    evaluate(state) {
      const wr = getBestExerciseStats(state, 'wide_inverted_rows');
      const pu = getBestExerciseStats(state, 'overhand_pullups');
      if (!wr && !pu) return { score: 0, basis: null };
      const wrS = wr ? evalStaged(wr, [[20, 41], [42, 58], [59, 75]], [15, 15, 14]) : 0;
      const puS = pu ? evalStaged(pu, [[22, 45], [44, 60], [60, 74], [75, 88]], [9, 10, 10, 8]) : 0;
      const best = puS >= wrS ? { score: puS, basis: `מתח עילי + חתירות: ${pu.bestStr}` } : { score: wrS, basis: `חתירה רחבה (עצירת שכמות): ${wr.bestStr}` };
      return best;
    },
    ladder: [
      'ברזל: 3×8 חתירה רחבה / 3×4 מתח',
      'ארד: 3×12 חתירה רחבה / 3×7 מתח',
      'כסף: 3×15 חתירה רחבה (עצירה 2 שנ׳) / 3×9 מתח',
      'זהב: חתירה מוגבהת 3×14 / מתח 3×10–12 טמפו',
      'פלטינה: מתח עם משקל (+5–7 ק"ג) 3×8',
      'יהלום: מתח עם +15 ק"ג+ וחתירה מוגבהת עם משקל',
    ],
  },
  {
    id: 'biceps',
    nameHe: 'יד קדמית (בייספס)',
    nameEn: 'Biceps Brachii',
    sideView: 'front',
    trackedExercises: [
      { id: 'close_chinups', nameHe: 'מתח תחתית צר' },
      { id: 'underhand_narrow_rows', nameHe: 'חתירה תחתית צמודה' },
      { id: 'hammer_curls', nameHe: 'כפיפות פטיש' },
    ],
    evaluate(state) {
      const cu = getBestExerciseStats(state, 'close_chinups');
      const ur = getBestExerciseStats(state, 'underhand_narrow_rows');
      if (cu) {
        let score = evalStaged(cu, [[24, 48], [46, 63], [63, 75], [76, 90]], [9, 10, 10, 8]);
        if (cu.stageIdx === 0 && cu.avg >= 8) score = Math.max(score, 45);
        return {
          score,
          basis: `מתח תחתית צר (עוגן #6): ${cu.bestStr} · שלב ${cu.stageIdx + 1}/4${cu.lastDate ? ` (${cu.lastDate})` : ''}`,
        };
      }
      if (ur) {
        const score = evalStaged(ur, [[20, 41], [42, 57], [58, 72]], [12, 12, 12]);
        return { score, basis: `חתירה תחתית צמודה: ${ur.bestStr} · שלב ${ur.stageIdx + 1}/3` };
      }
      return { score: 0, basis: null };
    },
    ladder: [
      'ברזל: 3×4–5 מתח תחתית צר (Chin-ups)',
      'ארד: 3×6–7 מתח תחתית צר',
      'כסף: 3×8–9 מתח תחתית צר (שלב 1–2)',
      'זהב: 3×10–12 Chin-ups (שלב 3 טמפו 3-1-1)',
      'פלטינה: שלב 4 — Chin-ups עם תיק גב (+5–7 ק"ג) 3×8',
      'יהלום: Chin-ups עם +15 ק"ג ומעלה 3×8+',
    ],
  },
  {
    id: 'brachialis',
    nameHe: 'ברכיאליס (עובי זרוע)',
    nameEn: 'Brachialis',
    sideView: 'front',
    trackedExercises: [
      { id: 'hammer_curls', nameHe: 'כפיפות פטיש (PULL בית)' },
      { id: 'fb_hammer_curls', nameHe: 'כפיפות פטיש 9 ק"ג (Full Body)' },
    ],
    evaluate(state) {
      const hc = getBestExerciseStats(state, 'fb_hammer_curls') || getBestExerciseStats(state, 'hammer_curls');
      if (!hc) return { score: 0, basis: null };
      const score = evalStaged(hc, [[18, 38], [38, 56]], [12, 12]);
      return { score, basis: `כפיפות פטיש ביד אחת: ${hc.bestStr} · שלב ${hc.stageIdx + 1}/2` };
    },
    ladder: [
      'ברזל: 3×8/צד ב-7 ק"ג',
      'ארד: 3×12/צד ב-7 ק"ג נקי',
      'כסף: 2–3×10–12/צד ב-9 ק"ג (+1 שמאל)',
      'זהב: 3×12/צד ב-9 ק"ג טמפו 3-1-1 ללא תנופה',
      'פלטינה: 3×15/צד ב-9 ק"ג + עצירה 2 שנ׳ בשיא',
      'יהלום: 3×15/צד במשקל 12 ק"ג+ נקי',
    ],
  },
  {
    id: 'triceps',
    nameHe: 'יד אחורית (טרייספס)',
    nameEn: 'Triceps Brachii',
    sideView: 'back',
    trackedExercises: [
      { id: 'bodyweight_skullcrushers', nameHe: 'Bodyweight Skullcrushers' },
      { id: 'lean_dips', nameHe: 'מקבילים בהטיה' },
    ],
    evaluate(state) {
      const sk = getBestExerciseStats(state, 'bodyweight_skullcrushers');
      const dp = getBestExerciseStats(state, 'lean_dips') || getBestExerciseStats(state, 'push_park_dips');
      const cands = [];
      if (sk) {
        cands.push({
          score: evalStaged(sk, [[18, 38], [38, 56], [58, 74], [75, 90]], [15, 15, 15, 12]),
          basis: `Bodyweight Skullcrushers: ${sk.bestStr} · שלב ${sk.stageIdx + 1}/4`,
        });
      }
      if (dp) {
        cands.push({
          score: evalStaged(dp, [[22, 46], [46, 66], [68, 86]], [12, 12, 10]),
          basis: `מקבילים בהטיה: ${dp.bestStr} · שלב ${dp.stageIdx + 1}/3`,
        });
      }
      if (!cands.length) return { score: 0, basis: null };
      cands.sort((a, b) => b.score - a.score);
      return cands[0];
    },
    ladder: [
      'ברזל: Skullcrushers משטח גבוה (~75 ס"מ) 3×10',
      'ארד: Skullcrushers על בלוק (~50 ס"מ) 3×12',
      'כסף: 3×15 על בלוק / 3×10 מקבילים',
      'זהב: שלב 3 — טמפו 3-1-1 (3×15) / 3×12 מקבילים',
      'פלטינה: שלב 4 — בלוק נמוך (~30 ס"מ) 3×12 / מקבילים + משקל',
      'יהלום: Skullcrushers מהרצפה / מקבילים +15 ק"ג',
    ],
  },
  {
    id: 'forearms',
    nameHe: 'אמות ואחיזה',
    nameEn: 'Forearms & Grip',
    sideView: 'front',
    trackedExercises: [
      { id: 'push_dead_hang', nameHe: 'Dead Hang' },
      { id: 'overhand_pullups', nameHe: 'מתח עילי' },
    ],
    evaluate(state) {
      const dhIds = ['push_dead_hang', 'pull_dead_hang', 'legs_dead_hang', 'fb_dead_hang'];
      let bestDh = null;
      for (const id of dhIds) {
        const s = getBestExerciseStats(state, id);
        if (s && (!bestDh || s.maxVal > bestDh.maxVal)) bestDh = s;
      }
      const pu = getBestExerciseStats(state, 'overhand_pullups');
      // Verified baseline 2x60s Dead Hang (23/12/26)!
      const dhVal = bestDh ? bestDh.maxVal : 60;
      const score = dhVal >= 120 ? 82 : dhVal >= 90 ? 64 : dhVal >= 60 ? 48 : dhVal >= 45 ? 34 : 20;
      return {
        score: pu && pu.stageIdx >= 3 ? Math.max(score, 78) : score,
        basis: bestDh
          ? `תלייה פסיבית (Dead Hang): ${bestDh.bestStr} שנ׳${bestDh.lastDate ? ` (${bestDh.lastDate})` : ''}`
          : 'תלייה פסיבית מאומתת: 2×60 שנ׳ (23/12/26)',
      };
    },
    ladder: [
      'ברזל: Dead Hang 2×30 שנ׳',
      'ארד: Dead Hang 2×45 שנ׳',
      'כסף: Dead Hang 2×60 שנ׳ (רמה מאומתת!)',
      'זהב: Dead Hang 90 שנ׳ רצוף / מתח 3×10+',
      'פלטינה: Dead Hang 120 שנ׳ / תלייה ביד אחת 15 שנ׳',
      'יהלום: תלייה פעילה ביד אחת 30 שנ׳+',
    ],
  },
  {
    id: 'abs',
    nameHe: 'בטן וליבה',
    nameEn: 'Abdominals & Core',
    sideView: 'front',
    trackedExercises: [
      { id: 'push_core_3', nameHe: 'Hollow Body' },
      { id: 'pull_park_core_1', nameHe: 'הרמת ברכיים על מקבילים' },
      { id: 'pull_park_core_2', nameHe: 'L-Tuck על מקבילים' },
      { id: 'fb_park_core_1', nameHe: 'הרמת ברכיים בתלייה' },
    ],
    evaluate(state) {
      const coreIds = [
        'push_core_1', 'push_core_3', 'legs_core_1', 'legs_core_2',
        'pull_park_core_1', 'pull_park_core_2', 'fb_park_core_1', 'fb_park_core_2',
      ];
      let best = null;
      for (const id of coreIds) {
        const s = getBestExerciseStats(state, id);
        if (s && (!best || s.maxVal > best.maxVal)) best = { ...s, id };
      }
      if (best) {
        const isHold = best.id.includes('core_3') || best.id.includes('park_core_2') || best.id === 'legs_core_2';
        const score = isHold
          ? Math.min(76, 18 + best.avg * 0.9)
          : Math.min(68, 22 + best.avg * 3.0);
        return { score, basis: `סבב בטן 3×3: ${best.bestStr}${best.lastDate ? ` (${best.lastDate})` : ''}` };
      }
      // Verified baseline Hollow Body 35s (23/12/26)
      return { score: 34, basis: 'Hollow Body מאומת: 35 שנ׳ (23/12/26) · מוכן ל-3×45s / L-Tuck' };
    },
    ladder: [
      'ברזל: Hollow Body 20 שנ׳ / 3×8 כפיפות הפוכות',
      'ארד: Hollow Body 35 שנ׳ / 3×10 הרמת ברכיים',
      'כסף: Hollow Body 3×45 שנ׳ / 3×12 ברכיים בתלייה או מקבילים',
      'זהב: Hollow Body 60 שנ׳ / L-Tuck על מקבילים 3×30 שנ׳',
      'פלטינה: L-Sit מלא 15–20 שנ׳ / Hanging Leg Raises 3×10',
      'יהלום: L-Sit מלא 30 שנ׳+ / Toes-to-Bar מבוקר 3×12+',
    ],
  },
  {
    id: 'obliques',
    nameHe: 'אלכסונים וייצוב צד',
    nameEn: 'Obliques & Lateral Core',
    sideView: 'front',
    trackedExercises: [
      { id: 'push_core_2', nameHe: 'פלאנק צדי' },
      { id: 'pull_park_core_3', nameHe: 'פלאנק צדי בגינה' },
    ],
    evaluate(state) {
      const spIds = ['push_core_2', 'pull_core_2', 'fb_core_2', 'push_park_core_3', 'pull_park_core_3', 'legs_park_core_3', 'fb_park_core_3'];
      let best = null;
      for (const id of spIds) {
        const s = getBestExerciseStats(state, id);
        if (s && (!best || s.maxVal > best.maxVal)) best = s;
      }
      if (!best) return { score: 30, basis: 'פלאנק צדי (בסיס 35–45 שנ׳/צד · תעד באימון הבא לעדכון!)' };
      const score = best.avg >= 60 ? 68 : best.avg >= 45 ? 48 : best.avg >= 35 ? 34 : 20;
      return { score, basis: `פלאנק צדי: ${best.bestStr} שנ׳/צד${best.lastDate ? ` (${best.lastDate})` : ''}` };
    },
    ladder: [
      'ברזל: פלאנק צדי 25 שנ׳/צד',
      'ארד: פלאנק צדי 35 שנ׳/צד',
      'כסף: פלאנק צדי 3×45 שנ׳/צד נקיים',
      'זהב: פלאנק צדי 3×60 שנ׳/צד (שמאל=ימין)',
      'פלטינה: Copenhagen Side Plank 3×30 שנ׳/צד',
      'יהלום: Copenhagen ישר מלא 3×45 שנ׳/צד',
    ],
  },
  {
    id: 'lower_back',
    nameHe: 'גב תחתון (שריון)',
    nameEn: 'Lower Back Armor',
    sideView: 'back',
    trackedExercises: [
      { id: 'legs_core_3', nameHe: 'Paused Bird-Dog' },
      { id: 'long_lever_bridge', nameHe: 'גשר ישבן במנוף ארוך' },
    ],
    evaluate(state) {
      const bd = getBestExerciseStats(state, 'legs_core_3') || getBestExerciseStats(state, 'pull_core_3');
      const br = getBestExerciseStats(state, 'long_lever_bridge');
      if (br) {
        const score = evalStaged(br, [[16, 32], [22, 44], [46, 62]], [12, 15, 12]);
        return {
          score,
          basis: `Bird-Dog (5 שנ׳) + גשר מנוף ארוך: ${br.bestStr} · שלב ${br.stageIdx + 1}/3`,
        };
      }
      if (bd) return { score: 34, basis: `Paused Bird-Dog (5 שנ׳): ${bd.bestStr}` };
      return { score: 32, basis: 'Paused Bird-Dog מאומת: 2×6/6 (23/12/26)' };
    },
    ladder: [
      'ברזל: Paused Bird-Dog 2×5/צד (3 שנ׳)',
      'ארד: Bird-Dog 2×6/צד (5 שנ׳) + גב נקי',
      'כסף: Bird-Dog 3×6–8/צד (5 שנ׳) + גשר מנוף ארוך 3×15',
      'זהב: B-Stance RDL 3×12 (18 ק"ג) + שריון גב מלא',
      'פלטינה: Single-Leg RDL 3×12 + Arch Hold 60 שנ׳',
      'יהלום: ציר ירך עמוס בשליטה מושלמת ואפס כאב מותני',
    ],
  },
  {
    id: 'quads',
    nameHe: 'ארבע-ראשי (ברך וסנואובורד)',
    nameEn: 'Quadriceps',
    sideView: 'front',
    trackedExercises: [
      { id: 'low_step_downs', nameHe: 'ירידת מדרגה נמוכה' },
      { id: 'wall_sit', nameHe: 'ישיבת קיר 110°–120°' },
    ],
    evaluate(state) {
      const sd = getBestExerciseStats(state, 'low_step_downs') || getBestExerciseStats(state, 'fb_home_step_downs');
      const ws = getBestExerciseStats(state, 'wall_sit') || getBestExerciseStats(state, 'fb_park_wall_sit');
      const cands = [];
      if (sd) {
        cands.push({
          score: evalStaged(sd, [[18, 36], [36, 54], [56, 72], [74, 90]], [12, 12, 12, 12]),
          basis: `סולם ארבע-ראשי (עוגן #7): ${sd.bestStr} · שלב ${sd.stageIdx + 1}/4`,
        });
      }
      if (ws) {
        // Wall Sit is an isometric endurance tool: caps honestly at Silver (Gold quads = dynamic Reverse Lunges!)
        cands.push({
          score: evalStaged(ws, [[16, 34], [22, 45], [45, 56]], [40, 50, 60]),
          basis: `ישיבת קיר 110°–120°: ${ws.bestStr} · שלב ${ws.stageIdx + 1}/3`,
        });
      }
      if (!cands.length) return { score: 0, basis: null };
      cands.sort((a, b) => b.score - a.score);
      return cands[0];
    },
    ladder: [
      'ברזל: ישיבת קיר 30 שנ׳ / Step-Downs 5 ס"מ 3×8',
      'ארד: ישיבת קיר 2×40 שנ׳ / Step-Downs 5–10 ס"מ 3×10–12',
      'כסף: ישיבת קיר 3×50–60 שנ׳ / Step-Downs 12–15 ס"מ (שלב 2)',
      'זהב: שלב 3 — Reverse Lunges במשקל גוף 3×12/צד (אחרי גודאורי)',
      'פלטינה: שלב 4 — Bulgarian Split Squats 3×12/צד',
      'יהלום: Pistol Squat מלא בשליטה 3×8/צד',
    ],
  },
  {
    id: 'hamstrings',
    nameHe: 'האמסטרינגס (ירך אחורית)',
    nameEn: 'Hamstrings',
    sideView: 'back',
    trackedExercises: [{ id: 'long_lever_bridge', nameHe: 'גשר ישבן במנוף ארוך' }],
    evaluate(state) {
      const br = getBestExerciseStats(state, 'long_lever_bridge');
      if (!br) return { score: 0, basis: null };
      const score = evalStaged(br, [[16, 34], [24, 45], [48, 65]], [12, 15, 12]);
      return {
        score,
        basis: `גשר חד-רגלי מנוף ארוך (עוגן #8): ${br.bestStr} · שלב ${br.stageIdx + 1}/3${br.lastDate ? ` (${br.lastDate})` : ''}`,
      };
    },
    ladder: [
      'ברזל: גשר חד-רגלי מנוף ארוך 3×8/צד',
      'ארד: 3×12/צד (שלב 1 — הושלם 23/12!)',
      'כסף: שלב 2 — 3×14–15/צד + עצירה 2 שנ׳ למעלה',
      'זהב: שלב 3 — Sock Hamstring Sliders 3×10–12 (4 שנ׳ ירידה)',
      'פלטינה: Single-Leg Sock Sliders / B-Stance RDL 3×15',
      'יהלום: Nordic Hamstring Eccentric מלא 3×8+',
    ],
  },
  {
    id: 'glutes',
    nameHe: 'ישבן (Glutes)',
    nameEn: 'Gluteus Maximus',
    sideView: 'back',
    trackedExercises: [
      { id: 'long_lever_bridge', nameHe: 'גשר חד-רגלי' },
      { id: 'hip_abduction', nameHe: 'הרחקת ירך' },
    ],
    evaluate(state) {
      const br = getBestExerciseStats(state, 'long_lever_bridge');
      if (!br) return { score: 0, basis: null };
      const score = evalStaged(br, [[16, 34], [24, 45], [48, 65]], [12, 15, 12]);
      return {
        score,
        basis: `גשר חד-רגלי (עוגן #8): ${br.bestStr} · שלב ${br.stageIdx + 1}/3`,
      };
    },
    ladder: [
      'ברזל: גשר חד-רגלי 3×8/צד',
      'ארד: 3×12/צד נקי (שלב 1)',
      'כסף: 3×15/צד + עצירה 2 שנ׳ בשיא (שלב 2)',
      'זהב: Sock Sliders 3×12 / Reverse Lunges 3×12 (אחרי גודאורי)',
      'פלטינה: Bulgarian Split Squats + Broad Jump >1.90מ׳',
      'יהלום: Broad Jump >2.20מ׳ + Pistol Squat מלא',
    ],
  },
  {
    id: 'abductors',
    nameHe: 'מרחיקי ירך (Glute Medius)',
    nameEn: 'Hip Abductors',
    sideView: 'back',
    trackedExercises: [{ id: 'hip_abduction', nameHe: 'הרחקת ירך על הצד' }],
    evaluate(state) {
      const ha = getBestExerciseStats(state, 'hip_abduction');
      if (!ha) return { score: 0, basis: null };
      const score = evalStaged(ha, [[16, 34], [22, 44], [48, 64]], [20, 20, 15]);
      return {
        score,
        basis: `הרחקת ירך על הצד: ${ha.bestStr} · שלב ${ha.stageIdx + 1}/3${ha.lastDate ? ` (${ha.lastDate})` : ''}`,
      };
    },
    ladder: [
      'ברזל: הרחקת ירך 2×12/צד',
      'ארד: 2×15–20/צד (שלב 1 — הושלם 23/12!)',
      'כסף: שלב 2 — 2×20/צד + עצירה 2 שנ׳ בשיא',
      'זהב: שלב 3 — משקולת 7 ק"ג על הירך (2×15/צד)',
      'פלטינה: 9 ק"ג על הירך + ייצוב רגל אחת בעמידה',
      'יהלום: שליטת אגן מושלמת ב-Cutbacks ו-Pistol Squat',
    ],
  },
  {
    id: 'adductors',
    nameHe: 'מקרבי ירך (מפשעה)',
    nameEn: 'Hip Adductors',
    sideView: 'front',
    trackedExercises: [{ id: 'hip_abduction', nameHe: 'לחיצת כרית / מעטפת ירך' }],
    evaluate(state) {
      const ha = getBestExerciseStats(state, 'hip_abduction');
      if (!ha) return { score: 0, basis: null };
      const score = evalStaged(ha, [[16, 30], [22, 38], [38, 52]], [20, 20, 15]);
      return {
        score,
        basis: `מעטפת ירך (Supine Pillow Squeeze + Abduction): שלב ${ha.stageIdx + 1}/3`,
      };
    },
    ladder: [
      'ברזל: לחיצת כרית איזומטרית 2×10 (3 שנ׳)',
      'ארד: לחיצת כרית 2×15 + הרחקת ירך מאוזנת',
      'כסף: Short-Lever Copenhagen Plank 2×20 שנ׳/צד',
      'זהב: Copenhagen Plank 3×30 שנ׳/צד',
      'פלטינה: Straight-Leg Copenhagen 3×30 שנ׳/צד',
      'יהלום: Copenhagen דינמי מלא 3×12/צד',
    ],
  },
  {
    id: 'calves',
    nameHe: 'תאומים וסולאוס (אכילס)',
    nameEn: 'Calves & Soleus',
    sideView: 'back',
    trackedExercises: [
      { id: 'bent_knee_calves', nameHe: 'הרמת עקבים בברך כפופה' },
      { id: 'legs_plyo_pogos', nameHe: 'Light-Tier Pogos' },
    ],
    evaluate(state) {
      const cf = getBestExerciseStats(state, 'bent_knee_calves');
      const pg = getBestExerciseStats(state, 'legs_plyo_pogos');
      if (cf) {
        const score = evalStaged(cf, [[18, 38], [40, 56], [58, 74]], [20, 15, 15]);
        return {
          score,
          basis: `הרמת עקבים סולאוס (עוגן #9א): ${cf.bestStr} · שלב ${cf.stageIdx + 1}/3`,
        };
      }
      if (pg) return { score: 26, basis: `Light-Tier Pogos: ${pg.bestStr}` };
      return { score: 0, basis: null };
    },
    ladder: [
      'ברזל: הרמת עקבים בישיבה 2×12',
      'ארד: שלב 1 — 2×15–20 (16 ק"ג) + Light Pogos',
      'כסף: שלב 2 — חד-רגלי בישיבה 9 ק"ג (2×12–15)',
      'זהב: שלב 3 — חד-רגלי על מדרגה 9 ק"ג + Medium Pogos',
      'פלטינה: חד-רגלי בעמידה על מדרגה 3×20 עצירה 2 שנ׳',
      'יהלום: חד-רגלי על מדרגה עם +16 ק"ג 3×20+',
    ],
  },
  {
    id: 'tibialis',
    nameHe: 'קדמת השוק (טיביאליס)',
    nameEn: 'Tibialis Anterior',
    sideView: 'front',
    trackedExercises: [{ id: 'wall_tibialis', nameHe: 'הרמות בהונות בקיר' }],
    evaluate(state) {
      const tb = getBestExerciseStats(state, 'wall_tibialis');
      if (!tb) return { score: 0, basis: null };
      const score = evalStaged(tb, [[16, 34], [22, 46], [50, 68]], [20, 25, 15]);
      return {
        score,
        basis: `הרמות בהונות בקיר (עוגן #9ב): ${tb.bestStr} · שלב ${tb.stageIdx + 1}/3${tb.lastDate ? ` (${tb.lastDate})` : ''}`,
      };
    },
    ladder: [
      'ברזל: Wall Tibialis 2×12',
      'ארד: 2×20 (שלב 1 — הושלם 23/12!)',
      'כסף: שלב 2 — הרחקת עקבים +5–10 ס"מ (3×20–25)',
      'זהב: שלב 3 — חד-רגלי מול קיר (3×12–15/צד)',
      'פלטינה: חד-רגלי 3×20/צד + עצירה שנייה למעלה',
      'יהלום: חד-רגלי בזווית עמוקה 3×25/צד',
    ],
  },
];

/**
 * Computes full ranked profile for all 22 anatomical muscles + overall Athlete Rank.
 */
export function computeAllMuscleRanks(persistedState) {
  const byId = {};
  const list = [];

  for (const def of MUSCLE_RANK_DEFINITIONS) {
    const ev = def.evaluate(persistedState);
    const info = scoreToTierInfo(ev.score);
    const currentIdx = Math.max(0, info.tier.level - 1);
    const nextGoalText = info.nextTier
      ? def.ladder[Math.min(def.ladder.length - 1, info.tier.level)]
      : 'הגעת לדירוג העליון (💎 יהלום) — שמור על השיא!';

    const entry = {
      id: def.id,
      nameHe: def.nameHe,
      nameEn: def.nameEn,
      sideView: def.sideView,
      trackedExercises: def.trackedExercises,
      tier: info.tier,
      nextTier: info.nextTier,
      score: info.score,
      progressPct: info.progressPct,
      basis: ev.basis || 'טרם תועד אימון לתרגילי השריר הזה — בצע אימון ראשון כדי לפתוח דירוג!',
      nextGoalText,
      ladder: def.ladder,
      unlockedUpToIdx: info.tier.level > 0 ? currentIdx : -1,
    };

    byId[def.id] = entry;
    list.push(entry);
  }

  const rankedEntries = list.filter((e) => e.tier.level > 0);
  const avgScore = rankedEntries.length
    ? rankedEntries.reduce((sum, e) => sum + e.score, 0) / rankedEntries.length
    : 0;
  const overall = scoreToTierInfo(avgScore);

  return {
    byId,
    list,
    rankedCount: rankedEntries.length,
    totalCount: list.length,
    overall,
  };
}
