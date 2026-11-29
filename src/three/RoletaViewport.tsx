import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { WheelSlice } from '../types/roleta';
import { roletaAudio } from './roletaAudio';
import {
  createCandyStripeTexture,
  createMistSpriteTexture,
  createSnowflakeSpriteTexture,
  createStumpTopTexture,
  createWoodTexture,
} from './roletaTextures';
import {
  AnimatedActor,
  createArcticFox,
  createCandyCane,
  createDrum,
  createElf,
  createGiftBox,
  createPineArchetype,
  createReindeer,
  createSnowBunny,
  createSnowman,
  createSnowOwl,
  createStump,
  SharedSceneMaterials,
} from './roletaCharacters';
import {
  createCampfireBrazier,
  createFestiveBench,
  createGiftWagon,
  createNorthPoleSignpost,
  createReindeerHitchStation,
  createSantaSleigh,
  createSnowFence,
  createStreetLamp,
  createVillagePathway,
  createWorkshopCabin,
} from './roletaProps360';
import { buildWheelRig } from './roletaWheel';
import { createAuroraSky } from './roletaAurora';
import { createGiftRevealRig } from './roletaGiftReveal';
import { CircleCollider, createFirstPersonController } from './roletaFirstPerson';

export type RoletaCameraPreset = 'front' | 'studio' | 'elves';
export type RoletaCameraMode = 'firstPerson' | 'orbit';
export type RoletaQualityMode = 'low' | 'high';

export interface HardwareCapabilities {
  isSoftwareGl: boolean;
  isLowEnd: boolean;
  recommendedPixelRatio: number;
}

export function detectHardwareCapabilities(): HardwareCapabilities {
  if (typeof window === 'undefined') {
    return { isSoftwareGl: false, isLowEnd: false, recommendedPixelRatio: 1 };
  }
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) {
    return { isSoftwareGl: true, isLowEnd: true, recommendedPixelRatio: 1 };
  }
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) || '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();

  const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  const isWeakGpu =
    /Intel HD|Intel UHD|Intel Iris|Mali|Adreno 5|Adreno 61|PowerVR|GeForce GT \d|Radeon R[3-7]/i.test(
      gpu
    );
  const lowCores = (navigator.hardwareConcurrency || 4) <= 4;
  const lowMemory =
    typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === 'number' &&
    ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;

  const isLowEnd = isSoftwareGl || isWeakGpu || lowCores || lowMemory;
  const recommendedPixelRatio = isLowEnd ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.35);

  return { isSoftwareGl, isLowEnd, recommendedPixelRatio };
}

export interface RoletaViewportHandle {
  spin: () => void;
  setCameraPreset: (preset: RoletaCameraPreset) => void;
  setFirstPersonKey: (code: string, down: boolean) => void;
  triggerFirstPersonThrow: () => void;
  exportGlb: () => Promise<void>;
  exportPng: () => void;
}

interface RoletaViewportProps {
  slices: WheelSlice[];
  winner?: WheelSlice | null;
  cameraMode?: RoletaCameraMode;
  qualityMode?: RoletaQualityMode;
  uiBlocked?: boolean;
  onSpinStart: () => void;
  onSpinComplete: (winner: WheelSlice) => void;
  onHubClick?: () => void;
  onDismissReveal?: () => void;
  onPointerLockChange?: (locked: boolean) => void;
}

const CAMERA_PRESETS: Record<
  RoletaCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  front: { pos: [0, 3.42, 10.8], target: [0, 3.18, 0] },
  studio: { pos: [4.3, 4.25, 10.6], target: [0, 3.05, 0] },
  elves: { pos: [-3.9, 2.45, 8.2], target: [-0.8, 2.15, 0.6] },
};

const _targetCamPos = new THREE.Vector3();
const _targetCamLook = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

/** Smooth continuous snow ground height function with natural winter micro-contours */
function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  // Circular paved plaza floor & pedestal footprint stays completely planar and grounded
  if (dist <= 3.7) {
    return 0;
  }
  if (dist <= 4.5) {
    const microDrift =
      (Math.sin(x * 0.72) * Math.cos(z * 0.68) * 0.024 +
        Math.cos((x - z) * 0.85) * 0.016) *
      Math.min(1, Math.max(0, (dist - 3.7) / 0.8));
    return Math.max(0, microDrift);
  }
  const t = Math.min(1, (dist - 4.5) / 9.5);
  const hill =
    (Math.sin(x * 0.24) * Math.cos(z * 0.22) * 0.55 +
      Math.sin((x + z) * 0.14) * 0.35) *
    t;
  return Math.max(-0.02, hill);
}

