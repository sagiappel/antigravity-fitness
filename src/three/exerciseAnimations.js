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
const _qParent = new THREE.Quaternion();
const _bandAnchor = new THREE.Vector3();
const _bandL = new THREE.Vector3();
const _bandR = new THREE.Vector3();

// Segment lengths matching the 28-bone rigged athletic_male_rigged.glb skeleton
export const RIG_DIMS = {
  UPPER_ARM: 0.287,
  FOREARM: 0.256,
  HAND_GRIP: 0.064,
  THIGH: 0.413,
  SHIN: 0.391,
  FOOT_HEIGHT: 0.075,
  PELVIS_STAND_Y: 0.92,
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

  if (rig.leftToes) rig.leftToes.rotation.set(0, 0, 0);
  if (rig.rightToes) rig.rightToes.rotation.set(0, 0, 0);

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
    if (props.doorPost) {
      props.doorPost.visible = false;
      props.doorPost.position.set(-0.52, 0, 0);
      props.doorPost.rotation.set(0, 0, 0);
      props.doorPost.scale.set(1, 1, 1);
    }
    if (props.chairBack) {
      props.chairBack.visible = false;
      props.chairBack.position.set(0, 0, -0.22);
      props.chairBack.rotation.set(0, 0, 0);
      props.chairBack.scale.set(1, 1, 1);
    }
    if (props.lowStep) {
      props.lowStep.visible = false;
      props.lowStep.position.set(0, 0, 0);
      props.lowStep.rotation.set(0, 0, 0);
      props.lowStep.scale.set(1, 1, 1);
    }
    if (props.band) {
      props.band.visible = false;
    }
    if (props.leftDumbbell) {
      props.leftDumbbell.visible = false;
      props.leftDumbbell.position.set(-0.020, -0.084, 0.014);
      props.leftDumbbell.rotation.set(0, 0, Math.PI / 2);
    }
    if (props.rightDumbbell) {
      props.rightDumbbell.visible = false;
      props.rightDumbbell.position.set(0.020, -0.084, 0.014);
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
  const parent = upperJoint?.parent;
  if (!parent || !midJoint) return;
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

/**
 * Symmetrical or single-side scapular girdle translation relative to userData.restPos.
 * @param {object} rig
 * @param {number} outX  - +widens laterally, -pinches medially toward spine
 * @param {number} upY   - +elevates toward ears, -depresses away from ears
 * @param {number} fwdZ  - +protracts anteriorly, -retracts posteriorly
 * @param {'both'|'left'|'right'} side
 */
function setScapula(rig, outX = 0, upY = 0, fwdZ = 0, side = 'both') {
  if ((side === 'both' || side === 'left') && rig.leftShoulder?.userData?.restPos) {
    const r = rig.leftShoulder.userData.restPos;
    rig.leftShoulder.position.set(r.x + outX, r.y + upY, r.z + fwdZ);
  }
  if ((side === 'both' || side === 'right') && rig.rightShoulder?.userData?.restPos) {
    const r = rig.rightShoulder.userData.restPos;
    rig.rightShoulder.position.set(r.x - outX, r.y + upY, r.z + fwdZ);
  }
}

function setHand(rig, side, mode) {
  if (rig && typeof rig.setHandPose === 'function') {
    rig.setHandPose(side, mode);
  }
}

function setToes(rig, leftPitch = 0, rightPitch = leftPitch) {
  if (rig.leftToes) rig.leftToes.rotation.set(leftPitch, 0, 0);
  if (rig.rightToes) rig.rightToes.rotation.set(rightPitch, 0, 0);
}

/**
 * Locks a hand 100% flat onto the studio floor (palm facing -Y world, back of hand +Y world,
 * fingers pointing along (fwdX, 0, fwdZ), thumb pointing medially), immune to elbow bend angle.
 * @param {THREE.Object3D} handJoint
 * @param {1|-1} side  +1 for left hand (palm faces local -X), -1 for right hand (palm faces local +X)
 * @param {number} fwdX
 * @param {number} fwdZ
 */
function alignHandFlatOnFloor(handJoint, side, fwdX = 0, fwdZ = 1) {
  const parent = handJoint.parent;
  if (!parent) return;
  parent.updateWorldMatrix(true, false);
  parent.getWorldQuaternion(_qParent);

  // Hand local -Y = fingertips => local +Y = -forward
  _vY.set(-fwdX, 0, -fwdZ).normalize();
  // Palm inner face is local -side*X => pointing DOWN (-Y world) => local +X = (0, side, 0)
  _vX.set(0, side, 0);
  // Right-handed Z = X × Y (places thumb medially for both left and right hands!)
  _vZ.crossVectors(_vX, _vY).normalize();
  _vX.crossVectors(_vY, _vZ).normalize();

  _mat4.makeBasis(_vX, _vY, _vZ);
  _quat.setFromRotationMatrix(_mat4);
  handJoint.quaternion.copy(_qParent).invert().multiply(_quat);
}

// Scratch targets for IK inside animations
const _tL = new THREE.Vector3();
const _tR = new THREE.Vector3();
const _pL = new THREE.Vector3();
const _pR = new THREE.Vector3();

/**
 * All 23 biomechanically faithful exercise animations.
 * Each entry exposes:
 * - order: 'down-first' | 'up-first' | 'iso'
 * - camera: { pos: [x,y,z], target: [x,y,z] }
 * - animate(rig, props, t, phaseInfo)
 */
export const EXERCISE_ANIMATIONS = {
  /* =========================================================================
     1. DECLINE PUSH-UP (~22-24° decline on bench, 45° elbows, flat palms,
        dorsiflexed toes on bench edge, scapular protraction -> retraction)
     ========================================================================= */
  decline_pushup: {
    order: 'down-first',
    camera: { pos: [2.55, 1.22, 1.92], target: [0.0, 0.38, -0.05] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = top lockout (protracted), 1 = chest ~8cm off mat
      const breath = Math.sin(phaseInfo.elapsed * 2.0) * 0.004;

      // Bench behind body (top flush at y = 0.54m for authentic ~22-24° decline angle)
      props.bench.visible = true;
      props.bench.position.set(0, 0, -1.10);
      props.bench.scale.set(1.06, 1.23, 0.56);

      // Floor mat cleanly beneath hands & chest
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.22);

      // Rigid plank pivoting around metatarsal contact on bench front edge (y = 0.54)
      // Ankles sit ~0.11m above bench top as feet stand vertically on flexed toes
      const ankleZ = -0.85;
      const ankleY = 0.65;
      // Pitch past horizontal (PI/2 = 1.571): 1.63 (~3.5° at full lockout) -> 1.90 (~19° head-down decline at bottom)
      const bodyPitch = lerp(1.63, 1.90, p);
      const pelvisDist = 0.87;

      rig.pelvis.position.set(
        0,
        ankleY + pelvisDist * Math.cos(bodyPitch) + breath,
        ankleZ + pelvisDist * Math.sin(bodyPitch)
      );
      rig.pelvis.rotation.set(bodyPitch, 0, 0);

      // Rigid core with slight 5° posterior pelvic tilt (zero lumbar sag)
      rig.spineLower.rotation.set(-0.04, 0, 0);
      rig.spineUpper.rotation.set(lerp(0.03, -0.04, p), 0, 0);
      rig.neck.rotation.set(-0.22, 0, 0); // Neutral gaze ~30cm ahead of hands
      rig.head.rotation.set(-0.06, 0, 0);

      // Scapular coupling: subtle protraction at top lockout -> smooth retraction at bottom
      setScapula(rig, lerp(0.008, -0.012, p), lerp(-0.010, -0.016, p), lerp(0.022, -0.022, p));

      // Straight locked legs with dorsiflexed toes planted solidly on bench top
      rig.leftHip.rotation.set(0.02, 0, 0.03);
      rig.rightHip.rotation.set(0.02, 0, -0.03);
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.rightKnee.rotation.set(0.04, 0, 0);
      rig.leftFoot.rotation.set(lerp(0.02, -0.22, p), 0, 0);
      rig.rightFoot.rotation.set(lerp(0.02, -0.22, p), 0, 0);
      setToes(rig, -0.92, -0.92); // Toes bent cleanly flat onto bench surface!

      // Flat palms planted cleanly under shoulders with athletic vertical forearms & 45° elbow arrow
      const handY = 0.038;
      const handZ = 0.50;
      const handX = 0.27;

      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      // Raised poles keep forearms athletic/vertical while maintaining 45° elbow-to-torso tuck
      _pL.set(handX + 0.34, 0.72, handZ - 0.52);
      _pR.set(-handX - 0.34, 0.72, handZ - 0.52);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      // Exact world-space flat palms pointing forward (+Z) with ~10° natural external turnout!
      alignHandFlatOnFloor(rig.leftHand, 1, 0.16, 0.987);
      alignHandFlatOnFloor(rig.rightHand, -1, -0.16, 0.987);
      setHand(rig, 'both', 'flat');
    },
  },

  /* =========================================================================
     2. PIKE PUSH-UP (True equilateral tripod arc: head dives ahead of hands,
        nearly-straight ~15-25° Pike legs, vertical forearms, flat palms,
        top scapular elevation!)
     ========================================================================= */
  pike_pushup: {
    order: 'down-first',
    camera: { pos: [2.55, 1.30, 1.85], target: [0.0, 0.56, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = tall elevated lockout, 1 = forward tripod apex

      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);

      // High-hip inverted-V geometry keeping hip-to-ankle ~0.83-0.848m -> authentic straight Pike legs!
      // Crown dives ~25cm AHEAD of fingertips hovering ~14cm cleanly above mat!
      const hipY = lerp(0.93, 0.83, p);
      const hipZ = lerp(-0.22, -0.04, p);
      const torsoPitch = lerp(2.38, 2.52, p);

      rig.pelvis.position.set(0, hipY, hipZ);
      rig.pelvis.rotation.set(torsoPitch, 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.02, 0, 0);
      rig.neck.rotation.set(-0.10, 0, 0);

      // Calimove overhead lockout: active scapular ELEVATION at top (p=0) -> smooth glide down
      setScapula(rig, 0, lerp(0.028, -0.010, p), lerp(0.008, -0.016, p));

      // Feet high on balls of feet flush on mat; hip->ankle = 0.848m -> 0.834m (crisp 10°-16° Pike legs!)
      const footZ = -0.52;
      const ankleY = lerp(0.140, 0.155, p);
      _tL.set(0.13, ankleY, footZ);
      _tR.set(-0.13, ankleY, footZ);
      _pL.set(0.13, 0.62, footZ + 0.55);
      _pR.set(-0.13, 0.62, footZ + 0.55);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      // Ankles plantarflexed onto metatarsals with toes bent cleanly flat on mat
      rig.leftFoot.rotation.set(lerp(0.68, 0.88, p), 0, 0);
      rig.rightFoot.rotation.set(lerp(0.68, 0.88, p), 0, 0);
      setToes(rig, -0.88, -0.88);

      // Hands flat shoulder-width on mat; raised poles keep forearms vertical & elbows tucked ~40°
      const handZ = 0.18;
      const handY = 0.038;
      const handX = 0.24;
      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      _pL.set(handX + 0.28, 0.78, handZ - 0.52);
      _pR.set(-handX - 0.28, 0.78, handZ - 0.52);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      // Exact world-space flat palms pointing forward (+Z)!
      alignHandFlatOnFloor(rig.leftHand, 1, 0.12, 0.992);
      alignHandFlatOnFloor(rig.rightHand, -1, -0.12, 0.992);
      setHand(rig, 'both', 'flat');
    },
  },

  /* =========================================================================
     3. LEANING SINGLE-ARM LATERAL RAISE (Right hand locked onto props.doorPost,
        body leaned ~22° toward +X, working Left arm in +22° scapular plane,
        neutral thumb, zero trap shrug!)
     ========================================================================= */
  lateral_raise_single: {
    order: 'up-first',
    camera: { pos: [0.60, 1.30, 3.05], target: [-0.04, 1.04, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = loaded hanging stretch (~22° abd), 1 = shoulder height scaption
      if (props.doorPost) {
        props.doorPost.visible = true;
        props.doorPost.position.set(-0.52, 0, 0);
      }
      props.leftDumbbell.visible = true;

      // Rigid whole-body lean of ~22° (0.384 rad) toward +X away from doorPost!
      // Eliminates the 0° dead zone so working left side delt starts under real tension.
      const lean = 0.384;
      const anklePivotX = -0.31;
      const pelvisDist = 0.835;

      rig.pelvis.position.set(
        anklePivotX + pelvisDist * Math.sin(lean),
        RIG_DIMS.FOOT_HEIGHT + pelvisDist * Math.cos(lean),
        0
      );
      // Negative Z rotation tilts local +Y (head) toward +X (working left side)
      rig.pelvis.rotation.set(0.03, 0, -lean);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.02, 0, 0);
      rig.neck.rotation.set(-0.04, 0, lean * 0.45); // Head subtly self-levels naturally

      // Scapulae stay actively DEPRESSED on working left side (ZERO upper-trap shrug!)
      setScapula(rig, 0, -0.020, -0.008, 'left');
      setScapula(rig, 0.010, 0.008, 0.006, 'right');

      // Lock both feet 100% flat on floor near doorPost base (both within 0.85m leg reach!)
      _tL.set(-0.23, RIG_DIMS.FOOT_HEIGHT, 0.02);
      _tR.set(-0.36, RIG_DIMS.FOOT_HEIGHT, -0.02);
      _pL.set(-0.08, 0.48, 0.65);
      _pR.set(-0.20, 0.48, 0.65);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      // Compensate ankle roll so soles sit 100% flush flat on floor
      rig.leftFoot.rotation.set(0, 0, lean * 0.92);
      rig.rightFoot.rotation.set(0, 0, lean * 0.92);

      // Anchor RIGHT arm locked firmly onto doorPost inner grip rail (x = -0.474, z = 0.015)
      // Wrist at x = -0.430 places gripped palm directly around x = -0.474 rail
      _tR.set(-0.430, 1.28, 0.015);
      _pR.set(-0.24, 1.14, -0.28);
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      rig.rightHand.rotation.set(0, 0, 0.12);

      // Working LEFT arm: hangs vertically at p=0 (~23° real abduction!) -> sweeps out
      // in +20° forward scapular plane to ~86° shoulder height with real scapulohumeral clavicle lift!
      const clavLift = lerp(0.02, 0.24, p);
      if (rig.leftClavicle) {
        rig.leftClavicle.rotation.set(0, -0.05 * p, clavLift);
      }
      const raiseZ = lerp(0.39, 1.28, p);
      const scapPlaneForward = lerp(-0.14, -0.34, p);
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(scapPlaneForward, 0.06 * p, raiseZ);
      rig.leftElbow.rotation.set(-0.26, 0, 0);
      rig.leftHand.rotation.set(0.04, 0, lerp(0.04, -0.06, p));

      props.leftDumbbell.position.set(-0.022, -0.086, 0.014);
      props.leftDumbbell.rotation.set(Math.PI / 2, 0, 0);
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     4. SEATED SINGLE-ARM OVERHEAD TRICEPS EXTENSION (props.bench + props.chairBack,
        upper back flush against cushion, ribs down, forearm folds cleanly behind
        the CENTER of the head/neck with vertical dumbbell orientation!)
     ========================================================================= */
  overhead_triceps_single: {
    order: 'down-first',
    camera: { pos: [1.68, 1.46, -1.58], target: [0.02, 1.06, -0.08] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = arm extended overhead, 1 = deep behind-head center stretch
      props.bench.visible = true;
      props.bench.position.set(0, 0, -0.06);
      props.bench.scale.set(1.0, 1.0, 0.62);
      if (props.chairBack) {
        props.chairBack.visible = true;
        props.chairBack.position.set(0, 0, -0.24);
        props.chairBack.scale.set(1.0, 0.84, 1.0); // Utility low-backrest stops at mid-back for full behind-neck clearance
      }
      props.leftDumbbell.visible = true;

      // Seated upright with upper back pressed flush against backrest (ribs knitted down)
      rig.pelvis.position.set(0, 0.51, -0.08);
      rig.pelvis.rotation.set(-0.04, 0, 0);
      rig.spineLower.rotation.set(0.0, 0, 0);
      rig.spineUpper.rotation.set(-0.01, 0, 0);
      rig.neck.rotation.set(0.05, 0, 0);

      // Quiet stabilized scapulae (zero shrugging during stretch)
      setScapula(rig, 0.004, 0.008, -0.006, 'left');
      setScapula(rig, 0, -0.010, -0.006, 'right');

      // Legs seated 90° with stable feet flat on floor
      rig.leftHip.rotation.set(-1.51, 0, 0.10);
      rig.rightHip.rotation.set(-1.51, 0, -0.10);
      rig.leftKnee.rotation.set(1.55, 0, 0);
      rig.rightKnee.rotation.set(1.55, 0, 0);
      rig.leftFoot.rotation.set(0, 0, 0);
      rig.rightFoot.rotation.set(0, 0, 0);

      // Exact world-space circular arc for the working LEFT forearm around a stationary overhead elbow!
      // Shoulder is at (~0.205, 1.00, -0.09). Elbow stays locked high beside left ear at (~0.17, 1.29, -0.05).
      // Forearm (L2 = 0.26) swings smoothly in an arc BEHIND THE CENTER OF THE HEAD (from overhead down behind neck)!
      const elbowX = 0.165;
      const elbowY = 1.29;
      const elbowZ = -0.055;
      const arcAngle = lerp(0.14, 2.28, p); // ~8° overhead -> ~130° deep stretch behind center of neck!
      const forearmR = RIG_DIMS.FOREARM;

      // Medially angled plane (~24° inward toward spine midline) so wrist & dumbbell drop behind CENTER of head!
      const sinA = Math.sin(arcAngle);
      const cosA = Math.cos(arcAngle);
      const handX = elbowX - 0.145 * sinA; // Sweeps smoothly inward toward x ≈ +0.02 (center behind head!)
      const handY = elbowY + forearmR * cosA; // 1.54m overhead -> 1.12m cleanly behind neck/skull!
      const handZ = elbowZ - forearmR * sinA * 0.88; // Cleanly behind head (z ≈ -0.22..-0.28)

      _tL.set(handX, handY, handZ);
      // Pole vector points UP & FORWARD so elbow stays locked pointing toward ceiling beside ear!
      _pL.set(elbowX + 0.02, elbowY + 0.35, elbowZ + 0.45);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');

      // Neutral/hammer wrist & clean near-vertical dumbbell behind center of head/neck
      rig.leftHand.rotation.set(0, 0, 0);
      props.leftDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.0);
      props.leftDumbbell.rotation.set(lerp(Math.PI / 2, 0.05, p), 0, lerp(0, 0.35, p));

      // Free RIGHT arm rests naturally on right thigh/lap (clean human posture, zero sideways waiter arm!)
      _tR.set(-0.16, 0.60, 0.22);
      _pR.set(-0.34, 0.76, -0.04);
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      rig.rightHand.rotation.set(-0.35, 0, 0);

      setHand(rig, 'left', 'grip');
      setHand(rig, 'right', 'neutral');
    },
  },

  /* =========================================================================
     4B. BODYWEIGHT SKULLCRUSHERS (Elevated block/bench triceps extension —
         rigid plank leaning onto block edge, elbows tucked narrow, forehead
         dives below hands into deep overhead long-head triceps stretch!)
     ========================================================================= */
  bodyweight_skullcrusher: {
    order: 'down-first',
    camera: { pos: [2.35, 1.24, 1.55], target: [0.0, 0.64, -0.42] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = full straight-arm lockout, 1 = forehead cleanly UNDER bar in deep overhead triceps stretch!
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, -0.65);
      props.lowBar.visible = true; // Clean waist-high bar (y = 0.92, z = 0) so forehead passes cleanly UNDER hands with zero clipping!

      const barY = RIG_DIMS.BAR_LOW_Y; // 0.92m
      // Feet anchored firmly on mat behind bar; rigid plank pivots around balls of feet!
      const toeZ = -1.48;
      const toeY = 0.06;
      const pelvisDist = 0.88;
      // Top (p=0): shoulder dist to bar = 0.534m (straight lockout); Bottom (p=1): head at y = 0.66m (26cm cleanly under bar!)
      const bodyPitch = lerp(0.78, 1.16, p);
      const sinP = Math.sin(bodyPitch);
      const cosP = Math.cos(bodyPitch);

      rig.pelvis.position.set(
        0,
        toeY + pelvisDist * cosP,
        toeZ + pelvisDist * sinP
      );
      rig.pelvis.rotation.set(bodyPitch, 0, 0);

      // Rigid locked plank core (zero lumbar sag!)
      rig.spineLower.rotation.set(-0.02, 0, 0);
      rig.spineUpper.rotation.set(-0.02, 0, 0);
      rig.neck.rotation.set(lerp(-0.14, -0.05, p), 0, 0);
      rig.head.rotation.set(-0.04, 0, 0);

      // Stable scapulae
      setScapula(rig, 0, -0.010, lerp(0.014, -0.008, p), 'both');

      // Straight locked legs onto balls of feet with bent toes
      rig.leftHip.rotation.set(0.02, 0, 0.03);
      rig.rightHip.rotation.set(0.02, 0, -0.03);
      rig.leftKnee.rotation.set(0.03, 0, 0);
      rig.rightKnee.rotation.set(0.03, 0, 0);
      rig.leftFoot.rotation.set(lerp(0.68, 0.92, p), 0, 0);
      rig.rightFoot.rotation.set(lerp(0.68, 0.92, p), 0, 0);
      setToes(rig, -0.85, -0.85);

      // Shoulder-width narrow overhand grip locked firmly to elevated bar at z = 0, y = 0.92
      const handX = 0.165;
      _tL.set(handX, barY - 0.01, 0.0);
      _tR.set(-handX, barY - 0.01, 0.0);

      // Elbows stay TUCKED NARROW pointing forward-and-down (overhead past ears at bottom, zero flaring!)
      _pL.set(handX + 0.03, lerp(0.84, 0.66, p), lerp(-0.18, 0.24, p));
      _pR.set(-handX - 0.03, lerp(0.84, 0.66, p), lerp(-0.18, 0.24, p));

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      rig.leftHand.rotation.set(0.15, 0, 0);
      rig.rightHand.rotation.set(0.15, 0, 0);
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     5. OVERHAND PULL-UP (TRUE 2-stage pull: 0..15% pure scapular depression
        before elbow bend, torso cleanly behind z=0 bar, hands 100% locked!)
     ========================================================================= */
  pullup_overhand: {
    order: 'up-first',
    camera: { pos: [1.46, 1.82, -2.40], target: [0.0, 1.60, -0.12] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = controlled hang, 1 = chin/upper chest over & behind bar
      props.pullupBar.visible = true;

      const barY = RIG_DIMS.BAR_HIGH_Y;

      // REAL 2-STAGE PULL KINEMATICS:
      // Stage 1 (p in 0..0.15): Depress scapulae firmly before main elbow flexion!
      // Stage 2 (p in 0.12..1.0): Crisp lat/elbow drive pulling upper chest toward bar!
      const scapStage = smoothstep(p / 0.15);
      const armStage = smoothstep((p - 0.12) / 0.88);

      // Scapular depression (-0.032m) + top retraction (-0.022m)
      setScapula(
        rig,
        lerp(0.004, -0.012, armStage),
        lerp(0.014, -0.026, scapStage) - 0.006 * armStage,
        lerp(0.004, -0.022, armStage)
      );

      // Pelvis lifts cleanly from scapular set then full pull; stays behind z=0 so head NEVER clips bar!
      const pelvisY = 1.17 + 0.042 * scapStage + 0.428 * armStage; // 1.17 -> 1.64
      const pelvisZ = lerp(-0.12, -0.24, armStage);
      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lerp(-0.02, -0.14, armStage), 0, 0);

      // Proud thoracic extension toward bar while keeping cervical spine neutral
      rig.spineLower.rotation.set(lerp(0.02, -0.03, armStage), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.02, -0.09, armStage), 0, 0);
      rig.neck.rotation.set(lerp(-0.03, -0.05, armStage), 0, 0);

      // Clean calisthenics hollow-body legs clearing floor with pointed toes
      rig.leftHip.rotation.set(lerp(-0.06, -0.02, armStage), 0, 0.03);
      rig.rightHip.rotation.set(lerp(-0.06, -0.02, armStage), 0, -0.03);
      rig.leftKnee.rotation.set(lerp(0.18, 0.28, armStage), 0, 0);
      rig.rightKnee.rotation.set(lerp(0.18, 0.28, armStage), 0, 0);
      rig.leftFoot.rotation.set(0.42, 0, 0);
      rig.rightFoot.rotation.set(0.42, 0, 0);

      // Overhand wide grip (~1.3x shoulder width) 100% locked onto bar at z = 0
      const gripX = 0.32;
      _tL.set(gripX, barY - 0.048, 0);
      _tR.set(-gripX, barY - 0.048, 0);
      // Elbows drive down & slightly forward in the ~30° scapular plane
      _pL.set(gripX + 0.34, pelvisY + 0.24, 0.24);
      _pR.set(-gripX - 0.34, pelvisY + 0.24, 0.24);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     6. WIDE INVERTED ROW (Rigid plank, visible scapular retraction squeeze at top,
        60° wide elbow flare for rear delts/upper back, head safely past bar!)
     ========================================================================= */
  inverted_row: {
    order: 'up-first',
    camera: { pos: [2.05, 0.96, -1.28], target: [0.0, 0.56, 0.14] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = straight-arm hang, 1 = chest pulled to bar with scapular pinch
      props.lowBar.visible = true;

      const barY = RIG_DIMS.BAR_LOW_Y;
      // Heels anchored at z = 1.16 -> sternum pulls directly under bar while head clears safely past bar in -Z!
      const heelZ = 1.16;
      const heelY = 0.06;
      const elevAngle = lerp(0.26, 0.54, p);
      const pelvisDist = 0.88;

      rig.pelvis.position.set(
        0,
        heelY + pelvisDist * Math.sin(elevAngle),
        heelZ - pelvisDist * Math.cos(elevAngle)
      );
      rig.pelvis.rotation.set(-(Math.PI / 2 - elevAngle), 0, 0);

      // Rock-solid glute-locked core, proud chest lift at top squeeze
      rig.spineLower.rotation.set(0.0, 0, 0);
      rig.spineUpper.rotation.set(lerp(0.03, -0.07, p), 0, 0);
      rig.neck.rotation.set(0.12, 0, 0);

      // Visible scapular protraction at bottom -> crisp retraction + depression squeeze at top!
      setScapula(rig, lerp(0.010, -0.014, p), lerp(0.004, -0.016, p), lerp(0.016, -0.030, p));

      // Straight locked legs pivoting on dorsiflexed heels
      rig.leftHip.rotation.set(0, 0, 0.04);
      rig.rightHip.rotation.set(0, 0, -0.04);
      rig.leftKnee.rotation.set(0.03, 0, 0);
      rig.rightKnee.rotation.set(0.03, 0, 0);
      rig.leftFoot.rotation.set(-0.28, 0, 0);
      rig.rightFoot.rotation.set(-0.28, 0, 0);

      // Wide pronated grip locked onto low bar
      const gripX = 0.35;
      _tL.set(gripX, barY - 0.045, 0);
      _tR.set(-gripX, barY - 0.045, 0);
      // Elbows flare ~60° outward & downward behind ribcage to fire rear delts + rhomboids
      _pL.set(gripX + 0.58, 0.22, 0.24);
      _pR.set(-gripX - 0.58, 0.22, 0.24);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     7. CLOSE-GRIP CHIN-UP (2-stage scapular depression, narrow supinated grip,
        tight sagittal elbow drive to ribs, head cleanly behind bar!)
     ========================================================================= */
  chinup_close: {
    order: 'up-first',
    camera: { pos: [1.54, 1.80, 2.22], target: [0.0, 1.60, -0.10] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = full hang locked to bar, 1 = chin cleanly over & behind bar
      props.pullupBar.visible = true;

      const barY = RIG_DIMS.BAR_HIGH_Y;

      // 2-stage scapular initiation: depress shoulders first (0..15%), then pull elbows to hips
      const scapStage = smoothstep(p / 0.15);
      const armStage = smoothstep((p - 0.12) / 0.88);

      setScapula(
        rig,
        lerp(0.0, -0.010, armStage),
        lerp(0.014, -0.028, scapStage) - 0.005 * armStage,
        lerp(0.004, -0.020, armStage)
      );

      // Keep body cleanly behind z = 0 bar plane so face/chin NEVER intersects bar
      const pelvisY = 1.18 + 0.042 * scapStage + 0.428 * armStage; // 1.18 -> 1.65
      const pelvisZ = lerp(-0.12, -0.24, armStage);
      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lerp(-0.02, -0.12, armStage), 0, 0);

      rig.spineUpper.rotation.set(lerp(0.02, -0.09, armStage), 0, 0);
      rig.neck.rotation.set(-0.05, 0, 0);

      // Clean straight hollow-body legs clearing floor
      rig.leftHip.rotation.set(-0.04, 0, 0.03);
      rig.rightHip.rotation.set(-0.04, 0, -0.03);
      rig.leftKnee.rotation.set(0.22, 0, 0);
      rig.rightKnee.rotation.set(0.22, 0, 0);
      rig.leftFoot.rotation.set(0.40, 0, 0);
      rig.rightFoot.rotation.set(0.40, 0, 0);

      // Narrow shoulder-width supinated grip locked on bar
      const gripX = 0.16;
      _tL.set(gripX, barY - 0.048, 0);
      _tR.set(-gripX, barY - 0.048, 0);
      // Elbows drive strictly straight FORWARD & DOWN close to ribs (~15° sagittal plane)
      _pL.set(gripX + 0.06, pelvisY + 0.20, 0.62);
      _pR.set(-gripX - 0.06, pelvisY + 0.20, 0.62);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     8. LEAN-FORWARD CHEST DIPS (Continuous scapular depression, locked ~26°
        forward chest lean, safe ~90° elbow depth with vertical forearms!)
     ========================================================================= */
  dips_lean: {
    order: 'down-first',
    camera: { pos: [1.86, 1.56, 1.76], target: [0.0, 1.20, 0.04] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = top locked support, 1 = safe ~90° elbow depth
      props.dipBars.visible = true;

      const barY = RIG_DIMS.DIP_BAR_Y;
      const barX = RIG_DIMS.DIP_BAR_X;

      // NON-NEGOTIABLE: continuous scapular depression throughout entire rep (long neck, zero shrug!)
      setScapula(rig, lerp(0, -0.010, p), -0.024, lerp(0.008, -0.018, p));

      // Locked ~26° chest-dip forward torso lean; shoulders translate forward as elbows bend back
      // keeping forearms strictly vertical over bars and capping depth safely at ~90°!
      const lean = lerp(0.42, 0.48, p); // ~24° -> ~27.5°
      const pelvisY = lerp(1.37, 1.11, p);
      const pelvisZ = lerp(-0.17, 0.02, p);

      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lean, 0, 0);
      rig.spineLower.rotation.set(0.04, 0, 0);
      rig.spineUpper.rotation.set(0.04, 0, 0);
      rig.neck.rotation.set(-0.26, 0, 0);

      // Knees tucked cleanly behind pelvis (~70°) to balance forward lean & clear studio floor
      rig.leftHip.rotation.set(-0.18, 0, 0.03);
      rig.rightHip.rotation.set(-0.18, 0, -0.03);
      rig.leftKnee.rotation.set(1.22, 0, 0);
      rig.rightKnee.rotation.set(1.22, 0, 0);
      rig.leftFoot.rotation.set(0.42, 0, 0);
      rig.rightFoot.rotation.set(0.42, 0, 0);

      // Neutral grip palms locked solidly atop parallel bars
      _tL.set(barX, barY + 0.035, 0.02);
      _tR.set(-barX, barY + 0.035, 0.02);
      // Elbows track cleanly backward & ~30° outward behind shoulders
      _pL.set(barX + 0.16, barY + 0.28, -0.72);
      _pR.set(-barX - 0.16, barY + 0.28, -0.72);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     9. HAMMER CURL (Neutral thumb-up grip, alternating left-first, elbows
        strictly pinned to ribs, zero torso swing!)
     ========================================================================= */
  hammer_curl: {
    order: 'up-first',
    camera: { pos: [1.64, 1.44, 1.82], target: [0.05, 1.06, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = soft straight tension, 1 = crisp 130° peak curl
      const breath = Math.sin(phaseInfo.elapsed * 2.0) * 0.008;

      props.leftDumbbell.visible = true;
      props.rightDumbbell.visible = true;

      // Strict neutral hammer grip (thumb-up throughout entire rep, zero supination!)
      props.leftDumbbell.rotation.set(Math.PI / 2, 0, 0);
      props.rightDumbbell.rotation.set(Math.PI / 2, 0, 0);

      // Rock-solid athletic stance with zero momentum sway
      rig.pelvis.position.set(0, RIG_DIMS.PELVIS_STAND_Y, 0);
      rig.spineUpper.rotation.set(breath, 0, 0);
      rig.leftHip.rotation.set(-0.04, 0, 0.06);
      rig.rightHip.rotation.set(-0.04, 0, -0.06);
      rig.leftKnee.rotation.set(0.06, 0, 0);
      rig.rightKnee.rotation.set(0.06, 0, 0);

      // Quietly anchored scapulae (chest tall, shoulders back & down)
      setScapula(rig, -0.008, -0.014, -0.012);

      // Alternate starting with LEFT arm (even cycleIndex = Left, odd = Right)
      const isLeft = (phaseInfo.cycleIndex % 2) === 0;
      const pL = isLeft ? p : 0.02;
      const pR = isLeft ? 0.02 : p;

      // Left arm: humerus pinned strictly beside ribs (max 3.5° drift), 10° -> 130° elbow flexion
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(0.02, -0.06, pL), 0, 0.09);
      rig.leftElbow.rotation.set(lerp(-0.17, -2.26, pL), 0, 0);

      // Right arm
      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(lerp(0.02, -0.06, pR), 0, -0.09);
      rig.rightElbow.rotation.set(lerp(-0.17, -2.26, pR), 0, 0);

      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     10. PRONE W-Y RAISES (Hands 8-9cm HIGHER than elbows in "W" ER squeeze ->
         long overhead thumbs-up "Y", retracted & depressed scapulae, flat lumbar!)
     ========================================================================= */
  prone_wy: {
    order: 'up-first',
    camera: { pos: [1.38, 1.62, -1.18], target: [0.0, 0.16, 0.24] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = "W" external-rotation squeeze, 1 = overhead thumbs-up "Y"
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);

      // Lying flat prone on mat (head toward +Z, feet toward -Z); lumbar stays 100% FLAT!
      rig.pelvis.position.set(0, 0.105, -0.10);
      rig.pelvis.rotation.set(Math.PI / 2, 0, 0);

      // Zero Superman lumbar arch; head hovers cleanly looking straight down at mat
      rig.spineLower.rotation.set(-0.02, 0, 0);
      rig.spineUpper.rotation.set(-0.05, 0, 0);
      rig.neck.rotation.set(0.07, 0, 0);

      // Scapulae retracted & depressed (in prone pose, local -Z points UP toward ceiling!)
      setScapula(rig, lerp(-0.016, -0.008, p), lerp(-0.022, -0.014, p), lerp(-0.026, -0.020, p));

      // Legs straight & relaxed flat on mat (zero leg lift)
      rig.leftHip.rotation.set(0.01, 0, 0.05);
      rig.rightHip.rotation.set(0.01, 0, -0.05);
      rig.leftFoot.rotation.set(0.65, 0, 0);
      rig.rightFoot.rotation.set(0.65, 0, 0);

      // World-space IK for unmistakable W (ER hands 9cm higher than elbows!) -> Y (135° overhead)
      const handY = lerp(0.285, 0.275, p); // Hands visibly elevated high off mat!
      const handX = lerp(0.41, 0.48, p);
      const handZ = lerp(0.52, 0.84, p);

      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      // In "W" (p=0), elbows sit low (~0.18m) & tucked back -> hands stay ~9cm HIGHER than elbows!
      _pL.set(lerp(0.56, 0.44, p), lerp(0.11, 0.18, p), lerp(0.16, 0.58, p));
      _pR.set(lerp(-0.56, -0.44, p), lerp(0.11, 0.18, p), lerp(0.16, 0.58, p));

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      // Neutral straight wrists with thumbs pointing UP toward ceiling (+Y) for maximal ER
      rig.leftHand.rotation.set(0, 0, 0);
      rig.rightHand.rotation.set(0, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     11. LOW STEP-DOWN (NEW props.lowStep 10cm at (0.14,0,0), stance knee tracks
         strictly over 2nd-3rd toe with 0° valgus, perfectly level pelvis,
         dorsiflexed free heel lightly kisses floor!)
     ========================================================================= */
  step_down: {
    order: 'down-first',
    camera: { pos: [1.85, 1.28, 2.55], target: [0.06, 0.88, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = tall on 10cm step, 1 = right heel lightly kisses floor
      const stepH = 0.10;
      if (props.lowStep) {
        props.lowStep.visible = true;
        props.lowStep.position.set(0.14, 0, 0);
      }

      // Stance LEFT foot stands flat atop 10cm lowStep; pelvis stays PERFECTLY LEVEL (0° Trendelenburg!)
      const pelvisY = lerp(RIG_DIMS.PELVIS_STAND_Y + stepH - 0.01, 0.875, p);
      const pelvisZ = lerp(0.0, -0.08, p);
      rig.pelvis.position.set(-0.01, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(lerp(0.02, 0.24, p), 0, 0); // Level pelvis (rz = 0), slight athletic forward hinge
      rig.spineLower.rotation.set(lerp(0.02, 0.06, p), 0, 0);
      rig.neck.rotation.set(lerp(0, -0.16, p), 0, 0);

      // Lock stance LEFT foot flat on top of lowStep (y = 0.10 + FOOT_HEIGHT)
      // Pole x = 0.09 matches ankle & hip x -> 0° frontal-plane knee valgus!
      _tL.set(0.09, stepH + RIG_DIMS.FOOT_HEIGHT, 0.0);
      _pL.set(0.09, stepH + 0.48, 0.72);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      keepFootFlatWorld(rig.leftFoot, lerp(-0.02, -0.49, p)); // Flat tripod heel stays 100% planted!

      // Free RIGHT leg lowers cleanly beside/front-right of lowStep (x = -0.19 clears step edge at x = -0.14!)
      // Dorsiflexed ankle so ONLY the heel lightly kisses floor (y ≈ 0.025) with zero weight transfer!
      _tR.set(-0.19, lerp(0.175, 0.064, p), lerp(0.14, 0.21, p));
      _pR.set(-0.19, 0.56, 0.65);
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      rig.rightFoot.rotation.set(-0.38, 0, 0); // Dorsiflexed toes up -> gentle heel kiss!
      setToes(rig, 0.0, -0.14);

      // Arms counterbalance gently forward without shrugging
      setScapula(rig, 0, -0.010, 0);
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(-0.14, -0.62, p), 0, 0.14);
      rig.rightShoulder.rotation.set(lerp(-0.14, -0.62, p), 0, -0.14);
      rig.leftElbow.rotation.set(lerp(-0.32, -0.46, p), 0, 0);
      rig.rightElbow.rotation.set(lerp(-0.32, -0.46, p), 0, 0);
      setHand(rig, 'both', 'neutral');
    },
  },

  /* =========================================================================
     12. LONG-LEVER SINGLE-LEG HAMSTRING BRIDGE (Working left knee at true ~40°
         flexion, dorsiflexed heel dig, 90/90 opposite leg, crisp straight line
         with posterior pelvic tilt & zero lumbar hyperextension!)
     ========================================================================= */
  long_lever_bridge: {
    order: 'up-first',
    camera: { pos: [2.11, 0.84, 0.96], target: [0.0, 0.26, 0.12] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = pelvis on mat, 1 = straight knee-hip-shoulder line
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);

      // Upper back/scapulae anchored heavily on mat (never on neck!)
      const shoulderZ = -0.48;
      const shoulderY = 0.115;
      const torsoLen = 0.485;
      // Straight diagonal shoulder-hip-knee line (25° at peak; zero lumbar hyperextension!)
      const bridgeAngle = lerp(0.01, 0.44, p);

      rig.pelvis.position.set(
        0,
        shoulderY + torsoLen * Math.sin(bridgeAngle),
        shoulderZ + torsoLen * Math.cos(bridgeAngle)
      );
      rig.pelvis.rotation.set(-(Math.PI / 2 + bridgeAngle), 0, 0);
      // Subtle posterior pelvic tilt (ribs knitted down) + upper back flush on mat
      rig.spineLower.rotation.set(lerp(0.02, 0.04, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.02, 0.18, p), 0, 0);
      rig.neck.rotation.set(lerp(0.08, 0.24, p), 0, 0);

      // Working LEFT leg: heel planted far out at z = 0.72 -> exact ~40° knee flexion at peak!
      _tL.set(0.11, 0.072, 0.72);
      _pL.set(0.11, 0.86, 0.34);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      rig.leftFoot.rotation.set(-0.56, 0, 0); // Strongly dorsiflexed -> heel-only dig!
      setToes(rig, -0.12, 0.0);

      // Opposite RIGHT leg held steady 90/90 tabletop in air (vertical thigh, horizontal shin — zero ceiling kick!)
      rig.rightHip.rotation.set(lerp(-1.28, -1.48, p), 0, -0.05);
      rig.rightKnee.rotation.set(1.52, 0, 0);
      rig.rightFoot.rotation.set(-0.14, 0, 0);

      // Arms resting flat on mat beside hips for light stability
      _tL.set(0.32, 0.038, -0.02);
      _tR.set(-0.32, 0.038, -0.02);
      _pL.set(0.36, 0.046, -0.26);
      _pR.set(-0.36, 0.046, -0.26);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      alignHandFlatOnFloor(rig.leftHand, 1, 0.14, 0.99);
      alignHandFlatOnFloor(rig.rightHand, -1, -0.14, 0.99);
      setHand(rig, 'both', 'flat');
    },
  },

  /* =========================================================================
     13. SEATED BENT-KNEE CALF RAISE (90° soleus isolation, dumbbells rising
         squarely on distal thighs, articulated toes bending backward so
         forefeet stay 100% glued to the studio floor!)
     ========================================================================= */
  bent_knee_calf_raise: {
    order: 'up-first',
    camera: { pos: [2.05, 1.06, 1.98], target: [0.0, 0.62, 0.14] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = heels flat on floor, 1 = high soleus heel raise
      props.bench.visible = true;
      props.bench.position.set(0, 0, -0.10);
      props.bench.scale.set(1.0, 1.0, 0.70);
      props.leftDumbbell.visible = true;
      props.rightDumbbell.visible = true;

      // Upright seated posture on bench
      rig.pelvis.position.set(0, 0.51, -0.04);
      rig.pelvis.rotation.set(0.03, 0, 0);
      rig.spineLower.rotation.set(0.04, 0, 0);
      rig.spineUpper.rotation.set(0.03, 0, 0);
      rig.neck.rotation.set(-0.07, 0, 0);
      setScapula(rig, 0, -0.012, -0.006);

      // Exact metatarsal-hinge geometry: toe pivot stays 100% anchored on floor as heel rises!
      const plantar = lerp(0.0, 0.64, p); // 0° -> 37° soleus plantarflexion
      const heelLift = 0.106 * Math.sin(plantar); // Exact vertical lift for 0.106m ankle-to-ball span
      const ankleY = RIG_DIMS.FOOT_HEIGHT + heelLift;
      const ankleZ = 0.40 + 0.106 * (1 - Math.cos(plantar));

      _tL.set(0.13, ankleY, ankleZ);
      _tR.set(-0.13, ankleY, ankleZ);
      _pL.set(0.13, 0.65, 0.88);
      _pR.set(-0.13, 0.65, 0.88);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      // Foot plantarflexes UP while toes bend equally BACKWARD (dorsiflex) -> toes glued flat to floor!
      rig.leftFoot.rotation.set(plantar, 0, 0);
      rig.rightFoot.rotation.set(plantar, 0, 0);
      setToes(rig, -plantar * 0.94, -plantar * 0.94);

      // Hands hold dumbbells squarely atop distal thighs/knees rising vertically in lockstep
      const kneeTopY = 0.565 + heelLift * 0.98;
      const kneeTopZ = 0.34;
      _tL.set(0.15, kneeTopY, kneeTopZ);
      _tR.set(-0.15, kneeTopY, kneeTopZ);
      _pL.set(0.32, 0.72, 0.04);
      _pR.set(-0.32, 0.72, 0.04);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      props.leftDumbbell.position.set(0, -0.05, 0.02);
      props.rightDumbbell.position.set(0, -0.05, 0.02);
      props.leftDumbbell.rotation.set(0, 0, Math.PI / 2);
      props.rightDumbbell.rotation.set(0, 0, Math.PI / 2);
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     14. WALL TIBIALIS RAISE (Smoothly leaned against wall, heels stepped out,
         straight soft knees, pronounced forefoot dorsiflexion + extra toe pull!)
     ========================================================================= */
  wall_tibialis: {
    order: 'up-first',
    camera: { pos: [2.15, 1.05, 2.25], target: [0.0, 0.84, -0.04] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = feet flat on floor, 1 = maximal forefoot dorsiflexion
      props.wall.visible = true;

      // Back & glutes smoothly resting against vertical wall (front face z = -0.40)
      const leanBack = -0.34; // ~20° backward wall lean
      rig.pelvis.position.set(0, 0.84, -0.305);
      rig.pelvis.rotation.set(leanBack, 0, 0);
      rig.spineLower.rotation.set(0.26, 0, 0);
      rig.spineUpper.rotation.set(0.08, 0, 0);
      rig.neck.rotation.set(0.04, 0, 0);
      setScapula(rig, 0, -0.010, -0.008);

      // Heels stepped cleanly forward (~0.45m ahead of wall); knees straight with tiny protective unlock
      _tL.set(0.12, RIG_DIMS.FOOT_HEIGHT, 0.05);
      _tR.set(-0.12, RIG_DIMS.FOOT_HEIGHT, 0.05);
      _pL.set(0.12, 0.46, 0.55);
      _pR.set(-0.12, 0.46, 0.55);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      // Shin leans ~24° back -> +0.40 places foot flat on floor at p=0; -0.36 pulls forefoot high at p=1!
      const dorsi = lerp(0.40, -0.36, p);
      rig.leftFoot.rotation.set(dorsi, 0, 0);
      rig.rightFoot.rotation.set(dorsi, 0, 0);
      setToes(rig, -0.18 * p, -0.18 * p); // Extra toe pull toward shins!

      // Arms relaxed open against wall beside hips
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.05, 0, 0.14);
      rig.rightShoulder.rotation.set(0.05, 0, -0.14);
      rig.leftElbow.rotation.set(-0.16, 0, 0);
      rig.rightElbow.rotation.set(-0.16, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     15. WALL SIT (Isometric! Safe exact 115° included knee angle = 65° flexion,
         strictly vertical shins, back flat on wall, arms off thighs, breathing!)
     ========================================================================= */
  wall_sit: {
    order: 'iso',
    camera: { pos: [2.18, 1.12, 2.15], target: [0.0, 0.78, -0.05] },
    animate(rig, props, t, phaseInfo) {
      props.wall.visible = true;
      const breath = Math.sin(phaseInfo.elapsed * 1.65);

      // Back flush against wall (z = -0.40); exact 115.0° included knee angle (65° flexion)
      // Thighs slope gently down 25° from hips (y=0.66) to knees (y=0.48), shins dead-vertical!
      rig.pelvis.position.set(0, 0.682, -0.305);
      rig.pelvis.rotation.set(0, 0, 0);
      rig.spineLower.rotation.set(-0.01 + breath * 0.006, 0, 0);
      rig.spineUpper.rotation.set(-0.01 + breath * 0.012, 0, 0);
      rig.neck.rotation.set(0.02, 0, 0);
      setScapula(rig, -0.006, -0.010, -0.010);

      // Vertical shins directly above ankles (x = ±0.13, z = +0.085, 0° knee valgus)
      _tL.set(0.13, RIG_DIMS.FOOT_HEIGHT, 0.085);
      _tR.set(-0.13, RIG_DIMS.FOOT_HEIGHT, 0.085);
      _pL.set(0.13, 0.50, 0.75);
      _pR.set(-0.13, 0.50, 0.75);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      keepFootFlatWorld(rig.leftFoot, 0.0);
      keepFootFlatWorld(rig.rightFoot, 0.0);

      // Arms relaxed freely at sides against wall (NEVER pushing on thighs/knees!)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.04, 0, 0.14 + breath * 0.008);
      rig.rightShoulder.rotation.set(0.04, 0, -0.14 - breath * 0.008);
      rig.leftElbow.rotation.set(-0.24, 0, 0);
      rig.rightElbow.rotation.set(-0.24, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     16. SIDE-LYING HIP ABDUCTION (Pelvis locked vertically with 3.5° forward
         bias, top leg -8° behind midline, neutral/slightly-down toes, capped
         cleanly at 35° pure glute medius peak with zero lumbar hitching!
         Bottom arm & shoulder rest cleanly ON TOP of mat with zero clipping.)
     ========================================================================= */
  hip_abduction: {
    order: 'up-first',
    camera: { pos: [0.20, 1.34, 2.78], target: [0.08, 0.28, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = hovering in tension, 1 = crisp 35° glute medius peak
      props.mat.visible = true;
      props.mat.rotation.set(0, Math.PI / 2, 0);

      // Lying cleanly on RIGHT side along X-axis (head at -X, feet at +X, front facing +Z).
      // Athletic male outer shoulder/hip half-width is ~0.22m, so pelvis sits at y=0.225
      // keeping outer right hip & shoulder flush ON TOP of the mat (y >= 0.016) with zero clipping!
      rig.pelvis.position.set(0.06, 0.225, 0);
      rig.pelvis.rotation.set(0.06, 0, Math.PI / 2);
      // Slight upward ribcage lift (-0.05 rad) keeps lower shoulder comfortably on top of mat
      rig.spineLower.rotation.set(0, 0, -0.02);
      rig.spineUpper.rotation.set(0, 0, -0.05);
      rig.neck.rotation.set(0, 0, -0.10);

      // Working top LEFT leg: -8° hip extension (+0.14 rx), slight internal rotation (-0.09 ry ->
      // toes neutral/slightly down toward mat!), raising cleanly to 35° (0.61 rad) peak!
      rig.leftHip.rotation.order = 'XZY';
      rig.leftHip.rotation.set(0.14, -0.09, lerp(0.05, 0.61, p));
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.leftFoot.rotation.set(-0.18, 0, 0);

      // Bottom RIGHT leg bent 45° hip / 75° knee resting firmly ON TOP of mat for stability
      rig.rightHip.rotation.order = 'XZY';
      rig.rightHip.rotation.set(-0.78, 0, -0.12);
      rig.rightKnee.rotation.set(1.26, 0, 0);
      rig.rightFoot.rotation.set(0.12, 0, 0);

      // Bottom RIGHT arm solved via world-space IK: extended overhead along mat (-X) under head,
      // strictly ON TOP of mat (y >= 0.052) so it NEVER clips through the mat or floor!
      _tR.set(-0.84, 0.056, 0.05);
      _pR.set(-0.56, 0.072, 0.18);
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      alignHandFlatOnFloor(rig.rightHand, -1, -1.0, 0.0);

      // Top LEFT stabilizing hand planted flat on mat in front of chest with relaxed forward elbow
      _tL.set(-0.16, 0.042, 0.25);
      _pL.set(-0.18, 0.24, 0.46);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      alignHandFlatOnFloor(rig.leftHand, 1, 0.0, 1.0);

      setHand(rig, 'left', 'flat');
      setHand(rig, 'right', 'flat');
    },
  },

  /* =========================================================================
     17. SINGLE-LEG BALANCE REACH (Solid left-foot tripod with 0° knee valgus,
         controlled alternating anterior + posterolateral hip hinge & reach!)
     ========================================================================= */
  balance_reach: {
    order: 'up-first',
    camera: { pos: [1.66, 1.38, -1.68], target: [0.02, 0.74, 0.04] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = tall single-leg balance, 1 = controlled reach
      const isForwardReach = (phaseInfo.cycleIndex % 2) === 0;

      // Controlled stance knee flexion & hip hinge; pelvis stays level (zero drop!)
      const pelvisY = lerp(RIG_DIMS.PELVIS_STAND_Y - 0.01, RIG_DIMS.PELVIS_STAND_Y - 0.11, p);
      rig.pelvis.position.set(0.02, pelvisY, lerp(0, isForwardReach ? -0.06 : -0.09, p));
      rig.pelvis.rotation.set(
        lerp(0.03, isForwardReach ? 0.34 : 0.48, p),
        0,
        0
      );
      rig.spineLower.rotation.set(lerp(0, 0.04, p), 0, 0);
      rig.spineUpper.rotation.set(0, 0, 0);
      rig.neck.rotation.set(lerp(0, isForwardReach ? -0.22 : -0.32, p), 0, 0);
      setScapula(rig, -0.008, -0.012, -0.010);

      // Stance LEFT foot locked 100% flat on floor; knee tracks straight over 2nd-3rd toe (0° valgus!)
      _tL.set(0.09, RIG_DIMS.FOOT_HEIGHT, 0);
      _pL.set(0.09, 0.48, 0.68);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      keepFootFlatWorld(rig.leftFoot, lerp(-0.02, -0.32, p));

      // Free RIGHT leg executes controlled multi-directional reach (anterior toe-kiss / posterolateral reach)
      rig.rightHip.rotation.order = 'XZY';
      if (isForwardReach) {
        rig.rightHip.rotation.set(lerp(-0.14, -0.58, p), 0, -0.06);
        rig.rightKnee.rotation.set(lerp(0.24, 0.08, p), 0, 0);
        rig.rightFoot.rotation.set(0.32, 0, 0);
      } else {
        rig.rightHip.rotation.set(lerp(-0.10, 0.30, p), 0, lerp(-0.08, -0.52, p));
        rig.rightKnee.rotation.set(lerp(0.24, 0.10, p), 0, 0);
        rig.rightFoot.rotation.set(0.30, 0, 0);
      }

      // Athletic balance arms out naturally
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(-0.12, -0.36, p), 0, lerp(0.36, 0.72, p));
      rig.rightShoulder.rotation.set(lerp(-0.12, isForwardReach ? -0.42 : -0.68, p), 0, lerp(-0.36, -0.68, p));
      rig.leftElbow.rotation.set(-0.26, 0, 0);
      rig.rightElbow.rotation.set(-0.26, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     18. MCGILL BIRD-DOG (0° strict horizontal heel-drive — NEVER kicking high!,
         clenched fist thumb-up reaching horizontally, 100% flat neutral spine!)
     ========================================================================= */
  bird_dog: {
    order: 'up-first',
    camera: { pos: [1.62, 1.38, -1.45], target: [0.0, 0.40, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = quadruped tabletop, 1 = McGill horizontal hold
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);

      const leftArmActive = (phaseInfo.cycleIndex % 2) === 0;

      // 100% flat neutral quadruped spine & level pelvis ("coffee cup on lower back")
      // Pelvis height 0.495m plants kneecap flush on mat (0.018m); subtle 8.5° anatomical slope
      // accounts for arm > thigh length so planted arm locks straight under shoulder!
      const quadSlope = 0.15;
      rig.pelvis.position.set(0, 0.495, -0.22);
      rig.pelvis.rotation.set(Math.PI / 2 - quadSlope, 0, 0);
      rig.spineLower.rotation.set(0.0, 0, 0);
      rig.spineUpper.rotation.set(0.0, 0, 0);
      rig.neck.rotation.set(-0.08, 0, 0); // Neutral gaze straight down at mat

      const handZ = 0.27;
      const handY = 0.038;

      // Stance scapula pushes floor away (zero winging/sag); reaching scapula stays packed down
      setScapula(rig, 0, leftArmActive ? -0.012 : 0, leftArmActive ? 0 : 0.016, 'left');
      setScapula(rig, 0, leftArmActive ? 0 : -0.012, leftArmActive ? 0.016 : 0, 'right');

      const plantHand = (isLeft) => {
        const sx = isLeft ? 0.20 : -0.20;
        _tL.set(sx, handY, handZ);
        _pL.set(sx * 1.12, 0.32, handZ - 0.36);
        solveTwoBoneLimb(
          isLeft ? rig.leftShoulder : rig.rightShoulder,
          isLeft ? rig.leftElbow : rig.rightElbow,
          RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm'
        );
        alignHandFlatOnFloor(isLeft ? rig.leftHand : rig.rightHand, isLeft ? 1 : -1, 0, 1);
        setHand(rig, isLeft ? 'left' : 'right', 'flat');
      };

      const plantLeg = (isLeft) => {
        const hip = isLeft ? rig.leftHip : rig.rightHip;
        const knee = isLeft ? rig.leftKnee : rig.rightKnee;
        const foot = isLeft ? rig.leftFoot : rig.rightFoot;
        const toes = isLeft ? rig.leftToes : rig.rightToes;
        hip.rotation.set(-1.57 + quadSlope, 0, 0); // Thigh strictly vertical down to mat
        knee.rotation.set(1.57, 0, 0); // Shin lies flat backward on mat
        foot.rotation.set(0.06, 0, 0); // Tucked toes for crisp quadruped anchor
        if (toes) toes.rotation.set(-0.82, 0, 0);
      };

      if (leftArmActive) {
        plantHand(false);
        plantLeg(true);

        // Left clenched fist reaches STRICTLY HORIZONTAL (y = 0.56, thumb-up irradiation!)
        _tL.set(0.20, lerp(handY, 0.56, p), lerp(handZ, 0.83, p));
        _pL.set(0.22, lerp(0.32, 0.45, p), lerp(handZ - 0.36, 0.52, p));
        solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
        if (p < 0.08) {
          alignHandFlatOnFloor(rig.leftHand, 1, 0, 1);
          setHand(rig, 'left', 'flat');
        } else {
          rig.leftHand.rotation.set(0, 0, 0);
          setHand(rig, 'left', 'grip');
        }

        // Right leg: 0° world horizontal heel-drive (straight line heel-to-skull, NEVER kicked above hip!)
        rig.rightHip.rotation.set(lerp(-1.57 + quadSlope, quadSlope, p), 0, 0);
        rig.rightKnee.rotation.set(lerp(1.57, 0.03, p), 0, 0);
        rig.rightFoot.rotation.set(lerp(0.06, -0.22, p), 0, 0); // Dorsiflexed heel push back!
        if (rig.rightToes) rig.rightToes.rotation.set(lerp(-0.82, 0, p), 0, 0);
      } else {
        plantHand(true);
        plantLeg(false);

        // Right clenched fist reaches strictly horizontal
        _tR.set(-0.20, lerp(handY, 0.56, p), lerp(handZ, 0.83, p));
        _pR.set(-0.22, lerp(0.32, 0.45, p), lerp(handZ - 0.36, 0.52, p));
        solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
        if (p < 0.08) {
          alignHandFlatOnFloor(rig.rightHand, -1, 0, 1);
          setHand(rig, 'right', 'flat');
        } else {
          rig.rightHand.rotation.set(0, 0, 0);
          setHand(rig, 'right', 'grip');
        }

        // Left leg: 0° world horizontal heel-drive
        rig.leftHip.rotation.set(lerp(-1.57 + quadSlope, quadSlope, p), 0, 0);
        rig.leftKnee.rotation.set(lerp(1.57, 0.03, p), 0, 0);
        rig.leftFoot.rotation.set(lerp(0.06, -0.22, p), 0, 0);
        if (rig.leftToes) rig.leftToes.rotation.set(lerp(-0.82, 0, p), 0, 0);
      }
    },
  },

  /* =========================================================================
     19. REVERSE CRUNCH (True posterior pelvic tilt curling tailbone ~10cm off
         mat toward ribs, fixed ~95° knees, upper back & head glued to mat!)
     ========================================================================= */
  reverse_crunch: {
    order: 'up-first',
    camera: { pos: [1.68, 1.04, 1.34], target: [0.0, 0.28, 0.04] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = knees ~95° active PPT, 1 = tailbone curled 10cm off mat
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);

      // Sacrum/tailbone peels cleanly 10cm vertically off mat via true posterior pelvic tilt
      rig.pelvis.position.set(0, lerp(0.105, 0.205, p), lerp(0.04, -0.02, p));
      rig.pelvis.rotation.set(lerp(-Math.PI / 2 - 0.08, -Math.PI / 2 - 0.56, p), 0, 0);

      // Lumbar segments flex sequentially while upper thorax, scapulae & head stay 100% glued to mat!
      rig.spineLower.rotation.set(lerp(0.06, 0.28, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.05, 0.26, p), 0, 0);
      rig.neck.rotation.set(0.12, 0, 0);

      // Fixed ~95° knee angle (zero shin kicking / hip-flexor pendulum swing!)
      const hipFlex = lerp(-1.44, -1.92, p);
      const kneeFlex = lerp(1.64, 1.72, p);
      rig.leftHip.rotation.set(hipFlex, 0, 0.04);
      rig.rightHip.rotation.set(hipFlex, 0, -0.04);
      rig.leftKnee.rotation.set(kneeFlex, 0, 0);
      rig.rightKnee.rotation.set(kneeFlex, 0, 0);
      rig.leftFoot.rotation.set(0.24, 0, 0);
      rig.rightFoot.rotation.set(0.24, 0, 0);

      // Flat palms resting calmly on mat beside body for light anti-rock control
      _tL.set(0.32, 0.038, 0.02);
      _tR.set(-0.32, 0.038, 0.02);
      _pL.set(0.36, 0.046, -0.24);
      _pR.set(-0.36, 0.046, -0.24);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      alignHandFlatOnFloor(rig.leftHand, 1, 0.14, 0.99);
      alignHandFlatOnFloor(rig.rightHand, -1, -0.14, 0.99);
      setHand(rig, 'both', 'flat');
    },
  },

  /* =========================================================================
     20. MCGILL SIDE PLANK (Isometric! Propped on right elbow strictly beneath
         shoulder, rigid straight side body line, top hand on hip, breathing!)
     ========================================================================= */
  side_plank: {
    order: 'iso',
    camera: { pos: [0.56, 0.96, 2.16], target: [-0.02, 0.34, 0.0] },
    animate(rig, props, t, phaseInfo) {
      props.mat.visible = true;
      props.mat.rotation.set(0, Math.PI / 2, 0);
      const breath = Math.sin(phaseInfo.elapsed * 1.7);

      // Propped on RIGHT elbow directly beneath right shoulder; rigid straight 19° beam from ankles to skull
      const tilt = 0.33;
      const ankleX = 0.82;
      const ankleY = 0.07;
      const pelvisDist = 0.89;

      rig.pelvis.position.set(
        ankleX - pelvisDist * Math.cos(tilt),
        ankleY + pelvisDist * Math.sin(tilt) + breath * 0.004,
        0
      );
      rig.pelvis.rotation.set(0, 0, Math.PI / 2 - tilt);
      rig.spineLower.rotation.set(0, 0, 0.0);
      rig.spineUpper.rotation.set(0, 0, breath * 0.007);
      rig.neck.rotation.set(0, 0, 0.0); // Straight neutral neck (zero droop!)

      // Supporting right scapula actively depressed/packed (zero sagging into shoulder socket!)
      setScapula(rig, 0, -0.016, 0, 'right');

      // Stacked straight legs, neutral ankles
      rig.leftHip.rotation.set(0, 0, 0.02);
      rig.rightHip.rotation.set(0, 0, -0.02);
      rig.leftKnee.rotation.set(0.02, 0, 0);
      rig.rightKnee.rotation.set(0.02, 0, 0);
      rig.leftFoot.rotation.set(-0.08, 0, 0);
      rig.rightFoot.rotation.set(-0.08, 0, 0);

      // Supporting RIGHT humerus strictly vertical (elbow directly beneath right shoulder on mat!)
      _tR.set(-0.535, 0.038, 0.26);
      _pR.set(-0.535, 0.046, 0.0);
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      alignHandFlatOnFloor(rig.rightHand, -1, 0, 1);

      // Top LEFT hand resting cleanly on top hip (keeps red obliques 100% unobstructed)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.04, -0.22, 0.42);
      rig.leftElbow.rotation.set(-1.18, 0, 0);

      setHand(rig, 'right', 'flat');
      setHand(rig, 'left', 'neutral');
    },
  },

  /* =========================================================================
     21. HOLLOW BODY HOLD (Isometric! Lower back pressed 100% flush into mat,
         lifted shoulder blades, straight legs hovering ~22°, arms long overhead!)
     ========================================================================= */
  hollow_body: {
    order: 'iso',
    camera: { pos: [1.62, 1.08, 1.46], target: [0.0, 0.22, 0.0] },
    animate(rig, props, t, phaseInfo) {
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);
      const breath = Math.sin(phaseInfo.elapsed * 1.85);

      // IRON RULE: 100% lumbar flush contact with mat via strong posterior pelvic tilt!
      rig.pelvis.position.set(0, 0.105, 0.02);
      rig.pelvis.rotation.set(-Math.PI / 2 - 0.18, 0, 0);

      // Upper thoracic curl lifts inferior scapulae cleanly off mat; chin softly tucked
      rig.spineLower.rotation.set(0.20, 0, 0);
      rig.spineUpper.rotation.set(0.30 + breath * 0.012, 0, 0);
      rig.neck.rotation.set(0.22, 0, 0);
      setScapula(rig, 0.008, 0.010, 0.018); // Gently protracted off mat

      // Straight legs pressed tightly together hovering ~22° above floor with pointed toes
      rig.leftHip.rotation.set(-0.22 + breath * 0.008, 0, 0.02);
      rig.rightHip.rotation.set(-0.22 + breath * 0.008, 0, -0.02);
      rig.leftKnee.rotation.set(0.03, 0, 0);
      rig.rightKnee.rotation.set(0.03, 0, 0);
      rig.leftFoot.rotation.set(0.62, 0, 0);
      rig.rightFoot.rotation.set(0.62, 0, 0);
      setToes(rig, 0.24, 0.24);

      // Straight arms extended long overhead beside ears matching the shallow concave dish
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(-2.92, 0, 0.09);
      rig.rightShoulder.rotation.set(-2.92, 0, -0.09);
      rig.leftElbow.rotation.set(-0.06, 0, 0);
      rig.rightElbow.rotation.set(-0.06, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     22. PASSIVE DEAD HANG (Isometric! Passive scapular elevation +0.036m for
         spinal & shoulder decompression, calm belly breathing sway, locked bar!)
     ========================================================================= */
  dead_hang: {
    order: 'iso',
    camera: { pos: [1.50, 1.82, -2.38], target: [0.0, 1.44, 0.0] },
    animate(rig, props, t, phaseInfo) {
      props.pullupBar.visible = true;
      const sway = Math.sin(phaseInfo.elapsed * 0.95) * 0.012;
      const breath = Math.sin(phaseInfo.elapsed * 1.15); // Slow calming ~5.5s diaphragmatic breath

      const barY = RIG_DIMS.BAR_HIGH_Y;

      // PASSIVE DECOMPRESSION: scapulae relax visibly UPWARD (+0.036m toward ears!)
      setScapula(rig, 0, 0.036, 0);

      // Subtle exhale axial decompression lengthen + calm pendulum stillness
      rig.pelvis.position.set(0, 1.15 - breath * 0.005, -0.04 + sway * 0.5);
      rig.pelvis.rotation.set(sway, 0, 0);
      rig.spineUpper.rotation.set(0.02 + breath * 0.014, 0, 0);
      rig.neck.rotation.set(0.05, 0, 0);

      // Fully relaxed straight legs hovering cleanly above floor
      rig.leftHip.rotation.set(0.03 + sway * 0.5, 0, 0.03);
      rig.rightHip.rotation.set(0.03 + sway * 0.5, 0, -0.03);
      rig.leftKnee.rotation.set(0.06, 0, 0);
      rig.rightKnee.rotation.set(0.06, 0, 0);
      rig.leftFoot.rotation.set(0.42, 0, 0);
      rig.rightFoot.rotation.set(0.42, 0, 0);

      // Shoulder-width overhand grip 100% locked onto bar with straight relaxed elbows
      const gripX = 0.22;
      _tL.set(gripX, barY - 0.048, 0);
      _tR.set(-gripX, barY - 0.048, 0);
      _pL.set(gripX + 0.10, 1.78, 0.26);
      _pR.set(-gripX - 0.10, 1.78, 0.26);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     23. CONTROLLED V-UP / SOFT-KNEE TUCK (Smooth symmetrical folding from
         hollow hover to ~82° soft-knee V balance, zero jerky momentum!)
     ========================================================================= */
  v_up_controlled: {
    order: 'up-first',
    camera: { pos: [1.86, 1.12, 1.32], target: [0.0, 0.38, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = hollow hover start, 1 = balanced symmetrical soft-knee V
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);

      // Smooth transition from lumbar flush contact (p=0) to gluteal/ischial balance point (p=1)
      rig.pelvis.position.set(0, lerp(0.105, 0.122, p), 0);
      // Symmetrical pocketknife fold: torso lifts cleanly to ~48° above floor with proud chest
      rig.pelvis.rotation.set(lerp(-1.52, -0.74, p), 0, 0);
      rig.spineLower.rotation.set(lerp(0.14, 0.14, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.22, 0.14, p), 0, 0);
      rig.neck.rotation.set(lerp(0.20, 0.08, p), 0, 0);
      setScapula(rig, 0, lerp(0.010, -0.012, p), lerp(0.008, 0.016, p));

      // Symmetrical soft-knee legs (protects lumbar spine while forming crisp ~82° V at peak)
      rig.leftHip.rotation.set(lerp(-0.34, -1.56, p), 0, 0.02);
      rig.rightHip.rotation.set(lerp(-0.34, -1.56, p), 0, -0.02);
      rig.leftKnee.rotation.set(lerp(0.28, 0.54, p), 0, 0);
      rig.rightKnee.rotation.set(lerp(0.28, 0.54, p), 0, 0);
      rig.leftFoot.rotation.set(0.50, 0, 0);
      rig.rightFoot.rotation.set(0.50, 0, 0);
      setToes(rig, 0.20, 0.20);

      // Arms glide smoothly in sync with torso from overhead reach toward mid-shins
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lerp(-2.76, -1.04, p), 0, lerp(0.12, 0.07, p));
      rig.rightShoulder.rotation.set(lerp(-2.76, -1.04, p), 0, lerp(-0.12, -0.07, p));
      rig.leftElbow.rotation.set(-0.10, 0, 0);
      rig.rightElbow.rotation.set(-0.10, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     24. EXPLOSIVE PLYOMETRIC PUSH-UP (Controlled eccentric -> explosive push
         -> 9.5cm parabolic hand liftoff -> soft bent-elbow catch & absorb!)
     ========================================================================= */
  explosive_pushup: {
    order: 'down-first',
    camera: { pos: [2.45, 0.88, 1.72], target: [0.0, 0.36, 0.08] },
    animate(rig, props, t, phaseInfo) {
      const T = 2.10;
      const u = (phaseInfo.elapsed % T) / T;

      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.05);

      // Piecewise ballistic cycle pivoting rigidly around metatarsals on mat (ankleY = 0.125, ankleZ = -0.85)
      let bodyPitch = 1.234;
      let handLift = 0.0;
      let depth = 0.0; // 0 = top lockout, 1 = bottom stretch
      let airborne = false;
      let flightPar = 0.0;
      let punchAmt = 0.0;

      if (u < 0.36) {
        // 1. Controlled eccentric descent (lockout -> chest ~9cm off mat)
        const e = smoothstep(u / 0.36);
        bodyPitch = lerp(1.234, 1.504, e);
        depth = e;
      } else if (u < 0.42) {
        // 2. Tight elastic stretch reversal at bottom
        bodyPitch = 1.504;
        depth = 1.0;
      } else if (u < 0.56) {
        // 3. Explosive concentric push-off (cubic acceleration)
        const a = (u - 0.42) / 0.14;
        const c = Math.pow(a, 1.8);
        bodyPitch = lerp(1.504, 1.212, c);
        depth = 1.0 - c;
        punchAmt = smoothstep((a - 0.55) / 0.45);
      } else if (u < 0.70) {
        // 4. True parabolic airborne flight (9.5cm clean hand liftoff!)
        const f = (u - 0.56) / 0.14;
        flightPar = 4 * f * (1 - f);
        bodyPitch = 1.212 - 0.044 * flightPar; // Peaks at 1.168 rad
        handLift = 0.095 * flightPar;
        airborne = f > 0.06 && f < 0.94;
        punchAmt = flightPar;
      } else if (u < 0.82) {
        // 5. Soft bent-elbow landing catch & eccentric absorption (zero jarring lock!)
        const a = smoothstep((u - 0.70) / 0.12);
        bodyPitch = lerp(1.212, 1.363, a);
        depth = lerp(0.0, 0.48, a);
      } else {
        // 6. Smooth press back to tall plank lockout
        const a = smoothstep((u - 0.82) / 0.18);
        bodyPitch = lerp(1.363, 1.234, a);
        depth = lerp(0.48, 0.0, a);
      }

      const ankleZ = -0.85;
      const ankleY = 0.125;
      const pelvisDist = 0.87;

      rig.pelvis.position.set(
        0,
        ankleY + pelvisDist * Math.cos(bodyPitch),
        ankleZ + pelvisDist * Math.sin(bodyPitch)
      );
      rig.pelvis.rotation.set(bodyPitch, 0, 0);

      // Rock-solid hollow plank core (zero worming / lumbar sag)
      rig.spineLower.rotation.set(-0.03, 0, 0);
      rig.spineUpper.rotation.set(lerp(0.03, -0.04, depth), 0, 0);
      rig.neck.rotation.set(-0.24, 0, 0);

      // Scapular rhythm: protracted lockout -> retracted bottom -> active serratus punch at takeoff
      const scapOut = lerp(0.008, -0.014, depth) + 0.004 * punchAmt;
      const scapUp = lerp(-0.010, -0.016, depth);
      const scapFwd = lerp(0.020, -0.024, depth) + 0.008 * punchAmt;
      setScapula(rig, scapOut, scapUp, scapFwd);

      // Straight locked legs anchored firmly on bent toes throughout flight
      rig.leftHip.rotation.set(0.02, 0, 0.03);
      rig.rightHip.rotation.set(0.02, 0, -0.03);
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.rightKnee.rotation.set(0.04, 0, 0);
      rig.leftFoot.rotation.set(lerp(0.30, 0.06, depth), 0, 0);
      rig.rightFoot.rotation.set(lerp(0.30, 0.06, depth), 0, 0);
      setToes(rig, -0.90, -0.90);

      // Hands lift 9.5cm cleanly off mat at apex while elbows maintain strict 45° arrow tuck
      const handX = 0.27;
      const handY = 0.038 + handLift;
      const handZ = 0.47 - 0.015 * flightPar;
      const poleY = lerp(0.68, 0.56, depth) + 0.08 * flightPar;

      _tL.set(handX, handY, handZ);
      _tR.set(-handX, handY, handZ);
      _pL.set(handX + 0.34, poleY, -0.04);
      _pR.set(-handX - 0.34, poleY, -0.04);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      if (airborne) {
        alignHandFlatOnFloor(rig.leftHand, 1, 0.16, 0.987);
        alignHandFlatOnFloor(rig.rightHand, -1, -0.16, 0.987);
        // Subtle natural palmar wrist droop at flight apex before snapping flat for catch
        rig.leftHand.rotateZ(-0.22 * flightPar);
        rig.rightHand.rotateZ(0.22 * flightPar);
        setHand(rig, 'both', 'open');
      } else {
        alignHandFlatOnFloor(rig.leftHand, 1, 0.16, 0.987);
        alignHandFlatOnFloor(rig.rightHand, -1, -0.16, 0.987);
        setHand(rig, 'both', 'flat');
      }
    },
  },

  /* =========================================================================
     25. DEEP-TIER SPLIT OSCILLATIONS (Plus Plyos: full flat front foot,
         continuous 1.39 Hz elastic 12cm pulses in deep 98°-117° split range,
         0° knee valgus, rear knee clearing floor by ~14.5cm!)
     ========================================================================= */
  deep_split_oscillation: {
    order: 'down-first',
    camera: { pos: [2.15, 1.08, 1.92], target: [0.0, 0.72, 0.02] },
    animate(rig, props, t, phaseInfo) {
      const T = 0.72;
      const u = (phaseInfo.elapsed % T) / T;
      // Snappy elastic turnaround spring pulse staying inside loaded lower split range
      const sRaw = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      const s = Math.pow(sRaw, 0.88); // 0 = upper pulse, 1 = deep elastic bottom

      // Tall stacked ribcage over level pelvis (12cm continuous spring amplitude)
      rig.pelvis.position.set(0, lerp(0.670, 0.550, s), lerp(0.02, 0.00, s));
      rig.pelvis.rotation.set(lerp(0.09, 0.14, s), 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.00, 0, 0);
      rig.neck.rotation.set(-0.06, 0, 0);
      setScapula(rig, -0.006, -0.012, -0.008);

      // Front LEFT foot planted 100% FLAT (full-foot Deep-Tier loading!), 0° knee valgus
      _tL.set(0.13, RIG_DIMS.FOOT_HEIGHT, 0.44);
      _pL.set(0.13, lerp(0.52, 0.44, s), 0.96);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      keepFootFlatWorld(rig.leftFoot, lerp(-0.16, -0.28, s));

      // Rear RIGHT foot anchored high on ball of foot; rear knee hovers ~14.5cm cleanly above floor
      _tR.set(-0.13, 0.145, -0.44);
      _pR.set(-0.13, lerp(0.36, 0.20, s), 0.20);
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      rig.rightFoot.rotation.set(lerp(0.66, 0.78, s), 0, 0);
      setToes(rig, 0.0, -0.82);

      // Reciprocal athletic guard arms (opposite right arm forward)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(lerp(-0.56, -0.68, s), 0, -0.14);
      rig.leftShoulder.rotation.set(lerp(0.28, 0.38, s), 0, 0.14);
      rig.leftElbow.rotation.set(-1.48, 0, 0);
      rig.rightElbow.rotation.set(-1.48, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     26. LIGHT-TIER POGO JUMPS (2.38 Hz rapid stiff-ankle tendon recoil,
         GCT < 200ms, 5.5cm parabolic air gap, active dorsiflexion in flight!)
     ========================================================================= */
  pogo_jumps: {
    order: 'up-first',
    camera: { pos: [2.32, 1.12, 2.38], target: [0.0, 0.90, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const T = 0.42;
      const u = (phaseInfo.elapsed % T) / T;

      let pelvisY = 0.916;
      let ankleY = 0.088;
      let footRx = 0.16;
      let toesRx = -0.18;
      let armPump = 0.0;

      if (u < 0.23) {
        // Stiff eccentric Achilles-soleus yield (heel hovers ~1.2cm off floor, never slaps flat!)
        const a = smoothstep(u / 0.23);
        pelvisY = lerp(0.916, 0.884, a);
        ankleY = lerp(0.088, 0.072, a);
        footRx = lerp(0.16, 0.06, a);
        toesRx = lerp(-0.18, -0.10, a);
        armPump = lerp(0.02, 0.06, a);
      } else if (u < 0.46) {
        // Explosive elastic plantarflexion recoil
        const a = smoothstep((u - 0.23) / 0.23);
        pelvisY = lerp(0.884, 0.936, a);
        ankleY = lerp(0.072, 0.098, a);
        footRx = lerp(0.06, 0.34, a);
        toesRx = lerp(-0.10, -0.32, a);
        armPump = lerp(0.06, -0.14, a);
      } else {
        // Parabolic airborne flight (5.5cm air clearance) + ACTIVE DORSIFLEXION at apex!
        const f = (u - 0.46) / 0.54;
        const par = 4 * f * (1 - f);
        pelvisY = lerp(0.936, 0.916, f) + 0.055 * par;
        ankleY = lerp(0.098, 0.088, f) + 0.055 * par;
        if (f < 0.5) {
          const d = smoothstep(f / 0.5);
          footRx = lerp(0.34, -0.22, d); // Active dorsiflexion (toes pull UP toward shins!)
          toesRx = lerp(-0.32, -0.06, d);
        } else {
          const d = smoothstep((f - 0.5) / 0.5);
          footRx = lerp(-0.22, 0.16, d); // Pre-tension forefoot for stiff strike
          toesRx = lerp(-0.06, -0.18, d);
        }
        armPump = lerp(-0.14, 0.02, f);
      }

      // Tall vertical plumb line (zero hip hinge or torso collapse)
      rig.pelvis.position.set(0, pelvisY, 0);
      rig.pelvis.rotation.set(0.02, 0, 0);
      rig.spineLower.rotation.set(0, 0, 0);
      rig.spineUpper.rotation.set(0, 0, 0);
      rig.neck.rotation.set(0, 0, 0);
      setScapula(rig, -0.006, -0.014, -0.008);

      // Tall athletic knees (~158°-172° included, never donkey-kicking)
      const poleY = 0.48 + (pelvisY - 0.916) * 0.8;
      _tL.set(0.11, ankleY, 0.0);
      _tR.set(-0.11, ankleY, 0.0);
      _pL.set(0.11, poleY, 0.68);
      _pR.set(-0.11, poleY, 0.68);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      rig.leftFoot.rotation.set(footRx, 0, 0);
      rig.rightFoot.rotation.set(footRx, 0, 0);
      setToes(rig, toesRx, toesRx);

      // Elbows bent strictly 90° beside ribs with tight rhythmic micro-pump
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(armPump, 0, 0.14);
      rig.rightShoulder.rotation.set(armPump, 0, -0.14);
      rig.leftElbow.rotation.set(-1.57, 0, 0);
      rig.rightElbow.rotation.set(-1.57, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     27. STEP-IN TOE TAPS (1.85 Hz alternating stiff-ankle forefoot rebound
         taps, 0° knee valgus, level pelvis, reciprocal runner arm pump!)
     ========================================================================= */
  step_in_toe_tap: {
    order: 'up-first',
    camera: { pos: [1.85, 1.05, 2.38], target: [0.0, 0.84, 0.04] },
    animate(rig, props, t, phaseInfo) {
      const T_half = 0.54;
      const T_full = T_half * 2;
      const cyc = phaseInfo.elapsed % T_full;
      const leftActive = cyc < T_half;
      const s = (cyc % T_half) / T_half;
      const sign = leftActive ? 1 : -1;

      // Seamless boundary-matched alternating trajectories (Active at s=1 === Opposite at s=0)
      let actY, actZ, actFoot, actToes;
      let oppY, oppZ, oppFoot, oppToes;
      let pelvisY, pelvisX, pelvisRx;
      let actArmRx, oppArmRx;

      if (s < 0.36) {
        // 1. Crisp step-in downward strike onto stiff forefoot (hot-stove bounce!)
        const a = smoothstep(s / 0.36);
        actY = lerp(0.23, 0.078, a);
        actZ = lerp(0.16, 0.09, a);
        actFoot = lerp(-0.24, 0.18, a);
        actToes = lerp(0.0, -0.22, a);

        oppY = lerp(0.084, 0.135, a);
        oppZ = lerp(-0.02, -0.04, a);
        oppFoot = lerp(0.16, 0.10, a);
        oppToes = lerp(-0.18, -0.06, a);

        pelvisY = lerp(0.918, 0.897, a);
        pelvisX = lerp(-0.02, 0.015, a) * sign;
        pelvisRx = lerp(0.06, 0.07, a);
        actArmRx = lerp(0.34, -0.10, a);
        oppArmRx = lerp(-0.46, 0.10, a);
      } else if (s < 0.66) {
        // 2. Elastic forefoot rebound pop back up into active dorsiflexion
        const a = smoothstep((s - 0.36) / 0.30);
        actY = lerp(0.078, 0.21, a);
        actZ = lerp(0.09, 0.12, a);
        actFoot = lerp(0.18, -0.24, a);
        actToes = lerp(-0.22, 0.0, a);

        oppY = lerp(0.135, 0.084, a);
        oppZ = lerp(-0.04, -0.01, a);
        oppFoot = lerp(0.10, 0.16, a);
        oppToes = lerp(-0.06, -0.18, a);

        pelvisY = lerp(0.897, 0.932, a);
        pelvisX = lerp(0.015, 0.02, a) * sign;
        pelvisRx = lerp(0.07, 0.05, a);
        actArmRx = lerp(-0.10, 0.28, a);
        oppArmRx = lerp(0.10, -0.38, a);
      } else {
        // 3. Smooth side exchange (Active settles into stance, Opposite lifts to hover!)
        const a = smoothstep((s - 0.66) / 0.34);
        actY = lerp(0.21, 0.084, a);
        actZ = lerp(0.12, -0.02, a);
        actFoot = lerp(-0.24, 0.16, a);
        actToes = lerp(0.0, -0.18, a);

        oppY = lerp(0.084, 0.23, a);
        oppZ = lerp(-0.01, 0.16, a);
        oppFoot = lerp(0.16, -0.24, a);
        oppToes = lerp(-0.18, 0.0, a);

        pelvisY = lerp(0.932, 0.918, a);
        pelvisX = 0.02 * sign; // Matches -0.02 * (-sign) on next half-cycle!
        pelvisRx = lerp(0.05, 0.06, a);
        actArmRx = lerp(0.28, -0.46, a);
        oppArmRx = lerp(-0.38, 0.34, a);
      }

      // Upright athletic posture, strictly 0° pelvic drop
      rig.pelvis.position.set(pelvisX, pelvisY, 0.01);
      rig.pelvis.rotation.set(pelvisRx, 0, 0);
      rig.spineLower.rotation.set(0, 0, 0);
      rig.spineUpper.rotation.set(0, 0, 0);
      rig.neck.rotation.set(-0.03, 0, 0);
      setScapula(rig, -0.006, -0.012, -0.008);

      const lY = leftActive ? actY : oppY;
      const lZ = leftActive ? actZ : oppZ;
      const rY = leftActive ? oppY : actY;
      const rZ = leftActive ? oppZ : actZ;

      // Knee poles locked strictly at x = ±0.11 (0° valgus!)
      _tL.set(0.11, lY, lZ);
      _tR.set(-0.11, rY, rZ);
      _pL.set(0.11, 0.50 + lY * 0.25, 0.72);
      _pR.set(-0.11, 0.50 + rY * 0.25, 0.72);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      rig.leftFoot.rotation.set(leftActive ? actFoot : oppFoot, 0, 0);
      rig.rightFoot.rotation.set(leftActive ? oppFoot : actFoot, 0, 0);
      setToes(rig, leftActive ? actToes : oppToes, leftActive ? oppToes : actToes);

      // Coordinated reciprocal sagittal runner arm swing
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(leftActive ? actArmRx : oppArmRx, 0, 0.14);
      rig.rightShoulder.rotation.set(leftActive ? oppArmRx : actArmRx, 0, -0.14);
      rig.leftElbow.rotation.set(-1.54, 0, 0);
      rig.rightElbow.rotation.set(-1.54, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     28. RHYTHMIC A-SKIPS (In-place double-contact elastic skip hop on stance
         forefoot synced with crisp 80° knee drive, 90° vertical shin, 15°
         dorsiflexion, and cheek-to-hip reciprocal arm drive!)
     ========================================================================= */
  rhythmic_skips: {
    order: 'up-first',
    camera: { pos: [2.25, 1.08, 1.85], target: [0.0, 0.90, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const T_half = 0.68;
      const T_full = T_half * 2;
      const cyc = phaseInfo.elapsed % T_full;
      const leftSwing = cyc < T_half;
      const s = (cyc % T_half) / T_half;

      let pelvisY = 0.916;
      let pelvisRx = 0.05;
      // Stance leg world ankle + foot pitch
      let stY = 0.085;
      let stZ = 0.00;
      let stFoot = 0.18;
      let stToes = -0.22;
      // Swing leg world ankle (computed seamlessly from sprint A-pose angles -> ground strike!)
      let swY = 0.145;
      let swZ = -0.03;
      let swFoot = -0.20;
      let swToes = -0.04;
      let swArmRx = 0.0;
      let stArmRx = 0.0;

      // Exact ankle target for textbook 80° hip flex (-1.40) + 90° vertical shin (+1.57) at pelvisY = 0.968:
      // knee = (0.948 - 0.073, +0.424) = (0.875, +0.424); ankle = (0.455, +0.353)
      const peakSwY = 0.455;
      const peakSwZ = 0.355;

      if (s < 0.26) {
        // 1. Contact 1: Stance load & swing knee drive initiation
        const a = smoothstep(s / 0.26);
        pelvisY = 0.916 - 0.021 * Math.sin(a * Math.PI);
        stY = 0.085;
        stZ = 0.00;
        stFoot = lerp(0.16, 0.20, a);
        stToes = -0.22;

        swY = lerp(0.145, 0.32, a);
        swZ = lerp(-0.03, 0.22, a);
        swFoot = lerp(0.12, -0.24, a);
        swToes = -0.05;

        swArmRx = lerp(-0.28, 0.32, a);
        stArmRx = lerp(0.28, -0.38, a);
      } else if (s < 0.56) {
        // 2. SIGNATURE DOUBLE-CONTACT SKIP HOP (4.8cm airborne!) + Peak 80° A-Knee Drive!
        const f = (s - 0.26) / 0.30;
        const par = 4 * f * (1 - f);
        pelvisY = 0.916 + 0.052 * par; // Peaks at 0.968m!
        pelvisRx = 0.05 - 0.01 * par; // Zero backward lean!

        stY = 0.085 + 0.048 * par; // Stance forefoot visibly lifts 4.8cm off floor!
        stZ = -0.02 * par;
        stFoot = lerp(0.22, -0.14, par);
        stToes = lerp(-0.22, 0.0, par);

        if (f < 0.5) {
          const a = smoothstep(f / 0.5);
          swY = lerp(0.32, peakSwY, a);
          swZ = lerp(0.22, peakSwZ, a);
          swArmRx = lerp(0.32, 0.58, a);
          stArmRx = lerp(-0.38, -0.68, a);
        } else {
          const a = smoothstep((f - 0.5) / 0.5);
          swY = lerp(peakSwY, 0.36, a);
          swZ = lerp(peakSwZ, 0.24, a);
          swArmRx = lerp(0.58, 0.42, a);
          stArmRx = lerp(-0.68, -0.48, a);
        }
        swFoot = -0.26; // Crisp 15° ankle dorsiflexion!
        swToes = -0.05;
      } else if (s < 0.78) {
        // 3. Contact 2: Stance second touch + active swing claw-down toward midline
        const a = smoothstep((s - 0.56) / 0.22);
        pelvisY = 0.916 - 0.016 * Math.sin(a * Math.PI);
        stY = 0.085;
        stZ = 0.00;
        stFoot = lerp(0.20, 0.24, a);
        stToes = -0.22;

        swY = lerp(0.36, 0.14, a);
        swZ = lerp(0.24, 0.06, a);
        swFoot = lerp(-0.26, -0.16, a);
        swToes = -0.05;

        swArmRx = lerp(0.42, 0.10, a);
        stArmRx = lerp(-0.48, -0.10, a);
      } else {
        // 4. Crisp midline ground exchange (Swing strikes floor at 0.085, Stance pops off to 0.145!)
        const a = smoothstep((s - 0.78) / 0.22);
        pelvisY = 0.916;
        stY = lerp(0.085, 0.145, a);
        stZ = lerp(0.00, -0.03, a);
        stFoot = lerp(0.24, 0.12, a);
        stToes = lerp(-0.22, -0.05, a);

        swY = lerp(0.14, 0.085, a);
        swZ = lerp(0.06, 0.00, a);
        swFoot = lerp(-0.16, 0.16, a);
        swToes = lerp(-0.05, -0.22, a);

        swArmRx = lerp(0.10, 0.28, a); // Swaps cleanly into stArmRx at s=0
        stArmRx = lerp(-0.10, -0.28, a); // Swaps cleanly into swArmRx at s=0
      }

      // Tall stacked sprint posture
      rig.pelvis.position.set(0, pelvisY, 0);
      rig.pelvis.rotation.set(pelvisRx, 0, 0);
      rig.spineLower.rotation.set(0, 0, 0);
      rig.spineUpper.rotation.set(0, 0, 0);
      rig.neck.rotation.set(-0.03, 0, 0);
      setScapula(rig, -0.006, -0.012, -0.008);

      const lY = leftSwing ? swY : stY;
      const lZ = leftSwing ? swZ : stZ;
      const rY = leftSwing ? stY : swY;
      const rZ = leftSwing ? stZ : swZ;

      _tL.set(0.11, lY, lZ);
      _tR.set(-0.11, rY, rZ);
      _pL.set(0.11, 0.56 + lY * 0.65, 0.85);
      _pR.set(-0.11, 0.56 + rY * 0.65, 0.85);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');

      rig.leftFoot.rotation.set(leftSwing ? swFoot : stFoot, 0, 0);
      rig.rightFoot.rotation.set(leftSwing ? stFoot : swFoot, 0, 0);
      setToes(rig, leftSwing ? swToes : stToes, leftSwing ? stToes : swToes);

      // Reciprocal cheek-to-hip sprint arm drive
      const lArm = leftSwing ? swArmRx : stArmRx;
      const rArm = leftSwing ? stArmRx : swArmRx;
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lArm, 0, 0.14);
      rig.rightShoulder.rotation.set(rArm, 0, -0.14);
      rig.leftElbow.rotation.set(lArm < 0 ? -1.52 : -1.32, 0, 0);
      rig.rightElbow.rotation.set(rArm < 0 ? -1.52 : -1.32, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     29. EXPLOSIVE A-SWITCHES (Locked 87°/92° high-knee A-stance -> violent
         mid-air parabolic scissor switch -> stiff punch-down & instant stick!)
     ========================================================================= */
  a_switches: {
    order: 'up-first',
    camera: { pos: [2.32, 1.08, 1.72], target: [0.0, 0.92, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const T_half = 0.62;
      const T_full = T_half * 2;
      const cyc = phaseInfo.elapsed % T_full;
      const leftStartsHigh = cyc < T_half;
      const s = (cyc % T_half) / T_half;

      let pelvisY = 0.920;
      let pelvisRx = 0.03;

      // Helper to apply direct locked A-pose FK on a leg (87° hip flex, 92° vertical shin, 15° DF)
      const setLegFK = (isLeft, hipRx, kneeRx, footRx, toesRx) => {
        const hip = isLeft ? rig.leftHip : rig.rightHip;
        const knee = isLeft ? rig.leftKnee : rig.rightKnee;
        const foot = isLeft ? rig.leftFoot : rig.rightFoot;
        const toes = isLeft ? rig.leftToes : rig.rightToes;
        hip.rotation.set(hipRx, 0, 0);
        knee.rotation.set(kneeRx, 0, 0);
        foot.rotation.set(footRx, 0, 0);
        if (toes) toes.rotation.set(toesRx, 0, 0);
      };

      const setLegStanceIK = (isLeft, ankleY, footRx, toesRx) => {
        const sx = isLeft ? 0.11 : -0.11;
        _tL.set(sx, ankleY, 0.00);
        _pL.set(sx, 0.50, 0.72);
        solveTwoBoneLimb(
          isLeft ? rig.leftHip : rig.rightHip,
          isLeft ? rig.leftKnee : rig.rightKnee,
          RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg'
        );
        (isLeft ? rig.leftFoot : rig.rightFoot).rotation.set(footRx, 0, 0);
        const toes = isLeft ? rig.leftToes : rig.rightToes;
        if (toes) toes.rotation.set(toesRx, 0, 0);
      };

      // Arm swing angles (starts with high-leg's arm BACK at hip, stance-leg's arm UP at cheek)
      let highArmRx = 0.62;
      let stArmRx = -0.72;

      if (s < 0.40) {
        // 1. Crisp zero-wobble locked A-stance hold
        pelvisY = 0.920;
      } else if (s < 0.46) {
        // 2. Quick 1.5cm elastic pre-load impulse
        const a = smoothstep((s - 0.40) / 0.06);
        pelvisY = lerp(0.920, 0.905, a);
      } else if (s < 0.74) {
        // 3. EXPLOSIVE MID-AIR SCISSOR SWITCH (6.5cm parabolic lift — BOTH feet airborne!)
        const f = (s - 0.46) / 0.28;
        const par = 4 * f * (1 - f);
        const sc = smoothstep(f);
        pelvisY = lerp(0.905, 0.920, f) + 0.066 * par; // Peaks at 0.980m!
        highArmRx = lerp(0.62, -0.72, sc);
        stArmRx = lerp(-0.72, 0.62, sc);
      } else if (s < 0.80) {
        // 4a. Stiff punch-down ground contact (capped 2.4cm yield)
        const a = smoothstep((s - 0.74) / 0.06);
        pelvisY = lerp(0.920, 0.896, a);
        pelvisRx = lerp(0.03, 0.04, a);
        highArmRx = -0.72;
        stArmRx = 0.62;
      } else if (s < 0.90) {
        // 4b. Instant stiff rebound back to locked stick freeze
        const a = smoothstep((s - 0.80) / 0.10);
        pelvisY = lerp(0.896, 0.920, a);
        pelvisRx = lerp(0.04, 0.03, a);
        highArmRx = -0.72;
        stArmRx = 0.62;
      } else {
        // 4c. Dead-still stick freeze matching s=0 of next half-cycle!
        pelvisY = 0.920;
        highArmRx = -0.72;
        stArmRx = 0.62;
      }

      // IRON RULE: Zero-lean tall vertical cylinder
      rig.pelvis.position.set(0, pelvisY, 0);
      rig.pelvis.rotation.set(pelvisRx, 0, 0);
      rig.spineLower.rotation.set(0, 0, 0);
      rig.spineUpper.rotation.set(0, 0, 0);
      rig.neck.rotation.set(-0.02, 0, 0);
      setScapula(rig, -0.006, -0.012, -0.008);

      if (s < 0.46) {
        setLegFK(leftStartsHigh, -1.52, 1.60, -0.26, -0.05);
        setLegStanceIK(!leftStartsHigh, s < 0.40 ? 0.085 : lerp(0.085, 0.080, (s - 0.40) / 0.06), 0.16, -0.20);
      } else if (s < 0.74) {
        const f = (s - 0.46) / 0.28;
        const sc = smoothstep(f);
        // Simultaneous mid-air scissor crossing at f = 0.50!
        const highLegHip = lerp(-1.52, -0.14, sc);
        const highLegKnee = lerp(1.60, 0.30, sc);
        const highLegFoot = lerp(-0.26, 0.20, smoothstep((f - 0.55) / 0.45));
        const stLegHip = lerp(-0.14, -1.52, sc);
        const stLegKnee = lerp(0.30, 1.60, sc);
        const stLegFoot = lerp(0.16, -0.26, smoothstep(f / 0.45));

        setLegFK(leftStartsHigh, highLegHip, highLegKnee, highLegFoot, -0.05);
        setLegFK(!leftStartsHigh, stLegHip, stLegKnee, stLegFoot, -0.05);
      } else {
        // Swapped roles: former high leg punches & sticks on ground, former stance locks in A-pose!
        const landAnkleY = s < 0.80 ? lerp(0.085, 0.080, (s - 0.74) / 0.06) : lerp(0.080, 0.085, Math.min(1, (s - 0.80) / 0.10));
        const landFoot = s < 0.80 ? 0.20 : 0.16;
        setLegStanceIK(leftStartsHigh, landAnkleY, landFoot, -0.20);
        setLegFK(!leftStartsHigh, -1.52, 1.60, -0.26, -0.05);
      }

      // Reciprocal runner arms snapping cleanly across mid-air switch
      const lArm = leftStartsHigh ? highArmRx : stArmRx;
      const rArm = leftStartsHigh ? stArmRx : highArmRx;
      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(lArm, 0, 0.14);
      rig.rightShoulder.rotation.set(rArm, 0, -0.14);
      rig.leftElbow.rotation.set(lArm < 0 ? -1.55 : -1.32, 0, 0);
      rig.rightElbow.rotation.set(rArm < 0 ? -1.55 : -1.32, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     30. STANDING BROAD JUMP (Countermovement -> explosive triple extension ->
         1.04m parabolic flight with 32cm apex -> soft balanced 108° stick
         landing -> grounded 3-step walk-back reset!)
     ========================================================================= */
  broad_jump: {
    order: 'up-first',
    camera: { pos: [3.48, 1.28, 1.52], target: [0.0, 0.86, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const T = 2.80;
      const u = (phaseInfo.elapsed % T) / T;

      let pelvisY = 0.915;
      let pelvisZ = -0.52;
      let pelvisRx = 0.04;
      let shRxL = -0.05;
      let shRxR = -0.05;
      let elRx = -0.18;
      let scapUp = -0.008;
      let scapFwd = 0.0;

      // Grounded IK mode vs Airborne FK mode
      let useAirFK = false;
      let fLZ = -0.52, fLY = RIG_DIMS.FOOT_HEIGHT, fRZ = -0.52, fRY = RIG_DIMS.FOOT_HEIGHT;
      let footRxL = 0.0, footRxR = 0.0, toesRxL = 0.0, toesRxR = 0.0;
      let airHip = 0, airKnee = 0, airFoot = 0;

      if (u < 0.20) {
        // 1. Athletic countermovement squat load + aggressive backward arm swing
        const a = smoothstep(u / 0.20);
        pelvisY = lerp(0.915, 0.680, a);
        pelvisZ = lerp(-0.52, -0.60, a);
        pelvisRx = lerp(0.04, 0.62, a);
        shRxL = shRxR = lerp(-0.05, 1.15, a);
        elRx = lerp(-0.18, -0.24, a);
        footRxL = footRxR = lerp(0.0, -0.34, a);
        scapFwd = lerp(0.0, -0.014, a);
      } else if (u < 0.32) {
        // 2. Explosive triple extension takeoff (hips/knees/ankles + overhead arm punch!)
        const a = smoothstep((u - 0.20) / 0.12);
        pelvisY = lerp(0.680, 0.955, a);
        pelvisZ = lerp(-0.60, -0.44, a);
        pelvisRx = lerp(0.62, 0.36, a);
        fLY = fRY = lerp(RIG_DIMS.FOOT_HEIGHT, 0.115, a);
        footRxL = footRxR = lerp(-0.34, 0.62, a);
        toesRxL = toesRxR = lerp(0.0, -0.58, a);
        shRxL = shRxR = lerp(1.15, -2.00, a);
        elRx = lerp(-0.24, -0.42, a);
        scapUp = lerp(-0.008, 0.018, a);
      } else if (u < 0.52) {
        // 3. True parabolic ballistic flight (1.04m leap, 32cm apex -> mid-air tuck -> landing prep!)
        useAirFK = true;
        const f = (u - 0.32) / 0.20;
        const par = 4 * f * (1 - f);
        pelvisZ = lerp(-0.44, 0.44, f);
        pelvisY = lerp(0.955, 0.895, f) + 0.32 * par; // Peaks at 1.245m!
        pelvisRx = lerp(0.36, 0.42, f) - 0.14 * par;

        airHip = lerp(-0.08, -0.38, f) - 0.58 * par; // Mid-air tuck then sweep forward
        airKnee = lerp(0.10, 0.48, f) + 0.95 * par; // ~70° tuck at apex -> opens for catch
        airFoot = lerp(0.62, -0.18, smoothstep(f));

        shRxL = shRxR = lerp(-2.00, -1.36, smoothstep(f));
        elRx = lerp(-0.42, -0.22, f) - 0.16 * par;
        scapUp = lerp(0.018, -0.008, f);
        scapFwd = lerp(0.0, 0.010, f);
      } else if (u < 0.60) {
        // 4a. Soft symmetrical two-foot catch absorption into balanced 108° squat
        const a = smoothstep((u - 0.52) / 0.08);
        fLZ = fRZ = 0.52;
        pelvisY = lerp(0.895, 0.640, a);
        pelvisZ = lerp(0.44, 0.42, a);
        pelvisRx = lerp(0.42, 0.52, a);
        footRxL = footRxR = lerp(-0.18, -0.32, a);
        shRxL = shRxR = -1.36;
        elRx = -0.22;
        scapFwd = 0.010;
      } else if (u < 0.77) {
        // 4b. Rock-solid balanced two-foot stick hold!
        fLZ = fRZ = 0.52;
        pelvisY = 0.640;
        pelvisZ = 0.42;
        pelvisRx = 0.52;
        footRxL = footRxR = -0.32;
        shRxL = shRxR = -1.36;
        elRx = -0.22;
        scapFwd = 0.010;
      } else if (u < 0.83) {
        // 5a. Stand tall cleanly at landing spot
        const a = smoothstep((u - 0.77) / 0.06);
        fLZ = fRZ = 0.52;
        pelvisY = lerp(0.640, 0.890, a);
        pelvisZ = lerp(0.42, 0.52, a);
        pelvisRx = lerp(0.52, 0.04, a);
        footRxL = footRxR = lerp(-0.32, 0.0, a);
        shRxL = shRxR = lerp(-1.36, -0.05, a);
        elRx = lerp(-0.22, -0.18, a);
      } else if (u < 0.885) {
        // 5b. Grounded walk-back Step 1: Right foot steps +0.52 -> 0.00
        const a = smoothstep((u - 0.83) / 0.055);
        const arc = Math.sin(a * Math.PI);
        fLZ = 0.52;
        fRZ = lerp(0.52, 0.00, a);
        fRY = RIG_DIMS.FOOT_HEIGHT + 0.08 * arc;
        pelvisZ = lerp(0.52, 0.26, a);
        pelvisY = 0.885 + 0.012 * arc;
        shRxL = lerp(-0.05, -0.22, arc);
        shRxR = lerp(-0.05, 0.18, arc);
      } else if (u < 0.945) {
        // 5c. Grounded walk-back Step 2: Left foot steps +0.52 -> -0.52
        const a = smoothstep((u - 0.885) / 0.060);
        const arc = Math.sin(a * Math.PI);
        fRZ = 0.00;
        fLZ = lerp(0.52, -0.52, a);
        fLY = RIG_DIMS.FOOT_HEIGHT + 0.085 * arc;
        pelvisZ = lerp(0.26, -0.26, a);
        pelvisY = 0.885 + 0.014 * arc;
        shRxL = lerp(-0.05, 0.18, arc);
        shRxR = lerp(-0.05, -0.22, arc);
      } else {
        // 5d. Grounded walk-back Step 3: Right foot closes 0.00 -> -0.52 into start stance
        const a = smoothstep((u - 0.945) / 0.055);
        const arc = Math.sin(a * Math.PI);
        fLZ = -0.52;
        fRZ = lerp(0.00, -0.52, a);
        fRY = RIG_DIMS.FOOT_HEIGHT + 0.08 * arc;
        pelvisZ = lerp(-0.26, -0.52, a);
        pelvisY = lerp(0.885, 0.915, a) + 0.010 * arc;
        shRxL = lerp(-0.05, -0.18, arc);
        shRxR = lerp(-0.05, 0.15, arc);
      }

      // Neutral braced spine throughout leap & stick
      rig.pelvis.position.set(0, pelvisY, pelvisZ);
      rig.pelvis.rotation.set(pelvisRx, 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.00, 0, 0);
      rig.neck.rotation.set(-pelvisRx * 0.65, 0, 0);
      setScapula(rig, 0, scapUp, scapFwd);

      if (useAirFK) {
        rig.leftHip.rotation.set(airHip, 0, 0.03);
        rig.rightHip.rotation.set(airHip, 0, -0.03);
        rig.leftKnee.rotation.set(airKnee, 0, 0);
        rig.rightKnee.rotation.set(airKnee, 0, 0);
        rig.leftFoot.rotation.set(airFoot, 0, 0);
        rig.rightFoot.rotation.set(airFoot, 0, 0);
        setToes(rig, 0, 0);
      } else {
        _tL.set(0.14, fLY, fLZ);
        _tR.set(-0.14, fRY, fRZ);
        _pL.set(0.14, 0.46, fLZ + 0.62);
        _pR.set(-0.14, 0.46, fRZ + 0.62);
        solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
        solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
        rig.leftFoot.rotation.set(footRxL, 0, 0);
        rig.rightFoot.rotation.set(footRxR, 0, 0);
        setToes(rig, toesRxL, toesRxR);
      }

      rig.leftShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(shRxL, 0, 0.14);
      rig.rightShoulder.rotation.set(shRxR, 0, -0.14);
      rig.leftElbow.rotation.set(elRx, 0, 0);
      rig.rightElbow.rotation.set(elRx, 0, 0);
      setHand(rig, 'both', 'open');
    },
  },

  /* =========================================================================
     31. SINGLE-ARM BENCH-SUPPORTED DUMBBELL ROW (Unilateral Left focus!
         Right knee & flat right palm braced solidly on bench, flat neutral
         spine with zero twist, sweeping lat J-arc to hip pocket!)
     ========================================================================= */
  supported_db_row: {
    order: 'up-first',
    camera: { pos: [2.20, 1.32, 1.38], target: [0.02, 0.72, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = bottom lat stretch, 1 = hip-pocket squeeze

      // Bench positioned cleanly under right side (top pad flush at y = 0.440, Z in [-0.56, +0.56])
      props.bench.visible = true;
      props.bench.position.set(-0.14, 0, 0.00);
      props.bench.scale.set(1.0, 1.0, 1.06);

      props.leftDumbbell.visible = true;
      props.leftDumbbell.position.set(0, -RIG_DIMS.HAND_GRIP, 0.01);
      props.leftDumbbell.rotation.set(Math.PI / 2, 0, 0);

      // Rock-solid flat neutral spine with sleek 13° chest-up table angle & ZERO lumbar twist!
      rig.pelvis.position.set(-0.02, 0.865, -0.24);
      rig.pelvis.rotation.set(1.34, 0, 0);
      rig.spineLower.rotation.set(0.00, 0, 0);
      rig.spineUpper.rotation.set(-0.02, lerp(0.01, -0.02, p), 0);
      rig.neck.rotation.set(-0.12, 0, 0);

      // Right supporting scapula packed pushing bench away; Left scapula glides protraction -> retraction
      setScapula(rig, 0.004, -0.014, 0.016, 'right');
      setScapula(rig, lerp(0.010, -0.016, p), lerp(0.006, -0.018, p), lerp(0.022, -0.028, p), 'left');

      // Right knee braced 100% FLUSH on bench top (y = 0.485 - 0.047 = 0.438m) with shin flat back on pad
      rig.rightHip.rotation.set(-1.85, 0, 0);
      rig.rightKnee.rotation.set(2.08, 0, 0);
      rig.rightFoot.rotation.set(0.45, 0, 0);

      // Left stance foot planted solidly flat on floor beside bench (0° valgus)
      _tL.set(0.26, RIG_DIMS.FOOT_HEIGHT, -0.30);
      _pL.set(0.26, 0.48, 0.30);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      keepFootFlatWorld(rig.leftFoot, 0.0);
      setToes(rig, 0, 0);

      // Right bracing hand pressed 100% FLAT on bench cushion (y = 0.440)
      _tR.set(-0.20, 0.462, 0.28);
      _pR.set(-0.24, 0.74, 0.02);
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      alignHandFlatOnFloor(rig.rightHand, -1, 0, 1);
      setHand(rig, 'right', 'flat');

      // Working LEFT arm: sweeping lat J-arc toward hip pocket (forearm dead vertical at peak!)
      _tL.set(lerp(0.22, 0.25, p), lerp(0.425, 0.785, p), lerp(0.27, -0.06, p));
      _pL.set(lerp(0.28, 0.34, p), lerp(0.68, 1.16, p), lerp(0.06, -0.44, p));
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      rig.leftHand.rotation.set(0, 0, 0);
      setHand(rig, 'left', 'grip');
    },
  },

  /* =========================================================================
     32. BAND FACE PULL WITH EXTERNAL ROTATION (Dynamic 3D props.band anchored
         to props.doorPost at face height y=1.48; "hands beat the elbows"
         double-biceps finish 8cm behind elbows, zero lumbar arch!)
     ========================================================================= */
  band_face_pull: {
    order: 'up-first',
    camera: { pos: [2.12, 1.58, -1.55], target: [0.0, 1.28, 0.20] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = forward reach under tension, 1 = peak ER double-biceps

      if (props.doorPost) {
        props.doorPost.visible = true;
        props.doorPost.position.set(0, 0, 1.08);
        props.doorPost.rotation.set(0, -Math.PI / 2, 0);
      }
      if (props.band) {
        props.band.visible = true;
      }

      // Athletic staggered anti-extension stance (zero backward sway or lumbar arch!)
      rig.pelvis.position.set(0, 0.910, -0.18);
      rig.pelvis.rotation.set(0.04, 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0); // Ribs knitted DOWN firmly over pelvis
      rig.spineUpper.rotation.set(lerp(0.02, -0.03, p), 0, 0);
      rig.neck.rotation.set(0, 0, 0); // Head stays tall (zero chin poke!)

      // Scapular glide: forward protraction -> crisp depression & retraction squeeze
      setScapula(rig, lerp(0.012, -0.016, p), lerp(-0.008, -0.018, p), lerp(0.022, -0.028, p));

      // Staggered flat feet (left forward, right braced back)
      _tL.set(0.13, RIG_DIMS.FOOT_HEIGHT, -0.05);
      _tR.set(-0.13, RIG_DIMS.FOOT_HEIGHT, -0.34);
      _pL.set(0.13, 0.48, 0.55);
      _pR.set(-0.13, 0.48, 0.35);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      keepFootFlatWorld(rig.leftFoot, 0.0);
      keepFootFlatWorld(rig.rightFoot, 0.0);
      setToes(rig, 0, 0);

      // "Hands beat the elbows" external rotation at temple/ear level (wy=1.54, wx=0.48 -> zero band/ear clip!)
      const wx = lerp(0.10, 0.48, p);
      const wy = lerp(1.44, 1.54, p);
      const wz = lerp(0.34, -0.30, p);
      const px = lerp(0.28, 0.66, p);
      const py = lerp(1.24, 1.24, p);
      const pz = lerp(0.16, -0.18, p);

      _tL.set(wx, wy, wz);
      _tR.set(-wx, wy, wz);
      _pL.set(px, py, pz);
      _pR.set(-px, py, pz);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');

      rig.leftHand.rotation.set(0, lerp(0, -0.25, p), 0);
      rig.rightHand.rotation.set(0, lerp(0, 0.25, p), 0);
      setHand(rig, 'both', 'grip');

      // Dynamically stretch both teal elastic band strands from doorPost face-height anchor to gripped palms!
      if (props.band && typeof props.band.updateStrands === 'function') {
        rig.root.updateMatrixWorld(true);
        _bandAnchor.set(0, 1.48, 1.03);
        _bandL.set(0, -RIG_DIMS.HAND_GRIP, 0).applyMatrix4(rig.leftHand.matrixWorld);
        _bandR.set(0, -RIG_DIMS.HAND_GRIP, 0).applyMatrix4(rig.rightHand.matrixWorld);
        props.band.updateStrands(_bandAnchor, _bandL, _bandR);
      }
    },
  },

  /* =========================================================================
     34. DUMBBELL FLOOR PRESS (Supine on mat, knees bent & feet flat, 45°
         elbow tuck resting cleanly on mat at bottom, vertical forearms,
         crisp press to convergence over mid-chest!)
     ========================================================================= */
  db_floor_press: {
    order: 'down-first',
    camera: { pos: [1.88, 1.34, 1.18], target: [0.0, 0.25, -0.10] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = top press lockout over chest, 1 = bottom pause with upper arms on mat
      props.mat.visible = true;
      props.mat.position.set(0, 0.008, 0.0);
      props.leftDumbbell.visible = true;
      props.rightDumbbell.visible = true;

      // Natural ~30° neutral-pronated floor press dumbbell angle (shaft across chest, plates clear of torso)
      props.leftDumbbell.rotation.set(Math.PI / 2, 0, -0.45);
      props.rightDumbbell.rotation.set(Math.PI / 2, 0, 0.45);

      // Supine flat on mat, head toward -Z, knees bent toward +Z
      rig.pelvis.position.set(0, 0.118, 0.0);
      rig.pelvis.rotation.set(-Math.PI / 2, 0, 0);
      rig.spineLower.rotation.set(0.02, 0, 0);
      rig.spineUpper.rotation.set(0.03, 0, 0);
      rig.neck.rotation.set(0.06, 0, 0);

      // Scapulae retracted and anchored down onto the mat
      setScapula(rig, lerp(-0.004, -0.014, p), -0.012, lerp(0.006, -0.016, p));

      // Bent knees (~70°), feet planted flat on floor for lower-back protection
      _tL.set(0.15, RIG_DIMS.FOOT_HEIGHT, 0.64);
      _tR.set(-0.15, RIG_DIMS.FOOT_HEIGHT, 0.64);
      _pL.set(0.16, 0.72, 0.36);
      _pR.set(-0.16, 0.72, 0.36);
      solveTwoBoneLimb(rig.leftHip, rig.leftKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tL, _pL, 'leg');
      solveTwoBoneLimb(rig.rightHip, rig.rightKnee, RIG_DIMS.THIGH, RIG_DIMS.SHIN, _tR, _pR, 'leg');
      keepFootFlatWorld(rig.leftFoot, 0.0);
      keepFootFlatWorld(rig.rightFoot, 0.0);
      setToes(rig, 0, 0);

      // Wrists travel vertically from mid-chest lockout (y=0.64) down to laser-vertical forearms at floor pause (y=0.335)
      const wx = lerp(0.17, 0.43, p);
      const wy = lerp(0.64, 0.335, p);
      const wz = lerp(-0.34, -0.25, p);
      // 45° elbow arrow — elbows touch mat cleanly directly beneath wrists at p=1!
      const px = lerp(0.32, 0.46, p);
      const py = lerp(0.32, 0.06, p);
      const pz = lerp(-0.24, -0.22, p);

      _tL.set(wx, wy, wz);
      _tR.set(-wx, wy, wz);
      _pL.set(px, py, pz);
      _pR.set(-px, py, pz);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     35. UNDERHAND CLOSE-GRIP INVERTED ROW (Shoulder-width supinated grip on
         low bar, elbows tucked tightly to ribs driving toward hips to fire
         lats + biceps, head safely clear past bar in -Z!)
     ========================================================================= */
  underhand_inverted_row: {
    order: 'up-first',
    camera: { pos: [1.98, 1.00, -1.32], target: [0.0, 0.56, 0.14] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = straight-arm hang, 1 = lower chest pulled to bar with tight elbows
      props.lowBar.visible = true;

      const barY = RIG_DIMS.BAR_LOW_Y;
      const heelZ = 1.16;
      const heelY = 0.06;
      const elevAngle = lerp(0.26, 0.55, p);
      const pelvisDist = 0.88;

      rig.pelvis.position.set(
        0,
        heelY + pelvisDist * Math.sin(elevAngle),
        heelZ - pelvisDist * Math.cos(elevAngle)
      );
      rig.pelvis.rotation.set(-(Math.PI / 2 - elevAngle), 0, 0);

      rig.spineLower.rotation.set(0.0, 0, 0);
      rig.spineUpper.rotation.set(lerp(0.03, -0.07, p), 0, 0);
      rig.neck.rotation.set(0.12, 0, 0);

      // Scapular depression & retraction squeeze at top
      setScapula(rig, lerp(0.008, -0.012, p), lerp(0.004, -0.022, p), lerp(0.014, -0.026, p));

      rig.leftHip.rotation.set(0, 0, 0.04);
      rig.rightHip.rotation.set(0, 0, -0.04);
      rig.leftKnee.rotation.set(0.03, 0, 0);
      rig.rightKnee.rotation.set(0.03, 0, 0);
      rig.leftFoot.rotation.set(-0.28, 0, 0);
      rig.rightFoot.rotation.set(-0.28, 0, 0);

      // Narrow shoulder-width supinated grip (0.17m vs 0.35m wide row)
      const gripX = 0.17;
      _tL.set(gripX, barY - 0.045, 0);
      _tR.set(-gripX, barY - 0.045, 0);
      // Tight sagittal elbow drive tucked close to ribcage toward hips!
      _pL.set(gripX + 0.07, 0.08, 0.44);
      _pR.set(-gripX - 0.07, 0.08, 0.44);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      rig.leftHand.rotation.set(0, Math.PI, 0);
      rig.rightHand.rotation.set(0, Math.PI, 0);
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     36. DIP-BAR KNEE RAISES (Strict locked-arm support on parallel bars,
         strong scapular depression, true posterior pelvic tilt knee tuck
         past 90° with zero torso swing!)
     ========================================================================= */
  dip_bar_knee_raise: {
    order: 'up-first',
    camera: { pos: [2.22, 1.58, 1.96], target: [0.0, 1.40, 0.06] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = straight controlled hang on dip bars, 1 = high PPT knee tuck
      props.dipBars.visible = true;

      const barY = RIG_DIMS.DIP_BAR_Y;
      const barX = RIG_DIMS.DIP_BAR_X;

      // Strong continuous scapular depression (tall chest, long neck, zero shrug!)
      setScapula(rig, 0, -0.026, -0.008);

      rig.pelvis.position.set(0, lerp(1.34, 1.36, p), lerp(-0.02, -0.06, p));
      // True posterior pelvic tilt + lumbar flexion at top of knee raise
      rig.pelvis.rotation.set(lerp(-0.02, -0.28, p), 0, 0);
      rig.spineLower.rotation.set(lerp(0.02, 0.26, p), 0, 0);
      rig.spineUpper.rotation.set(0.04, 0, 0);
      rig.neck.rotation.set(0.02, 0, 0);

      // Smooth controlled knee curl past 90° (zero momentum kick!)
      rig.leftHip.rotation.set(lerp(-0.06, -1.96, p), 0, 0.02);
      rig.rightHip.rotation.set(lerp(-0.06, -1.96, p), 0, -0.02);
      rig.leftKnee.rotation.set(lerp(0.16, 1.98, p), 0, 0);
      rig.rightKnee.rotation.set(lerp(0.16, 1.98, p), 0, 0);
      rig.leftFoot.rotation.set(0.42, 0, 0);
      rig.rightFoot.rotation.set(0.42, 0, 0);

      // Locked vertical arms gripping parallel bars
      _tL.set(barX, barY + 0.035, 0.02);
      _tR.set(-barX, barY + 0.035, 0.02);
      _pL.set(barX + 0.08, barY + 0.30, -0.35);
      _pR.set(-barX - 0.08, barY + 0.30, -0.35);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     37. DIP-BAR TUCK L-SIT HOLD (Isometric! Locked vertical arms on parallel
         bars, strong scapular depression, knees compressed tightly to chest!)
     ========================================================================= */
  dip_bar_tuck_hold: {
    order: 'iso',
    camera: { pos: [2.22, 1.58, 1.96], target: [0.0, 1.40, 0.08] },
    animate(rig, props, t, phaseInfo) {
      props.dipBars.visible = true;
      const breath = Math.sin(phaseInfo.elapsed * 2.2) * 0.012;

      const barY = RIG_DIMS.DIP_BAR_Y;
      const barX = RIG_DIMS.DIP_BAR_X;

      setScapula(rig, 0, -0.028, -0.008);

      rig.pelvis.position.set(0, 1.35 + breath * 0.4, -0.05);
      rig.pelvis.rotation.set(-0.24, 0, 0);
      rig.spineLower.rotation.set(0.22 + breath, 0, 0);
      rig.spineUpper.rotation.set(0.05, 0, 0);
      rig.neck.rotation.set(0.02, 0, 0);

      // Rock-solid high tuck compression with pointed toes
      rig.leftHip.rotation.set(-1.88 + breath * 0.8, 0, 0.02);
      rig.rightHip.rotation.set(-1.88 + breath * 0.8, 0, -0.02);
      rig.leftKnee.rotation.set(1.90, 0, 0);
      rig.rightKnee.rotation.set(1.90, 0, 0);
      rig.leftFoot.rotation.set(0.48, 0, 0);
      rig.rightFoot.rotation.set(0.48, 0, 0);

      _tL.set(barX, barY + 0.035, 0.02);
      _tR.set(-barX, barY + 0.035, 0.02);
      _pL.set(barX + 0.08, barY + 0.30, -0.35);
      _pR.set(-barX - 0.08, barY + 0.30, -0.35);

      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     38. STRICT HANGING KNEE RAISES (Active pull-up bar hang, zero pendulum
         swing, posterior pelvic tilt knee tuck high to chest!)
     ========================================================================= */
  hanging_knee_raise: {
    order: 'up-first',
    camera: { pos: [1.94, 1.56, 1.98], target: [0.0, 1.34, 0.06] },
    animate(rig, props, t, phaseInfo) {
      const p = phaseInfo.progress; // 0 = active hollow hang, 1 = high PPT knee tuck
      props.pullupBar.visible = true;

      const barY = RIG_DIMS.BAR_HIGH_Y;

      // Active hanging shoulders (engaged depression, zero passive sag or swing!)
      setScapula(rig, 0, -0.010, -0.008);

      rig.pelvis.position.set(0, lerp(1.17, 1.20, p), lerp(-0.04, -0.09, p));
      rig.pelvis.rotation.set(lerp(-0.04, -0.34, p), 0, 0);
      rig.spineLower.rotation.set(lerp(0.03, 0.28, p), 0, 0);
      rig.spineUpper.rotation.set(lerp(0.02, 0.08, p), 0, 0);
      rig.neck.rotation.set(0.04, 0, 0);

      // Strict high knee tuck (zero forward/back pendulum!)
      rig.leftHip.rotation.set(lerp(-0.08, -1.94, p), 0, 0.03);
      rig.rightHip.rotation.set(lerp(-0.08, -1.94, p), 0, -0.03);
      rig.leftKnee.rotation.set(lerp(0.14, 1.94, p), 0, 0);
      rig.rightKnee.rotation.set(lerp(0.14, 1.94, p), 0, 0);
      rig.leftFoot.rotation.set(0.42, 0, 0);
      rig.rightFoot.rotation.set(0.42, 0, 0);

      const gripX = 0.22;
      _tL.set(gripX, barY - 0.048, 0);
      _tR.set(-gripX, barY - 0.048, 0);
      _pL.set(gripX + 0.10, 1.78, 0.26);
      _pR.set(-gripX - 0.10, 1.78, 0.26);
      solveTwoBoneLimb(rig.leftShoulder, rig.leftElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tL, _pL, 'arm');
      solveTwoBoneLimb(rig.rightShoulder, rig.rightElbow, RIG_DIMS.UPPER_ARM, RIG_DIMS.FOREARM, _tR, _pR, 'arm');
      setHand(rig, 'both', 'grip');
    },
  },

  /* =========================================================================
     39. HEROIC ANATOMICAL RANK SHOWCASE POSE (Standing athletic A-pose for
         3D Muscle Tier Explorer — clean front/back muscle visibility, calm
         athletic breathing micro-motion, zero props!)
     ========================================================================= */
  rank_showcase: {
    order: 'iso',
    camera: { pos: [0.22, 1.08, 3.05], target: [0.0, 0.96, 0.0] },
    animate(rig, props, t, phaseInfo) {
      const breath = Math.sin(phaseInfo.elapsed * 1.45);
      rig.pelvis.position.set(0, RIG_DIMS.PELVIS_STAND_Y, 0);
      rig.pelvis.rotation.set(0, 0, 0);
      rig.spineLower.rotation.set(0.015, 0, 0);
      rig.spineUpper.rotation.set(-0.02 + breath * 0.01, 0, 0);
      rig.neck.rotation.set(0.02, 0, 0);

      // Proud athletic shoulders (slight retraction/depression so chest, lats, delts & traps pop!)
      setScapula(rig, 0.004, -0.010, -0.010);

      // Athletic shoulder-width stance with slight outward foot angle
      rig.leftHip.rotation.set(-0.02, 0.05, 0.075);
      rig.rightHip.rotation.set(-0.02, -0.05, -0.075);
      rig.leftKnee.rotation.set(0.04, 0, 0);
      rig.rightKnee.rotation.set(0.04, 0, 0);
      keepFootFlatWorld(rig.leftFoot, 0.0);
      keepFootFlatWorld(rig.rightFoot, 0.0);
      setToes(rig, 0, 0);

      // Clean anatomical A-pose (~18° shoulder abduction, slight athletic elbow bend so biceps/triceps/forearms are all clickable!)
      rig.leftShoulder.rotation.order = 'XZY';
      rig.leftShoulder.rotation.set(0.04, 0.14, 0.30 + breath * 0.012);
      rig.leftElbow.rotation.set(-0.22, 0, 0);

      rig.rightShoulder.rotation.order = 'XZY';
      rig.rightShoulder.rotation.set(0.04, -0.14, -0.30 - breath * 0.012);
      rig.rightElbow.rotation.set(-0.22, 0, 0);

      setHand(rig, 'both', 'neutral');
    },
  },
};
