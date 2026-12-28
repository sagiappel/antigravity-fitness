// Crisp 2D anatomical muscle thumbnail SVG generator (viewBox 0 0 88 104)
// Automatically selects Front or Rear anatomical view based on primary/secondary muscles
// and uses theme CSS variables (--body-base, --body-stroke, --muscle-primary, --muscle-secondary).

const POSTERIOR_MUSCLES = new Set([
  'lats',
  'upper_back',
  'rear_delts',
  'traps',
  'lower_back',
  'glutes',
  'hamstrings',
  'calves',
  'triceps',
]);

const ANTERIOR_MUSCLES = new Set([
  'upper_chest',
  'chest',
  'front_delts',
  'side_delts',
  'biceps',
  'brachialis',
  'abs',
  'obliques',
  'quads',
  'adductors',
  'tibialis',
]);

let svgCounter = 0;

/**
 * Determines whether the front or rear view best showcases the target muscles.
 */
export function getMuscleView(primaryMuscles = [], secondaryMuscles = []) {
  let postPrimary = 0;
  let antPrimary = 0;

  for (const m of primaryMuscles) {
    if (POSTERIOR_MUSCLES.has(m)) postPrimary += 1;
    if (ANTERIOR_MUSCLES.has(m)) antPrimary += 1;
  }

  if (postPrimary > antPrimary) return 'rear';
  if (antPrimary > postPrimary) return 'front';

  let postSecondary = 0;
  let antSecondary = 0;
  for (const m of secondaryMuscles) {
    if (POSTERIOR_MUSCLES.has(m)) postSecondary += 1;
    if (ANTERIOR_MUSCLES.has(m)) antSecondary += 1;
  }

  return postSecondary > antSecondary ? 'rear' : 'front';
}

// Symmetric bilateral helper: mirrors any pair of paths or renders centerline shapes.
// ViewBox width is 88 -> mirror axis x = 44 (x' = 88 - x).