export const RoletaViewport = forwardRef<RoletaViewportHandle, RoletaViewportProps>(
  function RoletaViewport(
    {
      slices,
      winner = null,
      cameraMode = 'firstPerson',
      qualityMode = 'low',
      uiBlocked = false,
      onSpinStart,
      onSpinComplete,
      onHubClick,
      onDismissReveal,
      onPointerLockChange,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    const slicesRef = useRef<WheelSlice[]>(slices);
    const cameraModeRef = useRef<RoletaCameraMode>(cameraMode);
    const qualityModeRef = useRef<RoletaQualityMode>(qualityMode);
    const uiBlockedRef = useRef<boolean>(uiBlocked);
    const onSpinStartRef = useRef(onSpinStart);
    const onSpinCompleteRef = useRef(onSpinComplete);
    const onHubClickRef = useRef(onHubClick);
    const onDismissRevealRef = useRef(onDismissReveal);
    const onPointerLockChangeRef = useRef(onPointerLockChange);

    slicesRef.current = slices;
    cameraModeRef.current = cameraMode;
    qualityModeRef.current = qualityMode;
    uiBlockedRef.current = uiBlocked;
    onSpinStartRef.current = onSpinStart;
    onSpinCompleteRef.current = onSpinComplete;
    onHubClickRef.current = onHubClick;
    onDismissRevealRef.current = onDismissReveal;
    onPointerLockChangeRef.current = onPointerLockChange;

    const actionsRef = useRef<{
      spin: () => void;
      setCameraPreset: (preset: RoletaCameraPreset) => void;
      setCameraMode: (mode: RoletaCameraMode) => void;
      setQualityMode: (mode: RoletaQualityMode) => void;
      setUiBlocked: (blocked: boolean) => void;
      setFirstPersonKey: (code: string, down: boolean) => void;
      triggerFirstPersonThrow: () => void;
      exportGlb: () => Promise<void>;
      exportPng: () => void;
      syncSlices: (next: WheelSlice[]) => void;
      setRevealWinner: (next: WheelSlice | null) => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      spin: () => actionsRef.current?.spin(),
      setCameraPreset: (preset) => actionsRef.current?.setCameraPreset(preset),
      setFirstPersonKey: (code, down) => actionsRef.current?.setFirstPersonKey(code, down),
      triggerFirstPersonThrow: () => actionsRef.current?.triggerFirstPersonThrow(),
      exportGlb: async () => {
        if (actionsRef.current) await actionsRef.current.exportGlb();
      },
      exportPng: () => actionsRef.current?.exportPng(),
    }));

    useEffect(() => {
      actionsRef.current?.syncSlices(slices);
    }, [slices]);

    useEffect(() => {
      actionsRef.current?.setRevealWinner(winner ?? null);
    }, [winner]);

    useEffect(() => {
      actionsRef.current?.setCameraMode(cameraMode);
    }, [cameraMode]);

    useEffect(() => {
      actionsRef.current?.setQualityMode(qualityMode);
    }, [qualityMode]);

    useEffect(() => {
      actionsRef.current?.setUiBlocked(uiBlocked);
    }, [uiBlocked]);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const hw = detectHardwareCapabilities();
      const isSoftwareGl = hw.isSoftwareGl;
      const isLow = qualityModeRef.current === 'low' || hw.isLowEnd;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl && !isLow,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglError('Não foi possível inicializar o contexto WebGL2 neste navegador.');
        return;
      }

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;

      renderer.setSize(width, height);
      renderer.setPixelRatio(isLow ? 1.0 : hw.recommendedPixelRatio);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.78;
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = isLow ? THREE.BasicShadowMap : THREE.PCFShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.appendChild(renderer.domElement);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglError('Contexto WebGL perdido. Recarregue a página para restaurar a cena 3D.');
      };
      const onContextRestored = () => {
        setWebglError(null);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

      // Deep midnight aurora sky & background-limiting winter horizon fog
      const scene = new THREE.Scene();
      const skyColor = new THREE.Color(0x071923);
      scene.background = skyColor;
      scene.fog = new THREE.Fog(0x071923, 22.0, 64.0);

      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 190);
      camera.position.set(...CAMERA_PRESETS.front.pos);
      scene.add(camera);

      const auroraSky = createAuroraSky(0x071923);
      scene.add(auroraSky.group);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(...CAMERA_PRESETS.front.target);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.enablePan = false;
      controls.minDistance = 5.2;
      controls.maxDistance = 17.5;
      controls.minPolarAngle = 0.15;
      controls.maxPolarAngle = Math.PI * 0.482;
      // Unlocked 360-degree horizontal look so user can inspect all sides & rear village!
      controls.update();

      // Calibrated Studio Environment Reflection (reduced intensity to prevent matte snow/fabric washout)
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.42;
      roomEnv.dispose();
      pmremGenerator.dispose();

      // Cozy Moonlight + Warm Key + Cool Rim Lighting Rig
      const hemi = new THREE.HemisphereLight(0x4f7fa6, 0x0b1118, 0.42);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xffdcb0, 1.38);
      keyLight.position.set(7.5, 11.5, 8.5);
      keyLight.castShadow = !isSoftwareGl;
      const shadowRes = isLow ? 512 : 1024;
      keyLight.shadow.mapSize.width = shadowRes;
      keyLight.shadow.mapSize.height = shadowRes;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 40;
      keyLight.shadow.camera.left = -12.5;
      keyLight.shadow.camera.right = 12.5;
      keyLight.shadow.camera.top = 12.5;
      keyLight.shadow.camera.bottom = -9.5;
      keyLight.shadow.bias = isLow ? -0.0008 : -0.0005;
      keyLight.shadow.normalBias = isLow ? 0.025 : 0.02;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.62);
      rimLight.position.set(-8, 6.5, -9);
      scene.add(rimLight);

      // Procedural Textures & Saturated PBR Materials (anisotropy capped for low-end GPU fill rate)
      const rawAniso = renderer.capabilities.getMaxAnisotropy();
      const maxAniso = isLow ? Math.min(rawAniso, 4) : Math.min(rawAniso, 8);
      const walnutTex = createWoodTexture('#24120a', '#120703', maxAniso);
      const barkTex = createWoodTexture('#2e1c12', '#170d07', maxAniso);
      const stumpTopTex = createStumpTopTexture(maxAniso);
      const candyTex = createCandyStripeTexture(maxAniso);
      const snowFlakeTex = createSnowflakeSpriteTexture();
      const mistTex = createMistSpriteTexture();

      const sharedMats: SharedSceneMaterials = {
        walnut: new THREE.MeshStandardMaterial({
          map: walnutTex,
          roughness: 0.54,
          metalness: 0.06,
        }),
        bark: new THREE.MeshStandardMaterial({
          map: barkTex,
          roughness: 0.88,
          metalness: 0.02,
        }),
        stumpTop: new THREE.MeshStandardMaterial({
          map: stumpTopTex,
          roughness: 0.78,
          metalness: 0.02,
        }),
        brass: new THREE.MeshStandardMaterial({
          color: 0xc9962e,
          roughness: 0.22,
          metalness: 0.94,
          envMapIntensity: 1.35,
        }),
        snow: new THREE.MeshStandardMaterial({
          color: 0xc4d4e3,
          roughness: 0.92,
          metalness: 0.01,
          envMapIntensity: 0.25,
        }),
        candyStripe: new THREE.MeshStandardMaterial({
          map: candyTex,
          roughness: 0.24,
          metalness: 0.04,
        }),
        pineGreen: new THREE.MeshStandardMaterial({
          color: 0x1a422b,
          roughness: 0.84,
          metalness: 0.02,
        }),
        elfGreen: new THREE.MeshStandardMaterial({
          color: 0x116332,
          roughness: 0.68,
          metalness: 0.03,
        }),
        festiveRed: new THREE.MeshStandardMaterial({
          color: 0xa8161e,
          roughness: 0.38,
          metalness: 0.04,
        }),
        skin: new THREE.MeshStandardMaterial({
          color: 0xe3af8d,
          roughness: 0.64,
          metalness: 0.01,
        }),
        darkCoal: new THREE.MeshStandardMaterial({
          color: 0x14161b,
          roughness: 0.52,
          metalness: 0.1,
        }),
        furWhite: new THREE.MeshStandardMaterial({
          color: 0xd8dee6,
          roughness: 0.94,
          metalness: 0.0,
          envMapIntensity: 0.22,
        }),
        reindeerBrown: new THREE.MeshStandardMaterial({
          color: 0x6b3a1d,
          roughness: 0.72,
          metalness: 0.03,
        }),
        reindeerCream: new THREE.MeshStandardMaterial({
          color: 0xd9c4a6,
          roughness: 0.86,
          metalness: 0.0,
          envMapIntensity: 0.25,
        }),
        antlerBone: new THREE.MeshStandardMaterial({
          color: 0xe3d6c1,
          roughness: 0.48,
          metalness: 0.04,
        }),
        ribbonGreen: new THREE.MeshStandardMaterial({
          color: 0x14823d,
          roughness: 0.46,
          metalness: 0.12,
        }),
        carrotOrange: new THREE.MeshStandardMaterial({
          color: 0xd95d16,
          roughness: 0.58,
          metalness: 0.02,
        }),
        goldStar: new THREE.MeshStandardMaterial({
          color: 0xf5be28,
          emissive: 0xd97706,
          emissiveIntensity: 0.75,
          roughness: 0.2,
          metalness: 0.92,
        }),
        ornamentGlows: [
          new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xdc2626,
            emissiveIntensity: 1.95,
            roughness: 0.22,
          }),
          new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xf59e0b,
            emissiveIntensity: 2.05,
            roughness: 0.22,
          }),
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0ea5e9,
            emissiveIntensity: 1.9,
            roughness: 0.22,
          }),
        ],
        lampGlass: new THREE.MeshStandardMaterial({
          color: 0xffe4a0,
          emissive: 0xffad3b,
          emissiveIntensity: 2.25,
          roughness: 0.2,
        }),
        castIron: new THREE.MeshStandardMaterial({
          color: 0x1e242c,
          roughness: 0.56,
          metalness: 0.72,
        }),
      };

      // Expanded 360-degree Snow Clearing & Woodland Terrain (optimized for weak computers)
      const groundGeo = new THREE.PlaneGeometry(150, 150, isLow ? 36 : 48, isLow ? 36 : 48);
      groundGeo.rotateX(-Math.PI / 2);
      const posAttr = groundGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        posAttr.setY(i, groundHeightAt(vx, vz));
      }
      groundGeo.computeVertexNormals();
      const groundMesh = new THREE.Mesh(groundGeo, sharedMats.snow);
      groundMesh.receiveShadow = true;
      scene.add(groundMesh);

      const dioramaGroup = new THREE.Group();
      dioramaGroup.name = 'Cena_Roleta_Natalina';
      scene.add(dioramaGroup);

      // Hero Wheel Rig
      const wheelRig = buildWheelRig(slicesRef.current, sharedMats, maxAniso);
      dioramaGroup.add(wheelRig.root);

      // Foreground 3D Gift Box + Golden Coupon Reveal Rig (attached to camera so it stays centered)
      const giftRevealRig = createGiftRevealRig({
        maxAnisotropy: maxAniso,
        onLidBurst: () => {
          roletaAudio.playGiftPopAndReveal();
        },
      });
      camera.add(giftRevealRig.group);

      const animatedActors: AnimatedActor[] = [];
      const elfSpinTargets: THREE.Object3D[] = [];
      const elfActors: AnimatedActor[] = [];
      const elfGroupToActor = new Map<THREE.Object3D, AnimatedActor>();
      const reindeerActors: AnimatedActor[] = [];
      const reindeerGroupToActor = new Map<THREE.Object3D, AnimatedActor>();
      const extraTextures: THREE.CanvasTexture[] = [];
      const elfDisposables: Array<{ dispose: () => void }> = [];

      const registerElf = (
        elf: ReturnType<typeof createElf>,
        baseY: number,
        baseRotY: number,
        phase: number,
        elfRole: AnimatedActor['elfRole'],
        elfSceneRole?: AnimatedActor['elfSceneRole'],
        scenePairSeed = 0,
        waypoints?: Array<[number, number]>,
        startWalk = false
      ) => {
        elfDisposables.push(...elf.disposables);
        if (waypoints && waypoints.length > 1) {
          for (const [wx, wz] of waypoints) {
            markSpot(wx, wz, 1.9);
          }
        }
        const actor: AnimatedActor = {
          group: elf.group,
          torsoGroup: elf.torsoGroup,
          headGroup: elf.headGroup,
          leftArm: elf.leftArm,
          leftForearm: elf.leftForearm,
          leftHand: elf.leftHand,
          rightArm: elf.rightArm,
          rightForearm: elf.rightForearm,
          rightHand: elf.rightHand,
          leftLeg: elf.leftLeg,
          leftKnee: elf.leftKnee,
          leftFoot: elf.leftFoot,
          rightLeg: elf.rightLeg,
          rightKnee: elf.rightKnee,
          rightFoot: elf.rightFoot,
          leftEyelid: elf.leftEyelid,
          rightEyelid: elf.rightEyelid,
          hatTipPivot: elf.hatTipPivot,
          baseY,
          baseRotY,
          phase,
          kind: 'elf',
          elfRole,
          elfSceneRole,
          scenePairSeed,
          cheerWeight: 0,
          extraBounce: 0,
          wanderWaypoints: waypoints,
          wanderIndex: startWalk && waypoints && waypoints.length > 1 ? 1 : 0,
          wanderState: startWalk && waypoints && waypoints.length > 1 ? 'walk' : 'idle',
          wanderTimer: startWalk ? 4.5 + (phase % 3.2) : 2.2 + (phase % 3.4),
          walkSpeed: 0,
          gaitPhase: phase * 1.9,
          elfMoveBlend: 0,
          elfInteractTimer: 0,
          elfInteractCooldown: 3.5 + ((phase * 1.7) % 4.5),
          elfInteractPartner: null,
          elfInteractStyle: 'chat',
        };
        animatedActors.push(actor);
        elfActors.push(actor);
        elfSpinTargets.push(elf.group);
        elfGroupToActor.set(elf.group, actor);
        return actor;
      };

      // Track occupied spots & solid props so spaced-out trees create natural forest glades around vignettes
      const occupiedSpots: Array<{ x: number; z: number; r: number }> = [
        { x: 0, z: 0, r: 7.4 },     // Keep Roleta plaza open
        { x: 0, z: 9.0, r: 5.4 },   // Keep player spawn & front sightline spacious and uncluttered
        { x: -0.5, z: 13.5, r: 3.8 },
        { x: -1.3, z: 17.6, r: 3.8 },
        // Keep woodland brick spur paths clear of pine trunks
        { x: -6.6, z: 1.3, r: 2.2 },
        { x: -9.0, z: 0.3, r: 2.2 },
        { x: 6.8, z: -1.8, r: 2.2 },
        { x: 9.4, z: -3.5, r: 2.2 },
        { x: -5.0, z: 11.7, r: 2.2 },
        { x: -8.2, z: 12.1, r: 2.2 },
        { x: 5.0, z: 10.6, r: 2.2 },
        { x: 8.2, z: 10.3, r: 2.2 },
      ];
      const extraObstacles: CircleCollider[] = [];
      const markSpot = (x: number, z: number, clearR = 2.6, obstacleR = 0) => {
        occupiedSpots.push({ x, z, r: clearR });
        if (obstacleR > 0) extraObstacles.push({ x, z, r: obstacleR });
      };

      // === COHESIVE BRICK & SANDSTONE VILLAGE PATHWAY NETWORK ===
      const villagePathway = createVillagePathway(groundHeightAt, maxAniso, [
        [-11.4, 12.8, 0.72],
        [-10.1, 12.4, 0.6],
        [-12.4, 10.6, 0.85],
        [11.2, 9.75, 0.6],
        [12.6, 11.4, 0.72],
        [13.4, 9.5, 0.85],
      ]);
      dioramaGroup.add(villagePathway.group);

      // --- Spread-out North Pole Village & Woodland Glades ---

      // === ZONE 1: SOUTH-WEST & SOUTH-EAST PINE GLADES (AWAY FROM SPAWN) ===
      // 1. South-West Pine Glade: Gift-Chat Elf Duo + Bench nestled among the SW trees
      const stumpPlayerX = -11.4;
      const stumpPlayerZ = 12.8;
      const stumpPlayerY = groundHeightAt(stumpPlayerX, stumpPlayerZ);
      const stumpPlayer = createStump(sharedMats);
      stumpPlayer.position.set(stumpPlayerX, stumpPlayerY, stumpPlayerZ);
      stumpPlayer.rotation.y = 0.55;
      dioramaGroup.add(stumpPlayer);
      markSpot(stumpPlayerX, stumpPlayerZ, 2.8, 0.52);

      const elfWelcomerLeft = createElf(sharedMats, {
        withBeard: false,
        hatGreen: true,
        hairTone: 'ginger',
        eyeTone: 'sapphire',
        coatStyle: 'classic',
      });
      const arrivalFriendX = -10.1;
      const arrivalFriendZ = 12.4;
      const arrivalLeftYaw = Math.atan2(arrivalFriendX - stumpPlayerX, arrivalFriendZ - stumpPlayerZ);
      const arrivalRightYaw = Math.atan2(stumpPlayerX - arrivalFriendX, stumpPlayerZ - arrivalFriendZ);
      elfWelcomerLeft.group.position.set(stumpPlayerX, stumpPlayerY + 0.68, stumpPlayerZ);
      elfWelcomerLeft.group.rotation.y = arrivalLeftYaw;
      dioramaGroup.add(elfWelcomerLeft.group);
      registerElf(elfWelcomerLeft, stumpPlayerY + 0.68, arrivalLeftYaw, 0.2, 'stump', 'converseA', 0.4);

      const arrivalFriendY = groundHeightAt(arrivalFriendX, arrivalFriendZ);
      const elfArrivalFriend = createElf(sharedMats, {
        withBeard: false,
        hatGreen: false,
        hairTone: 'chestnut',
        eyeTone: 'emerald',
        coatStyle: 'berry',
      });
      elfArrivalFriend.group.position.set(arrivalFriendX, arrivalFriendY, arrivalFriendZ);
      elfArrivalFriend.group.rotation.y = arrivalRightYaw;
      dioramaGroup.add(elfArrivalFriend.group);
      registerElf(
        elfArrivalFriend,
        arrivalFriendY,
        arrivalRightYaw,
        1.3,
        'ground',
        'converseB',
        0.4,
        [
          [arrivalFriendX, arrivalFriendZ],
          [-7.6, 11.4],
          [-5.2, 8.6],
          [-8.6, 9.2],
          [-10.9, 9.3],
        ],
        true
      );
      markSpot(arrivalFriendX, arrivalFriendZ, 2.6);

      const giftP1 = createGiftBox(sharedMats, 0xb91c1c, 0xd4af37, 0.44);
      giftP1.position.set(-10.75, groundHeightAt(-10.75, 13.05), 13.05);
      giftP1.rotation.y = 0.38;
      dioramaGroup.add(giftP1);

      const giftP2 = createGiftBox(sharedMats, 0x0e6b35, 0xd9262e, 0.34);
      giftP2.position.set(-10.35, groundHeightAt(-10.35, 13.4), 13.4);
      giftP2.rotation.y = -0.32;
      dioramaGroup.add(giftP2);

      const benchWest = createFestiveBench(sharedMats);
      const benchWestY = groundHeightAt(-12.4, 10.6) - 0.02;
      benchWest.position.set(-12.4, benchWestY, 10.6);
      benchWest.rotation.y = 0.92;
      dioramaGroup.add(benchWest);
      markSpot(-12.4, 10.6, 2.7, 0.72);

      const benchGift = createGiftBox(sharedMats, 0x1d4ed8, 0xd4af37, 0.3);
      benchGift.position.set(-12.4, benchWestY + 0.4, 10.6);
      benchGift.rotation.y = 0.22;
      dioramaGroup.add(benchGift);

      // 2. South-East Pine Glade: Snowman + Waving Guide Elf + Viewing Bench among SE trees
      const snowmanPlayer = createSnowman(sharedMats);
      snowmanPlayer.position.set(12.6, groundHeightAt(12.6, 11.4), 11.4);
      snowmanPlayer.rotation.y = -0.68;
      dioramaGroup.add(snowmanPlayer);
      animatedActors.push({
        group: snowmanPlayer,
        baseY: groundHeightAt(12.6, 11.4),
        phase: 0.8,
        kind: 'snowman',
      });
      markSpot(12.6, 11.4, 2.8, 0.52);

      const giftP3 = createGiftBox(sharedMats, 0x1d4ed8, 0xd4af37, 0.44);
      giftP3.position.set(13.3, groundHeightAt(13.3, 11.1), 11.1);
      giftP3.rotation.y = -0.42;
      dioramaGroup.add(giftP3);

      const elfEastGuideX = 11.2;
      const elfEastGuideZ = 9.75;
      const elfEastGuideY = groundHeightAt(elfEastGuideX, elfEastGuideZ);
      const elfEastGuide = createElf(sharedMats, {
        withBeard: false,
        hatGreen: true,
        hairTone: 'blonde',
        eyeTone: 'hazel',
        coatStyle: 'classic',
        wavePose: true,
      });
      elfEastGuide.group.position.set(elfEastGuideX, elfEastGuideY, elfEastGuideZ);
      elfEastGuide.group.rotation.y = -0.78;
      dioramaGroup.add(elfEastGuide.group);
      registerElf(
        elfEastGuide,
        elfEastGuideY,
        -0.78,
        1.9,
        'ground',
        undefined,
        1.1,
        [
          [elfEastGuideX, elfEastGuideZ],
          [8.1, 9.4],
          [5.6, 7.2],
          [7.4, 4.9],
          [10.2, 6.2],
        ],
        false
      );
      markSpot(elfEastGuideX, elfEastGuideZ, 2.6);

      const benchEast = createFestiveBench(sharedMats);
      benchEast.position.set(13.4, groundHeightAt(13.4, 9.5) - 0.02, 9.5);
      benchEast.rotation.y = -1.25;
      dioramaGroup.add(benchEast);
      markSpot(13.4, 9.5, 2.7, 0.72);

      // 3. North Pole Carved Wooden Signpost placed comfortably aside along the West clearing edge
      const signX = -5.75;
      const signZ = 6.2;
      const sign = createNorthPoleSignpost(sharedMats, maxAniso);
      sign.group.position.set(signX, groundHeightAt(signX, signZ), signZ);
      sign.group.rotation.y = 0.62;
      dioramaGroup.add(sign.group);
      extraTextures.push(...sign.textures);
      markSpot(signX, signZ, 2.4, 0.32);

      // === ZONE 2: HERO ROLETA PLAZA (BREATHABLE FRAMING) ===
      // 4. Right Wheel Flank: Ceremonial Brass Drum + Rhythm Elf
      const drumX = 3.15;
      const drumZ = 2.05;
      const drumY = groundHeightAt(drumX, drumZ);
      const drum = createDrum(sharedMats);
      drum.position.set(drumX, drumY, drumZ);
      dioramaGroup.add(drum);
      markSpot(drumX, drumZ, 2.4, 0.48);

      const elfDrum = createElf(sharedMats, {
        withBeard: false,
        hatGreen: true,
        hairTone: 'blonde',
        eyeTone: 'sapphire',
        coatStyle: 'classic',
      });
      elfDrum.group.position.set(drumX, drumY + 0.62, drumZ);
      elfDrum.group.rotation.y = -0.34;
      dioramaGroup.add(elfDrum.group);
      registerElf(elfDrum, drumY + 0.62, -0.34, 2.5, 'drum');

      const giftD1 = createGiftBox(sharedMats, 0x1d4ed8, 0xd4af37, 0.44);
      giftD1.position.set(3.85, groundHeightAt(3.85, 2.4), 2.4);
      giftD1.rotation.y = -0.45;
      dioramaGroup.add(giftD1);

      const giftD2 = createGiftBox(sharedMats, 0xb91c1c, 0x16a34a, 0.34);
      giftD2.position.set(-3.05, groundHeightAt(-3.05, 2.15), 2.15);
      giftD2.rotation.y = 0.35;
      dioramaGroup.add(giftD2);

      // 5. Wheel-Operator Elf peeking cleanly behind the left flank of the wheel
      const behindWheelX = -3.55;
      const behindWheelZ = -1.35;
      const behindWheelY = groundHeightAt(behindWheelX, behindWheelZ);
      const elfBehindWheel = createElf(sharedMats, {
        withBeard: false,
        hatGreen: false,
        hairTone: 'chestnut',
        eyeTone: 'hazel',
        coatStyle: 'classic',
      });
      elfBehindWheel.group.position.set(behindWheelX, behindWheelY, behindWheelZ);
      elfBehindWheel.group.rotation.y = 0.44;
      dioramaGroup.add(elfBehindWheel.group);
      registerElf(
        elfBehindWheel,
        behindWheelY,
        0.44,
        3.3,
        'spinner',
        undefined,
        0.7,
        [
          [behindWheelX, behindWheelZ],
          [-4.25, -2.15],
          [-3.1, -2.65],
        ],
        false
      );

      // === ZONE 3: WORKSHOP CABIN & FRONT GARDEN (SOUTH PROMENADE ANCHOR) ===
      const cabinX = -1.2;
      const cabinZ = 21.8;
      const cabinY = groundHeightAt(cabinX, cabinZ);
      const cabin = createWorkshopCabin(sharedMats, !isSoftwareGl, mistTex);
      cabin.group.position.set(cabinX, cabinY - 0.04, cabinZ);
      cabin.group.rotation.y = Math.PI - 0.05;
      dioramaGroup.add(cabin.group);
      markSpot(cabinX, cabinZ, 5.8, 0);

      const cabinRot = cabin.group.rotation.y;
      const cosC = Math.cos(cabinRot);
      const sinC = Math.sin(cabinRot);
      const cabinToWorld = (lx: number, lz: number): [number, number] => [
        cabinX + lx * cosC + lz * sinC,
        cabinZ - lx * sinC + lz * cosC,
      ];

      // Cabin Garden Snowman + Bench + Conversing Workshop Elf Duo inside the fenced front yard
      const [cSnowX, cSnowZ] = cabinToWorld(2.25, 2.45);
      const cabinSnowman = createSnowman(sharedMats);
      cabinSnowman.scale.setScalar(0.84);
      cabinSnowman.position.set(cSnowX, groundHeightAt(cSnowX, cSnowZ), cSnowZ);
      cabinSnowman.rotation.y = cabinRot - 0.25;
      dioramaGroup.add(cabinSnowman);
      animatedActors.push({
        group: cabinSnowman,
        baseY: groundHeightAt(cSnowX, cSnowZ),
        phase: 2.2,
        kind: 'snowman',
      });
      markSpot(cSnowX, cSnowZ, 2.3, 0.45);

      const [cBenchX, cBenchZ] = cabinToWorld(3.75, 2.95);
      const benchCabin = createFestiveBench(sharedMats);
      benchCabin.position.set(cBenchX, groundHeightAt(cBenchX, cBenchZ), cBenchZ);
      benchCabin.rotation.y = cabinRot - 0.65;
      dioramaGroup.add(benchCabin);
      markSpot(cBenchX, cBenchZ, 2.3, 0.72);

      const [elfCabAX, elfCabAZ] = cabinToWorld(-1.05, 3.05);
      const [elfCabBX, elfCabBZ] = cabinToWorld(0.85, 3.1);
      const cabAYaw = Math.atan2(elfCabBX - elfCabAX, elfCabBZ - elfCabAZ);
      const cabBYaw = Math.atan2(elfCabAX - elfCabBX, elfCabAZ - elfCabBZ);
      const elfCabAY = groundHeightAt(elfCabAX, elfCabAZ);
      const elfCabinA = createElf(sharedMats, {
        withBeard: false,
        hatGreen: true,
        hairTone: 'ginger',
        eyeTone: 'sapphire',
        coatStyle: 'berry',
      });
      elfCabinA.group.position.set(elfCabAX, elfCabAY, elfCabAZ);
      elfCabinA.group.rotation.y = cabAYaw;
      dioramaGroup.add(elfCabinA.group);
      const [cabWalkL1X, cabWalkL1Z] = cabinToWorld(-1.55, 4.45);
      const [cabWalkR1X, cabWalkR1Z] = cabinToWorld(0.65, 4.65);
      registerElf(
        elfCabinA,
        elfCabAY,
        cabAYaw,
        0.9,
        'cabin',
        'converseA',
        2.2,
        [
          [elfCabAX, elfCabAZ],
          [cabWalkL1X, cabWalkL1Z],
          [-2.8, 13.6],
          [1.6, 13.8],
        ],
        false
      );
      markSpot(elfCabAX, elfCabAZ, 2.2);

      const elfCabBY = groundHeightAt(elfCabBX, elfCabBZ);
      const elfCabinB = createElf(sharedMats, {
        withBeard: true,
        hatGreen: false,
        eyeTone: 'emerald',
        coatStyle: 'classic',
      });
      elfCabinB.group.position.set(elfCabBX, elfCabBY, elfCabBZ);
      elfCabinB.group.rotation.y = cabBYaw;
      dioramaGroup.add(elfCabinB.group);
      registerElf(
        elfCabinB,
        elfCabBY,
        cabBYaw,
        2.0,
        'cabin',
        'converseB',
        2.2,
        [
          [elfCabBX, elfCabBZ],
          [cabWalkR1X, cabWalkR1Z],
          [3.6, 11.4],
          [5.1, 8.6],
        ],
        true
      );
      markSpot(elfCabBX, elfCabBZ, 2.2);

      // === ZONE 4: WEST PINE GLADE SLEIGH & REINDEER YARD ===
      const sleighX = -13.2;
      const sleighZ = -3.6;
      const sleighRot = 0.8;
      const sleighFwdX = Math.sin(sleighRot);
      const sleighFwdZ = Math.cos(sleighRot);
      const sleighRightX = Math.cos(sleighRot);
      const sleighRightZ = -Math.sin(sleighRot);

      const sleighY = groundHeightAt(sleighX, sleighZ) - 0.02;
      const sleigh = createSantaSleigh(sharedMats);
      sleigh.position.set(sleighX, sleighY, sleighZ);
      sleigh.rotation.y = sleighRot;
      dioramaGroup.add(sleigh);
      markSpot(sleighX, sleighZ, 3.6, 0.95);

      const sleighGift1 = createGiftBox(sharedMats, 0x0e6b35, 0xd4af37, 0.44);
      sleighGift1.position.set(sleighX - 0.1, sleighY + 0.43, sleighZ - 0.1);
      sleighGift1.rotation.y = 0.4;
      dioramaGroup.add(sleighGift1);

      const sleighGift2 = createGiftBox(sharedMats, 0x1d4ed8, 0xef4444, 0.36);
      sleighGift2.position.set(sleighX + 0.22, sleighY + 0.43, sleighZ + 0.12);
      sleighGift2.rotation.y = 1.1;
      dioramaGroup.add(sleighGift2);

      // Gift Wagon feeding gifts directly into the Sleigh
      const wagonX = -15.0;
      const wagonZ = -4.75;
      const wagonY = groundHeightAt(wagonX, wagonZ) - 0.02;
      const wagon = createGiftWagon(sharedMats);
      wagon.position.set(wagonX, wagonY, wagonZ);
      wagon.rotation.y = 0.76;
      dioramaGroup.add(wagon);
      markSpot(wagonX, wagonZ, 3.2, 0.85);

      const wagonGift1 = createGiftBox(sharedMats, 0x0e6b35, 0xd4af37, 0.42);
      wagonGift1.position.set(wagonX - 0.14, wagonY + 0.39, wagonZ - 0.12);
      wagonGift1.rotation.y = 0.25;
      dioramaGroup.add(wagonGift1);

      const wagonGift2 = createGiftBox(sharedMats, 0x1d4ed8, 0xd4af37, 0.36);
      wagonGift2.position.set(wagonX + 0.16, wagonY + 0.39, wagonZ + 0.14);
      wagonGift2.rotation.y = -0.4;
      dioramaGroup.add(wagonGift2);

      // Reindeer Hitching & Feeding Rail directly ahead of Santa's Sleigh
      const hitchX = sleighX + sleighFwdX * 3.85;
      const hitchZ = sleighZ + sleighFwdZ * 3.85;
      const hitchStation = createReindeerHitchStation(sharedMats);
      hitchStation.group.position.set(hitchX, groundHeightAt(hitchX, hitchZ) - 0.02, hitchZ);
      hitchStation.group.rotation.y = sleighRot;
      dioramaGroup.add(hitchStation.group);
      markSpot(hitchX, hitchZ, 3.0, 0.92);

      const teamCenterX = sleighX + sleighFwdX * 2.55;
      const teamCenterZ = sleighZ + sleighFwdZ * 2.55;
      const rudolphX = teamCenterX + sleighRightX * 0.54;
      const rudolphZ = teamCenterZ + sleighRightZ * 0.54;
      const dasherX = teamCenterX - sleighRightX * 0.54;
      const dasherZ = teamCenterZ - sleighRightZ * 0.54;

      // Two Sleigh Crew Elves: Loader between Wagon & Sleigh + Reindeer Handler beside Rudolph
      const loaderX = -13.95;
      const loaderZ = -4.15;
      const loaderY = groundHeightAt(loaderX, loaderZ);
      const elfSleighLoader = createElf(sharedMats, {
        withBeard: false,
        hatGreen: false,
        hairTone: 'chestnut',
        eyeTone: 'hazel',
        coatStyle: 'berry',
      });
      elfSleighLoader.group.position.set(loaderX, loaderY, loaderZ);
      elfSleighLoader.group.rotation.y = 0.92;
      dioramaGroup.add(elfSleighLoader.group);
      registerElf(
        elfSleighLoader,
        loaderY,
        0.92,
        0.7,
        'ground',
        'converseA',
        4.1,
        [
          [loaderX, loaderZ],
          [-13.4, -5.5],
          [-11.6, -4.9],
          [-11.8, -2.9],
        ],
        false
      );
      markSpot(loaderX, loaderZ, 2.6);

      const tenderX = -10.35;
      const tenderZ = -2.75;
      const tenderY = groundHeightAt(tenderX, tenderZ);
      const tenderYaw = Math.atan2(rudolphX - tenderX, rudolphZ - tenderZ);
      const elfReindeerTender = createElf(sharedMats, {
        withBeard: false,
        hatGreen: true,
        hairTone: 'blonde',
        eyeTone: 'emerald',
        coatStyle: 'classic',
      });
      elfReindeerTender.group.position.set(tenderX, tenderY, tenderZ);
      elfReindeerTender.group.rotation.y = tenderYaw;
      dioramaGroup.add(elfReindeerTender.group);
      registerElf(
        elfReindeerTender,
        tenderY,
        tenderYaw,
        2.3,
        'ground',
        'tendReindeer',
        4.1,
        [
          [tenderX, tenderZ],
          [-9.1, -1.2],
          [-6.9, 0.2],
          [-9.6, 1.5],
        ],
        true
      );
      markSpot(tenderX, tenderZ, 2.6);

      // === ZONE 5: EAST WOODLAND HEARTH & CAMPFIRE CLEARING ===
      const fireX = 13.2;
      const fireZ = -6.4;
      const fireY = groundHeightAt(fireX, fireZ) - 0.03;
      const brazier = createCampfireBrazier(sharedMats, !isSoftwareGl);
      brazier.position.set(fireX, fireY, fireZ);
      dioramaGroup.add(brazier);
      markSpot(fireX, fireZ, 3.6, 1.05);

      // Two Elves facing each other across the warm fire (Storyteller Elder + Listening Friend)
      const elfFireElderX = 14.08;
      const elfFireElderZ = -6.95;
      const elfFireListenX = 12.32;
      const elfFireListenZ = -6.65;
      const fireElderYaw = Math.atan2(elfFireListenX - elfFireElderX, elfFireListenZ - elfFireElderZ);
      const fireListenYaw = Math.atan2(elfFireElderX - elfFireListenX, elfFireElderZ - elfFireListenZ);
      const elfFireElderY = groundHeightAt(elfFireElderX, elfFireElderZ);
      const elfFire = createElf(sharedMats, {
        withBeard: true,
        hatGreen: false,
        eyeTone: 'hazel',
        coatStyle: 'classic',
      });
      elfFire.group.position.set(elfFireElderX, elfFireElderY, elfFireElderZ);
      elfFire.group.rotation.y = fireElderYaw;
      dioramaGroup.add(elfFire.group);
      registerElf(
        elfFire,
        elfFireElderY,
        fireElderYaw,
        1.7,
        'fire',
        'fireStory',
        1.2,
        [
          [elfFireElderX, elfFireElderZ],
          [14.2, -5.45],
          [12.7, -5.0],
          [13.6, -7.8],
        ],
        false
      );
      markSpot(elfFireElderX, elfFireElderZ, 2.6);

      const elfFireListenY = groundHeightAt(elfFireListenX, elfFireListenZ);
      const elfFireListen = createElf(sharedMats, {
        withBeard: false,
        hatGreen: true,
        hairTone: 'ginger',
        eyeTone: 'sapphire',
        coatStyle: 'berry',
      });
      elfFireListen.group.position.set(elfFireListenX, elfFireListenY, elfFireListenZ);
      elfFireListen.group.rotation.y = fireListenYaw;
      dioramaGroup.add(elfFireListen.group);
      registerElf(
        elfFireListen,
        elfFireListenY,
        fireListenYaw,
        2.9,
        'fire',
        'fireListen',
        1.2,
        [
          [elfFireListenX, elfFireListenZ],
          [11.3, -4.8],
          [9.2, -3.5],
          [11.4, -7.7],
        ],
        true
      );
      markSpot(elfFireListenX, elfFireListenZ, 2.6);

      // Hearth Storytelling Bench & Snowman among the East pines
      const benchFire = createFestiveBench(sharedMats);
      benchFire.position.set(14.8, groundHeightAt(14.8, -5.2) - 0.02, -5.2);
      benchFire.rotation.y = -2.08;
      dioramaGroup.add(benchFire);
      markSpot(14.8, -5.2, 2.8, 0.72);

      const snowmanHearth = createSnowman(sharedMats);
      snowmanHearth.position.set(15.5, groundHeightAt(15.5, -7.45), -7.45);
      snowmanHearth.rotation.y = -2.1;
      dioramaGroup.add(snowmanHearth);
      animatedActors.push({
        group: snowmanHearth,
        baseY: groundHeightAt(15.5, -7.45),
        phase: 1.4,
        kind: 'snowman',
      });
      markSpot(15.5, -7.45, 2.6, 0.52);

      // === ZONE 5B: DEEP NORTH-WEST & NORTH-EAST FOREST GLADES (AMONG THE TREES) ===
      // NW Forest Nook: Cozy Bench, Snowman & Gift nestled in a quiet pine clearing
      const benchNW = createFestiveBench(sharedMats);
      const benchNWY = groundHeightAt(-13.2, -14.6) - 0.02;
      benchNW.position.set(-13.2, benchNWY, -14.6);
      benchNW.rotation.y = 0.72;
      dioramaGroup.add(benchNW);
      markSpot(-13.2, -14.6, 3.0, 0.72);

      const giftNW = createGiftBox(sharedMats, 0xb91c1c, 0xd4af37, 0.34);
      giftNW.position.set(-12.3, groundHeightAt(-12.3, -15.1), -15.1);
      giftNW.rotation.y = 0.48;
      dioramaGroup.add(giftNW);

      const snowmanNW = createSnowman(sharedMats);
      snowmanNW.position.set(-14.6, groundHeightAt(-14.6, -13.1), -13.1);
      snowmanNW.rotation.y = 0.85;
      dioramaGroup.add(snowmanNW);
      animatedActors.push({
        group: snowmanNW,
        baseY: groundHeightAt(-14.6, -13.1),
        phase: 2.7,
        kind: 'snowman',
      });
      markSpot(-14.6, -13.1, 2.8, 0.52);

      // NE Forest Nook: Woodland Stump + Cheerful Elf & Gifts tucked among the North-East pines
      const stumpNEX = 10.6;
      const stumpNEZ = -16.8;
      const stumpNEY = groundHeightAt(stumpNEX, stumpNEZ);
      const stumpNE = createStump(sharedMats);
      stumpNE.position.set(stumpNEX, stumpNEY, stumpNEZ);
      stumpNE.rotation.y = -0.55;
      dioramaGroup.add(stumpNE);
      markSpot(stumpNEX, stumpNEZ, 3.0, 0.52);

      const elfWoodland = createElf(sharedMats, {
        withBeard: false,
        hatGreen: false,
        hairTone: 'ginger',
        eyeTone: 'emerald',
        coatStyle: 'classic',
        wavePose: true,
      });
      elfWoodland.group.position.set(stumpNEX, stumpNEY + 0.68, stumpNEZ);
      elfWoodland.group.rotation.y = -0.42;
      dioramaGroup.add(elfWoodland.group);
      registerElf(elfWoodland, stumpNEY + 0.68, -0.42, 3.1, 'stump');

      const giftNE1 = createGiftBox(sharedMats, 0x0e6b35, 0xd4af37, 0.42);
      giftNE1.position.set(11.4, groundHeightAt(11.4, -16.3), -16.3);
      giftNE1.rotation.y = -0.35;
      dioramaGroup.add(giftNE1);

      const giftNE2 = createGiftBox(sharedMats, 0x1d4ed8, 0xef4444, 0.34);
      giftNE2.position.set(9.9, groundHeightAt(9.9, -17.3), -17.3);
      giftNE2.rotation.y = 0.55;
      dioramaGroup.add(giftNE2);

      // === ZONE 6: SPREAD-OUT STREET LAMPS & CANDY CANES ACROSS PROMENADE & WOODLAND ===
      const [cabLampLX, cabLampLZ] = cabinToWorld(-2.05, 4.65);
      const [cabLampRX, cabLampRZ] = cabinToWorld(2.05, 4.65);
      const lampSpecs: Array<[number, number, boolean]> = [
        [-4.4, 12.6, false],                         // Avenue Arrival Pair Left (well clear of spawn)
        [4.0, 12.6, false],                          // Avenue Arrival Pair Right
        [-5.4, 4.6, false],                          // Wide Plaza Pair Left
        [5.4, 4.6, false],                           // Wide Plaza Pair Right
        [cabLampLX, cabLampLZ, false],               // Cabin Garden Gate Pair Left
        [cabLampRX, cabLampRZ, false],               // Cabin Garden Gate Pair Right
        [-12.2, 0.35, false],                        // West Sleigh & Reindeer Glade Anchor
        [11.8, -4.2, false],                         // East Campfire Hearth Glade Anchor
        [-13.2, 12.8, !isLow && !isSoftwareGl],      // SW Pine Glade Lamp
        [14.2, 11.2, !isLow && !isSoftwareGl],       // SE Pine Glade Lamp
        [-14.4, -15.4, !isLow && !isSoftwareGl],     // NW Deep Forest Nook Lamp
        [11.9, -17.6, false],                        // NE Deep Forest Nook Lamp
      ];
      for (const [lx, lz, hasLight] of lampSpecs) {
        const lamp = createStreetLamp(sharedMats, hasLight);
        lamp.position.set(lx, groundHeightAt(lx, lz), lz);
        dioramaGroup.add(lamp);
        markSpot(lx, lz, 2.4, 0.26);
      }

      // === CANDY CANES FRAMING TRAILS, CABIN GATE & FOREST GLADES (NOT CROWDING SPAWN) ===
      const canePositions: Array<[number, number, number, number, number]> = [
        [-2.55, 16.0, 0.25, 0.05, 0.09],   // Cabin Gate Trail Left
        [0.65, 16.1, -0.25, 0.05, -0.09],  // Cabin Gate Trail Right
        [-5.8, 2.2, 0.55, 0.05, 0.09],     // West Sleigh Trail Entrance
        [5.6, -0.4, -0.45, 0.05, -0.09],   // East Hearth Trail Entrance
        [-11.2, 1.1, 0.68, 0.06, 0.08],    // Deep West Sleigh Glade
        [10.8, -3.9, -0.58, 0.05, -0.08],  // Deep East Hearth Glade
        [9.6, -15.9, -0.42, 0.05, -0.07],  // NE Forest Nook
      ];
      for (const [cx, cz, ry, rx, rz] of canePositions) {
        const cane = createCandyCane(sharedMats);
        cane.position.set(cx, groundHeightAt(cx, cz) - 0.02, cz);
        cane.rotation.set(rx, ry, rz);
        dioramaGroup.add(cane);
        markSpot(cx, cz, 1.8);
      }

      // === 4 INTEGRATED REINDEER (2 HITCHED AT SLEIGH TEAM + 2 PATROLLING SCENIC TRAILS) ===
      const registerReindeer = (
        deer: ReturnType<typeof createReindeer>,
        startPos: [number, number],
        rotY: number,
        phase: number,
        waypoints: Array<[number, number]>,
        initialState: 'idle' | 'walk',
        initialTimer: number,
        idleMode: 'look' | 'graze' | 'shake',
        sprintWaypoints?: Array<[number, number]>
      ) => {
        const y = groundHeightAt(startPos[0], startPos[1]);
        deer.group.position.set(startPos[0], y, startPos[1]);
        deer.group.rotation.y = rotY;
        dioramaGroup.add(deer.group);
        for (const [wx, wz] of waypoints) {
          markSpot(wx, wz, 2.5);
        }
        if (sprintWaypoints) {
          for (const [sx, sz] of sprintWaypoints) {
            markSpot(sx, sz, 2.3);
          }
        }

        const actor: AnimatedActor = {
          group: deer.group,
          bodyGroup: deer.bodyGroup,
          neckGroup: deer.neckGroup,
          headGroup: deer.headGroup,
          tailGroup: deer.tailGroup,
          leftEar: deer.leftEar,
          rightEar: deer.rightEar,
          legs: deer.legs,
          baseY: y,
          baseRotY: rotY,
          phase,
          kind: 'reindeer',
          wanderWaypoints: waypoints,
          sprintWaypoints,
          wanderIndex: initialState === 'walk' ? 1 % waypoints.length : 0,
          wanderState: initialState,
          wanderTimer: initialTimer,
          walkSpeed: initialState === 'walk' ? 0.85 : 0,
          gaitPhase: phase,
          idleMode,
          extraBounce: 0,
          deerSprintTimer: 0,
          deerStartleTimer: 0,
          deerSprintBlend: 0,
          deerBankAngle: 0,
          deerJingleCooldown: 0,
        };
        animatedActors.push(actor);
        reindeerActors.push(actor);
        reindeerGroupToActor.set(deer.group, actor);
      };

      // Reindeer team positions (teamCenter/rudolph/dasher already computed above in Zone 4)

      // 1. Rudolph (Lead Right Sleigh Team beside the Reindeer Handler Elf & Hitching Post)
      registerReindeer(
        createReindeer(sharedMats, {
          isRudolph: true,
          antlerVariant: 'majestic',
          harnessColor: 'crimson',
          coatTone: 'chestnut',
          hasSaddleBlanket: true,
        }),
        [rudolphX, rudolphZ],
        sleighRot,
        0.6,
        [[rudolphX, rudolphZ]],
        'idle',
        4.2,
        'look',
        [
          [rudolphX, rudolphZ],
          [-8.0, -1.5],
          [-7.8, -5.4],
          [-11.2, -8.8],
          [-16.2, -8.2],
          [-17.6, -3.6],
          [-14.8, 1.4],
          [-9.8, 1.6],
          [-8.0, -1.5],
        ]
      );

      // 2. Dasher (Lead Left Sleigh Team grazing at the carrot & hay trough)
      registerReindeer(
        createReindeer(sharedMats, {
          isRudolph: false,
          antlerVariant: 'graceful',
          harnessColor: 'emerald',
          coatTone: 'caribou',
          hasSaddleBlanket: true,
        }),
        [dasherX, dasherZ],
        sleighRot,
        2.1,
        [[dasherX, dasherZ]],
        'idle',
        3.4,
        'graze',
        [
          [dasherX, dasherZ],
          [-14.4, -0.4],
          [-17.4, -2.6],
          [-17.0, -7.2],
          [-12.4, -8.8],
          [-8.4, -6.2],
          [-8.6, 1.0],
          [-13.4, 2.2],
          [-14.4, -0.4],
        ]
      );

      // 3. Comet (Scenic Cabin Meadow & South-East Forest Clearing Trail)
      registerReindeer(
        createReindeer(sharedMats, {
          isRudolph: false,
          antlerVariant: 'majestic',
          harnessColor: 'gold',
          coatTone: 'tawny',
          hasSaddleBlanket: true,
        }),
        [5.8, 13.8],
        -0.45,
        3.1,
        [
          [5.8, 13.8],
          [9.8, 14.8],
          [7.6, 19.6],
          [3.6, 17.4],
        ],
        'walk',
        5.2,
        'look'
      );

      // 4. Blitzen (North Clearing Meadow & Northern Pine Glades)
      registerReindeer(
        createReindeer(sharedMats, {
          isRudolph: false,
          antlerVariant: 'graceful',
          harnessColor: 'crimson',
          coatTone: 'chestnut',
          hasSaddleBlanket: true,
        }),
        [2.4, -13.6],
        1.95,
        1.8,
        [
          [2.4, -13.6],
          [8.2, -13.4],
          [5.8, -18.8],
          [-3.8, -15.4],
        ],
        'idle',
        2.4,
        'shake'
      );

      // === RUSTIC SNOW-TOPPED FENCES: CONNECTED CABIN FRONT YARD & NORTH CLEARING BORDER ===
      const placeFenceSegment = (fx: number, fz: number, ry: number, clearR = 2.1, obstacleR = 0.85) => {
        const fence = createSnowFence(sharedMats);
        fence.position.set(fx, groundHeightAt(fx, fz), fz);
        fence.rotation.y = ry;
        dioramaGroup.add(fence);
        markSpot(fx, fz, clearR, obstacleR);
      };

      // 1. Workshop Cabin Front Yard Fence (joined corner-to-corner with 3.2m central garden gate)
      const cabinYardSegments: Array<[number, number, number]> = [
        [-2.7, 4.2, cabinRot],                 // Left Wing inner
        [-4.9, 4.2, cabinRot],                 // Left Wing outer
        [-6.0, 3.1, cabinRot + Math.PI / 2],   // Left Side return
        [2.7, 4.2, cabinRot],                  // Right Wing inner
        [4.9, 4.2, cabinRot],                  // Right Wing outer
        [6.0, 3.1, cabinRot - Math.PI / 2],    // Right Side return
      ];
      for (const [lx, lz, ry] of cabinYardSegments) {
        const [wx, wz] = cabinToWorld(lx, lz);
        placeFenceSegment(wx, wz, ry, 2.2, 0.88);
      }

      // 2. North Village Clearing Border Fence (4 seamlessly chained segments behind the wheel)
      const northFenceAngles = [0.14, 0.04, -0.04, -0.14];
      let nfCursorX = -4.38;
      let nfCursorZ = -10.22;
      for (const ry of northFenceAngles) {
        const dx = 2.2 * Math.cos(ry);
        const dz = -2.2 * Math.sin(ry);
        placeFenceSegment(nfCursorX + dx * 0.5, nfCursorZ + dz * 0.5, ry, 2.1, 0.88);
        nfCursorX += dx;
        nfCursorZ += dz;
      }

      // === QUIET WOODLAND WILDLIFE & NATURAL FOREST VIGNETTES ===
      const stumpOwlX = 15.0;
      const stumpOwlZ = 3.8;
      const stumpOwlY = groundHeightAt(stumpOwlX, stumpOwlZ);
      const stumpOwl = createStump(sharedMats);
      stumpOwl.position.set(stumpOwlX, stumpOwlY, stumpOwlZ);
      stumpOwl.rotation.y = -0.65;
      dioramaGroup.add(stumpOwl);
      markSpot(stumpOwlX, stumpOwlZ, 2.8, 0.52);

      const foxSpecs: Array<{
        waypoints: Array<[number, number]>;
        phase: number;
        startWalk: boolean;
      }> = [
        // 1. South-West Pine Edge -> Deep SW Outer Woods (r=34.5m) -> West Woods
        {
          waypoints: [
            [-7.6, 14.6],
            [-15.8, 17.2],
            [-24.2, 22.8],
            [-29.0, 18.6],
            [-23.8, 9.8],
            [-16.4, 8.2],
          ],
          phase: 0.6,
          startWalk: true,
        },
        // 2. East Woodland Shade -> Deep East Pine Ridge (r=35m) -> South-East Glade
        {
          waypoints: [
            [11.4, 1.8],
            [19.2, 4.8],
            [27.4, 9.8],
            [34.2, 4.4],
            [26.8, -5.8],
            [17.8, -1.6],
          ],
          phase: 1.7,
          startWalk: false,
        },
        // 3. North-East Clearing -> Deep NE Pines (r=34.8m) -> North Timberline
        {
          waypoints: [
            [8.4, -10.8],
            [16.2, -17.8],
            [23.8, -24.6],
            [16.2, -30.8],
            [7.4, -24.2],
            [4.2, -16.2],
          ],
          phase: 2.9,
          startWalk: true,
        },
        // 4. West Woods -> Far West Meadow (r=34.5m) -> North-West Pines (clear of Sleigh Yard)
        {
          waypoints: [
            [-17.8, -8.4],
            [-24.2, -10.8],
            [-32.4, -12.4],
            [-33.2, -2.4],
            [-25.4, 4.2],
            [-18.4, 1.2],
          ],
          phase: 0.9,
          startWalk: true,
        },
        // 5. Rear Cabin Timberline -> Deep South Woods (r=35.2m) -> SE Woods
        {
          waypoints: [
            [9.6, 20.4],
            [16.8, 27.6],
            [10.4, 33.8],
            [-2.8, 34.4],
            [-12.6, 28.8],
            [-7.4, 18.8],
          ],
          phase: 2.1,
          startWalk: false,
        },
        // 6. North-West Deep Pines -> Far North Trail (r=35m)
        {
          waypoints: [
            [-11.8, -14.4],
            [-19.6, -21.8],
            [-14.4, -31.8],
            [-3.6, -34.2],
            [-1.8, -23.6],
            [-7.2, -17.2],
          ],
          phase: 3.4,
          startWalk: true,
        },
      ];
      for (const spec of foxSpecs) {
        const [fx, fz] = spec.waypoints[0];
        const [nx, nz] = spec.waypoints[1];
        const ry = Math.atan2(nx - fx, nz - fz);
        const fox = createArcticFox(sharedMats);
        const fy = groundHeightAt(fx, fz);
        fox.group.position.set(fx, fy, fz);
        fox.group.rotation.y = ry;
        dioramaGroup.add(fox.group);
        markSpot(fx, fz, 2.0);
        animatedActors.push({
          group: fox.group,
          bodyGroup: fox.bodyGroup,
          foxNeck: fox.neckGroup,
          headGroup: fox.headGroup,
          tailGroup: fox.tailGroup,
          leftEar: fox.leftEar,
          rightEar: fox.rightEar,
          foxLegs: fox.legs,
          baseY: fy,
          phase: spec.phase,
          kind: 'fox',
          wanderWaypoints: spec.waypoints,
          wanderIndex: 1,
          wanderState: spec.startWalk ? 'walk' : 'idle',
          wanderTimer: spec.startWalk ? 6.2 + (spec.phase % 2.4) : 2.1 + (spec.phase % 1.8),
          walkSpeed: spec.startWalk ? 1.4 : 0,
          gaitPhase: spec.phase * 2.1,
        });
      }

      const bunnySpecs: Array<{
        waypoints: Array<[number, number]>;
        phase: number;
        startWalk: boolean;
      }> = [
        // 1. South-West Promenade Edge -> Far SW Glade (r=33.8m)
        {
          waypoints: [
            [-4.6, 11.2],
            [-11.8, 16.4],
            [-20.4, 23.6],
            [-25.6, 22.0],
            [-17.2, 13.8],
            [-9.6, 9.4],
          ],
          phase: 0.3,
          startWalk: true,
        },
        // 2. South-East Pines -> Deep SE Woods (r=34.2m)
        {
          waypoints: [
            [9.2, 13.6],
            [16.6, 15.4],
            [24.6, 21.8],
            [28.4, 17.8],
            [21.4, 10.6],
            [15.8, 7.6],
          ],
          phase: 1.8,
          startWalk: false,
        },
        // 3. West Pine Glade -> Far West Pines (r=34.6m)
        {
          waypoints: [
            [-10.2, 5.8],
            [-18.4, 7.2],
            [-28.4, 9.6],
            [-33.8, 4.2],
            [-25.6, -2.6],
            [-17.2, 1.4],
          ],
          phase: 2.3,
          startWalk: true,
        },
        // 4. Far East Pines -> Deep East Woodland (r=34.8m)
        {
          waypoints: [
            [16.8, -1.8],
            [22.6, -6.8],
            [31.8, -11.4],
            [34.0, -3.2],
            [26.2, 3.6],
            [18.6, 0.4],
          ],
          phase: 3.2,
          startWalk: true,
        },
        // 5. North-West Pines -> Deep NW Timberline (r=34.4m)
        {
          waypoints: [
            [-6.6, -12.6],
            [-12.8, -19.8],
            [-21.2, -26.8],
            [-24.8, -20.2],
            [-18.2, -13.4],
            [-10.8, -10.4],
          ],
          phase: 1.1,
          startWalk: false,
        },
        // 6. North-East Clearing -> Far North Pines (r=34.2m)
        {
          waypoints: [
            [6.4, -13.4],
            [11.4, -20.8],
            [14.8, -30.6],
            [6.2, -33.4],
            [2.4, -25.2],
            [3.2, -17.2],
          ],
          phase: 2.7,
          startWalk: true,
        },
        // 7. Rear Cabin South Pines -> Deep South Ridge (r=34.6m)
        {
          waypoints: [
            [7.4, 21.8],
            [13.6, 29.2],
            [5.8, 34.0],
            [-6.4, 33.6],
            [-11.8, 25.4],
            [-6.8, 17.8],
          ],
          phase: 0.9,
          startWalk: false,
        },
      ];
      for (const spec of bunnySpecs) {
        const [bx, bz] = spec.waypoints[0];
        const [nx, nz] = spec.waypoints[1];
        const ry = Math.atan2(nx - bx, nz - bz);
        const bunny = createSnowBunny(sharedMats);
        const by = groundHeightAt(bx, bz);
        bunny.group.position.set(bx, by, bz);
        bunny.group.rotation.y = ry;
        dioramaGroup.add(bunny.group);
        markSpot(bx, bz, 2.0);
        animatedActors.push({
          group: bunny.group,
          bodyGroup: bunny.bodyGroup,
          headGroup: bunny.headGroup,
          tailGroup: bunny.tailGroup,
          leftEar: bunny.leftEar,
          rightEar: bunny.rightEar,
          noseGroup: bunny.noseGroup,
          frontPaws: bunny.frontPaws,
          bunnyFrontLegs: bunny.frontLegs,
          bunnyHindLegs: bunny.hindLegs,
          baseY: by,
          phase: spec.phase,
          kind: 'bunny',
          wanderWaypoints: spec.waypoints,
          wanderIndex: 1,
          wanderState: spec.startWalk ? 'walk' : 'idle',
          wanderTimer: spec.startWalk ? 4.8 + (spec.phase % 2.2) : 1.9 + (spec.phase % 1.9),
          walkSpeed: spec.startWalk ? 1.1 : 0,
          gaitPhase: spec.phase * 1.9,
        });
      }

      const [cabinGateRX, cabinGateRZ] = cabinToWorld(1.6, 4.2);
      const [cabinGateLX, cabinGateLZ] = cabinToWorld(-1.6, 4.2);
      const owlPerches: Array<{ x: number; y: number; z: number; rotY: number }> = [
        { x: signX, y: groundHeightAt(signX, signZ) + 2.94, z: signZ, rotY: 0.62 },
        { x: stumpOwlX, y: stumpOwlY + 0.68, z: stumpOwlZ, rotY: -0.85 },
        { x: cabinGateRX, y: groundHeightAt(cabinGateRX, cabinGateRZ) + 0.99, z: cabinGateRZ, rotY: -2.55 },
        { x: cabinX, y: cabinY - 0.04 + cabin.ridgeY, z: cabinZ, rotY: 0.5 },
        { x: cabinGateLX, y: groundHeightAt(cabinGateLX, cabinGateLZ) + 0.99, z: cabinGateLZ, rotY: 2.55 },
        { x: -5.4, y: groundHeightAt(-5.4, 4.6) + 3.98, z: 4.6, rotY: 0.45 },
        { x: 5.4, y: groundHeightAt(5.4, 4.6) + 3.98, z: 4.6, rotY: -0.45 },
        { x: -4.4, y: groundHeightAt(-4.4, 12.6) + 3.98, z: 12.6, rotY: 0.35 },
        { x: 4.0, y: groundHeightAt(4.0, 12.6) + 3.98, z: 12.6, rotY: -0.35 },
        { x: -12.2, y: groundHeightAt(-12.2, 0.35) + 3.98, z: 0.35, rotY: 0.95 },
        { x: 11.8, y: groundHeightAt(11.8, -4.2) + 3.98, z: -4.2, rotY: -1.1 },
        { x: -13.2, y: groundHeightAt(-13.2, 12.8) + 3.98, z: 12.8, rotY: 0.65 },
        { x: 14.2, y: groundHeightAt(14.2, 11.2) + 3.98, z: 11.2, rotY: -0.75 },
        { x: -14.4, y: groundHeightAt(-14.4, -15.4) + 3.98, z: -15.4, rotY: 0.72 },
        { x: 11.9, y: groundHeightAt(11.9, -17.6) + 3.98, z: -17.6, rotY: -0.58 },
      ];
      const owlActors: AnimatedActor[] = [];
      const owlGroupToActor = new Map<THREE.Object3D, AnimatedActor>();
      const initialOwlSlots: Array<[number, number]> = [
        [0, 0.2],
        [1, 1.6],
        [11, 2.2],
        [13, 2.8],
      ];
      for (const [perchIdx, phase] of initialOwlSlots) {
        const perch = owlPerches[perchIdx];
        const owl = createSnowOwl(sharedMats);
        elfDisposables.push(...owl.disposables);
        owl.group.position.set(perch.x, perch.y, perch.z);
        owl.group.rotation.y = perch.rotY;
        dioramaGroup.add(owl.group);
        const actor: AnimatedActor = {
          group: owl.group,
          bodyGroup: owl.bodyGroup,
          headGroup: owl.headGroup,
          leftWing: owl.leftWing,
          rightWing: owl.rightWing,
          owlWingOuterL: owl.leftWingOuter,
          owlWingOuterR: owl.rightWingOuter,
          tailGroup: owl.tailGroup,
          owlLegsGroup: owl.legsGroup,
          leftEyelid: owl.leftEyelid,
          rightEyelid: owl.rightEyelid,
          leftEar: owl.leftEar,
          rightEar: owl.rightEar,
          baseY: perch.y,
          baseRotY: perch.rotY,
          phase,
          kind: 'owl',
          owlPerchIndex: perchIdx,
          owlAlertTimer: 0,
          owlWingFold: 0,
          owlFlight: null,
        };
        animatedActors.push(actor);
        owlActors.push(actor);
        owlGroupToActor.set(owl.group, actor);
      }

      // Spatial 3D proximity creature audio helpers (distance-attenuated & stereo-panned to camera)
      const _audioFwd = new THREE.Vector3();
      const actorSoundTimers = animatedActors.map(
        (_, idx) => 0.4 + ((idx * 0.73 + Math.random() * 1.4) % 2.8)
      );

      const computeSpatialPointAudio = (
        px: number,
        py: number,
        pz: number,
        refDist: number,
        maxDist: number
      ): { pan: number; vol: number } | null => {
        camera.getWorldDirection(_audioFwd);
        let rx = -_audioFwd.z;
        let rz = _audioFwd.x;
        const rLen = Math.hypot(rx, rz);
        if (rLen > 0.001) {
          rx /= rLen;
          rz /= rLen;
        } else {
          rx = 1;
          rz = 0;
        }
        const dx = px - camera.position.x;
        const dy = py - camera.position.y;
        const dz = pz - camera.position.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist >= maxDist) return null;
        const norm = THREE.MathUtils.clamp(1 - (dist - refDist) / (maxDist - refDist), 0, 1);
        const vol = norm * norm;
        if (vol <= 0.015) return null;
        const pan = THREE.MathUtils.clamp((dx * rx + dz * rz) / Math.max(dist, 0.45), -0.92, 0.92);
        return { pan, vol };
      };

      const computeSpatialActorAudio = (
        actor: AnimatedActor,
        refDist: number,
        maxDist: number
      ): { pan: number; vol: number } | null =>
        computeSpatialPointAudio(
          actor.group.position.x,
          actor.group.position.y + 0.55,
          actor.group.position.z,
          refDist,
          maxDist
        );

      const triggerActorSoundNow = (
        actor: AnimatedActor,
        isReaction = false,
        isFestive = false
      ) => {
        if (!roletaAudio.isReady()) return;
        if (actor.kind === 'elf') {
          const sp = computeSpatialActorAudio(actor, 1.8, 8.2);
          if (!sp) return;
          const pitchMul = 0.86 + ((Math.abs(actor.phase) * 1.37) % 1) * 0.32;
          const isSocial =
            (actor.elfInteractTimer ?? 0) > 0 ||
            actor.elfSceneRole === 'converseA' ||
            actor.elfSceneRole === 'converseB' ||
            actor.elfSceneRole === 'fireStory' ||
            actor.elfSceneRole === 'fireListen';
          const mood: 'whisper' | 'mumble' | 'chuckle' | 'startle' = isReaction
            ? 'startle'
            : isFestive
              ? 'chuckle'
              : isSocial
                ? Math.random() < 0.48
                  ? 'whisper'
                  : Math.random() < 0.82
                    ? 'mumble'
                    : 'chuckle'
                : Math.random() < 0.45
                  ? 'whisper'
                  : 'mumble';
          roletaAudio.playElfMurmur(sp.pan, sp.vol, pitchMul, mood);
        } else if (actor.kind === 'reindeer') {
          const sp = computeSpatialActorAudio(actor, 2.1, 11.0);
          if (!sp) return;
          if (isReaction) {
            roletaAudio.playReindeerSound(sp.pan, sp.vol, 'snort');
            roletaAudio.playReindeerSound(sp.pan, sp.vol, 'jingle');
            return;
          }
          const variant =
            actor.wanderState === 'walk'
              ? Math.random() < 0.65
                ? 'jingle'
                : 'snort'
              : actor.idleMode === 'shake'
                ? 'jingle'
                : Math.random() < 0.6
                  ? 'snort'
                  : 'grunt';
          roletaAudio.playReindeerSound(sp.pan, sp.vol, variant);
        } else if (actor.kind === 'fox') {
          const sp = computeSpatialActorAudio(actor, 1.9, 9.5);
          if (!sp) return;
          const variant = isReaction || Math.random() < 0.55 ? 'yip' : 'chirp';
          roletaAudio.playFoxSound(sp.pan, sp.vol, variant);
        } else if (actor.kind === 'bunny') {
          const sp = computeSpatialActorAudio(actor, 1.4, 6.8);
          if (!sp) return;
          const variant = isReaction
            ? 'squeak'
            : actor.wanderState === 'walk'
              ? Math.random() < 0.62
                ? 'hop'
                : 'squeak'
              : Math.random() < 0.52
                ? 'sniff'
                : 'squeak';
          roletaAudio.playBunnySound(sp.pan, sp.vol, variant);
        } else if (actor.kind === 'owl') {
          const sp = computeSpatialActorAudio(actor, 2.4, 13.0);
          if (!sp) return;
          const variant = isReaction
            ? 'hoot'
            : actor.owlFlight
              ? Math.random() < 0.72
                ? 'flap'
                : 'hoot'
              : 'hoot';
          roletaAudio.playOwlSound(sp.pan, sp.vol, variant);
        }
      };

      let owlRelocateCursor = 0;
      let owlAutoHopTimer = 17.5;
      let hearthCrackleTimer = 0.8;
      let wheelSparkleTimer = 4.2;
      const launchOwlFlight = (
        owl: AnimatedActor,
        targetPerchIdx: number,
        delay = 0.14,
        bankSide = 1,
        extraArc = 0
      ) => {
        const target = owlPerches[targetPerchIdx];
        const fromX = owl.group.position.x;
        const fromY = owl.group.position.y;
        const fromZ = owl.group.position.z;
        const dx = target.x - fromX;
        const dz = target.z - fromZ;
        const flatDist = Math.max(0.4, Math.hypot(dx, dz));
        const fwdX = dx / flatDist;
        const fwdZ = dz / flatDist;
        const perpX = -fwdZ;
        const perpZ = fwdX;
        const arcH = Math.min(3.4, 1.55 + flatDist * 0.14) + extraArc;
        const curveSway = bankSide * Math.min(1.05, flatDist * 0.09);

        const c1x = fromX + fwdX * flatDist * 0.28 + perpX * curveSway;
        const c1y = Math.max(fromY, target.y) + arcH * 1.05;
        const c1z = fromZ + fwdZ * flatDist * 0.28 + perpZ * curveSway;

        const approachDist = Math.min(2.4, flatDist * 0.28);
        const c2x = target.x - fwdX * approachDist + perpX * curveSway * 0.45;
        const c2y = target.y + Math.max(0.85, arcH * 0.58);
        const c2z = target.z - fwdZ * approachDist + perpZ * curveSway * 0.45;

        owl.owlPerchIndex = targetPerchIdx;
        owl.owlFlight = {
          fromX,
          fromY,
          fromZ,
          fromRotY: owl.group.rotation.y,
          c1x,
          c1y,
          c1z,
          c2x,
          c2y,
          c2z,
          toX: target.x,
          toY: target.y,
          toZ: target.z,
          toRotY: target.rotY,
          t: 0,
          duration: THREE.MathUtils.clamp(flatDist / 5.4, 1.45, 2.55),
          delay,
          bankSide,
          startFlap: 0.18,
        };
      };

      const triggerOwlRelocateFlight = (hitOwl: AnimatedActor) => {
        hitOwl.extraBounce = 0.85;
        hitOwl.owlAlertTimer = 0.9;
        roletaAudio.unlock();
        triggerActorSoundNow(hitOwl, true);
        if (hitOwl.owlFlight) return;

        const freeIndices: number[] = [];
        for (let pIdx = 0; pIdx < owlPerches.length; pIdx++) {
          if (!owlActors.some((o) => o.owlPerchIndex === pIdx)) {
            freeIndices.push(pIdx);
          }
        }
        if (freeIndices.length === 0) return;

        const fromX = hitOwl.group.position.x;
        const fromZ = hitOwl.group.position.z;
        freeIndices.sort((a, b) => {
          const da = Math.hypot(owlPerches[a].x - fromX, owlPerches[a].z - fromZ);
          const db = Math.hypot(owlPerches[b].x - fromX, owlPerches[b].z - fromZ);
          return Math.abs(da - 7.5) - Math.abs(db - 7.5);
        });
        const poolCount = Math.min(freeIndices.length, 3);
        const targetIdx = freeIndices[owlRelocateCursor % poolCount];
        owlRelocateCursor++;
        const target = owlPerches[targetIdx];
        const bankSide = target.x - fromX >= 0 ? 1 : -1;
        launchOwlFlight(hitOwl, targetIdx, 0.14, bankSide, 0);
      };

      const triggerReindeerGallop = (deer: AnimatedActor) => {
        deer.extraBounce = 1.0;
        deer.deerStartleTimer = 0.26;
        deer.deerSprintTimer = 4.8;
        deer.deerJingleCooldown = 0.36;
        roletaAudio.unlock();
        triggerActorSoundNow(deer, true);
        const activePath =
          deer.sprintWaypoints && deer.sprintWaypoints.length > 1
            ? deer.sprintWaypoints
            : deer.wanderWaypoints;
        if (activePath && activePath.length > 1) {
          deer.wanderState = 'walk';
          if (deer.sprintWaypoints && deer.sprintWaypoints.length > 1) {
            if ((deer.wanderIndex ?? 0) === 0) {
              deer.wanderIndex = 1;
            }
          } else {
            deer.wanderIndex = ((deer.wanderIndex ?? 0) + 1) % activePath.length;
          }
          deer.wanderTimer = 9.0;
        }
      };

      // --- Dense Yet Breathable 360-Degree Pine Forest (5 Instanced Rings out to Horizon) ---
      const pineArchetypes = [
        createPineArchetype(11),
        createPineArchetype(29),
        createPineArchetype(47),
      ];

      const ringSpecs: Array<{
        count: number;
        angOffset: number;
        baseR: number;
        rStep: number;
        rJitter: number;
        baseScale: number;
        castShadow: boolean;
        allowDecoration: 'all' | 'fairy' | 'none';
      }> = [
        // Ring 0: Inner woodland border framing the clearing
        {
          count: isLow ? 16 : 22,
          angOffset: 0.07,
          baseR: 12.6,
          rStep: 2.2,
          rJitter: 1.1,
          baseScale: 0.88,
          castShadow: !isLow && !isSoftwareGl,
          allowDecoration: 'all',
        },
        // Ring 1: Mid snowy woods wrapping 360 deg including the rear clearing
        {
          count: isLow ? 22 : 28,
          angOffset: 0.19,
          baseR: 18.0,
          rStep: 2.5,
          rJitter: 1.3,
          baseScale: 0.98,
          castShadow: false,
          allowDecoration: 'all',
        },
        // Ring 2: Outer walkable forest behind the cabin and around the glades
        {
          count: isLow ? 26 : 34,
          angOffset: 0.31,
          baseR: 24.0,
          rStep: 2.8,
          rJitter: 1.5,
          baseScale: 1.08,
          castShadow: false,
          allowDecoration: 'fairy',
        },
        // Ring 3: Distant deep winter pines extending out across the hills
        {
          count: isLow ? 28 : 38,
          angOffset: 0.11,
          baseR: 31.4,
          rStep: 3.2,
          rJitter: 1.8,
          baseScale: 1.22,
          castShadow: false,
          allowDecoration: 'fairy',
        },
        // Ring 4: Far horizon timberline fading into atmospheric night fog
        {
          count: isLow ? 26 : 36,
          angOffset: 0.27,
          baseR: 39.8,
          rStep: 3.6,
          rJitter: 2.0,
          baseScale: 1.36,
          castShadow: false,
          allowDecoration: 'none',
        },
      ];

      // 5-Channel Vibrant Pisca-Pisca Christmas Fairy Light Materials (Strong, Varied, Twinkling!)
      const piscaChannels = [
        { color: 0xff2b4c, emissive: 0xff0033, baseInt: 5.4 }, // Channel 0: Vibrant Ruby Red
        { color: 0x22ee77, emissive: 0x00cc44, baseInt: 5.0 }, // Channel 1: Vivid Emerald Green
        { color: 0xffc822, emissive: 0xff9900, baseInt: 5.6 }, // Channel 2: Warm Brilliant Gold
        { color: 0x30d5ff, emissive: 0x0099ff, baseInt: 5.2 }, // Channel 3: Glacial Ice Blue
        { color: 0xff38d8, emissive: 0xdd00bb, baseInt: 5.2 }, // Channel 4: Sparkling Neon Magenta
      ];
      const treePiscaMats = piscaChannels.map(
        (c) =>
          new THREE.MeshStandardMaterial({
            color: c.color,
            emissive: c.emissive,
            emissiveIntensity: c.baseInt,
            roughness: 0.15,
            metalness: 0.05,
          })
      );
      const treeStarMat = sharedMats.goldStar.clone();
      treeStarMat.emissiveIntensity = 4.5;
      const treeBaubleMats = [
        new THREE.MeshStandardMaterial({
          color: 0xff1e3a,
          emissive: 0xee0028,
          emissiveIntensity: 4.2,
          roughness: 0.18,
        }),
        new THREE.MeshStandardMaterial({
          color: 0xffc21a,
          emissive: 0xff8800,
          emissiveIntensity: 4.5,
          roughness: 0.18,
        }),
        new THREE.MeshStandardMaterial({
          color: 0x1ad1ff,
          emissive: 0x0088ff,
          emissiveIntensity: 4.2,
          roughness: 0.18,
        }),
      ];
      const treeExtraMats: THREE.Material[] = [...treePiscaMats, treeStarMat, ...treeBaubleMats];

      interface TreeInstanceSpec {
        matrix: THREE.Matrix4;
        decoration: 'full' | 'fairy' | 'none';
        castShadow: boolean;
      }
      const perArchSpecs: TreeInstanceSpec[][] = [[], [], []];
      const _treeDummy = new THREE.Object3D();
      const placedTrees: Array<{ x: number; z: number }> = [];
      const treeColliders: CircleCollider[] = [];
      const MIN_TREE_PAIR_SPACING = 4.1;

      let treeGlobalIdx = 0;
      for (let ringIdx = 0; ringIdx < ringSpecs.length; ringIdx++) {
        const ring = ringSpecs[ringIdx];
        for (let idx = 0; idx < ring.count; idx++) {
          const i = treeGlobalIdx++;
          const angJitter = Math.sin(idx * 3.7 + ringIdx * 2.1) * 0.095;
          const baseAng = (idx / ring.count) * Math.PI * 2 + ring.angOffset + angJitter;

          const baseRadius =
            ring.baseR + (idx % 3) * ring.rStep + Math.sin(idx * 2.3 + ringIdx) * ring.rJitter;
          const tx = Math.cos(baseAng) * baseRadius;
          const tz = Math.sin(baseAng) * baseRadius;

          // Keep only the front arrival/orbit sightline between player & wheel clear; allow trees behind it (+Z > 15)
          if (Math.abs(tx) < 4.6 && tz > 0 && tz < 15.0) continue;
          // Keep the promenade between player arrival (0, 9) and Cabin (-1.2, 21.8) clear
          if (Math.abs(tx + 0.7) < 3.6 && tz >= 9.0 && tz <= 22.0) continue;

          // Skip if too close to any actor, prop, reindeer path, or plaza
          let overlapsSpot = false;
          for (let s = 0; s < occupiedSpots.length; s++) {
            const sp = occupiedSpots[s];
            if (Math.hypot(tx - sp.x, tz - sp.z) < sp.r) {
              overlapsSpot = true;
              break;
            }
          }
          if (overlapsSpot) continue;

          // Enforce generous minimum spacing between every pair of trees
          let tooCloseToTree = false;
          for (let t = 0; t < placedTrees.length; t++) {
            const pt = placedTrees[t];
            if (Math.hypot(tx - pt.x, tz - pt.z) < MIN_TREE_PAIR_SPACING) {
              tooCloseToTree = true;
              break;
            }
          }
          if (tooCloseToTree) continue;

          const scale = ring.baseScale + ((i * 37) % 10) * 0.044;
          placedTrees.push({ x: tx, z: tz });
          treeColliders.push({ x: tx, z: tz, r: 0.45 * scale });

          const decoration: 'full' | 'fairy' | 'none' =
            ring.allowDecoration === 'none'
              ? 'none'
              : ring.allowDecoration === 'fairy'
                ? i % 2 === 0
                  ? 'fairy'
                  : 'none'
                : ringIdx === 0
                  ? i % 3 === 2
                    ? 'fairy'
                    : 'full'
                  : i % 2 === 0
                    ? 'full'
                    : 'fairy';

          _treeDummy.position.set(tx, groundHeightAt(tx, tz) - 0.05, tz);
          _treeDummy.rotation.set(0, i * 1.37, Math.sin(i * 1.9) * 0.022);
          _treeDummy.scale.setScalar(scale);
          _treeDummy.updateMatrix();

          perArchSpecs[i % pineArchetypes.length].push({
            matrix: _treeDummy.matrix.clone(),
            decoration,
            castShadow: ring.castShadow,
          });
        }
      }

      const buildInstancedPart = (
        geo: THREE.BufferGeometry,
        mat: THREE.Material,
        specs: TreeInstanceSpec[],
        castShadow: boolean,
        receiveShadow: boolean
      ) => {
        if (specs.length === 0) return;
        const inst = new THREE.InstancedMesh(geo, mat, specs.length);
        for (let k = 0; k < specs.length; k++) {
          inst.setMatrixAt(k, specs[k].matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.castShadow = castShadow;
        inst.receiveShadow = receiveShadow;
        dioramaGroup.add(inst);
      };

      for (let a = 0; a < pineArchetypes.length; a++) {
        const arch = pineArchetypes[a];
        const all = perArchSpecs[a];
        const shadowTrees = all.filter((s) => s.castShadow);
        const nonShadowTrees = all.filter((s) => !s.castShadow);
        const fairyTrees = all.filter((s) => s.decoration !== 'none');
        const fullTrees = all.filter((s) => s.decoration === 'full');

        buildInstancedPart(arch.trunkGeo, sharedMats.bark, shadowTrees, !isSoftwareGl, true);
        buildInstancedPart(arch.trunkGeo, sharedMats.bark, nonShadowTrees, false, true);
        buildInstancedPart(arch.foliageGeo, sharedMats.pineGreen, shadowTrees, !isSoftwareGl, true);
        buildInstancedPart(arch.foliageGeo, sharedMats.pineGreen, nonShadowTrees, false, true);
        buildInstancedPart(arch.snowGeo, sharedMats.snow, all, false, true);
        if (arch.fairyLightGeos && arch.fairyLightGeos.length > 0) {
          for (let c = 0; c < arch.fairyLightGeos.length; c++) {
            buildInstancedPart(
              arch.fairyLightGeos[c],
              treePiscaMats[c % treePiscaMats.length],
              fairyTrees,
              false,
              false
            );
          }
        } else {
          buildInstancedPart(arch.fairyLightGeo, treePiscaMats[2], fairyTrees, false, false);
        }
        buildInstancedPart(arch.starGeo, treeStarMat, fullTrees, false, false);
        for (let b = 0; b < arch.baubleGeos.length; b++) {
          buildInstancedPart(
            arch.baubleGeos[b],
            treeBaubleMats[b % treeBaubleMats.length],
            fullTrees,
            false,
            false
          );
        }
      }

      // Low-lying Drifting Winter Mist Ring framing the far forest horizon
      const mistCount = isLow ? 10 : 18;
      const mistPositions = new Float32Array(mistCount * 3);
      for (let i = 0; i < mistCount; i++) {
        const ang = (i / mistCount) * Math.PI * 2 + (i % 3) * 0.12;
        const rad = 38.0 + (i % 5) * 4.5;
        mistPositions[i * 3] = Math.cos(ang) * rad;
        mistPositions[i * 3 + 1] = 0.8 + (i % 4) * 0.55;
        mistPositions[i * 3 + 2] = Math.sin(ang) * rad;
      }
      const mistGeo = new THREE.BufferGeometry();
      mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
      const mistPointsMat = new THREE.PointsMaterial({
        map: mistTex,
        size: 9.6,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        color: 0x4b7790,
      });
      const mistPoints = new THREE.Points(mistGeo, mistPointsMat);
      scene.add(mistPoints);

      // Soft Falling Snow Particles across the expanded walkable woodland
      const snowCount = isLow ? 120 : 220;
      const snowPositions = new Float32Array(snowCount * 3);
      const snowSpeeds = new Float32Array(snowCount);
      for (let i = 0; i < snowCount; i++) {
        snowPositions[i * 3] = (Math.random() - 0.5) * 62;
        snowPositions[i * 3 + 1] = Math.random() * 14;
        snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 62;
        snowSpeeds[i] = 0.75 + Math.random() * 0.95;
      }
      const snowGeo = new THREE.BufferGeometry();
      snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
      const snowPointsMat = new THREE.PointsMaterial({
        map: snowFlakeTex,
        size: 0.24,
        transparent: true,
        opacity: 0.74,
        depthWrite: false,
        color: 0xdbeafe,
      });
      const snowPoints = new THREE.Points(snowGeo, snowPointsMat);
      scene.add(snowPoints);

      // Pooled powdery snow spray kicked up behind galloping reindeer hooves
      const deerDustCount = isLow ? 48 : 96;
      const deerDustPositions = new Float32Array(deerDustCount * 3);
      const deerDustVelocities = new Float32Array(deerDustCount * 3);
      const deerDustLives = new Float32Array(deerDustCount);
      for (let i = 0; i < deerDustCount; i++) {
        deerDustPositions[i * 3 + 1] = -999;
      }
      const deerDustGeo = new THREE.BufferGeometry();
      deerDustGeo.setAttribute('position', new THREE.BufferAttribute(deerDustPositions, 3));
      const deerDustMat = new THREE.PointsMaterial({
        map: snowFlakeTex,
        size: 0.34,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
        color: 0xeff6ff,
      });
      const deerDustPoints = new THREE.Points(deerDustGeo, deerDustMat);
      deerDustPoints.frustumCulled = false;
      scene.add(deerDustPoints);

      let deerDustCursor = 0;
      const spawnDeerHoofDust = (
        x: number,
        y: number,
        z: number,
        fwdX: number,
        fwdZ: number,
        count = 3
      ) => {
        for (let k = 0; k < count; k++) {
          const idx = deerDustCursor;
          deerDustCursor = (deerDustCursor + 1) % deerDustCount;
          const p3 = idx * 3;
          const sideSpread = (Math.random() - 0.5) * 0.45;
          const rightX = -fwdZ;
          const rightZ = fwdX;
          deerDustPositions[p3] = x - fwdX * (0.28 + Math.random() * 0.36) + rightX * sideSpread;
          deerDustPositions[p3 + 1] = y + 0.12 + Math.random() * 0.14;
          deerDustPositions[p3 + 2] = z - fwdZ * (0.28 + Math.random() * 0.36) + rightZ * sideSpread;
          deerDustVelocities[p3] = -fwdX * (1.2 + Math.random() * 1.1) + rightX * (Math.random() - 0.5) * 1.1;
          deerDustVelocities[p3 + 1] = 1.45 + Math.random() * 1.35;
          deerDustVelocities[p3 + 2] = -fwdZ * (1.2 + Math.random() * 1.1) + rightZ * (Math.random() - 0.5) * 1.1;
          deerDustLives[idx] = 0.36 + Math.random() * 0.24;
        }
        (deerDustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      };

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // Spin Physics + Elf Crank Windup + Clapper Spring + Camera Damping State
      let wheelAngle = 0;
      let wheelVel = 0;
      let spinPhase: 'idle' | 'windup' | 'spinning' = 'idle';
      let spinWindupTime = 0;
      let spinFollowThrough = 0;
      let celebrateTimer = 0;
      let lastSectorIndex = 0;

      let clapperAngle = 0;
      let clapperVel = 0;
      let cameraTransitioning = false;

      let frameId = 0;
      let frameCount = 0;
      let disposed = false;
      let lastTime = performance.now();
      let totalElapsed = 0;

      const getCurrentSliceIndex = (rotZ: number, count: number): number => {
        const n = Math.max(1, count);
        const arc = (Math.PI * 2) / n;
        const cw = ((rotZ % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        return Math.floor(cw / arc) % n;
      };

      const handleControlsStart = () => {
        cameraTransitioning = false;
      };
      controls.addEventListener('start', handleControlsStart);

      // Click directly on the 3D GIRAR hub OR any Elf to spin; click a Reindeer or Owl to move/swap perches
      const interactiveTargets: THREE.Object3D[] = [
        wheelRig.hubMesh,
        ...elfSpinTargets,
        ...reindeerActors.map((r) => r.group),
        ...owlActors.map((o) => o.group),
      ];
      let pointerDown = { x: 0, y: 0 };
      let revealPointerDown: { x: number; y: number } | null = null;
      let revealWalkTimer = 0;
      let lastHoverCheck = 0;
      let isPointerDown = false;
      let isDraggingLook = false;
      let lastDragPos = { x: 0, y: 0 };
      let pointerNdcX = 0;
      let pointerNdcY = 0;

      const findActorInMap = (
        obj: THREE.Object3D,
        map: Map<THREE.Object3D, AnimatedActor>
      ): AnimatedActor | null => {
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          const found = map.get(cur);
          if (found) return found;
          cur = cur.parent;
        }
        return null;
      };

      const firstPerson = createFirstPersonController({
        camera,
        scene,
        dioramaGroup,
        actors: animatedActors,
        treeColliders,
        extraObstacles,
        cabinCollider: { x: cabinX, z: cabinZ, r: 3.3 },
        brazierCollider: { x: fireX, z: fireZ, r: 1.35 },
        groundHeightAt,
        onHitWheelCenter: () => {
          actionsRef.current?.spin();
        },
        onHitActor: (actor) => {
          if (actor.kind === 'owl') {
            triggerOwlRelocateFlight(actor);
            return;
          }
          if (actor.kind === 'reindeer') {
            triggerReindeerGallop(actor);
            return;
          }
          actor.extraBounce = 1.0;
          triggerActorSoundNow(actor, true);
          if (
            (actor.kind === 'fox' || actor.kind === 'bunny') &&
            actor.wanderWaypoints &&
            actor.wanderWaypoints.length > 1
          ) {
            actor.wanderState = 'walk';
            actor.wanderIndex =
              ((actor.wanderIndex ?? 0) + 1) % actor.wanderWaypoints.length;
            actor.wanderTimer = 5.2;
          }
        },
        onHitSceneObject: (hitObj) => {
          const hitElf = findActorInMap(hitObj, elfGroupToActor);
          if (hitElf) {
            hitElf.extraBounce = 1.0;
            triggerActorSoundNow(hitElf, true);
            return;
          }
          const hitOwl = findActorInMap(hitObj, owlGroupToActor);
          if (hitOwl) {
            triggerOwlRelocateFlight(hitOwl);
            return;
          }
          const hitDeer = findActorInMap(hitObj, reindeerGroupToActor);
          if (hitDeer) {
            triggerReindeerGallop(hitDeer);
          }
        },
      });

      const initialFp = cameraModeRef.current === 'firstPerson';
      firstPerson.setActive(initialFp);
      if (initialFp) {
        firstPerson.resetPose();
      }
      controls.enabled = !initialFp && !uiBlockedRef.current;

      const onPointerDown = (e: PointerEvent) => {
        roletaAudio.unlock();
        if (uiBlockedRef.current) return;
        if (giftRevealRig.isOpen()) {
          if (firstPerson.isActive()) {
            if (e.button === 0 && e.pointerType !== 'touch') {
              const isLocked = document.pointerLockElement === renderer.domElement;
              if (!isLocked) {
                try {
                  const lockPromise = renderer.domElement.requestPointerLock?.() as unknown as
                    | Promise<void>
                    | undefined;
                  if (lockPromise && typeof lockPromise.catch === 'function') {
                    lockPromise.catch(() => {});
                  }
                } catch {
                  // Ignore pointer lock rejection in sandboxed iframes
                }
              }
              revealPointerDown = { x: e.clientX, y: e.clientY };
              return;
            }
            isDraggingLook = true;
            lastDragPos = { x: e.clientX, y: e.clientY };
            if (e.pointerType === 'touch') {
              revealPointerDown = { x: e.clientX, y: e.clientY };
            }
            return;
          }
          revealPointerDown = { x: e.clientX, y: e.clientY };
          return;
        }

        if (firstPerson.isActive()) {
          isDraggingLook = true;
          lastDragPos = { x: e.clientX, y: e.clientY };

          if (e.button === 0 && e.pointerType !== 'touch') {
            const isLocked = document.pointerLockElement === renderer.domElement;
            if (!isLocked) {
              try {
                const lockPromise = renderer.domElement.requestPointerLock?.() as unknown as
                  | Promise<void>
                  | undefined;
                if (lockPromise && typeof lockPromise.catch === 'function') {
                  lockPromise.catch(() => {});
                }
              } catch {
                // Ignore pointer lock rejection in sandboxed iframes
              }
            }
            const rect = renderer.domElement.getBoundingClientRect();
            const aimX =
              isLocked || rect.width <= 0
                ? 0
                : ((e.clientX - rect.left) / rect.width) * 2 - 1;
            const aimY =
              isLocked || rect.height <= 0
                ? 0
                : -((e.clientY - rect.top) / rect.height) * 2 + 1;
            firstPerson.triggerThrow(aimX, aimY);
          }
          return;
        }

        isPointerDown = true;
        pointerDown = { x: e.clientX, y: e.clientY };
      };

      const onPointerMove = (e: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        }
        if (uiBlockedRef.current) {
          renderer.domElement.style.cursor = '';
          isDraggingLook = false;
          return;
        }

        if (firstPerson.isActive()) {
          if (document.pointerLockElement === renderer.domElement) {
            firstPerson.applyLookDelta(e.movementX, e.movementY);
          } else if (isDraggingLook) {
            const dx = e.clientX - lastDragPos.x;
            const dy = e.clientY - lastDragPos.y;
            lastDragPos = { x: e.clientX, y: e.clientY };
            firstPerson.applyLookDelta(dx * 1.4, dy * 1.4);
          }
          renderer.domElement.style.cursor = giftRevealRig.isOpen() ? 'pointer' : 'crosshair';
          return;
        }

        if (giftRevealRig.isOpen()) {
          renderer.domElement.style.cursor = 'pointer';
          isDraggingLook = false;
          return;
        }

        if (isPointerDown) return;
        const now = performance.now();
        if (now - lastHoverCheck < 110) return;
        lastHoverCheck = now;

        _pointer.set(pointerNdcX, pointerNdcY);
        _raycaster.setFromCamera(_pointer, camera);

        const hits = _raycaster.intersectObjects(interactiveTargets, true);
        renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : '';
      };

      const onPointerUp = (e: PointerEvent) => {
        if (giftRevealRig.isOpen()) {
          isDraggingLook = false;
          isPointerDown = false;
          if (!uiBlockedRef.current && revealPointerDown && (e.button === 0 || e.pointerType === 'touch')) {
            const dx = e.clientX - revealPointerDown.x;
            const dy = e.clientY - revealPointerDown.y;
            revealPointerDown = null;
            if (dx * dx + dy * dy <= 100) {
              onDismissRevealRef.current?.();
            }
          } else {
            revealPointerDown = null;
          }
          return;
        }
        if (firstPerson.isActive()) {
          isDraggingLook = false;
          return;
        }
        isPointerDown = false;
        if (uiBlockedRef.current) return;
        const dx = e.clientX - pointerDown.x;
        const dy = e.clientY - pointerDown.y;
        if (dx * dx + dy * dy > 25) return;

        const rect = renderer.domElement.getBoundingClientRect();
        _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        _raycaster.setFromCamera(_pointer, camera);

        const hits = _raycaster.intersectObjects(interactiveTargets, true);
        if (hits.length > 0) {
          const hitObj = hits[0].object;
          if (hitObj === wheelRig.hubMesh || hitObj.parent === wheelRig.hubMesh) {
            onHubClickRef.current?.();
            actionsRef.current?.spin();
            return;
          }
          if (giftRevealRig.isOpen()) return;

          const hitDeer = findActorInMap(hitObj, reindeerGroupToActor);
          if (hitDeer) {
            // Clicking a reindeer makes it perk up & trot to its next scenic spot
            triggerActorSoundNow(hitDeer, true);
            if (hitDeer.wanderWaypoints && hitDeer.wanderWaypoints.length > 1) {
              hitDeer.wanderState = 'walk';
              hitDeer.wanderIndex = ((hitDeer.wanderIndex ?? 0) + 1) % hitDeer.wanderWaypoints.length;
              hitDeer.wanderTimer = 4.5;
              hitDeer.extraBounce = 1.0;
            }
            return;
          }

          const hitOwl = findActorInMap(hitObj, owlGroupToActor);
          if (hitOwl) {
            triggerOwlRelocateFlight(hitOwl);
            return;
          }

          const hitElf = findActorInMap(hitObj, elfGroupToActor);
          if (hitElf) {
            hitElf.extraBounce = 1.0;
            triggerActorSoundNow(hitElf, true);
          }
          actionsRef.current?.spin();
        }
      };

      const onContextMenu = (e: MouseEvent) => {
        if (firstPerson.isActive()) {
          e.preventDefault();
        }
      };

      const onPointerLockChange = () => {
        const locked = document.pointerLockElement === renderer.domElement;
        onPointerLockChangeRef.current?.(locked);
      };

      const onKeyDown = (e: KeyboardEvent) => {
        roletaAudio.unlock();
        if (uiBlockedRef.current) return;
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        firstPerson.setKey(e.code, true);
      };

      const onPointerLockError = () => {
        // Pointer lock blocked or unavailable in iframe sandbox; fallback to drag-look
      };

      const onKeyUp = (e: KeyboardEvent) => {
        firstPerson.setKey(e.code, false);
      };

      const onWindowBlur = () => {
        firstPerson.clearKeys();
        isDraggingLook = false;
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('contextmenu', onContextMenu);
      document.addEventListener('pointerlockchange', onPointerLockChange);
      document.addEventListener('pointerlockerror', onPointerLockError);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onWindowBlur);

      const resizeObserver = new ResizeObserver(() => {
        if (!container) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
      });
      resizeObserver.observe(container);

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const WINDUP_DURATION = 0.24;

      const dampAngle = (current: number, target: number, lambda: number, dt: number): number => {
        let diff = target - current;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        return current + diff * (1 - Math.exp(-lambda * dt));
      };

      // Zero-GC steering + tree/prop/peer avoidance for village elves
      const stepElfMover = (
        actor: AnimatedActor,
        targetX: number,
        targetZ: number,
        moveSpeed: number,
        turnRate: number,
        dt: number
      ): { dist: number; yaw: number } => {
        const ax = actor.group.position.x;
        const az = actor.group.position.z;
        const dx = targetX - ax;
        const dz = targetZ - az;
        const dist = Math.hypot(dx, dz);

        if (dist > 0.001 && moveSpeed > 0.001) {
          let dirX = dx / dist;
          let dirZ = dz / dist;

          for (let t = 0; t < treeColliders.length; t++) {
            const tr = treeColliders[t];
            const ox = tr.x - ax;
            const oz = tr.z - az;
            if (ox * ox + oz * oz > 9.0) continue;
            const proj = ox * dirX + oz * dirZ;
            if (proj < -0.2 || proj > 2.8) continue;
            const perp = ox * -dirZ + oz * dirX;
            const safeR = tr.r + 0.72;
            if (Math.abs(perp) < safeR) {
              const side = perp >= 0 ? -1 : 1;
              const weight = (1 - Math.max(0, proj) / 2.8) * (safeR - Math.abs(perp)) * 1.4;
              dirX += -dirZ * side * weight;
              dirZ += dirX * side * weight;
            }
          }

          for (let o = 0; o < extraObstacles.length; o++) {
            const ob = extraObstacles[o];
            const ox = ob.x - ax;
            const oz = ob.z - az;
            if (ox * ox + oz * oz > 7.8) continue;
            const proj = ox * dirX + oz * dirZ;
            if (proj < -0.2 || proj > 2.4) continue;
            const perp = ox * -dirZ + oz * dirX;
            const safeR = ob.r + 0.62;
            if (Math.abs(perp) < safeR) {
              const side = perp >= 0 ? -1 : 1;
              const weight = (1 - Math.max(0, proj) / 2.4) * (safeR - Math.abs(perp)) * 1.5;
              dirX += -dirZ * side * weight;
              dirZ += dirX * side * weight;
            }
          }

          // Steer smoothly around the Roleta pedestal & gifts
          const hubProj = -ax * dirX + -az * dirZ;
          if (hubProj > -0.4 && Math.hypot(ax, az) < 5.6) {
            const hubPerp = -ax * -dirZ + -az * dirX;
            if (Math.abs(hubPerp) < 3.1) {
              const side = hubPerp >= 0 ? -1 : 1;
              dirX += -dirZ * side * 1.35;
              dirZ += dirX * side * 1.35;
            }
          }

          // Soft social spacing around other elves
          for (let e = 0; e < elfActors.length; e++) {
            const other = elfActors[e];
            if (other === actor) continue;
            const ex = other.group.position.x - ax;
            const ez = other.group.position.z - az;
            const dSq = ex * ex + ez * ez;
            if (dSq > 3.6 || dSq < 0.0001) continue;
            const proj = ex * dirX + ez * dirZ;
            if (proj > -0.1 && proj < 1.8) {
              const perp = ex * -dirZ + ez * dirX;
              if (Math.abs(perp) < 0.92) {
                const side = perp >= 0 ? -1 : 1;
                dirX += -dirZ * side * 0.95;
                dirZ += dirX * side * 0.95;
              }
            }
          }

          const desiredYaw = Math.atan2(dirX, dirZ);
          actor.group.rotation.y = dampAngle(actor.group.rotation.y, desiredYaw, turnRate, dt);

          const step = Math.min(dist, moveSpeed * dt);
          let nx = ax + Math.sin(actor.group.rotation.y) * step;
          let nz = az + Math.cos(actor.group.rotation.y) * step;

          // Hard push-out from trees, solid village props, hub, cabin walls, reindeer, and peers
          for (let t = 0; t < treeColliders.length; t++) {
            const tr = treeColliders[t];
            const tdx = nx - tr.x;
            const tdz = nz - tr.z;
            const tdist = Math.hypot(tdx, tdz);
            const minD = tr.r + 0.36;
            if (tdist < minD && tdist > 0.0001) {
              const push = minD / tdist;
              nx = tr.x + tdx * push;
              nz = tr.z + tdz * push;
            }
          }
          for (let o = 0; o < extraObstacles.length; o++) {
            const ob = extraObstacles[o];
            const odx = nx - ob.x;
            const odz = nz - ob.z;
            const odist = Math.hypot(odx, odz);
            const minD = ob.r + 0.34;
            if (odist < minD && odist > 0.0001) {
              const push = minD / odist;
              nx = ob.x + odx * push;
              nz = ob.z + odz * push;
            }
          }
          for (let r = 0; r < reindeerActors.length; r++) {
            const deer = reindeerActors[r];
            const rdx = nx - deer.group.position.x;
            const rdz = nz - deer.group.position.z;
            const rdist = Math.hypot(rdx, rdz);
            if (rdist < 0.92 && rdist > 0.0001) {
              const push = 0.92 / rdist;
              nx = deer.group.position.x + rdx * push;
              nz = deer.group.position.z + rdz * push;
            }
          }
          for (let e = 0; e < elfActors.length; e++) {
            const other = elfActors[e];
            if (other === actor || other.elfRole === 'stump' || other.elfRole === 'drum') continue;
            const edx = nx - other.group.position.x;
            const edz = nz - other.group.position.z;
            const edist = Math.hypot(edx, edz);
            if (edist < 0.78 && edist > 0.0001) {
              const push = 0.78 / edist;
              nx = other.group.position.x + edx * push;
              nz = other.group.position.z + edz * push;
            }
          }

          // Cabin timber walls & porch clearance (allowing elves right up to the front yard)
          const relX = nx - cabinX;
          const relZ = nz - cabinZ;
          const cabLocX = relX * cosC - relZ * sinC;
          const cabLocZ = relX * sinC + relZ * cosC;
          if (Math.abs(cabLocX) < 3.05 && cabLocZ > -2.35 && cabLocZ < 2.65) {
            const pushZ = 2.65;
            nx = cabinX + cabLocX * cosC + pushZ * sinC;
            nz = cabinZ - cabLocX * sinC + pushZ * cosC;
          }

          const pdist = Math.hypot(nx, nz);
          if (pdist < 2.75 && pdist > 0.0001) {
            const push = 2.75 / pdist;
            nx *= push;
            nz *= push;
          } else if (pdist > 28.0) {
            const pull = 28.0 / pdist;
            nx *= pull;
            nz *= pull;
          }

          actor.group.position.x = nx;
          actor.group.position.z = nz;
          actor.baseY = groundHeightAt(nx, nz);
        }

        return { dist, yaw: actor.group.rotation.y };
      };

      // Zero-GC steering + tree/prop avoidance for woodland foxes & bunnies
      const stepWoodlandMover = (
        actor: AnimatedActor,
        targetX: number,
        targetZ: number,
        moveSpeed: number,
        turnRate: number,
        dt: number
      ): { dist: number; yaw: number } => {
        const ax = actor.group.position.x;
        const az = actor.group.position.z;
        const dx = targetX - ax;
        const dz = targetZ - az;
        const dist = Math.hypot(dx, dz);

        if (dist > 0.001 && moveSpeed > 0.001) {
          let dirX = dx / dist;
          let dirZ = dz / dist;

          // Predictive tree-weaving steering across nearby pine trunks
          for (let t = 0; t < treeColliders.length; t++) {
            const tr = treeColliders[t];
            const ox = tr.x - ax;
            const oz = tr.z - az;
            const dSq = ox * ox + oz * oz;
            if (dSq > 14.4) continue; // > 3.8m
            const proj = ox * dirX + oz * dirZ;
            if (proj < -0.25 || proj > 3.5) continue;
            const perp = ox * -dirZ + oz * dirX;
            const safeR = tr.r + 1.05;
            if (Math.abs(perp) < safeR) {
              const side = perp >= 0 ? -1 : 1;
              const weight = ((1 - Math.max(0, proj) / 3.5) * (safeR - Math.abs(perp))) * 1.45;
              dirX += -dirZ * side * weight;
              dirZ += dirX * side * weight;
            }
          }

          // Gently steer around Central Wheel Plaza (0,0) & Workshop Cabin
          const plazaProj = -ax * dirX + -az * dirZ;
          if (plazaProj > -1.0 && Math.hypot(ax, az) < 11.8) {
            const plazaPerp = -ax * -dirZ + -az * dirX;
            if (Math.abs(plazaPerp) < 8.8) {
              const side = plazaPerp >= 0 ? -1 : 1;
              dirX += -dirZ * side * 1.35;
              dirZ += dirX * side * 1.35;
            }
          }
          const cOx = cabinX - ax;
          const cOz = cabinZ - az;
          if (cOx * cOx + cOz * cOz < 49) {
            const cProj = cOx * dirX + cOz * dirZ;
            if (cProj > -0.5) {
              const cPerp = cOx * -dirZ + cOz * dirX;
              if (Math.abs(cPerp) < 4.5) {
                const side = cPerp >= 0 ? -1 : 1;
                dirX += -dirZ * side * 1.3;
                dirZ += dirX * side * 1.3;
              }
            }
          }

          const desiredYaw = Math.atan2(dirX, dirZ);
          let yawDiff = desiredYaw - actor.group.rotation.y;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          actor.group.rotation.y += yawDiff * (1 - Math.exp(-turnRate * dt));

          const step = Math.min(dist, moveSpeed * dt);
          let nx = ax + Math.sin(actor.group.rotation.y) * step;
          let nz = az + Math.cos(actor.group.rotation.y) * step;

          // Hard collision push-out from pine trees, village props, cabin, and central plaza
          for (let t = 0; t < treeColliders.length; t++) {
            const tr = treeColliders[t];
            const tdx = nx - tr.x;
            const tdz = nz - tr.z;
            const tdist = Math.hypot(tdx, tdz);
            const minD = tr.r + 0.42;
            if (tdist < minD && tdist > 0.0001) {
              const push = minD / tdist;
              nx = tr.x + tdx * push;
              nz = tr.z + tdz * push;
            }
          }
          for (let o = 0; o < extraObstacles.length; o++) {
            const ob = extraObstacles[o];
            const odx = nx - ob.x;
            const odz = nz - ob.z;
            const odist = Math.hypot(odx, odz);
            const minD = ob.r + 0.36;
            if (odist < minD && odist > 0.0001) {
              const push = minD / odist;
              nx = ob.x + odx * push;
              nz = ob.z + odz * push;
            }
          }
          const cdx = nx - cabinX;
          const cdz = nz - cabinZ;
          const cdist = Math.hypot(cdx, cdz);
          if (cdist < 3.65 && cdist > 0.0001) {
            const push = 3.65 / cdist;
            nx = cabinX + cdx * push;
            nz = cabinZ + cdz * push;
          }
          const pdist = Math.hypot(nx, nz);
          if (pdist < 8.4 && pdist > 0.0001) {
            const push = 8.4 / pdist;
            nx *= push;
            nz *= push;
          } else if (pdist > 38.5) {
            const pull = 38.5 / pdist;
            nx *= pull;
            nz *= pull;
          }

          const gy = groundHeightAt(nx, nz);
          actor.group.position.x = nx;
          actor.group.position.z = nz;
          actor.baseY = gy;
        }

        return { dist, yaw: actor.group.rotation.y };
      };

      function tick() {
        if (disposed) return;

        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        totalElapsed += dt;

        // 1. Elf-cranked windup -> wheel spin integration & peg-clapper spring collision
        if (spinPhase === 'windup') {
          spinWindupTime += dt;
          const p = Math.min(1, spinWindupTime / WINDUP_DURATION);
          // Subtle anticipatory rock-back on the rim before the elf heaves it upward
          const rockBack = Math.sin(p * Math.PI) * 0.055;
          wheelRig.wheelDiscGroup.rotation.z = wheelAngle - rockBack;

          if (spinWindupTime >= WINDUP_DURATION) {
            spinPhase = 'spinning';
            spinFollowThrough = 0.42;
            wheelVel = 15.5 + Math.random() * 6.5;
            lastSectorIndex = getCurrentSliceIndex(wheelAngle, slicesRef.current.length);
            roletaAudio.playPegTick(0.65);
          }
        } else if (spinPhase === 'spinning') {
          wheelAngle += wheelVel * dt;
          wheelVel *= Math.exp(-0.92 * dt);
          wheelRig.wheelDiscGroup.rotation.z = wheelAngle;

          const sector = getCurrentSliceIndex(wheelAngle, slicesRef.current.length);
          if (sector !== lastSectorIndex) {
            lastSectorIndex = sector;
            clapperVel = -Math.min(18, 6 + wheelVel * 0.9);
            roletaAudio.playPegTick(Math.min(1, wheelVel / 14));
          }

          if (wheelVel < 0.08) {
            wheelVel = 0;
            spinPhase = 'idle';
            celebrateTimer = 3.2;
            const winIdx = getCurrentSliceIndex(wheelAngle, slicesRef.current.length);
            const winner = slicesRef.current[winIdx];
            roletaAudio.playWinChime();
            if (winner) onSpinCompleteRef.current(winner);
          }
        }

        if (spinFollowThrough > 0) {
          spinFollowThrough = Math.max(0, spinFollowThrough - dt);
        }
        if (celebrateTimer > 0) {
          celebrateTimer = Math.max(0, celebrateTimer - dt);
        }

        const springForce = -260 * clapperAngle - 18 * clapperVel;
        clapperVel += springForce * dt;
        clapperAngle = THREE.MathUtils.clamp(clapperAngle + clapperVel * dt, -0.62, 0.35);
        wheelRig.clapperPivot.rotation.z = clapperAngle;

        // 2. Aurora borealis sky flow & marquee bulbs twinkle / chase
        auroraSky.update(totalElapsed);
        wheelRig.updateMarquee(totalElapsed, spinPhase === 'spinning');

        // Christmas tree pisca-pisca sparkling twinkle lights & festive bauble pulse
        if (!isLow || frameCount % 3 === 0) {
          const t = totalElapsed;
          // Channel 0 (Ruby Red): rhythmic vibrant flash
          treePiscaMats[0].emissiveIntensity =
            3.2 + 3.6 * Math.pow(Math.max(0.0, Math.sin(t * 5.4 + 0.0)), 2.2);
          // Channel 1 (Emerald Green): alternating lush festive wave
          treePiscaMats[1].emissiveIntensity =
            3.0 + 3.2 * Math.pow(Math.max(0.0, Math.sin(t * 4.8 + 1.4)), 2.0);
          // Channel 2 (Golden Amber): bright fast star shimmer
          treePiscaMats[2].emissiveIntensity =
            3.6 + 4.0 * Math.pow(Math.max(0.0, Math.sin(t * 6.4 + 2.8)), 1.8);
          // Channel 3 (Ice Blue): crisp winter pulse
          treePiscaMats[3].emissiveIntensity =
            3.2 + 3.4 * Math.pow(Math.max(0.0, Math.sin(t * 5.2 + 4.1)), 2.2);
          // Channel 4 (Neon Magenta): lively energetic twinkle
          treePiscaMats[4].emissiveIntensity =
            3.0 + 3.2 * Math.pow(Math.max(0.0, Math.sin(t * 5.8 + 5.3)), 2.0);

          treeStarMat.emissiveIntensity = 4.2 + 2.2 * Math.sin(t * 4.5);
          for (let b = 0; b < treeBaubleMats.length; b++) {
            treeBaubleMats[b].emissiveIntensity =
              3.0 + 2.2 * Math.sin(t * 3.4 + b * 2.1);
          }
        }

        // 3. Expressive character animations (organic elf strolls, social interactions, wheel-crank & cheering)
        const isCheering = spinPhase === 'spinning' || celebrateTimer > 0;
        const isCelebrating = celebrateTimer > 0;
        const isSuspense = spinPhase === 'spinning' && wheelVel < 4.8;

        // Dynamic Elf-to-Elf Social Encounter Detection
        for (let i = 0; i < elfActors.length; i++) {
          const actor = elfActors[i];
          actor.elfInteractCooldown = Math.max(0, (actor.elfInteractCooldown ?? 0) - dt);
          if (isCheering || (actor.elfRole === 'spinner' && spinPhase === 'windup')) {
            actor.elfInteractTimer = 0;
            actor.elfInteractPartner = null;
            continue;
          }
          if ((actor.elfInteractTimer ?? 0) > 0) {
            actor.elfInteractTimer = Math.max(0, (actor.elfInteractTimer ?? 0) - dt);
            if ((actor.elfInteractTimer ?? 0) <= 0) {
              actor.elfInteractPartner = null;
              actor.elfInteractCooldown = 8.5 + Math.random() * 5.5;
              if (actor.wanderWaypoints && actor.wanderWaypoints.length > 1) {
                actor.wanderState = Math.random() < 0.72 ? 'walk' : 'idle';
                actor.wanderTimer = 3.6 + Math.random() * 4.0;
              }
            }
            continue;
          }
          if (
            !actor.wanderWaypoints ||
            actor.wanderWaypoints.length < 2 ||
            (actor.elfInteractCooldown ?? 0) > 0
          ) {
            continue;
          }
          for (let j = 0; j < elfActors.length; j++) {
            const other = elfActors[j];
            if (other === actor) continue;
            if ((other.elfInteractTimer ?? 0) > 0 || (other.elfInteractCooldown ?? 0) > 0) continue;
            if (other.elfRole === 'spinner' && spinPhase === 'windup') continue;

            const dx = other.group.position.x - actor.group.position.x;
            const dz = other.group.position.z - actor.group.position.z;
            const dSq = dx * dx + dz * dz;
            const triggerR = other.elfRole === 'stump' || other.elfRole === 'drum' ? 2.25 : 2.05;
            if (dSq > 0.65 * 0.65 && dSq < triggerR * triggerR) {
              const dur = 4.4 + Math.random() * 2.4;
              const roll = Math.random();
              const style: AnimatedActor['elfInteractStyle'] =
                other.elfRole === 'stump' || other.elfRole === 'drum'
                  ? roll < 0.48
                    ? 'wave'
                    : 'chat'
                  : roll < 0.45
                    ? 'chat'
                    : roll < 0.74
                      ? 'laugh'
                      : roll < 0.9
                        ? 'wave'
                        : 'highfive';
              actor.elfInteractPartner = other;
              other.elfInteractPartner = actor;
              actor.elfInteractTimer = dur;
              other.elfInteractTimer = dur;
              actor.elfInteractStyle = style;
              other.elfInteractStyle = style;
              actor.scenePairSeed = totalElapsed;
              other.scenePairSeed = totalElapsed;
              actor.wanderState = 'idle';
              if (other.wanderWaypoints) other.wanderState = 'idle';
              triggerActorSoundNow(actor, false, style === 'laugh' || style === 'highfive');
              break;
            }
          }
        }

        for (let i = 0; i < animatedActors.length; i++) {
          const actor = animatedActors[i];
          const t = totalElapsed * 2.1 + actor.phase;

          if (actor.kind === 'elf') {
            const baseRotY = actor.baseRotY ?? actor.group.rotation.y;
            const targetCheer = isCheering ? 1 : 0;
            actor.cheerWeight = THREE.MathUtils.damp(actor.cheerWeight ?? 0, targetCheer, 7.5, dt);
            const cw = actor.cheerWeight;

            if ((actor.extraBounce ?? 0) > 0) {
              actor.extraBounce = Math.max(0, (actor.extraBounce ?? 0) - dt * 2.2);
            }
            const pokeEnv = actor.extraBounce ?? 0;
            const pokeHop = Math.sin(pokeEnv * Math.PI) * 0.16;

            const isDrumElf = actor.elfRole === 'drum';
            const isFireElf = actor.elfRole === 'fire';
            const isSpinner = actor.elfRole === 'spinner';
            const isPerched = actor.elfRole === 'stump' || isDrumElf;
            const p = actor.phase;

            // --- Autonomous Wandering & Peer Facing ---
            const partner = (actor.elfInteractTimer ?? 0) > 0 ? actor.elfInteractPartner ?? null : null;
            const isInteracting = partner !== null;
            let isActuallyWalking = false;

            if (
              actor.wanderWaypoints &&
              actor.wanderWaypoints.length > 1 &&
              !isCheering &&
              !(isSpinner && spinPhase === 'windup') &&
              !isInteracting
            ) {
              actor.wanderTimer = (actor.wanderTimer ?? 2.5) - dt;
              if ((actor.wanderTimer ?? 0) <= 0) {
                if (actor.wanderState === 'walk') {
                  actor.wanderState = 'idle';
                  actor.wanderTimer = 2.6 + Math.random() * 3.8;
                } else {
                  actor.wanderState = 'walk';
                  actor.wanderTimer = 4.8 + Math.random() * 5.2;
                  const len = actor.wanderWaypoints.length;
                  actor.wanderIndex = ((actor.wanderIndex ?? 0) + 1 + (Math.random() < 0.35 && len > 2 ? 1 : 0)) % len;
                }
              }

              if (actor.wanderState === 'walk') {
                const [tx, tz] = actor.wanderWaypoints[actor.wanderIndex ?? 0];
                const cruiseSpeed = isSpinner ? 0.92 : isFireElf ? 0.96 : 1.18 + (p % 0.18);
                actor.walkSpeed = THREE.MathUtils.damp(actor.walkSpeed ?? 0, cruiseSpeed, 5.5, dt);
                const moved = stepElfMover(actor, tx, tz, actor.walkSpeed, 5.4, dt);
                isActuallyWalking = actor.walkSpeed > 0.15;
                if (moved.dist < 0.42) {
                  actor.wanderState = 'idle';
                  actor.wanderTimer = 2.4 + Math.random() * 3.4;
                }
              } else {
                actor.walkSpeed = THREE.MathUtils.damp(actor.walkSpeed ?? 0, 0, 7.5, dt);
              }
            } else {
              actor.walkSpeed = THREE.MathUtils.damp(actor.walkSpeed ?? 0, 0, 9.0, dt);
            }

            const moveTarget = isActuallyWalking && !isCheering ? 1 : 0;
            actor.elfMoveBlend = THREE.MathUtils.damp(actor.elfMoveBlend ?? 0, moveTarget, 8.2, dt);
            const mb = actor.elfMoveBlend;
            if (mb > 0.01) {
              actor.gaitPhase = (actor.gaitPhase ?? 0) + Math.max(0.45, actor.walkSpeed ?? 0.9) * dt * 4.2;
            }
            const gp = actor.gaitPhase ?? 0;

            // --- A. Organic Multi-Harmonic Idle + Rich Social Interaction Gestures ---
            const breath = Math.sin(totalElapsed * 1.65 + p) + Math.sin(totalElapsed * 0.82 + p * 1.4) * 0.28;
            const weightShift = Math.tanh(
              (Math.sin(totalElapsed * 0.44 + p * 1.3) + Math.sin(totalElapsed * 0.27 + p * 2.1) * 0.65) * 1.4
            );
            const glanceNoise =
              Math.sin(totalElapsed * 0.52 + p * 1.3) * 0.62 +
              Math.sin(totalElapsed * 0.87 + p * 2.7) * 0.38;

            const interactStyle = actor.elfInteractStyle ?? 'chat';
            const pairSeed = actor.scenePairSeed ?? 0;
            const isPrimaryTalker = isInteracting
              ? (actor.elfInteractPartner?.phase ?? 0) > actor.phase
              : actor.elfSceneRole === 'converseA' || actor.elfSceneRole === 'fireStory';
            const talkWave = Math.sin(totalElapsed * 1.15 + pairSeed);
            const speakWeight = isInteracting
              ? isPrimaryTalker
                ? THREE.MathUtils.smoothstep(talkWave, -0.15, 0.35)
                : THREE.MathUtils.smoothstep(-talkWave, -0.15, 0.35)
              : isFireElf
                ? THREE.MathUtils.smoothstep(talkWave, -0.18, 0.32)
                : 0;
            const listenWeight = isInteracting || isFireElf ? 1 - speakWeight : 0;

            const pokeCrouch = pokeEnv > 0.65 ? (pokeEnv - 0.65) * 0.9 : 0;
            let idleLeftHipX = Math.max(0, weightShift) * -0.14 - pokeCrouch * 0.32;
            let idleLeftKneeX = Math.max(0, weightShift) * 0.28 + pokeCrouch * 0.64;
            let idleLeftFootX = -(idleLeftHipX + idleLeftKneeX);
            let idleRightHipX = Math.max(0, -weightShift) * -0.14 - pokeCrouch * 0.32;
            let idleRightKneeX = Math.max(0, -weightShift) * 0.28 + pokeCrouch * 0.64;
            let idleRightFootX = -(idleRightHipX + idleRightKneeX);

            const tapTrigger = Math.pow(Math.max(0, Math.sin(totalElapsed * 0.62 + p * 1.9)), 8);
            const toeTap = tapTrigger * Math.max(0, Math.sin(totalElapsed * 10.5 + p)) * 0.24;
            if (isDrumElf && !isInteracting) {
              const drumBeat = totalElapsed * 3.8 + p;
              const lBounce = 0.14 + Math.max(0, Math.sin(drumBeat)) * 0.22;
              const rBounce = 0.14 + Math.max(0, -Math.sin(drumBeat)) * 0.22;
              idleLeftHipX = -lBounce * 0.5;
              idleLeftKneeX = lBounce;
              idleLeftFootX = -lBounce * 0.5;
              idleRightHipX = -rBounce * 0.5;
              idleRightKneeX = rBounce;
              idleRightFootX = -rBounce * 0.5;
            } else if (weightShift > 0.35) {
              idleLeftFootX -= toeTap;
            } else if (weightShift < -0.35) {
              idleRightFootX -= toeTap;
            }

            const kneeDrop = (Math.max(idleLeftKneeX, idleRightKneeX) - 0.08) * 0.055;
            const drumBounceY = isDrumElf ? Math.abs(Math.sin(totalElapsed * 3.8 + p)) * 0.022 : 0;
            const laughBounceY =
              isInteracting && interactStyle === 'laugh'
                ? Math.abs(Math.sin(totalElapsed * 7.2 + p)) * 0.026
                : 0;
            const idleY = actor.baseY + pokeHop + drumBounceY + laughBounceY - Math.max(0, kneeDrop);

            // Facing target when idle or interacting
            let idleBodyRotY = actor.group.rotation.y;
            if (isInteracting && partner) {
              const toPartnerYaw = Math.atan2(
                partner.group.position.x - actor.group.position.x,
                partner.group.position.z - actor.group.position.z
              );
              idleBodyRotY = toPartnerYaw + weightShift * 0.04;
            } else if (isPerched) {
              idleBodyRotY = baseRotY + weightShift * 0.07;
            } else if (!actor.wanderWaypoints) {
              idleBodyRotY = baseRotY + weightShift * 0.07;
            } else if (actor.wanderState === 'idle') {
              // Subtle natural look-around sway while pausing on a stroll
              idleBodyRotY = actor.group.rotation.y + Math.sin(totalElapsed * 0.48 + p) * 0.004;
            }

            const idleTorsoY = 0.45 + breath * 0.008;
            let idleTorsoRotX = 0.025 + breath * 0.016 + pokeCrouch * 0.22;
            let idleTorsoRotY = glanceNoise * 0.11 + weightShift * 0.06;
            let idleTorsoRotZ = weightShift * 0.045;

            let idleHeadRotY = glanceNoise * 0.26;
            let idleHeadRotZ = -weightShift * 0.055 + Math.sin(totalElapsed * 0.66 + p * 0.8) * 0.06;
            let idleHeadRotX = -0.02 + Math.sin(totalElapsed * 1.1 + p) * 0.042;

            let idleLeftArmX = -0.10 + Math.cos(totalElapsed * 0.88 + p) * 0.06;
            let idleLeftArmY = 0.08 + weightShift * 0.06;
            let idleLeftArmZ = -0.30 - weightShift * 0.05;
            let idleLeftElbowX = -0.52 - breath * 0.07;
            let idleLeftElbowZ = 0.06;
            let idleLeftHandX = 0.08 + Math.cos(totalElapsed * 0.88 + p - 0.45) * 0.08;
            let idleLeftHandY = 0;
            let idleLeftHandZ = 0.06;

            let idleRightArmX = -0.10 - Math.cos(totalElapsed * 0.88 + p) * 0.06;
            let idleRightArmY = -0.08 + weightShift * 0.06;
            let idleRightArmZ = 0.30 - weightShift * 0.05;
            let idleRightElbowX = -0.52 + breath * 0.07;
            let idleRightElbowZ = -0.06;
            let idleRightHandX = 0.08 - Math.cos(totalElapsed * 0.88 + p - 0.45) * 0.08;
            let idleRightHandY = 0;
            let idleRightHandZ = -0.06;

            if (isInteracting && partner) {
              // Social interaction choreography (chatting, waving, laughing, or celebratory high-five)
              const gWave = Math.sin(totalElapsed * 3.8 + p);
              const gLag = Math.sin(totalElapsed * 3.8 + p - 0.36);
              const gWrist = Math.sin(totalElapsed * 3.8 + p - 0.68);
              const heightPitch = THREE.MathUtils.clamp(
                (actor.baseY - partner.baseY) * 0.28,
                -0.16,
                0.18
              );

              if (interactStyle === 'wave') {
                const waveT = totalElapsed * 6.4 + p;
                idleTorsoRotX = 0.02 + breath * 0.02;
                idleTorsoRotZ = Math.sin(waveT * 0.5) * 0.06;
                idleHeadRotY = Math.sin(waveT * 0.4) * 0.12;
                idleHeadRotX = -0.04 + heightPitch;
                idleHeadRotZ = 0.09;
                idleRightArmZ = 2.02 + Math.sin(waveT) * 0.18;
                idleRightArmX = -0.32;
                idleRightArmY = -0.18;
                idleRightElbowX = -0.56 - Math.sin(waveT - 0.25) * 0.28;
                idleRightHandZ = -0.25 + Math.sin(waveT - 0.5) * 0.34;
                idleLeftArmZ = -0.34;
                idleLeftElbowX = -0.68;
              } else if (interactStyle === 'laugh') {
                const chuckT = totalElapsed * 7.2 + p;
                idleTorsoRotX = -0.05 + Math.sin(chuckT) * 0.07;
                idleTorsoRotZ = Math.sin(chuckT * 0.5) * 0.07;
                idleHeadRotX = -0.08 + heightPitch + Math.sin(chuckT) * 0.08;
                idleHeadRotY = Math.sin(chuckT * 0.5) * 0.14;
                idleHeadRotZ = Math.cos(chuckT * 0.5) * 0.1;
                idleLeftArmX = -0.62 + Math.sin(chuckT) * 0.14;
                idleLeftArmY = 0.34;
                idleLeftArmZ = -0.18;
                idleLeftElbowX = -0.96 - Math.cos(chuckT) * 0.18;
                idleRightArmX = -0.62 - Math.sin(chuckT) * 0.14;
                idleRightArmY = -0.34;
                idleRightArmZ = 0.18;
                idleRightElbowX = -0.96 + Math.cos(chuckT) * 0.18;
              } else if (interactStyle === 'highfive') {
                const clapT = totalElapsed * 5.2 + pairSeed;
                const reach = Math.max(0, Math.sin(clapT));
                idleTorsoRotX = 0.06 * reach;
                idleHeadRotX = -0.04 + heightPitch;
                idleRightArmX = -0.45 - reach * 0.92;
                idleRightArmZ = 0.42 + reach * 0.78;
                idleRightElbowX = -0.65 + reach * 0.38;
                idleRightHandX = -0.12 - reach * 0.24;
                idleLeftArmX = -0.22;
                idleLeftElbowX = -0.76;
              } else {
                // Turn-taking warm conversation with nodding & expressive hands
                idleTorsoRotX = 0.03 + breath * 0.018 + speakWeight * 0.07;
                idleTorsoRotY = speakWeight * Math.sin(totalElapsed * 1.9 + p) * 0.15;
                idleTorsoRotZ = weightShift * 0.045 + speakWeight * gWave * 0.04;
                idleHeadRotY =
                  speakWeight * Math.sin(totalElapsed * 2.2 + p) * 0.16 +
                  listenWeight * Math.sin(totalElapsed * 0.85 + p) * 0.12;
                const listenNod = Math.pow(Math.max(0, Math.sin(totalElapsed * 2.6 + pairSeed)), 8) * 0.14;
                idleHeadRotX =
                  heightPitch +
                  speakWeight * Math.sin(totalElapsed * 4.0 + p) * 0.06 +
                  listenWeight * (0.02 + listenNod);
                idleHeadRotZ = listenWeight * (0.12 * Math.sin(totalElapsed * 0.7 + pairSeed)) + speakWeight * gLag * 0.06;

                idleRightArmX = -0.18 - speakWeight * (0.56 + gWave * 0.2);
                idleRightArmY = -0.12 - speakWeight * (0.16 - gWave * 0.22);
                idleRightArmZ = 0.28 + speakWeight * (0.34 + Math.max(0, gWave) * 0.22);
                idleRightElbowX = -0.58 - speakWeight * (0.4 + gLag * 0.2);
                idleRightElbowZ = -0.1 - speakWeight * 0.14;
                idleRightHandX = 0.08 - speakWeight * (0.24 + gWrist * 0.3);
                idleRightHandY = speakWeight * (-0.32 + gWrist * 0.2);

                const twoHandW = speakWeight * 0.55;
                idleLeftArmX = -0.14 - twoHandW * (0.42 - gWave * 0.16) - listenWeight * 0.12;
                idleLeftArmY = 0.14 + twoHandW * 0.2;
                idleLeftArmZ = -0.28 - twoHandW * (0.26 + Math.max(0, -gWave) * 0.16);
                idleLeftElbowX = -0.64 - twoHandW * (0.32 - gLag * 0.16) - listenWeight * 0.2;
                idleLeftElbowZ = 0.12 + listenWeight * 0.14;
              }
            } else if (isFireElf && Math.hypot(actor.group.position.x - fireX, actor.group.position.z - fireZ) < 2.15) {
              // Warming hands warmly near the campfire brazier when standing beside the fire
              const rubPhase = totalElapsed * 5.6 + p;
              idleTorsoRotX = 0.1 + breath * 0.02;
              idleHeadRotX = 0.04 + Math.sin(totalElapsed * 1.4 + p) * 0.04;
              idleLeftArmX = -0.76 + Math.sin(rubPhase) * 0.04;
              idleLeftArmY = 0.34;
              idleLeftArmZ = -0.14;
              idleLeftElbowX = -0.78 + Math.cos(rubPhase) * 0.08;
              idleLeftElbowZ = 0.24;
              idleLeftHandX = -0.24 + Math.sin(rubPhase - 0.4) * 0.14;
              idleLeftHandY = -0.34;

              idleRightArmX = -0.76 - Math.sin(rubPhase) * 0.04;
              idleRightArmY = -0.34;
              idleRightArmZ = 0.14;
              idleRightElbowX = -0.78 - Math.cos(rubPhase) * 0.08;
              idleRightElbowZ = -0.24;
              idleRightHandX = -0.24 - Math.sin(rubPhase - 0.4) * 0.14;
              idleRightHandY = 0.34;
            } else if (actor.elfSceneRole === 'tendReindeer' && actor.wanderState === 'idle' && Math.hypot(actor.group.position.x - rudolphX, actor.group.position.z - rudolphZ) < 2.2) {
              const petT = totalElapsed * 2.35 + p;
              const strokePhase = Math.sin(petT);
              const strokeLag = Math.sin(petT - 0.45);
              idleTorsoRotX = 0.08 + Math.max(0, strokePhase) * 0.04;
              idleHeadRotX = 0.03 + strokePhase * 0.04;
              idleRightArmX = -0.8 + strokePhase * 0.22;
              idleRightArmY = -0.2 + strokePhase * 0.1;
              idleRightArmZ = 0.4 + Math.cos(petT) * 0.1;
              idleRightElbowX = -0.44 + strokeLag * 0.22;
              idleLeftArmX = -0.18;
              idleLeftElbowX = -0.76;
            } else if (isDrumElf) {
              const beat = totalElapsed * 3.8 + p;
              const beatLag = totalElapsed * 3.8 + p - 0.38;
              idleTorsoRotX = 0.05 + Math.abs(Math.sin(beat)) * 0.05;
              idleTorsoRotY = Math.sin(beat) * 0.12;
              idleTorsoRotZ = Math.sin(beat) * 0.07;
              idleHeadRotX = Math.sin(beat * 2) * 0.05;
              idleHeadRotY = Math.sin(beat * 0.5) * 0.18;
              idleLeftArmX = -0.45 - Math.sin(beat) * 0.28;
              idleLeftArmZ = -0.44 - Math.cos(beat) * 0.12;
              idleLeftElbowX = -0.72 + Math.sin(beatLag) * 0.32;
              idleLeftHandX = Math.sin(beatLag - 0.35) * 0.35;
              idleRightArmX = -0.45 + Math.sin(beat) * 0.28;
              idleRightArmZ = 0.44 + Math.cos(beat) * 0.12;
              idleRightElbowX = -0.72 - Math.sin(beatLag) * 0.32;
              idleRightHandX = -Math.sin(beatLag - 0.35) * 0.35;
            } else if (isSpinner) {
              const rubT = totalElapsed * 5.0 + p;
              const rubEnv = THREE.MathUtils.smoothstep(Math.sin(totalElapsed * 0.65 + p), 0.15, 0.65);
              idleLeftArmX = THREE.MathUtils.lerp(idleLeftArmX, -0.66, rubEnv);
              idleLeftArmY = THREE.MathUtils.lerp(idleLeftArmY, 0.34, rubEnv);
              idleLeftElbowX = THREE.MathUtils.lerp(idleLeftElbowX, -0.8 + Math.sin(rubT) * 0.1, rubEnv);
              idleRightArmX = THREE.MathUtils.lerp(idleRightArmX, -0.66, rubEnv);
              idleRightArmY = THREE.MathUtils.lerp(idleRightArmY, -0.34, rubEnv);
              idleRightElbowX = THREE.MathUtils.lerp(idleRightElbowX, -0.8 - Math.sin(rubT) * 0.1, rubEnv);
            } else {
              // Curious village idle with periodic friendly wave & gentle breathing
              const waveSignal = Math.sin(totalElapsed * 0.4 + p * 1.9);
              const waveEnv = THREE.MathUtils.smoothstep(waveSignal, 0.48, 0.8);
              const wavePhase = totalElapsed * 5.4 + p;
              const wristWave = Math.sin(wavePhase - 0.48);
              idleRightArmZ = THREE.MathUtils.lerp(idleRightArmZ, 1.92 + Math.sin(wavePhase) * 0.16, waveEnv);
              idleRightArmX = THREE.MathUtils.lerp(idleRightArmX, -0.34, waveEnv);
              idleRightArmY = THREE.MathUtils.lerp(idleRightArmY, -0.18, waveEnv);
              idleRightElbowX = THREE.MathUtils.lerp(idleRightElbowX, -0.62 - Math.sin(wavePhase - 0.22) * 0.28, waveEnv);
              idleRightHandZ = THREE.MathUtils.lerp(idleRightHandZ, -0.26 + wristWave * 0.34, waveEnv);
              idleHeadRotZ += waveEnv * 0.09;
            }

            // --- A2. Organic Walking Stride Kinematics (swing knee clearance, spine counter-twist, arm lag) ---
            const walkLeftSwing = Math.sin(gp);
            const walkRightSwing = Math.sin(gp + Math.PI);
            const walkLeftLift = Math.max(0, Math.cos(gp));
            const walkRightLift = Math.max(0, -Math.cos(gp));

            const walkY = actor.baseY + Math.abs(Math.sin(gp)) * 0.036 + pokeHop;
            const walkTorsoY = 0.45 + Math.abs(Math.cos(gp)) * 0.012;
            const walkTorsoRotX = 0.075 + Math.sin(gp * 2) * 0.02;
            const walkTorsoRotY = -walkLeftSwing * 0.13;
            const walkTorsoRotZ = Math.cos(gp) * 0.048;
            const walkHeadRotY = walkLeftSwing * 0.06 + Math.sin(totalElapsed * 0.7 + p) * 0.16;
            const walkHeadRotZ = -Math.cos(gp) * 0.035;
            const walkHeadRotX = -0.02 + Math.cos(gp * 2) * 0.03;

            const walkLeftHipX = -walkLeftSwing * 0.54;
            const walkLeftKneeX = 0.08 + walkLeftLift * 0.68 + Math.max(0, walkLeftSwing) * 0.16;
            const walkLeftFootX = -walkLeftLift * 0.32 - Math.max(0, -walkLeftSwing) * 0.22;

            const walkRightHipX = -walkRightSwing * 0.54;
            const walkRightKneeX = 0.08 + walkRightLift * 0.68 + Math.max(0, walkRightSwing) * 0.16;
            const walkRightFootX = -walkRightLift * 0.32 - Math.max(0, -walkRightSwing) * 0.22;

            const walkLeftArmX = -0.08 + walkRightSwing * 0.44;
            const walkLeftArmY = 0.06 - walkRightSwing * 0.06;
            const walkLeftArmZ = -0.32;
            const walkLeftElbowX = -0.44 - Math.max(0, walkRightSwing) * 0.34;
            const walkLeftHandX = 0.06 + Math.sin(gp + Math.PI - 0.5) * 0.16;

            const walkRightArmX = -0.08 + walkLeftSwing * 0.44;
            const walkRightArmY = -0.06 + walkLeftSwing * 0.06;
            const walkRightArmZ = 0.32;
            const walkRightElbowX = -0.44 - Math.max(0, walkLeftSwing) * 0.34;
            const walkRightHandX = 0.06 + Math.sin(gp - 0.5) * 0.16;

            // Blend Idle/Interact <-> Walking cleanly
            const poseY = THREE.MathUtils.lerp(idleY, walkY, mb);
            const poseBodyRotY = mb > 0.15 ? actor.group.rotation.y : idleBodyRotY;
            const poseTorsoY = THREE.MathUtils.lerp(idleTorsoY, walkTorsoY, mb);
            const poseTorsoRotX = THREE.MathUtils.lerp(idleTorsoRotX, walkTorsoRotX, mb);
            const poseTorsoRotY = THREE.MathUtils.lerp(idleTorsoRotY, walkTorsoRotY, mb);
            const poseTorsoRotZ = THREE.MathUtils.lerp(idleTorsoRotZ, walkTorsoRotZ, mb);
            const poseHeadRotY = THREE.MathUtils.lerp(idleHeadRotY, walkHeadRotY, mb);
            const poseHeadRotZ = THREE.MathUtils.lerp(idleHeadRotZ, walkHeadRotZ, mb);
            const poseHeadRotX = THREE.MathUtils.lerp(idleHeadRotX, walkHeadRotX, mb);

            const poseLeftArmX = THREE.MathUtils.lerp(idleLeftArmX, walkLeftArmX, mb);
            const poseLeftArmY = THREE.MathUtils.lerp(idleLeftArmY, walkLeftArmY, mb);
            const poseLeftArmZ = THREE.MathUtils.lerp(idleLeftArmZ, walkLeftArmZ, mb);
            const poseLeftElbowX = THREE.MathUtils.lerp(idleLeftElbowX, walkLeftElbowX, mb);
            const poseLeftElbowZ = THREE.MathUtils.lerp(idleLeftElbowZ, 0.05, mb);
            const poseLeftHandX = THREE.MathUtils.lerp(idleLeftHandX, walkLeftHandX, mb);

            const poseRightArmX = THREE.MathUtils.lerp(idleRightArmX, walkRightArmX, mb);
            const poseRightArmY = THREE.MathUtils.lerp(idleRightArmY, walkRightArmY, mb);
            const poseRightArmZ = THREE.MathUtils.lerp(idleRightArmZ, walkRightArmZ, mb);
            const poseRightElbowX = THREE.MathUtils.lerp(idleRightElbowX, walkRightElbowX, mb);
            const poseRightElbowZ = THREE.MathUtils.lerp(idleRightElbowZ, -0.05, mb);
            const poseRightHandX = THREE.MathUtils.lerp(idleRightHandX, walkRightHandX, mb);

            const poseLeftHipX = THREE.MathUtils.lerp(idleLeftHipX, walkLeftHipX, mb);
            const poseLeftKneeX = THREE.MathUtils.lerp(idleLeftKneeX, walkLeftKneeX, mb);
            const poseLeftFootX = THREE.MathUtils.lerp(idleLeftFootX, walkLeftFootX, mb);
            const poseRightHipX = THREE.MathUtils.lerp(idleRightHipX, walkRightHipX, mb);
            const poseRightKneeX = THREE.MathUtils.lerp(idleRightKneeX, walkRightKneeX, mb);
            const poseRightFootX = THREE.MathUtils.lerp(idleRightFootX, walkRightFootX, mb);

            // --- B. Knee-Cushioned Active Cheering & Victory Celebration ---
            const cheerRate = isCelebrating ? 7.4 : isSuspense ? 8.0 : 6.2;
            const ct = totalElapsed * cheerRate + p * 1.7;
            const rawHop = Math.sin(ct * 0.5);
            const hopAir = Math.max(0, Math.abs(rawHop) - 0.22) / 0.78;
            const crouchAmt = 1 - Math.min(1, Math.abs(rawHop) / 0.28);
            const cheerJumpAmp = isCelebrating ? 0.24 : isSuspense ? 0.12 : 0.17;
            const cheerY = actor.baseY + Math.pow(hopAir, 1.25) * cheerJumpAmp - crouchAmt * 0.032 + pokeHop;

            const toWheelX = -actor.group.position.x;
            const toWheelZ = -actor.group.position.z;
            const wheelFocusRotY = Math.atan2(toWheelX, toWheelZ);
            const cheerBodyRotY = wheelFocusRotY + Math.sin(ct * 0.5) * (isCelebrating ? 0.20 : 0.10);
            const cheerTorsoY = 0.45 + Math.cos(ct) * 0.015;
            const cheerTorsoRotX = (isSuspense ? 0.14 : -0.04) + crouchAmt * 0.16 + Math.sin(ct) * 0.08;
            const cheerTorsoRotY = Math.sin(ct * 0.5) * 0.16;
            const cheerTorsoRotZ = Math.sin(ct * 0.5) * 0.09;
            const cheerHeadRotY = Math.sin(ct * 0.45) * 0.14;
            const cheerHeadRotZ = Math.sin(ct * 0.6) * 0.11;
            const cheerHeadRotX = -0.15 + Math.sin(ct - 0.3) * 0.10;

            const altWave = i % 2 === 0 ? 0.45 : Math.PI;
            const cheerLeftArmZ = -2.12 - Math.sin(ct) * 0.30;
            const cheerLeftArmX = -0.34 + Math.cos(ct) * 0.20;
            const cheerLeftArmY = 0.22;
            const cheerLeftElbowX = -0.54 - Math.abs(Math.sin(ct - 0.25)) * 0.48;
            const cheerLeftHandX = -0.22 + Math.sin(ct - 0.5) * 0.28;

            const cheerRightArmZ = 2.12 + Math.sin(ct + altWave) * 0.30;
            const cheerRightArmX = -0.34 + Math.cos(ct + altWave) * 0.20;
            const cheerRightArmY = -0.22;
            const cheerRightElbowX = -0.54 - Math.abs(Math.sin(ct + altWave - 0.25)) * 0.48;
            const cheerRightHandX = -0.22 + Math.sin(ct + altWave - 0.5) * 0.28;

            const cheerLeftHipX = -crouchAmt * 0.28 - hopAir * Math.max(0, Math.sin(ct * 0.5)) * 0.26;
            const cheerLeftKneeX = crouchAmt * 0.56 + hopAir * Math.max(0, -Math.sin(ct * 0.5)) * 0.36;
            const cheerLeftFootX = -(cheerLeftHipX + cheerLeftKneeX) * (1 - hopAir * 0.6) + hopAir * 0.18;

            const cheerRightHipX = -crouchAmt * 0.28 - hopAir * Math.max(0, -Math.sin(ct * 0.5)) * 0.26;
            const cheerRightKneeX = crouchAmt * 0.56 + hopAir * Math.max(0, Math.sin(ct * 0.5)) * 0.36;
            const cheerRightFootX = -(cheerRightHipX + cheerRightKneeX) * (1 - hopAir * 0.6) + hopAir * 0.18;

            // Blend Idle/Walk <-> Cheering smoothly
            let finalY = THREE.MathUtils.lerp(poseY, cheerY, cw);
            let finalBodyRotY = cw > 0.02 ? dampAngle(poseBodyRotY, cheerBodyRotY, cw * 14, dt) : poseBodyRotY;
            let finalTorsoY = THREE.MathUtils.lerp(poseTorsoY, cheerTorsoY, cw);
            let finalTorsoRotX = THREE.MathUtils.lerp(poseTorsoRotX, cheerTorsoRotX, cw);
            let finalTorsoRotY = THREE.MathUtils.lerp(poseTorsoRotY, cheerTorsoRotY, cw);
            let finalTorsoRotZ = THREE.MathUtils.lerp(poseTorsoRotZ, cheerTorsoRotZ, cw);
            let finalHeadRotY = THREE.MathUtils.lerp(poseHeadRotY, cheerHeadRotY, cw);
            let finalHeadRotZ = THREE.MathUtils.lerp(poseHeadRotZ, cheerHeadRotZ, cw);
            let finalHeadRotX = THREE.MathUtils.lerp(poseHeadRotX, cheerHeadRotX, cw);

            let finalLeftArmZ = THREE.MathUtils.lerp(poseLeftArmZ, cheerLeftArmZ, cw);
            let finalLeftArmX = THREE.MathUtils.lerp(poseLeftArmX, cheerLeftArmX, cw);
            let finalLeftArmY = THREE.MathUtils.lerp(poseLeftArmY, cheerLeftArmY, cw);
            let finalLeftElbowX = THREE.MathUtils.lerp(poseLeftElbowX, cheerLeftElbowX, cw);
            const finalLeftElbowZ = THREE.MathUtils.lerp(poseLeftElbowZ, 0, cw);
            const finalLeftHandX = THREE.MathUtils.lerp(poseLeftHandX, cheerLeftHandX, cw);
            const finalLeftHandY = THREE.MathUtils.lerp(idleLeftHandY * (1 - mb), 0, cw);
            const finalLeftHandZ = THREE.MathUtils.lerp(idleLeftHandZ * (1 - mb), 0, cw);

            let finalRightArmZ = THREE.MathUtils.lerp(poseRightArmZ, cheerRightArmZ, cw);
            let finalRightArmX = THREE.MathUtils.lerp(poseRightArmX, cheerRightArmX, cw);
            let finalRightArmY = THREE.MathUtils.lerp(poseRightArmY, cheerRightArmY, cw);
            let finalRightElbowX = THREE.MathUtils.lerp(poseRightElbowX, cheerRightElbowX, cw);
            const finalRightElbowZ = THREE.MathUtils.lerp(poseRightElbowZ, 0, cw);
            const finalRightHandX = THREE.MathUtils.lerp(poseRightHandX, cheerRightHandX, cw);
            const finalRightHandY = THREE.MathUtils.lerp(idleRightHandY * (1 - mb), 0, cw);
            const finalRightHandZ = THREE.MathUtils.lerp(idleRightHandZ * (1 - mb), 0, cw);

            let finalLeftHipX = THREE.MathUtils.lerp(poseLeftHipX, cheerLeftHipX, cw);
            let finalLeftKneeX = THREE.MathUtils.lerp(poseLeftKneeX, cheerLeftKneeX, cw);
            let finalLeftFootX = THREE.MathUtils.lerp(poseLeftFootX, cheerLeftFootX, cw);
            let finalRightHipX = THREE.MathUtils.lerp(poseRightHipX, cheerRightHipX, cw);
            let finalRightKneeX = THREE.MathUtils.lerp(poseRightKneeX, cheerRightKneeX, cw);
            let finalRightFootX = THREE.MathUtils.lerp(poseRightFootX, cheerRightFootX, cw);

            // --- C. Spinner Elf Physical Wheel-Crank Windup & Knee-Driven Launch ---
            if (isSpinner && (spinPhase === 'windup' || spinFollowThrough > 0)) {
              const crankWeight =
                spinPhase === 'windup'
                  ? THREE.MathUtils.smoothstep(spinWindupTime / WINDUP_DURATION, 0, 0.35)
                  : THREE.MathUtils.smoothstep(spinFollowThrough / 0.42, 0, 1);

              let targetBodyY = finalY;
              const targetRotY = Math.atan2(-actor.group.position.x, -actor.group.position.z);
              let targetTorsoY = 0.45;
              let targetTorsoX = 0.25;
              let targetTorsoYRot = 0.22;
              let targetTorsoZ = -0.14;
              let targetLArmZ = -0.78;
              let targetLArmX = -0.82;
              let targetLElbowX = -0.75;
              let targetRArmZ = 0.95;
              let targetRArmX = -0.88;
              let targetRElbowX = -0.72;
              let targetKneeBend = 0;

              if (spinPhase === 'windup') {
                const wp = Math.min(1, spinWindupTime / WINDUP_DURATION);
                if (wp < 0.55) {
                  const g = wp / 0.55;
                  targetKneeBend = 0.48 * g;
                  targetBodyY = actor.baseY - 0.03 * g;
                  targetTorsoY = 0.45 - 0.04 * g;
                  targetTorsoX = 0.32 * g;
                  targetTorsoYRot = 0.26 * g;
                  targetTorsoZ = -0.16 * g;
                  targetLArmZ = THREE.MathUtils.lerp(-0.32, -0.78, g);
                  targetLArmX = THREE.MathUtils.lerp(-0.14, -0.85, g);
                  targetLElbowX = THREE.MathUtils.lerp(-0.56, -0.88, g);
                  targetRArmZ = THREE.MathUtils.lerp(0.32, 0.98, g);
                  targetRArmX = THREE.MathUtils.lerp(-0.16, -0.92, g);
                  targetRElbowX = THREE.MathUtils.lerp(-0.58, -0.85, g);
                } else {
                  const h = (wp - 0.55) / 0.45;
                  targetKneeBend = 0.48 * (1 - h);
                  targetBodyY = actor.baseY + Math.sin(h * Math.PI * 0.5) * 0.15;
                  targetTorsoY = THREE.MathUtils.lerp(0.41, 0.47, h);
                  targetTorsoX = THREE.MathUtils.lerp(0.32, -0.16, h);
                  targetTorsoYRot = THREE.MathUtils.lerp(0.26, -0.1, h);
                  targetTorsoZ = THREE.MathUtils.lerp(-0.16, 0.12, h);
                  targetLArmZ = THREE.MathUtils.lerp(-0.78, -2.28, h);
                  targetLArmX = THREE.MathUtils.lerp(-0.85, -0.35, h);
                  targetLElbowX = THREE.MathUtils.lerp(-0.88, -0.42, h);
                  targetRArmZ = THREE.MathUtils.lerp(0.98, 2.32, h);
                  targetRArmX = THREE.MathUtils.lerp(-0.92, -0.35, h);
                  targetRElbowX = THREE.MathUtils.lerp(-0.85, -0.42, h);
                }
              } else {
                const ft = spinFollowThrough / 0.42;
                targetBodyY = actor.baseY + ft * 0.12;
                targetTorsoY = 0.45 + ft * 0.02;
                targetTorsoX = -0.15 * ft;
                targetTorsoYRot = -0.08 * ft;
                targetTorsoZ = 0.1 * ft;
                targetLArmZ = -2.28;
                targetLArmX = -0.35;
                targetLElbowX = -0.48;
                targetRArmZ = 2.32;
                targetRArmX = -0.35;
                targetRElbowX = -0.48;
              }

              finalY = THREE.MathUtils.lerp(finalY, targetBodyY, crankWeight);
              finalBodyRotY = dampAngle(finalBodyRotY, targetRotY, crankWeight * 16, dt);
              finalTorsoY = THREE.MathUtils.lerp(finalTorsoY, targetTorsoY, crankWeight);
              finalTorsoRotX = THREE.MathUtils.lerp(finalTorsoRotX, targetTorsoX, crankWeight);
              finalTorsoRotY = THREE.MathUtils.lerp(finalTorsoRotY, targetTorsoYRot, crankWeight);
              finalTorsoRotZ = THREE.MathUtils.lerp(finalTorsoRotZ, targetTorsoZ, crankWeight);
              finalLeftArmZ = THREE.MathUtils.lerp(finalLeftArmZ, targetLArmZ, crankWeight);
              finalLeftArmX = THREE.MathUtils.lerp(finalLeftArmX, targetLArmX, crankWeight);
              finalLeftElbowX = THREE.MathUtils.lerp(finalLeftElbowX, targetLElbowX, crankWeight);
              finalRightArmZ = THREE.MathUtils.lerp(finalRightArmZ, targetRArmZ, crankWeight);
              finalRightArmX = THREE.MathUtils.lerp(finalRightArmX, targetRArmX, crankWeight);
              finalRightElbowX = THREE.MathUtils.lerp(finalRightElbowX, targetRElbowX, crankWeight);
              finalLeftHipX = THREE.MathUtils.lerp(finalLeftHipX, -targetKneeBend * 0.5, crankWeight);
              finalLeftKneeX = THREE.MathUtils.lerp(finalLeftKneeX, targetKneeBend, crankWeight);
              finalLeftFootX = THREE.MathUtils.lerp(finalLeftFootX, -targetKneeBend * 0.5, crankWeight);
              finalRightHipX = THREE.MathUtils.lerp(finalRightHipX, -targetKneeBend * 0.5, crankWeight);
              finalRightKneeX = THREE.MathUtils.lerp(finalRightKneeX, targetKneeBend, crankWeight);
              finalRightFootX = THREE.MathUtils.lerp(finalRightFootX, -targetKneeBend * 0.5, crankWeight);
            }

            actor.group.position.y = THREE.MathUtils.damp(actor.group.position.y, finalY, 18, dt);
            if (!isActuallyWalking || isCheering || (isSpinner && spinPhase === 'windup')) {
              actor.group.rotation.y = dampAngle(actor.group.rotation.y, finalBodyRotY, 10, dt);
            }

            if (actor.torsoGroup) {
              actor.torsoGroup.position.y = THREE.MathUtils.damp(actor.torsoGroup.position.y, finalTorsoY, 14, dt);
              actor.torsoGroup.rotation.x = THREE.MathUtils.damp(actor.torsoGroup.rotation.x, finalTorsoRotX, 14, dt);
              actor.torsoGroup.rotation.y = THREE.MathUtils.damp(actor.torsoGroup.rotation.y, finalTorsoRotY, 12, dt);
              actor.torsoGroup.rotation.z = THREE.MathUtils.damp(actor.torsoGroup.rotation.z, finalTorsoRotZ, 14, dt);
            }
            if (actor.headGroup) {
              actor.headGroup.rotation.y = THREE.MathUtils.damp(actor.headGroup.rotation.y, finalHeadRotY, 12, dt);
              actor.headGroup.rotation.z = THREE.MathUtils.damp(actor.headGroup.rotation.z, finalHeadRotZ, 12, dt);
              actor.headGroup.rotation.x = THREE.MathUtils.damp(actor.headGroup.rotation.x, finalHeadRotX, 12, dt);
            }
            if (actor.leftArm) {
              actor.leftArm.rotation.z = THREE.MathUtils.damp(actor.leftArm.rotation.z, finalLeftArmZ, 15, dt);
              actor.leftArm.rotation.x = THREE.MathUtils.damp(actor.leftArm.rotation.x, finalLeftArmX, 15, dt);
              actor.leftArm.rotation.y = THREE.MathUtils.damp(actor.leftArm.rotation.y, finalLeftArmY, 14, dt);
            }
            if (actor.leftForearm) {
              actor.leftForearm.rotation.x = THREE.MathUtils.damp(actor.leftForearm.rotation.x, finalLeftElbowX, 16, dt);
              actor.leftForearm.rotation.z = THREE.MathUtils.damp(actor.leftForearm.rotation.z, finalLeftElbowZ, 16, dt);
            }
            if (actor.leftHand) {
              actor.leftHand.rotation.x = THREE.MathUtils.damp(actor.leftHand.rotation.x, finalLeftHandX, 18, dt);
              actor.leftHand.rotation.y = THREE.MathUtils.damp(actor.leftHand.rotation.y, finalLeftHandY, 18, dt);
              actor.leftHand.rotation.z = THREE.MathUtils.damp(actor.leftHand.rotation.z, finalLeftHandZ, 18, dt);
            }
            if (actor.rightArm) {
              actor.rightArm.rotation.z = THREE.MathUtils.damp(actor.rightArm.rotation.z, finalRightArmZ, 15, dt);
              actor.rightArm.rotation.x = THREE.MathUtils.damp(actor.rightArm.rotation.x, finalRightArmX, 15, dt);
              actor.rightArm.rotation.y = THREE.MathUtils.damp(actor.rightArm.rotation.y, finalRightArmY, 14, dt);
            }
            if (actor.rightForearm) {
              actor.rightForearm.rotation.x = THREE.MathUtils.damp(actor.rightForearm.rotation.x, finalRightElbowX, 16, dt);
              actor.rightForearm.rotation.z = THREE.MathUtils.damp(actor.rightForearm.rotation.z, finalRightElbowZ, 16, dt);
            }
            if (actor.rightHand) {
              actor.rightHand.rotation.x = THREE.MathUtils.damp(actor.rightHand.rotation.x, finalRightHandX, 18, dt);
              actor.rightHand.rotation.y = THREE.MathUtils.damp(actor.rightHand.rotation.y, finalRightHandY, 18, dt);
              actor.rightHand.rotation.z = THREE.MathUtils.damp(actor.rightHand.rotation.z, finalRightHandZ, 18, dt);
            }
            if (actor.leftLeg && actor.rightLeg) {
              actor.leftLeg.rotation.x = THREE.MathUtils.damp(actor.leftLeg.rotation.x, finalLeftHipX, 16, dt);
              actor.rightLeg.rotation.x = THREE.MathUtils.damp(actor.rightLeg.rotation.x, finalRightHipX, 16, dt);
            }
            if (actor.leftKnee && actor.rightKnee) {
              actor.leftKnee.rotation.x = THREE.MathUtils.damp(actor.leftKnee.rotation.x, finalLeftKneeX, 16, dt);
              actor.rightKnee.rotation.x = THREE.MathUtils.damp(actor.rightKnee.rotation.x, finalRightKneeX, 16, dt);
            }
            if (actor.leftFoot && actor.rightFoot) {
              actor.leftFoot.rotation.x = THREE.MathUtils.damp(actor.leftFoot.rotation.x, finalLeftFootX, 18, dt);
              actor.rightFoot.rotation.x = THREE.MathUtils.damp(actor.rightFoot.rotation.x, finalRightFootX, 18, dt);
            }
            if (actor.leftEyelid && actor.rightEyelid) {
              const blinkCycle = (totalElapsed + p * 1.9) % 3.8;
              const blinkAmt = blinkCycle < 0.16 ? Math.sin((blinkCycle / 0.16) * Math.PI) : 0;
              const openLid = isCelebrating || (isInteracting && interactStyle === 'laugh') ? -0.44 : -0.58;
              const lidRot = THREE.MathUtils.lerp(openLid, 0.36, blinkAmt);
              actor.leftEyelid.rotation.x = lidRot;
              actor.rightEyelid.rotation.x = lidRot;
            }
            if (actor.hatTipPivot) {
              const bounceTrail = isCheering
                ? Math.sin(ct - 0.6) * 0.055
                : mb > 0.05
                  ? Math.sin(gp * 2 - 0.5) * 0.045 * mb
                  : Math.sin(totalElapsed * 1.8 + p) * 0.018;
              actor.hatTipPivot.rotation.x = THREE.MathUtils.damp(
                actor.hatTipPivot.rotation.x,
                bounceTrail + finalTorsoRotX * 0.18,
                10,
                dt
              );
              actor.hatTipPivot.rotation.z = THREE.MathUtils.damp(
                actor.hatTipPivot.rotation.z,
                -finalHeadRotZ * 0.28,
                10,
                dt
              );
            }
          } else if (actor.kind === 'reindeer') {
            const hasSprintLoop = Boolean(actor.sprintWaypoints && actor.sprintWaypoints.length > 1);
            const activePath = hasSprintLoop ? actor.sprintWaypoints! : actor.wanderWaypoints;
            let curSpeed = actor.walkSpeed ?? 0;

            if ((actor.deerStartleTimer ?? 0) > 0) {
              actor.deerStartleTimer = Math.max(0, (actor.deerStartleTimer ?? 0) - dt);
            }
            if ((actor.deerSprintTimer ?? 0) > 0) {
              actor.deerSprintTimer = Math.max(0, (actor.deerSprintTimer ?? 0) - dt);
            }
            const isSprinting = (actor.deerSprintTimer ?? 0) > 0;
            const startleArc =
              (actor.deerStartleTimer ?? 0) > 0
                ? Math.sin(((actor.deerStartleTimer ?? 0) / 0.26) * Math.PI)
                : 0;

            if (isSprinting) {
              actor.deerJingleCooldown = (actor.deerJingleCooldown ?? 0) - dt;
              if ((actor.deerJingleCooldown ?? 0) <= 0) {
                actor.deerJingleCooldown = 0.62 + Math.random() * 0.34;
                if (roletaAudio.isReady()) {
                  const sp = computeSpatialActorAudio(actor, 2.2, 13.0);
                  if (sp) {
                    roletaAudio.playReindeerSound(
                      sp.pan,
                      Math.min(1, sp.vol * 0.92),
                      Math.random() < 0.78 ? 'jingle' : 'snort'
                    );
                  }
                }
              }
            }

            let turnRateSignal = 0;

            if (activePath && activePath.length === 1) {
              actor.wanderTimer = (actor.wanderTimer ?? 0) - dt;
              if ((actor.wanderTimer ?? 0) <= 0) {
                actor.wanderTimer = 4.2 + ((actor.phase * 1.3) % 2.4);
                const modes: Array<'look' | 'graze' | 'shake'> = ['graze', 'look', 'shake'];
                const mIdx = Math.floor((totalElapsed * 0.32 + actor.phase * 1.7) % modes.length);
                actor.idleMode = modes[mIdx];
              }
            } else if (activePath && activePath.length > 1) {
              if (isSprinting) {
                actor.wanderState = 'walk';
              }
              actor.wanderTimer = (actor.wanderTimer ?? 0) - dt;
              const targetIdx = actor.wanderIndex ?? 0;
              const [tx, tz] = activePath[targetIdx];
              const dx = tx - actor.group.position.x;
              const dz = tz - actor.group.position.z;
              const dist = Math.hypot(dx, dz);
              const isReturningHome = hasSprintLoop && !isSprinting && targetIdx === 0;

              if (actor.wanderState === 'walk') {
                // Soft peer avoidance & lateral steering when another reindeer is right ahead
                let blockedByPeer = false;
                let steerAvoidX = 0;
                let steerAvoidZ = 0;
                const fwdX = Math.sin(actor.group.rotation.y);
                const fwdZ = Math.cos(actor.group.rotation.y);
                for (let j = 0; j < reindeerActors.length; j++) {
                  const other = reindeerActors[j];
                  if (other === actor) continue;
                  const ox = other.group.position.x - actor.group.position.x;
                  const oz = other.group.position.z - actor.group.position.z;
                  const od = Math.hypot(ox, oz);
                  if (od < 2.1 && od > 0.001 && ox * fwdX + oz * fwdZ > 0.15) {
                    if (isSprinting) {
                      const awayScale = (2.1 - od) * 1.4;
                      steerAvoidX -= (ox / od) * awayScale;
                      steerAvoidZ -= (oz / od) * awayScale;
                    } else if (od < 1.75) {
                      blockedByPeer = true;
                      break;
                    }
                  }
                }

                const cornerRadius = isSprinting ? 1.05 : isReturningHome ? 0.22 : 0.28;
                if (dist < cornerRadius || (!isSprinting && !hasSprintLoop && (actor.wanderTimer ?? 0) <= 0)) {
                  if (isSprinting) {
                    let nextIdx = (targetIdx + 1) % activePath.length;
                    if (hasSprintLoop && nextIdx === 0 && (actor.deerSprintTimer ?? 0) > 0.55) {
                      nextIdx = 1;
                    }
                    actor.wanderIndex = nextIdx;
                    actor.wanderTimer = 8.0;
                  } else if (hasSprintLoop && targetIdx !== 0) {
                    // Continue smoothly around the perimeter arc back to home station (index 0)
                    actor.wanderIndex = (targetIdx + 1) % activePath.length;
                    actor.wanderTimer = 8.0;
                  } else {
                    // Arrived at scenic waypoint or home station -> transition cleanly to idle
                    actor.wanderState = 'idle';
                    actor.wanderTimer = 3.6 + ((actor.phase * 1.7) % 2.4);
                    const modes: Array<'look' | 'graze' | 'shake'> = ['look', 'graze', 'shake'];
                    actor.idleMode = modes[Math.floor((totalElapsed + actor.phase) * 1.3) % modes.length];
                  }
                } else {
                  const steerDx = dx + steerAvoidX;
                  const steerDz = dz + steerAvoidZ;
                  const desiredYaw = Math.atan2(steerDx, steerDz);
                  let yawDiff = desiredYaw - actor.group.rotation.y;
                  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
                  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
                  turnRateSignal = yawDiff;
                  const turnTightness = isSprinting ? 5.8 : isReturningHome ? 4.4 : 3.4;
                  actor.group.rotation.y += yawDiff * (1 - Math.exp(-turnTightness * dt));

                  const startleSlowFactor =
                    (actor.deerStartleTimer ?? 0) > 0.13 ? 0.35 : 1.0;
                  const targetSpeed = blockedByPeer
                    ? 0
                    : isSprinting
                      ? 4.75 * startleSlowFactor
                      : hasSprintLoop
                        ? THREE.MathUtils.clamp(dist * 1.35, 0.95, 1.85)
                        : (actor.extraBounce ?? 0) > 0.1
                          ? 1.28
                          : 0.92;
                  const accelDamp = isSprinting ? 7.2 : 4.6;
                  curSpeed = THREE.MathUtils.damp(curSpeed, targetSpeed, accelDamp, dt);

                  const step = Math.min(dist, curSpeed * dt);
                  let nx = actor.group.position.x + Math.sin(actor.group.rotation.y) * step;
                  let nz = actor.group.position.z + Math.cos(actor.group.rotation.y) * step;

                  // Smooth collider push-out around trees, central plaza, cabin & village props
                  for (let t = 0; t < treeColliders.length; t++) {
                    const tr = treeColliders[t];
                    const tdx = nx - tr.x;
                    const tdz = nz - tr.z;
                    const tdist = Math.hypot(tdx, tdz);
                    const minD = tr.r + 0.85;
                    if (tdist < minD && tdist > 0.0001) {
                      const push = minD / tdist;
                      nx = tr.x + tdx * push;
                      nz = tr.z + tdz * push;
                    }
                  }
                  if (!isReturningHome || dist > 1.2) {
                    for (let o = 0; o < extraObstacles.length; o++) {
                      const ob = extraObstacles[o];
                      const odx = nx - ob.x;
                      const odz = nz - ob.z;
                      const odist = Math.hypot(odx, odz);
                      const minD = ob.r + 0.66;
                      if (odist < minD && odist > 0.0001) {
                        const push = minD / odist;
                        nx = ob.x + odx * push;
                        nz = ob.z + odz * push;
                      }
                    }
                  }
                  const plazaDist = Math.hypot(nx, nz);
                  if (plazaDist < 6.8 && plazaDist > 0.0001) {
                    const push = 6.8 / plazaDist;
                    nx *= push;
                    nz *= push;
                  }

                  const gy = groundHeightAt(nx, nz);
                  actor.group.position.set(nx, gy, nz);
                  actor.baseY = gy;
                }
              } else {
                curSpeed = THREE.MathUtils.damp(curSpeed, 0, 5.8, dt);
                if (hasSprintLoop && actor.baseRotY !== undefined) {
                  let yawDiff = actor.baseRotY - actor.group.rotation.y;
                  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
                  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
                  actor.group.rotation.y += yawDiff * (1 - Math.exp(-3.8 * dt));
                }
                if ((actor.wanderTimer ?? 0) <= 0) {
                  if (hasSprintLoop) {
                    actor.wanderTimer = 4.2 + ((actor.phase * 1.3) % 2.4);
                    const modes: Array<'look' | 'graze' | 'shake'> = ['graze', 'look', 'shake'];
                    const mIdx = Math.floor((totalElapsed * 0.32 + actor.phase * 1.7) % modes.length);
                    actor.idleMode = modes[mIdx];
                  } else {
                    actor.wanderState = 'walk';
                    actor.wanderIndex = (targetIdx + 1) % activePath.length;
                    actor.wanderTimer = 5.5 + ((actor.phase * 1.3) % 2.5);
                  }
                }
              }
            }

            if ((actor.extraBounce ?? 0) > 0) {
              actor.extraBounce = Math.max(0, (actor.extraBounce ?? 0) - dt * 1.4);
            }

            actor.walkSpeed = curSpeed;
            const moveBlend = Math.min(1, curSpeed / 0.82);
            const targetSprintBlend = isSprinting
              ? 1
              : THREE.MathUtils.clamp((curSpeed - 1.35) / 2.25, 0, 1);
            const sprintBlend = THREE.MathUtils.damp(
              actor.deerSprintBlend ?? 0,
              targetSprintBlend,
              isSprinting ? 8.5 : 5.2,
              dt
            );
            actor.deerSprintBlend = sprintBlend;

            const prevGp = actor.gaitPhase ?? actor.phase;
            const phaseRate = THREE.MathUtils.lerp(4.6, 3.15, sprintBlend);
            actor.gaitPhase = prevGp + curSpeed * phaseRate * dt;
            const gp = actor.gaitPhase;

            // Emit powdery hoof snow kick-up particles at each hoof strike during gallop
            if (sprintBlend > 0.42 && curSpeed > 2.3) {
              const prevBeat = Math.floor(prevGp / (Math.PI * 0.5));
              const curBeat = Math.floor(gp / (Math.PI * 0.5));
              if (curBeat !== prevBeat) {
                const fwdX = Math.sin(actor.group.rotation.y);
                const fwdZ = Math.cos(actor.group.rotation.y);
                spawnDeerHoofDust(
                  actor.group.position.x,
                  actor.group.position.y,
                  actor.group.position.z,
                  fwdX,
                  fwdZ,
                  isLow ? 2 : 3
                );
              }
            }

            // Terrain slope pitch alignment
            const fwdX = Math.sin(actor.group.rotation.y);
            const fwdZ = Math.cos(actor.group.rotation.y);
            const hAhead = groundHeightAt(
              actor.group.position.x + fwdX * 0.48,
              actor.group.position.z + fwdZ * 0.48
            );
            const hBack = groundHeightAt(
              actor.group.position.x - fwdX * 0.48,
              actor.group.position.z - fwdZ * 0.48
            );
            const slopePitch = THREE.MathUtils.clamp(-Math.atan2(hAhead - hBack, 0.96), -0.24, 0.24);

            // 1) Relaxed 4-Beat Walk Gait (with proper swing knee/hock clearance)
            const flP = gp;
            const brP = gp + 0.45;
            const frP = gp + Math.PI;
            const blP = gp + Math.PI + 0.45;

            const walkFlHip = -Math.cos(flP) * 0.36;
            const walkFrHip = -Math.cos(frP) * 0.36;
            const walkBlHip = -Math.cos(blP) * 0.34;
            const walkBrHip = -Math.cos(brP) * 0.34;

            const walkFlKnee = Math.max(0, -Math.sin(flP)) * 0.68 + Math.max(0, Math.sin(flP)) * 0.08;
            const walkFrKnee = Math.max(0, -Math.sin(frP)) * 0.68 + Math.max(0, Math.sin(frP)) * 0.08;
            const walkBlHock = Math.max(0, Math.sin(blP)) * 0.22 - Math.max(0, -Math.sin(blP)) * 0.34;
            const walkBrHock = Math.max(0, Math.sin(brP)) * 0.22 - Math.max(0, -Math.sin(brP)) * 0.34;

            // 2) Full-Power Bounding Rotary Gallop Gait (staggered fore/hind pairs + deep swing tuck)
            const gFlP = gp;
            const gFrP = gp + 0.62;
            const gBlP = gp + Math.PI + 0.24;
            const gBrP = gp + Math.PI + 0.86;

            const evalGallopFrontHip = (p: number) => -Math.cos(p) * 0.78 - 0.04;
            const evalGallopFrontKnee = (p: number) =>
              Math.max(0, -Math.sin(p)) * 1.25 + Math.pow(Math.max(0, Math.sin(p)), 2) * 0.16;
            const evalGallopHindHip = (p: number) => -Math.cos(p) * 0.72 + 0.06;
            const evalGallopHindHock = (p: number) =>
              Math.max(0, Math.sin(p)) * 0.36 - Math.max(0, -Math.sin(p)) * 0.65;

            const moveFlHip = THREE.MathUtils.lerp(walkFlHip, evalGallopFrontHip(gFlP), sprintBlend);
            const moveFrHip = THREE.MathUtils.lerp(walkFrHip, evalGallopFrontHip(gFrP), sprintBlend);
            const moveBlHip = THREE.MathUtils.lerp(walkBlHip, evalGallopHindHip(gBlP), sprintBlend);
            const moveBrHip = THREE.MathUtils.lerp(walkBrHip, evalGallopHindHip(gBrP), sprintBlend);

            const moveFlKnee = THREE.MathUtils.lerp(walkFlKnee, evalGallopFrontKnee(gFlP), sprintBlend);
            const moveFrKnee = THREE.MathUtils.lerp(walkFrKnee, evalGallopFrontKnee(gFrP), sprintBlend);
            const moveBlHock = THREE.MathUtils.lerp(walkBlHock, evalGallopHindHock(gBlP), sprintBlend);
            const moveBrHock = THREE.MathUtils.lerp(walkBrHock, evalGallopHindHock(gBrP), sprintBlend);

            // Expressive Idle Poses (look around, snow grazing, antler shake, ear flicks, tail wags)
            const idleClock = totalElapsed * 1.2 + actor.phase;
            const earFlick = Math.pow(Math.max(0, Math.sin(totalElapsed * 1.55 + actor.phase * 2.1)), 14);
            const grazeWave =
              actor.idleMode === 'graze' && !isCheering && !isSprinting
                ? THREE.MathUtils.smoothstep(Math.sin(idleClock * 0.65), -0.1, 0.75)
                : 0;
            const shakeEnv =
              actor.idleMode === 'shake' && !isSprinting
                ? Math.pow(Math.max(0, Math.sin(totalElapsed * 0.8 + actor.phase)), 6)
                : 0;

            const idleNeckX = isCheering
              ? -0.08 + Math.sin(totalElapsed * 4.5 + actor.phase) * 0.06
              : grazeWave * 0.68 + Math.sin(idleClock * 0.9) * 0.04;
            const idleHeadX = isCheering
              ? -0.12 + Math.sin(totalElapsed * 5.0 + actor.phase) * 0.09
              : grazeWave * 0.22 +
                Math.sin(totalElapsed * 4.6 + actor.phase) * 0.055 * grazeWave +
                Math.sin(idleClock * 1.1) * 0.05;
            const idleHeadY = isCheering
              ? Math.sin(totalElapsed * 2.2 + actor.phase) * 0.16
              : Math.sin(idleClock * 0.52) * 0.32 + Math.sin(idleClock * 2.1) * 0.12 * grazeWave;
            const idleHeadZ =
              Math.sin(idleClock * 0.42 + 1.0) * 0.08 +
              Math.sin(totalElapsed * 13.0 + actor.phase) * 0.18 * shakeEnv;

            // Body suspension bounce, spine bounding pitch & aerodynamic turn bank
            const walkBodyY = Math.abs(Math.sin(gp * 2)) * 0.028;
            const gallopBodyY = 0.03 + Math.pow(Math.abs(Math.sin(gp + 0.35)), 1.35) * 0.145;
            const targetBodyY =
              THREE.MathUtils.lerp(walkBodyY, gallopBodyY, sprintBlend) * moveBlend +
              Math.sin(idleClock * 1.3) * 0.008 * (1 - moveBlend) +
              startleArc * 0.09;

            const targetBank = THREE.MathUtils.clamp(-turnRateSignal * 0.42, -0.24, 0.24) * sprintBlend;
            actor.deerBankAngle = THREE.MathUtils.damp(actor.deerBankAngle ?? 0, targetBank, 8, dt);
            const targetBodyZ = THREE.MathUtils.lerp(
              Math.sin(gp) * 0.032 * moveBlend,
              (actor.deerBankAngle ?? 0) + Math.sin(gp) * 0.022,
              sprintBlend
            );

            const gallopSpinePitch = -Math.cos(gp + 0.25) * 0.16 * sprintBlend * moveBlend;
            const targetBodyX = slopePitch + gallopSpinePitch - startleArc * 0.28;

            // Charging stretched neck + level stabilized head looking into turns
            const moveNeckX = THREE.MathUtils.lerp(
              0.08 + Math.sin(gp * 2 - 0.5) * 0.085,
              0.36 + Math.cos(gp - 0.3) * 0.12,
              sprintBlend
            );
            const moveHeadX = THREE.MathUtils.lerp(
              -0.06 - Math.sin(gp * 2 - 0.5) * 0.055,
              -0.28 - Math.cos(gp - 0.3) * 0.08,
              sprintBlend
            );
            const moveHeadY = THREE.MathUtils.lerp(
              Math.sin(gp) * 0.06,
              THREE.MathUtils.clamp(turnRateSignal * 0.36, -0.32, 0.32),
              sprintBlend
            );
            const moveHeadZ = THREE.MathUtils.lerp(
              Math.cos(gp) * 0.035,
              (actor.deerBankAngle ?? 0) * 0.45,
              sprintBlend
            );

            const targetNeckX = THREE.MathUtils.lerp(idleNeckX, moveNeckX, moveBlend) - startleArc * 0.24;
            const targetHeadX = THREE.MathUtils.lerp(idleHeadX, moveHeadX, moveBlend) + startleArc * 0.12;
            const targetHeadY = THREE.MathUtils.lerp(idleHeadY, moveHeadY, moveBlend);
            const targetHeadZ = THREE.MathUtils.lerp(idleHeadZ, moveHeadZ, moveBlend);

            if (actor.legs) {
              const grazeFrontStance = grazeWave * (1 - moveBlend);
              let flHip = THREE.MathUtils.lerp(0.03 - grazeFrontStance * 0.1, moveFlHip, moveBlend);
              let frHip = THREE.MathUtils.lerp(-0.03 + grazeFrontStance * 0.1, moveFrHip, moveBlend);
              let blHip = THREE.MathUtils.lerp(-0.02, moveBlHip, moveBlend);
              let brHip = THREE.MathUtils.lerp(0.02, moveBrHip, moveBlend);

              let flKnee = moveFlKnee * moveBlend;
              let frKnee = moveFrKnee * moveBlend;
              let blHock = moveBlHock * moveBlend;
              let brHock = moveBrHock * moveBlend;

              if (startleArc > 0.01) {
                flHip = THREE.MathUtils.lerp(flHip, -0.78, startleArc * 0.85);
                frHip = THREE.MathUtils.lerp(frHip, -0.62, startleArc * 0.85);
                blHip = THREE.MathUtils.lerp(blHip, -0.2, startleArc * 0.55);
                brHip = THREE.MathUtils.lerp(brHip, -0.15, startleArc * 0.55);
                flKnee = THREE.MathUtils.lerp(flKnee, 1.15, startleArc * 0.9);
                frKnee = THREE.MathUtils.lerp(frKnee, 0.92, startleArc * 0.9);
                blHock = THREE.MathUtils.lerp(blHock, -0.28, startleArc * 0.55);
                brHock = THREE.MathUtils.lerp(brHock, -0.24, startleArc * 0.55);
              }

              const hipDamp = sprintBlend > 0.2 || startleArc > 0.05 ? 20 : 12;
              const kneeDamp = sprintBlend > 0.2 || startleArc > 0.05 ? 22 : 14;
              actor.legs.fl.upper.rotation.x = THREE.MathUtils.damp(actor.legs.fl.upper.rotation.x, flHip, hipDamp, dt);
              actor.legs.fr.upper.rotation.x = THREE.MathUtils.damp(actor.legs.fr.upper.rotation.x, frHip, hipDamp, dt);
              actor.legs.bl.upper.rotation.x = THREE.MathUtils.damp(actor.legs.bl.upper.rotation.x, blHip, hipDamp, dt);
              actor.legs.br.upper.rotation.x = THREE.MathUtils.damp(actor.legs.br.upper.rotation.x, brHip, hipDamp, dt);

              actor.legs.fl.lower.rotation.x = THREE.MathUtils.damp(actor.legs.fl.lower.rotation.x, flKnee, kneeDamp, dt);
              actor.legs.fr.lower.rotation.x = THREE.MathUtils.damp(actor.legs.fr.lower.rotation.x, frKnee, kneeDamp, dt);
              actor.legs.bl.lower.rotation.x = THREE.MathUtils.damp(actor.legs.bl.lower.rotation.x, blHock, kneeDamp, dt);
              actor.legs.br.lower.rotation.x = THREE.MathUtils.damp(actor.legs.br.lower.rotation.x, brHock, kneeDamp, dt);
            }

            if (actor.bodyGroup) {
              actor.bodyGroup.position.y = THREE.MathUtils.damp(actor.bodyGroup.position.y, targetBodyY, 14, dt);
              actor.bodyGroup.rotation.x = THREE.MathUtils.damp(actor.bodyGroup.rotation.x, targetBodyX, 12, dt);
              actor.bodyGroup.rotation.z = THREE.MathUtils.damp(actor.bodyGroup.rotation.z, targetBodyZ, 11, dt);
            }
            if (actor.neckGroup) {
              actor.neckGroup.rotation.x = THREE.MathUtils.damp(actor.neckGroup.rotation.x, targetNeckX, 10, dt);
            }
            if (actor.headGroup) {
              actor.headGroup.rotation.x = THREE.MathUtils.damp(actor.headGroup.rotation.x, targetHeadX, 11, dt);
              actor.headGroup.rotation.y = THREE.MathUtils.damp(actor.headGroup.rotation.y, targetHeadY, 8, dt);
              actor.headGroup.rotation.z = THREE.MathUtils.damp(actor.headGroup.rotation.z, targetHeadZ, 10, dt);
            }
            if (actor.tailGroup) {
              const tailWag =
                Math.sin(totalElapsed * (7.5 + sprintBlend * 6.5) + actor.phase) *
                  (0.14 * moveBlend + (isCheering ? 0.25 : 0.06)) +
                Math.sin(totalElapsed * 14 + actor.phase) * 0.25 * earFlick;
              actor.tailGroup.rotation.z = tailWag;
              actor.tailGroup.rotation.x = THREE.MathUtils.damp(
                actor.tailGroup.rotation.x,
                -0.88 - sprintBlend * 0.42 + Math.sin(gp * 2) * 0.14 * sprintBlend - startleArc * 0.28,
                12,
                dt
              );
            }
            if (actor.leftEar && actor.rightEar) {
              const earBase = isCheering ? -0.18 : sprintBlend * 0.14;
              const earSweepX = -0.26 * sprintBlend - 0.16 * startleArc;
              actor.leftEar.rotation.x = THREE.MathUtils.damp(actor.leftEar.rotation.x, earSweepX, 12, dt);
              actor.rightEar.rotation.x = THREE.MathUtils.damp(actor.rightEar.rotation.x, earSweepX, 12, dt);
              actor.leftEar.rotation.z = 1.02 + earBase + earFlick * 0.28 + Math.sin(totalElapsed * 12) * 0.2 * shakeEnv;
              actor.rightEar.rotation.z = -1.02 - earBase - earFlick * 0.22 - Math.sin(totalElapsed * 12) * 0.2 * shakeEnv;
            }
          } else if (actor.kind === 'snowman') {
            actor.group.rotation.z = Math.sin(t * 0.5) * 0.03;
          } else if (actor.kind === 'fox') {
            const waypoints = actor.wanderWaypoints;
            let curSpeed = actor.walkSpeed ?? 0;

            if (waypoints && waypoints.length > 1) {
              actor.wanderTimer = (actor.wanderTimer ?? 0) - dt;
              const targetIdx = actor.wanderIndex ?? 0;
              const [tx, tz] = waypoints[targetIdx];
              const dx = tx - actor.group.position.x;
              const dz = tz - actor.group.position.z;
              const dist = Math.hypot(dx, dz);

              if (actor.wanderState === 'walk') {
                if (dist < 0.48 || (actor.wanderTimer ?? 0) <= 0) {
                  // Arrived at clearing or finished prowl -> pause to sniff/scan
                  actor.wanderState = 'idle';
                  actor.wanderTimer = 2.6 + ((actor.phase * 1.4) % 2.2);
                } else {
                  const targetSpeed = (actor.extraBounce ?? 0) > 0.1 ? 2.65 : 1.85;
                  curSpeed = THREE.MathUtils.damp(curSpeed, targetSpeed, 6.2, dt);
                  stepWoodlandMover(actor, tx, tz, curSpeed, 5.6, dt);
                }
              } else {
                curSpeed = THREE.MathUtils.damp(curSpeed, 0, 8.0, dt);
                if ((actor.wanderTimer ?? 0) <= 0) {
                  actor.wanderState = 'walk';
                  actor.wanderIndex = (targetIdx + 1) % waypoints.length;
                  actor.wanderTimer = 7.5 + ((actor.phase * 1.7) % 3.2);
                }
              }
            }

            if ((actor.extraBounce ?? 0) > 0) {
              actor.extraBounce = Math.max(0, (actor.extraBounce ?? 0) - dt * 1.2);
            }

            actor.walkSpeed = curSpeed;
            const moveBlend = Math.min(1, curSpeed / 1.55);
            actor.gaitPhase = (actor.gaitPhase ?? actor.phase) + curSpeed * 6.4 * dt;
            const gp = actor.gaitPhase;

            // Terrain slope pitch alignment
            const fwdX = Math.sin(actor.group.rotation.y);
            const fwdZ = Math.cos(actor.group.rotation.y);
            const hAhead = groundHeightAt(
              actor.group.position.x + fwdX * 0.35,
              actor.group.position.z + fwdZ * 0.35
            );
            const hBack = groundHeightAt(
              actor.group.position.x - fwdX * 0.35,
              actor.group.position.z - fwdZ * 0.35
            );
            const slopePitch = THREE.MathUtils.clamp(-Math.atan2(hAhead - hBack, 0.7), -0.24, 0.24);

            actor.group.position.y = THREE.MathUtils.damp(actor.group.position.y, actor.baseY, 18, dt);

            const foxClock = totalElapsed * 1.35 + actor.phase * 2.3;
            const idleCycle = foxClock % 7.0;
            const isSniffing = !isCheering && moveBlend < 0.2 && idleCycle < 3.4;
            const sniffDip = isSniffing
              ? THREE.MathUtils.smoothstep(Math.sin((idleCycle / 3.4) * Math.PI), 0.0, 0.45)
              : 0;

            // Horizontal quadruped spine with crisp trot suspension & breathing
            if (actor.bodyGroup) {
              const breathe = Math.sin(foxClock * 1.8);
              const trotBobY = Math.abs(Math.sin(gp * 2)) * 0.028 * moveBlend;
              const cheerBounceY = isCheering && moveBlend < 0.2
                ? Math.abs(Math.sin(totalElapsed * 6.5 + actor.phase)) * 0.045
                : 0;
              const targetBodyX =
                slopePitch +
                Math.sin(gp * 2) * 0.045 * moveBlend +
                sniffDip * 0.14 * (1 - moveBlend);

              actor.bodyGroup.position.y = THREE.MathUtils.damp(
                actor.bodyGroup.position.y,
                trotBobY + cheerBounceY,
                16,
                dt
              );
              actor.bodyGroup.scale.y = 1.0 + breathe * 0.018 * (1 - moveBlend);
              actor.bodyGroup.scale.x = 1.0 - breathe * 0.01 * (1 - moveBlend);
              actor.bodyGroup.rotation.x = THREE.MathUtils.damp(actor.bodyGroup.rotation.x, targetBodyX, 12, dt);
              actor.bodyGroup.rotation.z = THREE.MathUtils.damp(
                actor.bodyGroup.rotation.z,
                Math.sin(gp) * 0.038 * moveBlend,
                12,
                dt
              );
            }

            // Articulated 2-joint quadruped trot (diagonal FL/BR & FR/BL + knee/hock swing flexion)
            if (actor.foxLegs) {
              const flP = gp;
              const brP = gp + 0.35;
              const frP = gp + Math.PI;
              const blP = gp + Math.PI + 0.35;

              const evalFrontHip = (p: number) => -Math.cos(p) * 0.50;
              const evalFrontKnee = (p: number) => Math.max(0, -Math.sin(p)) * 0.74;
              const evalHindHip = (p: number) => -Math.cos(p) * 0.46;
              const evalHindHock = (p: number) => -Math.max(0, -Math.sin(p)) * 0.64;

              const idleFrontSpread = sniffDip * 0.12 * (1 - moveBlend);
              actor.foxLegs.fl.upper.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.fl.upper.rotation.x,
                THREE.MathUtils.lerp(-idleFrontSpread, evalFrontHip(flP), moveBlend),
                16,
                dt
              );
              actor.foxLegs.fr.upper.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.fr.upper.rotation.x,
                THREE.MathUtils.lerp(-idleFrontSpread * 0.5, evalFrontHip(frP), moveBlend),
                16,
                dt
              );
              actor.foxLegs.bl.upper.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.bl.upper.rotation.x,
                evalHindHip(blP) * moveBlend,
                16,
                dt
              );
              actor.foxLegs.br.upper.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.br.upper.rotation.x,
                evalHindHip(brP) * moveBlend,
                16,
                dt
              );

              actor.foxLegs.fl.lower.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.fl.lower.rotation.x,
                evalFrontKnee(flP) * moveBlend,
                18,
                dt
              );
              actor.foxLegs.fr.lower.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.fr.lower.rotation.x,
                evalFrontKnee(frP) * moveBlend,
                18,
                dt
              );
              actor.foxLegs.bl.lower.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.bl.lower.rotation.x,
                evalHindHock(blP) * moveBlend,
                18,
                dt
              );
              actor.foxLegs.br.lower.rotation.x = THREE.MathUtils.damp(
                actor.foxLegs.br.lower.rotation.x,
                evalHindHock(brP) * moveBlend,
                18,
                dt
              );
            }

            // Articulated neck & head: steady trail tracking while trotting, curious sniffing/cocking when idle
            const idleHeadYaw = isCheering
              ? Math.sin(totalElapsed * 3.5 + actor.phase) * 0.20
              : Math.sin(foxClock * 0.65) * 0.36 + Math.sin(foxClock * 1.4) * 0.14;
            const idleHeadRoll = isSniffing
              ? Math.sin(foxClock * 2.1) * 0.14
              : Math.sin(foxClock * 0.9 + 1.2) * 0.24;

            if (actor.foxNeck) {
              const idleNeckX = isCheering
                ? -0.10 + Math.sin(totalElapsed * 6.5 + actor.phase) * 0.05
                : sniffDip * 0.56 + Math.sin(foxClock * 1.2) * 0.04;
              const trotNeckX = 0.08 + Math.sin(gp * 2 - 0.4) * 0.06;
              actor.foxNeck.rotation.x = THREE.MathUtils.damp(
                actor.foxNeck.rotation.x,
                THREE.MathUtils.lerp(idleNeckX, trotNeckX, moveBlend),
                12,
                dt
              );
              actor.foxNeck.rotation.y = THREE.MathUtils.damp(
                actor.foxNeck.rotation.y,
                THREE.MathUtils.lerp(idleHeadYaw * 0.35, Math.sin(gp) * 0.05, moveBlend),
                10,
                dt
              );
            }

            if (actor.headGroup) {
              const idleHeadX = isCheering
                ? -0.14 + Math.sin(totalElapsed * 7.0 + actor.phase) * 0.06
                : sniffDip * (0.24 + Math.sin(totalElapsed * 7.5 + actor.phase) * 0.08) - 0.04;
              const trotHeadX = -0.09 - Math.sin(gp * 2 - 0.4) * 0.05;

              actor.headGroup.rotation.y = THREE.MathUtils.damp(
                actor.headGroup.rotation.y,
                THREE.MathUtils.lerp(idleHeadYaw * 0.65, Math.sin(gp) * 0.06, moveBlend),
                11,
                dt
              );
              actor.headGroup.rotation.x = THREE.MathUtils.damp(
                actor.headGroup.rotation.x,
                THREE.MathUtils.lerp(idleHeadX, trotHeadX, moveBlend),
                13,
                dt
              );
              actor.headGroup.rotation.z = THREE.MathUtils.damp(
                actor.headGroup.rotation.z,
                THREE.MathUtils.lerp(idleHeadRoll, Math.cos(gp) * 0.04, moveBlend),
                11,
                dt
              );
            }

            // Streaming fluffy brush tail swish
            if (actor.tailGroup) {
              const tailWagSpeed = isCheering ? 12.0 : 2.6 + moveBlend * 4.4;
              const tailWagAmp = isCheering ? 0.44 : 0.22 + moveBlend * 0.14;
              const tailSwish = Math.sin(totalElapsed * tailWagSpeed + actor.phase) * tailWagAmp;
              const tailLift = isCheering
                ? 0.28 + Math.sin(totalElapsed * 9.0) * 0.08
                : THREE.MathUtils.lerp(
                    0.06 + Math.cos(foxClock * 1.6) * 0.06,
                    0.16 + Math.sin(gp * 2) * 0.07,
                    moveBlend
                  );
              actor.tailGroup.rotation.x = THREE.MathUtils.damp(actor.tailGroup.rotation.x, tailLift, 10, dt);
              actor.tailGroup.rotation.y = THREE.MathUtils.damp(actor.tailGroup.rotation.y, tailSwish, 12, dt);
              actor.tailGroup.rotation.z = THREE.MathUtils.damp(
                actor.tailGroup.rotation.z,
                Math.sin(gp) * 0.08 * moveBlend,
                10,
                dt
              );
            }

            // Independent ear twitches and alert perking
            if (actor.leftEar && actor.rightEar) {
              const flickL = Math.pow(Math.max(0, Math.sin(totalElapsed * 2.1 + actor.phase * 3.7)), 16);
              const flickR = Math.pow(Math.max(0, Math.sin(totalElapsed * 1.8 + actor.phase * 2.3)), 16);
              const earAlert = isCheering || moveBlend > 0.3 ? 0.12 : 0;

              actor.leftEar.rotation.z = 0.26 - earAlert + flickL * 0.22 + Math.sin(foxClock * 1.2) * 0.05;
              actor.rightEar.rotation.z = -0.26 + earAlert - flickR * 0.22 - Math.sin(foxClock * 1.4) * 0.05;
              actor.leftEar.rotation.x = 0.1 - earAlert * 0.5 + flickL * 0.15;
              actor.rightEar.rotation.x = 0.1 - earAlert * 0.5 + flickR * 0.15;
            }
          } else if (actor.kind === 'bunny') {
            const bPhase = actor.phase * 3.1;
            const waypoints = actor.wanderWaypoints;
            let curSpeed = actor.walkSpeed ?? 0;

            let targetHopY = 0;
            let targetBodyRotX = 0;
            let targetBodyScaleY = 1.0;
            let targetBodyScaleZ = 1.0;
            let targetFrontLeftX = 0.25;
            let targetFrontRightX = 0.25;
            let targetHindRotX = 0;
            let targetFootRotX = 0;
            let targetHeadRotX = 0;
            let targetHeadRotY = 0;
            let isPeriscopeIdle = false;

            if (waypoints && waypoints.length > 1) {
              actor.wanderTimer = (actor.wanderTimer ?? 0) - dt;
              const targetIdx = actor.wanderIndex ?? 0;
              const [tx, tz] = waypoints[targetIdx];
              const dx = tx - actor.group.position.x;
              const dz = tz - actor.group.position.z;
              const dist = Math.hypot(dx, dz);

              if (actor.wanderState === 'walk') {
                if (dist < 0.45 || (actor.wanderTimer ?? 0) <= 0) {
                  actor.wanderState = 'idle';
                  actor.wanderTimer = 2.6 + ((actor.phase * 1.5) % 2.4);
                } else {
                  const startled = (actor.extraBounce ?? 0) > 0.1;
                  const hopRate = startled ? 2.45 : 1.85;
                  actor.gaitPhase = (actor.gaitPhase ?? actor.phase) + dt * hopRate;
                  const hopPhase = actor.gaitPhase % 1.0;
                  const baseHopSpeed = startled ? 2.45 : 1.72;
                  const maxHopH = startled ? 0.34 : 0.26;

                  if (hopPhase < 0.18) {
                    // Phase A: Explosive hind takeoff push
                    const u = hopPhase / 0.18;
                    const pushCurve = Math.sin(u * Math.PI * 0.5);
                    curSpeed = THREE.MathUtils.damp(curSpeed, baseHopSpeed * (0.45 + 0.95 * pushCurve), 16, dt);

                    targetHopY = pushCurve * 0.08;
                    targetBodyRotX = -0.34 * pushCurve;
                    targetBodyScaleY = 1.0 + 0.06 * pushCurve;
                    targetBodyScaleZ = 1.0 + 0.10 * pushCurve;
                    targetHindRotX = 0.88 * pushCurve;
                    targetFootRotX = 0.55 * pushCurve;
                    targetFrontLeftX = -0.45 * pushCurve;
                    targetFrontRightX = -0.38 * pushCurve;
                    targetHeadRotX = 0.08 * pushCurve;
                  } else if (hopPhase < 0.52) {
                    // Phase B: Airborne stretch & arc apex
                    const u = (hopPhase - 0.18) / 0.34;
                    const apexSin = Math.sin(u * Math.PI);
                    curSpeed = THREE.MathUtils.damp(curSpeed, baseHopSpeed * (1.25 + 0.35 * apexSin), 14, dt);

                    targetHopY = 0.08 + apexSin * (maxHopH - 0.08);
                    targetBodyRotX = THREE.MathUtils.lerp(-0.32, 0.16, u);
                    targetBodyScaleY = 0.94;
                    targetBodyScaleZ = 1.18;
                    targetHindRotX = THREE.MathUtils.lerp(0.92, 0.65, u);
                    targetFootRotX = THREE.MathUtils.lerp(0.52, 0.32, u);
                    targetFrontLeftX = -0.68;
                    targetFrontRightX = -0.60;
                    targetHeadRotX = -0.10;
                  } else if (hopPhase < 0.76) {
                    // Phase C: Tuck hind legs forward under belly & reach front paws to snow
                    const u = (hopPhase - 0.52) / 0.24;
                    curSpeed = THREE.MathUtils.damp(curSpeed, baseHopSpeed * (1.1 - 0.55 * u), 14, dt);

                    targetHopY = Math.max(0, (1 - u) * (maxHopH * 0.78));
                    targetBodyRotX = THREE.MathUtils.lerp(0.20, 0.08, u);
                    targetBodyScaleY = 0.96;
                    targetBodyScaleZ = THREE.MathUtils.lerp(1.14, 1.04, u);
                    targetHindRotX = THREE.MathUtils.lerp(0.65, -0.54, u);
                    targetFootRotX = THREE.MathUtils.lerp(0.32, 0.36, u);
                    targetFrontLeftX = THREE.MathUtils.lerp(-0.52, 0.32, u);
                    targetFrontRightX = THREE.MathUtils.lerp(-0.46, 0.28, u);
                    targetHeadRotX = THREE.MathUtils.lerp(-0.08, 0.10, u);
                  } else {
                    // Phase D: Cushioned landing compression & coil for next spring
                    const u = (hopPhase - 0.76) / 0.24;
                    curSpeed = THREE.MathUtils.damp(curSpeed, baseHopSpeed * 0.22, 18, dt);

                    targetHopY = 0;
                    targetBodyRotX = 0.08 * (1 - u);
                    targetBodyScaleY = 0.86 + u * 0.12;
                    targetBodyScaleZ = 1.12 - u * 0.10;
                    targetHindRotX = -0.45 * (1 - u * 0.5);
                    targetFootRotX = 0.32 * (1 - u * 0.4);
                    targetFrontLeftX = 0.36 * (1 - u * 0.3);
                    targetFrontRightX = 0.36 * (1 - u * 0.3);
                    targetHeadRotX = 0.06 * (1 - u);
                  }

                  stepWoodlandMover(actor, tx, tz, curSpeed, 7.0, dt);
                }
              } else {
                curSpeed = THREE.MathUtils.damp(curSpeed, 0, 12, dt);
                if ((actor.wanderTimer ?? 0) <= 0) {
                  actor.wanderState = 'walk';
                  actor.wanderIndex = (targetIdx + 1) % waypoints.length;
                  actor.wanderTimer = 6.5 + ((actor.phase * 1.6) % 2.8);
                }
              }
            }

            if ((actor.extraBounce ?? 0) > 0) {
              actor.extraBounce = Math.max(0, (actor.extraBounce ?? 0) - dt * 1.2);
            }

            actor.walkSpeed = curSpeed;
            const isMoving = actor.wanderState === 'walk' && curSpeed > 0.08;

            // Rapid continuous nose twitch & cheek sniffing
            if (actor.noseGroup) {
              const twitch = Math.sin(totalElapsed * 26.0 + bPhase);
              actor.noseGroup.position.y = -0.016 + twitch * 0.005;
              actor.noseGroup.scale.x = 1.0 + twitch * 0.04;
              actor.noseGroup.scale.y = 1.0 - twitch * 0.04;
            }

            // Tail quick wiggles
            if (actor.tailGroup) {
              const tailWiggle = Math.sin(totalElapsed * 18.0 + bPhase) * Math.pow(Math.max(0, Math.sin(totalElapsed * 1.3 + bPhase)), 10) * 0.24;
              actor.tailGroup.rotation.z = tailWiggle;
            }

            if (!isMoving) {
              const cycleTime = (totalElapsed * 0.85 + bPhase) % 7.2;
              if (isCheering) {
                const cheerHopT = (totalElapsed * 4.2 + bPhase) % 1.0;
                const hopSine = Math.sin(cheerHopT * Math.PI);
                targetHopY = hopSine * 0.16;
                targetBodyScaleY = hopSine > 0.1 ? 1.08 : 0.92;
                targetBodyScaleZ = hopSine > 0.1 ? 0.96 : 1.06;
                targetBodyRotX = -0.28;
                targetFrontLeftX = -0.55 + Math.sin(totalElapsed * 12.0) * 0.28;
                targetFrontRightX = -0.55 - Math.sin(totalElapsed * 12.0) * 0.28;
                targetHindRotX = hopSine * 0.45;
                targetFootRotX = hopSine * 0.25;
                targetHeadRotX = -0.15;
              } else if (cycleTime < 2.2) {
                // Whisker & face grooming with alternating front paws
                const groomT = totalElapsed * 11.5 + bPhase;
                targetBodyRotX = -0.20;
                targetHopY = 0.015;
                targetBodyScaleY = 1.03;
                targetFrontLeftX = -1.05 + Math.sin(groomT) * 0.24;
                targetFrontRightX = -1.05 - Math.sin(groomT) * 0.24;
                targetHindRotX = 0.20;
                targetFootRotX = 0.04;
                targetHeadRotX = 0.24 + Math.sin(groomT * 2.0) * 0.07;
                targetHeadRotY = Math.sin(cycleTime * 1.5) * 0.14;
              } else if (cycleTime < 5.0) {
                // Ground sniffing & foraging in the snow
                const sniffT = cycleTime - 2.2;
                targetHeadRotX = 0.14 + Math.sin(sniffT * 6.5) * 0.07;
                targetHeadRotY = Math.sin(sniffT * 1.4) * 0.26;
                targetBodyScaleY = 1.0 + Math.sin(sniffT * 3.0) * 0.02;
                targetFrontLeftX = 0.25 + Math.sin(sniffT * 6.0) * 0.05;
                targetFrontRightX = 0.25 - Math.sin(sniffT * 6.0) * 0.05;
              } else {
                // Tall Periscope Stand with long hind feet planted flat on snow
                isPeriscopeIdle = true;
                targetBodyRotX = -0.44;
                targetHopY = 0.042;
                targetBodyScaleY = 1.06;
                targetBodyScaleZ = 0.96;
                targetFrontLeftX = -0.78;
                targetFrontRightX = -0.78;
                targetHindRotX = 0.38;
                targetFootRotX = 0.06;
                targetHeadRotX = -0.14 + Math.sin(cycleTime * 2.4) * 0.05;
                targetHeadRotY = Math.sin(cycleTime * 1.6) * 0.36;
              }
            }

            actor.group.position.y = THREE.MathUtils.damp(actor.group.position.y, actor.baseY + targetHopY, 22, dt);
            if (actor.bodyGroup) {
              actor.bodyGroup.rotation.x = THREE.MathUtils.damp(actor.bodyGroup.rotation.x, targetBodyRotX, 16, dt);
              actor.bodyGroup.scale.y = THREE.MathUtils.damp(actor.bodyGroup.scale.y, targetBodyScaleY, 18, dt);
              actor.bodyGroup.scale.z = THREE.MathUtils.damp(actor.bodyGroup.scale.z, targetBodyScaleZ, 18, dt);
            }
            if (actor.bunnyFrontLegs) {
              actor.bunnyFrontLegs.left.rotation.x = THREE.MathUtils.damp(
                actor.bunnyFrontLegs.left.rotation.x,
                targetFrontLeftX,
                18,
                dt
              );
              actor.bunnyFrontLegs.right.rotation.x = THREE.MathUtils.damp(
                actor.bunnyFrontLegs.right.rotation.x,
                targetFrontRightX,
                18,
                dt
              );
            } else if (actor.frontPaws) {
              actor.frontPaws.rotation.x = THREE.MathUtils.damp(actor.frontPaws.rotation.x, targetFrontLeftX, 16, dt);
            }
            if (actor.bunnyHindLegs) {
              actor.bunnyHindLegs.left.rotation.x = THREE.MathUtils.damp(
                actor.bunnyHindLegs.left.rotation.x,
                targetHindRotX,
                18,
                dt
              );
              actor.bunnyHindLegs.right.rotation.x = THREE.MathUtils.damp(
                actor.bunnyHindLegs.right.rotation.x,
                targetHindRotX,
                18,
                dt
              );
              actor.bunnyHindLegs.leftFoot.rotation.x = THREE.MathUtils.damp(
                actor.bunnyHindLegs.leftFoot.rotation.x,
                targetFootRotX,
                18,
                dt
              );
              actor.bunnyHindLegs.rightFoot.rotation.x = THREE.MathUtils.damp(
                actor.bunnyHindLegs.rightFoot.rotation.x,
                targetFootRotX,
                18,
                dt
              );
            }
            if (actor.headGroup) {
              actor.headGroup.rotation.x = THREE.MathUtils.damp(actor.headGroup.rotation.x, targetHeadRotX, 14, dt);
              actor.headGroup.rotation.y = THREE.MathUtils.damp(actor.headGroup.rotation.y, targetHeadRotY, 12, dt);
            }

            // Tall ears independent twitch, swivel, & wind sweep during bounds
            if (actor.leftEar && actor.rightEar) {
              const earFlickL = Math.pow(Math.max(0, Math.sin(totalElapsed * 2.3 + bPhase)), 18);
              const earFlickR = Math.pow(Math.max(0, Math.sin(totalElapsed * 1.9 + bPhase * 1.7)), 18);
              const earAlert = (isCheering || isPeriscopeIdle) ? 0.22 : 0;
              const hopEarSweep = isMoving ? -0.28 - Math.min(0.28, targetHopY * 1.2) : 0;

              actor.leftEar.rotation.z = 0.18 - earAlert * 0.5 + earFlickL * 0.25;
              actor.rightEar.rotation.z = -0.32 + earAlert * 0.5 - earFlickR * 0.25;
              actor.leftEar.rotation.x = hopEarSweep;
              actor.rightEar.rotation.x = hopEarSweep;
              actor.leftEar.rotation.y = Math.sin(totalElapsed * 1.4 + bPhase) * 0.18;
              actor.rightEar.rotation.y = Math.cos(totalElapsed * 1.6 + bPhase) * 0.18;
            }
          } else if (actor.kind === 'owl') {
            const oPhase = actor.phase * 2.7;
            if ((actor.owlAlertTimer ?? 0) > 0) {
              actor.owlAlertTimer = Math.max(0, (actor.owlAlertTimer ?? 0) - dt);
            }
            if ((actor.extraBounce ?? 0) > 0) {
              actor.extraBounce = Math.max(0, (actor.extraBounce ?? 0) - dt * 2.4);
            }

            if (actor.owlFlight) {
              const fl = actor.owlFlight;
              if (fl.delay > 0) {
                fl.delay = Math.max(0, fl.delay - dt);
                // Crouch, lean toward takeoff vector & start unfolding wings
                const readyT = 1 - fl.delay / 0.14;
                actor.owlWingFold = THREE.MathUtils.damp(actor.owlWingFold ?? 0, 0.58 * readyT, 20, dt);

                const aimYaw = Math.atan2(fl.c1x - fl.fromX, fl.c1z - fl.fromZ);
                let aimDiff = aimYaw - actor.group.rotation.y;
                while (aimDiff > Math.PI) aimDiff -= Math.PI * 2;
                while (aimDiff < -Math.PI) aimDiff += Math.PI * 2;
                actor.group.rotation.y += aimDiff * Math.min(1, dt * 14);

                if (actor.bodyGroup) {
                  actor.bodyGroup.scale.set(
                    1 + readyT * 0.05,
                    1 - readyT * 0.1,
                    1 + readyT * 0.05
                  );
                  actor.bodyGroup.rotation.x = THREE.MathUtils.damp(
                    actor.bodyGroup.rotation.x,
                    0.26,
                    18,
                    dt
                  );
                }
                const spread = actor.owlWingFold;
                if (actor.leftWing && actor.rightWing) {
                  actor.leftWing.rotation.set(
                    THREE.MathUtils.lerp(0.24, -0.05, spread),
                    THREE.MathUtils.lerp(-0.24, -0.06, spread),
                    THREE.MathUtils.lerp(1.34, -0.58, spread)
                  );
                  actor.rightWing.rotation.set(
                    THREE.MathUtils.lerp(0.24, -0.05, spread),
                    THREE.MathUtils.lerp(0.24, 0.06, spread),
                    THREE.MathUtils.lerp(-1.34, 0.58, spread)
                  );
                }
                if (actor.owlWingOuterL && actor.owlWingOuterR) {
                  actor.owlWingOuterL.rotation.set(
                    0.06 * (1 - spread),
                    THREE.MathUtils.lerp(-0.34, -0.18, spread),
                    THREE.MathUtils.lerp(-0.18, 0.25, spread)
                  );
                  actor.owlWingOuterR.rotation.set(
                    0.06 * (1 - spread),
                    THREE.MathUtils.lerp(0.34, 0.18, spread),
                    THREE.MathUtils.lerp(0.18, -0.25, spread)
                  );
                }
              } else {
                fl.t += dt;
                const u = Math.min(1, fl.t / fl.duration);
                const inv = 1 - u;

                // Cubic Bezier trajectory P0 -> C1 -> C2 -> P3
                const b0 = inv * inv * inv;
                const b1 = 3 * inv * inv * u;
                const b2 = 3 * inv * u * u;
                const b3 = u * u * u;

                const curX = b0 * fl.fromX + b1 * fl.c1x + b2 * fl.c2x + b3 * fl.toX;
                const curY = b0 * fl.fromY + b1 * fl.c1y + b2 * fl.c2y + b3 * fl.toY;
                const curZ = b0 * fl.fromZ + b1 * fl.c1z + b2 * fl.c2z + b3 * fl.toZ;
                actor.group.position.set(curX, curY, curZ);

                // Exact analytic Bezier tangent for natural forward-facing flight yaw
                const d0 = -3 * inv * inv;
                const d1 = 3 * inv * inv - 6 * inv * u;
                const d2 = 6 * inv * u - 3 * u * u;
                const d3 = 3 * u * u;
                const tanX = d0 * fl.fromX + d1 * fl.c1x + d2 * fl.c2x + d3 * fl.toX;
                const tanY = d0 * fl.fromY + d1 * fl.c1y + d2 * fl.c2y + d3 * fl.toY;
                const tanZ = d0 * fl.fromZ + d1 * fl.c1z + d2 * fl.c2z + d3 * fl.toZ;

                const travelYaw = Math.atan2(tanX, tanZ);
                const landBlend = THREE.MathUtils.smoothstep(u, 0.78, 1.0);
                let yawDiff = fl.toRotY - travelYaw;
                while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
                while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
                actor.group.rotation.y = travelYaw + yawDiff * landBlend;

                // Aerodynamic body pitch: forward cruise tilt -> upright landing brake flare
                const flatTan = Math.max(0.25, Math.hypot(tanX, tanZ));
                const climbAngle = Math.atan2(tanY, flatTan);
                const cruisePitch = THREE.MathUtils.clamp(-0.34 - climbAngle * 0.25, -0.52, -0.16);
                const flareEnv = THREE.MathUtils.smoothstep(u, 0.7, 0.96);
                const targetBodyPitch = THREE.MathUtils.lerp(cruisePitch, 0.36, flareEnv);
                const bankEnv = Math.sin(Math.PI * u);
                const bankRoll =
                  fl.bankSide * 0.22 * bankEnv * (1 - THREE.MathUtils.smoothstep(u, 0.65, 0.92));

                if (actor.bodyGroup) {
                  actor.bodyGroup.scale.set(1, 1, 1);
                  actor.bodyGroup.rotation.x = THREE.MathUtils.damp(
                    actor.bodyGroup.rotation.x,
                    targetBodyPitch,
                    12,
                    dt
                  );
                  actor.bodyGroup.rotation.z = THREE.MathUtils.damp(
                    actor.bodyGroup.rotation.z,
                    bankRoll,
                    10,
                    dt
                  );
                }

                // Owl stabilizes head level toward landing perch (vestibulo-ocular reflex)
                if (actor.headGroup) {
                  actor.headGroup.rotation.x = THREE.MathUtils.damp(
                    actor.headGroup.rotation.x,
                    -targetBodyPitch * 0.82 - 0.06,
                    14,
                    dt
                  );
                  actor.headGroup.rotation.y = THREE.MathUtils.damp(
                    actor.headGroup.rotation.y,
                    0,
                    12,
                    dt
                  );
                  actor.headGroup.rotation.z = THREE.MathUtils.damp(
                    actor.headGroup.rotation.z,
                    -bankRoll * 0.68,
                    12,
                    dt
                  );
                  actor.headGroup.position.y = 0.455;
                }

                // Asymmetric Bird Wingbeat Cycle: strong fast downstroke (42%) + feathered upstroke (58%)
                // Phase 1 (u 0..0.44): climb flaps | Phase 2 (u 0.44..0.72): silent glide | Phase 3 (u 0.72..1): braking flaps
                const glideEnv =
                  THREE.MathUtils.smoothstep(u, 0.4, 0.5) *
                  (1 - THREE.MathUtils.smoothstep(u, 0.68, 0.78));
                const flapAmp = 1 - glideEnv * 0.92;
                const brakeBoost = THREE.MathUtils.smoothstep(u, 0.72, 0.9) * (1 - THREE.MathUtils.smoothstep(u, 0.92, 1.0));

                const flapFreq = 18.5 + brakeBoost * 5.0;
                const rawPhase = fl.startFlap + fl.t * flapFreq;
                const cycle = ((rawPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2);

                let stroke = 0; // +1 at top of upstroke, -1 at bottom of downstroke
                let isUpstroke = 0;
                if (cycle < 0.42) {
                  const s = cycle / 0.42;
                  stroke = Math.cos(s * Math.PI);
                  isUpstroke = 0;
                } else {
                  const s = (cycle - 0.42) / 0.58;
                  stroke = -Math.cos(s * Math.PI);
                  isUpstroke = Math.sin(s * Math.PI);
                }

                const spreadTarget = 1 - THREE.MathUtils.smoothstep(u, 0.91, 1.0);
                actor.owlWingFold = THREE.MathUtils.damp(
                  actor.owlWingFold ?? 1,
                  spreadTarget,
                  18,
                  dt
                );
                const sp = actor.owlWingFold;

                // Flap angle around horizontal flight plane (positive = UP, negative = DOWN)
                const glideDihedral = 0.16 * glideEnv;
                const flapAngle =
                  (0.1 + stroke * 0.62 * flapAmp + glideDihedral) * (1 - brakeBoost * 0.15);
                const wingPitch =
                  (0.12 - isUpstroke * 0.34 * flapAmp) * (1 - glideEnv * 0.7) -
                  brakeBoost * 0.25;
                const wingSweep = 0.08 + glideEnv * 0.14 + isUpstroke * 0.12 * flapAmp;
                const wristBend =
                  (stroke * 0.24 - isUpstroke * 0.58) * flapAmp + 0.06 * glideEnv;
                const wristSweep = 0.06 + isUpstroke * 0.34 * flapAmp + glideEnv * 0.08;

                if (actor.leftWing && actor.rightWing) {
                  actor.leftWing.rotation.set(
                    THREE.MathUtils.lerp(0.24, wingPitch, sp),
                    THREE.MathUtils.lerp(-0.24, -wingSweep, sp),
                    THREE.MathUtils.lerp(1.34, -flapAngle, sp)
                  );
                  actor.rightWing.rotation.set(
                    THREE.MathUtils.lerp(0.24, wingPitch, sp),
                    THREE.MathUtils.lerp(0.24, wingSweep, sp),
                    THREE.MathUtils.lerp(-1.34, flapAngle, sp)
                  );
                }
                if (actor.owlWingOuterL && actor.owlWingOuterR) {
                  actor.owlWingOuterL.rotation.set(
                    0.06 * (1 - sp),
                    THREE.MathUtils.lerp(-0.34, -wristSweep, sp),
                    THREE.MathUtils.lerp(-0.18, -wristBend, sp)
                  );
                  actor.owlWingOuterR.rotation.set(
                    0.06 * (1 - sp),
                    THREE.MathUtils.lerp(0.34, wristSweep, sp),
                    THREE.MathUtils.lerp(0.18, wristBend, sp)
                  );
                }

                // Tail fans wide during glide and pitches down as airbrake during landing flare
                if (actor.tailGroup) {
                  const tailSpread = 1 + 0.52 * sp * (0.65 + 0.35 * glideEnv + 0.25 * flareEnv);
                  actor.tailGroup.scale.set(tailSpread, 1, 1);
                  actor.tailGroup.rotation.x = 0.32 + 0.22 * sp + flareEnv * 0.36;
                }

                // Talons tuck cleanly backward during cruise (+0.78), then swing forward (-0.64) to grasp perch
                if (actor.owlLegsGroup) {
                  const legPose = THREE.MathUtils.lerp(
                    0.78,
                    -0.64,
                    THREE.MathUtils.smoothstep(u, 0.68, 0.94)
                  );
                  actor.owlLegsGroup.rotation.x = legPose * (1 - THREE.MathUtils.smoothstep(u, 0.94, 1.0));
                }

                if (actor.leftEar && actor.rightEar) {
                  actor.leftEar.rotation.x = -0.24 - 0.35 * sp;
                  actor.rightEar.rotation.x = -0.24 - 0.35 * sp;
                }

                if (u >= 1) {
                  actor.group.position.set(fl.toX, fl.toY, fl.toZ);
                  actor.group.rotation.y = fl.toRotY;
                  actor.baseY = fl.toY;
                  actor.baseRotY = fl.toRotY;
                  actor.extraBounce = 0.72;
                  actor.owlWingFold = 0.18;
                  actor.owlFlight = null;
                  if (actor.tailGroup) actor.tailGroup.scale.set(1, 1, 1);
                  if (actor.owlLegsGroup) actor.owlLegsGroup.rotation.x = 0;
                  if (actor.bodyGroup) actor.bodyGroup.rotation.set(0, 0, 0);
                }
              }
            } else {
              const owlTime = totalElapsed * 0.6 + oPhase;

              // Staccato saccadic head turns: discrete gaze targets with rapid snap transitions
              const stepIndex = Math.floor(owlTime);
              const stepFrac = owlTime - stepIndex;
              const gazeAngles = [0, 0.58, -0.72, 1.15, -0.32, 0.46, -1.05, 0];
              const fromAngle = gazeAngles[stepIndex % gazeAngles.length];
              const toAngle = gazeAngles[(stepIndex + 1) % gazeAngles.length];

              // Snap transition in first 20% of window, then freeze and focus
              const snapT = THREE.MathUtils.smoothstep(stepFrac, 0.0, 0.2);
              const saccadicYaw = THREE.MathUtils.lerp(fromAngle, toAngle, snapT);

              // Depth-judging curious head bob & head tilt
              const bobCycle = Math.sin(totalElapsed * 1.55 + oPhase);
              const headBobY = 0.455 + (Math.abs(bobCycle) > 0.72 ? Math.sin(totalElapsed * 4.4) * 0.014 : 0);
              const headTiltZ = Math.sin(totalElapsed * 1.05 + oPhase) * 0.14;
              const headPitchX = -0.04 + Math.sin(totalElapsed * 2.1 + oPhase) * 0.05;

              const landDip = Math.sin((actor.extraBounce ?? 0) * Math.PI) * 0.045;
              actor.group.position.y = actor.baseY - landDip * 0.35;

              if (actor.headGroup) {
                const targetYaw = isCheering ? Math.sin(totalElapsed * 4.5) * 0.24 : saccadicYaw;
                const targetPitch = isCheering ? -0.14 : headPitchX;
                actor.headGroup.rotation.y = THREE.MathUtils.damp(actor.headGroup.rotation.y, targetYaw, 14, dt);
                actor.headGroup.rotation.x = THREE.MathUtils.damp(actor.headGroup.rotation.x, targetPitch, 12, dt);
                actor.headGroup.rotation.z = THREE.MathUtils.damp(actor.headGroup.rotation.z, headTiltZ, 10, dt);
                actor.headGroup.position.y = THREE.MathUtils.damp(actor.headGroup.position.y, headBobY - landDip * 0.4, 14, dt);
              }

              // Natural eyelid blink every ~3.4s (with occasional cozy double-blink)
              if (actor.leftEyelid && actor.rightEyelid) {
                const blinkPhase = (totalElapsed + oPhase * 1.3) % 3.4;
                const blinkA = blinkPhase < 0.18 ? Math.sin((blinkPhase / 0.18) * Math.PI) : 0;
                const blinkB =
                  blinkPhase > 0.28 && blinkPhase < 0.44 && Math.floor((totalElapsed + oPhase) / 3.4) % 3 === 0
                    ? Math.sin(((blinkPhase - 0.28) / 0.16) * Math.PI)
                    : 0;
                const lidRot = THREE.MathUtils.lerp(-1.04, 0.64, Math.max(blinkA, blinkB));
                actor.leftEyelid.rotation.x = lidRot;
                actor.rightEyelid.rotation.x = lidRot;
              }

              // Expressive ear tufts (perk upright when alert or cheering)
              if (actor.leftEar && actor.rightEar) {
                const alertAmt = Math.min(1, (actor.owlAlertTimer ?? 0) * 1.4 + (isCheering ? 0.65 : 0));
                const earTwitch = Math.pow(Math.max(0, Math.sin(totalElapsed * 2.1 + oPhase)), 18) * 0.14;
                actor.leftEar.rotation.z = THREE.MathUtils.damp(actor.leftEar.rotation.z, 0.44 - alertAmt * 0.22 - earTwitch, 12, dt);
                actor.rightEar.rotation.z = THREE.MathUtils.damp(actor.rightEar.rotation.z, -0.44 + alertAmt * 0.22 + earTwitch, 12, dt);
                actor.leftEar.rotation.x = THREE.MathUtils.damp(actor.leftEar.rotation.x, -0.24 + alertAmt * 0.18, 12, dt);
                actor.rightEar.rotation.x = THREE.MathUtils.damp(actor.rightEar.rotation.x, -0.24 + alertAmt * 0.18, 12, dt);
              }

              // Feather mantle breathing & landing settle
              if (actor.bodyGroup) {
                const breathe = Math.sin(totalElapsed * 1.5 + oPhase);
                actor.bodyGroup.scale.y = 1.0 + breathe * 0.02 - landDip * 1.2;
                actor.bodyGroup.scale.x = 1.0 - breathe * 0.012 + landDip * 0.8;
                actor.bodyGroup.rotation.x = THREE.MathUtils.damp(actor.bodyGroup.rotation.x, 0.05, 12, dt);
                actor.bodyGroup.rotation.z = THREE.MathUtils.damp(actor.bodyGroup.rotation.z, 0, 12, dt);
              }

              // Wing ruffle / flutter cycle smoothly unfolding from perched side-tuck pose
              if (actor.leftWing && actor.rightWing) {
                const ruffleSignal = Math.sin(totalElapsed * 0.52 + oPhase);
                const ruffleEnv = THREE.MathUtils.smoothstep(ruffleSignal, 0.7, 0.96);
                const ruffleFlutter = Math.max(0, Math.sin(totalElapsed * 14.0)) * 0.18 * ruffleEnv;
                const landSettleWing = (actor.extraBounce ?? 0) * 0.25;
                const cheerFlutter = isCheering ? 0.28 + Math.sin(totalElapsed * 11.0 + oPhase) * 0.16 : 0;

                const targetSpread = Math.min(0.65, ruffleFlutter + cheerFlutter + landSettleWing);
                actor.owlWingFold = THREE.MathUtils.damp(actor.owlWingFold ?? 0, targetSpread, 12, dt);
                const sp = actor.owlWingFold;

                actor.leftWing.rotation.x = THREE.MathUtils.lerp(0.24, 0.02, sp);
                actor.rightWing.rotation.x = THREE.MathUtils.lerp(0.24, 0.02, sp);
                actor.leftWing.rotation.y = THREE.MathUtils.lerp(-0.24, -0.08, sp);
                actor.rightWing.rotation.y = THREE.MathUtils.lerp(0.24, 0.08, sp);
                actor.leftWing.rotation.z = THREE.MathUtils.lerp(1.34, 0.18, sp);
                actor.rightWing.rotation.z = THREE.MathUtils.lerp(-1.34, -0.18, sp);

                if (actor.owlWingOuterL && actor.owlWingOuterR) {
                  actor.owlWingOuterL.rotation.set(
                    0.06 * (1 - sp),
                    THREE.MathUtils.lerp(-0.34, -0.12, sp),
                    THREE.MathUtils.lerp(-0.18, 0.06, sp)
                  );
                  actor.owlWingOuterR.rotation.set(
                    0.06 * (1 - sp),
                    THREE.MathUtils.lerp(0.34, 0.12, sp),
                    THREE.MathUtils.lerp(0.18, -0.06, sp)
                  );
                }
              }

              if (actor.tailGroup) {
                actor.tailGroup.scale.set(1, 1, 1);
                actor.tailGroup.rotation.x = THREE.MathUtils.damp(
                  actor.tailGroup.rotation.x,
                  0.3 + Math.sin(totalElapsed * 1.5 + oPhase) * 0.04,
                  10,
                  dt
                );
              }
              if (actor.owlLegsGroup) {
                actor.owlLegsGroup.rotation.x = THREE.MathUtils.damp(actor.owlLegsGroup.rotation.x, 0, 14, dt);
              }
            }
          }
        }

        // Occasional natural autonomous owl perch hop to an empty perch when all owls are resting
        owlAutoHopTimer -= dt;
        if (owlAutoHopTimer <= 0) {
          owlAutoHopTimer = 18.0 + Math.random() * 9.0;
          if (owlActors.every((o) => !o.owlFlight)) {
            const mover = owlActors[Math.floor(Math.random() * owlActors.length)];
            const freeIndices: number[] = [];
            for (let pIdx = 0; pIdx < owlPerches.length; pIdx++) {
              if (!owlActors.some((o) => o.owlPerchIndex === pIdx)) freeIndices.push(pIdx);
            }
            if (mover && freeIndices.length > 0) {
              const targetIdx = freeIndices[Math.floor(Math.random() * freeIndices.length)];
              const target = owlPerches[targetIdx];
              const bankSide = target.x - mover.group.position.x >= 0 ? 1 : -1;
              launchOwlFlight(mover, targetIdx, 0.14, bankSide, 0);
            }
          }
        }

        // Spatial proximity creature vocalizations (only active once audio is unlocked)
        if (roletaAudio.isReady()) {
          const isFestiveNow = spinPhase === 'spinning' || celebrateTimer > 0;
          for (let i = 0; i < animatedActors.length; i++) {
            const actor = animatedActors[i];
            if (actor.kind === 'snowman') continue;

            actorSoundTimers[i] -= dt;
            if (actor.kind === 'owl' && actor.owlFlight && actorSoundTimers[i] > 0.65) {
              actorSoundTimers[i] = 0.35;
            }
            if (actorSoundTimers[i] <= 0) {
              if (actor.kind === 'elf') {
                actorSoundTimers[i] = isFestiveNow
                  ? 1.4 + Math.random() * 1.6
                  : 2.3 + Math.random() * 3.1;
              } else if (actor.kind === 'reindeer') {
                actorSoundTimers[i] =
                  actor.wanderState === 'walk'
                    ? 1.8 + Math.random() * 2.0
                    : 2.9 + Math.random() * 3.8;
              } else if (actor.kind === 'fox') {
                actorSoundTimers[i] = 2.8 + Math.random() * 4.0;
              } else if (actor.kind === 'bunny') {
                actorSoundTimers[i] =
                  actor.wanderState === 'walk'
                    ? 1.7 + Math.random() * 2.0
                    : 2.4 + Math.random() * 3.4;
              } else if (actor.kind === 'owl') {
                actorSoundTimers[i] = actor.owlFlight
                  ? 0.55 + Math.random() * 0.35
                  : 4.2 + Math.random() * 5.0;
              }
              triggerActorSoundNow(actor, false, isFestiveNow);
            }
          }

          hearthCrackleTimer -= dt;
          if (hearthCrackleTimer <= 0) {
            hearthCrackleTimer = 0.52 + Math.random() * 0.68;
            const fireSp = computeSpatialPointAudio(fireX, fireY + 0.45, fireZ, 1.8, 10.5);
            if (fireSp) {
              roletaAudio.playCampfireCrackle(fireSp.pan, fireSp.vol);
            }
          }

          wheelSparkleTimer -= dt;
          if (wheelSparkleTimer <= 0) {
            wheelSparkleTimer = isFestiveNow ? 2.6 + Math.random() * 2.2 : 5.4 + Math.random() * 4.5;
            const wheelSp = computeSpatialPointAudio(0, 3.2, 0, 3.2, 13.0);
            if (wheelSp) {
              roletaAudio.playMagicalSparkle(wheelSp.pan, wheelSp.vol * (isFestiveNow ? 1.0 : 0.72));
            }
          }
        }

        // 4. Falling snow particles, cabin chimney smoke & slow drifting perimeter winter mist
        cabin.updateSmoke(totalElapsed);
        mistPoints.rotation.y = totalElapsed * 0.014;

        // Direct typed-array iteration for falling snow (zero method calls per particle)
        for (let i = 0; i < snowCount; i++) {
          const idx = i * 3;
          snowPositions[idx + 1] -= snowSpeeds[i] * dt;
          snowPositions[idx] += Math.sin(totalElapsed * 0.9 + i) * 0.12 * dt;
          if (snowPositions[idx + 1] < 0) snowPositions[idx + 1] = 14;
        }
        (snowGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

        let anyDeerDustMoved = false;
        for (let i = 0; i < deerDustCount; i++) {
          if (deerDustLives[i] <= 0) continue;
          anyDeerDustMoved = true;
          deerDustLives[i] = Math.max(0, deerDustLives[i] - dt);
          const p3 = i * 3;
          if (deerDustLives[i] <= 0) {
            deerDustPositions[p3 + 1] = -999;
          } else {
            deerDustVelocities[p3 + 1] -= 7.8 * dt;
            deerDustPositions[p3] += deerDustVelocities[p3] * dt;
            deerDustPositions[p3 + 1] += deerDustVelocities[p3 + 1] * dt;
            deerDustPositions[p3 + 2] += deerDustVelocities[p3 + 2] * dt;
          }
        }
        if (anyDeerDustMoved) {
          (deerDustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        }

        frameCount++;
        if (isLow) {
          keyLight.shadow.autoUpdate =
            spinPhase === 'spinning' || spinPhase === 'windup' || frameCount % 2 === 0;
        }

        // 5. First-person locomotion & snowball simulation OR OrbitControls preset transitions
        firstPerson.update(
          dt,
          totalElapsed,
          !uiBlockedRef.current
        );

        if (
          !uiBlockedRef.current &&
          firstPerson.isActive() &&
          giftRevealRig.isOpen() &&
          giftRevealRig.getOpenElapsed() > 1.6 &&
          firstPerson.isMoving()
        ) {
          revealWalkTimer += dt;
          if (revealWalkTimer >= 0.35) {
            revealWalkTimer = 0;
            onDismissRevealRef.current?.();
          }
        } else {
          revealWalkTimer = 0;
        }

        if (!firstPerson.isActive()) {
          if (cameraTransitioning) {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 7, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 7, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 7, dt);

            controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetCamLook.x, 7, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetCamLook.y, 7, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetCamLook.z, 7, dt);

            if (
              camera.position.distanceTo(_targetCamPos) < 0.02 &&
              controls.target.distanceTo(_targetCamLook) < 0.02
            ) {
              camera.position.copy(_targetCamPos);
              controls.target.copy(_targetCamLook);
              cameraTransitioning = false;
            }
          }
          controls.update();
        }

        giftRevealRig.update(dt, totalElapsed, camera.aspect, pointerNdcX, pointerNdcY);
        renderer.render(scene, camera);

        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
      }

      actionsRef.current = {
        spin: () => {
          if (spinPhase !== 'idle' || slicesRef.current.length === 0) return;
          giftRevealRig.close();
          controls.enabled = !firstPerson.isActive() && !uiBlockedRef.current;
          spinPhase = 'windup';
          spinWindupTime = 0;
          celebrateTimer = 0;
          roletaAudio.playUiClick();
          onSpinStartRef.current();
        },
        setCameraPreset: (preset) => {
          firstPerson.setActive(false);
          if (document.pointerLockElement === renderer.domElement) {
            document.exitPointerLock?.();
          }
          controls.enabled = !uiBlockedRef.current;
          const p = CAMERA_PRESETS[preset];
          _targetCamPos.set(...p.pos);
          _targetCamLook.set(...p.target);
          cameraTransitioning = true;
        },
        setFirstPersonKey: (code, down) => {
          firstPerson.setKey(code, down);
        },
        triggerFirstPersonThrow: () => {
          firstPerson.triggerThrow(0, 0);
        },
        setCameraMode: (mode) => {
          const nextFp = mode === 'firstPerson';
          const wasFirstPerson = firstPerson.isActive();
          firstPerson.setActive(nextFp);
          if (!nextFp && document.pointerLockElement === renderer.domElement) {
            document.exitPointerLock?.();
          }
          controls.enabled = !nextFp && !uiBlockedRef.current;
          if (!nextFp) {
            if (wasFirstPerson) {
              const p = CAMERA_PRESETS.front;
              _targetCamPos.set(...p.pos);
              _targetCamLook.set(...p.target);
              controls.target.set(...p.target);

              const distFromWheel = Math.hypot(camera.position.x, camera.position.z);
              if (camera.position.z < 1.5 || distFromWheel > 15.5) {
                camera.position.set(
                  THREE.MathUtils.clamp(camera.position.x * 0.25, -4.5, 4.5),
                  4.1,
                  13.2
                );
              }
              controls.update();
              cameraTransitioning = true;
            }
          } else {
            cameraTransitioning = false;
          }
        },
        setQualityMode: (mode) => {
          qualityModeRef.current = mode;
          const isLowMode = mode === 'low' || isSoftwareGl;
          renderer.setPixelRatio(isLowMode ? 1.0 : hw.recommendedPixelRatio);
          const w = container.clientWidth || window.innerWidth;
          const h = container.clientHeight || window.innerHeight;
          renderer.setSize(w, h);
          const newShadowRes = isLowMode ? 512 : 1024;
          keyLight.shadow.mapSize.width = newShadowRes;
          keyLight.shadow.mapSize.height = newShadowRes;
          keyLight.shadow.bias = isLowMode ? -0.0008 : -0.0005;
          keyLight.shadow.normalBias = isLowMode ? 0.025 : 0.02;
          keyLight.shadow.map?.dispose();
          keyLight.shadow.map = null;
        },
        setUiBlocked: (blocked) => {
          if (blocked) {
            firstPerson.clearKeys();
            isDraggingLook = false;
            controls.enabled = false;
            if (document.pointerLockElement === renderer.domElement) {
              document.exitPointerLock?.();
            }
          } else {
            controls.enabled = !firstPerson.isActive();
          }
        },
        exportGlb: async () => {
          const exporter = new GLTFExporter();
          await new Promise<void>((resolve, reject) => {
            exporter.parse(
              dioramaGroup,
              (result) => {
                const blob =
                  result instanceof ArrayBuffer
                    ? new Blob([result], { type: 'model/gltf-binary' })
                    : new Blob([JSON.stringify(result, null, 2)], { type: 'model/gltf+json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download =
                  result instanceof ArrayBuffer ? 'roleta-natalina.glb' : 'roleta-natalina.gltf';
                link.click();
                URL.revokeObjectURL(url);
                resolve();
              },
              (err) => reject(err),
              { binary: true }
            );
          });
        },
        exportPng: () => {
          renderer.render(scene, camera);
          const dataUrl = renderer.domElement.toDataURL('image/png');
          const link = document.createElement('a');
          link.href = dataUrl;
          link.download = 'roleta-natalina.png';
          link.click();
        },
        syncSlices: (next) => {
          wheelRig.updateSlices(next, maxAniso);
          lastSectorIndex = getCurrentSliceIndex(wheelAngle, next.length);
        },
        setRevealWinner: (next) => {
          revealWalkTimer = 0;
          if (next) {
            controls.enabled = false;
            isDraggingLook = false;
            camera.updateMatrixWorld();
            const wheelHubCam = new THREE.Vector3(0, 3.52, 0.48);
            camera.worldToLocal(wheelHubCam);
            giftRevealRig.open(next, wheelHubCam);
          } else {
            controls.enabled = !firstPerson.isActive() && !uiBlockedRef.current;
            giftRevealRig.close();
          }
        },
      };

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        controls.removeEventListener('start', handleControlsStart);
        controls.dispose();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('contextmenu', onContextMenu);
        document.removeEventListener('pointerlockchange', onPointerLockChange);
        document.removeEventListener('pointerlockerror', onPointerLockError);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onWindowBlur);
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock?.();
        }
        renderer.domElement.style.cursor = '';
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

        firstPerson.dispose();
        roletaAudio.stopAmbient();
        auroraSky.dispose();
        cabin.dispose();
        hitchStation.dispose();
        villagePathway.dispose();
        wheelRig.dispose();
        giftRevealRig.dispose();
        pineArchetypes.forEach((a) => a.dispose());
        groundGeo.dispose();
        mistGeo.dispose();
        mistPointsMat.dispose();
        snowGeo.dispose();
        snowPointsMat.dispose();
        deerDustGeo.dispose();
        deerDustMat.dispose();
        walnutTex.dispose();
        barkTex.dispose();
        stumpTopTex.dispose();
        candyTex.dispose();
        snowFlakeTex.dispose();
        mistTex.dispose();
        extraTextures.forEach((t) => t.dispose());
        elfDisposables.forEach((d) => d.dispose());
        treeExtraMats.forEach((m) => m.dispose());
        Object.values(sharedMats).forEach((m) => {
          if (Array.isArray(m)) m.forEach((sub) => sub.dispose());
          else m.dispose();
        });
        envTarget.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
        actionsRef.current = null;
      };
    }, []);

    return (
      <div className="relative h-full w-full">
        <div
          ref={mountRef}
          className={`h-full w-full ${
            cameraMode === 'firstPerson'
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
          }`}
        />
        {webglError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#06151c] p-6">
            <div className="max-w-md rounded-xl border border-white/15 bg-[#121e24] p-6 text-center">
              <h2 className="font-display text-lg font-semibold text-white">
                Cena 3D indisponível
              </h2>
              <p className="mt-2 text-sm text-slate-300">{webglError}</p>
            </div>
          </div>
        )}
      </div>
    );
  }
);
