import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WheelSlice } from '../types/roleta';
import {
  createEnergyGlowTexture,
  createGiftWrapTexture,
  createGoldenCouponTexture,
} from './roletaTextures';

export interface GiftRevealController {
  group: THREE.Group;
  open: (slice: WheelSlice, wheelOriginInCam?: THREE.Vector3) => void;
  close: () => void;
  isActive: () => boolean;
  isOpen: () => boolean;
  getOpenElapsed: () => number;
  update: (
    dt: number,
    elapsed: number,
    aspect: number,
    pointerX: number,
    pointerY: number
  ) => void;
  dispose: () => void;
}

interface GiftRevealOptions {
  maxAnisotropy: number;
  onLidBurst?: () => void;
}

const SPARK_COUNT = 48;

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.max(0, Math.min(1, t)) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function createNotchedCouponShape(w: number, h: number, notchR: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();

  s.moveTo(-hw + notchR, -hh);
  s.lineTo(hw - notchR, -hh);
  s.absarc(hw, -hh, notchR, Math.PI, Math.PI * 0.5, true);
  s.lineTo(hw, hh - notchR);
  s.absarc(hw, hh, notchR, -Math.PI * 0.5, Math.PI, true);
  s.lineTo(-hw + notchR, hh);
  s.absarc(-hw, hh, notchR, 0, -Math.PI * 0.5, true);
  s.lineTo(-hw, -hh + notchR);
  s.absarc(-hw, -hh, notchR, Math.PI * 0.5, 0, true);
  return s;
}

