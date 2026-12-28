import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  EXERCISE_ANIMATIONS,
  RIG_DIMS,
  resetRigAndProps,
  smoothstep,
} from './exerciseAnimations.js';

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

const THEME_PALETTES = {
  dark: {
    bodyColor: 0xd8dde6,
    jointColor: 0xc2c9d6,
    muscleInactive: 0xc4cbd7,
    musclePrimary: 0xff2e24,
    musclePrimaryEmissive: 0x99110a,
    muscleSecondary: 0xef6459,
    muscleSecondaryEmissive: 0x551510,
    floorColor: 0x161c26,
    floorOpacity: 0.52,
    floorRingColor: 0x2e3b4e,
    propDark: 0x222936,
    propMetal: 0x556173,
    propPad: 0x1b212c,
    matColor: 0x1b2638,
    wallColor: 0x2b3445,
    wallOpacity: 0.34,
    hemiSky: 0xe6eefc,
    hemiGround: 0x1c2330,
    hemiIntensity: 0.92,
    keyColor: 0xfff8f0,
    keyIntensity: 1.55,
    rimColor: 0x7dd3fc,
    rimIntensity: 0.85,
    fillColor: 0xcbd5e1,
    fillIntensity: 0.45,
  },
  light: {
    bodyColor: 0xd4d0c8,
    jointColor: 0xc1bcb2,
    muscleInactive: 0xc2bdb4,
    musclePrimary: 0xff2e24,
    musclePrimaryEmissive: 0x99110a,
    muscleSecondary: 0xef6459,
    muscleSecondaryEmissive: 0x551510,
    floorColor: 0xe6e0d4,
    floorOpacity: 0.62,
    floorRingColor: 0xc6beb0,
    propDark: 0x374151,
    propMetal: 0x6b7280,
    propPad: 0x2b3544,
    matColor: 0x1b4d5c,
    wallColor: 0xd6cfc2,
    wallOpacity: 0.45,
    hemiSky: 0xffffff,
    hemiGround: 0xd8d0c0,
    hemiIntensity: 1.15,
    keyColor: 0xfffaf2,
    keyIntensity: 1.50,
    rimColor: 0xfff3dd,
    rimIntensity: 0.65,
    fillColor: 0xe2e8f0,
    fillIntensity: 0.55,
  },
};

/**
 * Create an organic lathe limb geometry oriented along Y from yTop down to yBot.
 * @param {Array<[number, number]>} points - pairs of [radius, y]
 * @param {number} radialSegs
 */
