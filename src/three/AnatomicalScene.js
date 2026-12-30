import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  EXERCISE_ANIMATIONS,
  RIG_DIMS,
  resetRigAndProps,
  smoothstep,
} from './exerciseAnimations.js?v=19';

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

// 20 bilateral UV atlas regions (5 RGBA 2048x2048 masks, Left & Right split live via bind-pose X)
export const UV_MUSCLE_ORDER = [
  'chest',       // 0  (pack0.r)
  'front_delts', // 1  (pack0.g)
  'side_delts',  // 2  (pack0.b)
  'rear_delts',  // 3  (pack0.a)
  'traps',       // 4  (pack1.r)
  'lats',        // 5  (pack1.g)
  'lower_back',  // 6  (pack1.b)
  'biceps',      // 7  (pack1.a)
  'triceps',     // 8  (pack2.r)
  'forearms',    // 9  (pack2.g)
  'abs',         // 10 (pack2.b)
  'obliques',    // 11 (pack2.a)
  'glutes',      // 12 (pack3.r)
  'quads',       // 13 (pack3.g)
  'hamstrings',  // 14 (pack3.b)
  'calves',      // 15 (pack3.a)
  'tibialis',    // 16 (pack4.r — anterior-lateral shin!)
  'upper_chest', // 17 (pack4.g — clavicular pectoralis major!)
  'abductors',   // 18 (pack4.b — outer hip glute medius / TFL!)
  'adductors',   // 19 (pack4.a — inner thigh!)
];

// Map all 22 app muscle IDs onto the 20 dedicated bilateral UV atlas indices
const APP_ID_TO_UV_INDEX = {
  chest: 0,
  front_delts: 1,
  side_delts: 2,
  rear_delts: 3,
  traps: 4,
  upper_back: 4,
  lats: 5,
  lower_back: 6,
  biceps: 7,
  brachialis: 7,
  triceps: 8,
  forearms: 9,
  abs: 10,
  obliques: 11,
  glutes: 12,
  quads: 13,
  hamstrings: 14,
  calves: 15,
  tibialis: 16,
  upper_chest: 17,
  abductors: 18,
  adductors: 19,
};

// Center-torso stabilizing muscles stay bilateral even during unilateral left-limb demos
const CENTER_CORE_INDICES = new Set([6, 10]); // lower_back, abs

const UNILATERAL_LEFT_ANIMS = new Set([
  'lateral_raise_single',
  'overhead_triceps_single',
  'supported_db_row',
  'step_down',
  'long_lever_bridge',
  'hip_abduction',
  'balance_reach',
]);

// Versioned static asset paths (resolved relative to document root)
const ASSET_VER = 'v5';
const RIGGED_GLB_URL = `./assets/models/mannequin/athletic_male_rigged.glb?${ASSET_VER}`;
const MASK_URLS = [
  `./assets/models/mannequin/masks/masks_pack0_2k.png?${ASSET_VER}`,
  `./assets/models/mannequin/masks/masks_pack1_2k.png?${ASSET_VER}`,
  `./assets/models/mannequin/masks/masks_pack2_2k.png?${ASSET_VER}`,
  `./assets/models/mannequin/masks/masks_pack3_2k.png?${ASSET_VER}`,
  `./assets/models/mannequin/masks/masks_pack4_2k.png?${ASSET_VER}`,
];
const DETAIL_URL = `./assets/models/mannequin/masks/muscle_detail_2k.png?${ASSET_VER}`;
const PICK_URL = `./assets/models/mannequin/masks/muscle_pick_256.png?${ASSET_VER}`;

const THEME_PALETTES = {
  dark: {
    bodyColor: 0x9ca4b0,
    shortsColor: 0x121419,
    exposure: 0.87,
    envIntensity: 0.14,
    hemiSky: 0x8a9ab5,
    hemiGround: 0x07080c,
    hemiIntensity: 0.16,
    keyColor: 0xf3f6fc,
    keyIntensity: 1.78,
    fillColor: 0xa8b8d4,
    fillIntensity: 0.24,
    backKeyColor: 0xf0f3f8,
    backKeyIntensity: 1.52,
    rimLeftColor: 0xb6ceff,
    rimLeftIntensity: 1.05,
    rimRightColor: 0xc2d6ff,
    rimRightIntensity: 0.98,
    floorColor: 0x12161f,
    floorOpacity: 0.56,
    floorRingColor: 0x2a3446,
    shadowOpacity: 0.56,
    propDark: 0x1a1e26,
    propMetal: 0x8b98aa,
    propPad: 0x141820,
    propWood: 0x5c4635,
    propBand: 0x14b8a6,
    matColor: 0x16202e,
    wallColor: 0x1f2531,
    wallFrameColor: 0x141923,
    wallOpacity: 0.90,
  },
  light: {
    bodyColor: 0xb5bcc6,
    shortsColor: 0x181b22,
    exposure: 0.96,
    envIntensity: 0.28,
    hemiSky: 0xffffff,
    hemiGround: 0xc8c0b4,
    hemiIntensity: 0.36,
    keyColor: 0xfffaf2,
    keyIntensity: 1.65,
    fillColor: 0xdce4f0,
    fillIntensity: 0.34,
    backKeyColor: 0xf4f6fa,
    backKeyIntensity: 1.25,
    rimLeftColor: 0xdce8ff,
    rimLeftIntensity: 0.65,
    rimRightColor: 0xfff0d8,
    rimRightIntensity: 0.58,
    floorColor: 0xe6e0d4,
    floorOpacity: 0.64,
    floorRingColor: 0xc2b9aa,
    shadowOpacity: 0.26,
    propDark: 0x2b323e,
    propMetal: 0x9aa4b2,
    propPad: 0x232a36,
    propWood: 0x8b6b4d,
    propBand: 0x0d9488,
    matColor: 0x1c4b5a,
    wallColor: 0xded7c9,
    wallFrameColor: 0xbcb4a5,
    wallOpacity: 0.90,
  },
};

const ALL_BONE_NAMES = [
  'pelvis', 'spineLower', 'spineUpper', 'chest', 'neck', 'head',
  'leftClavicle', 'leftShoulder', 'leftElbow', 'leftHand', 'leftFingers', 'leftFingersMid', 'leftThumb',
  'rightClavicle', 'rightShoulder', 'rightElbow', 'rightHand', 'rightFingers', 'rightFingersMid', 'rightThumb',
  'leftHip', 'leftKnee', 'leftFoot', 'leftToes',
  'rightHip', 'rightKnee', 'rightFoot', 'rightToes',
];

function createKnurlTexture() {
  const size = 128;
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
      const val = Math.max(0, Math.min(255, Math.round(128 + Math.sin((u + v) * TWO_PI * 20) * Math.sin((u - v) * TWO_PI * 20) * 90)));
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
  return tex;
}

function createDarkStudioBgTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(256, 200, 15, 256, 256, 370);
  grad.addColorStop(0.0, '#181b23');
  grad.addColorStop(0.55, '#0c0e13');
  grad.addColorStop(1.0, '#050608');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlaceholderTexture(r = 0, g = 0, b = 0, a = 0) {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Reusable scratch vectors for per-frame scapulohumeral clavicle assist (zero GC)
const _armVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _invClavQuat = new THREE.Quaternion();
const _tmpColor = new THREE.Color();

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

    // Asset & GPU resource tracking
    this._proceduralTextures = [];
    this._handPoseSetThisFrame = { left: false, right: false };
    this._modelLoaded = false;
    this.bodyMesh = null;
    this.shortsMesh = null;
    this._pickPixels = null; // 256x256 Uint8Array (0=none, 1..16 = UV_MUSCLE_ORDER[id-1])
    this._pickWidth = 256;
    this._pickHeight = 256;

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

    // Shader uniforms for all 20 bilateral 2K UV masks (40 L/R independently controllable)
    this._shaderUniforms = {
      uMask0: { value: createPlaceholderTexture(0, 0, 0, 0) },
      uMask1: { value: createPlaceholderTexture(0, 0, 0, 0) },
      uMask2: { value: createPlaceholderTexture(0, 0, 0, 0) },
      uMask3: { value: createPlaceholderTexture(0, 0, 0, 0) },
      uMask4: { value: createPlaceholderTexture(0, 0, 0, 0) },
      uDetail: { value: createPlaceholderTexture(255, 128, 0, 255) },
      uLeftMode: { value: new Float32Array(20) },
      uRightMode: { value: new Float32Array(20) },
      uEffort: { value: 0.65 },
      uIsLight: { value: this.theme === 'light' ? 1.0 : 0.0 },
      uRankMode: { value: 0.0 },
      uRankSelected: { value: -1.0 },
      uRankPulse: { value: 0.5 },
      uRankColors: { value: Array.from({ length: 20 }, () => new THREE.Vector3(0.4, 0.44, 0.52)) },
    };

    // Build Studio PBR Three.js Core
    this._initRendererAndScene();
    this._initLights();
    this._initMaterials();
    this._buildStudioProps();
    this._buildDummyRig(); // Safe synchronous rig placeholder until GLB finishes loading
    this._initControls();
    this._loadRiggedMannequinAndMasks();

    // Debounced rAF ResizeObserver
    this._resizeObserver = new ResizeObserver(() => {
      if (this.isDestroyed || this._resizeRafId !== null) return;
      this._resizeRafId = requestAnimationFrame(() => {
        this._resizeRafId = null;
        if (!this.isDestroyed) this.resize();
      });
    });
    this._resizeObserver.observe(this.container);
    this.resize();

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

    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.06, 30);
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
    this.renderer.toneMappingExposure = THEME_PALETTES[this.theme].exposure;

    // Dark studio radial gradient background texture (used in Dark Mode + Selective Bloom)
    this._darkBgTex = createDarkStudioBgTexture();
    this._proceduralTextures.push(this._darkBgTex);
    this.scene.background = this.theme === 'dark' ? this._darkBgTex : null;

    // Restrained studio PMREM environment so fill never washes out sculpted shadows
    this._pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this._pmremGenerator.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this._envRT = this._pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this._envRT.texture;
    this.scene.environmentIntensity = THEME_PALETTES[this.theme].envIntensity;
    roomEnv.dispose();

    // Selective bloom composer for Dark Mode ONLY (threshold 1.05 > max gray body luminance -> zero body bloom!)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.36, // soft photographic glow on active emissive muscle & rim only
      0.50,
      1.05  // strictly above max satin-gray luminance
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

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

    // Upper front-side soft key light
    this.keyLight = new THREE.DirectionalLight(p.keyColor, p.keyIntensity);
    this.keyLight.position.set(1.85, 3.55, 2.25);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 11;
    const d = 2.1;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.00045;
    this.keyLight.shadow.normalBias = 0.012;
    this.keyLight.shadow.radius = 4;
    this.scene.add(this.keyLight);

    // Low gentle fill
    this.fillLight = new THREE.DirectionalLight(p.fillColor, p.fillIntensity);
    this.fillLight.position.set(-2.4, 1.3, 1.7);
    this.scene.add(this.fillLight);

    // Neutral upper-back sculpting key
    this.backKeyLight = new THREE.DirectionalLight(p.backKeyColor, p.backKeyIntensity);
    this.backKeyLight.position.set(-1.35, 3.35, -2.05);
    this.scene.add(this.backKeyLight);

    // Cool rear-side rim lights grazing silhouette edges cleanly
    this.rimLeftLight = new THREE.DirectionalLight(p.rimLeftColor, p.rimLeftIntensity);
    this.rimLeftLight.position.set(-2.65, 2.25, -0.75);
    this.scene.add(this.rimLeftLight);

    this.rimRightLight = new THREE.DirectionalLight(p.rimRightColor, p.rimRightIntensity);
    this.rimRightLight.position.set(2.65, 2.15, -0.75);
    this.scene.add(this.rimRightLight);
  }

  _initMaterials() {
    const p = THEME_PALETTES[this.theme];
    const knurlTex = createKnurlTexture();
    this._proceduralTextures.push(knurlTex);

    // Approved Gate 3 v5 Satin Medium-Light Gray Body Material + 16-Region Bilateral 2K UV Highlight Shader
    this.bodyMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(p.bodyColor),
      roughness: 0.45,
      metalness: 0.04,
      clearcoat: 0.05,
      clearcoatRoughness: 0.58,
      sheen: 0.14,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0xb8c8e2),
    });

    const u = this._shaderUniforms;
    this.bodyMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vMuscleUv;
           varying float vBindSideX;`
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
           vMuscleUv = uv;
           vBindSideX = position.x;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uMask0;
           uniform sampler2D uMask1;
           uniform sampler2D uMask2;
           uniform sampler2D uMask3;
           uniform sampler2D uMask4;
           uniform sampler2D uDetail;
           uniform float uLeftMode[20];
           uniform float uRightMode[20];
           uniform float uEffort;
           uniform float uIsLight;
           uniform float uRankMode;
           uniform float uRankSelected;
           uniform float uRankPulse;
           uniform vec3 uRankColors[20];
           varying vec2 vMuscleUv;
           varying float vBindSideX;

           // Evaluate combined (primaryMask, secondaryMask) at any UV coordinate for current L/R side
           vec2 evalExerciseMasks(vec2 sampleUv, bool isLeft) {
             vec4 m0 = texture2D(uMask0, sampleUv);
             vec4 m1 = texture2D(uMask1, sampleUv);
             vec4 m2 = texture2D(uMask2, sampleUv);
             vec4 m3 = texture2D(uMask3, sampleUv);
             vec4 m4 = texture2D(uMask4, sampleUv);

             float vals[20];
             vals[0]  = m0.r; vals[1]  = m0.g; vals[2]  = m0.b; vals[3]  = m0.a;
             vals[4]  = m1.r; vals[5]  = m1.g; vals[6]  = m1.b; vals[7]  = m1.a;
             vals[8]  = m2.r; vals[9]  = m2.g; vals[10] = m2.b; vals[11] = m2.a;
             vals[12] = m3.r; vals[13] = m3.g; vals[14] = m3.b; vals[15] = m3.a;
             vals[16] = m4.r; vals[17] = m4.g; vals[18] = m4.b; vals[19] = m4.a;

             float pSum = 0.0;
             float sSum = 0.0;
             for (int i = 0; i < 20; i++) {
               float mode = isLeft ? uLeftMode[i] : uRightMode[i];
               if (mode > 1.5) {
                 pSum += vals[i];
               } else if (mode > 0.5) {
                 sSum += vals[i];
               }
             }
             return vec2(clamp(pSum, 0.0, 1.0), clamp(sSum, 0.0, 1.0));
           }

           // Smooth outer primary glow halo sampled in a clean 8-tap ring around UV
           float evalOuterPrimaryHalo(vec2 centerUv, bool isLeft) {
             float r1 = 0.0042;
             float r2 = 0.0092;
             float h = 0.0;
             h = max(h, evalExerciseMasks(centerUv + vec2( r1,  0.0), isLeft).x);
             h = max(h, evalExerciseMasks(centerUv + vec2(-r1,  0.0), isLeft).x);
             h = max(h, evalExerciseMasks(centerUv + vec2( 0.0,  r1), isLeft).x);
             h = max(h, evalExerciseMasks(centerUv + vec2( 0.0, -r1), isLeft).x);
             float d1 = r1 * 0.707;
             h = max(h, evalExerciseMasks(centerUv + vec2( d1,  d1), isLeft).x);
             h = max(h, evalExerciseMasks(centerUv + vec2(-d1,  d1), isLeft).x);
             h = max(h, evalExerciseMasks(centerUv + vec2( d1, -d1), isLeft).x);
             h = max(h, evalExerciseMasks(centerUv + vec2(-d1, -d1), isLeft).x);

             float h2 = 0.0;
             h2 = max(h2, evalExerciseMasks(centerUv + vec2( r2,  0.0), isLeft).x);
             h2 = max(h2, evalExerciseMasks(centerUv + vec2(-r2,  0.0), isLeft).x);
             h2 = max(h2, evalExerciseMasks(centerUv + vec2( 0.0,  r2), isLeft).x);
             h2 = max(h2, evalExerciseMasks(centerUv + vec2( 0.0, -r2), isLeft).x);
             return clamp(h * 0.72 + h2 * 0.42, 0.0, 1.0);
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec3 detSamp = texture2D(uDetail, vMuscleUv).rgb;
           float bodyAO = detSamp.r;
           float mFiber = detSamp.g;
           float mCore  = detSamp.b;

           // Apply real 2K geometry-derived cavity AO to the satin-gray mannequin
           diffuseColor.rgb *= mix(1.0, bodyAO, 0.88);

           bool isLeftSide = (vBindSideX >= 0.0);
           float activePrimary = 0.0;
           float activeSecondary = 0.0;
           float rankBestMask = 0.0;
           int rankBestIdx = -1;
           vec3 rankBestColor = vec3(0.4, 0.44, 0.52);

           if (uRankMode > 0.5) {
             vec4 m0 = texture2D(uMask0, vMuscleUv);
             vec4 m1 = texture2D(uMask1, vMuscleUv);
             vec4 m2 = texture2D(uMask2, vMuscleUv);
             vec4 m3 = texture2D(uMask3, vMuscleUv);
             vec4 m4 = texture2D(uMask4, vMuscleUv);
             float vals[20];
             // Keep upper_chest cleanly layered over chest & abductors/adductors cleanly separated in Rank mode
             vals[0]  = m0.r * (1.0 - m4.g * 0.85);
             vals[1]  = m0.g; vals[2]  = m0.b; vals[3]  = m0.a;
             vals[4]  = m1.r; vals[5]  = m1.g; vals[6]  = m1.b; vals[7]  = m1.a;
             vals[8]  = m2.r; vals[9]  = m2.g; vals[10] = m2.b; vals[11] = m2.a;
             vals[12] = m3.r * (1.0 - m4.b * 0.85);
             vals[13] = m3.g * (1.0 - m4.a * 0.85);
             vals[14] = m3.b; vals[15] = m3.a;
             vals[16] = m4.r; vals[17] = m4.g; vals[18] = m4.b; vals[19] = m4.a;

             vec3 blendedCol = vec3(0.0);
             float totalW = 0.0;
             for (int i = 0; i < 20; i++) {
               if (vals[i] > 0.02) {
                 blendedCol += uRankColors[i] * vals[i];
                 totalW += vals[i];
                 if (vals[i] > rankBestMask) {
                   rankBestMask = vals[i];
                   rankBestIdx = i;
                   rankBestColor = uRankColors[i];
                 }
               }
             }
             if (totalW > 0.02) {
               vec3 rCol = (blendedCol / totalW) * mix(0.84, 1.15, mFiber) * mix(1.0, bodyAO, 0.72);
               diffuseColor.rgb = mix(diffuseColor.rgb, rCol, clamp(totalW, 0.0, 1.0));
             }
           } else {
             vec2 ms = evalExerciseMasks(vMuscleUv, isLeftSide);
             activePrimary = ms.x;
             activeSecondary = ms.y * (1.0 - activePrimary);

             // Primary: Approved Gate 3 v5 deep red-orange edges -> warm orange-yellow belly center!
             vec3 colDeepEdge = vec3(0.42, 0.012, 0.002);
             vec3 colMidRed   = vec3(0.86, 0.072, 0.005);
             vec3 colWarmCore = vec3(1.00, 0.285, 0.016);
             float coreMix = clamp(mCore * 1.15 + (mFiber - 0.5) * 0.22, 0.0, 1.0);
             vec3 primCol = mix(colDeepEdge, colMidRed, smoothstep(0.0, 0.48, coreMix));
             primCol = mix(primCol, colWarmCore, smoothstep(0.42, 1.0, coreMix));
             primCol *= mix(0.80, 1.16, mFiber) * mix(1.0, bodyAO, 0.72);

             // Secondary: Softer warm coral-terracotta (clear visual hierarchy vs primary!)
             vec3 secCol = mix(vec3(0.48, 0.09, 0.04), vec3(0.76, 0.20, 0.08), coreMix);
             secCol *= mix(0.86, 1.12, mFiber) * mix(1.0, bodyAO, 0.78);

             diffuseColor.rgb = mix(diffuseColor.rgb, secCol, activeSecondary * 0.82);
             diffuseColor.rgb = mix(diffuseColor.rgb, primCol, activePrimary);
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           roughnessFactor = mix(roughnessFactor, 0.54, max(activePrimary, activeSecondary * 0.5));`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           if (uRankMode > 0.5) {
             if (rankBestIdx >= 0 && rankBestMask > 0.05) {
               vec3 rc = rankBestColor;
               bool isSel = (abs(float(rankBestIdx) - uRankSelected) < 0.25);
               float selRim = smoothstep(0.10, 0.46, rankBestMask) * (1.0 - smoothstep(0.48, 0.85, rankBestMask));
               float emStr = isSel ? (0.36 + 0.34 * uRankPulse) : 0.16;
               totalEmissiveRadiance += rc * rankBestMask * emStr * mix(0.88, 1.14, mFiber);
               if (isSel) {
                 totalEmissiveRadiance += (rc * 1.4 + vec3(0.65, 0.85, 1.25)) * selRim * (0.65 + 0.45 * uRankPulse);
               }
             }
           } else {
             float dyn = 0.70 + 0.30 * uEffort;
             float bloomScale = mix(1.0, 0.48, uIsLight);

             // Primary warm internal glow
             if (activePrimary > 0.01) {
               vec3 warmGlow = mix(vec3(0.55, 0.022, 0.003), vec3(1.22, 0.260, 0.015), mCore);
               totalEmissiveRadiance += warmGlow * activePrimary * (0.14 + 0.62 * mCore) * mix(0.84, 1.16, mFiber) * 0.66 * dyn * bloomScale;

               // Thin bright rim right on the primary muscle border
               float thinRim = smoothstep(0.10, 0.44, activePrimary) * (1.0 - smoothstep(0.46, 0.80, activePrimary));
               totalEmissiveRadiance += vec3(0.95, 1.55, 2.55) * thinRim * 0.78 * dyn * bloomScale;
             }

             // Soft blue-violet outer glow strictly OUTSIDE active primary border (Dark Mode signature polish!)
             if (uIsLight < 0.5 && activePrimary < 0.75) {
               float outerH = evalOuterPrimaryHalo(vMuscleUv, isLeftSide);
               float outsideOnly = outerH * (1.0 - smoothstep(0.12, 0.52, activePrimary));
               if (outsideOnly > 0.01) {
                 vec3 bvGlow = mix(vec3(0.20, 0.44, 1.85), vec3(0.58, 0.26, 1.75), 0.42);
                 totalEmissiveRadiance += bvGlow * pow(outsideOnly, 1.25) * 0.88 * dyn;
               }
             }

             // Secondary subtle warm glow (no blue rim)
             if (activeSecondary > 0.01) {
               totalEmissiveRadiance += vec3(0.75, 0.14, 0.04) * activeSecondary * (0.14 + 0.28 * mCore) * 0.45 * dyn * bloomScale;
             }
           }`
        );
    };

    // Separate Matte-Black Athletic Shorts Material (turns subtly smoky-translucent ONLY when glutes are active!)
    this.shortsMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(p.shortsColor),
      roughness: 0.76,
      metalness: 0.03,
      sheen: 0.22,
      sheenRoughness: 0.70,
      sheenColor: new THREE.Color(0x2d3444),
      transparent: false,
      opacity: 1.0,
    });

    // Studio & High-Grade PBR Prop Materials
    this.floorMat = new THREE.MeshStandardMaterial({
      color: p.floorColor,
      roughness: 0.88,
      metalness: 0.04,
      transparent: true,
      opacity: p.floorOpacity,
    });
    this.floorRingMat = new THREE.MeshBasicMaterial({
      color: p.floorRingColor,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    this.propDarkMat = new THREE.MeshStandardMaterial({
      color: p.propDark,
      roughness: 0.44,
      metalness: 0.52,
    });
    this.propMetalMat = new THREE.MeshStandardMaterial({
      color: p.propMetal,
      roughness: 0.24,
      metalness: 0.86,
      bumpMap: knurlTex,
      bumpScale: 0.003,
    });
    this.propChromeMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.92,
    });
    this.propPadMat = new THREE.MeshStandardMaterial({
      color: p.propPad,
      roughness: 0.76,
      metalness: 0.04,
    });
    this.propRubberTreadMat = new THREE.MeshStandardMaterial({
      color: p.propPad,
      roughness: 0.84,
      bumpMap: knurlTex,
      bumpScale: 0.005,
      metalness: 0.04,
    });
    this.propWoodMat = new THREE.MeshStandardMaterial({
      color: p.propWood,
      roughness: 0.66,
      metalness: 0.04,
    });
    this.propBandMat = new THREE.MeshStandardMaterial({
      color: p.propBand,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.matExerciseMat = new THREE.MeshStandardMaterial({
      color: p.matColor,
      roughness: 0.88,
      metalness: 0.03,
    });
    this.wallMat = new THREE.MeshStandardMaterial({
      color: p.wallColor,
      roughness: 0.84,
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

    // 1. Studio Floor Disc + Rings + Soft Grounded Contact Shadow Catcher
    const floorGroup = new THREE.Group();
    const floorDisc = new THREE.Mesh(new THREE.CircleGeometry(3.25, 72), this.floorMat);
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.receiveShadow = true;
    floorGroup.add(floorDisc);

    const shadowCatcher = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 56),
      new THREE.ShadowMaterial({ opacity: THEME_PALETTES[this.theme].shadowOpacity })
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

    // 4. High Pull-Up Bar (y = 2.22)
    const pullupBar = new THREE.Group();
    const highY = RIG_DIMS.BAR_HIGH_Y;
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 1.46, 22), this.propMetalMat);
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

    // 5. Low Bar (y = 0.92 for Inverted Rows)
    const lowBar = new THREE.Group();
    const lowY = RIG_DIMS.BAR_LOW_Y;
    const lowCross = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 1.38, 22), this.propMetalMat);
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

    // 6. Parallel Dip Bars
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

    // 7. Architectural Studio Wall
    const wallGroup = new THREE.Group();
    const wallW = 2.04, wallH = 2.22, wallD = 0.08;
    const wallPanel = new THREE.Mesh(new THREE.BoxGeometry(wallW, wallH, wallD), this.wallMat);
    wallPanel.position.set(0, wallH / 2, 0);
    wallPanel.castShadow = true;
    wallPanel.receiveShadow = true;
    wallGroup.add(wallPanel);

    const pilasterGeo = new THREE.BoxGeometry(0.052, wallH + 0.02, wallD + 0.022);
    for (const sx of [-1, 1]) {
      const pilaster = new THREE.Mesh(pilasterGeo, this.wallFrameMat);
      pilaster.position.set(sx * (wallW / 2 + 0.02), (wallH + 0.02) / 2, 0);
      pilaster.castShadow = true;
      pilaster.receiveShadow = true;
      wallGroup.add(pilaster);
    }
    const topCornice = new THREE.Mesh(new THREE.BoxGeometry(wallW + 0.12, 0.045, wallD + 0.026), this.wallFrameMat);
    topCornice.position.set(0, wallH + 0.022, 0);
    wallGroup.add(topCornice);
    const wallBaseboard = new THREE.Mesh(new THREE.BoxGeometry(wallW + 0.10, 0.055, wallD + 0.018), this.wallFrameMat);
    wallBaseboard.position.set(0, 0.0275, 0);
    wallGroup.add(wallBaseboard);

    wallGroup.position.set(0, 0, RIG_DIMS.WALL_FRONT_Z - wallD / 2);
    wallGroup.visible = false;
    this.scene.add(wallGroup);
    this.props.wall = wallGroup;

    // 8. Doorway Frame Post (for leaning single-arm lateral raises)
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

    const gripRail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.10, 18), this.propMetalMat);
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
    doorPost.add(postBase);

    doorPost.position.set(-0.52, 0, 0);
    doorPost.visible = false;
    this.scene.add(doorPost);
    this.props.doorPost = doorPost;

    // 9. Padded Chair Backrest
    const chairBack = new THREE.Group();
    const backCushion = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.50, 0.056), this.propPadMat);
    backCushion.position.set(0, 0.74, 0.018);
    backCushion.rotation.x = -0.05;
    backCushion.castShadow = true;
    backCushion.receiveShadow = true;
    chairBack.add(backCushion);

    const topBolster = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.37, 16), this.propPadMat);
    topBolster.rotation.z = Math.PI / 2;
    topBolster.position.set(0, 0.99, 0.006);
    chairBack.add(topBolster);

    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.018), this.propDarkMat);
    backPlate.position.set(0, 0.74, -0.016);
    backPlate.rotation.x = -0.05;
    chairBack.add(backPlate);

    const spinePost = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.76, 0.044), this.propDarkMat);
    spinePost.position.set(0, 0.38, -0.046);
    spinePost.castShadow = true;
    chairBack.add(spinePost);

    const chairFoot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.026, 0.20), this.propDarkMat);
    chairFoot.position.set(0, 0.013, -0.05);
    chairBack.add(chairFoot);

    chairBack.position.set(0, 0, -0.22);
    chairBack.visible = false;
    this.scene.add(chairBack);
    this.props.chairBack = chairBack;

    // 10. Low 10cm Step Block
    const lowStep = new THREE.Group();
    const stepH = 0.10;
    const riserBody = new THREE.Mesh(new THREE.BoxGeometry(0.56, stepH - 0.016, 0.38), this.propWoodMat);
    riserBody.position.set(0, (stepH - 0.016) / 2, 0);
    riserBody.castShadow = true;
    riserBody.receiveShadow = true;
    lowStep.add(riserBody);

    const treadTop = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.016, 0.36), this.propRubberTreadMat);
    treadTop.position.set(0, stepH - 0.008, 0);
    treadTop.receiveShadow = true;
    lowStep.add(treadTop);

    const stepBaseTrim = new THREE.Mesh(new THREE.BoxGeometry(0.575, 0.014, 0.395), this.propDarkMat);
    stepBaseTrim.position.set(0, 0.007, 0);
    lowStep.add(stepBaseTrim);

    lowStep.visible = false;
    this.scene.add(lowStep);
    this.props.lowStep = lowStep;

    // 11. Dynamic Resistance Band
    const band = new THREE.Group();
    const anchorMesh = new THREE.Group();
    const anchorRing = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.008, 12, 22), this.propDarkMat);
    anchorRing.rotation.x = Math.PI / 2;
    anchorMesh.add(anchorRing);
    const anchorKnot = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), this.propBandMat);
    anchorMesh.add(anchorKnot);
    band.add(anchorMesh);

    const strandGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 1.0, 10);
    const leftStrand = new THREE.Mesh(strandGeo, this.propBandMat);
    const rightStrand = new THREE.Mesh(strandGeo, this.propBandMat);
    leftStrand.castShadow = true;
    rightStrand.castShadow = true;
    band.add(leftStrand, rightStrand);

    const makeBandHandle = () => {
      const h = new THREE.Group();
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.112, 14), this.propPadMat);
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
    band.add(leftHandle, rightHandle);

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
        _bandHandleAxis.set(0, 1, 0).addScaledVector(_bandDir, -_bandDir.y);
        if (_bandHandleAxis.lengthSq() < 1e-4) _bandHandleAxis.set(1, 0, 0);
        else _bandHandleAxis.normalize();
        _bandQuat.setFromUnitVectors(_bandUp, _bandHandleAxis);
        handleMesh.quaternion.copy(_bandQuat);
        handleMesh.visible = true;
      } else {
        strandMesh.visible = false;
        handleMesh.visible = false;
      }
    };

    band.updateStrands = (anchorWorldVec3, leftHandWorldVec3, rightHandWorldVec3) => {
      anchorMesh.position.copy(anchorWorldVec3);
      positionStrand(leftStrand, leftHandle, anchorWorldVec3, leftHandWorldVec3);
      positionStrand(rightStrand, rightHandle, anchorWorldVec3, rightHandWorldVec3);
    };
    band.visible = false;
    this.scene.add(band);
    this.props.band = band;

    // 12. Realistic Stacked-Plate Dumbbells (handle along local Y to match exerciseAnimations.js!)
    this.props.leftDumbbell = this._createDumbbellMesh();
    this.props.rightDumbbell = this._createDumbbellMesh();
  }

  _createDumbbellMesh() {
    const db = new THREE.Group();
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.28, 20),
      this.propChromeMat
    );
    handle.castShadow = true;
    db.add(handle);

    const plateSpecs = [
      { y: 0.078, r: 0.078, t: 0.022, mat: this.propDarkMat },
      { y: 0.103, r: 0.064, t: 0.018, mat: this.propDarkMat },
      { y: 0.123, r: 0.028, t: 0.016, mat: this.propChromeMat },
    ];
    for (const s of [-1, 1]) {
      for (const ps of plateSpecs) {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(ps.r, ps.r, ps.t, 26), ps.mat);
        plate.position.y = s * ps.y;
        plate.castShadow = true;
        plate.receiveShadow = true;
        db.add(plate);
      }
    }
    db.visible = false;
    return db;
  }

  _buildDummyRig() {
    const rig = { root: new THREE.Group(), allJoints: [] };
    for (const name of ALL_BONE_NAMES) {
      const g = new THREE.Group();
      g.name = name;
      g.userData.restPos = new THREE.Vector3();
      rig.root.add(g);
      rig[name] = g;
      rig.allJoints.push(g);
    }
    rig.setHandPose = () => {};
    this.rig = rig;
  }

  _attachHandPoseHelper(rig) {
    const applyOne = (side, mode) => {
      const isLeft = side === 'left';
      const sign = isLeft ? -1 : 1;
      const fg = isLeft ? rig.leftFingers : rig.rightFingers;
      const fm = isLeft ? rig.leftFingersMid : rig.rightFingersMid;
      const th = isLeft ? rig.leftThumb : rig.rightThumb;
      if (!fg || !fm || !th) return;

      if (mode === 'grip') {
        // Real closed fist curling tightly around dumbbell handles & gym bars!
        fg.rotation.set(0, 0, sign * 1.45);
        fm.rotation.set(0, 0, sign * 1.32);
        th.rotation.set(-0.38, -sign * 0.30, sign * 0.82);
      } else if (mode === 'flat' || mode === 'open') {
        fg.rotation.set(0, 0, 0);
        fm.rotation.set(0, 0, 0);
        th.rotation.set(0, 0, 0);
      } else {
        // Relaxed athletic neutral fingers
        fg.rotation.set(0, 0, sign * 0.24);
        fm.rotation.set(0, 0, sign * 0.20);
        th.rotation.set(-0.10, -sign * 0.12, sign * 0.20);
      }
    };

    rig.setHandPose = (side = 'both', mode = 'neutral', isFallback = false) => {
      if (side === 'both' || side === 'left') {
        applyOne('left', mode);
        if (!isFallback) this._handPoseSetThisFrame.left = true;
      }
      if (side === 'both' || side === 'right') {
        applyOne('right', mode);
        if (!isFallback) this._handPoseSetThisFrame.right = true;
      }
    };
  }

  _loadRiggedMannequinAndMasks() {
    const loader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();

    const retry = async (fn, attempts = 3) => {
      let lastErr;
      for (let i = 0; i < attempts; i++) {
        try {
          return await fn();
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 180 * (i + 1)));
        }
      }
      throw lastErr;
    };

    const loadTex = (url) =>
      retry(() => new Promise((resolve, reject) => texLoader.load(url, resolve, undefined, reject)));

    const loadGlb = (url) =>
      retry(() => new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject)));

    const loadPickPixels = (url) =>
      retry(
        () =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              const c = document.createElement('canvas');
              c.width = img.width;
              c.height = img.height;
              const ctx = c.getContext('2d');
              ctx.drawImage(img, 0, 0);
              const data = ctx.getImageData(0, 0, img.width, img.height).data;
              const ids = new Uint8Array(img.width * img.height);
              for (let i = 0; i < ids.length; i++) ids[i] = data[i * 4];
              resolve({ ids, width: img.width, height: img.height });
            };
            img.onerror = reject;
            img.src = url;
          })
      ).catch(() => null);

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const configureTex = (tex) => {
      tex.flipY = false;
      tex.colorSpace = THREE.NoColorSpace;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
      this._proceduralTextures.push(tex);
      return tex;
    };

    // Load sequentially in tiny resilient batches (never saturates mobile/dev sockets!)
    (async () => {
      try {
        const gltf = await loadGlb(RIGGED_GLB_URL);
        if (this.isDestroyed) return;

        const root = gltf.scene;
        const bonesByName = {};
        const allJoints = [];

        root.traverse((obj) => {
          if (obj.isBone) {
            bonesByName[obj.name] = obj;
            obj.userData.restPos = obj.position.clone();
            allJoints.push(obj);
          }
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            obj.frustumCulled = false;
            if (obj.name === 'AthleticShorts') {
              obj.material = this.shortsMat;
              this.shortsMesh = obj;
            } else {
              obj.material = this.bodyMat;
              this.bodyMesh = obj;
            }
          }
        });

        const rig = { root, allJoints, ...bonesByName };
        this._attachHandPoseHelper(rig);
        if (rig.leftHand) rig.leftHand.add(this.props.leftDumbbell);
        if (rig.rightHand) rig.rightHand.add(this.props.rightDumbbell);

        this.rig = rig;
        this.scene.add(root);
        this._modelLoaded = true;
        this._syncMuscleUniforms();
        this._stepAnimation(0);

        // Now load detail + 4 mask packs + pick map cleanly (2 at a time with retry!)
        const [detTex, m0] = await Promise.all([loadTex(DETAIL_URL), loadTex(MASK_URLS[0])]);
        if (this.isDestroyed) return;
        this._shaderUniforms.uDetail.value = configureTex(detTex);
        this._shaderUniforms.uMask0.value = configureTex(m0);

        const [m1, m2] = await Promise.all([loadTex(MASK_URLS[1]), loadTex(MASK_URLS[2])]);
        if (this.isDestroyed) return;
        this._shaderUniforms.uMask1.value = configureTex(m1);
        this._shaderUniforms.uMask2.value = configureTex(m2);

        const [m3, m4] = await Promise.all([loadTex(MASK_URLS[3]), loadTex(MASK_URLS[4])]);
        if (this.isDestroyed) return;
        this._shaderUniforms.uMask3.value = configureTex(m3);
        this._shaderUniforms.uMask4.value = configureTex(m4);

        const pickData = await loadPickPixels(PICK_URL);
        if (this.isDestroyed) return;

        if (pickData) {
          this._pickPixels = pickData.ids;
          this._pickWidth = pickData.width;
          this._pickHeight = pickData.height;
        }
        this._syncMuscleUniforms();
      } catch (err) {
        console.error('Failed to load rigged mannequin assets:', err);
      }
    })();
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
     PUBLIC API (100% Backward-Compatible with src/app.js)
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

    this._syncMuscleUniforms();
    this._stepAnimation(0);
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    const p = THEME_PALETTES[this.theme];

    this.scene.background = this.theme === 'dark' ? this._darkBgTex : null;
    this.scene.environmentIntensity = p.envIntensity;
    this.renderer.toneMappingExposure = p.exposure;
    this._shaderUniforms.uIsLight.value = this.theme === 'light' ? 1.0 : 0.0;

    this.bodyMat.color.setHex(p.bodyColor);
    this.shortsMat.color.setHex(p.shortsColor);

    this.floorMat.color.setHex(p.floorColor);
    this.floorMat.opacity = p.floorOpacity;
    this.floorRingMat.color.setHex(p.floorRingColor);
    if (this._shadowCatcher) this._shadowCatcher.material.opacity = p.shadowOpacity;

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
    this.fillLight.color.setHex(p.fillColor);
    this.fillLight.intensity = p.fillIntensity;
    this.backKeyLight.color.setHex(p.backKeyColor);
    this.backKeyLight.intensity = p.backKeyIntensity;
    this.rimLeftLight.color.setHex(p.rimLeftColor);
    this.rimLeftLight.intensity = p.rimLeftIntensity;
    this.rimRightLight.color.setHex(p.rimRightColor);
    this.rimRightLight.intensity = p.rimRightIntensity;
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
    this._syncMuscleUniforms();
  }

  updateRankData(rankMap, selectedMuscleId) {
    if (!this.rankMode) return;
    if (rankMap) this.rankMap = rankMap;
    if (selectedMuscleId !== undefined) this.selectedRankMuscleId = selectedMuscleId;
    this._syncMuscleUniforms();
  }

  setRankCameraSide(side = 'front') {
    this.rankCameraSide = side === 'back' ? 'back' : 'front';
    const z = this.rankCameraSide === 'back' ? -3.05 : 3.05;
    const x = this.rankCameraSide === 'back' ? -0.22 : 0.22;
    this.baseCamPos.set(x, 1.05, z);
    this.baseCamLook.set(0.0, 0.92, 0.0);
    this._updateFramedDefaults();
    this.targetCamPos.copy(this.defaultCamPos);
    this.targetCamLook.copy(this.defaultCamLook);
    this.isTransitioningCam = true;
  }

  _pickMuscleAtClientPoint(clientX, clientY) {
    if (!this.renderer || !this.camera || !this.bodyMesh) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this._pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._pointerNdc, this.camera);

    const targets = this.shortsMesh ? [this.bodyMesh, this.shortsMesh] : [this.bodyMesh];
    const hits = this._raycaster.intersectObjects(targets, false);
    for (const h of hits) {
      if (h.object === this.shortsMesh) {
        return 'glutes';
      }
      if (h.object === this.bodyMesh && h.uv && this._pickPixels) {
        const px = Math.max(0, Math.min(this._pickWidth - 1, Math.floor(h.uv.x * (this._pickWidth - 1))));
        const py = Math.max(0, Math.min(this._pickHeight - 1, Math.floor(h.uv.y * (this._pickHeight - 1))));
        const idNum = this._pickPixels[py * this._pickWidth + px];
        if (idNum >= 1 && idNum <= UV_MUSCLE_ORDER.length) {
          return UV_MUSCLE_ORDER[idNum - 1];
        }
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
      if (dx * dx + dy * dy > 49) return;
      const hitId = this._pickMuscleAtClientPoint(e.clientX, e.clientY);
      if (hitId) {
        this.selectedRankMuscleId = hitId;
        this._syncMuscleUniforms();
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
    if (this.composer) this.composer.setSize(width, height);

    this._updateFramedDefaults();
    const newBoost = this._lastAspectBoost;

    if (Math.abs(newBoost - prevBoost) > 0.005) {
      if (this.isTransitioningCam) {
        this.targetCamPos.copy(this.defaultCamPos);
        this.targetCamLook.copy(this.defaultCamLook);
      } else if (this.controls) {
        const ratio = newBoost / prevBoost;
        this.camera.position.sub(this.controls.target).multiplyScalar(ratio).add(this.controls.target);
        this.controls.update();
      }
    }
  }

  destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;

    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this._resizeRafId !== null) cancelAnimationFrame(this._resizeRafId);
    if (this._resizeObserver) this._resizeObserver.disconnect();
    if (this.controls) this.controls.dispose();
    if (this.composer) this.composer.dispose();

    for (const tex of this._proceduralTextures) {
      if (tex) tex.dispose();
    }
    this._proceduralTextures = [];

    if (this._envRT) this._envRT.dispose();
    if (this._pmremGenerator) this._pmremGenerator.dispose();

    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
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
     INTERNAL UNIFORM SYNC, AUTOMATIC CLAVICLE RHYTHM & ANIMATION LOOP
     ========================================================================= */

  _syncMuscleUniforms() {
    const u = this._shaderUniforms;
    const leftArr = u.uLeftMode.value;
    const rightArr = u.uRightMode.value;
    leftArr.fill(0);
    rightArr.fill(0);

    if (this.rankMode && this.rankMap) {
      u.uRankMode.value = 1.0;
      const selIdx = APP_ID_TO_UV_INDEX[this.selectedRankMuscleId];
      u.uRankSelected.value = selIdx !== undefined ? selIdx : -1.0;

      // Populate linear RGB color for each of the 16 bilateral UV regions from rankMap
      const rankVecs = u.uRankColors.value;
      for (let i = 0; i < UV_MUSCLE_ORDER.length; i++) {
        const regionId = UV_MUSCLE_ORDER[i];
        const info = this.rankMap[regionId];
        const hex = info?.tier?.threeHex ?? 0x5c697a;
        _tmpColor.setHex(hex); // Three.js Color stores linear RGB automatically!
        rankVecs[i].set(_tmpColor.r, _tmpColor.g, _tmpColor.b);
      }

      // Reveal glutes & abductors tiers cleanly through compression shorts in Rank Explorer!
      this.shortsMat.transparent = true;
      this.shortsMat.opacity = 0.26;
      this.shortsMat.depthWrite = false;
      this.shortsMat.needsUpdate = true;
      return;
    }

    u.uRankMode.value = 0.0;
    const isUnilateralLeft = UNILATERAL_LEFT_ANIMS.has(this.currentAnimId);

    // Secondary muscles = 1.0, Primary muscles = 2.0 (primary overrides secondary on shared region)
    for (const id of this.secondarySet) {
      const idx = APP_ID_TO_UV_INDEX[id];
      if (idx === undefined) continue;
      leftArr[idx] = Math.max(leftArr[idx], 1.0);
      if (!isUnilateralLeft || CENTER_CORE_INDICES.has(idx)) {
        rightArr[idx] = Math.max(rightArr[idx], 1.0);
      }
    }
    for (const id of this.primarySet) {
      const idx = APP_ID_TO_UV_INDEX[id];
      if (idx === undefined) continue;
      leftArr[idx] = 2.0;
      if (!isUnilateralLeft || CENTER_CORE_INDICES.has(idx)) {
        rightArr[idx] = 2.0;
      }
    }

    // Keep shorts 100% solid matte black unless glutes [12] or abductors [18] are PRIMARY
    const hipPrimary = leftArr[12] > 1.5 || rightArr[12] > 1.5 || leftArr[18] > 1.5 || rightArr[18] > 1.5;
    if (this.shortsMat.transparent !== hipPrimary) {
      this.shortsMat.transparent = hipPrimary;
      this.shortsMat.opacity = hipPrimary ? 0.22 : 1.0;
      this.shortsMat.depthWrite = !hipPrimary;
      this.shortsMat.needsUpdate = true;
    }
  }

  /**
   * Automatic Scapulohumeral Rhythm for all exercises:
   * If an animation raised leftShoulder or rightShoulder without explicitly posing leftClavicle/rightClavicle,
   * smoothly transfer ~20% of arm elevation into clavicle lift and counter-rotate the shoulder so the arm's
   * world orientation stays identical while eliminating any upper-trap/shoulder step!
   */
  _applyAutoClavicleRhythm() {
    if (!this.rig?.leftClavicle || !this.rig?.rightClavicle) return;

    const adjustSide = (clav, shoulder, sign) => {
      // Skip if animation already explicitly posed the clavicle
      if (Math.abs(clav.rotation.z) > 0.005 || Math.abs(clav.rotation.y) > 0.005) return;

      // Measure how high the humerus (-Y in shoulder local space) points upward in chest space
      _armVec.set(0, -1, 0).applyQuaternion(shoulder.quaternion);
      // _armVec.y ranges from -1 (arm straight down) -> 0 (horizontal 90°) -> +1 (overhead 180°)
      const elev = Math.max(0, _armVec.y + 0.35) / 1.35; // starts gently above ~20° abduction
      if (elev < 0.01) return;

      const clavAngle = sign * Math.min(0.28, elev * 0.28);
      clav.rotation.set(0, 0, clavAngle);
      // Counter-rotate shoulder around Z in parent frame so arm keeps exact world direction!
      _invClavQuat.setFromAxisAngle(_armVec.set(0, 0, 1), -clavAngle);
      _tmpQuat.copy(_invClavQuat).multiply(shoulder.quaternion);
      shoulder.quaternion.copy(_tmpQuat);
    };

    adjustSide(this.rig.leftClavicle, this.rig.leftShoulder, +1);
    adjustSide(this.rig.rightClavicle, this.rig.rightShoulder, -1);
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
      if (this.rig.setHandPose) this.rig.setHandPose('both', 'neutral', true);
    }
  }

  _applySmartHandPoseFallbacks() {
    const p = this.props;
    const barGripActive = Boolean(
      p.pullupBar?.visible || p.lowBar?.visible || p.dipBars?.visible || p.band?.visible
    );
    if (!this._handPoseSetThisFrame.left && (barGripActive || p.leftDumbbell?.visible)) {
      this.rig.setHandPose('left', 'grip', true);
    }
    if (!this._handPoseSetThisFrame.right && (barGripActive || p.rightDumbbell?.visible || p.doorPost?.visible)) {
      this.rig.setHandPose('right', 'grip', true);
    }
  }

  _computePhaseInfo(elapsed, animDef) {
    if (this.isIsometric || animDef.order === 'iso') {
      const isoCycle = 4.0;
      const t = (elapsed % isoCycle) / isoCycle;
      const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
      const effort = 0.70 + 0.30 * pulse;
      return {
        t, progress: 1.0, phase: 'iso', label: 'החזקה איזומטרית',
        effort, contraction: effort, cycleIndex: Math.floor(elapsed / isoCycle), elapsed, isIsometric: true,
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
        return { t, progress: p, phase: 'down', label: 'ירידה איטית', effort, contraction: effort, cycleIndex, elapsed, isIsometric: false };
      }
      if (localTime < d + h) {
        return { t, progress: 1.0, phase: 'hold', label: 'עצירה', effort: 1.0, contraction: 1.0, cycleIndex, elapsed, isIsometric: false };
      }
      if (localTime < d + h + u) {
        const upFrac = (localTime - d - h) / u;
        const p = 1.0 - smoothstep(upFrac);
        const effort = 0.95 - 0.72 * upFrac;
        return { t, progress: p, phase: 'up', label: 'עלייה', effort, contraction: effort, cycleIndex, elapsed, isIsometric: false };
      }
      return { t, progress: 0.0, phase: 'up', label: 'עלייה', effort: 0.12, contraction: 0.12, cycleIndex, elapsed, isIsometric: false };
    }

    if (localTime < u) {
      const p = smoothstep(localTime / u);
      const effort = 0.18 + 0.78 * p;
      return { t, progress: p, phase: 'up', label: 'עלייה', effort, contraction: effort, cycleIndex, elapsed, isIsometric: false };
    }
    if (localTime < u + h) {
      return { t, progress: 1.0, phase: 'hold', label: 'עצירה', effort: 1.0, contraction: 1.0, cycleIndex, elapsed, isIsometric: false };
    }
    if (localTime < u + h + d) {
      const downFrac = (localTime - u - h) / d;
      const p = 1.0 - smoothstep(downFrac);
      const effort = 0.88 - 0.74 * downFrac;
      return { t, progress: p, phase: 'down', label: 'ירידה איטית', effort, contraction: effort, cycleIndex, elapsed, isIsometric: false };
    }
    return { t, progress: 0.0, phase: 'down', label: 'ירידה איטית', effort: 0.08, contraction: 0.08, cycleIndex, elapsed, isIsometric: false };
  }

  _stepAnimation(dt) {
    this.elapsed += dt * this.speedMultiplier;

    const animDef = EXERCISE_ANIMATIONS[this.currentAnimId] || EXERCISE_ANIMATIONS.decline_pushup;
    const phaseInfo = this._computePhaseInfo(this.elapsed, animDef);

    if (phaseInfo.label !== this.lastPhaseLabel) {
      this.lastPhaseLabel = phaseInfo.label;
      if (this.onPhaseChange) this.onPhaseChange(phaseInfo.label, phaseInfo);
    }

    if (!this._modelLoaded) return;

    resetRigAndProps(this.rig, this.props);
    this._resetExtendedRigAndProps();

    animDef.animate(this.rig, this.props, phaseInfo.t, phaseInfo);
    this._applyAutoClavicleRhythm();
    this._applySmartHandPoseFallbacks();

    const dynamicEffort = phaseInfo.effort !== undefined ? phaseInfo.effort : phaseInfo.contraction;
    this._shaderUniforms.uEffort.value = Math.max(0, Math.min(1, Number.isFinite(dynamicEffort) ? dynamicEffort : 0.65));
    this._shaderUniforms.uRankPulse.value = 0.5 + 0.5 * Math.sin(this.elapsed * 3.4);
  }

  _animate(now) {
    if (this.isDestroyed) return;
    this.rafId = requestAnimationFrame(this._animate);

    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.container.clientWidth === 0 || this.container.clientHeight === 0) return;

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

    // Dark Mode uses selective UnrealBloomPass (bloom strictly above gray body luminance);
    // Light Mode renders directly over the warm alabaster UI card cleanly.
    if (this.theme === 'dark' && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