const FRONT_REGIONS = {
  traps: [
    'M 39.2 19.8 Q 36 22.2 32 23.2 L 34.5 24.4 Q 38 23.5 40.4 21.6 Z',
    'M 48.8 19.8 Q 52 22.2 56 23.2 L 53.5 24.4 Q 50 23.5 47.6 21.6 Z',
  ],
  side_delts: [
    'M 26.2 23.4 C 23.8 24.5 22.5 27.6 22.8 30.8 L 25.4 30.4 C 25.4 27.9 26.2 25.4 28 23.8 Z',
    'M 61.8 23.4 C 64.2 24.5 65.5 27.6 65.2 30.8 L 62.6 30.4 C 62.6 27.9 61.8 25.4 60 23.8 Z',
  ],
  front_delts: [
    'M 27.8 23.6 C 26 25.2 25.2 28 25.4 30.6 L 29.4 30.8 C 30.2 28.4 30.8 26 31.4 24.2 Z',
    'M 60.2 23.6 C 62 25.2 62.8 28 62.6 30.6 L 58.6 30.8 C 57.8 28.4 57.2 26 56.6 24.2 Z',
  ],
  upper_chest: [
    'M 31.6 24.4 Q 37.5 24.6 43.2 25.8 L 43.2 28.8 Q 36.8 28.6 30.8 28.2 Z',
    'M 56.4 24.4 Q 50.5 24.6 44.8 25.8 L 44.8 28.8 Q 51.2 28.6 57.2 28.2 Z',
  ],
  chest: [
    'M 30.8 28.4 Q 36.8 28.8 43.2 29 L 43.2 34.4 C 38.6 35.4 33.4 34.8 31.4 32.8 Z',
    'M 57.2 28.4 Q 51.2 28.8 44.8 29 L 44.8 34.4 C 49.4 35.4 54.6 34.8 56.6 32.8 Z',
  ],
  lats: [
    'M 29.5 32.6 L 31.8 34.2 L 33.4 42.4 L 30.8 40.4 Z',
    'M 58.5 32.6 L 56.2 34.2 L 54.6 42.4 L 57.2 40.4 Z',
  ],
  biceps: [
    'M 24.2 31.2 L 28.1 31.6 L 26 40.2 L 22.2 39.4 Z',
    'M 63.8 31.2 L 59.9 31.6 L 62 40.2 L 65.8 39.4 Z',
  ],
  brachialis: [
    'M 22.3 33.4 L 24.4 33.8 L 22.4 41.4 L 20.4 40.4 Z',
    'M 65.7 33.4 L 63.6 33.8 L 65.6 41.4 L 67.6 40.4 Z',
  ],
  forearms: [
    'M 20.6 41.2 L 24.4 42.2 L 20 53.8 L 16.9 52.8 Z',
    'M 67.4 41.2 L 63.6 42.2 L 68 53.8 L 71.1 52.8 Z',
  ],
  abs: [
    'M 39.6 35.8 L 43.4 35.8 L 43.4 39.6 L 39.8 39.6 Z',
    'M 44.6 35.8 L 48.4 35.8 L 48.2 39.6 L 44.6 39.6 Z',
    'M 39.8 40.6 L 43.4 40.6 L 43.4 44.4 L 40.1 44.4 Z',
    'M 44.6 40.6 L 48.2 40.6 L 47.9 44.4 L 44.6 44.4 Z',
    'M 40.2 45.4 L 43.4 45.4 L 43.4 51.2 L 40.8 50.2 Z',
    'M 44.6 45.4 L 47.8 45.4 L 47.2 50.2 L 44.6 51.2 Z',
  ],
  obliques: [
    'M 33.2 36.2 L 38.4 36.8 L 39.2 49.4 L 34.1 48.2 Z',
    'M 54.8 36.2 L 49.6 36.8 L 48.8 49.4 L 53.9 48.2 Z',
  ],
  abductors: [
    'M 32.3 51.2 L 35.3 52.4 L 34.4 59.8 L 31.6 58.6 Z',
    'M 55.7 51.2 L 52.7 52.4 L 53.6 59.8 L 56.4 58.6 Z',
  ],
  adductors: [
    'M 39.2 57.6 L 42.4 59.4 L 40.5 71.2 L 38.1 70.4 Z',
    'M 48.8 57.6 L 45.6 59.4 L 47.5 71.2 L 49.9 70.4 Z',
  ],
  quads: [
    'M 32.4 58.6 C 35.2 57.4 38.4 58.6 39.2 60.4 L 38.4 74.4 C 36.4 75.4 34 75.2 32.8 73.8 C 31.6 69.2 31.4 63.4 32.4 58.6 Z',
    'M 55.6 58.6 C 52.8 57.4 49.6 58.6 48.8 60.4 L 49.6 74.4 C 51.6 75.4 54 75.2 55.2 73.8 C 56.4 69.2 56.6 63.4 55.6 58.6 Z',
  ],
  tibialis: [
    'M 33.1 78.8 L 36 78.8 L 35.6 93.4 L 33.4 93.2 Z',
    'M 54.9 78.8 L 52 78.8 L 52.4 93.4 L 54.6 93.2 Z',
  ],
  calves: [
    'M 36.2 79.6 L 38.2 80.6 L 37.6 89.2 L 35.8 90 Z',
    'M 51.8 79.6 L 49.8 80.6 L 50.4 89.2 L 52.2 90 Z',
  ],
};

