import * as THREE from 'three';

// Reusable scratch math objects (zero GC allocations per animation frame)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vU1 = new THREE.Vector3();
const _vU2 = new THREE.Vector3();
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _invParentMat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();

// Segment lengths matching AnatomicalScene.js rig construction
export const RIG_DIMS = {
  UPPER_ARM: 0.30,
  FOREARM: 0.26,
  HAND_GRIP: 0.06,
  THIGH: 0.43,
  SHIN: 0.42,
  FOOT_HEIGHT: 0.06,
  PELVIS_STAND_Y: 0.93,
  BAR_HIGH_Y: 2.22,
  BAR_LOW_Y: 0.92,
  DIP_BAR_Y: 1.22,
  DIP_BAR_X: 0.29,
  BENCH_HEIGHT: 0.44,
  WALL_FRONT_Z: -0.40,
};

export function smoothstep(x) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Reset every rig joint to its clean neutral standing pose and hide all optional props.
 */
export function resetRigAndProps(rig, props) {
  const joints = rig.allJoints;
  for (let i = 0; i < joints.length; i++) {
    const j = joints[i];
    j.rotation.order = 'XYZ';
    j.rotation.set(0, 0, 0);
    j.quaternion.identity();
    if (j.userData.restPos) {
      j.position.copy(j.userData.restPos);
    }
  }

  // Reset root & pelvis to neutral upright
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.pelvis.position.set(0, RIG_DIMS.PELVIS_STAND_Y, 0);
  rig.pelvis.rotation.set(0, 0, 0);

  // Reset props to hidden & default transforms
  if (props) {
    if (props.bench) {
      props.bench.visible = false;
      props.bench.position.set(0, 0, 0);
      props.bench.rotation.set(0, 0, 0);
      props.bench.scale.set(1, 1, 1);
    }
    if (props.pullupBar) {
      props.pullupBar.visible = false;
      props.pullupBar.position.set(0, 0, 0);
      props.pullupBar.rotation.set(0, 0, 0);
    }
    if (props.lowBar) {
      props.lowBar.visible = false;
      props.lowBar.position.set(0, 0, 0);
      props.lowBar.rotation.set(0, 0, 0);
    }
    if (props.dipBars) {
      props.dipBars.visible = false;
      props.dipBars.position.set(0, 0, 0);
      props.dipBars.rotation.set(0, 0, 0);
    }
    if (props.wall) {
      props.wall.visible = false;
      props.wall.position.set(0, 0, RIG_DIMS.WALL_FRONT_Z - 0.04);
      props.wall.rotation.set(0, 0, 0);
    }
    if (props.mat) {
      props.mat.visible = false;
      props.mat.position.set(0, 0.008, 0);
      props.mat.rotation.set(0, 0, 0);
    }
    if (props.leftDumbbell) {
      props.leftDumbbell.visible = false;
      props.leftDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
      props.leftDumbbell.rotation.set(0, 0, Math.PI / 2);
    }
    if (props.rightDumbbell) {
      props.rightDumbbell.visible = false;
      props.rightDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
      props.rightDumbbell.rotation.set(0, 0, Math.PI / 2);
    }
  }
}

/**
 * Exact 3D analytical 2-bone limb IK solver.
 * Locks endJoint (wrist or ankle) onto targetWorld while orienting midJoint (elbow or knee)
 * cleanly toward poleWorld.
 *
 * @param {THREE.Object3D} upperJoint - shoulder or hip
 * @param {THREE.Object3D} midJoint   - elbow or knee
 * @param {number} L1 - upper bone length
 * @param {number} L2 - lower bone length (optionally including grip offset)
 * @param {THREE.Vector3} targetWorld - desired end point in world space
 * @param {THREE.Vector3} poleWorld   - desired mid-joint pole point in world space
 * @param {'arm'|'leg'} limbType      - 'arm' bends toward local +Z (rx < 0); 'leg' bends toward -Z (rx > 0)
 */
export function solveTwoBoneLimb(upperJoint, midJoint, L1, L2, targetWorld, poleWorld, limbType = 'arm') {
  const parent = upperJoint.parent;
  parent.updateWorldMatrix(true, false);
  _invParentMat.copy(parent.matrixWorld).invert();

  // Origin of upper joint in parent local space
  _vA.copy(upperJoint.position);
  // Target & pole in parent local space
  _vB.copy(targetWorld).applyMatrix4(_invParentMat);
  _vC.copy(poleWorld).applyMatrix4(_invParentMat);

  _vDir.subVectors(_vB, _vA);
  const rawDist = _vDir.length();
  const minDist = Math.abs(L1 - L2) + 0.004;
  const maxDist = L1 + L2 - 0.002;
  const d = Math.max(minDist, Math.min(maxDist, rawDist));

  if (rawDist < 1e-5) {
    _vDir.set(0, -1, 0);
  } else {
    _vDir.multiplyScalar(1 / rawDist);
  }

  // Law of cosines for shoulder/hip offset angle from target ray
  const cosAlpha = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Orthogonalize pole vector to target ray
  _vPole.subVectors(_vC, _vA);
  const poleDot = _vPole.dot(_vDir);
  _vBend.copy(_vPole).addScaledVector(_vDir, -poleDot);
  if (_vBend.lengthSq() < 1e-6) {
    // Safe fallback perpendicular
    _vBend.set(0, 0, limbType === 'leg' ? 1 : -1);
    _vBend.addScaledVector(_vDir, -_vBend.dot(_vDir));
    if (_vBend.lengthSq() < 1e-6) {
      _vBend.set(1, 0, 0);
    }
  }
  _vBend.normalize();

  // Mid-joint (elbow/knee) vector relative to upperJoint
  _vElbow.copy(_vDir).multiplyScalar(L1 * cosAlpha).addScaledVector(_vBend, L1 * sinAlpha);
  _vU1.copy(_vElbow).normalize();

  // Lower bone vector from mid-joint to clamped target
  _vU2.copy(_vDir).multiplyScalar(d).sub(_vElbow).normalize();

  // Orthonormal basis for upperJoint:
  // Local -Y points along upper bone u1 => local +Y = -u1
  _vY.copy(_vU1).negate();

  // For 'leg', knee cap (+Z) points along +bendDir (pole), and shin bends toward -Z (rx > 0)
  // For 'arm', elbow tip pokes along +bendDir (pole), so forearm bends toward -bendDir = local +Z (rx < 0)
  if (limbType === 'leg') {
    _vZ.copy(_vBend);
  } else {
    _vZ.copy(_vBend).negate();
  }
  // Project _vZ strictly orthogonal to _vY
  _vZ.addScaledVector(_vY, -_vZ.dot(_vY));
  if (_vZ.lengthSq() < 1e-6) {
    _vZ.set(0, 0, 1).addScaledVector(_vY, -_vY.z);
  }
  _vZ.normalize();

  // Right-handed X = Y × Z
  _vX.crossVectors(_vY, _vZ).normalize();

  _mat4.makeBasis(_vX, _vY, _vZ);
  _quat.setFromRotationMatrix(_mat4);
  upperJoint.quaternion.copy(_quat);

  // Mid-joint hinge bend angle
  const bendAngle = Math.acos(Math.max(-1, Math.min(1, _vU1.dot(_vU2))));
  midJoint.rotation.set(limbType === 'leg' ? bendAngle : -bendAngle, 0, 0);
}