function createLatheGeometry(points, radialSegs = 22) {
  const vecs = points.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const geo = new THREE.LatheGeometry(vecs, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a sculpted anatomical muscle belly (smoothly tapered organic ellipsoid).
 */
function createMuscleBellyGeo(rx, ry, rz, taperTop = 0.78, taperBot = 0.74, widthSegs = 16, heightSegs = 14) {
  const geo = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Taper smoothly toward proximal & distal tendon ends
    const taper = y > 0
      ? 1 - (1 - taperTop) * y * y
      : 1 - (1 - taperBot) * y * y;

    x *= rx * taper;
    y *= ry;
    z *= rz * taper;
    pos.setXYZ(i, x, y, z);
  }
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
    this.isDestroyed = false;

    // Exercise state
    this.currentAnimId = 'decline_pushup';
    this.primarySet = new Set();
    this.secondarySet = new Set();
    this.tempo = { down: 2.5, hold: 0.5, up: 1.5 };
    this.isIsometric = false;
    this.lastPhaseLabel = '';

    // Smooth camera transition state
    this.targetCamPos = new THREE.Vector3(2.1, 1.15, 1.6);
    this.targetCamLook = new THREE.Vector3(0, 0.65, 0);
    this.defaultCamPos = this.targetCamPos.clone();
    this.defaultCamLook = this.targetCamLook.clone();
    this.isTransitioningCam = false;

    // Build Three.js Core
    this._initRendererAndScene();
    this._initLights();
    this._initMaterials();
    this._buildStudioProps();
    this._buildMannequinRig();
    this._initControls();

    // Responsive ResizeObserver
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.container);
    this.resize();

    // Apply initial theme & start render loop
    this.setTheme(this.theme);
    this.setExercise({ animId: 'decline_pushup', primaryMuscles: ['upper_chest', 'chest'], secondaryMuscles: ['front_delts', 'triceps'] });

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
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    // Style canvas to fill stage cleanly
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
    this.hemiLight.position.set(0, 4, 0);
    this.scene.add(this.hemiLight);

    // Key directional light with soft studio ground shadow
    this.keyLight = new THREE.DirectionalLight(p.keyColor, p.keyIntensity);
    this.keyLight.position.set(2.8, 4.8, 3.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.width = 1024;
    this.keyLight.shadow.mapSize.height = 1024;
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 12;
    const d = 2.3;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.radius = 3.2;
    this.scene.add(this.keyLight);

    // Sculpting rim light from rear-left
    this.rimLight = new THREE.DirectionalLight(p.rimColor, p.rimIntensity);
    this.rimLight.position.set(-2.6, 2.8, -2.5);
    this.scene.add(this.rimLight);

    // Soft fill light from front-left low
    this.fillLight = new THREE.DirectionalLight(p.fillColor, p.fillIntensity);
    this.fillLight.position.set(-2.4, 1.4, 2.4);
    this.scene.add(this.fillLight);
  }

  _initMaterials() {
    const p = THEME_PALETTES[this.theme];

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: p.bodyColor,
      roughness: 0.54,
      metalness: 0.04,
    });

    this.jointMat = new THREE.MeshStandardMaterial({
      color: p.jointColor,
      roughness: 0.60,
      metalness: 0.06,
    });

    // Individual material per muscle ID so each of the 22 muscles can highlight independently
    this.muscleMaterials = {};
    for (const id of ALL_MUSCLE_IDS) {
      this.muscleMaterials[id] = new THREE.MeshStandardMaterial({
        color: p.muscleInactive,
        roughness: 0.48,
        metalness: 0.05,
        emissive: 0x000000,
        emissiveIntensity: 0,
      });
    }

    // Studio & Prop Materials
    this.floorMat = new THREE.MeshStandardMaterial({
      color: p.floorColor,
      roughness: 0.88,
      metalness: 0.02,
      transparent: true,
      opacity: p.floorOpacity,
    });
    this.floorRingMat = new THREE.MeshBasicMaterial({
      color: p.floorRingColor,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    this.propDarkMat = new THREE.MeshStandardMaterial({
      color: p.propDark,
      roughness: 0.48,
      metalness: 0.35,
    });
    this.propMetalMat = new THREE.MeshStandardMaterial({
      color: p.propMetal,
      roughness: 0.30,
      metalness: 0.72,
    });
    this.propPadMat = new THREE.MeshStandardMaterial({
      color: p.propPad,
      roughness: 0.78,
      metalness: 0.06,
    });
    this.matExerciseMat = new THREE.MeshStandardMaterial({
      color: p.matColor,
      roughness: 0.85,
      metalness: 0.04,
    });
    this.wallMat = new THREE.MeshStandardMaterial({
      color: p.wallColor,
      roughness: 0.75,
      metalness: 0.04,
      transparent: true,
      opacity: p.wallOpacity,
      depthWrite: false,
    });
  }

  _buildStudioProps() {
    this.props = {};

    // 1. Studio Floor Disc + Subtle Architectural Rings + Shadow Catcher
    const floorGroup = new THREE.Group();
    const floorDisc = new THREE.Mesh(new THREE.CircleGeometry(3.2, 64), this.floorMat);
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.receiveShadow = true;
    floorGroup.add(floorDisc);

    // Soft dedicated shadow overlay for crisp contact shadows in both themes
    const shadowCatcher = new THREE.Mesh(
      new THREE.CircleGeometry(3.15, 48),
      new THREE.ShadowMaterial({ opacity: 0.24 })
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

    // 2. Exercise Mat (Sleek rounded-look floor mat for floor exercises)
    const matMesh = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.016, 1.96), this.matExerciseMat);
    matMesh.position.set(0, 0.008, 0);
    matMesh.receiveShadow = true;
    matMesh.visible = false;
    this.scene.add(matMesh);
    this.props.mat = matMesh;

    // 3. Training Bench / Step Box (native height = 0.44m, pivot at bottom y=0)
    const bench = new THREE.Group();
    const benchH = RIG_DIMS.BENCH_HEIGHT;
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 1.06), this.propPadMat);
    pad.position.set(0, benchH - 0.035, 0);
    pad.castShadow = true;
    pad.receiveShadow = true;
    bench.add(pad);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.88), this.propDarkMat);
    rail.position.set(0, benchH - 0.095, 0);
    rail.castShadow = true;
    bench.add(rail);

    const legGeo = new THREE.BoxGeometry(0.055, benchH - 0.08, 0.055);
    const footBarGeo = new THREE.BoxGeometry(0.40, 0.035, 0.055);
    for (const zOff of [-0.38, 0.38]) {
      const leg = new THREE.Mesh(legGeo, this.propDarkMat);
      leg.position.set(0, (benchH - 0.08) / 2, zOff);
      leg.castShadow = true;
      bench.add(leg);

      const footBar = new THREE.Mesh(footBarGeo, this.propDarkMat);
      footBar.position.set(0, 0.018, zOff);
      footBar.castShadow = true;
      bench.add(footBar);
    }
    bench.visible = false;
    this.scene.add(bench);
    this.props.bench = bench;

    // 4. High Pull-Up Bar (bar at y = 2.22)
    const pullupBar = new THREE.Group();
    const highY = RIG_DIMS.BAR_HIGH_Y;
    const crossbar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.019, 1.46, 18),
      this.propMetalMat
    );
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0, highY, 0);
    crossbar.castShadow = true;
    pullupBar.add(crossbar);

    const uprightGeo = new THREE.CylinderGeometry(0.028, 0.030, highY + 0.04, 16);
    const baseGeo = new THREE.BoxGeometry(0.06, 0.04, 0.88);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(uprightGeo, this.propDarkMat);
      post.position.set(side * 0.72, (highY + 0.04) / 2, 0);
      post.castShadow = true;
      pullupBar.add(post);

      const base = new THREE.Mesh(baseGeo, this.propDarkMat);
      base.position.set(side * 0.72, 0.02, 0);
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
      new THREE.CylinderGeometry(0.019, 0.019, 1.38, 18),
      this.propMetalMat
    );
    lowCross.rotation.z = Math.PI / 2;
    lowCross.position.set(0, lowY, 0);
    lowCross.castShadow = true;
    lowBar.add(lowCross);

    const lowPostGeo = new THREE.CylinderGeometry(0.026, 0.028, lowY + 0.03, 16);
    const lowBaseGeo = new THREE.BoxGeometry(0.06, 0.038, 0.68);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(lowPostGeo, this.propDarkMat);
      post.position.set(side * 0.68, (lowY + 0.03) / 2, 0);
      post.castShadow = true;
      lowBar.add(post);

      const base = new THREE.Mesh(lowBaseGeo, this.propDarkMat);
      base.position.set(side * 0.68, 0.019, 0);
      base.castShadow = true;
      lowBar.add(base);
    }
    lowBar.visible = false;
    this.scene.add(lowBar);
    this.props.lowBar = lowBar;

    // 6. Parallel Dip Bars (two parallel handles at x = ±0.29, y = 1.22)
    const dipBars = new THREE.Group();
    const dipY = RIG_DIMS.DIP_BAR_Y;
    const dipX = RIG_DIMS.DIP_BAR_X;
    const dipHandleGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.78, 16);
    const dipPostGeo = new THREE.CylinderGeometry(0.024, 0.026, dipY, 14);
    const dipBaseGeo = new THREE.BoxGeometry(0.07, 0.036, 0.92);

    for (const side of [-1, 1]) {
      const x = side * dipX;
      const handle = new THREE.Mesh(dipHandleGeo, this.propMetalMat);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(x, dipY, 0.05);
      handle.castShadow = true;
      dipBars.add(handle);

      for (const zOff of [-0.30, 0.40]) {
        const post = new THREE.Mesh(dipPostGeo, this.propDarkMat);
        post.position.set(x, dipY / 2, zOff);
        post.castShadow = true;
        dipBars.add(post);
      }
      const base = new THREE.Mesh(dipBaseGeo, this.propDarkMat);
      base.position.set(x, 0.018, 0.05);
      base.castShadow = true;
      dipBars.add(base);
    }
    // Cross-stabilizer behind user
    const dipStab = new THREE.Mesh(new THREE.BoxGeometry(dipX * 2, 0.036, 0.05), this.propDarkMat);
    dipStab.position.set(0, 0.02, -0.30);
    dipBars.add(dipStab);

    dipBars.visible = false;
    this.scene.add(dipBars);
    this.props.dipBars = dipBars;

    // 7. Subtle Translucent Studio Wall (front face at z = -0.40)
    const wallGroup = new THREE.Group();
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.25, 0.08), this.wallMat);
    wallMesh.position.set(0, 1.125, 0);
    wallMesh.receiveShadow = true;
    wallGroup.add(wallMesh);

    const wallTrim = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.03, 0.09), this.propDarkMat);
    wallTrim.position.set(0, 0.015, 0);
    wallGroup.add(wallTrim);

    wallGroup.position.set(0, 0, RIG_DIMS.WALL_FRONT_Z - 0.04);
    wallGroup.visible = false;
    this.scene.add(wallGroup);
    this.props.wall = wallGroup;
  }

  _createDumbbellMesh() {
    const db = new THREE.Group();
    // Knurled metal grip bar
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.14, 14),
      this.propMetalMat
    );
    handle.castShadow = true;
    db.add(handle);

    // Sleek matte hex-style end plates
    const plateGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.052, 6);
    const collarGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.018, 12);

    for (const s of [-1, 1]) {
      const plate = new THREE.Mesh(plateGeo, this.propDarkMat);
      plate.position.set(0, s * 0.095, 0);
      plate.castShadow = true;
      db.add(plate);

      const collar = new THREE.Mesh(collarGeo, this.propMetalMat);
      collar.position.set(0, s * 0.064, 0);
      db.add(collar);
    }

    db.visible = false;
    return db;
  }

  _buildMannequinRig() {
    const rig = {};
    const allJoints = [];

    const makeJoint = (name, parent, x = 0, y = 0, z = 0) => {
      const g = new THREE.Group();
      g.name = name;
      g.position.set(x, y, z);
      g.userData.restPos = new THREE.Vector3(x, y, z);
      parent.add(g);
      allJoints.push(g);
      return g;
    };

    const addBodyMesh = (parent, geo, mat, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, rz);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    const addMuscle = (muscleId, parent, geo, px, py, pz, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, this.muscleMaterials[muscleId]);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.muscleId = muscleId;
      parent.add(m);
      return m;
    };

    // ==================== HIERARCHICAL SKELETAL RIG ====================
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

    rig.rightHip = makeJoint('rightHip', rig.pelvis, -0.098, -0.02, 0);
    rig.rightKnee = makeJoint('rightKnee', rig.rightHip, 0, -RIG_DIMS.THIGH, 0);
    rig.rightFoot = makeJoint('rightFoot', rig.rightKnee, 0, -RIG_DIMS.SHIN, 0);

    rig.allJoints = allJoints;

    // ==================== SCULPTED MANNEQUIN BASE GEOMETRY ====================

    // 1. Pelvis / Hip Core (sculpted tapered hip block)
    const pelvisGeo = createLatheGeometry([
      [0.01, -0.105],
      [0.095, -0.09],
      [0.142, -0.02],
      [0.145, 0.04],
      [0.125, 0.085],
      [0.01, 0.095],
    ], 24);
    addBodyMesh(rig.pelvis, pelvisGeo, this.bodyMat, 0, 0, 0, 0, 0, 0, 1.05, 1.0, 0.72);

    // 2. Spine Lower (athletic waist core)
    const waistGeo = createLatheGeometry([
      [0.120, -0.02],
      [0.116, 0.04],
      [0.122, 0.11],
      [0.130, 0.16],
    ], 24);
    addBodyMesh(rig.spineLower, waistGeo, this.bodyMat, 0, 0, 0, 0, 0, 0, 1.04, 1.0, 0.76);

    // 3. Spine Upper (ribcage V-taper)
    const ribGeo = createLatheGeometry([
      [0.126, -0.02],
      [0.138, 0.05],
      [0.156, 0.12],
      [0.166, 0.18],
    ], 24);
    addBodyMesh(rig.spineUpper, ribGeo, this.bodyMat, 0, 0, 0, 0, 0, 0, 1.05, 1.0, 0.72);

    // 4. Chest / Upper Thorax & Collarbone Girdle
    const chestGeo = createLatheGeometry([
      [0.160, -0.02],
      [0.175, 0.05],
      [0.184, 0.11],
      [0.148, 0.155],
      [0.068, 0.175],
      [0.01, 0.18],
    ], 24);
    addBodyMesh(rig.chest, chestGeo, this.bodyMat, 0, 0, 0, 0, 0, 0, 1.08, 1.0, 0.66);

    // Subtle sculpted clavicle ridge across top of chest
    addBodyMesh(rig.chest, new THREE.CapsuleGeometry(0.016, 0.28, 8, 12), this.bodyMat, 0, 0.138, 0.062, 0, 0, Math.PI / 2);

    // 5. Neck (sleek athletic cylinder-lathe)
    const neckGeo = createLatheGeometry([
      [0.064, -0.02],
      [0.054, 0.04],
      [0.051, 0.10],
      [0.053, 0.12],
    ], 20);
    addBodyMesh(rig.neck, neckGeo, this.bodyMat, 0, 0, -0.005, 0.06, 0, 0, 1.0, 1.0, 1.04);

    // 6. Sculpted Modern Anatomical Head (cranium + tapered jaw + subtle nose bridge)
    const craniumGeo = new THREE.SphereGeometry(0.092, 24, 20);
    addBodyMesh(rig.head, craniumGeo, this.bodyMat, 0, 0.115, -0.004, 0, 0, 0, 0.90, 1.08, 1.02);

    const jawGeo = new THREE.CapsuleGeometry(0.052, 0.065, 10, 16);
    addBodyMesh(rig.head, jawGeo, this.bodyMat, 0, 0.052, 0.022, 0.24, 0, 0, 1.02, 1.0, 0.94);

    // Subtle art-mannequin face plane / nose bridge contour (helps user tell facing direction instantly!)
    const noseGeo = new THREE.CapsuleGeometry(0.011, 0.032, 6, 10);
    addBodyMesh(rig.head, noseGeo, this.bodyMat, 0, 0.095, 0.092, -0.18, 0, 0, 0.85, 1.0, 1.0);

    // 7. Arms (Left & Right)
    const upperArmGeo = createLatheGeometry([
      [0.034, -RIG_DIMS.UPPER_ARM],
      [0.040, -0.22],
      [0.046, -0.14],
      [0.048, -0.05],
      [0.040, 0.0],
    ], 18);

    const forearmGeo = createLatheGeometry([
      [0.024, -RIG_DIMS.FOREARM],
      [0.029, -0.18],
      [0.038, -0.08],
      [0.035, -0.02],
      [0.030, 0.0],
    ], 18);

    const shoulderJointGeo = new THREE.SphereGeometry(0.048, 18, 14);
    const elbowJointGeo = new THREE.SphereGeometry(0.035, 16, 12);
    const wristJointGeo = new THREE.SphereGeometry(0.024, 14, 10);

    for (const side of [1, -1]) {
      const sh = side > 0 ? rig.leftShoulder : rig.rightShoulder;
      const el = side > 0 ? rig.leftElbow : rig.rightElbow;
      const ha = side > 0 ? rig.leftHand : rig.rightHand;

      addBodyMesh(sh, shoulderJointGeo, this.jointMat, 0, 0, 0);
      addBodyMesh(sh, upperArmGeo, this.bodyMat, 0, 0, 0);

      addBodyMesh(el, elbowJointGeo, this.jointMat, 0, 0, 0);
      addBodyMesh(el, forearmGeo, this.bodyMat, 0, 0, 0);

      // Sculpted Hand (palm + curled finger block + thumb)
      addBodyMesh(ha, wristJointGeo, this.jointMat, 0, 0, 0);
      addBodyMesh(ha, new THREE.BoxGeometry(0.034, 0.072, 0.056), this.bodyMat, 0, -0.042, 0.005, 0, 0, 0, 0.92, 1.0, 1.0);
      addBodyMesh(ha, new THREE.CapsuleGeometry(0.017, 0.044, 6, 10), this.bodyMat, 0, -0.082, 0.012, 0.25, 0, 0, 0.9, 1.0, 1.1);
      addBodyMesh(ha, new THREE.CapsuleGeometry(0.011, 0.032, 6, 8), this.bodyMat, -side * 0.012, -0.046, 0.036, 0.45, 0, -side * 0.35);
    }

    // Attach sleek dumbbells to left & right hands
    this.props.leftDumbbell = this._createDumbbellMesh();
    this.props.leftDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
    rig.leftHand.add(this.props.leftDumbbell);

    this.props.rightDumbbell = this._createDumbbellMesh();
    this.props.rightDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
    rig.rightHand.add(this.props.rightDumbbell);

    // 8. Legs & Feet (Left & Right)
    const thighGeo = createLatheGeometry([
      [0.046, -RIG_DIMS.THIGH],
      [0.055, -0.34],
      [0.068, -0.22],
      [0.076, -0.10],
      [0.068, -0.02],
      [0.056, 0.0],
    ], 22);

    const shinGeo = createLatheGeometry([
      [0.031, -RIG_DIMS.SHIN],
      [0.034, -0.33],
      [0.045, -0.22],
      [0.050, -0.12],
      [0.046, -0.04],
      [0.042, 0.0],
    ], 20);

    const hipJointGeo = new THREE.SphereGeometry(0.068, 18, 14);
    const kneeJointGeo = new THREE.SphereGeometry(0.047, 16, 14);
    const ankleJointGeo = new THREE.SphereGeometry(0.033, 14, 12);

    for (const side of [1, -1]) {
      const hi = side > 0 ? rig.leftHip : rig.rightHip;
      const kn = side > 0 ? rig.leftKnee : rig.rightKnee;
      const fo = side > 0 ? rig.leftFoot : rig.rightFoot;

      addBodyMesh(hi, hipJointGeo, this.jointMat, 0, 0, 0);
      addBodyMesh(hi, thighGeo, this.bodyMat, 0, 0, 0);

      addBodyMesh(kn, kneeJointGeo, this.jointMat, 0, 0, 0);
      addBodyMesh(kn, shinGeo, this.bodyMat, 0, 0, 0);

      // Sculpted Athletic Foot (sole flush at y = -0.06 below ankle)
      addBodyMesh(fo, ankleJointGeo, this.jointMat, 0, 0, 0);
      // Heel cup
      addBodyMesh(fo, new THREE.SphereGeometry(0.035, 14, 12), this.bodyMat, 0, -0.028, -0.018, 0, 0, 0, 0.95, 0.92, 1.15);
      // Midfoot / instep wedge
      addBodyMesh(fo, new THREE.BoxGeometry(0.070, 0.036, 0.135), this.bodyMat, 0, -0.042, 0.056, 0.06, 0, 0);
      // Rounded forefoot / toe box
      addBodyMesh(fo, new THREE.SphereGeometry(0.038, 14, 10), this.bodyMat, 0, -0.045, 0.128, 0, 0, 0, 0.96, 0.42, 1.15);
    }

    // ==================== ALL 22 ANATOMICAL MUSCLE MESHES ====================

    // 1. UPPER CHEST (clavicular pec fan)
    const upperChestGeo = createMuscleBellyGeo(0.078, 0.030, 0.026, 0.85, 0.90);
    for (const s of [1, -1]) {
      addMuscle('upper_chest', rig.chest, upperChestGeo, s * 0.086, 0.105, 0.088, -0.18, s * 0.24, -s * 0.22);
    }

    // 2. CHEST (sternal pectoralis major)
    const chestPecGeo = createMuscleBellyGeo(0.084, 0.054, 0.034, 0.92, 0.84);
    for (const s of [1, -1]) {
      addMuscle('chest', rig.chest, chestPecGeo, s * 0.088, 0.042, 0.098, 0.06, s * 0.22, -s * 0.08);
    }

    // 3, 4, 5. DELTOIDS (Front, Side, Rear heads)
    const frontDeltGeo = createMuscleBellyGeo(0.034, 0.064, 0.032, 0.85, 0.58);
    const sideDeltGeo = createMuscleBellyGeo(0.032, 0.072, 0.038, 0.82, 0.55);
    const rearDeltGeo = createMuscleBellyGeo(0.034, 0.062, 0.030, 0.84, 0.58);

    for (const s of [1, -1]) {
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('front_delts', sh, frontDeltGeo, s * 0.012, -0.036, 0.042, 0.18, s * 0.25, -s * 0.14);
      addMuscle('side_delts', sh, sideDeltGeo, s * 0.044, -0.032, 0.002, 0, 0, -s * 0.18);
      addMuscle('rear_delts', sh, rearDeltGeo, s * 0.014, -0.036, -0.040, -0.18, -s * 0.25, -s * 0.14);
    }

    // 6. BICEPS (anterior upper arm)
    const bicepGeo = createMuscleBellyGeo(0.035, 0.092, 0.032, 0.68, 0.62);
    for (const s of [1, -1]) {
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('biceps', sh, bicepGeo, s * 0.002, -0.155, 0.030, 0.04, 0, 0);
    }

    // 7. BRACHIALIS (distinct outer-anterior lower upper arm)
    const brachialisGeo = createMuscleBellyGeo(0.022, 0.066, 0.022, 0.65, 0.65);
    for (const s of [1, -1]) {
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('brachialis', sh, brachialisGeo, s * 0.035, -0.198, 0.010, 0, 0, s * 0.08);
    }

    // 8. TRICEPS (posterior horseshoe: long head + lateral head)
    const triLongGeo = createMuscleBellyGeo(0.028, 0.094, 0.028, 0.72, 0.58);
    const triLatGeo = createMuscleBellyGeo(0.025, 0.076, 0.026, 0.74, 0.60);
    for (const s of [1, -1]) {
      const sh = s > 0 ? rig.leftShoulder : rig.rightShoulder;
      addMuscle('triceps', sh, triLongGeo, -s * 0.008, -0.148, -0.032, -0.05, 0, 0);
      addMuscle('triceps', sh, triLatGeo, s * 0.024, -0.132, -0.026, -0.06, 0, -s * 0.14);
    }

    // 9. FOREARMS (brachioradialis + flexor/extensor bellies)
    const forearmFlexGeo = createMuscleBellyGeo(0.028, 0.092, 0.026, 0.78, 0.46);
    const forearmExtGeo = createMuscleBellyGeo(0.024, 0.088, 0.024, 0.76, 0.45);
    for (const s of [1, -1]) {
      const el = s > 0 ? rig.leftElbow : rig.rightElbow;
      addMuscle('forearms', el, forearmFlexGeo, s * 0.015, -0.092, 0.018, 0.06, 0, s * 0.06);
      addMuscle('forearms', el, forearmExtGeo, -s * 0.010, -0.102, -0.016, -0.04, 0, -s * 0.04);
    }

    // 10. LATS (latissimus dorsi sweeping V-wings along posterior-lateral ribcage)
    const latGeo = createMuscleBellyGeo(0.052, 0.135, 0.036, 0.90, 0.50);
    for (const s of [1, -1]) {
      addMuscle('lats', rig.spineUpper, latGeo, s * 0.138, 0.105, -0.048, 0.12, -s * 0.58, -s * 0.22);
    }

    // 11. UPPER BACK (rhomboids & mid-traps between shoulder blades)
    const upperBackGeo = createMuscleBellyGeo(0.054, 0.068, 0.026, 0.85, 0.78);
    const scapGeo = createMuscleBellyGeo(0.044, 0.054, 0.022, 0.82, 0.72);
    for (const s of [1, -1]) {
      addMuscle('upper_back', rig.chest, upperBackGeo, s * 0.058, 0.068, -0.096, 0.08, -s * 0.20, s * 0.14);
      addMuscle('upper_back', rig.chest, scapGeo, s * 0.118, 0.052, -0.084, 0.10, -s * 0.42, -s * 0.12);
    }

    // 12. TRAPS (upper trapezius neck-to-shoulder slopes)
    const trapSlopeGeo = createMuscleBellyGeo(0.042, 0.084, 0.030, 0.62, 0.82);
    for (const s of [1, -1]) {
      addMuscle('traps', rig.chest, trapSlopeGeo, s * 0.082, 0.155, -0.036, -0.18, -s * 0.22, s * 0.78);
    }
    addMuscle('traps', rig.chest, createMuscleBellyGeo(0.055, 0.048, 0.024, 0.8, 0.6), 0, 0.128, -0.082, 0.15, 0, 0);

    // 13. LOWER BACK (erector spinae twin lumbar columns)
    const erectorGeo = createMuscleBellyGeo(0.034, 0.095, 0.026, 0.78, 0.76);
    for (const s of [1, -1]) {
      addMuscle('lower_back', rig.spineLower, erectorGeo, s * 0.044, 0.072, -0.084, 0.04, -s * 0.15, 0);
    }

    // 14. ABS (sculpted segmented rectus abdominis 6-pack across spineLower & spineUpper)
    const abUpperGeo = createMuscleBellyGeo(0.034, 0.034, 0.020, 0.90, 0.90);
    const abLowerGeo = createMuscleBellyGeo(0.032, 0.042, 0.019, 0.90, 0.75);
    for (const s of [1, -1]) {
      addMuscle('abs', rig.spineUpper, abUpperGeo, s * 0.038, 0.092, 0.096, 0, s * 0.14, 0);
      addMuscle('abs', rig.spineUpper, abUpperGeo, s * 0.036, 0.028, 0.098, 0, s * 0.14, 0);
      addMuscle('abs', rig.spineLower, abUpperGeo, s * 0.034, 0.096, 0.094, 0, s * 0.14, 0);
      addMuscle('abs', rig.spineLower, abLowerGeo, s * 0.030, 0.025, 0.090, 0.06, s * 0.14, -s * 0.10);
    }

    // 15. OBLIQUES (external obliques wrapping lateral waist)
    const obliqueLowerGeo = createMuscleBellyGeo(0.030, 0.078, 0.056, 0.85, 0.74);
    const obliqueUpperGeo = createMuscleBellyGeo(0.028, 0.062, 0.052, 0.80, 0.86);
    for (const s of [1, -1]) {
      addMuscle('obliques', rig.spineLower, obliqueLowerGeo, s * 0.114, 0.065, 0.020, 0, s * 0.16, -s * 0.10);
      addMuscle('obliques', rig.spineUpper, obliqueUpperGeo, s * 0.124, 0.036, 0.024, 0, s * 0.18, -s * 0.12);
    }

    // 16. GLUTES (sculpted rounded gluteus maximus)
    const gluteGeo = createMuscleBellyGeo(0.080, 0.094, 0.064, 0.86, 0.78);
    for (const s of [1, -1]) {
      addMuscle('glutes', rig.pelvis, gluteGeo, s * 0.078, -0.032, -0.074, 0.12, -s * 0.22, -s * 0.08);
    }

    // 17. ABDUCTORS (gluteus medius / TFL on outer upper hip)
    const abductorGeo = createMuscleBellyGeo(0.032, 0.068, 0.060, 0.76, 0.72);
    for (const s of [1, -1]) {
      addMuscle('abductors', rig.pelvis, abductorGeo, s * 0.140, 0.015, -0.014, 0.06, 0, -s * 0.10);
    }

    // 18. QUADS (rectus femoris + vastus lateralis + VMO teardrop)
    const rectFemGeo = createMuscleBellyGeo(0.042, 0.155, 0.036, 0.82, 0.60);
    const vastLatGeo = createMuscleBellyGeo(0.038, 0.148, 0.042, 0.84, 0.56);
    const vmoGeo = createMuscleBellyGeo(0.032, 0.072, 0.032, 0.72, 0.78);
    for (const s of [1, -1]) {
      const hi = s > 0 ? rig.leftHip : rig.rightHip;
      addMuscle('quads', hi, rectFemGeo, s * 0.004, -0.188, 0.052, 0.03, 0, 0);
      addMuscle('quads', hi, vastLatGeo, s * 0.050, -0.192, 0.022, 0.02, s * 0.22, -s * 0.05);
      addMuscle('quads', hi, vmoGeo, -s * 0.032, -0.295, 0.038, 0.06, -s * 0.25, s * 0.12);
    }

    // 19. HAMSTRINGS (biceps femoris + semitendinosus posterior thigh)
    const hamGeo = createMuscleBellyGeo(0.034, 0.152, 0.036, 0.82, 0.54);
    for (const s of [1, -1]) {
      const hi = s > 0 ? rig.leftHip : rig.rightHip;
      addMuscle('hamstrings', hi, hamGeo, s * 0.024, -0.200, -0.050, -0.04, 0, -s * 0.04);
      addMuscle('hamstrings', hi, hamGeo, -s * 0.022, -0.198, -0.048, -0.04, 0, s * 0.04);
    }

    // 20. ADDUCTORS (medial inner thigh wedge)
    const adductorGeo = createMuscleBellyGeo(0.034, 0.122, 0.044, 0.88, 0.52);
    for (const s of [1, -1]) {
      const hi = s > 0 ? rig.leftHip : rig.rightHip;
      addMuscle('adductors', hi, adductorGeo, -s * 0.050, -0.145, 0.006, 0, 0, s * 0.10);
    }

    // 21. CALVES (medial & lateral gastrocnemius heads + lower soleus)
    const gastroGeo = createMuscleBellyGeo(0.025, 0.088, 0.028, 0.72, 0.56);
    const soleusGeo = createMuscleBellyGeo(0.032, 0.095, 0.026, 0.84, 0.45);
    for (const s of [1, -1]) {
      const kn = s > 0 ? rig.leftKnee : rig.rightKnee;
      addMuscle('calves', kn, gastroGeo, -s * 0.018, -0.132, -0.038, -0.05, 0, s * 0.06);
      addMuscle('calves', kn, gastroGeo, s * 0.020, -0.126, -0.036, -0.05, 0, -s * 0.06);
      addMuscle('calves', kn, soleusGeo, 0, -0.220, -0.030, -0.04, 0, 0);
    }

    // 22. TIBIALIS (tibialis anterior along outer-front shin)
    const tibGeo = createMuscleBellyGeo(0.022, 0.128, 0.022, 0.78, 0.48);
    for (const s of [1, -1]) {
      const kn = s > 0 ? rig.leftKnee : rig.rightKnee;
      addMuscle('tibialis', kn, tibGeo, s * 0.018, -0.175, 0.033, 0.04, s * 0.18, -s * 0.04);
    }

    this.rig = rig;
  }

  _initControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 1.15;
    this.controls.maxDistance = 5.0;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.492; // Prevent orbiting below floor

    // Stop camera auto-transition immediately when user drags/zooms
    this.controls.addEventListener('start', () => {
      this.isTransitioningCam = false;
    });
  }

  /* =========================================================================
     PUBLIC API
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

    // Reset cycle cleanly so each new exercise starts crisp from rep 1
    this.elapsed = 0;
    this.lastPhaseLabel = '';

    // Frame optimal camera smoothly for this exercise
    if (animDef.camera) {
      this.defaultCamPos.set(...animDef.camera.pos);
      this.defaultCamLook.set(...animDef.camera.target);
      this.targetCamPos.copy(this.defaultCamPos);
      this.targetCamLook.copy(this.defaultCamLook);
      this.isTransitioningCam = true;
    }

    // Apply immediate pose & muscle highlight colors on the very first frame
    this._updateMuscleMaterials(0.55);
    this._stepAnimation(0);
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    const p = THEME_PALETTES[this.theme];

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
    this.matExerciseMat.color.setHex(p.matColor);
    this.wallMat.color.setHex(p.wallColor);
    this.wallMat.opacity = p.wallOpacity;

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
    this.targetCamPos.copy(this.defaultCamPos);
    this.targetCamLook.copy(this.defaultCamLook);
    this.isTransitioningCam = true;
  }

  resize() {
    if (this.isDestroyed || !this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this.controls) {
      this.controls.dispose();
      this.controls = null;
    }

    // Dispose all geometries and materials cleanly
    this.scene.traverse((obj) => {
      if (obj.geometry) {
        obj.geometry.dispose();
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement && this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer = null;
    }
  }

  /* =========================================================================
     INTERNAL ANIMATION & RENDER LOOP
     ========================================================================= */

  _computePhaseInfo(elapsed, animDef) {
    if (this.isIsometric || animDef.order === 'iso') {
      const isoCycle = 4.0;
      const t = (elapsed % isoCycle) / isoCycle;
      const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
      return {
        t,
        progress: 1.0,
        phase: 'iso',
        label: 'החזקה איזומטרית',
        contraction: 0.72 + 0.28 * pulse,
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
      // Eccentric (down) -> bottom hold -> concentric (up) -> brief top settle
      if (localTime < d) {
        const p = smoothstep(localTime / d);
        return {
          t,
          progress: p,
          phase: 'down',
          label: 'ירידה איטית',
          contraction: 0.25 + 0.60 * p,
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
          contraction: 1.0,
          cycleIndex,
          elapsed,
          isIsometric: false,
        };
      }
      if (localTime < d + h + u) {
        const upFrac = (localTime - d - h) / u;
        const p = 1.0 - smoothstep(upFrac);
        return {
          t,
          progress: p,
          phase: 'up',
          label: 'עלייה',
          contraction: 0.92 - 0.55 * upFrac,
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
        contraction: 0.28,
        cycleIndex,
        elapsed,
        isIsometric: false,
      };
    }

    // Default 'up-first': Concentric (up) -> peak hold -> slow eccentric (down) -> brief bottom settle
    if (localTime < u) {
      const p = smoothstep(localTime / u);
      return {
        t,
        progress: p,
        phase: 'up',
        label: 'עלייה',
        contraction: 0.30 + 0.65 * p,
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
        contraction: 1.0,
        cycleIndex,
        elapsed,
        isIsometric: false,
      };
    }
    if (localTime < u + h + d) {
      const downFrac = (localTime - u - h) / d;
      const p = 1.0 - smoothstep(downFrac);
      return {
        t,
        progress: p,
        phase: 'down',
        label: 'ירידה איטית',
        contraction: 0.85 - 0.55 * downFrac,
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
      contraction: 0.25,
      cycleIndex,
      elapsed,
      isIsometric: false,
    };
  }

  _updateMuscleMaterials(contraction) {
    const p = THEME_PALETTES[this.theme];
    const primaryPulse = 0.34 + 0.52 * contraction;
    const secondaryPulse = 0.16 + 0.26 * contraction;

    for (let i = 0; i < ALL_MUSCLE_IDS.length; i++) {
      const id = ALL_MUSCLE_IDS[i];
      const mat = this.muscleMaterials[id];
      if (this.primarySet.has(id)) {
        mat.color.setHex(p.musclePrimary);
        mat.emissive.setHex(p.musclePrimaryEmissive);
        mat.emissiveIntensity = primaryPulse;
        mat.roughness = 0.35;
      } else if (this.secondarySet.has(id)) {
        mat.color.setHex(p.muscleSecondary);
        mat.emissive.setHex(p.muscleSecondaryEmissive);
        mat.emissiveIntensity = secondaryPulse;
        mat.roughness = 0.42;
      } else {
        mat.color.setHex(p.muscleInactive);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.roughness = 0.48;
      }
    }
  }

  _stepAnimation(dt) {
    this.elapsed += dt * this.speedMultiplier;

    const animDef = EXERCISE_ANIMATIONS[this.currentAnimId] || EXERCISE_ANIMATIONS.decline_pushup;
    const phaseInfo = this._computePhaseInfo(this.elapsed, animDef);

    // Notify phase change callback ONLY when the phase string actually changes
    if (phaseInfo.label !== this.lastPhaseLabel) {
      this.lastPhaseLabel = phaseInfo.label;
      if (this.onPhaseChange) {
        this.onPhaseChange(phaseInfo.label, phaseInfo);
      }
    }

    // Reset rig + props cleanly, then evaluate exercise animation
    resetRigAndProps(this.rig, this.props);
    animDef.animate(this.rig, this.props, phaseInfo.t, phaseInfo);

    // Pulse primary/secondary anatomical muscle glow smoothly with contraction
    this._updateMuscleMaterials(phaseInfo.contraction);
  }

  _animate(now) {
    if (this.isDestroyed) return;
    this.rafId = requestAnimationFrame(this._animate);

    // Clamp delta to prevent jumps after tab sleep
    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    // Skip heavy rendering if viewport is collapsed (e.g. inactive SPA view)
    if (this.container.clientWidth === 0 || this.container.clientHeight === 0) {
      return;
    }

    this._stepAnimation(dt);

    // Smoothly interpolate camera when switching exercises or resetting angle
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
