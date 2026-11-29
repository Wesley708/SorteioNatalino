import * as THREE from 'three';
import { roletaAudio } from './roletaAudio';
import { createSnowflakeSpriteTexture } from './roletaTextures';
import type { AnimatedActor } from './roletaCharacters';

export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export interface FirstPersonOptions {
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  groundHeightAt: (x: number, z: number) => number;
  dioramaGroup?: THREE.Group;
  actors?: AnimatedActor[];
  treeColliders?: CircleCollider[];
  extraObstacles?: CircleCollider[];
  cabinCollider?: CircleCollider;
  brazierCollider?: CircleCollider;
  onHitWheelCenter: () => void;
  onHitActor?: (actor: AnimatedActor) => void;
  onHitSceneObject?: (obj: THREE.Object3D) => void;
}

export interface FirstPersonController {
  setActive: (active: boolean) => void;
  isActive: () => boolean;
  isMoving: () => boolean;
  resetPose: () => void;
  setKey: (code: string, down: boolean) => void;
  clearKeys: () => void;
  applyLookDelta: (dx: number, dy: number) => void;
  triggerThrow: (aimNdcX?: number, aimNdcY?: number) => void;
  update: (dt: number, elapsed: number, allowInput: boolean) => void;
  dispose: () => void;
}

interface SnowballProjectile {
  mesh: THREE.Mesh;
  active: boolean;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}

const MAX_PROJECTILES = 10;
const SPLASH_COUNT = 64;
const WHEEL_CENTER_Y = 3.52;
const WHEEL_HUB_RADIUS = 0.78;
const WHEEL_OUTER_RADIUS = 2.95;

const _aimRaycaster = new THREE.Raycaster();
const _aimNdc = new THREE.Vector2();
const _spawnPos = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