/**
 * Helper to keep hand/foot aligned smoothly after IK.
 */
function keepFootFlatWorld(footJoint, targetPitch = 0) {
  footJoint.rotation.set(targetPitch, 0, 0);
}

// Scratch targets for IK inside animations
const _tL = new THREE.Vector3();
const _tR = new THREE.Vector3();
const _pL = new THREE.Vector3();
const _pR = new THREE.Vector3();

/**
 * All 23 anatomically faithful exercise animations.
 * Each entry exposes:
 * - order: 'down-first' | 'up-first' | 'iso'
 * - camera: { pos: [x,y,z], target: [x,y,z] }
 * - animate(rig, props, t, phaseInfo)
 */
export const EXERCISE_ANIMATIONS = {
  /* =========================================================================
     1. DECLINE PUSH-UP (Feet elevated on bench, hands on floor, elbows ~45°)
     ========================================================================= */
  decline_pushup: {
    order: 'down-first',
    camera: { pos: [2.15, 1.08, 1.55], target: [0.0, 0.36, -0.05] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = top lockout, 1 = chest low near floor
      props.bench.visible = true;
      props.bench.position.set(0, 0, -1.02);
      props.bench.scale.set(1.15, 1.14, 0.52);

      // Pivot body cleanly around toe contact on front edge of elevated bench
      const toeZ = -0.78;
      const toeY = 0.54;
      const bodyPitch = lerp(1.54, 1.84, p); // Slight decline at top -> deep ~15-20° decline at bottom
      const pelvisDistFromToes = 0.90;

      // Vector from toes up along straight legs toward pelvis
      const sinP = Math.sin(bodyPitch);
      const cosP = Math.cos(bodyPitch);
      rig.pelvis.position.set(
        0,
        toeY + pelvisDistFromToes * cosP,
        toeZ + pelvisDistFromToes * sinP
      );
      rig.pelvis.rotation.set(bodyPitch, 0, 0);

      // Slight core brace & proud chest
      rig.spineLower.rotation.set(-0.04, 0, 0);
      rig.spineUpper.rotation.set(-0.03, 0, 0);
      rig.neck.rotation.set(-0.28, 0, 0); // Eyes looking slightly forward of hands
      rig.head.rotation.set(-0.12, 0, 0);

      // Straight legs locked onto bench edge
      rig.leftHip.rotation.set(0.03, 0, 0.03);
      rig.rightHip.rotation.set(0.03, 0, -0.03);
      rig.leftKnee.rotation.set(0.06, 0, 0);
      rig.rightKnee.rotation.set(0.06, 0, 0);
      rig.leftFoot.rotation.set(0.95, 0, 0); // Toes tucked onto bench
      rig.rightFoot.rotation.set(0.95, 0, 0);

      // Lock hands onto floor with 45° elbow tuck/flare
      const handY = 0.04;
      const handZ = 0.56;
      const handX = 0.27;

      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      // Poles point outward & back toward hips (~45° elbow angle!)
      _pL.set(handX + 0.52, 0.45, handZ - 0.58);
      _pR.set(-handX - 0.52, 0.45, handZ - 0.58);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      // Hands flat on floor
      rig.leftHand.rotation.set(-1.1, 0, 0);
      rig.rightHand.rotation.set(-1.1, 0, 0);
    },
  },

  /* =========================================================================
     2. PIKE PUSH-UP (Inverted V, hips high, diving head forward past hands)
     ========================================================================= */
  pike_pushup: {
    order: 'down-first',
    camera: { pos: [2.15, 1.15, 1.45], target: [0.0, 0.52, 0.04] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = pressed tall, 1 = head diving forward/down past hands

      // Inverted V: hips high, diving slightly forward and down as arms bend
      const hipY = lerp(0.94, 0.78, p);
      const hipZ = lerp(-0.14, 0.06, p);
      rig.pelvis.position.set(0, hipY, hipZ);
      // Torso pitched steeply downward (~130° forward from vertical!)
      rig.pelvis.rotation.set(lerp(2.22, 2.38, p), 0, 0);
      rig.spineLower.rotation.set(0.06, 0, 0);
      rig.spineUpper.rotation.set(0.06, 0, 0);
      rig.neck.rotation.set(-0.15, 0, 0);

      // Lock feet to floor behind hips
      const footZ = -0.64;
      const footY = 0.06;
      _tL.set(0.15, footY, footZ);
      _tR.set(-0.15, footY, footZ);
      _pL.set(0.16, 0.48, footZ + 0.45);
      _pR.set(-0.16, 0.48, footZ + 0.45);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      rig.leftFoot.rotation.set(0.55, 0, 0);
      rig.rightFoot.rotation.set(0.55, 0, 0);

      // Lock hands to floor in front of hips
      const handZ = 0.44;
      const handY = 0.04;
      const handX = 0.27;
      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      // Elbows track cleanly back and slightly out (~40°)
      _pL.set(handX + 0.42, 0.36, handZ - 0.55);
      _pR.set(-handX - 0.42, 0.36, handZ - 0.55);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      rig.leftHand.rotation.set(-0.9, 0, 0);
      rig.rightHand.rotation.set(-0.9, 0, 0);
    },
  },

  /* =========================================================================
     3. SINGLE-ARM LATERAL RAISE (Left-side focus, slight lean, 15° elbow bend)
     ========================================================================= */
  lateral_raise_single: {
    order: 'up-first',
    camera: { pos: [1.25, 1.28, 2.38], target: [0.16, 1.05, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = arm at side, 1 = raised to shoulder height
      props.leftDumbbell.visible = true;

      // Athletic standing stance with subtle lean toward working left side
      rig.pelvis.position.set(0, RIG_DIMS.PELVIS_STAND_Y, 0);
      rig.pelvis.rotation.set(0.06, 0, -0.05); // Slight hinge & lean
      rig.spineLower.rotation.set(0.06, 0, -0.04);
      rig.spineUpper.rotation.set(0.04, 0, -0.03);
      rig.neck.rotation.set(-0.08, 0, 0.07);

      // Soft athletic knees, feet grounded
      rig.leftHip.rotation.set(-0.08, 0, 0.08);
      rig.rightHip.rotation.set(-0.08, 0, -0.08);
      rig.leftKnee.rotation.set(0.10, 0, 0);
      rig.rightKnee.rotation.set(0.10, 0, 0);
      rig.leftFoot.rotation.set(-0.06, 0, -0.04);
      rig.rightFoot.rotation.set(-0.06, 0, 0.04);

      // Working LEFT arm: sweeps out in scapular plane (~20° forward) to shoulder height
      const raiseZ = lerp(0.12, 1.46, p); // ~7° to ~84° abduction
      const scapularForward = lerp(-0.14, -0.24, p);
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(scapularForward, -0.22 * p, raiseZ);
      rig.leftElbow.rotation.set(-0.28, 0, 0); // Soft 16° elbow bend
      rig.leftHand.rotation.set(0, 0, -0.08 * p);

      // Dumbbell aligned neatly along forearm/grip
      props.leftDumbbell.rotation.set(Math.PI / 2, 0, 0);

      // Supporting RIGHT arm resting naturally on hip/side
      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(0.06, 0.25, -0.26);
      rig.rightElbow.rotation.set(-0.85, 0, 0);
    },
  },

  /* =========================================================================
     4. SEATED SINGLE-ARM OVERHEAD TRICEPS EXTENSION (Left arm vertical)
     ========================================================================= */
  overhead_triceps_single: {
    order: 'down-first',
    camera: { pos: [1.55, 1.38, 1.85], target: [0.08, 1.05, 0.05] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = arm extended overhead, 1 = deep flex behind head
      props.bench.visible = true;
      props.bench.position.set(0, 0, -0.10);
      props.bench.scale.set(1.0, 1.0, 0.72);
      props.leftDumbbell.visible = true;

      // Seated upright on bench
      rig.pelvis.position.set(0, 0.52, -0.04);
      rig.pelvis.rotation.set(-0.02, 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.02, 0, 0);
      rig.neck.rotation.set(0.04, 0, 0);

      // Legs seated 90° with feet flat on floor
      rig.leftHip.rotation.set(-1.54, 0, 0.10);
      rig.rightHip.rotation.set(-1.54, 0, -0.10);
      rig.leftKnee.rotation.set(1.54, 0, 0);
      rig.rightKnee.rotation.set(1.54, 0, 0);
      rig.leftFoot.rotation.set(0, 0, 0);
      rig.rightFoot.rotation.set(0, 0, 0);

      // Left upper arm locked almost vertical overhead (slight flare to clear head)
      rig.leftShoulder.rotation.order = 'XZY';
      // rx = -3.02 points upper arm straight up with elbow facing forward-up;
      // rz = 0.08 keeps upper arm snug beside ear
      rig.leftShoulder.rotation.set(-3.00, 0.14, 0.06);
      // Elbow flexes deeply behind head: elbow.rx = -0.18 (top) -> -2.25 (deep stretch)
      // Wait: when shoulder.rx = -PI, local +Z of upper arm points toward -Z (BEHIND head!).
      // So negative elbow.rx bends forearm directly BEHIND the head! Exact!
      rig.leftElbow.rotation.set(lerp(-0.16, -2.28, p), 0, 0);
      rig.leftHand.rotation.set(0.15 * p, 0, 0);
      props.leftDumbbell.rotation.set(0, 0, Math.PI / 2);

      // Right hand bracing lightly against left ribs / torso
      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(-0.35, -0.55, -0.15);
      rig.rightElbow.rotation.set(-1.35, 0, 0);
    },
  },

  /* =========================================================================
     5. OVERHAND PULL-UP (Wide grip on high pull-up bar, chest to bar)
     ========================================================================= */
  pullup_overhand: {
    order: 'up-first',
    camera: { pos: [1.55, 1.66, -2.25], target: [0.0, 1.42, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = dead hang, 1 = chest/chin pulled to bar
      props.pullupBar.visible = true;

      const barY = RIG_DIMS.BAR_HIGH_Y;
      // Body rises ~0.50m from hang to top pull
      const pelvisY = lerp(0.96, 1.47, p);
      const pelvisZ = lerp(0.02, -0.07, p);
      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lerp(0.02, -0.10, p), 0, 0);

      // Slight proud chest thoracic arch at top
      rig.spineLower.rotation.set(lerp(0.0, -0.06, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.04, -0.16, p), 0, 0);
      rig.neck.rotation.set(lerp(-0.08, -0.14, p), 0, 0);

      // Legs neatly tucked/bent slightly behind so feet stay well above floor
      rig.leftHip.rotation.set(lerp(0.06, 0.16, p), 0, 0.04);
      rig.rightHip.rotation.set(lerp(0.06, 0.16, p), 0, -0.04);
      rig.leftKnee.rotation.set(lerp(0.32, 0.45, p), 0, 0);
      rig.rightKnee.rotation.set(lerp(0.32, 0.45, p), 0, 0);
      rig.leftFoot.rotation.set(0.35, 0, 0);
      rig.rightFoot.rotation.set(0.35, 0, 0);

      // Wide overhand grip locked to bar
      const gripX = 0.40;
      _tL.set(gripX, barY - 0.04, 0);
      _tR.set(-gripX, barY - 0.04, 0);
      // Elbows drive wide & down (slight forward angle in frontal plane)
      _pL.set(gripX + 0.42, pelvisY + 0.25, 0.28);
      _pR.set(-gripX - 0.42, pelvisY + 0.25, 0.28);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     6. WIDE INVERTED ROW (Under low bar, heels on floor, wide elbows ~60°)
     ========================================================================= */
  inverted_row: {
    order: 'up-first',
    camera: { pos: [2.18, 1.15, 1.62], target: [0.0, 0.55, 0.24] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = arms straight below bar, 1 = chest pulled up to bar
      props.lowBar.visible = true;

      const barY = RIG_DIMS.BAR_LOW_Y;
      // Heels anchored on floor in front of bar so chest centers cleanly under bar
      const heelZ = 1.18;
      const heelY = 0.06;
      // Straight supine-plank body angle pivots around heels!
      // At bottom (p=0): shallower angle ~16° above horizontal; at top (p=1): ~37°!
      const elevAngle = lerp(0.28, 0.64, p);
      // Local +Y (head) points toward -Z and +Y:
      // Rotating pelvis by rx = -(PI/2 - elevAngle) makes body face UP (+Y) with head toward -Z!
      const pelvisDist = 0.90;
      rig.pelvis.position.set(
        0,
        heelY + pelvisDist * Math.sin(elevAngle),
        heelZ - pelvisDist * Math.cos(elevAngle)
      );
      rig.pelvis.rotation.set(-(Math.PI / 2 - elevAngle), 0, 0);

      // Rigid core, slight upper-back squeeze at top
      rig.spineLower.rotation.set(0, 0, 0);
      rig.spineUpper.rotation.set(lerp(0.02, -0.08, p), 0, 0);
      rig.neck.rotation.set(0.18, 0, 0);

      // Straight legs with heels digging in
      rig.leftHip.rotation.set(0, 0, 0.04);
      rig.rightHip.rotation.set(0, 0, -0.04);
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.rightKnee.rotation.set(0.04, 0, 0);
      rig.leftFoot.rotation.set(-0.22, 0, 0);
      rig.rightFoot.rotation.set(-0.22, 0, 0);

      // Hands locked wide on low bar
      const gripX = 0.37;
      _tL.set(gripX, barY - 0.03, 0);
      _tR.set(-gripX, barY - 0.03, 0);
      // Elbows flare wide (~60°) & downward toward floor
      _pL.set(gripX + 0.55, 0.25, 0.25);
      _pR.set(-gripX - 0.55, 0.25, 0.25);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     7. CLOSE-GRIP CHIN-UP (Supinated close grip, chin/chest over bar)
     ========================================================================= */
  chinup_close: {
    order: 'up-first',
    camera: { pos: [1.75, 1.62, 2.42], target: [0.0, 1.38, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = hanging, 1 = chin over bar
      props.pullupBar.visible = true;

      const barY = RIG_DIMS.BAR_HIGH_Y;
      const pelvisY = lerp(0.95, 1.48, p);
      const pelvisZ = lerp(0.02, -0.08, p);
      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lerp(0.0, -0.08, p), 0, 0);

      rig.spineUpper.rotation.set(lerp(0.03, -0.14, p), 0, 0);
      rig.neck.rotation.set(-0.10, 0, 0);

      // Legs relaxed slightly tucked
      rig.leftHip.rotation.set(0.10, 0, 0.03);
      rig.rightHip.rotation.set(0.10, 0, -0.03);
      rig.leftKnee.rotation.set(0.36, 0, 0);
      rig.rightKnee.rotation.set(0.36, 0, 0);
      rig.leftFoot.rotation.set(0.32, 0, 0);
      rig.rightFoot.rotation.set(0.32, 0, 0);

      // Close supinated grip locked on bar
      const gripX = 0.17;
      _tL.set(gripX, barY - 0.04, 0);
      _tR.set(-gripX, barY - 0.04, 0);
      // Elbows drive tightly DOWN and FORWARD in front of torso
      _pL.set(gripX + 0.08, pelvisY + 0.18, 0.65);
      _pR.set(-gripX - 0.08, pelvisY + 0.18, 0.65);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     8. LEAN-FORWARD DIPS (Parallel bars, ~25° forward torso lean, deep drop)
     ========================================================================= */
  dips_lean: {
    order: 'down-first',
    camera: { pos: [2.05, 1.38, 1.85], target: [0.0, 1.12, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = top lockout, 1 = deep dip bottom
      props.dipBars.visible = true;

      const barY = RIG_DIMS.DIP_BAR_Y;
      const barX = RIG_DIMS.DIP_BAR_X;

      // Forward lean increases slightly as chest descends between bars
      const lean = lerp(0.36, 0.50, p); // ~21° to ~29° forward lean
      const pelvisY = lerp(1.30, 0.88, p);
      const pelvisZ = lerp(-0.14, -0.22, p);

      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lean, 0, 0);
      rig.spineLower.rotation.set(0.06, 0, 0);
      rig.spineUpper.rotation.set(0.06, 0, 0);
      rig.neck.rotation.set(-0.28, 0, 0); // Looking slightly ahead/down

      // Legs angled gently back with knees bent ~65° to clear ground
      rig.leftHip.rotation.set(-0.18, 0, 0.04);
      rig.rightHip.rotation.set(-0.18, 0, -0.04);
      rig.leftKnee.rotation.set(1.15, 0, 0);
      rig.rightKnee.rotation.set(1.15, 0, 0);
      rig.leftFoot.rotation.set(0.40, 0, 0);
      rig.rightFoot.rotation.set(0.40, 0, 0);

      // Hands locked on parallel bars
      _tL.set(barX, barY + 0.03, 0.08);
      _tR.set(-barX, barY + 0.03, 0.08);
      // Elbows drive backward and slightly out behind shoulders
      _pL.set(barX + 0.18, barY + 0.28, -0.70);
      _pR.set(-barX - 0.18, barY + 0.28, -0.70);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     9. HAMMER CURL (Neutral grip dumbbells, pinned elbows, left-first alternating)
     ========================================================================= */
  hammer_curl: {
    order: 'up-first',
    camera: { pos: [1.35, 1.24, 2.25], target: [0.0, 1.02, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = arms down, 1 = peak curl
      props.leftDumbbell.visible = true;
      props.rightDumbbell.visible = true;

      // Neutral hammer grip: dumbbell cylinder points forward along forearm/thumb
      props.leftDumbbell.rotation.set(Math.PI / 2, 0, 0);
      props.rightDumbbell.rotation.set(Math.PI / 2, 0, 0);

      // Tall stable athletic stance
      rig.pelvis.position.set(0, RIG_DIMS.PELVIS_STAND_Y, 0);
      rig.leftHip.rotation.set(-0.04, 0, 0.06);
      rig.rightHip.rotation.set(-0.04, 0, -0.06);
      rig.leftKnee.rotation.set(0.06, 0, 0);
      rig.rightKnee.rotation.set(0.06, 0, 0);

      // Alternate sides starting with LEFT (even cycleIndex = Left, odd = Right)
      const isLeft = (phaseInfo.cycleIndex % 2) === 0;
      const pL = isLeft ? p : 0.04;
      const pR = isLeft ? 0.04 : p;

      // Subtle torso counter-brace
      rig.spineUpper.rotation.set(-0.02 * p, isLeft ? -0.04 * p : 0.04 * p, 0);

      // Left arm (elbows pinned neatly by ribs)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(0.02, -0.10, pL), 0, 0.09);
      rig.leftElbow.rotation.set(lerp(-0.14, -2.28, pL), 0, 0);

      // Right arm
      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(lerp(0.02, -0.10, pR), 0, -0.09);
      rig.rightElbow.rotation.set(lerp(-0.14, -2.28, pR), 0, 0);
    },
  },

  /* =========================================================================
     10. PRONE W-Y RAISES (Face down on mat, sweeping smoothly between W & Y)
     ========================================================================= */
  prone_wy: {
    order: 'up-first',
    camera: { pos: [1.75, 1.52, 1.48], target: [0.0, 0.18, 0.16] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = W-squeeze (elbows tucked back), 1 = Y-reach overhead
      props.mat.visible = true;

      // Lying prone on mat, head toward +Z, feet toward -Z
      rig.pelvis.position.set(0, 0.11, -0.08);
      rig.pelvis.rotation.set(Math.PI / 2, 0, 0);

      // Slight thoracic lift off mat (engaged upper back & rear delts)
      rig.spineLower.rotation.set(-0.06, 0, 0);
      rig.spineUpper.rotation.set(lerp(-0.18, -0.13, p), 0, 0);
      rig.neck.rotation.set(0.08, 0, 0); // Neutral chin tuck looking down at mat

      // Legs straight & relaxed on mat
      rig.leftHip.rotation.set(0.02, 0, 0.05);
      rig.rightHip.rotation.set(0.02, 0, -0.05);
      rig.leftFoot.rotation.set(0.65, 0, 0);
      rig.rightFoot.rotation.set(0.65, 0, 0);

      // Arms hover cleanly off floor and glide smoothly from W-squeeze to Y-reach
      // In prone pose (pelvis rx = +PI/2): local -Z points UP toward ceiling!
      // Let's position hands via world-space IK so W and Y silhouettes are unmistakably crisp!
      const handY = lerp(0.32, 0.30, p); // Lifted proudly off mat!
      const handX = lerp(0.42, 0.38, p);
      const handZ = lerp(0.54, 0.96, p); // W near ears/shoulders -> Y extended overhead

      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      // In W (p=0), elbows pull tightly back toward waist and lifted high; in Y (p=1), straight overhead
      _pL.set(lerp(0.55, 0.45, p), lerp(0.30, 0.24, p), lerp(0.18, 0.62, p));
      _pR.set(lerp(-0.55, -0.45, p), lerp(0.30, 0.24, p), lerp(0.18, 0.62, p));

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     11. STEP-DOWN (Single-leg on low box, opposite heel taps floor, knee forward)
     ========================================================================= */
  step_down: {
    order: 'down-first',
    camera: { pos: [1.65, 1.15, 2.15], target: [0.02, 0.72, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = tall on box, 1 = right heel lightly taps floor
      const boxH = 0.24;
      props.bench.visible = true;
      props.bench.position.set(0.16, 0, 0);
      props.bench.scale.set(0.95, boxH / RIG_DIMS.BENCH_HEIGHT, 0.50);

      // Standing on LEFT leg atop box (x = +0.10, top surface y = 0.24)
      const pelvisY = lerp(RIG_DIMS.PELVIS_STAND_Y + boxH, RIG_DIMS.PELVIS_STAND_Y - 0.02, p);
      const pelvisZ = lerp(0.0, -0.10, p); // Slight hip shift back as knee tracks forward
      rig.pelvis.position.set(0.04, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lerp(0.02, 0.22, p), 0, 0); // Controlled athletic forward hinge
      rig.spineLower.rotation.set(lerp(0.02, 0.08, p), 0, 0);
      rig.neck.rotation.set(lerp(0, -0.16, p), 0, 0);

      // Lock standing LEFT foot cleanly onto top of box with knee tracking straight over toes
      _tL.set(0.11, boxH + RIG_DIMS.FOOT_HEIGHT, 0.0);
      _pL.set(0.12, boxH + 0.45, 0.72); // Knee tracks cleanly forward over toes!
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      rig.leftFoot.rotation.set(lerp(0, -0.34, p), 0, 0);

      // Free RIGHT leg hangs off side of box, reaching straight down with toes dorsiflexed
      rig.rightHip.rotation.set(lerp(-0.18, -0.28, p), 0, -0.08);
      rig.rightKnee.rotation.set(lerp(0.14, 0.08, p), 0, 0);
      rig.rightFoot.rotation.set(-0.36, 0, 0); // Toes pulled up so heel taps floor!

      // Arms counterbalance forward gently as body descends
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(-0.18, -0.92, p), 0, 0.14);
      rig.rightShoulder.rotation.set(lerp(-0.18, -0.92, p), 0, -0.14);
      rig.leftElbow.rotation.set(lerp(-0.35, -0.48, p), 0, 0);
      rig.rightElbow.rotation.set(lerp(-0.35, -0.48, p), 0, 0);
    },
  },

  /* =========================================================================
     12. LONG-LEVER HAMSTRING BRIDGE (Supine, working heel far out ~40° knee)
     ========================================================================= */
  long_lever_bridge: {
    order: 'up-first',
    camera: { pos: [2.05, 0.92, 1.32], target: [0.0, 0.28, 0.06] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = hips down on mat, 1 = hips bridged high
      props.mat.visible = true;

      // Upper back/shoulders anchored on mat around z = -0.48, y = 0.12
      const shoulderZ = -0.48;
      const shoulderY = 0.12;
      const torsoLen = 0.44;
      // Angle of torso from horizontal: 2° at rest -> 34° bridged!
      const bridgeAngle = lerp(0.03, 0.56, p);

      // Pelvis is toward +Z and UP from shoulders; head rests on mat toward -Z
      rig.pelvis.position.set(
        0,
        shoulderY + torsoLen * Math.sin(bridgeAngle),
        shoulderZ + torsoLen * Math.cos(bridgeAngle)
      );
      // Lying supine (face UP, shoulders grounded lower than lifted hips): rx = -(PI/2 + bridgeAngle)
      rig.pelvis.rotation.set(-(Math.PI / 2 + bridgeAngle), 0, 0);
      rig.spineLower.rotation.set(lerp(0.03, -0.04, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.03, 0.14, p), 0, 0); // Shoulders stay flush on mat
      rig.neck.rotation.set(lerp(0.10, 0.34, p), 0, 0); // Head stays resting on mat

      // Working LEFT leg: heel dug into mat far out (~40° knee bend at top!)
      _tL.set(0.11, 0.07, 0.68);
      _pL.set(0.11, 0.85, 0.32); // Knee points upward
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      rig.leftFoot.rotation.set(-0.48, 0, 0); // Toes pulled up, heel dug in!

      // Non-working RIGHT leg: lifted off floor (knee bent ~85° in air)
      rig.rightHip.rotation.set(lerp(-1.45, -1.78, p), 0, -0.06);
      rig.rightKnee.rotation.set(1.42, 0, 0);
      rig.rightFoot.rotation.set(-0.20, 0, 0);

      // Arms resting flat on mat at sides for stability
      _tL.set(0.32, 0.05, -0.02);
      _tR.set(-0.32, 0.05, -0.02);
      _pL.set(0.36, 0.04, -0.26);
      _pR.set(-0.36, 0.04, -0.26);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     13. BENT-KNEE CALF RAISE (Seated 90°, dumbbells on knees, raising heels)
     ========================================================================= */
  bent_knee_calf_raise: {
    order: 'up-first',
    camera: { pos: [1.72, 0.92, 1.55], target: [0.0, 0.48, 0.16] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = heels flat/low, 1 = heels raised high on balls of feet
      props.bench.visible = true;
      props.bench.position.set(0, 0, -0.10);
      props.bench.scale.set(1.0, 1.0, 0.70);
      props.leftDumbbell.visible = true;
      props.rightDumbbell.visible = true;

      // Seated upright on bench
      rig.pelvis.position.set(0, 0.51, -0.04);
      rig.pelvis.rotation.set(0.04, 0, 0);
      rig.spineLower.rotation.set(0.05, 0, 0);
      rig.spineUpper.rotation.set(0.04, 0, 0);
      rig.neck.rotation.set(-0.08, 0, 0);

      // As heels lift by ~0.095m, ankles rise cleanly above balls of feet
      const heelLift = lerp(0.0, 0.095, p);
      const ankleY = RIG_DIMS.FOOT_HEIGHT + heelLift;
      const ankleZ = lerp(0.41, 0.39, p);

      _tL.set(0.13, ankleY, ankleZ);
      _tR.set(-0.13, ankleY, ankleZ);
      _pL.set(0.13, 0.65, 0.85);
      _pR.set(-0.13, 0.65, 0.85);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      // Foot plantarflexes cleanly so forefoot stays grounded while heel lifts!
      const plantar = lerp(0.0, 0.58, p);
      rig.leftFoot.rotation.set(plantar, 0, 0);
      rig.rightFoot.rotation.set(plantar, 0, 0);

      // Hands hold dumbbells resting squarely on top of the knees (rising with calves!)
      const kneeTopY = 0.58 + heelLift * 0.96;
      const kneeTopZ = 0.33;
      _tL.set(0.16, kneeTopY, kneeTopZ);
      _tR.set(-0.16, kneeTopY, kneeTopZ);
      _pL.set(0.32, 0.72, 0.05);
      _pR.set(-0.32, 0.72, 0.05);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      props.leftDumbbell.position.set(0, -0.05, 0.02);
      props.rightDumbbell.position.set(0, -0.05, 0.02);
      props.leftDumbbell.rotation.set(0, 0, Math.PI / 2);
      props.rightDumbbell.rotation.set(0, 0, Math.PI / 2);
    },
  },

  /* =========================================================================
     14. WALL TIBIALIS RAISE (Leaning back against wall, lifting toes to shins)
     ========================================================================= */
  wall_tibialis: {
    order: 'up-first',
    camera: { pos: [1.72, 0.82, 1.62], target: [0.0, 0.62, -0.05] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = toes relaxed down, 1 = maximal dorsiflexion
      props.wall.visible = true;

      // Upper back & glutes resting cleanly against wall (front face at z = -0.40)
      const leanBack = -0.30; // ~17° backward lean against wall
      rig.pelvis.position.set(0, 0.89, -0.28);
      rig.pelvis.rotation.set(leanBack, 0, 0);
      // Spine rests vertical/flush along wall
      rig.spineLower.rotation.set(0.24, 0, 0);
      rig.spineUpper.rotation.set(0.06, 0, 0);
      rig.neck.rotation.set(0.08, 0, 0);

      // Straight legs reaching forward to heels on floor (z = +0.26)
      _tL.set(0.11, RIG_DIMS.FOOT_HEIGHT, 0.26);
      _tR.set(-0.11, RIG_DIMS.FOOT_HEIGHT, 0.26);
      _pL.set(0.11, 0.52, 0.55);
      _pR.set(-0.11, 0.52, 0.55);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      // Pronounced, crystal-clear ankle dorsiflexion (toes pull up toward shins!)
      const dorsi = lerp(0.16, -0.62, p);
      rig.leftFoot.rotation.set(dorsi, 0, 0);
      rig.rightFoot.rotation.set(dorsi, 0, 0);

      // Arms relaxed gently by sides against wall
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.06, 0, 0.14);
      rig.rightShoulder.rotation.set(0.06, 0, -0.14);
      rig.leftElbow.rotation.set(-0.18, 0, 0);
      rig.rightElbow.rotation.set(-0.18, 0, 0);
    },
  },

  /* =========================================================================
     15. WALL SIT (Isometric! Back flat against wall, ~112° knee angle, breathing)
     ========================================================================= */
  wall_sit: {
    order: 'iso',
    camera: { pos: [1.85, 1.05, 1.65], target: [0.0, 0.72, -0.05] },
    animate(rig, props, t, phaseInfo) {
      props.wall.visible = true;
      const breath = Math.sin(phaseInfo.elapsed * 2.1);

      // Back flush against wall at z = -0.40, knees at ~112° (knee-friendly angle)
      rig.pelvis.position.set(0, 0.65, -0.28);
      rig.pelvis.rotation.set(0, 0, 0);
      rig.spineLower.rotation.set(-0.02 + breath * 0.008, 0, 0);
      rig.spineUpper.rotation.set(-0.02 + breath * 0.014, 0, 0);
      rig.neck.rotation.set(0.02, 0, 0);

      // Feet planted squarely on floor in front of knees
      _tL.set(0.13, RIG_DIMS.FOOT_HEIGHT, 0.14);
      _tR.set(-0.13, RIG_DIMS.FOOT_HEIGHT, 0.14);
      _pL.set(0.14, 0.56, 0.75);
      _pR.set(-0.14, 0.56, 0.75);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      keepFootFlatWorld(rig.leftFoot, 0.04);
      keepFootFlatWorld(rig.rightFoot, 0.04);

      // Arms resting calmly against wall at sides (no hands pushing on thighs)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.05, 0, 0.14 + breath * 0.01);
      rig.rightShoulder.rotation.set(0.05, 0, -0.14 - breath * 0.01);
      rig.leftElbow.rotation.set(-0.28, 0, 0);
      rig.rightElbow.rotation.set(-0.28, 0, 0);
    },
  },

  /* =========================================================================
     16. SIDE-LYING HIP ABDUCTION (Lying on right side, top left leg raising)
     ========================================================================= */
  hip_abduction: {
    order: 'up-first',
    camera: { pos: [0.42, 0.92, 2.25], target: [0.0, 0.30, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = legs together, 1 = top leg raised cleanly ~45°
      props.mat.visible = true;
      props.mat.rotation.set(0, Math.PI / 2, 0); // Align mat along X axis for clean front view!

      // Lying on RIGHT side along X-axis: head toward -X, feet toward +X, front facing +Z
      // Pelvis rotated rz = +PI/2 puts local +Y (head) along -X and local +X (left) along +Y (UP)!
      rig.pelvis.position.set(0.02, 0.16, 0);
      rig.pelvis.rotation.set(0, 0, Math.PI / 2);
      rig.spineLower.rotation.set(0, 0, -0.02);
      rig.spineUpper.rotation.set(0, 0, -0.04);
      rig.neck.rotation.set(0, 0, -0.12); // Head propped gently

      // Top working LEFT leg: straight, raising cleanly toward ceiling (+Y = local +X = +rz!)
      rig.leftHip.rotation.order = 'XZY';
      rig.leftHip.rotation.set(0.04, 0.04, lerp(0.05, 0.78, p)); // 3° -> 45° abduction
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.leftFoot.rotation.set(-0.18, 0, 0); // Ankle neutral/dorsiflexed

      // Bottom RIGHT leg: slightly bent for ground stability
      rig.rightHip.rotation.order = 'XZY';
      rig.rightHip.rotation.set(-0.42, 0, -0.04);
      rig.rightKnee.rotation.set(0.68, 0, 0);

      // Bottom RIGHT arm bent under head on mat
      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(-0.25, 0, -2.55);
      rig.rightElbow.rotation.set(-1.55, 0, 0);

      // Top LEFT hand resting lightly on mat in front of chest for balance
      _tL.set(-0.22, 0.05, 0.24);
      _pL.set(-0.34, 0.36, 0.26);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
    },
  },

  /* =========================================================================
     17. SINGLE-LEG BALANCE REACH (Ankle & hip stability hinge + forward/side reach)
     ========================================================================= */
  balance_reach: {
    order: 'up-first',
    camera: { pos: [1.55, 1.15, 2.25], target: [0.0, 0.85, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = tall single-leg balance, 1 = controlled reach
      const isForwardReach = (phaseInfo.cycleIndex % 2) === 0;

      // Standing on LEFT leg, slight drop as standing knee bends ~15°
      const pelvisY = lerp(RIG_DIMS.PELVIS_STAND_Y, RIG_DIMS.PELVIS_STAND_Y - 0.07, p);
      rig.pelvis.position.set(0.06, pelvisY, lerp(0, -0.05, p));
      rig.pelvis.rotation.set(lerp(0.03, isForwardReach ? 0.34 : 0.16, p), 0, lerp(0.02, isForwardReach ? 0.03 : 0.06, p));
      rig.spineLower.rotation.set(lerp(0, 0.08, p), 0, 0);
      rig.neck.rotation.set(lerp(0, -0.22, p), 0, 0);

      // Lock standing LEFT foot 100% flat on floor
      _tL.set(0.08, RIG_DIMS.FOOT_HEIGHT, 0);
      _pL.set(0.08, 0.48, 0.65);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      keepFootFlatWorld(rig.leftFoot, lerp(0, -0.18, p));

      // Free RIGHT leg performs controlled reach (back on even cycles, out to side on odd cycles)
      rig.rightHip.rotation.order = 'XZY';
      if (isForwardReach) {
        rig.rightHip.rotation.set(lerp(-0.14, 0.36, p), 0, -0.06);
        rig.rightKnee.rotation.set(lerp(0.28, 0.18, p), 0, 0);
      } else {
        rig.rightHip.rotation.set(-0.08, 0, lerp(-0.10, -0.58, p));
        rig.rightKnee.rotation.set(lerp(0.24, 0.12, p), 0, 0);
      }

      // Arms counterbalance cleanly (opposite arm reaches forward, left arm out slightly)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(-0.12, -0.45, p), 0, lerp(0.28, 0.62, p));
      rig.rightShoulder.rotation.set(lerp(-0.12, isForwardReach ? -1.35 : -0.45, p), 0, lerp(-0.28, isForwardReach ? -0.12 : -0.62, p));
      rig.leftElbow.rotation.set(-0.28, 0, 0);
      rig.rightElbow.rotation.set(-0.22, 0, 0);
    },
  },

  /* =========================================================================
     18. BIRD-DOG (Quadruped, opposite arm & leg extend straight with long hold)
     ========================================================================= */
  bird_dog: {
    order: 'up-first',
    camera: { pos: [1.98, 1.02, 1.52], target: [0.0, 0.42, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = all-fours tabletop, 1 = full opposite extension hold
      props.mat.visible = true;

      const leftArmActive = (phaseInfo.cycleIndex % 2) === 0;

      // Neutral horizontal tabletop torso (zero lumbar sag!)
      rig.pelvis.position.set(0, 0.56, -0.22);
      rig.pelvis.rotation.set(Math.PI / 2, 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.02, 0, 0);
      rig.neck.rotation.set(-0.12, 0, 0); // Neutral gaze down at mat

      // Grounded coordinates (hands directly under shoulders, knees directly under hips)
      const handZ = 0.30;
      const handY = 0.04;
      const kneeZ = -0.24;
      const kneeY = 0.07;

      // Helper to ground a hand cleanly
      const plantHand = (isLeft) => {
        const sx = isLeft ? 0.19 : -0.19;
        _tL.set(sx, handY, handZ);
        _pL.set(sx * 1.15, 0.32, handZ - 0.35);
        solveTwoBoneLimb(
          isLeft ? rig.leftShoulder : rig.rightShoulder,
          isLeft ? rig.leftElbow : rig.rightElbow,
          RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm'
        );
        (isLeft ? rig.leftHand : rig.rightHand).rotation.set(-1.25, 0, 0);
      };

      // Helper to ground a knee cleanly (thigh vertical, shin flat back on mat)
      const plantLeg = (isLeft) => {
        const hip = isLeft ? rig.leftHip : rig.rightHip;
        const knee = isLeft ? rig.leftKnee : rig.rightKnee;
        const foot = isLeft ? rig.leftFoot : rig.rightFoot;
        hip.rotation.set(-1.55, 0, 0); // Thigh points straight down from horizontal pelvis
        knee.rotation.set(1.55, 0, 0); // Shin lies flat backward on mat
        foot.rotation.set(0.75, 0, 0);
      };

      if (leftArmActive) {
        // Right hand + Left knee stay planted
        plantHand(false);
        plantLeg(true);

        // Left arm extends smoothly from floor up straight forward along ear!
        _tL.set(0.19, lerp(handY, 0.62, p), lerp(handZ, 0.88, p));
        _pL.set(0.24, lerp(0.32, 0.48, p), lerp(handZ - 0.35, 0.56, p));
        solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
        rig.leftHand.rotation.set(lerp(-1.25, 0, p), 0, 0);

        // Right leg extends straight backward (heel pushing back, hip level)
        rig.rightHip.rotation.set(lerp(-1.55, 0.02, p), 0, 0);
        rig.rightKnee.rotation.set(lerp(1.55, 0.04, p), 0, 0);
        rig.rightFoot.rotation.set(lerp(0.75, -0.25, p), 0, 0);
      } else {
        // Left hand + Right knee stay planted
        plantHand(true);
        plantLeg(false);

        // Right arm extends straight forward
        _tR.set(-0.19, lerp(handY, 0.62, p), lerp(handZ, 0.88, p));
        _pR.set(-0.24, lerp(0.32, 0.48, p), lerp(handZ - 0.35, 0.56, p));
        solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
        rig.rightHand.rotation.set(lerp(-1.25, 0, p), 0, 0);

        // Left leg extends straight backward
        rig.leftHip.rotation.set(lerp(-1.55, 0.02, p), 0, 0);
        rig.leftKnee.rotation.set(lerp(1.55, 0.04, p), 0, 0);
        rig.leftFoot.rotation.set(lerp(0.75, -0.25, p), 0, 0);
      }
    },
  },

  /* =========================================================================
     19. REVERSE CRUNCH (Supine on mat, curling pelvis & knees smoothly to chest)
     ========================================================================= */
  reverse_crunch: {
    order: 'up-first',
    camera: { pos: [1.98, 1.05, 1.18], target: [0.0, 0.32, 0.06] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = start knees 90°, 1 = pelvis & knees curled toward chest
      props.mat.visible = true;

      // Keep upper back anchored on mat while pelvis curls upward off mat!
      // Supine: head at -Z, legs at +Z
      rig.pelvis.position.set(0, lerp(0.11, 0.25, p), lerp(0.05, -0.02, p));
      // Pelvis tilts strongly upward (posterior pelvic tilt)
      rig.pelvis.rotation.set(lerp(-Math.PI / 2, -Math.PI / 2 - 0.62, p), 0, 0);
      // Spine counter-flexes so upper thorax & head remain solidly on the mat!
      rig.spineLower.rotation.set(lerp(0.04, 0.34, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.04, 0.32, p), 0, 0);
      rig.neck.rotation.set(0.14, 0, 0);

      // Knees bent ~95° curling smoothly toward chest
      const hipFlex = lerp(-1.32, -2.02, p);
      const kneeFlex = lerp(1.62, 1.95, p);
      rig.leftHip.rotation.set(hipFlex, 0, 0.04);
      rig.rightHip.rotation.set(hipFlex, 0, -0.04);
      rig.leftKnee.rotation.set(kneeFlex, 0, 0);
      rig.rightKnee.rotation.set(kneeFlex, 0, 0);
      rig.leftFoot.rotation.set(-0.20, 0, 0);
      rig.rightFoot.rotation.set(-0.20, 0, 0);

      // Arms anchored flat on mat beside body for lumbar control
      _tL.set(0.32, 0.04, 0.02);
      _tR.set(-0.32, 0.04, 0.02);
      _pL.set(0.36, 0.04, -0.24);
      _pR.set(-0.36, 0.04, -0.24);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     20. SIDE PLANK (Isometric! Propped on forearm, straight side line)
     ========================================================================= */
  side_plank: {
    order: 'iso',
    camera: { pos: [0.32, 0.92, 2.25], target: [0.06, 0.36, 0.0] },
    animate(rig, props, t, phaseInfo) {
      props.mat.visible = true;
      props.mat.rotation.set(0, Math.PI / 2, 0);
      const breath = Math.sin(phaseInfo.elapsed * 2.2);

      // Oriented along X-axis facing +Z: propped on RIGHT forearm (at -X), feet stacked at +X
      // Straight diagonal body line angled ~21° up from ankles to head!
      const tilt = 0.36; // ~20.6° above horizontal
      const ankleX = 0.82;
      const ankleY = 0.07;
      const pelvisDist = 0.90;

      rig.pelvis.position.set(
        ankleX - pelvisDist * Math.cos(tilt),
        ankleY + pelvisDist * Math.sin(tilt) + breath * 0.005,
        0
      );
      // Local +Y (head) points toward -X and +Y => rz = +(PI/2 - tilt)
      rig.pelvis.rotation.set(0, 0, Math.PI / 2 - tilt);
      rig.spineLower.rotation.set(0, 0, 0.01);
      rig.spineUpper.rotation.set(0, 0, 0.01 + breath * 0.008);
      rig.neck.rotation.set(0, 0, 0.02);

      // Stacked straight legs
      rig.leftHip.rotation.set(0, 0, 0.02);
      rig.rightHip.rotation.set(0, 0, -0.02);
      rig.leftKnee.rotation.set(0.02, 0, 0);
      rig.rightKnee.rotation.set(0.02, 0, 0);
      rig.leftFoot.rotation.set(-0.10, 0, 0);
      rig.rightFoot.rotation.set(-0.10, 0, 0);

      // Supporting RIGHT forearm planted squarely under right shoulder on mat
      _tR.set(-0.52, 0.05, 0.26); // Right hand forward on mat
      _pR.set(-0.52, 0.05, -0.02); // Right elbow directly beneath shoulder on mat!
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      // Top LEFT arm resting cleanly on left hip
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.06, -0.25, 0.42);
      rig.leftElbow.rotation.set(-1.18, 0, 0);
    },
  },

  /* =========================================================================
     21. HOLLOW BODY HOLD (Isometric! Supine banana curve, lumbar pressed down)
     ========================================================================= */
  hollow_body: {
    order: 'iso',
    camera: { pos: [2.05, 0.85, 1.25], target: [0.0, 0.24, 0.0] },
    animate(rig, props, t, phaseInfo) {
      props.mat.visible = true;
      const breath = Math.sin(phaseInfo.elapsed * 2.4);

      // Lower back pressed firmly into mat (z = 0, y = 0.10), head at -Z, legs at +Z
      rig.pelvis.position.set(0, 0.11, 0.02);
      rig.pelvis.rotation.set(-Math.PI / 2 - 0.16, 0, 0); // Posterior pelvic tilt!

      // Smooth upward banana curve lifting shoulder blades cleanly off mat
      rig.spineLower.rotation.set(0.18, 0, 0);
      rig.spineUpper.rotation.set(0.28 + breath * 0.014, 0, 0);
      rig.neck.rotation.set(0.24, 0, 0); // Chin tucked cleanly

      // Straight legs pressed together hovering ~20° above floor
      rig.leftHip.rotation.set(-0.18 + breath * 0.01, 0, 0.02);
      rig.rightHip.rotation.set(-0.18 + breath * 0.01, 0, -0.02);
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.rightKnee.rotation.set(0.04, 0, 0);
      rig.leftFoot.rotation.set(0.55, 0, 0); // Pointed toes
      rig.rightFoot.rotation.set(0.55, 0, 0);

      // Arms extended long overhead beside ears, hovering cleanly above floor
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(-2.96, 0, 0.10);
      rig.rightShoulder.rotation.set(-2.96, 0, -0.10);
      rig.leftElbow.rotation.set(-0.08, 0, 0);
      rig.rightElbow.rotation.set(-0.08, 0, 0);
    },
  },

  /* =========================================================================
     22. DEAD HANG (Isometric! Passive hang from high bar, gentle natural sway)
     ========================================================================= */
  dead_hang: {
    order: 'iso',
    camera: { pos: [1.65, 1.48, 2.55], target: [0.0, 1.24, 0.0] },
    animate(rig, props, t, phaseInfo) {
      props.pullupBar.visible = true;
      const sway = Math.sin(phaseInfo.elapsed * 1.45) * 0.022;
      const breath = Math.sin(phaseInfo.elapsed * 1.9);

      const barY = RIG_DIMS.BAR_HIGH_Y;
      // Passive decompression: shoulders elevate slightly (+0.03m) so body hangs long!
      rig.leftShoulder.position.y = rig.leftShoulder.userData.restPos.y + 0.032;
      rig.rightShoulder.position.y = rig.rightShoulder.userData.restPos.y + 0.032;

      rig.pelvis.position.set(0, 0.96, sway * 0.8);
      rig.pelvis.rotation.set(sway, 0, 0);
      rig.spineUpper.rotation.set(0.02 + breath * 0.012, 0, 0);
      rig.neck.rotation.set(0.06, 0, 0);

      // Relaxed straight legs hovering cleanly above floor
      rig.leftHip.rotation.set(0.04 + sway * 0.8, 0, 0.03);
      rig.rightHip.rotation.set(0.04 + sway * 0.8, 0, -0.03);
      rig.leftKnee.rotation.set(0.08, 0, 0);
      rig.rightKnee.rotation.set(0.08, 0, 0);
      rig.leftFoot.rotation.set(0.45, 0, 0);
      rig.rightFoot.rotation.set(0.45, 0, 0);

      // Shoulder-width overhand grip locked to high bar
      const gripX = 0.25;
      _tL.set(gripX, barY - 0.04, 0);
      _tR.set(-gripX, barY - 0.04, 0);
      _pL.set(gripX + 0.15, 1.65, 0.35);
      _pR.set(-gripX - 0.15, 1.65, 0.35);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
    },
  },

  /* =========================================================================
     23. CONTROLLED V-UP / TUCK (Supine symmetrical torso & bent-leg V-lift)
     ========================================================================= */
  v_up_controlled: {
    order: 'up-first',
    camera: { pos: [2.15, 0.98, 1.35], target: [0.0, 0.36, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = extended hollow start, 1 = balanced V-tuck top
      props.mat.visible = true;

      // Tailbone/glutes pivot cleanly on mat at (0, 0.12, 0)
      rig.pelvis.position.set(0, lerp(0.11, 0.13, p), 0);
      // At p=0: nearly flat supine (-1.45); at p=1: torso lifts ~55° into crisp V (-0.64)
      rig.pelvis.rotation.set(lerp(-1.46, -0.62, p), 0, 0);
      rig.spineLower.rotation.set(lerp(0.10, 0.16, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.16, 0.18, p), 0, 0);
      rig.neck.rotation.set(lerp(0.20, 0.10, p), 0, 0);

      // Symmetrical controlled legs: slight hover at start -> lifted bent V at top
      rig.leftHip.rotation.set(lerp(-0.26, -1.48, p), 0, 0.03);
      rig.rightHip.rotation.set(lerp(-0.26, -1.48, p), 0, -0.03);
      rig.leftKnee.rotation.set(lerp(0.14, 0.68, p), 0, 0); // Controlled slight bend
      rig.rightKnee.rotation.set(lerp(0.14, 0.68, p), 0, 0);
      rig.leftFoot.rotation.set(0.42, 0, 0);
      rig.rightFoot.rotation.set(0.42, 0, 0);

      // Arms sweep smoothly from overhead reach to forward past shins/ankles
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(-2.65, -1.12, p), 0, lerp(0.14, 0.08, p));
      rig.rightShoulder.rotation.set(lerp(-2.65, -1.12, p), 0, lerp(-0.14, -0.08, p));
      rig.leftElbow.rotation.set(-0.12, 0, 0);
      rig.rightElbow.rotation.set(-0.12, 0, 0);
    },
  },
};