const REAR_REGIONS = {
  traps: [
    'M 40.2 19.6 L 47.8 19.6 L 54.6 24 L 48.2 33.2 L 44 36.2 L 39.8 33.2 L 33.4 24 Z',
  ],
  side_delts: [
    'M 26.2 23.4 C 23.8 24.5 22.5 27.6 22.8 30.8 L 25.1 30.4 C 25.1 27.9 26 25.4 27.6 23.8 Z',
    'M 61.8 23.4 C 64.2 24.5 65.5 27.6 65.2 30.8 L 62.9 30.4 C 62.9 27.9 62 25.4 60.4 23.8 Z',
  ],
  rear_delts: [
    'M 27.6 23.6 C 25.8 25.2 25 27.8 25.2 30.6 L 29.8 30.6 C 30.6 28.4 31.2 26.2 32 24.4 Z',
    'M 60.4 23.6 C 62.2 25.2 63 27.8 62.8 30.6 L 58.2 30.6 C 57.4 28.4 56.8 26.2 56 24.4 Z',
  ],
  upper_back: [
    'M 31.8 25.6 L 39.4 27 L 42.6 34.4 L 31.6 33.8 Z',
    'M 56.2 25.6 L 48.6 27 L 45.4 34.4 L 56.4 33.8 Z',
  ],
  lats: [
    'M 29.8 33.2 L 41.2 35.8 L 40.4 45.4 L 33.6 45.2 Z',
    'M 58.2 33.2 L 46.8 35.8 L 47.6 45.4 L 54.4 45.2 Z',
  ],
  triceps: [
    'M 23.4 31.2 L 27.9 31.8 L 25.6 40.6 L 21.4 39.6 Z',
    'M 64.6 31.2 L 60.1 31.8 L 62.4 40.6 L 66.6 39.6 Z',
  ],
  forearms: [
    'M 20.6 41.2 L 24.4 42.2 L 20 53.8 L 16.9 52.8 Z',
    'M 67.4 41.2 L 63.6 42.2 L 68 53.8 L 71.1 52.8 Z',
  ],
  lower_back: [
    'M 39.4 41.4 L 43.4 41.4 L 43.2 50.6 L 39.8 50.2 Z',
    'M 44.6 41.4 L 48.6 41.4 L 48.2 50.2 L 44.8 50.6 Z',
  ],
  obliques: [
    'M 33.6 45.6 L 38.4 46 L 38.6 51.2 L 33.8 50.6 Z',
    'M 54.4 45.6 L 49.6 46 L 49.4 51.2 L 54.2 50.6 Z',
  ],
  abductors: [
    'M 32.2 51.2 L 35.4 52.4 L 34.4 59.6 L 31.6 58.4 Z',
    'M 55.8 51.2 L 52.6 52.4 L 53.6 59.6 L 56.4 58.4 Z',
  ],
  glutes: [
    'M 33.6 51.6 C 37.2 51 41.6 51.6 43.2 53.2 L 43 60.8 C 40 62.2 35.6 62 33.4 59.8 Z',
    'M 54.4 51.6 C 50.8 51 46.4 51.6 44.8 53.2 L 45 60.8 C 48 62.2 52.4 62 54.6 59.8 Z',
  ],
  hamstrings: [
    'M 33.2 62.2 L 41 62.4 L 39.2 74.6 L 33.2 74.4 Z',
    'M 54.8 62.2 L 47 62.4 L 48.8 74.6 L 54.8 74.4 Z',
  ],
  adductors: [
    'M 40.4 62.4 L 42.4 62.4 L 40.6 71.2 L 39 70.6 Z',
    'M 47.6 62.4 L 45.6 62.4 L 47.4 71.2 L 49 70.6 Z',
  ],
  calves: [
    'M 32.8 78.2 C 35.2 77.2 37.6 77.8 38.4 80.2 C 38.8 84.4 37.8 88.8 36 93.4 L 33.8 93.4 C 32.4 88.8 31.8 83.2 32.8 78.2 Z',
    'M 55.2 78.2 C 52.8 77.2 50.4 77.8 49.6 80.2 C 49.2 84.4 50.2 88.8 52 93.4 L 54.2 93.4 C 55.6 88.8 56.2 83.2 55.2 78.2 Z',
  ],
};

// Athletic silhouette shared by both views (center X = 44)
const BODY_SILHOUETTE_PATH = [
  // Neck & Left shoulder (viewer's left)
  'M 40.2 16.8',
  'L 39.8 20.6',
  'Q 34.5 22.6 27.6 23.2',
  'C 24.2 23.7 22.4 26.6 22.2 30.8',
  // Left outer arm -> hand
  'L 19.6 41.2',
  'L 16.2 53.6',
  'C 15.4 56.2 15.8 58.6 17.2 59.2',
  'C 18.6 59.6 19.8 57.4 20.4 54.6',
  // Left inner arm -> armpit
  'L 24.4 42.4',
  'L 28.8 32.2',
  // Left torso -> hip
  'L 32.4 46.8',
  'C 31.6 50.4 31.2 54.6 31.4 59.4',
  // Left outer leg -> foot
  'L 31.8 71.2',
  'L 32.6 76.4',
  'C 31.4 81.4 31.6 87.2 33.4 94.8',
  'L 32.2 99.6',
  'C 32 101.2 36.2 101.4 36.8 99.6',
  'L 37 94.8',
  // Left inner leg -> crotch
  'C 38.6 88.2 39 81.8 38.6 76.4',
  'L 40.2 71.4',
  'L 42.6 60.4',
  'Q 44 59.2 45.4 60.4',
  // Right inner leg -> foot
  'L 47.8 71.4',
  'L 49.4 76.4',
  'C 49 81.8 49.4 88.2 51 94.8',
  'L 51.2 99.6',
  'C 51.8 101.4 56 101.2 55.8 99.6',
  'L 54.6 94.8',
  // Right outer leg -> hip
  'C 56.4 87.2 56.6 81.4 55.4 76.4',
  'L 56.2 71.2',
  'L 56.6 59.4',
  'C 56.8 54.6 56.4 50.4 55.6 46.8',
  // Right torso -> armpit
  'L 59.2 32.2',
  // Right inner arm -> hand
  'L 63.6 42.4',
  'L 67.6 54.6',
  'C 68.2 57.4 69.4 59.6 70.8 59.2',
  'C 72.2 58.6 72.6 56.2 71.8 53.6',
  // Right outer arm -> shoulder -> neck
  'L 68.4 41.2',
  'L 65.8 30.8',
  'C 65.6 26.6 63.8 23.7 60.4 23.2',
  'Q 53.5 22.6 48.2 20.6',
  'L 47.8 16.8',
  'Z',
].join(' ');