export function createFirstPersonController(
  options: FirstPersonOptions
): FirstPersonController {
  const {
    camera,
    scene,
    groundHeightAt,
    actors = [],
    treeColliders = [],
    extraObstacles = [],
    cabinCollider = { x: -3.4, z: 21.2, r: 3.3 },
    brazierCollider = { x: 13.2, z: -6.4, r: 1.35 },
    onHitWheelCenter,
    onHitActor,
    onHitSceneObject,
  } = options;

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- 1. First-Person Hand, Winter Sleeve, Red Mitten & Held Snowball (attached to camera) ---
  const handPivot = new THREE.Group();
  handPivot.name = 'Mao_Primeira_Pessoa';
  camera.add(handPivot);

  const handGroup = new THREE.Group();
  const restPos = new THREE.Vector3(0.38, -0.34, -0.66);
  handGroup.position.copy(restPos);
  handPivot.add(handGroup);

  const sleeveMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x116332,
      emissive: 0x062412,
      emissiveIntensity: 0.28,
      roughness: 0.65,
      metalness: 0.03,
      fog: false,
    })
  );
  const furCuffMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x334155,
      emissiveIntensity: 0.2,
      roughness: 0.9,
      fog: false,
    })
  );
  const mittenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0x3b070a,
      emissiveIntensity: 0.3,
      roughness: 0.42,
      metalness: 0.04,
      fog: false,
    })
  );
  const snowballMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xcbd5e1,
      emissiveIntensity: 0.32,
      roughness: 0.88,
      metalness: 0.01,
      fog: false,
    })
  );

  // Forearm sleeve reaching off-screen to lower-right
  const sleeveGeo = track(new THREE.CylinderGeometry(0.072, 0.095, 0.42, 16));
  const sleeveMesh = new THREE.Mesh(sleeveGeo, sleeveMat);
  sleeveMesh.position.set(0.06, -0.14, 0.22);
  sleeveMesh.rotation.set(0.95, 0, -0.28);
  handGroup.add(sleeveMesh);

  // Cozy white fur wrist cuff
  const cuffGeo = track(new THREE.TorusGeometry(0.078, 0.028, 10, 18));
  const cuffMesh = new THREE.Mesh(cuffGeo, furCuffMat);
  cuffMesh.position.set(0.01, -0.025, 0.055);
  cuffMesh.rotation.set(0.38, -0.22, 0);
  handGroup.add(cuffMesh);

  // Sculpted winter mitten palm & thumb cupping the snowball
  const mittenGroup = new THREE.Group();
  mittenGroup.position.set(-0.015, 0.03, -0.025);
  mittenGroup.rotation.set(-0.22, 0.28, 0.14);
  handGroup.add(mittenGroup);

  const palmGeo = track(new THREE.SphereGeometry(0.082, 16, 12));
  const palmMesh = new THREE.Mesh(palmGeo, mittenMat);
  palmMesh.scale.set(0.9, 1.18, 0.68);
  mittenGroup.add(palmMesh);

  const thumbGeo = track(new THREE.CapsuleGeometry(0.028, 0.052, 6, 10));
  const thumbMesh = new THREE.Mesh(thumbGeo, mittenMat);
  thumbMesh.position.set(-0.065, 0.022, -0.02);
  thumbMesh.rotation.set(-0.35, 0, 0.72);
  mittenGroup.add(thumbMesh);

  // Snowball cradled in the mitten ready to throw
  const heldBallGeo = track(new THREE.IcosahedronGeometry(0.086, 1));
  const heldSnowball = new THREE.Mesh(heldBallGeo, snowballMat);
  heldSnowball.position.set(-0.015, 0.045, -0.075);
  mittenGroup.add(heldSnowball);

  // --- 2. Projectile Snowball Pool (added directly to scene) ---
  const projGroup = new THREE.Group();
  projGroup.name = 'Bolas_De_Neve';
  scene.add(projGroup);

  const projGeo = track(new THREE.IcosahedronGeometry(0.115, 1));
  const projectiles: SnowballProjectile[] = [];
  for (let i = 0; i < MAX_PROJECTILES; i++) {
    const mesh = new THREE.Mesh(projGeo, snowballMat);
    mesh.visible = false;
    mesh.castShadow = true;
    projGroup.add(mesh);
    projectiles.push({
      mesh,
      active: false,
      pos: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
    });
  }

  // --- 3. Snow Impact Splash Burst Particle Pool ---
  const splashPositions = new Float32Array(SPLASH_COUNT * 3);
  const splashVelocities = new Float32Array(SPLASH_COUNT * 3);
  const splashColors = new Float32Array(SPLASH_COUNT * 3);
  const splashLives = new Float32Array(SPLASH_COUNT);
  const splashMaxLives = new Float32Array(SPLASH_COUNT);

  for (let i = 0; i < SPLASH_COUNT; i++) {
    splashPositions[i * 3 + 1] = -999;
    splashLives[i] = 0;
    splashMaxLives[i] = 0.5;
  }

  const splashTex = track(createSnowflakeSpriteTexture());
  const splashGeo = track(new THREE.BufferGeometry());
  splashGeo.setAttribute('position', new THREE.BufferAttribute(splashPositions, 3));
  splashGeo.setAttribute('color', new THREE.BufferAttribute(splashColors, 3));
  const splashMat = track(
    new THREE.PointsMaterial({
      map: splashTex,
      size: 0.34,
      transparent: true,
      opacity: 0.92,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const splashPoints = new THREE.Points(splashGeo, splashMat);
  splashPoints.frustumCulled = false;
  scene.add(splashPoints);

  let splashCursor = 0;
  const spawnImpactSplash = (point: THREE.Vector3, isGoldHubHit: boolean) => {
    const count = isGoldHubHit ? 22 : 12;
    for (let k = 0; k < count; k++) {
      const idx = splashCursor;
      splashCursor = (splashCursor + 1) % SPLASH_COUNT;

      splashPositions[idx * 3] = point.x;
      splashPositions[idx * 3 + 1] = point.y;
      splashPositions[idx * 3 + 2] = point.z;

      const theta = Math.random() * Math.PI * 2;
      const upSpeed = 1.4 + Math.random() * 3.8;
      const radialSpeed = (isGoldHubHit ? 2.4 : 1.5) + Math.random() * 3.2;
      splashVelocities[idx * 3] = Math.cos(theta) * radialSpeed;
      splashVelocities[idx * 3 + 1] = upSpeed;
      splashVelocities[idx * 3 + 2] = Math.sin(theta) * radialSpeed + (isGoldHubHit ? 1.8 : 0);

      if (isGoldHubHit && k % 2 === 0) {
        // Festive gold energy sparks mixed with snow burst
        splashColors[idx * 3] = 1.0;
        splashColors[idx * 3 + 1] = 0.86;
        splashColors[idx * 3 + 2] = 0.25;
      } else {
        splashColors[idx * 3] = 0.94;
        splashColors[idx * 3 + 1] = 0.98;
        splashColors[idx * 3 + 2] = 1.0;
      }

      const maxLife = isGoldHubHit ? 0.65 : 0.42;
      splashLives[idx] = maxLife;
      splashMaxLives[idx] = maxLife;
    }
    (splashGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (splashGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  };

  // --- 4. Player Movement, Aim & Throw State ---
  let active = true;
  let yaw = 0;
  let pitch = 0.19;
  const playerPos = new THREE.Vector3(0, groundHeightAt(0, 9.0) + 1.64, 9.0);
  let velX = 0;
  let velZ = 0;
  let walkPhase = 0;
  let walkIntensity = 0;

  let throwState: 'ready' | 'animating' = 'ready';
  let throwTimer = 0;
  let snowballReleased = false;
  let pendingAimX = 0;
  let pendingAimY = 0;

  const keysDown = new Set<string>();

  const resetPose = () => {
    yaw = 0;
    pitch = 0.19;
    playerPos.set(0, groundHeightAt(0, 9.0) + 1.64, 9.0);
    velX = 0;
    velZ = 0;
    camera.rotation.order = 'YXZ';
    camera.position.copy(playerPos);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  };
  resetPose();

  const launchSnowball = (aimNdcX: number, aimNdcY: number) => {
    const slot = projectiles.find((p) => !p.active) ?? projectiles[0];
    slot.active = true;
    slot.life = 2.6;

    // Compute exact world aim target along camera ray
    _aimNdc.set(aimNdcX, aimNdcY);
    _aimRaycaster.setFromCamera(_aimNdc, camera);
    _targetPos.copy(_aimRaycaster.ray.origin).addScaledVector(_aimRaycaster.ray.direction, 18);

    // Spawn cleanly near the player's right winter mitten
    camera.getWorldDirection(_camForward);
    _camRight.crossVectors(_camForward, _worldUp).normalize();
    _camUp.crossVectors(_camRight, _camForward).normalize();

    _spawnPos
      .copy(camera.position)
      .addScaledVector(_camRight, 0.24)
      .addScaledVector(_camUp, -0.18)
      .addScaledVector(_camForward, 0.58);

    slot.pos.copy(_spawnPos);
    slot.prevPos.copy(_spawnPos);

    // Ballistic launch velocity with subtle gravity-lead upward compensation
    slot.vel.subVectors(_targetPos, _spawnPos).normalize().multiplyScalar(25.5);
    slot.vel.y += 1.45;

    slot.mesh.position.copy(slot.pos);
    slot.mesh.visible = true;
    roletaAudio.playSnowballThrow();
  };

  const resolveGroundAndObstacles = () => {
    // 1. Keep player within the expanded North Pole woodland clearing
    const maxWalkRadius = 29.5;
    const r = Math.hypot(playerPos.x, playerPos.z);
    if (r > maxWalkRadius) {
      const s = maxWalkRadius / r;
      playerPos.x *= s;
      playerPos.z *= s;
    }

    // 2. Keep out of the Roleta wooden stage, rear A-frame & front gifts
    const bx = 2.96;
    const bzMin = -1.06;
    const bzMax = 1.02;
    if (Math.abs(playerPos.x) < bx && playerPos.z > bzMin && playerPos.z < bzMax) {
      const dxLeft = playerPos.x + bx;
      const dxRight = bx - playerPos.x;
      const dzBack = playerPos.z - bzMin;
      const dzFront = bzMax - playerPos.z;
      const minPen = Math.min(dxLeft, dxRight, dzBack, dzFront);
      if (minPen === dzFront) playerPos.z = bzMax;
      else if (minPen === dzBack) playerPos.z = bzMin;
      else if (minPen === dxLeft) playerPos.x = -bx;
      else playerPos.x = bx;
    }

    // 3. Keep out of Workshop Cabin, Campfire Brazier, props, and tree trunks
    const pushCircle = (cx: number, cz: number, minRad: number) => {
      const dx = playerPos.x - cx;
      const dz = playerPos.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist < minRad && dist > 0.0001) {
        const push = minRad / dist;
        playerPos.x = cx + dx * push;
        playerPos.z = cz + dz * push;
      }
    };
    pushCircle(cabinCollider.x, cabinCollider.z, cabinCollider.r + 0.15);
    // Keep out of expanded Roleta foot gift clusters (preserving center front approach)
    pushCircle(-1.72, 1.24, 0.85);
    pushCircle(-2.54, 1.08, 0.56);
    pushCircle(1.72, 1.24, 0.85);
    pushCircle(2.54, 1.06, 0.56);
    pushCircle(-3.22, 0.22, 0.48);
    pushCircle(3.22, 0.18, 0.48);
    pushCircle(-1.95, -1.52, 0.52);
    pushCircle(1.56, -1.52, 0.72);
    pushCircle(brazierCollider.x, brazierCollider.z, brazierCollider.r);
    for (let i = 0; i < extraObstacles.length; i++) {
      const ob = extraObstacles[i];
      pushCircle(ob.x, ob.z, ob.r + 0.35);
    }
    for (let i = 0; i < treeColliders.length; i++) {
      const tr = treeColliders[i];
      pushCircle(tr.x, tr.z, tr.r + 0.36);
    }
  };

  const RELEASE_TIME = 0.11;
  const THROW_DURATION = 0.48;

  return {
    setActive: (next: boolean) => {
      if (active === next) return;
      active = next;
      handPivot.visible = next;
      if (next) {
        camera.rotation.order = 'YXZ';
        // Adopt current camera look yaw/pitch smoothly or reset to grounded eye height
        const fwd = _camForward;
        camera.getWorldDirection(fwd);
        yaw = Math.atan2(-fwd.x, -fwd.z);
        pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(fwd.y, -0.95, 0.95)), -1.2, 1.2);
        playerPos.set(
          THREE.MathUtils.clamp(camera.position.x, -28, 28),
          groundHeightAt(camera.position.x, camera.position.z) + 1.64,
          THREE.MathUtils.clamp(camera.position.z, -28, 28)
        );
        resolveGroundAndObstacles();
        velX = 0;
        velZ = 0;
      } else {
        keysDown.clear();
      }
    },
    isActive: () => active,
    isMoving: () =>
      keysDown.has('KeyW') ||
      keysDown.has('ArrowUp') ||
      keysDown.has('KeyS') ||
      keysDown.has('ArrowDown') ||
      keysDown.has('KeyA') ||
      keysDown.has('ArrowLeft') ||
      keysDown.has('KeyD') ||
      keysDown.has('ArrowRight'),
    resetPose,
    setKey: (code: string, down: boolean) => {
      if (down) keysDown.add(code);
      else keysDown.delete(code);
    },
    clearKeys: () => {
      keysDown.clear();
    },
    applyLookDelta: (dx: number, dy: number) => {
      if (!active) return;
      yaw -= dx * 0.0023;
      pitch = THREE.MathUtils.clamp(pitch - dy * 0.0021, -1.22, 1.22);
    },
    triggerThrow: (aimNdcX = 0, aimNdcY = 0) => {
      if (!active || throwState === 'animating') return;
      throwState = 'animating';
      throwTimer = 0;
      snowballReleased = false;
      pendingAimX = aimNdcX;
      pendingAimY = aimNdcY;
    },
    update: (dt: number, elapsed: number, allowInput: boolean) => {
      // --- A. First-Person WASD Locomotion & Camera Orientation ---
      if (active) {
        let inputFwd = 0;
        let inputRight = 0;
        if (allowInput) {
          if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) inputFwd += 1;
          if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) inputFwd -= 1;
          if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) inputRight += 1;
          if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) inputRight -= 1;
        }

        const len = Math.hypot(inputFwd, inputRight);
        const sprinting = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
        const maxSpeed = sprinting ? 6.4 : 4.25;

        let targetVx = 0;
        let targetVz = 0;
        if (len > 0) {
          const nf = inputFwd / len;
          const nr = inputRight / len;
          const fwdX = -Math.sin(yaw);
          const fwdZ = -Math.cos(yaw);
          const rightX = Math.cos(yaw);
          const rightZ = -Math.sin(yaw);
          targetVx = (fwdX * nf + rightX * nr) * maxSpeed;
          targetVz = (fwdZ * nf + rightZ * nr) * maxSpeed;
        }

        velX = THREE.MathUtils.damp(velX, targetVx, 11, dt);
        velZ = THREE.MathUtils.damp(velZ, targetVz, 11, dt);

        playerPos.x += velX * dt;
        playerPos.z += velZ * dt;
        resolveGroundAndObstacles();

        const speed = Math.hypot(velX, velZ);
        walkIntensity = THREE.MathUtils.damp(walkIntensity, Math.min(1, speed / 4.2), 10, dt);
        walkPhase += speed * 2.15 * dt;

        const targetEyeY = groundHeightAt(playerPos.x, playerPos.z) + 1.64;
        playerPos.y = THREE.MathUtils.damp(playerPos.y, targetEyeY, 14, dt);

        const headBobY = Math.sin(walkPhase * 2) * 0.038 * walkIntensity;
        const headBobX = Math.cos(walkPhase) * 0.02 * walkIntensity;

        camera.position.set(
          playerPos.x + Math.cos(yaw) * headBobX,
          playerPos.y + headBobY,
          playerPos.z - Math.sin(yaw) * headBobX
        );
        camera.rotation.set(pitch, yaw, 0, 'YXZ');

        // --- B. First-Person Hand & Snowball Throw Animation ---
        handPivot.visible = allowInput;
        const idleSwayX = Math.sin(elapsed * 1.9) * 0.008;
        const idleSwayY = Math.cos(elapsed * 2.4) * 0.008;
        const walkSwingX = Math.cos(walkPhase) * 0.028 * walkIntensity;
        const walkSwingY = Math.abs(Math.sin(walkPhase)) * -0.026 * walkIntensity;

        let animPosX = 0;
        let animPosY = 0;
        let animPosZ = 0;
        let animRotX = 0;
        let animRotY = 0;
        let animRotZ = 0;
        let heldScale = 1;

        if (throwState === 'animating') {
          throwTimer += dt;
          if (!snowballReleased && throwTimer >= RELEASE_TIME) {
            snowballReleased = true;
            launchSnowball(pendingAimX, pendingAimY);
          }

          if (throwTimer < RELEASE_TIME) {
            // Wind-up: pull arm back and cock wrist
            const p = throwTimer / RELEASE_TIME;
            const e = 1 - Math.pow(1 - p, 2);
            animPosX = 0.09 * e;
            animPosY = 0.08 * e;
            animPosZ = 0.15 * e;
            animRotX = 0.56 * e;
            animRotZ = -0.25 * e;
          } else if (throwTimer < 0.25) {
            // Snap throw forward toward crosshair
            const p = (throwTimer - RELEASE_TIME) / (0.25 - RELEASE_TIME);
            const s = Math.sin(p * Math.PI * 0.5);
            animPosX = THREE.MathUtils.lerp(0.09, -0.14, s);
            animPosY = THREE.MathUtils.lerp(0.08, -0.06, s);
            animPosZ = THREE.MathUtils.lerp(0.15, -0.24, s);
            animRotX = THREE.MathUtils.lerp(0.56, -0.82, s);
            animRotY = 0.28 * s;
            animRotZ = THREE.MathUtils.lerp(-0.25, 0.22, s);
            heldScale = 0.001;
          } else if (throwTimer < THROW_DURATION) {
            // Follow-through & reload fresh snowball in mitten
            const p = (throwTimer - 0.25) / (THROW_DURATION - 0.25);
            const r = 1 - Math.pow(1 - p, 3);
            animPosX = THREE.MathUtils.lerp(-0.14, 0, r);
            animPosY = THREE.MathUtils.lerp(-0.06, 0, r) - Math.sin(p * Math.PI) * 0.09;
            animPosZ = THREE.MathUtils.lerp(-0.24, 0, r);
            animRotX = THREE.MathUtils.lerp(-0.82, 0, r);
            animRotY = THREE.MathUtils.lerp(0.28, 0, r);
            animRotZ = THREE.MathUtils.lerp(0.22, 0, r);
            heldScale = p < 0.35 ? 0.001 : Math.min(1, (p - 0.35) / 0.45);
          } else {
            throwState = 'ready';
            throwTimer = 0;
          }
        }

        handGroup.position.set(
          restPos.x + idleSwayX + walkSwingX + animPosX,
          restPos.y + idleSwayY + walkSwingY + animPosY,
          restPos.z + animPosZ
        );
        handGroup.rotation.set(animRotX, animRotY, animRotZ);
        heldSnowball.visible = heldScale > 0.02;
        heldSnowball.scale.setScalar(heldScale);
      } else {
        handPivot.visible = false;
      }

      // --- C. Step Snowball Projectiles & Wheel-Center Hit Detection ---
      for (let i = 0; i < projectiles.length; i++) {
        const sb = projectiles[i];
        if (!sb.active) continue;

        sb.life -= dt;
        if (sb.life <= 0) {
          sb.active = false;
          sb.mesh.visible = false;
          continue;
        }

        sb.prevPos.copy(sb.pos);
        sb.vel.y -= 11.2 * dt;
        sb.pos.addScaledVector(sb.vel, dt);
        sb.mesh.position.copy(sb.pos);
        sb.mesh.rotation.x += 9 * dt;
        sb.mesh.rotation.z += 6 * dt;

        // 1. Check swept segment crossing the Wheel plane (z = 0.24)
        const crossesFrontWheel =
          (sb.prevPos.z >= 0.24 && sb.pos.z <= 0.24) ||
          (sb.prevPos.z <= 0.24 && sb.pos.z >= 0.24);

        if (crossesFrontWheel && Math.abs(sb.pos.z - sb.prevPos.z) > 0.0001) {
          const tPlane = THREE.MathUtils.clamp(
            (0.24 - sb.prevPos.z) / (sb.pos.z - sb.prevPos.z),
            0,
            1
          );
          const hx = THREE.MathUtils.lerp(sb.prevPos.x, sb.pos.x, tPlane);
          const hy = THREE.MathUtils.lerp(sb.prevPos.y, sb.pos.y, tPlane);
          const radFromCenter = Math.hypot(hx, hy - WHEEL_CENTER_Y);

          if (radFromCenter <= WHEEL_HUB_RADIUS) {
            // Direct hit on the center "GIRAR" medallion -> Spin the wheel!
            _targetPos.set(hx, hy, 0.32);
            spawnImpactSplash(_targetPos, true);
            roletaAudio.playSnowballImpact(true);
            sb.active = false;
            sb.mesh.visible = false;
            onHitWheelCenter();
            continue;
          }

          if (radFromCenter <= WHEEL_OUTER_RADIUS) {
            _targetPos.set(hx, hy, 0.25);
            spawnImpactSplash(_targetPos, false);
            roletaAudio.playSnowballImpact(false);
            sb.active = false;
            sb.mesh.visible = false;
            continue;
          }
        }

        // 2. High-speed O(1) character actor collision check (Elves, Reindeer, Wildlife)
        let hitCharacter = false;
        for (let a = 0; a < actors.length; a++) {
          const actor = actors[a];
          const ax = actor.group.position.x;
          const az = actor.group.position.z;
          const ay = actor.group.position.y;
          const isDeer = actor.kind === 'reindeer';
          const isOwl = actor.kind === 'owl';
          const hitR = isDeer ? 1.15 : isOwl ? 0.68 : 0.62;
          const hitH = isDeer ? 1.65 : isOwl ? 0.92 : 1.15;
          const hitMinY = isOwl ? ay - 0.2 : ay - 0.15;
          const dist = Math.hypot(sb.pos.x - ax, sb.pos.z - az);
          if (dist < hitR && sb.pos.y >= hitMinY && sb.pos.y <= ay + hitH) {
            spawnImpactSplash(sb.pos, false);
            roletaAudio.playSnowballImpact(false);
            if (onHitActor) onHitActor(actor);
            else onHitSceneObject?.(actor.group);
            sb.active = false;
            sb.mesh.visible = false;
            hitCharacter = true;
            break;
          }
        }
        if (hitCharacter) continue;

        // 3. High-speed O(1) village prop & tree trunk obstacle checks
        const cabinGy = groundHeightAt(cabinCollider.x, cabinCollider.z);
        if (
          Math.hypot(sb.pos.x - cabinCollider.x, sb.pos.z - cabinCollider.z) < cabinCollider.r &&
          sb.pos.y < cabinGy + 4.2
        ) {
          spawnImpactSplash(sb.pos, false);
          roletaAudio.playSnowballImpact(false);
          sb.active = false;
          sb.mesh.visible = false;
          continue;
        }
        const brazierGy = groundHeightAt(brazierCollider.x, brazierCollider.z);
        if (
          Math.hypot(sb.pos.x - brazierCollider.x, sb.pos.z - brazierCollider.z) <
            Math.max(0.8, brazierCollider.r - 0.2) &&
          sb.pos.y < brazierGy + 1.35
        ) {
          spawnImpactSplash(sb.pos, false);
          roletaAudio.playSnowballImpact(false);
          sb.active = false;
          sb.mesh.visible = false;
          continue;
        }

        const gy = groundHeightAt(sb.pos.x, sb.pos.z);

        let hitTree = false;
        for (let t = 0; t < treeColliders.length; t++) {
          const tr = treeColliders[t];
          if (
            Math.hypot(sb.pos.x - tr.x, sb.pos.z - tr.z) < tr.r + 0.16 &&
            sb.pos.y < gy + 4.2
          ) {
            spawnImpactSplash(sb.pos, false);
            roletaAudio.playSnowballImpact(false);
            sb.active = false;
            sb.mesh.visible = false;
            hitTree = true;
            break;
          }
        }
        if (hitTree) continue;

        // 4. Ground snow terrain collision
        if (sb.pos.y <= gy + 0.1) {
          sb.pos.y = gy + 0.08;
          spawnImpactSplash(sb.pos, false);
          roletaAudio.playSnowballImpact(false);
          sb.active = false;
          sb.mesh.visible = false;
          continue;
        }
      }

      // --- D. Step Snow Splash Particles ---
      let anySplashMoved = false;
      for (let i = 0; i < SPLASH_COUNT; i++) {
        if (splashLives[i] <= 0) continue;
        anySplashMoved = true;
        splashLives[i] = Math.max(0, splashLives[i] - dt);

        if (splashLives[i] <= 0) {
          splashPositions[i * 3 + 1] = -999;
        } else {
          splashVelocities[i * 3 + 1] -= 9.8 * dt;
          splashPositions[i * 3] += splashVelocities[i * 3] * dt;
          splashPositions[i * 3 + 1] += splashVelocities[i * 3 + 1] * dt;
          splashPositions[i * 3 + 2] += splashVelocities[i * 3 + 2] * dt;
        }
      }
      if (anySplashMoved) {
        (splashGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    },
    dispose: () => {
      camera.remove(handPivot);
      scene.remove(projGroup);
      scene.remove(splashPoints);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
