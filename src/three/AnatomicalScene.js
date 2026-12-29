import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  EXERCISE_ANIMATIONS,
  RIG_DIMS,
  resetRigAndProps,
  smoothstep,
} from './exerciseAnimations.js?v=12';

export const ALL_MUSCLE_IDS = [
  'upper_chest',
  'chest',
  'front_delts',
  'side_delts',
  'rear_delts',
  'biceps',
  'brachialis',
  'triceps',
  'forearms',
  'lats',
  'upper_back',
  'traps',
  'lower_back',
  'abs',
  'obliques',
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'abductors',
  'calves',
  'tibialis',
];

/**
 * Unilateral left-side demonstrated exercises:
 * Only `'left'` and `'center'` muscles illuminate in red/coral while the stabilizing
 * right limb remains sleek neutral satin-clay.
 */
const UNILATERAL_LEFT_ANIMS = new Set([
  'lateral_raise_single',
  'overhead_triceps_single',
  'supported_db_row',
  'step_down',
  'long_lever_bridge',
  'hip_abduction',
  'balance_reach',
]);

const THEME_PALETTES = {
  dark: {
    bodyColor: 0xd8dee7,
    jointColor: 0xd4dbe5,
    muscleInactive: 0xc2c9d5,
    // Deep rich striated anatomical crimson & softer coral (zero neon orange!)
    musclePrimary: 0xd9221e,
    musclePrimaryEmissive: 0x7f0c08,
    muscleSecondary: 0xe86a5e,
    muscleSecondaryEmissive: 0x4c1410,
    floorColor: 0x141a24,
    floorOpacity: 0.56,
    floorRingColor: 0x334155,
    propDark: 0x1e2532,
    propMetal: 0x8b98aa,
    propPad: 0x181f2a,
    propWood: 0x5c4635,
    propBand: 0x14b8a6,
    matColor: 0x192536,
    wallColor: 0x232b38,
    wallFrameColor: 0x181f2a,
    wallOpacity: 0.90,
    envIntensity: 0.55,
    hemiSky: 0xdbe8fc,
    hemiGround: 0x171d29,
    hemiIntensity: 0.62,
    keyColor: 0xfff5e8,
    keyIntensity: 1.55,
    rimColor: 0x7dd3fc,
    rimIntensity: 0.95,
    fillColor: 0xc4d0e0,
    fillIntensity: 0.42,
  },
  light: {
    bodyColor: 0xd9d4cb,
    jointColor: 0xd5d0c7,
    muscleInactive: 0xc5bfb5,
    musclePrimary: 0xd9221e,
    musclePrimaryEmissive: 0x7f0c08,
    muscleSecondary: 0xe86a5e,
    muscleSecondaryEmissive: 0x4c1410,
    floorColor: 0xe6e0d4,
    floorOpacity: 0.64,
    floorRingColor: 0xc2b9aa,
    propDark: 0x2f3846,
    propMetal: 0x9aa4b2,
    propPad: 0x26303e,
    propWood: 0x8b6b4d,
    propBand: 0x0d9488,
    matColor: 0x1c4b5a,
    wallColor: 0xded7c9,
    wallFrameColor: 0xbcb4a5,
    wallOpacity: 0.90,
    envIntensity: 0.75,
    hemiSky: 0xffffff,
    hemiGround: 0xd2c9b8,
    hemiIntensity: 0.78,
    keyColor: 0xfffaf0,
    keyIntensity: 1.48,
    rimColor: 0xfff0d6,
    rimIntensity: 0.68,
    fillColor: 0xe2e8f0,
    fillIntensity: 0.48,
  },
};

/* ============================================================================
   PROCEDURAL STUDIO CANVAS TEXTURES (Zero external assets, instant GPU upload)
   ============================================================================ */

function hash2D(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * High-res 512x512 procedural anatomical muscle-fiber striation bump & roughness maps.
 * Longitudinal myofibril bundles run along the V axis (origin -> insertion) so active
 * crimson muscles show authentic Visible Body / Cycles striations under studio rim light.
 */
function createMuscleFiberTexture() {
  const size = 512;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');
  const bImg = bCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const bData = bImg.data;
  const rData = rImg.data;
  const TWO_PI = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const poleFade = Math.sin(Math.PI * v);
    const fiberStrength = 0.30 + 0.70 * Math.pow(poleFade, 0.50);

    for (let x = 0; x < size; x++) {
      const u = x / size;

      const warp =
        0.011 * Math.sin(v * TWO_PI * 2.0 + u * TWO_PI * 3.0) +
        0.006 * Math.sin(v * TWO_PI * 5.0 - u * TWO_PI * 7.0);
      const uw = u + warp;

      const coarseBundle = Math.sin(uw * TWO_PI * 16.0);
      const midFascicle = Math.sin(uw * TWO_PI * 44.0 + 0.7 * Math.sin(v * TWO_PI * 3.0));
      const fineFiber = Math.sin(uw * TWO_PI * 102.0 + 0.4 * Math.cos(v * TWO_PI * 6.0));
      const septa = Math.pow(Math.abs(Math.sin(uw * TWO_PI * 8.0)), 0.42) * 2.0 - 1.0;
      const microGrain = (hash2D(x * 0.75, y * 0.35) - 0.5) * 0.14;

      const combined =
        (0.34 * septa + 0.30 * coarseBundle + 0.22 * midFascicle + 0.14 * fineFiber) *
          fiberStrength +
        microGrain;

      const bumpVal = Math.max(0, Math.min(255, Math.round(128 + combined * 116)));
      // Raised myofibrils = tight satin sheen; inter-fascicle grooves = deeper matte shadow
      const roughVal = Math.max(54, Math.min(230, Math.round(140 - combined * 58)));

      const idx = (y * size + x) * 4;
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.2, 1.0);
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.2, 1.0);
  roughnessMap.anisotropy = 4;

  return { bumpMap, roughnessMap };
}

/**
 * Subtle 512x512 sculpted matte satin-clay micro-grain texture for the neutral mannequin body.
 */
function createClayMicroGrainTexture() {
  const size = 512;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');
  const bImg = bCtx.createImageData(size, size);

  const rData = rImg.data;
  const bData = bImg.data;
  const TWO_PI = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro =
        0.5 * Math.sin(u * TWO_PI * 4.0) * Math.cos(v * TWO_PI * 4.0) +
        0.3 * Math.sin((u + v) * TWO_PI * 9.0);
      const grain = (hash2D(x, y) - 0.5) * 0.85 + (hash2D(x * 0.5, y * 0.5) - 0.5) * 0.45;

      const roughVal = Math.max(122, Math.min(180, Math.round(150 + macro * 9 + grain * 16)));
      const bumpVal = Math.max(102, Math.min(154, Math.round(128 + macro * 5 + grain * 14)));

      const idx = (y * size + x) * 4;
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;

      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3.0, 3.0);
  roughnessMap.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3.0, 3.0);
  bumpMap.anisotropy = 4;

  return { roughnessMap, bumpMap };
}

/**
 * Crisp 256x256 diamond knurl bump texture for metallic pull-up/dip/dumbbell bars & step grip top.
 */
function createKnurlTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const TWO_PI = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const d1 = Math.sin((u + v) * TWO_PI * 24.0);
      const d2 = Math.sin((u - v) * TWO_PI * 24.0);
      const val = Math.max(0, Math.min(255, Math.round(128 + d1 * d2 * 96)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.anisotropy = 4;
  return tex;
}

/* ============================================================================
   ANATOMICAL SCULPTING GEOMETRY BUILDERS
   ============================================================================ */

/**
 * Lofted organic anatomical cross-section mesh oriented along Y (rings ordered bottom -> top).
 * Supports smooth anatomical contours: anterior chest fullness, gluteal fullness,
 * vertebral spine furrow, linea alba midline, superellipse athletic ribcage, guaranteed outward normals.
 */
function createAnatomicalSectionGeo(rings, radialSegs = 32) {
  const numRings = rings.length;
  const stride = radialSegs + 1;
  const positions = new Float32Array(numRings * stride * 3);
  const uvs = new Float32Array(numRings * stride * 2);
  const indices = [];

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const y = ring.y;
    const rx = Math.max(0.001, ring.rx);
    const rz = Math.max(0.001, ring.rz);
    const zOff = ring.zOffset || 0;
    const frontFlat = ring.frontFlat || 0;
    const backGroove = ring.backGroove || 0;
    const frontGroove = ring.frontGroove || 0;
    const squareness = ring.squareness || 0;
    const taperBack = ring.taperBack || 0;
    const pecShelf = ring.pecShelf || 0;
    const gluteCurve = ring.gluteCurve || 0;
    const vCoord = r / Math.max(1, numRings - 1);

    for (let s = 0; s <= radialSegs; s++) {
      const uCoord = s / radialSegs;
      const theta = uCoord * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let sx = sinT;
      let cz = cosT;
      if (squareness !== 0) {
        const exp = 1 - squareness * 0.28;
        sx = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);
        cz = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp);
      }

      const backWidthFactor = cz < 0 ? 1 - taperBack * Math.abs(cz) : 1;
      let x = rx * sx * backWidthFactor;
      let z = rz * cz;

      if (frontFlat > 0 && cosT > 0) {
        z *= 1 - frontFlat * Math.pow(cosT, 3.0);
      }
      // Subtle bilateral pectoral athletic contour built smoothly into base chest
      if (pecShelf > 0 && cosT > 0.15) {
        const sidePeak = Math.sin(Math.min(Math.PI, Math.abs(sinT) * 2.1));
        z += pecShelf * Math.pow(cosT, 1.5) * Math.pow(Math.max(0, sidePeak), 1.4);
      }
      // Subtle bilateral gluteal fullness built smoothly into base pelvis
      if (gluteCurve > 0 && cosT < -0.15) {
        const sidePeak = Math.sin(Math.min(Math.PI, Math.abs(sinT) * 2.15));
        z -= gluteCurve * Math.pow(-cosT, 1.4) * Math.pow(Math.max(0, sidePeak), 1.3);
      }
      // Vertebral spine / gluteal midline furrow down center-back (cosT -> -1)
      if (backGroove > 0 && cosT < 0) {
        const grooveMask = Math.pow(Math.max(0, -cosT), 8.0);
        z += backGroove * grooveMask;
      }
      // Subtle sternum / linea alba midline contour down center-front (cosT -> +1)
      if (frontGroove > 0 && cosT > 0) {
        const frontMask = Math.pow(Math.max(0, cosT), 10.0);
        z -= frontGroove * frontMask;
      }

      z += zOff;

      const vi = r * stride + s;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;

      uvs[vi * 2] = uCoord;
      uvs[vi * 2 + 1] = vCoord;
    }
  }

  for (let r = 0; r < numRings - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * stride + s;
      const b = r * stride + (s + 1);
      const c = (r + 1) * stride + s;
      const d = (r + 1) * stride + (s + 1);
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Unified, classical museum artist-mannequin sculpted head geometry.
 * Smooth oval cranium tapering gracefully to a clean athletic jawline & chin, with a
 * subtle integrated facial plane & smooth nose ridge baked directly into the mesh
 * (zero protruding cheek balls or blocky T-bar brow/nose primitives!).
 */
function createSculptedHeadGeo() {
  const rings = [
    { y: 0.008, rx: 0.010, rz: 0.012, zOff: 0.036, jawTaper: 0.20 },
    { y: 0.018, rx: 0.032, rz: 0.040, zOff: 0.028, jawTaper: 0.24 },
    { y: 0.036, rx: 0.050, rz: 0.058, zOff: 0.019, jawTaper: 0.22 },
    { y: 0.058, rx: 0.063, rz: 0.072, zOff: 0.011, jawTaper: 0.16 },
    { y: 0.082, rx: 0.070, rz: 0.081, zOff: 0.005, jawTaper: 0.08 },
    { y: 0.106, rx: 0.073, rz: 0.088, zOff: 0.001, jawTaper: 0.03 },
    { y: 0.130, rx: 0.075, rz: 0.092, zOff: -0.002, jawTaper: 0.00 },
    { y: 0.156, rx: 0.076, rz: 0.095, zOff: -0.005, jawTaper: 0.00 },
    { y: 0.180, rx: 0.071, rz: 0.089, zOff: -0.007, jawTaper: 0.00 },
    { y: 0.200, rx: 0.057, rz: 0.072, zOff: -0.008, jawTaper: 0.00 },
    { y: 0.214, rx: 0.034, rz: 0.043, zOff: -0.008, jawTaper: 0.00 },
    { y: 0.222, rx: 0.004, rz: 0.005, zOff: -0.007, jawTaper: 0.00 },
  ];

  const radialSegs = 40;
  const numRings = rings.length;
  const stride = radialSegs + 1;
  const positions = new Float32Array(numRings * stride * 3);
  const uvs = new Float32Array(numRings * stride * 2);
  const indices = [];

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const { y, rx, rz, zOff, jawTaper } = ring;
    const vCoord = r / (numRings - 1);

    for (let s = 0; s <= radialSegs; s++) {
      const uCoord = s / radialSegs;
      const theta = uCoord * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Clean oval cranium with gentle jaw narrowing posteriorly
      const backNarrow = cosT < 0 ? 1 - jawTaper * Math.abs(cosT) : 1;
      let x = rx * sinT * backNarrow;
      let z = rz * cosT;

      // Subtle classical mannequin facial plane flattening on anterior mid-face
      if (cosT > 0 && y > 0.04 && y < 0.15) {
        const faceHeightMask = Math.sin(((y - 0.04) / 0.11) * Math.PI);
        z -= 0.005 * faceHeightMask * Math.pow(cosT, 2.5);
      }

      // Smoothly integrated minimalist artist-mannequin nose ridge (zero bolted-on blocks!)
      if (cosT > 0.35 && y >= 0.070 && y <= 0.136) {
        const lateralMask = Math.exp(-Math.pow(sinT / 0.145, 2));
        // Gentle ramp peaking near nasal tip (y = 0.088), tapering smoothly to brow bridge
        const dy = (y - 0.089) / (y < 0.089 ? 0.014 : 0.036);
        const verticalMask = Math.exp(-dy * dy);
        z += 0.0115 * lateralMask * verticalMask;
      }

      // Ultra-subtle supraorbital brow plane & smooth chin contour (orientation cue only)
      if (cosT > 0.25) {
        const browLateral = Math.exp(-Math.pow(sinT / 0.56, 2));
        const browMask = Math.exp(-Math.pow((y - 0.132) / 0.014, 2));
        const orbitMask = Math.exp(-Math.pow((y - 0.114) / 0.013, 2));
        z += 0.0028 * browLateral * browMask;
        z -= 0.0022 * browLateral * orbitMask;

        const chinMask = Math.exp(-Math.pow((y - 0.024) / 0.015, 2));
        const chinLateral = Math.exp(-Math.pow(sinT / 0.34, 2));
        z += 0.0038 * chinMask * chinLateral;
      }

      z += zOff;

      const vi = r * stride + s;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;

      uvs[vi * 2] = uCoord;
      uvs[vi * 2 + 1] = vCoord;
    }
  }

  for (let r = 0; r < numRings - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * stride + s;
      const b = r * stride + (s + 1);
      const c = (r + 1) * stride + s;
      const d = (r + 1) * stride + (s + 1);
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Continuous sculpted rectus abdominis sheet (zero separated Michelin bubbles!).
 * Smoothly wraps around the anterior abdominal wall with crisp midline linea alba
 * and subtle horizontal tendinous inscriptions baked into a single sleek anatomical sheet.
 */
function createRectusAbdominisGeo({
  halfWidth = 0.068,
  height = 0.132,
  thickness = 0.012,
  taperTop = 0.96,
  taperBot = 0.86,
  curveWrap = 0.014,
  tendonGrooves = [0.0],
} = {}) {
  const geo = new THREE.SphereGeometry(1, 28, 22);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);

    const taper =
      ny > 0
        ? 1 - (1 - taperTop) * ny * ny
        : 1 - (1 - taperBot) * ny * ny;

    // Soft rectangular-athletic horizontal silhouette
    const sx = Math.sign(nx) * Math.pow(Math.abs(nx), 0.78);
    const sy = Math.sign(ny) * Math.pow(Math.abs(ny), 0.86);

    let x = sx * halfWidth * taper;
    let y = sy * (height * 0.5);

    // Flatten back flush into torso; sculpt smooth anterior anatomical grooves
    let zLocal = nz < 0 ? nz * thickness * 0.25 : Math.pow(nz, 0.75) * thickness;

    if (nz > 0) {
      // Midline linea alba indentation
      const midlineGroove = Math.exp(-Math.pow(nx / 0.14, 2));
      zLocal *= 1 - 0.52 * midlineGroove;

      // Subtle horizontal tendinous inscription creases (continuous athletic 6-pack!)
      for (let g = 0; g < tendonGrooves.length; g++) {
        const gy = tendonGrooves[g];
        const crease = Math.exp(-Math.pow((ny - gy) / 0.11, 2));
        zLocal *= 1 - 0.34 * crease;
      }
    }

    // Wrap smoothly around curved anterior abdominal wall
    const z = zLocal - curveWrap * (sx * sx);
    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a sculpted, flush-fitting anatomical muscle belly/sheet with organic tendon tapers,
 * curved ribcage/limb wrapping, deep-face flattening, peak belly shift, and fan skewing.
 */
function createSculptedMuscleGeo({
  rx = 0.04,
  ry = 0.09,
  rz = 0.03,
  taperTop = 0.72,
  taperBot = 0.65,
  peakY = 0.0,
  flattenBack = 0.52,
  flattenFront = 0.0,
  flattenNegX = 0.0,
  flattenPosX = 0.0,
  curveZ = 0.0,
  curveX = 0.0,
  wrapZByX = 0.0,
  skewX = 0.0,
  skewZ = 0.0,
  squareness = 0.0,
  widthSegs = 24,
  heightSegs = 20,
} = {}) {
  const geo = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let nx = pos.getX(i);
    let ny = pos.getY(i);
    let nz = pos.getZ(i);

    let sy = ny;
    if (peakY !== 0) {
      sy = ny + peakY * (1 - ny * ny) * 0.55;
      sy = Math.max(-1, Math.min(1, sy));
    }

    const taper =
      sy > 0
        ? 1 - (1 - taperTop) * Math.pow(sy, 1.85)
        : 1 - (1 - taperBot) * Math.pow(-sy, 1.85);

    if (squareness > 0) {
      const e = 1 - squareness * 0.28;
      nx = Math.sign(nx) * Math.pow(Math.abs(nx), e);
      nz = Math.sign(nz) * Math.pow(Math.abs(nz), e);
    }

    if (flattenBack > 0 && nz < 0) nz *= 1 - flattenBack;
    if (flattenFront > 0 && nz > 0) nz *= 1 - flattenFront;
    if (flattenNegX > 0 && nx < 0) nx *= 1 - flattenNegX;
    if (flattenPosX > 0 && nx > 0) nx *= 1 - flattenPosX;

    let x = nx * rx * taper;
    let y = sy * ry;
    let z = nz * rz * taper;

    x += skewX * sy;
    z += skewZ * sy;

    z += curveZ * (sy * sy) + wrapZByX * (nx * nx);
    x += curveX * (sy * sy);

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Mirror an asymmetrical geometry cleanly across X while preserving outward triangle winding.
 */
function mirrorGeometryX(srcGeo) {
  const geo = srcGeo.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  const idx = geo.getIndex();
  if (idx) {
    const arr = idx.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    idx.needsUpdate = true;
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export class AnatomicalViewer {
  constructor(containerEl, { theme = 'dark', onPhaseChange = null } = {}) {
    if (!containerEl) {
      throw new Error('AnatomicalViewer requires a valid containerEl');
    }

    this.container = containerEl;
    this.theme = theme === 'light' ? 'light' : 'dark';
    this.onPhaseChange = typeof onPhaseChange === 'function' ? onPhaseChange : null;

    this.speedMultiplier = 1.0;
    this.elapsed = 0;
    this.lastFrameTime = 0;
    this.rafId = null;
    this._resizeRafId = null;
    this.isDestroyed = false;

    // Exercise state
    this.currentAnimId = 'decline_pushup';
    this.primarySet = new Set();
    this.secondarySet = new Set();
    this.tempo = { down: 2.5, hold: 0.5, up: 1.5 };
    this.isIsometric = false;
    this.lastPhaseLabel = '';

    // Smooth camera & portrait/square auto-framing state
    this.baseCamPos = new THREE.Vector3(2.1, 1.15, 1.6);
    this.baseCamLook = new THREE.Vector3(0, 0.65, 0);
    this.defaultCamPos = this.baseCamPos.clone();
    this.defaultCamLook = this.baseCamLook.clone();
    this.targetCamPos = this.baseCamPos.clone();
    this.targetCamLook = this.baseCamLook.clone();
    this.isTransitioningCam = false;
    this._hasInitializedCam = false;
    this._lastAspectBoost = 1.0;

    // Procedural texture & muscle mesh tracking
    this._proceduralTextures = [];
    this.muscleMeshes = [];
    this._handPoseSetThisFrame = { left: false, right: false };

    // 3D Muscle Rank Showcase mode state + raycaster
    this.rankMode = false;
    this.rankMap = null;
    this.selectedRankMuscleId = null;
    this.onRankMuscleSelect = null;
    this.rankCameraSide = 'front';
    this._raycaster = new THREE.Raycaster();
    this._pointerNdc = new THREE.Vector2();
    this._pointerDownPos = { x: 0, y: 0 };
    this._onPointerDown = null;
    this._onPointerUp = null;
    this._onPointerMove = null;

    // Build Studio PBR Three.js Core
    this._initRendererAndScene();
    this._initLights();
    this._initMaterials();
    this._buildStudioProps();
    this._buildMannequinRig();
    this._initControls();

    // Debounced rAF ResizeObserver (zero "ResizeObserver loop completed with undelivered notifications")
    this._resizeObserver = new ResizeObserver(() => {
      if (this.isDestroyed || this._resizeRafId !== null) return;
      this._resizeRafId = requestAnimationFrame(() => {
        this._resizeRafId = null;
        if (!this.isDestroyed) {
          this.resize();
        }
      });
    });
    this._resizeObserver.observe(this.container);
    this.resize();

    // Apply initial theme & default exercise
    this.setTheme(this.theme);
    this.setExercise({
      animId: 'decline_pushup',
      primaryMuscles: ['upper_chest', 'chest'],
      secondaryMuscles: ['front_delts', 'triceps'],
    });

    this.lastFrameTime = performance.now();
    this._animate = this._animate.bind(this);
    this.rafId = requestAnimationFrame(this._animate);
  }

  _initRendererAndScene() {
    this.scene = new THREE.Scene();

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.08, 30);
    this.camera.position.set(2.1, 1.2, 1.9);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    // Studio IBL via RoomEnvironment + PMREMGenerator
    this._pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this._pmremGenerator.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this._envRT = this._pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this._envRT.texture;
    this.scene.environmentIntensity = THEME_PALETTES[this.theme].envIntensity;
    roomEnv.dispose();

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
  }

  _initLights() {
    const p = THEME_PALETTES[this.theme];

    this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    this.hemiLight.position.set(0, 4.5, 0);
    this.scene.add(this.hemiLight);

    // High-resolution 2048x2048 soft studio key light
    this.keyLight = new THREE.DirectionalLight(p.keyColor, p.keyIntensity);
    this.keyLight.position.set(2.8, 4.9, 3.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 12;
    const d = 2.25;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.014;
    this.keyLight.shadow.radius = 2.6;
    this.scene.add(this.keyLight);

    // Sculpting rim light from rear-left
    this.rimLight = new THREE.DirectionalLight(p.rimColor, p.rimIntensity);
    this.rimLight.position.set(-2.6, 2.9, -2.6);
    this.scene.add(this.rimLight);

    // Soft studio fill from front-left low
    this.fillLight = new THREE.DirectionalLight(p.fillColor, p.fillIntensity);
    this.fillLight.position.set(-2.4, 1.35, 2.3);
    this.scene.add(this.fillLight);
  }

  _initMaterials() {
    const p = THEME_PALETTES[this.theme];

    const muscleTex = createMuscleFiberTexture();
    const clayTex = createClayMicroGrainTexture();
    const knurlTex = createKnurlTexture();
    this._proceduralTextures.push(
      muscleTex.bumpMap,
      muscleTex.roughnessMap,
      clayTex.roughnessMap,
      clayTex.bumpMap,
      knurlTex
    );

    // Unified Museum Satin-Clay Body Material
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: p.bodyColor,
      roughness: 0.70,
      roughnessMap: clayTex.roughnessMap,
      bumpMap: clayTex.bumpMap,
      bumpScale: 0.0020,
      metalness: 0.03,
    });

    // Seamless matching satin-clay joint material (zero doll-ball contrast!)
    this.jointMat = new THREE.MeshStandardMaterial({
      color: p.jointColor,
      roughness: 0.71,
      roughnessMap: clayTex.roughnessMap,
      bumpMap: clayTex.bumpMap,
      bumpScale: 0.0018,
      metalness: 0.03,
    });

    // Individual striated anatomical material for each of the 22 muscle groups
    this.muscleMaterials = {};
    for (const id of ALL_MUSCLE_IDS) {
      this.muscleMaterials[id] = new THREE.MeshStandardMaterial({
        color: p.musclePrimary,
        roughness: 0.44,
        roughnessMap: muscleTex.roughnessMap,
        bumpMap: muscleTex.bumpMap,
        bumpScale: 0.022,
        metalness: 0.04,
        emissive: 0x000000,
        emissiveIntensity: 0,
      });
    }

    // Studio & High-Grade PBR Prop Materials
    this.floorMat = new THREE.MeshStandardMaterial({
      color: p.floorColor,
      roughness: 0.86,
      metalness: 0.04,
      transparent: true,
      opacity: p.floorOpacity,
    });
    this.floorRingMat = new THREE.MeshBasicMaterial({
      color: p.floorRingColor,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
    });
    this.propDarkMat = new THREE.MeshStandardMaterial({
      color: p.propDark,
      roughness: 0.42,
      metalness: 0.48,
    });
    this.propMetalMat = new THREE.MeshStandardMaterial({
      color: p.propMetal,
      roughness: 0.24,
      metalness: 0.86,
      bumpMap: knurlTex,
      bumpScale: 0.0035,
    });
    this.propChromeMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.16,
      metalness: 0.94,
    });
    this.propPadMat = new THREE.MeshStandardMaterial({
      color: p.propPad,
      roughness: 0.72,
      roughnessMap: clayTex.roughnessMap,
      bumpMap: clayTex.bumpMap,
      bumpScale: 0.003,
      metalness: 0.05,
    });
    this.propRubberTreadMat = new THREE.MeshStandardMaterial({
      color: p.propPad,
      roughness: 0.82,
      bumpMap: knurlTex,
      bumpScale: 0.006,
      metalness: 0.04,
    });
    this.propWoodMat = new THREE.MeshStandardMaterial({
      color: p.propWood,
      roughness: 0.64,
      roughnessMap: clayTex.roughnessMap,
      metalness: 0.04,
    });
    this.propBandMat = new THREE.MeshStandardMaterial({
      color: p.propBand,
      roughness: 0.78,
      roughnessMap: clayTex.roughnessMap,
      bumpMap: clayTex.bumpMap,
      bumpScale: 0.0022,
      metalness: 0.04,
    });
    this.matExerciseMat = new THREE.MeshStandardMaterial({
      color: p.matColor,
      roughness: 0.86,
      bumpMap: clayTex.bumpMap,
      bumpScale: 0.003,
      metalness: 0.03,
    });

    // Solid Architectural Studio Wall Material (opacity 0.90 + warm plaster / matte slate)
    this.wallMat = new THREE.MeshStandardMaterial({
      color: p.wallColor,
      roughness: 0.84,
      roughnessMap: clayTex.roughnessMap,
      bumpMap: clayTex.bumpMap,
      bumpScale: 0.0035,
      metalness: 0.02,
      transparent: true,
      opacity: p.wallOpacity,
      depthWrite: true,
    });
    this.wallFrameMat = new THREE.MeshStandardMaterial({
      color: p.wallFrameColor,
      roughness: 0.56,
      metalness: 0.22,
    });
  }

  _buildStudioProps() {
    this.props = {};

    // 1. Studio Floor Disc + Architectural Rings + Soft Contact Shadow Catcher
    const floorGroup = new THREE.Group();
    const floorDisc = new THREE.Mesh(new THREE.CircleGeometry(3.25, 72), this.floorMat);
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.receiveShadow = true;
    floorGroup.add(floorDisc);

    const shadowCatcher = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 56),
      new THREE.ShadowMaterial({ opacity: 0.26 })
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = 0.001;
    shadowCatcher.receiveShadow = true;
    floorGroup.add(shadowCatcher);
    this._shadowCatcher = shadowCatcher;

    const ringInner = new THREE.Mesh(new THREE.RingGeometry(0.98, 1.0, 64), this.floorRingMat);
    ringInner.rotation.x = -Math.PI / 2;
    ringInner.position.y = 0.002;
    floorGroup.add(ringInner);

    const ringOuter = new THREE.Mesh(new THREE.RingGeometry(1.78, 1.80, 64), this.floorRingMat);
    ringOuter.rotation.x = -Math.PI / 2;
    ringOuter.position.y = 0.002;
    floorGroup.add(ringOuter);

    this.scene.add(floorGroup);
    this.props.floor = floorGroup;

    // 2. Exercise Mat
    const matGroup = new THREE.Group();
    const matCore = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.015, 1.96), this.matExerciseMat);
    matCore.receiveShadow = true;
    matGroup.add(matCore);
    matGroup.position.set(0, 0.008, 0);
    matGroup.visible = false;
    this.scene.add(matGroup);
    this.props.mat = matGroup;

    // 3. Studio Training Bench (native height = 0.44m, pivot at bottom y=0)
    const bench = new THREE.Group();
    const benchH = RIG_DIMS.BENCH_HEIGHT;
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.068, 1.06), this.propPadMat);
    pad.position.set(0, benchH - 0.034, 0);
    pad.castShadow = true;
    pad.receiveShadow = true;
    bench.add(pad);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, 0.90), this.propDarkMat);
    rail.position.set(0, benchH - 0.092, 0);
    rail.castShadow = true;
    bench.add(rail);

    const legGeo = new THREE.BoxGeometry(0.052, benchH - 0.075, 0.052);
    const footBarGeo = new THREE.BoxGeometry(0.42, 0.032, 0.056);
    const rubberCapGeo = new THREE.BoxGeometry(0.056, 0.012, 0.064);
    for (const zOff of [-0.38, 0.38]) {
      const leg = new THREE.Mesh(legGeo, this.propDarkMat);
      leg.position.set(0, (benchH - 0.075) / 2, zOff);
      leg.castShadow = true;
      bench.add(leg);

      const footBar = new THREE.Mesh(footBarGeo, this.propDarkMat);
      footBar.position.set(0, 0.022, zOff);
      footBar.castShadow = true;
      bench.add(footBar);

      for (const sx of [-1, 1]) {
        const cap = new THREE.Mesh(rubberCapGeo, this.propPadMat);
        cap.position.set(sx * 0.185, 0.006, zOff);
        bench.add(cap);
      }
    }
    bench.visible = false;
    this.scene.add(bench);
    this.props.bench = bench;

    // 4. High Pull-Up Bar (bar at y = 2.22)
    const pullupBar = new THREE.Group();
    const highY = RIG_DIMS.BAR_HIGH_Y;
    const crossbar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.019, 1.46, 22),
      this.propMetalMat
    );
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0, highY, 0);
    crossbar.castShadow = true;
    pullupBar.add(crossbar);

    const barCollarGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.036, 18);
    const uprightGeo = new THREE.CylinderGeometry(0.027, 0.029, highY + 0.04, 18);
    const baseGeo = new THREE.BoxGeometry(0.064, 0.036, 0.88);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(uprightGeo, this.propDarkMat);
      post.position.set(side * 0.72, (highY + 0.04) / 2, 0);
      post.castShadow = true;
      pullupBar.add(post);

      const collar = new THREE.Mesh(barCollarGeo, this.propChromeMat);
      collar.rotation.z = Math.PI / 2;
      collar.position.set(side * 0.69, highY, 0);
      pullupBar.add(collar);

      const base = new THREE.Mesh(baseGeo, this.propDarkMat);
      base.position.set(side * 0.72, 0.018, 0);
      base.castShadow = true;
      pullupBar.add(base);
    }
    pullupBar.visible = false;
    this.scene.add(pullupBar);
    this.props.pullupBar = pullupBar;

    // 5. Low Bar (waist-height horizontal bar at y = 0.92 for Inverted Rows)
    const lowBar = new THREE.Group();
    const lowY = RIG_DIMS.BAR_LOW_Y;
    const lowCross = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.019, 1.38, 22),
      this.propMetalMat
    );
    lowCross.rotation.z = Math.PI / 2;
    lowCross.position.set(0, lowY, 0);
    lowCross.castShadow = true;
    lowBar.add(lowCross);

    const lowPostGeo = new THREE.CylinderGeometry(0.025, 0.027, lowY + 0.03, 18);
    const lowBaseGeo = new THREE.BoxGeometry(0.06, 0.036, 0.68);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(lowPostGeo, this.propDarkMat);
      post.position.set(side * 0.68, (lowY + 0.03) / 2, 0);
      post.castShadow = true;
      lowBar.add(post);

      const collar = new THREE.Mesh(barCollarGeo, this.propChromeMat);
      collar.rotation.z = Math.PI / 2;
      collar.position.set(side * 0.65, lowY, 0);
      lowBar.add(collar);

      const base = new THREE.Mesh(lowBaseGeo, this.propDarkMat);
      base.position.set(side * 0.68, 0.018, 0);
      base.castShadow = true;
      lowBar.add(base);
    }
    lowBar.visible = false;
    this.scene.add(lowBar);
    this.props.lowBar = lowBar;

    // 6. Parallel Dip Bars (parallel handles at x = ±0.29, y = 1.22)
    const dipBars = new THREE.Group();
    const dipY = RIG_DIMS.DIP_BAR_Y;
    const dipX = RIG_DIMS.DIP_BAR_X;
    const dipHandleGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.78, 20);
    const dipCapGeo = new THREE.SphereGeometry(0.021, 14, 10);
    const dipPostGeo = new THREE.CylinderGeometry(0.024, 0.026, dipY, 16);
    const dipBaseGeo = new THREE.BoxGeometry(0.068, 0.034, 0.92);

    for (const side of [-1, 1]) {
      const x = side * dipX;
      const handle = new THREE.Mesh(dipHandleGeo, this.propMetalMat);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(x, dipY, 0.05);
      handle.castShadow = true;
      dipBars.add(handle);

      for (const zCap of [-0.34, 0.44]) {
        const cap = new THREE.Mesh(dipCapGeo, this.propChromeMat);
        cap.position.set(x, dipY, zCap);
        dipBars.add(cap);
      }

      for (const zOff of [-0.30, 0.40]) {
        const post = new THREE.Mesh(dipPostGeo, this.propDarkMat);
        post.position.set(x, dipY / 2, zOff);
        post.castShadow = true;
        dipBars.add(post);
      }
      const base = new THREE.Mesh(dipBaseGeo, this.propDarkMat);
      base.position.set(x, 0.017, 0.05);
      base.castShadow = true;
      dipBars.add(base);
    }
    const dipStab = new THREE.Mesh(new THREE.BoxGeometry(dipX * 2, 0.034, 0.048), this.propDarkMat);
    dipStab.position.set(0, 0.018, -0.30);
    dipBars.add(dipStab);

    dipBars.visible = false;
    this.scene.add(dipBars);
    this.props.dipBars = dipBars;

    // 7. Solid Architectural Studio Wall (front face flush at z = RIG_DIMS.WALL_FRONT_Z = -0.40)
    const wallGroup = new THREE.Group();
    const wallW = 2.04;
    const wallH = 2.22;
    const wallD = 0.08;

    const wallPanel = new THREE.Mesh(new THREE.BoxGeometry(wallW, wallH, wallD), this.wallMat);
    wallPanel.position.set(0, wallH / 2, 0);
    wallPanel.castShadow = true;
    wallPanel.receiveShadow = true;
    wallGroup.add(wallPanel);

    // Subtle vertical architectural pilasters & top cornice framing the wall cleanly
    const pilasterGeo = new THREE.BoxGeometry(0.052, wallH + 0.02, wallD + 0.022);
    for (const sx of [-1, 1]) {
      const pilaster = new THREE.Mesh(pilasterGeo, this.wallFrameMat);
      pilaster.position.set(sx * (wallW / 2 + 0.02), (wallH + 0.02) / 2, 0);
      pilaster.castShadow = true;
      pilaster.receiveShadow = true;
      wallGroup.add(pilaster);
    }

    const topCornice = new THREE.Mesh(
      new THREE.BoxGeometry(wallW + 0.12, 0.045, wallD + 0.026),
      this.wallFrameMat
    );
    topCornice.position.set(0, wallH + 0.022, 0);
    topCornice.castShadow = true;
    wallGroup.add(topCornice);

    const wallBaseboard = new THREE.Mesh(
      new THREE.BoxGeometry(wallW + 0.10, 0.055, wallD + 0.018),
      this.wallFrameMat
    );
    wallBaseboard.position.set(0, 0.0275, 0);
    wallBaseboard.receiveShadow = true;
    wallGroup.add(wallBaseboard);

    wallGroup.position.set(0, 0, RIG_DIMS.WALL_FRONT_Z - wallD / 2);
    wallGroup.visible = false;
    this.scene.add(wallGroup);
    this.props.wall = wallGroup;

    // 8. Architectural Doorway Frame Post (default x = -0.52, inner grip rail at x = -0.474)
    const doorPost = new THREE.Group();
    const postH = 2.16;
    const jambBody = new THREE.Mesh(new THREE.BoxGeometry(0.082, postH, 0.115), this.propDarkMat);
    jambBody.position.set(0, postH / 2, 0);
    jambBody.castShadow = true;
    jambBody.receiveShadow = true;
    doorPost.add(jambBody);

    const jambTrim = new THREE.Mesh(new THREE.BoxGeometry(0.016, postH, 0.132), this.propPadMat);
    jambTrim.position.set(-0.044, postH / 2, 0);
    doorPost.add(jambTrim);

    const gripRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 1.10, 18),
      this.propMetalMat
    );
    gripRail.position.set(0.046, 1.18, 0.015);
    gripRail.castShadow = true;
    doorPost.add(gripRail);

    const bracketGeo = new THREE.BoxGeometry(0.036, 0.022, 0.032);
    for (const by of [0.65, 1.71]) {
      const br = new THREE.Mesh(bracketGeo, this.propChromeMat);
      br.position.set(0.032, by, 0.015);
      doorPost.add(br);
    }

    const lintelStub = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.068, 0.118), this.propDarkMat);
    lintelStub.position.set(0.12, postH + 0.034, 0);
    doorPost.add(lintelStub);

    const postBase = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.026, 0.34), this.propDarkMat);
    postBase.position.set(0, 0.013, 0);
    postBase.receiveShadow = true;
    doorPost.add(postBase);

    doorPost.position.set(-0.52, 0, 0);
    doorPost.visible = false;
    this.scene.add(doorPost);
    this.props.doorPost = doorPost;

    // 9. Ergonomic Padded Chair Backrest (Seated Single-Arm Overhead Triceps Extension)
    const chairBack = new THREE.Group();
    const backCushion = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.50, 0.056), this.propPadMat);
    backCushion.position.set(0, 0.74, 0.018);
    backCushion.rotation.x = -0.05;
    backCushion.castShadow = true;
    backCushion.receiveShadow = true;
    chairBack.add(backCushion);

    const topBolster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.37, 16),
      this.propPadMat
    );
    topBolster.rotation.z = Math.PI / 2;
    topBolster.position.set(0, 0.99, 0.006);
    topBolster.castShadow = true;
    chairBack.add(topBolster);

    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.018), this.propDarkMat);
    backPlate.position.set(0, 0.74, -0.016);
    backPlate.rotation.x = -0.05;
    chairBack.add(backPlate);

    const spinePost = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.76, 0.044), this.propDarkMat);
    spinePost.position.set(0, 0.38, -0.046);
    spinePost.castShadow = true;
    chairBack.add(spinePost);

    const spineBracket = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.042, 0.072), this.propChromeMat);
    spineBracket.position.set(0, 0.56, -0.026);
    chairBack.add(spineBracket);

    const chairFoot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.026, 0.20), this.propDarkMat);
    chairFoot.position.set(0, 0.013, -0.05);
    chairFoot.receiveShadow = true;
    chairBack.add(chairFoot);

    chairBack.position.set(0, 0, -0.22);
    chairBack.visible = false;
    this.scene.add(chairBack);
    this.props.chairBack = chairBack;

    // 10. Low 10cm Aerobic / Plyo Step Block (for Low Step-Downs; top flush at y = 0.10m)
    const lowStep = new THREE.Group();
    const stepH = 0.10;
    const riserBody = new THREE.Mesh(new THREE.BoxGeometry(0.56, stepH - 0.016, 0.38), this.propWoodMat);
    riserBody.position.set(0, (stepH - 0.016) / 2, 0);
    riserBody.castShadow = true;
    riserBody.receiveShadow = true;
    lowStep.add(riserBody);

    const treadTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.016, 0.36),
      this.propRubberTreadMat
    );
    treadTop.position.set(0, stepH - 0.008, 0);
    treadTop.castShadow = true;
    treadTop.receiveShadow = true;
    lowStep.add(treadTop);

    const stepBaseTrim = new THREE.Mesh(new THREE.BoxGeometry(0.575, 0.014, 0.395), this.propDarkMat);
    stepBaseTrim.position.set(0, 0.007, 0);
    stepBaseTrim.receiveShadow = true;
    lowStep.add(stepBaseTrim);

    lowStep.position.set(0, 0, 0);
    lowStep.visible = false;
    this.scene.add(lowStep);
    this.props.lowStep = lowStep;

    // 11. Dynamic 3D Resistance Band (for Band Face Pulls; stretches dynamically from anchor to both hands)
    const band = new THREE.Group();

    const anchorMesh = new THREE.Group();
    const anchorRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.026, 0.008, 12, 22),
      this.propDarkMat
    );
    anchorRing.rotation.x = Math.PI / 2;
    anchorRing.castShadow = true;
    anchorMesh.add(anchorRing);

    const anchorKnot = new THREE.Mesh(
      new THREE.SphereGeometry(0.014, 12, 10),
      this.propBandMat
    );
    anchorKnot.castShadow = true;
    anchorMesh.add(anchorKnot);
    band.add(anchorMesh);

    const strandGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 1.0, 10);
    const leftStrand = new THREE.Mesh(strandGeo, this.propBandMat);
    leftStrand.castShadow = true;
    band.add(leftStrand);

    const rightStrand = new THREE.Mesh(strandGeo, this.propBandMat);
    rightStrand.castShadow = true;
    band.add(rightStrand);

    const makeBandHandle = () => {
      const h = new THREE.Group();
      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0145, 0.0145, 0.112, 14),
        this.propPadMat
      );
      grip.castShadow = true;
      h.add(grip);

      const capGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.012, 12);
      for (const s of [-1, 1]) {
        const cap = new THREE.Mesh(capGeo, this.propDarkMat);
        cap.position.y = s * 0.056;
        h.add(cap);
      }
      return h;
    };

    const leftHandle = makeBandHandle();
    const rightHandle = makeBandHandle();
    band.add(leftHandle);
    band.add(rightHandle);

    // Zero-allocation scratch math for per-frame dynamic band stretching
    const _bandUp = new THREE.Vector3(0, 1, 0);
    const _bandDir = new THREE.Vector3();
    const _bandMid = new THREE.Vector3();
    const _bandHandleAxis = new THREE.Vector3();
    const _bandQuat = new THREE.Quaternion();

    const positionStrand = (strandMesh, handleMesh, anchorVec, handVec) => {
      _bandDir.subVectors(handVec, anchorVec);
      const len = _bandDir.length();
      if (len > 1e-4) {
        _bandMid.addVectors(anchorVec, handVec).multiplyScalar(0.5);
        strandMesh.position.copy(_bandMid);
        _bandDir.multiplyScalar(1 / len);
        _bandQuat.setFromUnitVectors(_bandUp, _bandDir);
        strandMesh.quaternion.copy(_bandQuat);
        strandMesh.scale.set(1, len, 1);
        strandMesh.visible = true;

        handleMesh.position.copy(handVec);
        // Align handle cleanly orthogonal to band tension in vertical grip plane
        _bandHandleAxis.set(0, 1, 0).addScaledVector(_bandDir, -_bandDir.y);
        if (_bandHandleAxis.lengthSq() < 1e-4) {
          _bandHandleAxis.set(1, 0, 0);
        } else {
          _bandHandleAxis.normalize();
        }
        _bandQuat.setFromUnitVectors(_bandUp, _bandHandleAxis);
        handleMesh.quaternion.copy(_bandQuat);
        handleMesh.visible = true;
      } else {
        strandMesh.visible = false;
        handleMesh.visible = false;
      }
    };

    band.anchorMesh = anchorMesh;
    band.leftStrand = leftStrand;
    band.rightStrand = rightStrand;
    band.leftHandle = leftHandle;
    band.rightHandle = rightHandle;

    band.updateStrands = (anchorWorldVec3, leftHandWorldVec3, rightHandWorldVec3) => {
      anchorMesh.position.copy(anchorWorldVec3);
      positionStrand(leftStrand, leftHandle, anchorWorldVec3, leftHandWorldVec3);
      positionStrand(rightStrand, rightHandle, anchorWorldVec3, rightHandWorldVec3);
    };

    band.visible = false;
    this.scene.add(band);
    this.props.band = band;
  }

  _createDumbbellMesh() {
    const db = new THREE.Group();
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0145, 0.0145, 0.142, 18),
      this.propMetalMat
    );
    handle.castShadow = true;
    db.add(handle);

    const plateGeo = new THREE.CylinderGeometry(0.056, 0.058, 0.044, 6);
    const bevelGeo = new THREE.CylinderGeometry(0.046, 0.056, 0.010, 6);
    const collarGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.016, 16);
    const capGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.006, 14);

    for (const s of [-1, 1]) {
      const plate = new THREE.Mesh(plateGeo, this.propDarkMat);
      plate.position.set(0, s * 0.094, 0);
      plate.castShadow = true;
      db.add(plate);

      const bevel = new THREE.Mesh(bevelGeo, this.propDarkMat);
      bevel.position.set(0, s * 0.120, 0);
      if (s < 0) bevel.rotation.x = Math.PI;
      db.add(bevel);

      const collar = new THREE.Mesh(collarGeo, this.propChromeMat);
      collar.position.set(0, s * 0.065, 0);
      db.add(collar);

      const endCap = new THREE.Mesh(capGeo, this.propChromeMat);
      endCap.position.set(0, s * 0.125, 0);
      db.add(endCap);
    }

    db.visible = false;
    return db;
  }

  _buildMannequinRig() {
    const rig = {};
    const allJoints = [];
    this.muscleMeshes = [];

    const makeJoint = (name, parent, x = 0, y = 0, z = 0) => {
      const g = new THREE.Group();
      g.name = name;
      g.position.set(x, y, z);
      g.userData.restPos = new THREE.Vector3(x, y, z);
      parent.add(g);
      allJoints.push(g);
      return g;
    };

    const addBodyMesh = (
      parent,
      geo,
      mat,
      px = 0,
      py = 0,
      pz = 0,
      rx = 0,
      ry = 0,
      rz = 0,
      sx = 1,
      sy = 1,
      sz = 1
    ) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, rz);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    /**
     * Adds an active-only anatomical muscle mesh tagged with both muscleId and
     * anatomical side ('left' | 'right' | 'center') for clean unilateral highlighting.
     */
    const addMuscle = (muscleId, side, parent, geo, px, py, pz, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, this.muscleMaterials[muscleId]);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      m.visible = false; // Hidden when inactive so body reads as unified smooth satin-clay!
      m.userData.muscleId = muscleId;
      m.userData.side = side;
      parent.add(m);
      this.muscleMeshes.push(m);
      return m;
    };

    // ==================== HIERARCHICAL SKELETAL RIG (Exact RIG_DIMS) ====================
    rig.root = makeJoint('root', this.scene, 0, 0, 0);
    rig.pelvis = makeJoint('pelvis', rig.root, 0, RIG_DIMS.PELVIS_STAND_Y, 0);
    rig.spineLower = makeJoint('spineLower', rig.pelvis, 0, 0.06, 0);
    rig.spineUpper = makeJoint('spineUpper', rig.spineLower, 0, 0.14, 0);
    rig.chest = makeJoint('chest', rig.spineUpper, 0, 0.17, 0);
    rig.neck = makeJoint('neck', rig.chest, 0, 0.16, 0);
    rig.head = makeJoint('head', rig.neck, 0, 0.10, 0);

    // Arms (Left = +X, Right = -X)
    rig.leftShoulder = makeJoint('leftShoulder', rig.chest, 0.205, 0.115, 0);
    rig.leftElbow = makeJoint('leftElbow', rig.leftShoulder, 0, -RIG_DIMS.UPPER_ARM, 0);
    rig.leftHand = makeJoint('leftHand', rig.leftElbow, 0, -RIG_DIMS.FOREARM, 0);

    rig.rightShoulder = makeJoint('rightShoulder', rig.chest, -0.205, 0.115, 0);
    rig.rightElbow = makeJoint('rightElbow', rig.rightShoulder, 0, -RIG_DIMS.UPPER_ARM, 0);
    rig.rightHand = makeJoint('rightHand', rig.rightElbow, 0, -RIG_DIMS.FOREARM, 0);

    // Legs (Left = +X, Right = -X)
    rig.leftHip = makeJoint('leftHip', rig.pelvis, 0.098, -0.02, 0);
    rig.leftKnee = makeJoint('leftKnee', rig.leftHip, 0, -RIG_DIMS.THIGH, 0);
    rig.leftFoot = makeJoint('leftFoot', rig.leftKnee, 0, -RIG_DIMS.SHIN, 0);
    rig.leftToes = makeJoint('leftToes', rig.leftFoot, 0, -0.048, 0.106);

    rig.rightHip = makeJoint('rightHip', rig.pelvis, -0.098, -0.02, 0);
    rig.rightKnee = makeJoint('rightKnee', rig.rightHip, 0, -RIG_DIMS.THIGH, 0);
    rig.rightFoot = makeJoint('rightFoot', rig.rightKnee, 0, -RIG_DIMS.SHIN, 0);
    rig.rightToes = makeJoint('rightToes', rig.rightFoot, 0, -0.048, 0.106);

    rig.allJoints = allJoints;

    // ==================== 1. UNIFIED SMOOTH SATIN-CLAY ATHLETIC TORSO ====================

    // Pelvis: sculpted iliac crest + built-in smooth athletic gluteal contour
    const pelvisGeo = createAnatomicalSectionGeo([
      { y: -0.105, rx: 0.030, rz: 0.038, zOffset: -0.008 },
      { y: -0.075, rx: 0.108, rz: 0.086, zOffset: -0.010, frontFlat: 0.10, backGroove: 0.018, gluteCurve: 0.016 },
      { y: -0.025, rx: 0.146, rz: 0.102, zOffset: -0.006, frontFlat: 0.09, backGroove: 0.018, gluteCurve: 0.022, squareness: 0.20 },
      { y: 0.032, rx: 0.148, rz: 0.100, zOffset: 0.000, frontFlat: 0.08, backGroove: 0.015, gluteCurve: 0.010, squareness: 0.24 },
      { y: 0.074, rx: 0.132, rz: 0.095, zOffset: 0.002, frontFlat: 0.07, backGroove: 0.012, squareness: 0.18 },
      { y: 0.098, rx: 0.118, rz: 0.088, zOffset: 0.002 },
    ], 36);
    addBodyMesh(rig.pelvis, pelvisGeo, this.bodyMat);

    // Lower Spine / Athletic Waist (overlaps pelvis & ribcage cleanly for zero-gap flexion)
    const waistGeo = createAnatomicalSectionGeo([
      { y: -0.040, rx: 0.132, rz: 0.095, zOffset: 0.001, frontFlat: 0.08, backGroove: 0.014 },
      { y: 0.020, rx: 0.123, rz: 0.092, zOffset: 0.002, frontFlat: 0.08, frontGroove: 0.005, backGroove: 0.016, squareness: 0.18 },
      { y: 0.085, rx: 0.126, rz: 0.095, zOffset: 0.002, frontFlat: 0.08, frontGroove: 0.006, backGroove: 0.016, squareness: 0.20 },
      { y: 0.145, rx: 0.136, rz: 0.100, zOffset: 0.001, frontFlat: 0.08, frontGroove: 0.006, backGroove: 0.015, squareness: 0.22 },
      { y: 0.175, rx: 0.138, rz: 0.099, zOffset: 0.000 },
    ], 36);
    addBodyMesh(rig.spineLower, waistGeo, this.bodyMat);

    // Upper Spine / V-Taper Thoracic Ribcage
    const ribGeo = createAnatomicalSectionGeo([
      { y: -0.034, rx: 0.128, rz: 0.095, zOffset: 0.001, frontFlat: 0.08, backGroove: 0.015 },
      { y: 0.030, rx: 0.142, rz: 0.103, zOffset: 0.002, frontFlat: 0.10, frontGroove: 0.007, backGroove: 0.016, squareness: 0.24 },
      { y: 0.105, rx: 0.164, rz: 0.112, zOffset: 0.002, frontFlat: 0.10, frontGroove: 0.008, backGroove: 0.016, squareness: 0.28 },
      { y: 0.165, rx: 0.176, rz: 0.114, zOffset: 0.000, frontFlat: 0.10, frontGroove: 0.009, backGroove: 0.015, pecShelf: 0.008, squareness: 0.30 },
      { y: 0.200, rx: 0.168, rz: 0.108, zOffset: -0.002 },
    ], 36);
    addBodyMesh(rig.spineUpper, ribGeo, this.bodyMat);

    // Upper Thorax / Shoulder Girdle with smooth built-in athletic chest & trapezius slope
    const chestGeo = createAnatomicalSectionGeo([
      { y: -0.034, rx: 0.170, rz: 0.110, zOffset: 0.000, frontFlat: 0.10, backGroove: 0.014, pecShelf: 0.008, squareness: 0.28 },
      { y: 0.040, rx: 0.188, rz: 0.116, zOffset: 0.001, frontFlat: 0.10, frontGroove: 0.010, backGroove: 0.016, pecShelf: 0.016, squareness: 0.32 },
      { y: 0.106, rx: 0.198, rz: 0.110, zOffset: -0.004, frontFlat: 0.12, frontGroove: 0.010, backGroove: 0.014, pecShelf: 0.010, squareness: 0.32 },
      { y: 0.148, rx: 0.154, rz: 0.090, zOffset: -0.010, frontFlat: 0.12, frontGroove: 0.010, backGroove: 0.010, squareness: 0.22 },
      { y: 0.178, rx: 0.072, rz: 0.068, zOffset: -0.010 },
      { y: 0.192, rx: 0.048, rz: 0.048, zOffset: -0.010 },
    ], 36);
    addBodyMesh(rig.chest, chestGeo, this.bodyMat);

    // Subtle smooth collarbone contour (flush, non-bulky)
    const clavicleGeo = new THREE.CapsuleGeometry(0.009, 0.116, 8, 14);
    for (const s of [1, -1]) {
      addBodyMesh(
        rig.chest,
        clavicleGeo,
        this.bodyMat,
        s * 0.090,
        0.136,
        0.066,
        0.10,
        -s * 0.24,
        s * 1.46,
        0.95,
        1.0,
        0.65
      );
    }

    // ==================== 2. SEAMLESS NECK & SLEEK CLASSICAL SCULPTURAL HEAD ====================

    // Neck extends deeply from thorax base (-0.048) all the way into cranium core (+0.168) -> ZERO NECK GAP!
    const neckGeo = createAnatomicalSectionGeo([
      { y: -0.048, rx: 0.074, rz: 0.072, zOffset: -0.008 },
      { y: 0.005, rx: 0.060, rz: 0.062, zOffset: -0.007, backGroove: 0.004 },
      { y: 0.055, rx: 0.053, rz: 0.056, zOffset: -0.006, backGroove: 0.004 },
      { y: 0.105, rx: 0.051, rz: 0.055, zOffset: -0.007 },
      { y: 0.145, rx: 0.050, rz: 0.054, zOffset: -0.009 },
      { y: 0.170, rx: 0.036, rz: 0.038, zOffset: -0.010 },
    ], 28);
    addBodyMesh(rig.neck, neckGeo, this.bodyMat);

    // Spherical cranial-neck socket inside head base guarantees zero separation at extreme neck angles
    addBodyMesh(rig.head, new THREE.SphereGeometry(0.050, 20, 16), this.bodyMat, 0, 0.024, -0.008);

    // Unified classical museum artist-mannequin head (zero cheek balls or blocky T-bar primitives!)
    const sculptedHeadGeo = createSculptedHeadGeo();
    addBodyMesh(rig.head, sculptedHeadGeo, this.bodyMat);

    // Small, flush low-profile sculpted ears (subtle orientation cue from side/rear)
    const earGeo = new THREE.SphereGeometry(0.020, 14, 12);
    for (const s of [1, -1]) {
      addBodyMesh(
        rig.head,
        earGeo,
        this.bodyMat,
        s * 0.073,
        0.105,
        -0.010,
        -0.10,
        -s * 0.22,
        -s * 0.08,
        0.24,
        0.96,
        0.58
      );
    }

    // ==================== 3. SEAMLESS SCULPTED ARMS & ARTICULATED HANDS ====================

    const upperArmGeo = createAnatomicalSectionGeo([
      { y: -RIG_DIMS.UPPER_ARM - 0.008, rx: 0.034, rz: 0.035 },
      { y: -0.25, rx: 0.040, rz: 0.043 },
      { y: -0.17, rx: 0.047, rz: 0.053 },
      { y: -0.08, rx: 0.050, rz: 0.055 },
      { y: -0.01, rx: 0.048, rz: 0.052 },
      { y: 0.026, rx: 0.036, rz: 0.038 },
    ], 24);

    const forearmGeo = createAnatomicalSectionGeo([
      { y: -RIG_DIMS.FOREARM - 0.006, rx: 0.019, rz: 0.027 },
      { y: -0.21, rx: 0.024, rz: 0.031 },
      { y: -0.14, rx: 0.033, rz: 0.039 },
      { y: -0.07, rx: 0.040, rz: 0.044, zOffset: 0.003 },
      { y: -0.015, rx: 0.036, rz: 0.038 },
      { y: 0.016, rx: 0.029, rz: 0.031 },
    ], 24);

    const shoulderJointGeo = new THREE.SphereGeometry(0.053, 22, 18);
    const elbowJointGeo = new THREE.SphereGeometry(0.036, 18, 14);
    const wristJointGeo = new THREE.SphereGeometry(0.023, 14, 12);

    const palmGeo = createAnatomicalSectionGeo([
      { y: -0.078, rx: 0.012, rz: 0.034, squareness: 0.35 },
      { y: -0.050, rx: 0.014, rz: 0.036, squareness: 0.30 },
      { y: -0.022, rx: 0.016, rz: 0.032, squareness: 0.25 },
      { y: 0.004, rx: 0.016, rz: 0.025 },
    ], 18);

    const fingerConfigs = [
      { z: 0.024, proxLen: 0.034, distLen: 0.030, r: 0.0076, splay: 0.09 },
      { z: 0.008, proxLen: 0.038, distLen: 0.034, r: 0.0080, splay: 0.02 },
      { z: -0.009, proxLen: 0.035, distLen: 0.031, r: 0.0075, splay: -0.04 },
      { z: -0.024, proxLen: 0.028, distLen: 0.025, r: 0.0066, splay: -0.11 },
    ];

    const handRigs = {};

    for (const side of [1, -1]) {
      const sideName = side > 0 ? 'left' : 'right';
      const sh = side > 0 ? rig.leftShoulder : rig.rightShoulder;
      const el = side > 0 ? rig.leftElbow : rig.rightElbow;
      const ha = side > 0 ? rig.leftHand : rig.rightHand;

      addBodyMesh(sh, shoulderJointGeo, this.jointMat, 0, 0, 0, 0, 0, 0, 1.0, 1.04, 1.04);
      addBodyMesh(sh, upperArmGeo, this.bodyMat);

      addBodyMesh(el, elbowJointGeo, this.jointMat, 0, 0, 0, 0, 0, 0, 0.96, 1.0, 1.04);
      addBodyMesh(el, forearmGeo, this.bodyMat);

      addBodyMesh(ha, wristJointGeo, this.jointMat, 0, 0, 0, 0, 0, 0, 0.80, 0.95, 1.15);
      const palmMesh = addBodyMesh(ha, palmGeo, this.bodyMat, 0, 0, 0.003);

      addBodyMesh(
        ha,
        new THREE.SphereGeometry(0.016, 12, 10),
        this.bodyMat,
        -side * 0.008,
        -0.034,
        0.022,
        0.2,
        0,
        0,
        0.75,
        1.45,
        0.95
      );

      const fingersGroup = new THREE.Group();
      fingersGroup.name = `${sideName}Fingers`;
      fingersGroup.position.set(0, -0.075, 0.003);
      ha.add(fingersGroup);

      const fingersMidGroup = new THREE.Group();
      fingersMidGroup.name = `${sideName}FingersMid`;
      fingersMidGroup.position.set(0, -0.034, 0);
      fingersGroup.add(fingersMidGroup);

      const fingerMeshes = [];
      for (const fc of fingerConfigs) {
        const proxGeo = new THREE.CapsuleGeometry(fc.r, Math.max(0.008, fc.proxLen - fc.r * 1.4), 6, 10);
        const prox = addBodyMesh(fingersGroup, proxGeo, this.bodyMat, 0, -fc.proxLen * 0.5, fc.z);
        prox.userData.baseZ = fc.z;
        prox.userData.splay = fc.splay;

        const distGeo = new THREE.CapsuleGeometry(fc.r * 0.86, Math.max(0.008, fc.distLen - fc.r * 1.2), 6, 10);
        const dist = addBodyMesh(
          fingersMidGroup,
          distGeo,
          this.bodyMat,
          0,
          -fc.distLen * 0.5,
          fc.z
        );
        dist.userData.baseZ = fc.z;
        dist.userData.splay = fc.splay;
        fingerMeshes.push({ prox, dist, cfg: fc });
      }

      const thumbGroup = new THREE.Group();
      thumbGroup.name = `${sideName}Thumb`;
      thumbGroup.position.set(-side * 0.009, -0.034, 0.030);
      ha.add(thumbGroup);

      addBodyMesh(thumbGroup, new THREE.CapsuleGeometry(0.009, 0.024, 6, 10), this.bodyMat, 0, -0.017, 0.004, 0.20, 0, 0);
      const thumbTip = new THREE.Group();
      thumbTip.position.set(0, -0.034, 0.009);
      thumbGroup.add(thumbTip);
      addBodyMesh(thumbTip, new THREE.CapsuleGeometry(0.008, 0.020, 6, 10), this.bodyMat, 0, -0.014, 0.002, 0.14, 0, 0);

      ha.fingers = fingersGroup;
      ha.fingersMid = fingersMidGroup;
      ha.thumb = thumbGroup;
      ha.thumbTip = thumbTip;

      handRigs[sideName] = {
        side,
        palm: palmMesh,
        fingers: fingersGroup,
        fingersMid: fingersMidGroup,
        thumb: thumbGroup,
        thumbTip,
        fingerMeshes,
      };
    }

    rig.leftHandRig = handRigs.left;
    rig.rightHandRig = handRigs.right;

    const applySingleHandPose = (sideKey, mode = 'neutral') => {
      const hr = handRigs[sideKey];
      if (!hr) return;
      const s = hr.side;

      let mcpCurl = 0.28;
      let pipCurl = 0.34;
      let splayAmt = 0.0;
      let thumbRx = 0.42;
      let thumbRy = s * 0.12;
      let thumbRz = -s * 0.30;
      let thumbTipRz = -s * 0.24;

      if (mode === 'flat') {
        mcpCurl = -0.05;
        pipCurl = 0.0;
        splayAmt = 1.0;
        thumbRx = 0.65;
        thumbRy = s * 0.05;
        thumbRz = s * 0.08;
        thumbTipRz = 0;
      } else if (mode === 'grip') {
        mcpCurl = 1.28;
        pipCurl = 1.36;
        splayAmt = 0.0;
        thumbRx = 0.52;
        thumbRy = -s * 0.38;
        thumbRz = -s * 0.88;
        thumbTipRz = -s * 0.72;
      } else if (mode === 'open') {
        mcpCurl = 0.06;
        pipCurl = 0.08;
        splayAmt = 0.55;
        thumbRx = 0.52;
        thumbRy = s * 0.08;
        thumbRz = -s * 0.12;
        thumbTipRz = -s * 0.08;
      }

      hr.fingers.rotation.set(0, 0, -s * mcpCurl);
      hr.fingersMid.rotation.set(0, 0, -s * pipCurl);
      hr.thumb.rotation.set(thumbRx, thumbRy, thumbRz);
      hr.thumbTip.rotation.set(0, 0, thumbTipRz);

      for (let i = 0; i < hr.fingerMeshes.length; i++) {
        const fm = hr.fingerMeshes[i];
        fm.prox.rotation.x = fm.cfg.splay * splayAmt;
        fm.dist.rotation.x = fm.cfg.splay * splayAmt * 0.35;
      }
    };

    rig.setHandPose = (side = 'both', mode = 'neutral', _internal = false) => {
      if (side === 'both') {
        applySingleHandPose('left', mode);
        applySingleHandPose('right', mode);
        if (!_internal) {
          this._handPoseSetThisFrame.left = true;
          this._handPoseSetThisFrame.right = true;
        }
      } else if (side === 'left' || side === 'right') {
        applySingleHandPose(side, mode);
        if (!_internal) {
          this._handPoseSetThisFrame[side] = true;
        }
      }
    };

    // Attach sleek PBR dumbbells to left & right hands
    this.props.leftDumbbell = this._createDumbbellMesh();
    this.props.leftDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
    rig.leftHand.add(this.props.leftDumbbell);

    this.props.rightDumbbell = this._createDumbbellMesh();
    this.props.rightDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
    rig.rightHand.add(this.props.rightDumbbell);

    // ==================== 4. SEAMLESS LEGS & ARTICULATED ANATOMICAL FEET ====================

    const thighGeo = createAnatomicalSectionGeo([
      { y: -RIG_DIMS.THIGH - 0.012, rx: 0.045, rz: 0.049, zOffset: 0.002 },
      { y: -0.35, rx: 0.054, rz: 0.059, zOffset: 0.004 },
      { y: -0.24, rx: 0.069, rz: 0.076, zOffset: 0.003 },
      { y: -0.12, rx: 0.078, rz: 0.084, zOffset: 0.000 },
      { y: -0.02, rx: 0.076, rz: 0.079, zOffset: -0.004 },
      { y: 0.038, rx: 0.060, rz: 0.062, zOffset: -0.004 },
    ], 28);

    const shinGeo = createAnatomicalSectionGeo([
      { y: -RIG_DIMS.SHIN - 0.006, rx: 0.028, rz: 0.034, zOffset: -0.003 },
      { y: -0.34, rx: 0.032, rz: 0.039, zOffset: -0.004 },
      { y: -0.24, rx: 0.042, rz: 0.050, zOffset: -0.006 },
      { y: -0.14, rx: 0.050, rz: 0.058, zOffset: -0.006, taperBack: 0.05 },
      { y: -0.05, rx: 0.047, rz: 0.051, zOffset: 0.000 },
      { y: 0.018, rx: 0.043, rz: 0.046, zOffset: 0.002 },
    ], 26);

    const hipJointGeo = new THREE.SphereGeometry(0.074, 20, 16);
    const kneeJointGeo = new THREE.SphereGeometry(0.047, 18, 14);
    const patellaGeo = new THREE.SphereGeometry(0.025, 14, 12);
    const ankleJointGeo = new THREE.SphereGeometry(0.032, 16, 12);
    const malleolusGeo = new THREE.SphereGeometry(0.010, 10, 8);
    const achillesGeo = new THREE.CapsuleGeometry(0.011, 0.095, 6, 10);

    for (const side of [1, -1]) {
      const hi = side > 0 ? rig.leftHip : rig.rightHip;
      const kn = side > 0 ? rig.leftKnee : rig.rightKnee;
      const fo = side > 0 ? rig.leftFoot : rig.rightFoot;
      const to = side > 0 ? rig.leftToes : rig.rightToes;

      addBodyMesh(hi, hipJointGeo, this.jointMat, 0, 0.005, -0.004, 0, 0, 0, 1.02, 1.0, 1.04);
      addBodyMesh(hi, thighGeo, this.bodyMat);

      addBodyMesh(kn, kneeJointGeo, this.jointMat, 0, 0, 0, 0, 0, 0, 0.96, 1.02, 1.04);
      addBodyMesh(kn, patellaGeo, this.bodyMat, 0, 0.006, 0.039, 0.08, 0, 0, 0.92, 1.04, 0.52);
      addBodyMesh(kn, shinGeo, this.bodyMat);
      addBodyMesh(kn, achillesGeo, this.bodyMat, 0, -0.355, -0.028, 0.06, 0, 0, 0.88, 1.0, 0.78);

      // Sculpted Athletic Foot (sole flush at y = -0.060 = -RIG_DIMS.FOOT_HEIGHT)
      addBodyMesh(fo, ankleJointGeo, this.jointMat, 0, 0, 0, 0, 0, 0, 0.92, 1.0, 1.05);
      addBodyMesh(fo, malleolusGeo, this.bodyMat, side * 0.027, -0.006, -0.004);
      addBodyMesh(fo, malleolusGeo, this.bodyMat, -side * 0.026, 0.002, 0.002);

      // Heel Cup (bottom flush at y = -0.060)
      addBodyMesh(fo, new THREE.SphereGeometry(0.032, 16, 12), this.bodyMat, 0, -0.030, -0.018, 0, 0, 0, 0.96, 0.94, 1.18);

      // Midfoot Instep & Medial Arch (sole flush at y = -0.060)
      const midfootGeo = createAnatomicalSectionGeo([
        { y: -0.026, rx: 0.030, rz: 0.024, zOffset: 0.000 },
        { y: 0.015, rx: 0.033, rz: 0.024, zOffset: -0.002, squareness: 0.25 },
        { y: 0.062, rx: 0.036, rz: 0.020, zOffset: 0.004, squareness: 0.30 },
        { y: 0.108, rx: 0.039, rz: 0.014, zOffset: 0.010, squareness: 0.32 },
      ], 20);
      addBodyMesh(fo, midfootGeo, this.bodyMat, 0, -0.036, 0.002, Math.PI / 2, 0, 0);

      // Solid sole pad flush at y = -0.060
      addBodyMesh(fo, new THREE.BoxGeometry(0.064, 0.012, 0.124), this.bodyMat, 0, -0.054, 0.044);

      // Articulated Forefoot / Toe Hinge (sole flush at world y = -0.060)
      const forefootGeo = createAnatomicalSectionGeo([
        { y: -0.006, rx: 0.039, rz: 0.013, zOffset: -0.001, squareness: 0.34 },
        { y: 0.028, rx: 0.037, rz: 0.011, zOffset: 0.001, squareness: 0.30 },
        { y: 0.054, rx: 0.028, rz: 0.009, zOffset: 0.003, squareness: 0.22 },
        { y: 0.064, rx: 0.012, rz: 0.005, zOffset: 0.006 },
      ], 18);
      addBodyMesh(to, forefootGeo, this.bodyMat, -side * 0.002, 0, 0, Math.PI / 2, -side * 0.08, 0);

      addBodyMesh(
        to,
        new THREE.CapsuleGeometry(0.0095, 0.020, 6, 10),
        this.bodyMat,
        -side * 0.022,
        -0.004,
        0.044,
        Math.PI / 2,
        0,
        0,
        1.05,
        1.0,
        0.78
      );
    }

    // ==================== 5. ALL 22 FLUSH-SCULPTED ACTIVE ANATOMICAL MUSCLE MESHES ====================
    // Every inactive muscle stays hidden (smooth satin-clay body). Active muscles appear flush
    // in deep striated crimson/coral, tagged with side ('left' | 'right' | 'center').

    // 1. UPPER CHEST (clavicular pec fan sweeping from collarbone into shoulder)
    const upperChestL = createSculptedMuscleGeo({
      rx: 0.082,
      ry: 0.028,
      rz: 0.022,
      taperTop: 0.88,
      taperBot: 0.92,
      flattenBack: 0.72,
      wrapZByX: -0.020,
      skewX: 0.012,
      squareness: 0.28,
    });
    const upperChestR = mirrorGeometryX(upperChestL);
    addMuscle('upper_chest', 'left', rig.chest, upperChestL, 0.090, 0.106, 0.100, -0.15, 0.25, -0.20);
    addMuscle('upper_chest', 'right', rig.chest, upperChestR, -0.090, 0.106, 0.100, -0.15, -0.25, 0.20);

    // 2. CHEST (broad continuous athletic pectoralis major sheet curving seamlessly across ribcage)
    const chestPecL = createSculptedMuscleGeo({
      rx: 0.090,
      ry: 0.058,
      rz: 0.028,
      taperTop: 0.94,
      taperBot: 0.90,
      peakY: -0.12,
      flattenBack: 0.76,
      wrapZByX: -0.026,
      skewX: 0.014,
      squareness: 0.38,
    });
    const chestPecR = mirrorGeometryX(chestPecL);
    addMuscle('chest', 'left', rig.chest, chestPecL, 0.092, 0.044, 0.110, 0.03, 0.22, -0.05);
    addMuscle('chest', 'right', rig.chest, chestPecR, -0.092, 0.044, 0.110, 0.03, -0.22, 0.05);

    // 3, 4, 5. DELTOIDS (sculpted 3-head teardrop cap wrapping seamlessly over shoulder joint)
    const frontDeltL = createSculptedMuscleGeo({
      rx: 0.036,
      ry: 0.072,
      rz: 0.028,
      taperTop: 0.88,
      taperBot: 0.42,
      peakY: 0.24,
      flattenBack: 0.64,
      curveZ: -0.015,
      curveX: -0.012,
    });
    const frontDeltR = mirrorGeometryX(frontDeltL);

    const sideDeltL = createSculptedMuscleGeo({
      rx: 0.028,
      ry: 0.082,
      rz: 0.042,
      taperTop: 0.86,
      taperBot: 0.36,
      peakY: 0.26,
      flattenNegX: 0.72,
      curveX: -0.018,
    });
    const sideDeltR = mirrorGeometryX(sideDeltL);

    const rearDeltL = createSculptedMuscleGeo({
      rx: 0.036,
      ry: 0.070,
      rz: 0.028,
      taperTop: 0.86,
      taperBot: 0.42,
      peakY: 0.24,
      flattenFront: 0.64,
      curveZ: 0.015,
      curveX: -0.012,
    });
    const rearDeltR = mirrorGeometryX(rearDeltL);

    addMuscle('front_delts', 'left', rig.leftShoulder, frontDeltL, 0.014, -0.034, 0.044, 0.16, 0.26, -0.14);
    addMuscle('front_delts', 'right', rig.rightShoulder, frontDeltR, -0.014, -0.034, 0.044, 0.16, -0.26, 0.14);

    addMuscle('side_delts', 'left', rig.leftShoulder, sideDeltL, 0.046, -0.030, 0.002, 0, 0, -0.16);
    addMuscle('side_delts', 'right', rig.rightShoulder, sideDeltR, -0.046, -0.030, 0.002, 0, 0, 0.16);

    addMuscle('rear_delts', 'left', rig.leftShoulder, rearDeltL, 0.015, -0.034, -0.043, -0.16, -0.26, -0.14);
    addMuscle('rear_delts', 'right', rig.rightShoulder, rearDeltR, -0.015, -0.034, -0.043, -0.16, 0.26, 0.14);

    // 6. BICEPS (sculpted anterior biceps brachii)
    const bicepGeo = createSculptedMuscleGeo({
      rx: 0.036,
      ry: 0.098,
      rz: 0.026,
      taperTop: 0.66,
      taperBot: 0.48,
      peakY: -0.05,
      flattenBack: 0.62,
      wrapZByX: -0.010,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('biceps', sideTag, sh, bicepGeo, s * 0.002, -0.156, 0.038, 0.04, 0, 0);
    }

    // 7. BRACHIALIS (lateral distal upper-arm wedge between biceps & triceps)
    const brachialisGeo = createSculptedMuscleGeo({
      rx: 0.020,
      ry: 0.072,
      rz: 0.024,
      taperTop: 0.62,
      taperBot: 0.54,
      flattenBack: 0.42,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('brachialis', sideTag, sh, brachialisGeo, s * 0.040, -0.198, 0.009, 0, 0, s * 0.06);
    }

    // 8. TRICEPS (sculpted posterior horseshoe: long + high lateral head)
    const triLongGeo = createSculptedMuscleGeo({
      rx: 0.028,
      ry: 0.102,
      rz: 0.026,
      taperTop: 0.72,
      taperBot: 0.48,
      peakY: 0.14,
      flattenFront: 0.64,
    });
    const triLatGeo = createSculptedMuscleGeo({
      rx: 0.026,
      ry: 0.084,
      rz: 0.024,
      taperTop: 0.74,
      taperBot: 0.50,
      peakY: 0.22,
      flattenFront: 0.64,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('triceps', sideTag, sh, triLongGeo, -s * 0.011, -0.148, -0.038, -0.05, 0, s * 0.04);
      addMuscle('triceps', sideTag, sh, triLatGeo, s * 0.022, -0.132, -0.034, -0.06, 0, -s * 0.14);
    }

    // 9. FOREARMS (brachioradialis sweep + flexor/extensor wrap)
    const brachioradGeo = createSculptedMuscleGeo({
      rx: 0.022,
      ry: 0.102,
      rz: 0.024,
      taperTop: 0.70,
      taperBot: 0.34,
      peakY: 0.30,
      flattenBack: 0.52,
    });
    const forearmFlexGeo = createSculptedMuscleGeo({
      rx: 0.024,
      ry: 0.098,
      rz: 0.024,
      taperTop: 0.74,
      taperBot: 0.36,
      peakY: 0.28,
      flattenBack: 0.55,
    });
    const forearmExtGeo = createSculptedMuscleGeo({
      rx: 0.022,
      ry: 0.096,
      rz: 0.022,
      taperTop: 0.72,
      taperBot: 0.36,
      peakY: 0.26,
      flattenFront: 0.55,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const el = s > 0 ? rig.leftElbow : rig.rightElbow;
      addMuscle('forearms', sideTag, el, brachioradGeo, s * 0.023, -0.088, 0.023, 0.07, s * 0.24, s * 0.07);
      addMuscle('forearms', sideTag, el, forearmFlexGeo, -s * 0.012, -0.095, 0.018, 0.05, -s * 0.16, -s * 0.04);
      addMuscle('forearms', sideTag, el, forearmExtGeo, s * 0.008, -0.098, -0.022, -0.04, s * 0.10, s * 0.04);
    }

    // 10. LATS (broad, continuous, sleek V-taper dorsal wing sweeping from lower back into armpit)
    const latWingL = createSculptedMuscleGeo({
      rx: 0.072,
      ry: 0.158,
      rz: 0.026,
      taperTop: 0.94,
      taperBot: 0.32,
      peakY: 0.28,
      flattenFront: 0.74,
      curveZ: 0.020,
      wrapZByX: 0.026,
      skewX: 0.036,
      squareness: 0.20,
    });
    const latWingR = mirrorGeometryX(latWingL);
    addMuscle('lats', 'left', rig.spineUpper, latWingL, 0.128, 0.118, -0.064, 0.09, -0.56, -0.22);
    addMuscle('lats', 'right', rig.spineUpper, latWingR, -0.128, 0.118, -0.064, 0.09, 0.56, 0.22);

    // 11. UPPER BACK (sleek continuous mid-trap/rhomboid & scapular dorsal sheet + lower-trap V-wedge)
    const upperBackSheetL = createSculptedMuscleGeo({
      rx: 0.088,
      ry: 0.082,
      rz: 0.020,
      taperTop: 0.86,
      taperBot: 0.68,
      peakY: 0.10,
      flattenFront: 0.76,
      wrapZByX: 0.024,
      squareness: 0.24,
    });
    const upperBackSheetR = mirrorGeometryX(upperBackSheetL);
    const lowerTrapVGeo = createSculptedMuscleGeo({
      rx: 0.068,
      ry: 0.088,
      rz: 0.018,
      taperTop: 0.96,
      taperBot: 0.26,
      peakY: 0.30,
      flattenFront: 0.76,
      wrapZByX: 0.016,
    });
    addMuscle('upper_back', 'left', rig.chest, upperBackSheetL, 0.078, 0.066, -0.104, 0.08, -0.32, 0.04);
    addMuscle('upper_back', 'right', rig.chest, upperBackSheetR, -0.078, 0.066, -0.104, 0.08, 0.32, -0.04);
    addMuscle('upper_back', 'center', rig.spineUpper, lowerTrapVGeo, 0, 0.130, -0.104, 0.06, 0, 0);

    // 12. TRAPS (smooth upper trapezius neck-to-acromion slopes + C7 dorsal crown)
    const trapSlopeL = createSculptedMuscleGeo({
      rx: 0.038,
      ry: 0.098,
      rz: 0.026,
      taperTop: 0.56,
      taperBot: 0.80,
      flattenFront: 0.64,
      curveZ: 0.012,
    });
    const trapSlopeR = mirrorGeometryX(trapSlopeL);
    addMuscle('traps', 'left', rig.chest, trapSlopeL, 0.088, 0.154, -0.038, -0.18, -0.20, 0.86);
    addMuscle('traps', 'right', rig.chest, trapSlopeR, -0.088, 0.154, -0.038, -0.18, 0.20, -0.86);
    addMuscle(
      'traps',
      'center',
      rig.chest,
      createSculptedMuscleGeo({ rx: 0.060, ry: 0.056, rz: 0.022, taperTop: 0.76, taperBot: 0.68, flattenFront: 0.70 }),
      0,
      0.136,
      -0.088,
      0.18,
      0,
      0
    );

    // 13. LOWER BACK (erector spinae twin lumbar columns — center stabilizer)
    const erectorGeo = createSculptedMuscleGeo({
      rx: 0.034,
      ry: 0.112,
      rz: 0.022,
      taperTop: 0.76,
      taperBot: 0.72,
      flattenFront: 0.70,
      curveZ: 0.008,
    });
    for (const s of [1, -1]) {
      addMuscle('lower_back', 'center', rig.spineLower, erectorGeo, s * 0.044, 0.072, -0.090, 0.04, -s * 0.15, 0);
    }

    // 14. ABS (continuous sleek sculpted rectus abdominis sheets — ZERO separated bubbles!)
    const absUpperGeo = createRectusAbdominisGeo({
      halfWidth: 0.068,
      height: 0.136,
      thickness: 0.013,
      taperTop: 0.96,
      taperBot: 0.94,
      curveWrap: 0.016,
      tendonGrooves: [0.05],
    });
    const absLowerGeo = createRectusAbdominisGeo({
      halfWidth: 0.062,
      height: 0.148,
      thickness: 0.012,
      taperTop: 0.96,
      taperBot: 0.56,
      curveWrap: 0.014,
      tendonGrooves: [0.22],
    });
    addMuscle('abs', 'center', rig.spineUpper, absUpperGeo, 0, 0.072, 0.098, 0.0, 0, 0);
    addMuscle('abs', 'center', rig.spineLower, absLowerGeo, 0, 0.068, 0.093, 0.03, 0, 0);

    // 15. OBLIQUES (sleek continuous curved lateral flank bands hugging the waist)
    const obliqueLowerL = createSculptedMuscleGeo({
      rx: 0.022,
      ry: 0.088,
      rz: 0.056,
      taperTop: 0.86,
      taperBot: 0.72,
      flattenNegX: 0.74,
      curveX: -0.014,
    });
    const obliqueLowerR = mirrorGeometryX(obliqueLowerL);
    const obliqueUpperL = createSculptedMuscleGeo({
      rx: 0.022,
      ry: 0.072,
      rz: 0.054,
      taperTop: 0.80,
      taperBot: 0.88,
      flattenNegX: 0.74,
      curveX: -0.014,
    });
    const obliqueUpperR = mirrorGeometryX(obliqueUpperL);

    addMuscle('obliques', 'left', rig.spineLower, obliqueLowerL, 0.120, 0.068, 0.016, 0, 0.18, -0.08);
    addMuscle('obliques', 'right', rig.spineLower, obliqueLowerR, -0.120, 0.068, 0.016, 0, -0.18, 0.08);
    addMuscle('obliques', 'left', rig.spineUpper, obliqueUpperL, 0.132, 0.044, 0.018, 0, 0.20, -0.12);
    addMuscle('obliques', 'right', rig.spineUpper, obliqueUpperR, -0.132, 0.044, 0.018, 0, -0.20, 0.12);

    // 16. GLUTES (smooth continuous anatomical gluteus maximus shells flush over pelvis)
    const gluteL = createSculptedMuscleGeo({
      rx: 0.080,
      ry: 0.104,
      rz: 0.046,
      taperTop: 0.84,
      taperBot: 0.82,
      peakY: -0.12,
      flattenFront: 0.72,
      wrapZByX: 0.024,
      squareness: 0.22,
    });
    const gluteR = mirrorGeometryX(gluteL);
    addMuscle('glutes', 'left', rig.pelvis, gluteL, 0.072, -0.032, -0.088, 0.10, -0.24, -0.05);
    addMuscle('glutes', 'right', rig.pelvis, gluteR, -0.072, -0.032, -0.088, 0.10, 0.24, 0.05);

    // 17. ABDUCTORS (gluteus medius & TFL outer hip contour)
    const abductorL = createSculptedMuscleGeo({
      rx: 0.026,
      ry: 0.078,
      rz: 0.058,
      taperTop: 0.82,
      taperBot: 0.64,
      peakY: 0.14,
      flattenNegX: 0.72,
      curveX: -0.012,
    });
    const abductorR = mirrorGeometryX(abductorL);
    addMuscle('abductors', 'left', rig.pelvis, abductorL, 0.140, 0.014, -0.016, 0.06, 0.04, -0.08);
    addMuscle('abductors', 'right', rig.pelvis, abductorR, -0.140, 0.014, -0.016, 0.06, -0.04, 0.08);

    // 18. QUADS (rectus femoris + sweeping vastus lateralis + iconic teardrop VMO)
    const rectFemGeo = createSculptedMuscleGeo({
      rx: 0.042,
      ry: 0.170,
      rz: 0.030,
      taperTop: 0.82,
      taperBot: 0.48,
      peakY: 0.10,
      flattenBack: 0.66,
      wrapZByX: -0.012,
    });
    const vastLatL = createSculptedMuscleGeo({
      rx: 0.034,
      ry: 0.166,
      rz: 0.044,
      taperTop: 0.84,
      taperBot: 0.46,
      peakY: 0.12,
      flattenNegX: 0.68,
      curveX: -0.012,
    });
    const vastLatR = mirrorGeometryX(vastLatL);
    const vmoL = createSculptedMuscleGeo({
      rx: 0.032,
      ry: 0.084,
      rz: 0.028,
      taperTop: 0.56,
      taperBot: 0.82,
      peakY: -0.26,
      flattenBack: 0.64,
    });
    const vmoR = mirrorGeometryX(vmoL);

    addMuscle('quads', 'left', rig.leftHip, rectFemGeo, 0.004, -0.194, 0.060, 0.03, 0, 0);
    addMuscle('quads', 'right', rig.rightHip, rectFemGeo, -0.004, -0.194, 0.060, 0.03, 0, 0);
    addMuscle('quads', 'left', rig.leftHip, vastLatL, 0.056, -0.196, 0.020, 0.02, 0.22, -0.04);
    addMuscle('quads', 'right', rig.rightHip, vastLatR, -0.056, -0.196, 0.020, 0.02, -0.22, 0.04);
    addMuscle('quads', 'left', rig.leftHip, vmoL, -0.031, -0.305, 0.042, 0.06, -0.26, 0.10);
    addMuscle('quads', 'right', rig.rightHip, vmoR, 0.031, -0.305, 0.042, 0.06, 0.26, -0.10);

    // 19. HAMSTRINGS (twin posterior thigh bellies flowing smoothly from gluteal fold)
    const hamGeo = createSculptedMuscleGeo({
      rx: 0.034,
      ry: 0.168,
      rz: 0.030,
      taperTop: 0.84,
      taperBot: 0.46,
      peakY: 0.12,
      flattenFront: 0.66,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const hi = s > 0 ? rig.leftHip : rig.rightHip;
      addMuscle('hamstrings', sideTag, hi, hamGeo, s * 0.024, -0.202, -0.058, -0.04, 0, -s * 0.03);
      addMuscle('hamstrings', sideTag, hi, hamGeo, -s * 0.022, -0.200, -0.056, -0.04, 0, s * 0.03);
    }

    // 20. ADDUCTORS (medial inner thigh sweep)
    const adductorL = createSculptedMuscleGeo({
      rx: 0.030,
      ry: 0.136,
      rz: 0.044,
      taperTop: 0.88,
      taperBot: 0.44,
      peakY: 0.22,
      flattenPosX: 0.66,
    });
    const adductorR = mirrorGeometryX(adductorL);
    addMuscle('adductors', 'left', rig.leftHip, adductorL, -0.054, -0.146, 0.004, 0, 0, 0.09);
    addMuscle('adductors', 'right', rig.rightHip, adductorR, 0.054, -0.146, 0.004, 0, 0, -0.09);

    // 21. CALVES (gastrocnemius diamond + soleus tapering to Achilles)
    const gastroMedGeo = createSculptedMuscleGeo({
      rx: 0.026,
      ry: 0.094,
      rz: 0.026,
      taperTop: 0.70,
      taperBot: 0.44,
      peakY: 0.18,
      flattenFront: 0.64,
    });
    const gastroLatGeo = createSculptedMuscleGeo({
      rx: 0.024,
      ry: 0.086,
      rz: 0.024,
      taperTop: 0.70,
      taperBot: 0.46,
      peakY: 0.22,
      flattenFront: 0.64,
    });
    const soleusGeo = createSculptedMuscleGeo({
      rx: 0.032,
      ry: 0.110,
      rz: 0.022,
      taperTop: 0.84,
      taperBot: 0.36,
      peakY: 0.24,
      flattenFront: 0.64,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const kn = s > 0 ? rig.leftKnee : rig.rightKnee;
      addMuscle('calves', sideTag, kn, gastroMedGeo, -s * 0.018, -0.136, -0.044, -0.05, 0, s * 0.07);
      addMuscle('calves', sideTag, kn, gastroLatGeo, s * 0.019, -0.124, -0.042, -0.05, 0, -s * 0.07);
      addMuscle('calves', sideTag, kn, soleusGeo, 0, -0.228, -0.034, -0.04, 0, 0);
    }

    // 22. TIBIALIS (crisp anterior-lateral shin strip along tibial crest)
    const tibGeo = createSculptedMuscleGeo({
      rx: 0.020,
      ry: 0.138,
      rz: 0.019,
      taperTop: 0.76,
      taperBot: 0.38,
      peakY: 0.22,
      flattenBack: 0.64,
    });
    for (const s of [1, -1]) {
      const sideTag = s > 0 ? 'left' : 'right';
      const kn = s > 0 ? rig.leftKnee : rig.rightKnee;
      addMuscle('tibialis', sideTag, kn, tibGeo, s * 0.019, -0.174, 0.037, 0.04, s * 0.20, -s * 0.04);
    }

    rig.setHandPose('both', 'neutral', true);
    this.rig = rig;
  }

  _initControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 1.12;
    this.controls.maxDistance = 5.6;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.492;

    this.controls.addEventListener('start', () => {
      this.isTransitioningCam = false;
    });
  }

  /* =========================================================================
     PORTRAIT & SQUARE VIEWPORT AUTO-FRAMING HELPERS
     ========================================================================= */

  _computeAspectBoost() {
    const w = Math.max(1, this.container ? this.container.clientWidth : 1);
    const h = Math.max(1, this.container ? this.container.clientHeight : 1);
    const aspect = w / h;
    return aspect < 1.15 ? Math.min(1.48, 1.15 / Math.max(0.55, aspect)) : 1.0;
  }

  _updateFramedDefaults() {
    const boost = this._computeAspectBoost();
    this._lastAspectBoost = boost;
    this.defaultCamLook.copy(this.baseCamLook);
    this.defaultCamPos
      .copy(this.baseCamPos)
      .sub(this.baseCamLook)
      .multiplyScalar(boost)
      .add(this.baseCamLook);
  }

  /* =========================================================================
     PUBLIC API (100% Backward-Compatible)
     ========================================================================= */

  setExercise({
    animId,
    primaryMuscles = [],
    secondaryMuscles = [],
    tempo = { down: 2.5, hold: 0.5, up: 1.5 },
    isIsometric = false,
  } = {}) {
    const validId = EXERCISE_ANIMATIONS[animId] ? animId : 'decline_pushup';
    const animDef = EXERCISE_ANIMATIONS[validId];

    this.currentAnimId = validId;
    this.primarySet = new Set(primaryMuscles || []);
    this.secondarySet = new Set(secondaryMuscles || []);
    this.tempo = {
      down: Math.max(0.35, Number(tempo?.down) || 2.5),
      hold: Math.max(0.0, Number(tempo?.hold ?? 0.5)),
      up: Math.max(0.35, Number(tempo?.up) || 1.5),
    };
    this.isIsometric = Boolean(isIsometric || animDef.order === 'iso');

    this.elapsed = 0;
    this.lastPhaseLabel = '';

    // Frame optimal camera with automatic portrait/square aspect boost
    if (animDef.camera) {
      this.baseCamPos.set(...animDef.camera.pos);
      this.baseCamLook.set(...animDef.camera.target);
      this._updateFramedDefaults();
      this.targetCamPos.copy(this.defaultCamPos);
      this.targetCamLook.copy(this.defaultCamLook);

      if (!this._hasInitializedCam) {
        this._hasInitializedCam = true;
        this.camera.position.copy(this.defaultCamPos);
        this.controls.target.copy(this.defaultCamLook);
        this.controls.update();
        this.isTransitioningCam = false;
      } else {
        this.isTransitioningCam = true;
      }
    }

    this._updateMuscleVisibility();
    this._updateMuscleMaterials(0.55);
    this._stepAnimation(0);
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    const p = THEME_PALETTES[this.theme];

    this.scene.environmentIntensity = p.envIntensity;

    this.bodyMat.color.setHex(p.bodyColor);
    this.jointMat.color.setHex(p.jointColor);

    this.floorMat.color.setHex(p.floorColor);
    this.floorMat.opacity = p.floorOpacity;
    this.floorRingMat.color.setHex(p.floorRingColor);
    if (this._shadowCatcher) {
      this._shadowCatcher.material.opacity = this.theme === 'dark' ? 0.34 : 0.18;
    }

    this.propDarkMat.color.setHex(p.propDark);
    this.propMetalMat.color.setHex(p.propMetal);
    this.propPadMat.color.setHex(p.propPad);
    this.propRubberTreadMat.color.setHex(p.propPad);
    this.propWoodMat.color.setHex(p.propWood);
    this.propBandMat.color.setHex(p.propBand);
    this.matExerciseMat.color.setHex(p.matColor);

    this.wallMat.color.setHex(p.wallColor);
    this.wallMat.opacity = p.wallOpacity;
    this.wallFrameMat.color.setHex(p.wallFrameColor);

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.keyLight.color.setHex(p.keyColor);
    this.keyLight.intensity = p.keyIntensity;
    this.rimLight.color.setHex(p.rimColor);
    this.rimLight.intensity = p.rimIntensity;
    this.fillLight.color.setHex(p.fillColor);
    this.fillLight.intensity = p.fillIntensity;

    this._updateMuscleMaterials(0.55);
  }

  setSlowMo(isSlow) {
    this.speedMultiplier = isSlow ? 0.45 : 1.0;
  }

  resetCamera() {
    this._updateFramedDefaults();
    this.targetCamPos.copy(this.defaultCamPos);
    this.targetCamLook.copy(this.defaultCamLook);
    this.isTransitioningCam = true;
  }

  /**
   * Switches viewer into Interactive 3D Muscle Rank Showcase mode:
   * - Paints all 22 muscles with their earned Iron -> Diamond metallic/gem PBR tiers
   * - Enables direct 3D tap/click muscle selection via Three.js Raycaster
   * - Supports smooth Front <-> Back 180° flip
   */
  setRankMode({ rankMap, selectedMuscleId = 'lats', onSelectMuscle = null }) {
    this.rankMode = true;
    this.rankMap = rankMap || {};
    this.selectedRankMuscleId = selectedMuscleId;
    this.onRankMuscleSelect = onSelectMuscle;
    this.rankCameraSide = 'front';

    this.setExercise({
      animId: 'rank_showcase',
      primaryMuscles: ALL_MUSCLE_IDS,
      secondaryMuscles: [],
      isIsometric: true,
    });

    this._bindRankPointerEvents();
    this._updateMuscleVisibility();
    this._updateMuscleMaterials(0.5);
  }

  updateRankData(rankMap, selectedMuscleId) {
    if (!this.rankMode) return;
    if (rankMap) this.rankMap = rankMap;
    if (selectedMuscleId !== undefined) this.selectedRankMuscleId = selectedMuscleId;
    this._updateMuscleVisibility();
    this._updateMuscleMaterials(0.5);
  }

  setRankCameraSide(side = 'front') {
    this.rankCameraSide = side === 'back' ? 'back' : 'front';
    const z = this.rankCameraSide === 'back' ? -3.05 : 3.05;
    const x = this.rankCameraSide === 'back' ? -0.22 : 0.22;
    this.baseCamPos.set(x, 1.08, z);
    this.baseCamLook.set(0.0, 0.96, 0.0);
    this._updateFramedDefaults();
    this.targetCamPos.copy(this.defaultCamPos);
    this.targetCamLook.copy(this.defaultCamLook);
    this.isTransitioningCam = true;
  }

  _pickMuscleAtClientPoint(clientX, clientY) {
    if (!this.renderer || !this.camera || !this.muscleMeshes.length) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this._pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._pointerNdc, this.camera);
    const hits = this._raycaster.intersectObjects(this.muscleMeshes, false);
    for (const h of hits) {
      if (h.object?.visible && h.object?.userData?.muscleId) {
        return h.object.userData.muscleId;
      }
    }
    return null;
  }

  _bindRankPointerEvents() {
    if (this._onPointerDown || !this.renderer?.domElement) return;
    const dom = this.renderer.domElement;

    this._onPointerDown = (e) => {
      this._pointerDownPos.x = e.clientX;
      this._pointerDownPos.y = e.clientY;
    };

    this._onPointerUp = (e) => {
      if (!this.rankMode) return;
      const dx = e.clientX - this._pointerDownPos.x;
      const dy = e.clientY - this._pointerDownPos.y;
      if (dx * dx + dy * dy > 49) return; // Ignore orbit drags (>7px)
      const hitId = this._pickMuscleAtClientPoint(e.clientX, e.clientY);
      if (hitId) {
        this.selectedRankMuscleId = hitId;
        this._updateMuscleMaterials(0.5);
        this.onRankMuscleSelect?.(hitId);
      }
    };

    this._onPointerMove = (e) => {
      if (!this.rankMode) return;
      const hitId = this._pickMuscleAtClientPoint(e.clientX, e.clientY);
      dom.style.cursor = hitId ? 'pointer' : 'grab';
    };

    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('pointermove', this._onPointerMove);
  }

  resize() {
    if (this.isDestroyed || !this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const prevBoost = this._lastAspectBoost || 1.0;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);

    this._updateFramedDefaults();
    const newBoost = this._lastAspectBoost;

    if (Math.abs(newBoost - prevBoost) > 0.005) {
      if (this.isTransitioningCam) {
        this.targetCamPos.copy(this.defaultCamPos);
        this.targetCamLook.copy(this.defaultCamLook);
      } else if (this.controls) {
        // Preserve user's chosen orbit angle while scaling distance cleanly for portrait/square
        const ratio = newBoost / prevBoost;
        this.camera.position
          .sub(this.controls.target)
          .multiplyScalar(ratio)
          .add(this.controls.target);
        this.controls.update();
      }
    }
  }

  destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._resizeRafId !== null) {
      cancelAnimationFrame(this._resizeRafId);
      this._resizeRafId = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this.controls) {
      this.controls.dispose();
      this.controls = null;
    }

    for (const tex of this._proceduralTextures) {
      if (tex) tex.dispose();
    }
    this._proceduralTextures = [];

    if (this._envRT) {
      this._envRT.dispose();
      this._envRT = null;
    }
    if (this._pmremGenerator) {
      this._pmremGenerator.dispose();
      this._pmremGenerator = null;
    }

    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    if (this.renderer) {
      if (this.renderer.domElement && this._onPointerDown) {
        this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
        this.renderer.domElement.removeEventListener('pointerup', this._onPointerUp);
        this.renderer.domElement.removeEventListener('pointermove', this._onPointerMove);
      }
      this.renderer.dispose();
      if (this.renderer.domElement && this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer = null;
    }
  }

  /* =========================================================================
     INTERNAL ANIMATION, EXTENDED RESET, VISIBILITY & RENDER LOOP
     ========================================================================= */

  /**
   * Shows ONLY active (primary/secondary) muscle meshes while keeping inactive muscles
   * hidden so the non-working body reads as a unified sleek satin-clay sculpture.
   * For unilateral left-side demos, restricts highlights strictly to 'left' & 'center'.
   */
  _updateMuscleVisibility() {
    if (this.rankMode) {
      for (let i = 0; i < this.muscleMeshes.length; i++) {
        this.muscleMeshes[i].visible = true;
      }
      return;
    }

    const isUnilateralLeft = UNILATERAL_LEFT_ANIMS.has(this.currentAnimId);

    for (let i = 0; i < this.muscleMeshes.length; i++) {
      const m = this.muscleMeshes[i];
      const id = m.userData.muscleId;
      const side = m.userData.side;
      const isActiveMuscle = this.primarySet.has(id) || this.secondarySet.has(id);

      if (!isActiveMuscle) {
        m.visible = false;
      } else if (isUnilateralLeft && side === 'right') {
        m.visible = false;
      } else {
        m.visible = true;
      }
    }
  }

  _resetExtendedRigAndProps() {
    const p = this.props;
    if (p) {
      if (p.doorPost) {
        p.doorPost.visible = false;
        p.doorPost.position.set(-0.52, 0, 0);
        p.doorPost.rotation.set(0, 0, 0);
        p.doorPost.scale.set(1, 1, 1);
      }
      if (p.chairBack) {
        p.chairBack.visible = false;
        p.chairBack.position.set(0, 0, -0.22);
        p.chairBack.rotation.set(0, 0, 0);
        p.chairBack.scale.set(1, 1, 1);
      }
      if (p.lowStep) {
        p.lowStep.visible = false;
        p.lowStep.position.set(0, 0, 0);
        p.lowStep.rotation.set(0, 0, 0);
        p.lowStep.scale.set(1, 1, 1);
      }
      if (p.band) {
        p.band.visible = false;
        p.band.position.set(0, 0, 0);
        p.band.rotation.set(0, 0, 0);
        p.band.scale.set(1, 1, 1);
      }
    }

    if (this.rig) {
      if (this.rig.leftToes) this.rig.leftToes.rotation.set(0, 0, 0);
      if (this.rig.rightToes) this.rig.rightToes.rotation.set(0, 0, 0);
      this._handPoseSetThisFrame.left = false;
      this._handPoseSetThisFrame.right = false;
      if (this.rig.setHandPose) {
        this.rig.setHandPose('both', 'neutral', true);
      }
    }
  }

  _applySmartHandPoseFallbacks() {
    const p = this.props;
    const barGripActive = Boolean(
      p.pullupBar?.visible || p.lowBar?.visible || p.dipBars?.visible || p.band?.visible
    );

    if (!this._handPoseSetThisFrame.left) {
      if (barGripActive || p.leftDumbbell?.visible) {
        this.rig.setHandPose('left', 'grip', true);
      }
    }
    if (!this._handPoseSetThisFrame.right) {
      if (barGripActive || p.rightDumbbell?.visible || p.doorPost?.visible) {
        this.rig.setHandPose('right', 'grip', true);
      }
    }
  }

  _computePhaseInfo(elapsed, animDef) {
    if (this.isIsometric || animDef.order === 'iso') {
      const isoCycle = 4.0;
      const t = (elapsed % isoCycle) / isoCycle;
      const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
      const effort = 0.70 + 0.30 * pulse;
      return {
        t,
        progress: 1.0,
        phase: 'iso',
        label: 'החזקה איזומטרית',
        effort,
        contraction: effort,
        cycleIndex: Math.floor(elapsed / isoCycle),
        elapsed,
        isIsometric: true,
      };
    }

    const d = this.tempo.down;
    const h = this.tempo.hold;
    const u = this.tempo.up;
    const restReset = 0.42;
    const total = d + h + u + restReset;
    const cycleIndex = Math.floor(elapsed / total);
    const localTime = elapsed - cycleIndex * total;
    const t = localTime / total;

    if (animDef.order === 'down-first') {
      if (localTime < d) {
        const p = smoothstep(localTime / d);
        const effort = 0.15 + 0.72 * p;
        return {
          t,
          progress: p,
          phase: 'down',
          label: 'ירידה איטית',
          effort,
          contraction: effort,
          cycleIndex,
          elapsed,
          isIsometric: false,
        };
      }
      if (localTime < d + h) {
        return {
          t,
          progress: 1.0,
          phase: 'hold',
          label: 'עצירה',
          effort: 1.0,
          contraction: 1.0,
          cycleIndex,
          elapsed,
          isIsometric: false,
        };
      }
      if (localTime < d + h + u) {
        const upFrac = (localTime - d - h) / u;
        const p = 1.0 - smoothstep(upFrac);
        const effort = 0.95 - 0.72 * upFrac;
        return {
          t,
          progress: p,
          phase: 'up',
          label: 'עלייה',
          effort,
          contraction: effort,
          cycleIndex,
          elapsed,
          isIsometric: false,
        };
      }
      return {
        t,
        progress: 0.0,
        phase: 'up',
        label: 'עלייה',
        effort: 0.12,
        contraction: 0.12,
        cycleIndex,
        elapsed,
        isIsometric: false,
      };
    }

    if (localTime < u) {
      const p = smoothstep(localTime / u);
      const effort = 0.18 + 0.78 * p;
      return {
        t,
        progress: p,
        phase: 'up',
        label: 'עלייה',
        effort,
        contraction: effort,
        cycleIndex,
        elapsed,
        isIsometric: false,
      };
    }
    if (localTime < u + h) {
      return {
        t,
        progress: 1.0,
        phase: 'hold',
        label: 'עצירה',
        effort: 1.0,
        contraction: 1.0,
        cycleIndex,
        elapsed,
        isIsometric: false,
      };
    }
    if (localTime < u + h + d) {
      const downFrac = (localTime - u - h) / d;
      const p = 1.0 - smoothstep(downFrac);
      const effort = 0.88 - 0.74 * downFrac;
      return {
        t,
        progress: p,
        phase: 'down',
        label: 'ירידה איטית',
        effort,
        contraction: effort,
        cycleIndex,
        elapsed,
        isIsometric: false,
      };
    }
    return {
      t,
      progress: 0.0,
      phase: 'down',
      label: 'ירידה איטית',
      effort: 0.08,
      contraction: 0.08,
      cycleIndex,
      elapsed,
      isIsometric: false,
    };
  }

  /**
   * Modulates rich deep crimson primary & soft coral secondary emissive glow smoothly
   * with phaseInfo.effort so muscle contraction pops with crisp myofibril striations
   * without blowing out into flat neon orange under ACES tone mapping.
   */
  _updateMuscleMaterials(effort) {
    if (this.rankMode && this.rankMap) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.4);
      for (let i = 0; i < ALL_MUSCLE_IDS.length; i++) {
        const id = ALL_MUSCLE_IDS[i];
        const mat = this.muscleMaterials[id];
        const info = this.rankMap[id];
        const tier = info?.tier;
        const isSelected = id === this.selectedRankMuscleId;

        if (tier) {
          mat.color.setHex(tier.threeHex);
          mat.emissive.setHex(isSelected ? tier.threeHex : tier.emissiveHex);
          mat.emissiveIntensity = isSelected
            ? 0.45 + 0.40 * pulse
            : tier.level === 0
            ? 0.05
            : 0.24;
          mat.roughness = isSelected ? Math.max(0.16, tier.roughness - 0.08) : tier.roughness;
          mat.metalness = tier.metalness ?? 0.35;
          mat.bumpScale = isSelected ? 0.024 : 0.017;
        }
      }
      return;
    }

    const p = THEME_PALETTES[this.theme];
    const clamped = Math.max(0, Math.min(1, Number.isFinite(effort) ? effort : 0.5));
    const primaryEmissive = 0.28 + 0.52 * clamped;
    const secondaryEmissive = 0.12 + 0.20 * clamped;

    for (let i = 0; i < ALL_MUSCLE_IDS.length; i++) {
      const id = ALL_MUSCLE_IDS[i];
      const mat = this.muscleMaterials[id];
      if (this.primarySet.has(id)) {
        mat.color.setHex(p.musclePrimary);
        mat.emissive.setHex(p.musclePrimaryEmissive);
        mat.emissiveIntensity = primaryEmissive;
        mat.roughness = 0.42;
        mat.bumpScale = 0.022;
      } else if (this.secondarySet.has(id)) {
        mat.color.setHex(p.muscleSecondary);
        mat.emissive.setHex(p.muscleSecondaryEmissive);
        mat.emissiveIntensity = secondaryEmissive;
        mat.roughness = 0.50;
        mat.bumpScale = 0.018;
      } else {
        mat.color.setHex(p.muscleInactive);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.roughness = 0.64;
        mat.bumpScale = 0.012;
      }
    }
  }

  _stepAnimation(dt) {
    this.elapsed += dt * this.speedMultiplier;

    const animDef = EXERCISE_ANIMATIONS[this.currentAnimId] || EXERCISE_ANIMATIONS.decline_pushup;
    const phaseInfo = this._computePhaseInfo(this.elapsed, animDef);

    if (phaseInfo.label !== this.lastPhaseLabel) {
      this.lastPhaseLabel = phaseInfo.label;
      if (this.onPhaseChange) {
        this.onPhaseChange(phaseInfo.label, phaseInfo);
      }
    }

    resetRigAndProps(this.rig, this.props);
    this._resetExtendedRigAndProps();

    animDef.animate(this.rig, this.props, phaseInfo.t, phaseInfo);
    this._applySmartHandPoseFallbacks();

    const dynamicEffort =
      phaseInfo.effort !== undefined ? phaseInfo.effort : phaseInfo.contraction;
    this._updateMuscleMaterials(dynamicEffort);
  }

  _animate(now) {
    if (this.isDestroyed) return;
    this.rafId = requestAnimationFrame(this._animate);

    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.container.clientWidth === 0 || this.container.clientHeight === 0) {
      return;
    }

    this._stepAnimation(dt);

    if (this.isTransitioningCam) {
      const alpha = 1 - Math.exp(-dt * 6.5);
      this.camera.position.lerp(this.targetCamPos, alpha);
      this.controls.target.lerp(this.targetCamLook, alpha);
      if (
        this.camera.position.distanceToSquared(this.targetCamPos) < 0.0004 &&
        this.controls.target.distanceToSquared(this.targetCamLook) < 0.0004
      ) {
        this.camera.position.copy(this.targetCamPos);
        this.controls.target.copy(this.targetCamLook);
        this.isTransitioningCam = false;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