function renderMusclePaths(muscleIds, regionMap, fillVar, opacity, filterAttr = '') {
  const paths = [];
  for (const id of muscleIds) {
    const shapes = regionMap[id];
    if (!shapes) continue;
    for (const d of shapes) {
      paths.push(
        `<path d="${d}" fill="${fillVar}" fill-opacity="${opacity}" stroke="${fillVar}" stroke-width="0.35" stroke-linejoin="round"${filterAttr} data-muscle="${id}" />`
      );
    }
  }
  return paths.join('');
}

/**
 * Renders a refined 2D anatomical muscle thumbnail SVG (viewBox="0 0 88 104").
 * Automatically switches between front and rear views based on target muscles.
 */
export function renderMuscleThumbnailSVG(primaryMuscles = [], secondaryMuscles = []) {
  const primary = Array.isArray(primaryMuscles) ? primaryMuscles : [];
  const secondary = Array.isArray(secondaryMuscles) ? secondaryMuscles : [];

  const view = getMuscleView(primary, secondary);
  const regions = view === 'rear' ? REAR_REGIONS : FRONT_REGIONS;

  const primarySet = new Set(primary);
  const secondaryFiltered = secondary.filter((m) => !primarySet.has(m));

  svgCounter += 1;
  const glowId = `mm-glow-${svgCounter}`;

  const secondaryMarkup = renderMusclePaths(
    secondaryFiltered,
    regions,
    'var(--muscle-secondary)',
    '0.68'
  );

  const primaryMarkup = renderMusclePaths(
    primary,
    regions,
    'var(--muscle-primary)',
    '0.95',
    ` filter="url(#${glowId})"`
  );

  // Subtle anatomical centerline contour (sternum/linea alba or spine) for visual polish
  const centerContour =
    view === 'rear'
      ? '<path d="M 44 21.5 L 44 51.5" stroke="var(--body-stroke)" stroke-width="0.6" stroke-opacity="0.45" stroke-linecap="round" />'
      : '<path d="M 44 25 L 44 51.5 M 33 35 Q 44 36.2 55 35" stroke="var(--body-stroke)" stroke-width="0.55" stroke-opacity="0.38" fill="none" stroke-linecap="round" />';

  return `<svg class="muscle-mini-map" viewBox="0 0 88 104" width="88" height="104" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${
    view === 'rear' ? 'מפת שרירים אחורית' : 'מפת שרירים קדמית'
  }" data-view="${view}">
  <defs>
    <filter id="${glowId}" x="-28%" y="-28%" width="156%" height="156%">
      <feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
  <g class="mm-silhouette">
    <ellipse cx="44" cy="10.2" rx="5.8" ry="6.8" fill="var(--body-base)" stroke="var(--body-stroke)" stroke-width="0.95" />
    <path d="${BODY_SILHOUETTE_PATH}" fill="var(--body-base)" stroke="var(--body-stroke)" stroke-width="0.95" stroke-linejoin="round" />
    ${centerContour}
  </g>
  <g class="mm-secondary">${secondaryMarkup}</g>
  <g class="mm-primary">${primaryMarkup}</g>
</svg>`;
}