export function createGiftRevealRig(options: GiftRevealOptions): GiftRevealController {
  const { maxAnisotropy, onLidBurst } = options;

  const root = new THREE.Group();
  root.name = 'Presente_Cupom_3D';
  root.position.set(0, -0.05, -4.45);
  root.visible = false;

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Responsive stage container scaled smoothly to viewport aspect ratio
  const stageGroup = new THREE.Group();
  root.add(stageGroup);

  // --- Shared Luxury Velvet, Brushed Gold & Holiday Foil Materials (fog: false) ---
  const wrapTex = track(createGiftWrapTexture(maxAnisotropy));
  const redWrapMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: wrapTex,
      emissive: 0x3a060b,
      emissiveIntensity: 0.42,
      roughness: 0.42,
      metalness: 0.06,
      sheen: 0.78,
      sheenRoughness: 0.48,
      sheenColor: new THREE.Color(0xffb4b4),
      clearcoat: 0.18,
      clearcoatRoughness: 0.35,
      envMapIntensity: 1.35,
      fog: false,
    })
  );
  const innerVelvetMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x260508,
      roughness: 0.92,
      metalness: 0.02,
      fog: false,
    })
  );
  const goldRibbonMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf7c948,
      emissive: 0x7c4a03,
      emissiveIntensity: 0.36,
      roughness: 0.2,
      metalness: 0.88,
      clearcoat: 0.32,
      envMapIntensity: 1.65,
      fog: false,
    })
  );
  const goldBullionMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf6c945,
      emissive: 0x6b4102,
      emissiveIntensity: 0.3,
      roughness: 0.18,
      metalness: 0.92,
      anisotropy: 0.75,
      clearcoat: 0.36,
      envMapIntensity: 1.75,
      fog: false,
    })
  );
  const waxSealMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xb91c1c,
      emissive: 0x3b070a,
      emissiveIntensity: 0.34,
      roughness: 0.28,
      metalness: 0.12,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
      fog: false,
    })
  );
  const hollyLeafMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x15803d,
      emissive: 0x052e16,
      emissiveIntensity: 0.32,
      roughness: 0.44,
      metalness: 0.04,
      fog: false,
    })
  );

  // Subtle dedicated warm rim highlight moving with the reveal (zero scene occlusion)
  const revealKeyLight = new THREE.PointLight(0xffe4a0, 1.4, 7.5, 1.6);
  revealKeyLight.position.set(0.9, 1.35, 1.65);
  stageGroup.add(revealKeyLight);

  // --- 1. Luxury Velvet & Gold-Trimmed Christmas Gift Chest ---
  const boxAssembly = new THREE.Group();
  stageGroup.add(boxAssembly);

  const boxW = 1.04;
  const boxH = 0.74;
  const boxD = 1.04;

  const boxBodyGeo = track(new RoundedBoxGeometry(boxW, boxH, boxD, 4, 0.06));
  const boxBody = new THREE.Mesh(boxBodyGeo, redWrapMat);
  boxAssembly.add(boxBody);

  // Stepped brushed-gold base molding plinth
  const baseTrimGeo = track(new RoundedBoxGeometry(boxW + 0.055, 0.085, boxD + 0.055, 3, 0.025));
  const baseTrim = new THREE.Mesh(baseTrimGeo, goldRibbonMat);
  baseTrim.position.y = -boxH * 0.5 + 0.038;
  boxAssembly.add(baseTrim);

  // Golden upper lip collar framing the interior cavity
  const collarTrimGeo = track(new RoundedBoxGeometry(boxW + 0.036, 0.055, boxD + 0.036, 3, 0.018));
  const collarTrim = new THREE.Mesh(collarTrimGeo, goldRibbonMat);
  collarTrim.position.y = boxH * 0.5 - 0.025;
  boxAssembly.add(collarTrim);

  // Velvet interior recess & plush golden cushion
  const cavityGeo = track(new THREE.BoxGeometry(boxW * 0.84, 0.06, boxD * 0.84));
  const cavityMesh = new THREE.Mesh(cavityGeo, innerVelvetMat);
  cavityMesh.position.y = boxH * 0.5 - 0.008;
  boxAssembly.add(cavityMesh);

  // Crossed Satin Gold Ribbons hugging the box body
  const ribbonV1Geo = track(new RoundedBoxGeometry(0.165, boxH + 0.014, boxD + 0.03, 2, 0.016));
  boxAssembly.add(new THREE.Mesh(ribbonV1Geo, goldRibbonMat));

  const ribbonV2Geo = track(new RoundedBoxGeometry(boxW + 0.03, boxH + 0.014, 0.165, 2, 0.016));
  boxAssembly.add(new THREE.Mesh(ribbonV2Geo, goldRibbonMat));

  // Front Golden Clasp Medallion
  const claspGeo = track(new THREE.CylinderGeometry(0.088, 0.095, 0.032, 20));
  const clasp = new THREE.Mesh(claspGeo, goldBullionMat);
  clasp.rotation.x = Math.PI / 2;
  clasp.position.set(0, boxH * 0.2, boxD * 0.5 + 0.018);
  boxAssembly.add(clasp);

  const claspGemGeo = track(new THREE.OctahedronGeometry(0.048, 0));
  const claspGem = new THREE.Mesh(claspGemGeo, waxSealMat);
  claspGem.scale.set(1, 1, 0.55);
  claspGem.position.set(0, boxH * 0.2, boxD * 0.5 + 0.034);
  boxAssembly.add(claspGem);

  // Luminous golden energy flare rising from inside the opened box
  const glowTex = track(createEnergyGlowTexture());
  const boxCoreGlowMat = track(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })
  );
  const boxCoreGlowGeo = track(new THREE.PlaneGeometry(1.45, 1.45));
  const boxCoreGlow = new THREE.Mesh(boxCoreGlowGeo, boxCoreGlowMat);
  boxCoreGlow.position.set(0, boxH * 0.5 + 0.08, 0.12);
  boxAssembly.add(boxCoreGlow);

  // Hinged Velvet Lid Pivot (rotates smoothly backward around -Z edge)
  const lidW = 1.14;
  const lidH = 0.21;
  const lidD = 1.14;
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, boxH * 0.5, -lidD * 0.5);
  boxAssembly.add(lidPivot);

  const lidOffsetGroup = new THREE.Group();
  lidOffsetGroup.position.set(0, lidH * 0.5 - 0.03, lidD * 0.5);
  lidPivot.add(lidOffsetGroup);

  const lidGeo = track(new RoundedBoxGeometry(lidW, lidH, lidD, 4, 0.05));
  lidOffsetGroup.add(new THREE.Mesh(lidGeo, redWrapMat));

  const lidRimGeo = track(new RoundedBoxGeometry(lidW + 0.025, 0.045, lidD + 0.025, 2, 0.015));
  const lidRim = new THREE.Mesh(lidRimGeo, goldRibbonMat);
  lidRim.position.y = -lidH * 0.5 + 0.022;
  lidOffsetGroup.add(lidRim);

  const lidRib1Geo = track(new RoundedBoxGeometry(0.175, lidH + 0.016, lidD + 0.028, 2, 0.015));
  lidOffsetGroup.add(new THREE.Mesh(lidRib1Geo, goldRibbonMat));

  const lidRib2Geo = track(new RoundedBoxGeometry(lidW + 0.028, lidH + 0.016, 0.175, 2, 0.015));
  lidOffsetGroup.add(new THREE.Mesh(lidRib2Geo, goldRibbonMat));

  // Multi-Tiered Sculpted Gold Satin Bow + Flowing Ribbon Streamers + Holly Sprig
  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, lidH * 0.5 + 0.025, 0);
  lidOffsetGroup.add(bowGroup);

  const knotGeo = track(new THREE.SphereGeometry(0.082, 16, 12));
  const knotMesh = new THREE.Mesh(knotGeo, goldBullionMat);
  knotMesh.scale.set(1.12, 0.84, 1.12);
  bowGroup.add(knotMesh);

  const outerLoopGeo = track(new THREE.TorusGeometry(0.165, 0.042, 12, 24));
  for (let i = 0; i < 4; i++) {
    const loop = new THREE.Mesh(outerLoopGeo, goldRibbonMat);
    const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    loop.position.set(Math.cos(ang) * 0.155, 0.052, Math.sin(ang) * 0.155);
    loop.rotation.y = -ang;
    loop.rotation.x = 0.36;
    loop.scale.set(1.12, 0.72, 0.76);
    bowGroup.add(loop);
  }

  const innerLoopGeo = track(new THREE.TorusGeometry(0.105, 0.032, 10, 20));
  for (let i = 0; i < 4; i++) {
    const loop = new THREE.Mesh(innerLoopGeo, goldBullionMat);
    const ang = (i / 4) * Math.PI * 2;
    loop.position.set(Math.cos(ang) * 0.095, 0.088, Math.sin(ang) * 0.095);
    loop.rotation.y = -ang;
    loop.rotation.x = 0.58;
    loop.scale.set(1.05, 0.75, 0.78);
    bowGroup.add(loop);
  }

  // Flowing sculpted ribbon tails draping over front edge of lid
  const streamerShape = new THREE.Shape();
  streamerShape.moveTo(0, 0);
  streamerShape.quadraticCurveTo(0.06, -0.14, 0.045, -0.32);
  streamerShape.lineTo(0.0, -0.26);
  streamerShape.lineTo(-0.045, -0.32);
  streamerShape.quadraticCurveTo(-0.05, -0.14, 0, 0);
  const streamerGeo = track(
    new THREE.ExtrudeGeometry(streamerShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    })
  );
  for (const side of [-1, 1]) {
    const tail = new THREE.Mesh(streamerGeo, goldRibbonMat);
    tail.position.set(side * 0.065, 0.025, 0.08);
    tail.rotation.set(-0.78, side * 0.24, side * 0.36);
    bowGroup.add(tail);
  }

  // Festive holly leaves & ruby berries tucked beside the bow
  const leafGeo = track(new THREE.SphereGeometry(0.048, 12, 10));
  for (const [lx, lz, ry] of [
    [-0.14, 0.14, -0.5],
    [-0.19, 0.06, -1.1],
  ]) {
    const leaf = new THREE.Mesh(leafGeo, hollyLeafMat);
    leaf.scale.set(1.45, 0.28, 0.68);
    leaf.position.set(lx, 0.018, lz);
    leaf.rotation.y = ry;
    bowGroup.add(leaf);
  }
  const berryGeo = track(new THREE.SphereGeometry(0.022, 10, 10));
  for (const [bx, bz] of [
    [-0.115, 0.115],
    [-0.145, 0.095],
    [-0.125, 0.08],
  ]) {
    const berry = new THREE.Mesh(berryGeo, waxSealMat);
    berry.position.set(bx, 0.036, bz);
    bowGroup.add(berry);
  }

  // --- 2. Heirloom 3D Notched Golden Coupon + Embossed Wax Seal Crest ---
  const couponGroup = new THREE.Group();
  couponGroup.visible = false;
  stageGroup.add(couponGroup);

  const couponW = 2.22;
  const couponH = 1.11;
  const couponShape = createNotchedCouponShape(couponW, couponH, 0.11);
  const couponBodyGeo = track(
    new THREE.ExtrudeGeometry(couponShape, {
      depth: 0.052,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 3,
      curveSegments: 14,
    })
  );
  couponBodyGeo.center();
  const couponBodyMesh = new THREE.Mesh(couponBodyGeo, goldBullionMat);
  couponGroup.add(couponBodyMesh);

  // Crisp 1:1 UV front & back printed ticket faces
  const faceGeo = track(new THREE.PlaneGeometry(couponW - 0.14, couponH - 0.14));
  const couponFaceMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.28,
      emissive: 0xfff3c4,
      emissiveIntensity: 0.48,
      envMapIntensity: 1.25,
      fog: false,
    })
  );
  const frontFace = new THREE.Mesh(faceGeo, couponFaceMat);
  frontFace.position.z = 0.047;
  couponGroup.add(frontFace);

  const backFace = new THREE.Mesh(faceGeo, couponFaceMat);
  backFace.position.z = -0.047;
  backFace.rotation.y = Math.PI;
  couponGroup.add(backFace);

  // Sculpted 3D North Pole Wax Seal Crest crowning the top center of the golden ticket
  const sealGroup = new THREE.Group();
  sealGroup.position.set(0, couponH * 0.5 + 0.015, 0.036);
  couponGroup.add(sealGroup);

  const sealRimGeo = track(new THREE.CylinderGeometry(0.115, 0.122, 0.032, 24));
  const sealRim = new THREE.Mesh(sealRimGeo, goldBullionMat);
  sealRim.rotation.x = Math.PI / 2;
  sealGroup.add(sealRim);

  const sealCoreGeo = track(new THREE.CylinderGeometry(0.088, 0.092, 0.038, 22));
  const sealCore = new THREE.Mesh(sealCoreGeo, waxSealMat);
  sealCore.rotation.x = Math.PI / 2;
  sealGroup.add(sealCore);

  const sealStarGeo = track(new THREE.OctahedronGeometry(0.046, 0));
  const sealStar = new THREE.Mesh(sealStarGeo, goldBullionMat);
  sealStar.scale.set(1, 1, 0.45);
  sealStar.position.z = 0.022;
  sealGroup.add(sealStar);

  // --- 3. Clean Warm Starlight Aura & Rising Festive Sparks (No dark veil, no neon rings) ---
  const energyGroup = new THREE.Group();
  stageGroup.add(energyGroup);

  const couponHaloMat = track(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const couponHaloGeo = track(new THREE.PlaneGeometry(3.5, 2.35));
  const couponHalo = new THREE.Mesh(couponHaloGeo, couponHaloMat);
  couponHalo.position.set(0, 0.28, -0.22);
  energyGroup.add(couponHalo);

  const sparkPositions = new Float32Array(SPARK_COUNT * 3);
  const sparkColors = new Float32Array(SPARK_COUNT * 3);
  const sparkPhases = new Float32Array(SPARK_COUNT);
  const sparkRadii = new Float32Array(SPARK_COUNT);
  const sparkSpeeds = new Float32Array(SPARK_COUNT);

  const palette = [
    new THREE.Color(0xfde047), // Warm Gold
    new THREE.Color(0xfffbeb), // Starlight Ivory
    new THREE.Color(0xfbbf24), // Amber Gold
    new THREE.Color(0x4ade80), // Festive Pine Emerald
  ];

  for (let i = 0; i < SPARK_COUNT; i++) {
    const col = palette[i % palette.length];
    sparkColors[i * 3] = col.r;
    sparkColors[i * 3 + 1] = col.g;
    sparkColors[i * 3 + 2] = col.b;
    sparkPhases[i] = (i / SPARK_COUNT) * Math.PI * 2 + (i % 5) * 0.37;
    sparkRadii[i] = 0.82 + (i % 7) * 0.14;
    sparkSpeeds[i] = 0.85 + (i % 4) * 0.32;
  }

  const sparkGeo = track(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkMat = track(
    new THREE.PointsMaterial({
      map: glowTex,
      size: 0.22,
      transparent: true,
      opacity: 0,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  energyGroup.add(sparkPoints);

  // --- Animation State Machine ---
  let state: 'hidden' | 'opening' | 'closing' = 'hidden';
  let stateTime = 0;
  let burstTriggered = false;
  let currentCouponTex: THREE.CanvasTexture | null = null;
  let currentFitScale = 1.0;

  // Launch trajectory start offset in stage space (derived from Roleta wheel hub in camera space)
  const launchOrigin = new THREE.Vector3(0, 0.35, -3.5);

  const APPEAR_END = 0.52;
  const SHAKE_END = 0.82;
  const RISE_END = 1.5;

  return {
    group: root,
    isActive: () => state !== 'hidden',
    isOpen: () => state === 'opening',
    getOpenElapsed: () => (state === 'opening' ? stateTime : 0),
    open: (slice: WheelSlice, wheelOriginInCam?: THREE.Vector3) => {
      if (currentCouponTex) {
        currentCouponTex.dispose();
        currentCouponTex = null;
      }
      currentCouponTex = createGoldenCouponTexture(slice, maxAnisotropy);
      couponFaceMat.map = currentCouponTex;
      couponFaceMat.emissiveMap = currentCouponTex;
      couponFaceMat.needsUpdate = true;

      if (wheelOriginInCam) {
        // Convert camera-space hub coordinates into root-relative coordinates, clamped safely in front
        const relZ = THREE.MathUtils.clamp(wheelOriginInCam.z - root.position.z, -7.5, -1.6);
        const relX = THREE.MathUtils.clamp(wheelOriginInCam.x - root.position.x, -3.4, 3.4);
        const relY = THREE.MathUtils.clamp(wheelOriginInCam.y - root.position.y, -1.8, 2.2);
        launchOrigin.set(relX, relY, relZ);
      } else {
        launchOrigin.set(0, 0.3, -3.5);
      }

      state = 'opening';
      stateTime = 0;
      burstTriggered = false;
      root.visible = true;
      couponGroup.visible = false;

      boxAssembly.position.copy(launchOrigin);
      boxAssembly.scale.setScalar(0.18);
      boxAssembly.rotation.set(0.24, -Math.PI * 1.4, 0.14);
      lidPivot.rotation.set(0, 0, 0);
      lidPivot.position.set(0, boxH * 0.5, -lidD * 0.5);
      revealKeyLight.intensity = 1.4;
    },
    close: () => {
      if (state === 'hidden' || state === 'closing') return;
      state = 'closing';
      stateTime = 0;
    },
    update: (dt: number, elapsed: number, aspect: number, pointerX: number, pointerY: number) => {
      if (state === 'hidden') return;

      stateTime += dt;
      currentFitScale = Math.min(1.04, Math.max(0.58, aspect * 1.18));
      stageGroup.scale.setScalar(currentFitScale);

      if (state === 'closing') {
        const p = Math.min(1, stateTime / 0.24);
        const fade = 1 - easeOutCubic(p);
        stageGroup.scale.setScalar(currentFitScale * Math.max(0.01, fade));
        sparkMat.opacity = fade;
        couponHaloMat.opacity = 0.45 * fade;
        revealKeyLight.intensity = 1.4 * fade;

        if (p >= 1) {
          state = 'hidden';
          root.visible = false;
          couponGroup.visible = false;
        }
        return;
      }

      if (stateTime < APPEAR_END) {
        // Stage 1: Gift box launches out of the Roleta wheel center along a celebratory arc
        const p = stateTime / APPEAR_END;
        const flyEase = easeOutCubic(p);
        const popScale = easeOutBack(Math.min(1, p * 1.15));
        const invFit = 1 / Math.max(0.55, currentFitScale);

        const startX = launchOrigin.x * invFit;
        const startY = launchOrigin.y * invFit;
        const startZ = launchOrigin.z * invFit;
        const arcLift = Math.sin(p * Math.PI) * 0.62;

        boxAssembly.position.set(
          THREE.MathUtils.lerp(startX, 0, flyEase),
          THREE.MathUtils.lerp(startY, -0.22, flyEase) + arcLift,
          THREE.MathUtils.lerp(startZ, 0, flyEase)
        );
        boxAssembly.scale.setScalar(THREE.MathUtils.lerp(0.18, 0.96, popScale));
        boxAssembly.rotation.set(
          THREE.MathUtils.lerp(0.32, 0.18, flyEase),
          THREE.MathUtils.lerp(-Math.PI * 1.6, 0.16, flyEase),
          THREE.MathUtils.lerp(0.18, 0, flyEase)
        );
        lidPivot.rotation.x = 0;

        boxCoreGlowMat.opacity = 0;
        couponHaloMat.opacity = 0;
        sparkMat.opacity = 0.45 * p;
      } else if (stateTime < SHAKE_END) {
        // Stage 2: Excited rattle & warm golden glow building inside the velvet chest
        const p = (stateTime - APPEAR_END) / (SHAKE_END - APPEAR_END);
        const shake = Math.sin(p * Math.PI * 10) * (0.045 + p * 0.04);
        boxAssembly.scale.set(
          0.96 + Math.sin(p * Math.PI * 6) * 0.032,
          0.96 - Math.sin(p * Math.PI * 6) * 0.028,
          0.96 + Math.sin(p * Math.PI * 6) * 0.032
        );
        boxAssembly.position.set(0, -0.22 + Math.abs(Math.sin(p * Math.PI * 5)) * 0.065, 0);
        boxAssembly.rotation.set(0.18, 0.16 + shake * 0.7, shake);

        lidPivot.rotation.x = -0.16 * easeOutCubic(p);
        boxCoreGlowMat.opacity = 0.5 * p;
        sparkMat.opacity = 0.55 + 0.3 * p;
      } else {
        // Stage 3: Lid pops open, warm golden starlight shines, Heirloom Coupon rises & hovers
        if (!burstTriggered) {
          burstTriggered = true;
          onLidBurst?.();
        }

        const openElapsed = stateTime - SHAKE_END;
        const riseP = Math.min(1, openElapsed / (RISE_END - SHAKE_END));
        const lidP = easeOutBack(Math.min(1, openElapsed / 0.38));
        const settleP = easeOutCubic(riseP);

        const boxScale = THREE.MathUtils.lerp(0.96, 0.68, settleP);
        boxAssembly.scale.setScalar(boxScale);
        boxAssembly.position.set(
          0,
          THREE.MathUtils.lerp(-0.22, -0.78, settleP) + Math.sin(elapsed * 2.1) * 0.015,
          THREE.MathUtils.lerp(0, -0.32, settleP)
        );
        boxAssembly.rotation.set(0.24, 0.16 + Math.sin(elapsed * 0.9) * 0.055, 0);

        lidPivot.rotation.x = THREE.MathUtils.lerp(-0.16, -1.82, lidP);
        lidPivot.position.y = boxH * 0.5 + Math.sin(Math.min(1, openElapsed / 0.38) * Math.PI) * 0.13;

        boxCoreGlowMat.opacity = 0.68 + Math.sin(elapsed * 5.2) * 0.14;
        boxCoreGlow.rotation.z = elapsed * 0.5;

        couponGroup.visible = true;
        const cScale = easeOutBack(Math.min(1, openElapsed / 0.55));
        couponGroup.scale.setScalar(Math.max(0.05, cScale));

        const bob = Math.sin(elapsed * 2.3) * 0.032;
        const riseY = THREE.MathUtils.lerp(-0.46, 0.3, easeOutBack(riseP));
        const riseZ = THREE.MathUtils.lerp(-0.14, 0.44, settleP);
        couponGroup.position.set(0, riseY + bob, riseZ);

        const spinTurn = (1 - settleP) * Math.PI * 2;
        const targetTiltY = THREE.MathUtils.clamp(pointerX * 0.14, -0.16, 0.16) + Math.sin(elapsed * 1.1) * 0.035;
        const targetTiltX = THREE.MathUtils.clamp(-pointerY * 0.1, -0.12, 0.12) + Math.cos(elapsed * 1.4) * 0.022;
        couponGroup.rotation.set(targetTiltX, spinTurn + targetTiltY, Math.sin(elapsed * 1.5) * 0.018);

        const energyFade = easeOutCubic(Math.min(1, openElapsed / 0.42));
        couponHalo.position.set(0, 0.3 + bob, -0.18);
        couponHalo.scale.setScalar(0.95 + Math.sin(elapsed * 3.2) * 0.06);
        couponHaloMat.opacity = 0.44 * energyFade;

        sparkMat.opacity = 0.9 * energyFade;
        revealKeyLight.intensity = 1.4 + 0.55 * energyFade;
      }

      // Swirling warm festive sparks rising from inside the gift chest
      const sparkAttr = sparkGeo.attributes.position as THREE.BufferAttribute;
      const openTime = Math.max(0, stateTime - SHAKE_END);
      const burstExpand = easeOutCubic(Math.min(1, openTime / 0.6));
      for (let i = 0; i < SPARK_COUNT; i++) {
        if (stateTime < SHAKE_END) {
          const p = stateTime / SHAKE_END;
          const ang = sparkPhases[i] + elapsed * 3.2;
          const r = 0.25 + (1 - p) * 0.22;
          sparkAttr.setXYZ(
            i,
            boxAssembly.position.x + Math.cos(ang) * r,
            boxAssembly.position.y + Math.sin(ang * 1.3) * 0.25,
            boxAssembly.position.z + Math.sin(ang) * r
          );
        } else {
          const ph = sparkPhases[i] + elapsed * sparkSpeeds[i];
          const rad = sparkRadii[i] * (0.35 + 0.72 * burstExpand);
          const yCycle = (openTime * 0.55 * sparkSpeeds[i] + i / SPARK_COUNT) % 1.0;
          const sy = -0.62 + yCycle * 1.85;
          const sx = Math.cos(ph) * rad * (0.65 + yCycle * 0.45);
          const sz = Math.sin(ph) * 0.42 + 0.18;
          sparkAttr.setXYZ(i, sx, sy, sz);
        }
      }
      sparkAttr.needsUpdate = true;
    },
    dispose: () => {
      if (currentCouponTex) {
        currentCouponTex.dispose();
        currentCouponTex = null;
      }
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
