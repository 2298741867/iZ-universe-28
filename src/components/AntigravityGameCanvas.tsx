import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { audioSynth } from '../utils/audio';
import { polluxVoice, VoiceActionType } from '../services/voiceAssistant';
import { livePilotClient, LiveConnectionState } from '../services/livePilotVoice';
import {
  createCompositeShip,
  createProceduralHullTexture,
  createProceduralPlanetTexture,
  createProceduralShieldHexTexture,
  isRendererSoftwareWebGL,
  ShieldRefractionShader,
} from '../services/threeHelpers';
import {
  Zap,
  Play,
  RotateCcw,
  Target,
  Award,
  ArrowRight,
  X,
  Sliders,
  HardDrive,
  Mic,
  MicOff,
  HelpCircle,
  Radio,
  Trophy,
  VolumeX,
  Volume2,
  Medal,
  Globe,
  Flame,
  Lock,
  Crosshair,
} from 'lucide-react';
import { CAMPAIGN_SECTORS, getSectorDefinition } from '../services/expansion';

interface AntigravityRunSnapshot {
  score: number;
  distance: number;
  nearMisses: number;
  coresDestroyed: number;
  shieldRepels: number;
  difficultyTier: number;
}

function getSectorTargets(level: number) {
  const def = getSectorDefinition(level);
  return {
    coresTarget: def.coresTarget,
    distanceTarget: def.distanceTarget,
  };
}

interface AntigravityGameCanvasProps {
  onScoreUpdate?: (
    score: number,
    distance: number,
    nearMisses: number,
    difficultyTier?: number,
    coresDestroyed?: number,
    shieldRepels?: number
  ) => void;
  onRunStart?: () => void;
  onRunEnd?: (snapshot: AntigravityRunSnapshot) => void;
  onSectorCleared?: (clearedSector: number, snapshot: AntigravityRunSnapshot) => void;
  onOpenWorldExpeditions?: () => void;
  worldsUnlocked?: boolean;
  sectorLevel?: number;
  expansionUnlocked?: boolean;
  onOpenExpansionStore?: () => void;
  isFullscreen?: boolean;
  onOpenCopilot?: () => void;
  onSaveToDrive?: () => void;
  onOpenLeaderboard?: () => void;
  onOpenMedals?: () => void;
  unlockedMedalCount?: number;
  totalMedalCount?: number;
}

// Pre-allocated scratch math helpers outside the 60fps loop (zero GC allocations)
const _vec3 = new THREE.Vector3();
const _pullDir = new THREE.Vector3();
const _toShip = new THREE.Vector3();
const _planeIntersect = new THREE.Vector3();
const _planeY0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _mouse = new THREE.Vector2();
const _projVec = new THREE.Vector3();

const SHIELD_PARTICLE_COUNT = 160;

interface LaserBolt {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  alive: boolean;
  life: number;
}

interface ExplosionDebris {
  points: THREE.Points;
  velocities: Float32Array;
  life: number;
  maxLife: number;
}

interface WellObject {
  id: string;
  type: 'standard' | 'pulsing' | 'binary' | 'tutorial_target';
  group: THREE.Group;
  core: THREE.Mesh;
  disk: THREE.Mesh;
  torusRing?: THREE.Mesh;
  core1?: THREE.Mesh;
  core2?: THREE.Mesh;
  orbitRadius?: number;
  orbitAngle?: number;
  pulsePhase?: number;
  pulseSpeed?: number;
  mass: number;
  health: number;
  maxHealth: number;
  passed: boolean;
  nearMissTriggered: boolean;
  repelCounted?: boolean;
  rotationSpeed: number;
}

interface MissileObject {
  group: THREE.Group;
  velocity: THREE.Vector3;
  targetId: string | null;
  life: number;
}

export const AntigravityGameCanvas: React.FC<AntigravityGameCanvasProps> = ({
  onScoreUpdate,
  onRunStart,
  onRunEnd,
  onSectorCleared,
  onOpenWorldExpeditions,
  worldsUnlocked = false,
  sectorLevel: propSectorLevel = 1,
  expansionUnlocked = false,
  onOpenExpansionStore,
  isFullscreen = false,
  onOpenCopilot,
  onSaveToDrive,
  onOpenLeaderboard,
  onOpenMedals,
  unlockedMedalCount = 0,
  totalMedalCount = 12,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // React state for HUD
  const [isPlaying, setIsPlaying] = useState(false);
  const [isGameOver, setIsGameOver] = useState(false);
  const [isLevelComplete, setIsLevelComplete] = useState(false);
  const [activeSector, setActiveSector] = useState(propSectorLevel);
  const [score, setScore] = useState(0);
  const [distance, setDistance] = useState(0);
  const [nearMisses, setNearMisses] = useState(0);
  const [coresDestroyed, setCoresDestroyed] = useState(0);
  const [missileAmmo, setMissileAmmo] = useState(4);
  const [missileLocked, setMissileLocked] = useState(false);
  const [shieldEnergy, setShieldEnergy] = useState(1.0);
  const [shieldActive, setShieldActive] = useState(false);
  const [shieldDepleted, setShieldDepleted] = useState(false);
  const [shieldHardened, setShieldHardened] = useState(false);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [edgeFlash, setEdgeFlash] = useState<'near-miss' | 'danger' | 'shield' | 'laser' | null>(null);

  // Audio settings panel
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  const [masterVol, setMasterVol] = useState(0.8);
  const [musicVol, setMusicVol] = useState(0.55);
  const [sfxVol, setSfxVol] = useState(0.75);

  // Tutorial state
  const [isTutorialActive, setIsTutorialActive] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [tutorialProgress, setTutorialProgress] = useState(0);

  // Live Gemini Pilot Voice (gemini-3.8-live) & Fallback Speech Comms state
  const [liveState, setLiveState] = useState<LiveConnectionState>('disconnected');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isVoiceSpeaking, setIsVoiceSpeaking] = useState(false);
  const [pilotTranscript, setPilotTranscript] = useState('');
  const [polluxVoiceReply, setPolluxVoiceReply] = useState<string | null>(null);
  const [voiceBadge, setVoiceBadge] = useState<string | null>(null);
  const [showVoiceHelp, setShowVoiceHelp] = useState(false);

  const isVoiceActive = liveState === 'connected' || liveState === 'connecting';

  // Mutable refs for 60fps loop
  const stateRef = useRef({
    running: false,
    score: 0,
    distance: 0,
    nearMisses: 0,
    coresDestroyed: 0,
    shieldRepels: 0,
    distanceScoreSteps: 0,
    shieldEnergy: 1.0,
    shieldActive: false,
    shieldDepleted: false,
    wasShieldActive: false,
    wasShieldFull: true,
    shieldHardeningTimer: 1.1, // temporary hardening glow on start / activation / full recharge
    shieldShockwaveProgress: -1,
    repulsionForceRatio: 0,
    distortionSmoothed: 0,
    chromaticSmoothed: 0,
    gameTime: 0,
    difficultyTier: 1,
    sectorLevel: propSectorLevel,
    scrollSpeed: 14.0,
    gravityG: 32.0,
    spawnTimer: 0,
    spawnInterval: 2.2,
    lastSurgeTime: 0,
    highScore: 0,
    cameraShake: 0,
    // Tutorial tracking
    isTutorial: false,
    tutorialStep: 1,
    tutorialProgress: 0,
    tutorialTargetsDestroyed: 0,
    steerLeftDone: false,
    steerRightDone: false,
    shieldHoldTime: 0,
    missileAmmo: 4,
    missileRegenTimer: 0,
    lockedWellId: null as string | null,
  });

  const shipTargetRef = useRef(new THREE.Vector3(0, 0, 3));
  const fireLaserRef = useRef<() => void>(() => {});
  const fireMissilesRef = useRef<() => void>(() => {});
  const triggerRestartRef = useRef<(isTut?: boolean, nextSector?: number) => void>(() => {});
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;
  const onRunStartRef = useRef(onRunStart);
  onRunStartRef.current = onRunStart;
  const onRunEndRef = useRef(onRunEnd);
  onRunEndRef.current = onRunEnd;
  const onSectorClearedRef = useRef(onSectorCleared);
  onSectorClearedRef.current = onSectorCleared;
  const sectorPropRef = useRef(propSectorLevel);
  sectorPropRef.current = propSectorLevel;
  const expansionUnlockedRef = useRef(expansionUnlocked);
  expansionUnlockedRef.current = expansionUnlocked;
  const onOpenExpansionStoreRef = useRef(onOpenExpansionStore);
  onOpenExpansionStoreRef.current = onOpenExpansionStore;

  useEffect(() => {
    if (!stateRef.current.running) {
      const clampedSector =
        propSectorLevel >= 4 && !expansionUnlocked ? 3 : Math.max(1, propSectorLevel);
      stateRef.current.sectorLevel = clampedSector;
      setActiveSector(clampedSector);
    }
  }, [propSectorLevel, expansionUnlocked]);

  const activateShield = useCallback((active: boolean) => {
    const s = stateRef.current;
    if (active) {
      if (!s.shieldDepleted && s.shieldEnergy > 0) {
        if (!s.shieldActive) {
          s.shieldHardeningTimer = Math.max(s.shieldHardeningTimer, 0.85);
          s.shieldShockwaveProgress = 0.01;
        }
        s.shieldActive = true;
        setShieldActive(true);
      }
    } else {
      s.shieldActive = false;
      setShieldActive(false);
    }
  }, []);

  const handleToggleVoice = useCallback(() => {
    setLiveError(null);
    if (livePilotClient.getState() === 'connected' || livePilotClient.getState() === 'connecting') {
      livePilotClient.disconnect();
      polluxVoice.stopComms();
      setPilotTranscript('');
      setPolluxVoiceReply(null);
      setVoiceBadge(null);
      return;
    }

    // Connect directly to Gemini Live API (gemini-3.8-live) for real-time voice conversation
    setVoiceBadge('GEMINI LIVE');
    void livePilotClient.connect();
  }, []);

  const handleToggleMicMute = useCallback(() => {
    const next = !livePilotClient.isMicMuted();
    livePilotClient.setMicMuted(next);
    setIsMicMuted(next);
  }, []);

  // Wire Live Voice & Legacy Quick Command Handlers
  useEffect(() => {
    const getTelemetry = () => ({
      score: stateRef.current.score,
      distance: stateRef.current.distance,
      nearMisses: stateRef.current.nearMisses,
      shieldEnergy: stateRef.current.shieldEnergy,
      speed: stateRef.current.scrollSpeed,
      difficultyTier: stateRef.current.difficultyTier,
      isGameOver: !stateRef.current.running,
    });

    const executeAction = (action: VoiceActionType) => {
      if (action === 'FIRE_LASERS') {
        fireLaserRef.current();
      } else if (action === 'FIRE_MISSILES') {
        fireMissilesRef.current();
      } else if (action === 'ACTIVATE_SHIELD') {
        activateShield(true);
      } else if (action === 'DEACTIVATE_SHIELD') {
        activateShield(false);
      } else if (action === 'RELAUNCH_GAME') {
        triggerRestartRef.current(false);
      } else if (action === 'SAVE_TO_DRIVE' && onSaveToDrive) {
        onSaveToDrive();
      } else if (action === 'TOGGLE_AUDIO') {
        audioSynth.toggle();
      }
    };

    livePilotClient.setTelemetryProvider(getTelemetry);
    livePilotClient.setActionHandler(executeAction);

    polluxVoice.setTelemetryProvider(getTelemetry);
    polluxVoice.setActionHandlers({
      onFireLasers: () => fireLaserRef.current(),
      onTriggerShield: (active) => activateShield(active),
      onRelaunchGame: () => triggerRestartRef.current(false),
      onSaveToDrive: () => {
        if (onSaveToDrive) onSaveToDrive();
      },
      onToggleAudio: () => {
        audioSynth.toggle();
      },
    });

    const unsubState = livePilotClient.onStateChange((state, err) => {
      setLiveState(state);
      if (state === 'error' && err) {
        setLiveError(err);
      }
    });

    const unsubLiveSpeak = livePilotClient.onSpeakingChange((speaking) => {
      setIsVoiceSpeaking(speaking);
    });

    let polluxBuffer = '';
    const unsubLiveTranscript = livePilotClient.onTranscript((ev) => {
      if (ev.speaker === 'pilot' && ev.text) {
        setPilotTranscript(ev.text);
      } else if (ev.speaker === 'pollux') {
        if (ev.text) {
          polluxBuffer += ev.text;
          setPolluxVoiceReply(polluxBuffer.trim());
        }
        if (ev.isFinal) {
          const captured = polluxBuffer.trim();
          polluxBuffer = '';
          window.setTimeout(() => {
            setPolluxVoiceReply((prev) => (prev === captured ? null : prev));
          }, 8000);
        }
      }
    });

    const unsubBadge = livePilotClient.onActionBadge((_action, label) => {
      setVoiceBadge(label);
      window.setTimeout(() => {
        setVoiceBadge((prev) => (prev === label ? 'GEMINI LIVE' : prev));
      }, 3000);
    });

    return () => {
      unsubState();
      unsubLiveSpeak();
      unsubLiveTranscript();
      unsubBadge();
    };
  }, [activateShield, onSaveToDrive]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;

    // 1. Scene Setup with horizon-matched FogExp2
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030612);
    scene.fog = new THREE.FogExp2(0x030612, 0.015);

    const camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 150);
    const originalCameraPos = new THREE.Vector3(0, 7.5, 11);
    camera.position.copy(originalCameraPos);
    camera.lookAt(0, 0, -2);

    let frameId = 0;
    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    let isSoftwareGl = false;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      const gl = renderer.getContext();
      if (!gl || gl.isContextLost()) {
        renderer.dispose();
        throw new Error('WebGL graphics context could not be initialized.');
      }
      isSoftwareGl = isRendererSoftwareWebGL(renderer);
      renderer.setSize(width, height);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.2;
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      mount.appendChild(renderer.domElement);
      setWebglError(null);
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'WebGL context could not be initialized on this device.'
      );
      return;
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      setWebglError('WebGL graphics context was lost or blocked by the browser.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    // Studio RoomEnvironment reflection map (guarded so driver issues never break initialization)
    let envTarget: THREE.WebGLRenderTarget | null = null;
    try {
      if (!renderer.getContext().isContextLost()) {
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        pmremGenerator.dispose();
      }
    } catch {
      envTarget = null;
    }

    // Warm Key Light + Cool Hemisphere Fill + Cosmic Rim Light
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe6cc, 1.85);
    keyLight.position.set(8, 16, 10);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -14;
      keyLight.shadow.camera.right = 14;
      keyLight.shadow.camera.top = 14;
      keyLight.shadow.camera.bottom = -14;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 42;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa855f7, 1.35);
    rimLight.position.set(-8, -4, -12);
    scene.add(rimLight);

    // Post-processing Composer with UnsignedByte FBO and self-contained ACES+sRGB ShieldRefractionShader
    let composerRenderTarget: THREE.WebGLRenderTarget | null = null;
    let composer: EffectComposer | null = null;
    let refractionPass: ShaderPass | null = null;
    if (!isSoftwareGl) {
      try {
        composerRenderTarget = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
          type: THREE.UnsignedByteType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
        });
        composer = new EffectComposer(renderer, composerRenderTarget);
        composer.addPass(new RenderPass(scene, camera));
        refractionPass = new ShaderPass(ShieldRefractionShader);
        composer.addPass(refractionPass);
      } catch {
        composerRenderTarget?.dispose();
        composerRenderTarget = null;
        composer = null;
        refractionPass = null;
      }
    }

    // Procedural Textures (zero external URLs)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const hullTex = createProceduralHullTexture(maxAniso);
    const shieldHexTex = createProceduralShieldHexTexture(maxAniso);
    const planetTexStandard = createProceduralPlanetTexture('#1e1b4b', '#4338ca', maxAniso);
    const planetTexPulsing = createProceduralPlanetTexture('#451a03', '#d97706', maxAniso);
    const planetTexBinary = createProceduralPlanetTexture('#500724', '#db2777', maxAniso);
    const planetTexTutorial = createProceduralPlanetTexture('#064e3b', '#10b981', maxAniso);

    // Procedural Starfield
    const starCount = 1500;
    const starGeometry = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);

    for (let i = 0; i < starCount; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 90;
      starPositions[i * 3 + 1] = (Math.random() - 0.2) * 45;
      starPositions[i * 3 + 2] = (Math.random() - 0.5) * 120;

      const r = Math.random();
      if (r < 0.45) {
        starColors[i * 3] = 0.4;
        starColors[i * 3 + 1] = 0.8;
        starColors[i * 3 + 2] = 1.0;
      } else if (r < 0.75) {
        starColors[i * 3] = 0.8;
        starColors[i * 3 + 1] = 0.45;
        starColors[i * 3 + 2] = 1.0;
      } else {
        starColors[i * 3] = 1.0;
        starColors[i * 3 + 1] = 1.0;
        starColors[i * 3 + 2] = 1.0;
      }
    }
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

    const starMaterial = new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
    });
    const starField = new THREE.Points(starGeometry, starMaterial);
    scene.add(starField);

    // Warping Flight Floor Grid on Y = -2
    const gridHelper = new THREE.GridHelper(90, 45, 0x38bdf8, 0x1e293b);
    gridHelper.position.y = -2;
    if (gridHelper.material instanceof THREE.Material) {
      gridHelper.material.transparent = true;
      gridHelper.material.opacity = 0.35;
    }
    scene.add(gridHelper);

    // Composite 10-part Procedural AGP-1 Starcraft
    const ship = createCompositeShip(hullTex, shieldHexTex, isSoftwareGl);
    const {
      shipGroup,
      fuselageMat,
      wingMat,
      capacitorMat,
      hardeningShell,
      hardeningShellMat,
      shieldSphere,
      shieldSphereMat,
      shieldAura,
      shieldAuraMat,
      shieldRing,
      shieldRingMat,
      rPlume,
      lPlume,
    } = ship;
    scene.add(shipGroup);
    shipGroup.position.set(0, 0, 3);

    // Dynamic Antigravity Shield Repulsion Particle System (Pre-allocated buffers, zero GC)
    const shieldParticlePositions = new Float32Array(SHIELD_PARTICLE_COUNT * 3);
    const shieldParticleVelocities = new Float32Array(SHIELD_PARTICLE_COUNT * 3);
    const shieldParticleAges = new Float32Array(SHIELD_PARTICLE_COUNT);
    const shieldParticleColors = new Float32Array(SHIELD_PARTICLE_COUNT * 3);

    for (let i = 0; i < SHIELD_PARTICLE_COUNT; i++) {
      shieldParticleAges[i] = Math.random(); // Stagger lifetimes
      shieldParticlePositions[i * 3] = 0;
      shieldParticlePositions[i * 3 + 1] = -999; // hidden until spawned
      shieldParticlePositions[i * 3 + 2] = 0;
      shieldParticleColors[i * 3] = 0.22;
      shieldParticleColors[i * 3 + 1] = 0.78;
      shieldParticleColors[i * 3 + 2] = 1.0;
    }

    const shieldParticleGeom = new THREE.BufferGeometry();
    const shieldPosAttr = new THREE.BufferAttribute(shieldParticlePositions, 3);
    const shieldColAttr = new THREE.BufferAttribute(shieldParticleColors, 3);
    shieldParticleGeom.setAttribute('position', shieldPosAttr);
    shieldParticleGeom.setAttribute('color', shieldColAttr);

    const shieldParticleMat = new THREE.PointsMaterial({
      size: 0.26,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shieldParticles = new THREE.Points(shieldParticleGeom, shieldParticleMat);
    shieldParticles.frustumCulled = false;
    scene.add(shieldParticles);

    const respawnShieldParticle = (idx: number, targetWell?: WellObject) => {
      const i3 = idx * 3;
      const angle = Math.random() * Math.PI * 2;
      const startR = 0.9 + Math.random() * 0.6;
      const sx = shipGroup.position.x + Math.cos(angle) * startR;
      const sy = shipGroup.position.y + (Math.random() - 0.5) * 0.45;
      const sz = shipGroup.position.z + Math.sin(angle) * startR;

      shieldParticlePositions[i3] = sx;
      shieldParticlePositions[i3 + 1] = sy;
      shieldParticlePositions[i3 + 2] = sz;
      shieldParticleAges[idx] = 0;

      if (targetWell) {
        // Aim energetic plasma-graviton surge directly toward repelled gravity well
        let dx = targetWell.group.position.x - sx;
        let dz = targetWell.group.position.z - sz;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len;
        dz /= len;
        const speed = 11.5 + Math.random() * 8.5;
        shieldParticleVelocities[i3] = dx * speed + (Math.random() - 0.5) * 2.5;
        shieldParticleVelocities[i3 + 1] = (Math.random() - 0.5) * 2.2;
        shieldParticleVelocities[i3 + 2] = dz * speed + (Math.random() - 0.5) * 2.5;
        // Bright electric indigo/white spark tint when actively repelling
        shieldParticleColors[i3] = 0.55;
        shieldParticleColors[i3 + 1] = 0.9;
        shieldParticleColors[i3 + 2] = 1.0;
      } else {
        const speed = 6.5 + Math.random() * 5.0;
        shieldParticleVelocities[i3] = Math.cos(angle) * speed;
        shieldParticleVelocities[i3 + 1] = (Math.random() - 0.5) * 1.6;
        shieldParticleVelocities[i3 + 2] = Math.sin(angle) * speed;
        shieldParticleColors[i3] = 0.22;
        shieldParticleColors[i3 + 1] = 0.72;
        shieldParticleColors[i3 + 2] = 0.98;
      }
    };

    // Physics & Combat Arrays
    const gravVelocity = new THREE.Vector3(0, 0, 0);
    const activeLasers: LaserBolt[] = [];
    const activeMissiles: MissileObject[] = [];
    const activeExplosions: ExplosionDebris[] = [];
    const gravityWells: WellObject[] = [];

    const laserGeom = new THREE.CylinderGeometry(0.06, 0.06, 1.4, 8);
    laserGeom.rotateX(Math.PI / 2);
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      blending: THREE.AdditiveBlending,
    });

    const missileBodyGeom = new THREE.ConeGeometry(0.16, 0.85, 8);
    missileBodyGeom.rotateX(Math.PI / 2);
    const missileBodyMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      metalness: 0.75,
      roughness: 0.25,
    });
    const missileGlowGeom = new THREE.SphereGeometry(0.14, 8, 8);
    const missileGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff6b00,
      blending: THREE.AdditiveBlending,
    });

    const lockReticleGeom = new THREE.RingGeometry(1.45, 1.72, 24);
    lockReticleGeom.rotateX(-Math.PI / 2);
    const lockReticleMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
    });
    const lockReticleMesh = new THREE.Mesh(lockReticleGeom, lockReticleMat);
    lockReticleMesh.visible = false;
    scene.add(lockReticleMesh);

    const findBestSeekerTarget = (preferIndex = 0): WellObject | null => {
      const ahead = gravityWells
        .filter((w) => w.group.position.z < shipGroup.position.z + 2.5)
        .sort(
          (a, b) =>
            a.group.position.distanceToSquared(shipGroup.position) -
            b.group.position.distanceToSquared(shipGroup.position)
        );
      if (ahead.length === 0) return null;
      return ahead[preferIndex] ?? ahead[0] ?? null;
    };

    const fireLasers = () => {
      if (!stateRef.current.running) return;
      audioSynth.playLaserShot();
      setEdgeFlash('laser');
      window.setTimeout(() => setEdgeFlash(null), 80);

      [-1.4, 1.4].forEach((xOffset) => {
        const mesh = new THREE.Mesh(laserGeom, laserMat);
        mesh.position.set(shipGroup.position.x + xOffset, shipGroup.position.y, shipGroup.position.z - 0.8);
        scene.add(mesh);
        activeLasers.push({
          mesh,
          velocity: new THREE.Vector3(0, 0, -48.0),
          alive: true,
          life: 0,
        });
      });

      if (stateRef.current.isTutorial && stateRef.current.tutorialStep === 4) {
        stateRef.current.tutorialProgress = Math.min(100, stateRef.current.tutorialProgress + 15);
        setTutorialProgress(stateRef.current.tutorialProgress);
      }
    };
    fireLaserRef.current = fireLasers;

    const fireMissiles = () => {
      const s = stateRef.current;
      if (!s.running) return;
      if (!expansionUnlockedRef.current) {
        onOpenExpansionStoreRef.current?.();
        return;
      }
      if (s.missileAmmo <= 0) return;

      s.missileAmmo -= 1;
      setMissileAmmo(s.missileAmmo);
      audioSynth.playMissileLaunch();
      setEdgeFlash('laser');
      window.setTimeout(() => setEdgeFlash(null), 120);

      const targets = [findBestSeekerTarget(0), findBestSeekerTarget(1)];
      [-1.25, 1.25].forEach((xOffset, idx) => {
        const mGroup = new THREE.Group();
        const body = new THREE.Mesh(missileBodyGeom, missileBodyMat);
        const glow = new THREE.Mesh(missileGlowGeom, missileGlowMat);
        glow.position.z = -0.45;
        mGroup.add(body);
        mGroup.add(glow);
        mGroup.position.set(
          shipGroup.position.x + xOffset,
          shipGroup.position.y + 0.15,
          shipGroup.position.z - 0.6
        );
        scene.add(mGroup);
        activeMissiles.push({
          group: mGroup,
          velocity: new THREE.Vector3(xOffset * 3.8, 0.3, -24.0),
          targetId: targets[idx]?.id ?? null,
          life: 0,
        });
      });
    };
    fireMissilesRef.current = fireMissiles;

    function createExplosion(pos: THREE.Vector3, colorHex: number = 0x38bdf8) {
      const pCount = 60;
      const geom = new THREE.BufferGeometry();
      const positions = new Float32Array(pCount * 3);
      const velocities = new Float32Array(pCount * 3);

      for (let i = 0; i < pCount; i++) {
        positions[i * 3] = pos.x;
        positions[i * 3 + 1] = pos.y;
        positions[i * 3 + 2] = pos.z;

        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI;
        const speed = 4.0 + Math.random() * 9.0;

        velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
        velocities[i * 3 + 1] = Math.cos(phi) * speed * 0.4;
        velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
      }

      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.28,
        color: colorHex,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
      });

      const points = new THREE.Points(geom, mat);
      scene.add(points);
      activeExplosions.push({ points, velocities, life: 0, maxLife: 0.65 });
    }

    // Composite Multi-Part Gravity Wells (Core + Relativistic Photon Ring + Beveled Accretion Torus)
    function createWell(
      type: 'standard' | 'pulsing' | 'binary' | 'tutorial_target',
      x: number,
      z: number
    ): WellObject {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const wellId = 'well_' + Math.random().toString(36).substring(2, 9);

      if (type === 'binary') {
        const orbitRadius = 1.6;
        const coreGeom = new THREE.SphereGeometry(0.85, 18, 18);
        const coreMat = new THREE.MeshStandardMaterial({
          color: 0x1e1b4b,
          map: planetTexBinary,
          roughness: 0.45,
          metalness: 0.65,
          emissive: 0x831843,
          emissiveIntensity: 0.35,
        });

        const core1 = new THREE.Mesh(coreGeom, coreMat);
        core1.position.x = orbitRadius;
        group.add(core1);

        const core2 = new THREE.Mesh(coreGeom, coreMat);
        core2.position.x = -orbitRadius;
        group.add(core2);

        const torusGeom = new THREE.TorusGeometry(2.35, 0.08, 10, 40);
        torusGeom.rotateX(Math.PI / 2);
        const torusMat = new THREE.MeshStandardMaterial({
          color: 0xf472b6,
          emissive: 0xec4899,
          emissiveIntensity: 0.8,
          metalness: 0.85,
          roughness: 0.2,
        });
        const torusRing = new THREE.Mesh(torusGeom, torusMat);
        group.add(torusRing);

        const diskGeom = new THREE.RingGeometry(0.85, 3.8, 32);
        diskGeom.rotateX(-Math.PI / 2);
        const diskMat = new THREE.MeshBasicMaterial({
          color: 0xec4899,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
        });
        const disk = new THREE.Mesh(diskGeom, diskMat);
        group.add(disk);

        scene.add(group);
        return {
          id: wellId,
          type: 'binary',
          group,
          core: core1,
          disk,
          torusRing,
          core1,
          core2,
          orbitRadius,
          orbitAngle: 0,
          mass: 1.5,
          health: 5,
          maxHealth: 5,
          passed: false,
          nearMissTriggered: false,
          rotationSpeed: 3.0,
        };
      }

      const coreRadius = type === 'tutorial_target' ? 1.2 : 1.0;
      const tex =
        type === 'tutorial_target'
          ? planetTexTutorial
          : type === 'pulsing'
            ? planetTexPulsing
            : planetTexStandard;
      const emissiveHex =
        type === 'tutorial_target' ? 0x10b981 : type === 'pulsing' ? 0xd97706 : 0x4f46e5;

      const coreGeom = new THREE.SphereGeometry(coreRadius, 22, 20);
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        map: tex,
        roughness: 0.4,
        metalness: 0.72,
        emissive: emissiveHex,
        emissiveIntensity: 0.35,
      });
      const core = new THREE.Mesh(coreGeom, coreMat);
      group.add(core);

      const rimGeom = new THREE.RingGeometry(coreRadius - 0.02, coreRadius + 0.14, 32);
      rimGeom.rotateX(-Math.PI / 2);
      const rimColor = type === 'tutorial_target' ? 0x10b981 : 0xf43f5e;
      const rimMat = new THREE.MeshBasicMaterial({
        color: rimColor,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const rim = new THREE.Mesh(rimGeom, rimMat);
      group.add(rim);

      let diskColor = 0x818cf8;
      if (type === 'pulsing') diskColor = 0xf59e0b;
      if (type === 'tutorial_target') diskColor = 0x34d399;

      const torusGeom = new THREE.TorusGeometry(coreRadius + 1.25, 0.07, 10, 36);
      torusGeom.rotateX(Math.PI / 2);
      const torusMat = new THREE.MeshStandardMaterial({
        color: diskColor,
        emissive: diskColor,
        emissiveIntensity: 0.6,
        metalness: 0.85,
        roughness: 0.2,
      });
      const torusRing = new THREE.Mesh(torusGeom, torusMat);
      group.add(torusRing);

      const diskGeom = new THREE.RingGeometry(coreRadius + 0.15, coreRadius + 2.4, 32);
      diskGeom.rotateX(-Math.PI / 2);
      const diskMat = new THREE.MeshBasicMaterial({
        color: diskColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
      });
      const disk = new THREE.Mesh(diskGeom, diskMat);
      group.add(disk);

      scene.add(group);
      return {
        id: wellId,
        type,
        group,
        core,
        disk,
        torusRing,
        mass: type === 'tutorial_target' ? 0.7 : 1.0,
        health: type === 'pulsing' ? 4 : type === 'tutorial_target' ? 2 : 3,
        maxHealth: type === 'pulsing' ? 4 : type === 'tutorial_target' ? 2 : 3,
        pulsePhase: Math.random() * Math.PI * 2,
        pulseSpeed: 4.0,
        passed: false,
        nearMissTriggered: false,
        rotationSpeed: 2.2 + Math.random() * 1.5,
      };
    }

    function spawnNextWell() {
      const spawnZ = -55.0;
      const spawnX = (Math.random() - 0.5) * 14.0;
      const curScore = stateRef.current.score;

      let type: 'standard' | 'pulsing' | 'binary' = 'standard';
      if (curScore >= 50 && Math.random() < 0.4) {
        type = 'binary';
      } else if (curScore >= 10 && Math.random() < 0.45) {
        type = 'pulsing';
      }

      gravityWells.push(createWell(type, spawnX, spawnZ));
    }

    // Raycaster onto Y=0 flight plane
    const raycaster = new THREE.Raycaster();
    const handlePointerMove = (clientX: number, clientY: number) => {
      const rect = mount.getBoundingClientRect();
      _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_mouse, camera);
      if (raycaster.ray.intersectPlane(_planeY0, _planeIntersect)) {
        shipTargetRef.current.x = THREE.MathUtils.clamp(_planeIntersect.x, -8.0, 8.0);
        shipTargetRef.current.z = THREE.MathUtils.clamp(_planeIntersect.z, -4.0, 6.0);

        if (stateRef.current.isTutorial && stateRef.current.tutorialStep === 1) {
          if (shipTargetRef.current.x < -3.0) stateRef.current.steerLeftDone = true;
          if (shipTargetRef.current.x > 3.0) stateRef.current.steerRightDone = true;

          let prog = 0;
          if (stateRef.current.steerLeftDone) prog += 50;
          if (stateRef.current.steerRightDone) prog += 50;
          stateRef.current.tutorialProgress = prog;
          setTutorialProgress(prog);

          if (prog >= 100) {
            audioSynth.playStepChime();
            stateRef.current.tutorialStep = 2;
            stateRef.current.tutorialProgress = 0;
            setTutorialStep(2);
            setTutorialProgress(0);
            gravityWells.push(createWell('standard', 0, -45.0));
          }
        }
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (stateRef.current.running) handlePointerMove(e.clientX, e.clientY);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!stateRef.current.running) return;
      if (e.button === 0) fireLasers();
      else if (e.button === 2) fireMissiles();
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const onTouchMove = (e: TouchEvent) => {
      if (stateRef.current.running && e.touches.length > 0) {
        handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        activateShield(true);
      }
      if (e.code === 'KeyF' || e.code === 'KeyZ') {
        fireLasers();
      }
      if (e.code === 'KeyH' && !e.repeat) {
        fireMissiles();
      }
      if (e.code === 'KeyV' && !e.repeat) {
        handleToggleVoice();
      }
      if (e.code === 'KeyM' && !e.repeat) {
        audioSynth.toggle();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        activateShield(false);
      }
    };

    mount.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const restart = (isTut: boolean = false, nextSector?: number) => {
      const requestedSector = Math.max(1, nextSector ?? sectorPropRef.current ?? 1);
      if (!isTut && requestedSector >= 4 && !expansionUnlockedRef.current) {
        onOpenExpansionStoreRef.current?.();
        return;
      }

      for (const well of gravityWells) scene.remove(well.group);
      gravityWells.length = 0;
      for (const laser of activeLasers) scene.remove(laser.mesh);
      activeLasers.length = 0;
      for (const missile of activeMissiles) scene.remove(missile.group);
      activeMissiles.length = 0;
      for (const exp of activeExplosions) scene.remove(exp.points);
      activeExplosions.length = 0;
      lockReticleMesh.visible = false;

      onRunStartRef.current?.();

      const chosenSector = requestedSector;
      const sectorDef = getSectorDefinition(chosenSector);
      const speedScale = 1 + Math.min(0.65, (chosenSector - 1) * 0.08);

      stateRef.current = {
        running: true,
        score: 0,
        distance: 0,
        nearMisses: 0,
        coresDestroyed: 0,
        shieldRepels: 0,
        distanceScoreSteps: 0,
        shieldEnergy: 1.0,
        shieldActive: false,
        shieldDepleted: false,
        wasShieldActive: false,
        wasShieldFull: true,
        shieldHardeningTimer: 1.1,
        shieldShockwaveProgress: -1,
        repulsionForceRatio: 0,
        distortionSmoothed: 0,
        chromaticSmoothed: 0,
        gameTime: 0,
        difficultyTier: 1,
        sectorLevel: chosenSector,
        scrollSpeed: isTut ? 10.0 : 14.0 * speedScale,
        gravityG: isTut ? 20.0 : 32.0 * (1 + (chosenSector - 1) * 0.05),
        spawnTimer: 0,
        spawnInterval: Math.max(1.2, 2.2 - (chosenSector - 1) * 0.12),
        lastSurgeTime: 0,
        highScore: stateRef.current.highScore,
        cameraShake: 0,
        isTutorial: isTut,
        tutorialStep: 1,
        tutorialProgress: 0,
        tutorialTargetsDestroyed: 0,
        steerLeftDone: false,
        steerRightDone: false,
        shieldHoldTime: 0,
        missileAmmo: 4,
        missileRegenTimer: 0,
        lockedWellId: null,
      };

      shipGroup.position.set(0, 0, 3);
      shipTargetRef.current.set(0, 0, 3);
      gravVelocity.set(0, 0, 0);
      shipGroup.rotation.set(0, 0, 0);

      setIsGameOver(false);
      setIsLevelComplete(false);
      setActiveSector(chosenSector);
      setIsPlaying(true);
      setIsTutorialActive(isTut);
      setTutorialStep(1);
      setTutorialProgress(0);
      setScore(0);
      setDistance(0);
      setNearMisses(0);
      setCoresDestroyed(0);
      setMissileAmmo(4);
      setMissileLocked(false);
      setShieldEnergy(1.0);
      setShieldActive(false);
      setShieldDepleted(false);
      setShieldHardened(true);
      setEdgeFlash(null);

      if (!isTut) {
        const launchMsg = `SECTOR ${chosenSector}: ${sectorDef.codeName.toUpperCase()}`;
        setBannerText(launchMsg);
        window.setTimeout(() => {
          setBannerText((prev) => (prev === launchMsg ? null : prev));
        }, 2600);
      }

      audioSynth.init();
      if (isTut) audioSynth.playStepChime();
    };
    triggerRestartRef.current = restart;

    const timer = new THREE.Timer();
    timer.connect(document);

    const afterDraw = (cb: (timestamp?: number) => void) => {
      if (disposed || renderer.getContext().isContextLost()) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed || renderer.getContext().isContextLost()) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(() => cb(performance.now()), 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(() => cb(performance.now()), 80);
      }
    };

    const renderScene = () => {
      if (disposed || renderer.getContext().isContextLost()) return;
      const s = stateRef.current;
      const useShieldDistortion =
        !isSoftwareGl &&
        composer !== null &&
        (s.distortionSmoothed > 0.002 ||
          s.chromaticSmoothed > 0.002 ||
          s.shieldShockwaveProgress >= 0);

      if (useShieldDistortion && composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    const tick = (timestamp?: number) => {
      if (disposed || renderer.getContext().isContextLost()) return;
      timer.update(timestamp);
      const delta = Math.min(timer.getDelta(), 0.08);
      const elapsed = timer.getElapsed();
      const s = stateRef.current;

      if (!s.running) {
        shipGroup.position.y = Math.sin(elapsed * 2.0) * 0.15;
        shipGroup.rotation.z = Math.sin(elapsed * 1.5) * 0.05;
        if (refractionPass) {
          refractionPass.uniforms.uTime.value = elapsed;
          refractionPass.uniforms.uDistortion.value = 0;
          refractionPass.uniforms.uChromatic.value = 0;
          refractionPass.uniforms.uShockwaveRadius.value = -1;
        }
        renderScene();
        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
        return;
      }

      s.gameTime += delta;
      s.distance += (s.scrollSpeed * delta) / 100;
      const distSteps = Math.floor(s.distance * 10);
      if (distSteps > s.distanceScoreSteps) {
        s.score += (distSteps - s.distanceScoreSteps) * 10;
        s.distanceScoreSteps = distSteps;
      }

      // 1. Difficulty Curve
      if (!s.isTutorial && s.gameTime - s.lastSurgeTime >= 15.0) {
        s.lastSurgeTime = s.gameTime;
        s.difficultyTier += 1;
        s.gravityG *= 1.1;
        s.scrollSpeed *= 1.05;
        s.spawnInterval = Math.max(1.1, s.spawnInterval * 0.92);

        const surgeText = `GRAVITATIONAL SURGE TIER ${s.difficultyTier}`;
        setBannerText(surgeText);
        window.setTimeout(() => setBannerText(null), 3000);
        audioSynth.playReroutePulse();
      }

      // 2. Shield Energy & Full-Power / Activation Hardening Tracking
      if (s.shieldActive) {
        if (!s.wasShieldActive) {
          s.shieldHardeningTimer = Math.max(s.shieldHardeningTimer, 0.9);
          s.shieldShockwaveProgress = 0.01;
          setEdgeFlash('shield');
          window.setTimeout(() => setEdgeFlash(null), 220);
        }
        s.shieldEnergy = Math.max(0, s.shieldEnergy - 0.2 * delta);
        if (s.shieldEnergy <= 0) {
          s.shieldActive = false;
          s.shieldDepleted = true;
          setShieldActive(false);
          setShieldDepleted(true);
          audioSynth.playShieldDepleted();
        }

        if (s.isTutorial && s.tutorialStep === 3) {
          s.shieldHoldTime += delta;
          const prog = Math.min(100, Math.round((s.shieldHoldTime / 2.0) * 100));
          s.tutorialProgress = prog;
          setTutorialProgress(prog);
          if (prog >= 100) {
            audioSynth.playStepChime();
            s.tutorialStep = 4;
            s.tutorialProgress = 0;
            setTutorialStep(4);
            setTutorialProgress(0);
            gravityWells.push(createWell('tutorial_target', -3.5, -45.0));
            gravityWells.push(createWell('tutorial_target', 3.5, -55.0));
          }
        }
      } else if (s.shieldEnergy < 1.0) {
        s.shieldEnergy = Math.min(1.0, s.shieldEnergy + 0.05 * delta);
        if (s.shieldDepleted && s.shieldEnergy >= 0.25) {
          s.shieldDepleted = false;
          setShieldDepleted(false);
        }
      }

      const isNowFull = s.shieldEnergy >= 0.995;
      if (isNowFull && !s.wasShieldFull) {
        // Trigger temporary hardening & charging surge right when shield reaches 100% power!
        s.shieldHardeningTimer = 1.4;
        s.shieldShockwaveProgress = 0.01;
        audioSynth.playStepChime();
      }
      s.wasShieldFull = isNowFull;
      s.wasShieldActive = s.shieldActive;

      if (s.shieldHardeningTimer > 0) {
        s.shieldHardeningTimer = Math.max(0, s.shieldHardeningTimer - delta);
      }

      if (s.shieldShockwaveProgress >= 0) {
        s.shieldShockwaveProgress += delta * 1.55;
        if (s.shieldShockwaveProgress > 1.05) {
          s.shieldShockwaveProgress = -1;
        }
      }

      const isHardenedNow = s.shieldHardeningTimer > 0 || (isNowFull && s.shieldActive);
      setShieldHardened(isHardenedNow);

      audioSynth.setShieldHum(s.shieldActive, s.shieldEnergy);

      // 3. Ship Visual Hardening & Shield 3D Geometry Animation
      const hardenIntensity =
        s.shieldHardeningTimer > 0 ? Math.min(1, s.shieldHardeningTimer / 0.9) : isNowFull ? 0.35 : 0;

      fuselageMat.emissiveIntensity = 0.25 + hardenIntensity * 0.95 + (s.shieldActive ? 0.35 : 0);
      wingMat.emissiveIntensity = 0.2 + hardenIntensity * 0.75 + (s.shieldActive ? 0.25 : 0);
      capacitorMat.emissiveIntensity = 0.65 + hardenIntensity * 1.8 + (s.shieldActive ? 0.7 : 0);

      hardeningShell.rotation.y += delta * 1.6;
      hardeningShellMat.opacity =
        hardenIntensity > 0.02
          ? Math.min(0.65, hardenIntensity * 0.52 + Math.sin(elapsed * 16) * 0.08)
          : 0;

      if (s.shieldActive) {
        shieldHexTex.offset.y = (elapsed * 0.35) % 1;
        shieldSphere.rotation.y += delta * 0.9;
        shieldSphereMat.opacity = 0.42 + Math.sin(elapsed * 14.0) * 0.14;
        shieldAuraMat.opacity = 0.5 + s.repulsionForceRatio * 0.3;
        shieldRingMat.opacity = 0.55 + s.repulsionForceRatio * 0.4;
        shieldRing.rotation.z = elapsed * 2.5;
        const ringScale = 1 + Math.sin(elapsed * 10) * 0.03 + s.repulsionForceRatio * 0.06;
        shieldRing.scale.set(ringScale, ringScale, 1);
      } else {
        shieldSphereMat.opacity = 0.0;
        shieldAuraMat.opacity = 0.0;
        shieldRingMat.opacity = 0.0;
      }

      // 4. Exponential Damped Ship Steering & Banking
      const prevX = shipGroup.position.x;
      const dampPos = 1 - Math.exp(-6.5 * delta);
      shipGroup.position.x = THREE.MathUtils.lerp(shipGroup.position.x, shipTargetRef.current.x, dampPos);
      shipGroup.position.z = THREE.MathUtils.lerp(shipGroup.position.z, shipTargetRef.current.z, dampPos);

      const lateralVelocity = (shipGroup.position.x - prevX) / Math.max(delta, 0.001);
      const targetRoll = -THREE.MathUtils.clamp(lateralVelocity * 0.08, -0.65, 0.65);
      shipGroup.rotation.z = THREE.MathUtils.lerp(
        shipGroup.rotation.z,
        targetRoll,
        1 - Math.exp(-10.0 * delta)
      );

      audioSynth.updateShipAudio(s.scrollSpeed, lateralVelocity);

      const tScale = 1.0 + Math.random() * 0.25;
      rPlume.scale.set(tScale, tScale, tScale);
      lPlume.scale.set(tScale, tScale, tScale);

      // Background and Grid Motion
      starField.position.z += s.scrollSpeed * delta * 0.4;
      if (starField.position.z > 50) starField.position.z = 0;
      gridHelper.position.z += s.scrollSpeed * delta;
      if (gridHelper.position.z > 2) gridHelper.position.z -= 2;

      if (!s.isTutorial) {
        s.spawnTimer += delta;
        if (s.spawnTimer >= s.spawnInterval) {
          s.spawnTimer = 0;
          spawnNextWell();
        }
      }

      // 5. Lasers & Gravity Well Collisions
      for (let i = activeLasers.length - 1; i >= 0; i--) {
        const laser = activeLasers[i];
        laser.mesh.position.addScaledVector(laser.velocity, delta);
        laser.life += delta;

        let hit = false;
        for (let j = gravityWells.length - 1; j >= 0; j--) {
          const well = gravityWells[j];
          const distToLaser = laser.mesh.position.distanceTo(well.group.position);
          if (distToLaser <= 2.2) {
            hit = true;
            well.health -= 1;
            audioSynth.playPlanetHit();

            const diskMat = well.disk.material as THREE.MeshBasicMaterial;
            const origColor = diskMat.color ? diskMat.color.getHex() : 0x818cf8;
            if (diskMat.color) diskMat.color.setHex(0xffffff);
            window.setTimeout(() => {
              if (well.disk && (well.disk.material as THREE.MeshBasicMaterial).color) {
                (well.disk.material as THREE.MeshBasicMaterial).color.setHex(origColor);
              }
            }, 60);

            if (well.health <= 0) {
              audioSynth.playPlanetExplosion();
              createExplosion(well.group.position, origColor);
              s.score += 100;
              s.coresDestroyed += 1;
              s.cameraShake = Math.min(s.cameraShake + 0.35, 0.7);

              if (s.isTutorial && s.tutorialStep === 4) {
                s.tutorialTargetsDestroyed += 1;
                s.tutorialProgress = Math.min(100, s.tutorialTargetsDestroyed * 50);
                setTutorialProgress(s.tutorialProgress);
                if (s.tutorialTargetsDestroyed >= 2) {
                  audioSynth.playStepChime();
                  s.tutorialStep = 5;
                  setTutorialStep(5);
                }
              }

              scene.remove(well.group);
              gravityWells.splice(j, 1);
            }
            break;
          }
        }

        if (hit || laser.life > 1.2 || laser.mesh.position.z < -65) {
          scene.remove(laser.mesh);
          activeLasers.splice(i, 1);
        }
      }

      // 5b. Heat-Seeking Missile Guidance, Lock Reticle & Salvo Recharge
      if (expansionUnlockedRef.current) {
        if (s.missileAmmo < 4) {
          s.missileRegenTimer += delta;
          if (s.missileRegenTimer >= 3.2) {
            s.missileRegenTimer = 0;
            s.missileAmmo += 1;
            setMissileAmmo(s.missileAmmo);
          }
        } else {
          s.missileRegenTimer = 0;
        }

        const primaryTarget = findBestSeekerTarget(0);
        if (primaryTarget) {
          lockReticleMesh.visible = true;
          lockReticleMesh.position.lerp(primaryTarget.group.position, 1 - Math.exp(-16 * delta));
          lockReticleMesh.rotation.z -= delta * 2.8;
          const pulseScale = 1 + Math.sin(elapsed * 9) * 0.08;
          lockReticleMesh.scale.set(pulseScale, pulseScale, pulseScale);
          if (s.lockedWellId !== primaryTarget.id) {
            s.lockedWellId = primaryTarget.id;
            setMissileLocked(true);
            audioSynth.playTargetLock();
          }
        } else {
          lockReticleMesh.visible = false;
          if (s.lockedWellId !== null) {
            s.lockedWellId = null;
            setMissileLocked(false);
          }
        }
      } else {
        lockReticleMesh.visible = false;
      }

      for (let i = activeMissiles.length - 1; i >= 0; i--) {
        const missile = activeMissiles[i];
        missile.life += delta;

        let targetWell =
          (missile.targetId && gravityWells.find((w) => w.id === missile.targetId)) ||
          findBestSeekerTarget(0);
        if (targetWell) {
          missile.targetId = targetWell.id;
          _pullDir.subVectors(targetWell.group.position, missile.group.position).normalize().multiplyScalar(34.0);
          missile.velocity.lerp(_pullDir, 1 - Math.exp(-9.5 * delta));
        }

        missile.group.position.addScaledVector(missile.velocity, delta);
        _vec3.copy(missile.group.position).add(missile.velocity);
        missile.group.lookAt(_vec3);

        let hit = false;
        for (let j = gravityWells.length - 1; j >= 0; j--) {
          const well = gravityWells[j];
          if (missile.group.position.distanceTo(well.group.position) <= 2.35) {
            hit = true;
            well.health -= 3;
            audioSynth.playPlanetHit();
            createExplosion(missile.group.position, 0xf59e0b);

            if (well.health <= 0) {
              audioSynth.playPlanetExplosion();
              createExplosion(well.group.position, 0xfbbf24);
              s.score += 150;
              s.coresDestroyed += 1;
              s.cameraShake = Math.min(s.cameraShake + 0.45, 0.75);

              if (s.isTutorial && s.tutorialStep === 4) {
                s.tutorialTargetsDestroyed += 1;
                s.tutorialProgress = Math.min(100, s.tutorialTargetsDestroyed * 50);
                setTutorialProgress(s.tutorialProgress);
                if (s.tutorialTargetsDestroyed >= 2) {
                  audioSynth.playStepChime();
                  s.tutorialStep = 5;
                  setTutorialStep(5);
                }
              }

              scene.remove(well.group);
              gravityWells.splice(j, 1);
            }
            break;
          }
        }

        if (hit || missile.life > 3.2 || missile.group.position.z < -70) {
          scene.remove(missile.group);
          activeMissiles.splice(i, 1);
        }
      }

      // Explosions
      for (let i = activeExplosions.length - 1; i >= 0; i--) {
        const exp = activeExplosions[i];
        exp.life += delta;
        const positions = exp.points.geometry.attributes.position.array as Float32Array;
        for (let j = 0; j < exp.velocities.length / 3; j++) {
          positions[j * 3] += exp.velocities[j * 3] * delta;
          positions[j * 3 + 1] += exp.velocities[j * 3 + 1] * delta;
          positions[j * 3 + 2] += exp.velocities[j * 3 + 2] * delta;
        }
        exp.points.geometry.attributes.position.needsUpdate = true;
        (exp.points.material as THREE.PointsMaterial).opacity = 1 - exp.life / exp.maxLife;
        if (exp.life >= exp.maxLife) {
          scene.remove(exp.points);
          activeExplosions.splice(i, 1);
        }
      }

      // 6. Gravitational Physics & Repulsion Intensity Calculation
      const totalPull = _vec3.set(0, 0, 0);
      let closestWellDist = 999.0;
      let peakRepelRatio = 0;
      let repelledWellTarget: WellObject | undefined = undefined;

      for (let i = gravityWells.length - 1; i >= 0; i--) {
        const well = gravityWells[i];
        well.group.position.z += s.scrollSpeed * delta;
        well.disk.rotation.z += well.rotationSpeed * delta;
        well.core.rotation.y += delta * 1.1;
        if (well.torusRing) well.torusRing.rotation.z -= well.rotationSpeed * 0.6 * delta;

        let effectiveMass = well.mass;
        if (well.type === 'pulsing' && well.pulsePhase !== undefined) {
          well.pulsePhase += (well.pulseSpeed || 4) * delta;
          const pulse = (Math.sin(well.pulsePhase) + 1) * 0.5;
          effectiveMass = well.mass * (0.6 + pulse * 1.0);
          well.disk.scale.set(1.0 + pulse * 0.35, 1.0 + pulse * 0.35, 1);
        } else if (well.type === 'binary' && well.core1 && well.core2 && well.orbitRadius) {
          well.orbitAngle = (well.orbitAngle || 0) + well.rotationSpeed * delta;
          well.core1.position.x = Math.cos(well.orbitAngle) * well.orbitRadius;
          well.core1.position.z = Math.sin(well.orbitAngle) * well.orbitRadius;
          well.core2.position.x = -Math.cos(well.orbitAngle) * well.orbitRadius;
          well.core2.position.z = -Math.sin(well.orbitAngle) * well.orbitRadius;
        }

        _toShip.subVectors(shipGroup.position, well.group.position);
        _toShip.y = 0;
        const dist = _toShip.length();
        if (dist < closestWellDist) closestWellDist = dist;

        if (s.shieldActive && dist <= 5.2) {
          _pullDir.subVectors(well.group.position, shipGroup.position).normalize();
          _pullDir.y = 0;
          const intensity = Math.max(0, 1 - dist / 5.2);
          if (intensity > peakRepelRatio) {
            peakRepelRatio = intensity;
            repelledWellTarget = well;
          }
          if (!well.repelCounted) {
            well.repelCounted = true;
            s.shieldRepels += 1;
          }
          const repelMag = intensity * 26.0;
          well.group.position.addScaledVector(_pullDir, repelMag * delta);
        } else if (dist > 0.05) {
          let forceMag = (s.gravityG * effectiveMass) / (dist * dist);
          forceMag = Math.min(forceMag, 18.0);
          _pullDir.subVectors(well.group.position, shipGroup.position).normalize();
          totalPull.addScaledVector(_pullDir, forceMag);
        }

        if (dist <= 1.0 && !s.isTutorial) {
          s.running = false;
          setIsPlaying(false);
          setIsGameOver(true);
          setScore(s.score);
          setDistance(parseFloat(s.distance.toFixed(1)));
          setNearMisses(s.nearMisses);
          setCoresDestroyed(s.coresDestroyed);
          onScoreUpdateRef.current?.(
            s.score,
            s.distance,
            s.nearMisses,
            s.difficultyTier,
            s.coresDestroyed,
            s.shieldRepels
          );
          onRunEndRef.current?.({
            score: s.score,
            distance: s.distance,
            nearMisses: s.nearMisses,
            coresDestroyed: s.coresDestroyed,
            shieldRepels: s.shieldRepels,
            difficultyTier: s.difficultyTier,
          });
          audioSynth.playExplosion();
          s.cameraShake = 0.8;
          setEdgeFlash('danger');
          window.setTimeout(() => setEdgeFlash(null), 500);
          renderScene();
          if (isSoftwareGl) afterDraw(tick);
          else frameId = requestAnimationFrame(tick);
          return;
        }

        if (s.isTutorial && s.tutorialStep === 2 && dist <= 3.5) {
          s.tutorialProgress = Math.min(100, s.tutorialProgress + 35 * delta);
          setTutorialProgress(Math.round(s.tutorialProgress));
        }

        if (dist <= 2.0 && !well.nearMissTriggered) {
          well.nearMissTriggered = true;
          s.score += 50;
          s.nearMisses += 1;
          audioSynth.playNearMiss();
          s.cameraShake = 0.25;
          setEdgeFlash('near-miss');
          window.setTimeout(() => setEdgeFlash(null), 250);

          if (s.isTutorial && s.tutorialStep === 2) {
            audioSynth.playStepChime();
            s.tutorialStep = 3;
            s.tutorialProgress = 0;
            setTutorialStep(3);
            setTutorialProgress(0);
            gravityWells.push(createWell('standard', 0.5, -35.0));
          }
        }

        if (well.group.position.z > 12.0 && !well.passed) {
          well.passed = true;
          s.score += 20;
          scene.remove(well.group);
          gravityWells.splice(i, 1);

          if (s.isTutorial && s.tutorialStep === 2) {
            audioSynth.playStepChime();
            s.tutorialStep = 3;
            s.tutorialProgress = 0;
            setTutorialStep(3);
            setTutorialProgress(0);
            gravityWells.push(createWell('standard', 0.5, -35.0));
          }
        }
      }

      s.repulsionForceRatio = peakRepelRatio;
      audioSynth.updateGravityPullAudio(closestWellDist);

      // 7. Dynamic Antigravity Repulsion Particle System Update
      const maxParticleAge = 0.55;
      const emitActive = s.shieldActive || s.shieldHardeningTimer > 0;
      shieldParticleMat.opacity = emitActive ? 0.92 : Math.max(0, shieldParticleMat.opacity - delta * 2.5);

      for (let i = 0; i < SHIELD_PARTICLE_COUNT; i++) {
        shieldParticleAges[i] += delta;
        const i3 = i * 3;
        if (shieldParticleAges[i] >= maxParticleAge) {
          if (emitActive) {
            // Bias 70% of repulsion particles directly toward repelled nearby wells
            const target = repelledWellTarget && Math.random() < 0.72 ? repelledWellTarget : undefined;
            respawnShieldParticle(i, target);
          } else {
            shieldParticlePositions[i3 + 1] = -999;
          }
        } else if (shieldParticlePositions[i3 + 1] > -100) {
          shieldParticlePositions[i3] += shieldParticleVelocities[i3] * delta;
          shieldParticlePositions[i3 + 1] += shieldParticleVelocities[i3 + 1] * delta;
          shieldParticlePositions[i3 + 2] += shieldParticleVelocities[i3 + 2] * delta;
          // Outward radial acceleration when shield is actively repelling
          if (s.shieldActive) {
            shieldParticleVelocities[i3] *= 1 + delta * 1.4;
            shieldParticleVelocities[i3 + 2] *= 1 + delta * 1.4;
          }
        }
      }
      shieldPosAttr.needsUpdate = true;
      shieldColAttr.needsUpdate = true;

      // Gravitational velocity integration
      gravVelocity.addScaledVector(totalPull, delta);
      gravVelocity.multiplyScalar(Math.exp(-2.5 * delta));
      shipGroup.position.addScaledVector(gravVelocity, delta);
      shipGroup.position.x = THREE.MathUtils.clamp(shipGroup.position.x, -8.0, 8.0);
      shipGroup.position.z = THREE.MathUtils.clamp(shipGroup.position.z, -4.0, 6.0);

      // Camera Shake
      if (s.cameraShake > 0) {
        camera.position.x = originalCameraPos.x + (Math.random() - 0.5) * s.cameraShake;
        camera.position.y = originalCameraPos.y + (Math.random() - 0.5) * s.cameraShake;
        camera.position.z = originalCameraPos.z + (Math.random() - 0.5) * s.cameraShake;
        s.cameraShake = Math.max(0, s.cameraShake - 1.8 * delta);
      } else {
        camera.position.copy(originalCameraPos);
      }

      // 8. Update Screen-Space Refraction & Chromatic Aberration Uniforms
      const targetDistortion =
        (s.shieldActive ? 0.55 + peakRepelRatio * 0.95 : 0) + hardenIntensity * 0.35;
      const targetChromatic =
        (s.shieldActive ? 0.25 + peakRepelRatio * 1.35 : 0) + hardenIntensity * 0.25;
      const shaderDamp = 1 - Math.exp(-10 * delta);
      s.distortionSmoothed = THREE.MathUtils.lerp(s.distortionSmoothed, targetDistortion, shaderDamp);
      s.chromaticSmoothed = THREE.MathUtils.lerp(s.chromaticSmoothed, targetChromatic, shaderDamp);

      if (refractionPass) {
        _projVec.copy(shipGroup.position).project(camera);
        refractionPass.uniforms.uCenter.value.set(
          (_projVec.x + 1) * 0.5,
          (_projVec.y + 1) * 0.5
        );
        refractionPass.uniforms.uTime.value = elapsed;
        refractionPass.uniforms.uDistortion.value = s.distortionSmoothed;
        refractionPass.uniforms.uChromatic.value = s.chromaticSmoothed;
        refractionPass.uniforms.uShockwaveRadius.value = s.shieldShockwaveProgress;
      }

      // Check Sector / Level Objective Completion (Free Flight only)
      const { coresTarget, distanceTarget } = getSectorTargets(s.sectorLevel);
      if (!s.isTutorial && (s.coresDestroyed >= coresTarget || s.distance >= distanceTarget)) {
        const snapshot: AntigravityRunSnapshot = {
          score: s.score,
          distance: s.distance,
          nearMisses: s.nearMisses,
          coresDestroyed: s.coresDestroyed,
          shieldRepels: s.shieldRepels,
          difficultyTier: s.difficultyTier,
        };
        s.running = false;
        setIsPlaying(false);
        setIsLevelComplete(true);
        setScore(s.score);
        setDistance(parseFloat(s.distance.toFixed(1)));
        setNearMisses(s.nearMisses);
        setCoresDestroyed(s.coresDestroyed);
        onScoreUpdateRef.current?.(
          s.score,
          s.distance,
          s.nearMisses,
          s.difficultyTier,
          s.coresDestroyed,
          s.shieldRepels
        );
        onRunEndRef.current?.(snapshot);
        onSectorClearedRef.current?.(s.sectorLevel, snapshot);
        audioSynth.playStepChime();
        setEdgeFlash('shield');
        window.setTimeout(() => setEdgeFlash(null), 450);
        renderScene();
        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
        return;
      }

      // Periodic React HUD Sync
      setScore(s.score);
      setDistance(parseFloat(s.distance.toFixed(1)));
      setNearMisses(s.nearMisses);
      setCoresDestroyed(s.coresDestroyed);
      setShieldEnergy(s.shieldEnergy);

      if (onScoreUpdateRef.current) {
        onScoreUpdateRef.current(
          s.score,
          s.distance,
          s.nearMisses,
          s.difficultyTier,
          s.coresDestroyed,
          s.shieldRepels
        );
      }

      renderScene();
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    const handleResize = () => {
      if (!mount || disposed || renderer.getContext().isContextLost()) return;
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      timer.dispose();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      mount.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', handleResize);

      for (const well of gravityWells) scene.remove(well.group);
      for (const laser of activeLasers) scene.remove(laser.mesh);
      for (const missile of activeMissiles) scene.remove(missile.group);
      for (const exp of activeExplosions) scene.remove(exp.points);

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else if (mat) {
          mat.dispose();
        }
      });

      envTarget?.dispose();
      hullTex.dispose();
      shieldHexTex.dispose();
      planetTexStandard.dispose();
      planetTexPulsing.dispose();
      planetTexBinary.dispose();
      planetTexTutorial.dispose();
      laserGeom.dispose();
      laserMat.dispose();
      missileBodyGeom.dispose();
      missileBodyMat.dispose();
      missileGlowGeom.dispose();
      missileGlowMat.dispose();
      lockReticleGeom.dispose();
      lockReticleMat.dispose();
      shieldParticleGeom.dispose();
      shieldParticleMat.dispose();
      composer?.dispose();
      composerRenderTarget?.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [activateShield, handleToggleVoice]);

  const handleStartGame = useCallback((isTutorial: boolean = false, nextSector?: number) => {
    triggerRestartRef.current(isTutorial, nextSector);
  }, []);

  const handleSkipTutorial = useCallback(() => {
    triggerRestartRef.current(false);
  }, []);

  const { coresTarget, distanceTarget } = getSectorTargets(activeSector);
  const currentSectorDef = getSectorDefinition(activeSector);
  const nextSector = activeSector + 1;
  const nextSectorRequiresExpansion = nextSector >= 4 && !expansionUnlocked;
  const sectorProgressPct = Math.min(
    100,
    Math.round(Math.max(coresDestroyed / coresTarget, distance / distanceTarget) * 100)
  );

  return (
    <div
      className={`relative w-full overflow-hidden bg-slate-950 ${
        isFullscreen ? 'h-screen' : 'h-[620px] rounded-2xl border border-slate-800'
      }`}
    >
      {/* Three.js Isolated Canvas Mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full cursor-crosshair" />

      {webglError && (
        <div className="absolute inset-0 z-40 bg-slate-950/95 flex items-center justify-center p-6 text-center">
          <div className="max-w-md bg-slate-900 border border-amber-500/40 rounded-2xl p-6 space-y-3">
            <h3 className="text-base font-bold text-amber-300">3D Graphics Context Unavailable</h3>
            <p className="text-xs text-slate-400">
              Your browser or GPU driver blocked WebGL initialization ({webglError}). You can still view the
              Leaderboard, Global World Expeditions, Google Drive App, and Graviton Telemetry tabs.
            </p>
          </div>
        </div>
      )}

      {/* Screen Edge Flash Overlay */}
      {edgeFlash === 'near-miss' && (
        <div className="absolute inset-0 pointer-events-none z-10 shadow-[inset_0_0_120px_40px_rgba(52,211,153,0.7)] transition-opacity" />
      )}
      {edgeFlash === 'danger' && (
        <div className="absolute inset-0 pointer-events-none z-10 shadow-[inset_0_0_140px_50px_rgba(244,63,94,0.85)] transition-opacity" />
      )}
      {edgeFlash === 'laser' && (
        <div className="absolute inset-0 pointer-events-none z-10 shadow-[inset_0_0_60px_10px_rgba(56,189,248,0.3)] transition-opacity duration-75" />
      )}
      {edgeFlash === 'shield' && (
        <div className="absolute inset-0 pointer-events-none z-10 shadow-[inset_0_0_100px_28px_rgba(99,102,241,0.55)] transition-opacity" />
      )}

      {/* Surge Banner */}
      {bannerText && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
          <div className="bg-slate-900/95 border border-sky-400/50 text-sky-400 px-6 py-2 rounded-full text-xs font-bold tracking-widest uppercase shadow-lg shadow-sky-500/20">
            {bannerText}
          </div>
        </div>
      )}

      {/* Primary HUD Overlay (Solid/RGBA surfaces — zero backdrop-filter over WebGL) */}
      <div className="absolute inset-0 pointer-events-none p-5 flex flex-col justify-between z-20">
        {/* Top HUD Metrics Bar */}
        <div className="flex justify-between items-start gap-4 flex-wrap">
          <div className="flex flex-wrap gap-2.5">
            <div className="bg-slate-900/90 border border-white/10 rounded-xl px-3.5 py-2 min-w-[90px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Score</div>
              <div className="text-2xl font-bold font-mono-num text-white leading-tight">{score}</div>
            </div>

            <div className="bg-slate-900/90 border border-white/10 rounded-xl px-3.5 py-2 min-w-[95px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Distance</div>
              <div className="text-2xl font-bold font-mono-num text-white leading-tight">
                {distance.toFixed(1)}
                <span className="text-xs text-slate-500 font-sans ml-1">AU</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-white/10 rounded-xl px-3.5 py-2 min-w-[95px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Near Misses</div>
              <div className="text-2xl font-bold font-mono-num text-emerald-400 leading-tight">{nearMisses}</div>
            </div>

            <div className="bg-slate-900/90 border border-white/10 rounded-xl px-3.5 py-2 min-w-[140px] hidden sm:block">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Sector {activeSector}</span>
                <span className="text-cyan-300 font-mono-num">{sectorProgressPct}%</span>
              </div>
              <div className="text-sm font-bold font-mono-num text-amber-300 leading-tight mt-0.5">
                {coresDestroyed}/{coresTarget} Cores <span className="text-slate-500 font-sans font-normal">or</span> {distanceTarget} AU
              </div>
              <div className="w-full h-1 bg-slate-950 rounded-full overflow-hidden mt-1">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-150"
                  style={{ width: `${sectorProgressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Right Top Action & Shield Cluster */}
          <div className="flex items-center gap-2.5 flex-wrap justify-end">
            {expansionUnlocked ? (
              <button
                onClick={() => fireMissilesRef.current()}
                disabled={!isPlaying || missileAmmo <= 0}
                className={`pointer-events-auto px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-md whitespace-nowrap ${
                  missileLocked && missileAmmo > 0
                    ? 'bg-amber-950/95 border-amber-400 text-amber-200 shadow-amber-500/20'
                    : 'bg-slate-900/90 border-amber-500/35 text-amber-300 hover:border-amber-400 disabled:opacity-50'
                }`}
                title="Launch Heat-Seeking Missiles (H key or Right-Click)"
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>SEEKERS</span>
                <span className="font-mono-num text-white">{missileAmmo}/4</span>
                {missileLocked && missileAmmo > 0 && (
                  <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                )}
              </button>
            ) : (
              onOpenExpansionStore && (
                <button
                  onClick={onOpenExpansionStore}
                  className="pointer-events-auto px-3 py-1.5 rounded-xl bg-amber-950/90 border border-amber-400/50 text-amber-200 hover:bg-amber-900 hover:text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-md whitespace-nowrap"
                  title="Unlock Heat-Seeking Missiles & Extra Sectors 4-8 ($1.99)"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Seekers · $1.99</span>
                </button>
              )
            )}

            {onOpenMedals && (
              <button
                onClick={onOpenMedals}
                className="pointer-events-auto px-3 py-1.5 rounded-xl bg-slate-900/90 border border-amber-500/35 text-amber-300 hover:text-white hover:border-amber-400 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-md whitespace-nowrap"
                title="Open Achievement Medals"
              >
                <Medal className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-mono-num">
                  {unlockedMedalCount}/{totalMedalCount}
                </span>
              </button>
            )}

            <button
              onClick={() => setShowAudioSettings(!showAudioSettings)}
              className="pointer-events-auto p-2 rounded-xl bg-slate-900/90 border border-white/10 text-slate-300 hover:text-white hover:border-cyan-500/40 transition-colors shadow-md cursor-pointer"
              title="Sound & Music Settings"
            >
              <Sliders className="w-4 h-4 text-cyan-400" />
            </button>

            {/* Real-Time Gemini Live Voice Toggle Button */}
            <button
              onClick={handleToggleVoice}
              className={`pointer-events-auto px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-md ${
                isVoiceActive
                  ? 'bg-cyan-950/95 border-cyan-400 text-cyan-200 shadow-cyan-500/25'
                  : 'bg-slate-900/90 border-white/10 text-slate-300 hover:text-white hover:border-cyan-500/40'
              }`}
              title={
                isVoiceActive
                  ? 'Pollux Live Voice: CONNECTED (Press V to disconnect)'
                  : 'Start Live Voice Conversation with Pollux (Press V)'
              }
            >
              {isVoiceActive ? (
                <Radio className={`w-3.5 h-3.5 ${isVoiceSpeaking ? 'text-indigo-300' : 'text-cyan-400'}`} />
              ) : (
                <Mic className="w-3.5 h-3.5 text-cyan-400" />
              )}
              <span className="hidden sm:inline font-mono">
                {liveState === 'connecting'
                  ? 'LINKING...'
                  : liveState === 'connected'
                    ? 'LIVE VOICE: ON [V]'
                    : 'LIVE VOICE [V]'}
              </span>
            </button>

            {onOpenCopilot && (
              <button
                onClick={onOpenCopilot}
                className="pointer-events-auto px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 border border-cyan-400/40 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-cyan-500/20 hover:from-cyan-500 hover:to-indigo-500 transition-all cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-cyan-200" />
                <span className="hidden sm:inline">POLLUX AI</span>
              </button>
            )}

            {/* Antigravity Shield Gauge */}
            <div className="bg-slate-900/90 border border-white/10 rounded-xl px-3.5 py-1.5 min-w-[175px] sm:min-w-[205px]">
              <div className="flex justify-between items-center mb-1 gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {shieldHardened ? 'Shield · Hardened' : 'Antigravity Shield'}
                </span>
                <span
                  className={`text-xs font-bold font-mono-num ${
                    shieldDepleted
                      ? 'text-rose-400'
                      : shieldHardened
                        ? 'text-cyan-300'
                        : 'text-indigo-400'
                  }`}
                >
                  {Math.round(shieldEnergy * 100)}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-indigo-500/30">
                <div
                  className={`h-full transition-all duration-75 rounded-full ${
                    shieldDepleted
                      ? 'bg-rose-500'
                      : shieldHardened
                        ? 'bg-gradient-to-r from-cyan-300 via-sky-400 to-indigo-400'
                        : 'bg-gradient-to-r from-sky-400 via-indigo-500 to-purple-500'
                  }`}
                  style={{ width: `${shieldEnergy * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Live Error Notification Banner */}
        {liveError && (
          <div className="self-center bg-rose-950/95 border border-rose-500/50 rounded-xl px-4 py-2 text-xs text-rose-200 flex items-center gap-3 pointer-events-auto max-w-lg">
            <span className="flex-1">{liveError}</span>
            <button
              onClick={() => setLiveError(null)}
              className="text-rose-300 hover:text-white cursor-pointer"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* In-Flight Gemini Live Voice Comms Overlay */}
        {isVoiceActive && (
          <div className="self-center bg-slate-950/92 border border-cyan-500/50 rounded-2xl px-4 py-2.5 shadow-2xl max-w-xl w-full flex items-center justify-between gap-3 pointer-events-auto">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-cyan-950 border border-cyan-500/40 flex items-center justify-center shrink-0">
                {isVoiceSpeaking ? (
                  <Volume2 className="w-4 h-4 text-indigo-300" />
                ) : isMicMuted ? (
                  <MicOff className="w-4 h-4 text-rose-400" />
                ) : (
                  <Mic className="w-4 h-4 text-cyan-400" />
                )}
              </div>

              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold tracking-wider uppercase text-cyan-400 font-display">
                    POLLUX LIVE VOICE (GEMINI 3.8 LIVE)
                  </span>
                  {voiceBadge && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                      {voiceBadge}
                    </span>
                  )}
                  <span className="text-[10px] text-emerald-400 font-mono">
                    {liveState === 'connecting'
                      ? 'CONNECTING'
                      : isVoiceSpeaking
                        ? 'POLLUX SPEAKING'
                        : isMicMuted
                          ? 'MIC MUTED'
                          : 'DUPLEX ACTIVE'}
                  </span>
                </div>
                <div className="text-xs text-white truncate font-medium">
                  {polluxVoiceReply ? (
                    <span className="text-cyan-200">Pollux: &ldquo;{polluxVoiceReply}&rdquo;</span>
                  ) : pilotTranscript ? (
                    <span className="text-slate-300 italic">Pilot: &ldquo;{pilotTranscript}&rdquo;</span>
                  ) : (
                    <span className="text-slate-400 text-[11px]">
                      Speak naturally with Pollux — ask for telemetry, or say &ldquo;Shield up&rdquo;, &ldquo;Fire&rdquo;, &ldquo;Relaunch&rdquo;
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={handleToggleMicMute}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isMicMuted
                    ? 'text-rose-400 bg-rose-950/60 hover:bg-rose-900/60'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
                title={isMicMuted ? 'Unmute Pilot Microphone' : 'Mute Pilot Microphone'}
              >
                {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setShowVoiceHelp(true)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                title="Voice Commands List"
              >
                <HelpCircle className="w-4 h-4 text-cyan-400" />
              </button>
              <button
                onClick={handleToggleVoice}
                className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                title="Disconnect Live Voice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Tutorial Active Overlay Banner */}
        {isTutorialActive && (
          <div className="self-center bg-slate-950/92 border border-cyan-500/40 rounded-2xl p-4 max-w-xl w-full shadow-2xl pointer-events-auto">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-cyan-950 text-cyan-400 border border-cyan-700">
                  Tutorial Step {tutorialStep} / 4
                </span>
                <span className="text-xs font-bold text-white">
                  {tutorialStep === 1 && 'Steering & Banking'}
                  {tutorialStep === 2 && 'Gravity Well Evasion'}
                  {tutorialStep === 3 && 'Antigravity Repulsion Shield'}
                  {tutorialStep === 4 && 'Plasma Blaster Weapons'}
                  {tutorialStep === 5 && 'Flight Certification Complete'}
                </span>
              </div>
              <button
                onClick={handleSkipTutorial}
                className="text-xs text-slate-400 hover:text-white underline cursor-pointer"
              >
                Skip Tutorial
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed mb-3">
              {tutorialStep === 1 &&
                'Move your mouse or drag touch left and right. Notice the aerodynamic lateral roll of your starcraft.'}
              {tutorialStep === 2 &&
                'A gravity well is drifting toward you! Keep away from its fatal core (radius 1.0) to gain near-miss bonuses.'}
              {tutorialStep === 3 &&
                'Hold Spacebar (or Shield button / say "Shield up") to activate your antigravity repulsion field and push wells outward!'}
              {tutorialStep === 4 &&
                'Click Left Mouse (or press F / tap FIRE) to shoot plasma lasers at the incoming target planet cores!'}
              {tutorialStep === 5 &&
                'Outstanding piloting! All flight systems and weaponry are certified. Ready to enter deep space?'}
            </p>

            {tutorialStep < 5 ? (
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-indigo-500 transition-all duration-150"
                  style={{ width: `${tutorialProgress}%` }}
                />
              </div>
            ) : (
              <button
                onClick={() => handleStartGame(false)}
                className="w-full py-2 rounded-xl text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <span>ENGAGE FREE FLIGHT</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Bottom Control Bar */}
        <div className="flex justify-between items-end">
          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-400 bg-slate-900/90 border border-white/10 px-4 py-2 rounded-xl pointer-events-auto">
            <span>
              <strong className="text-white bg-white/10 px-1.5 py-0.5 rounded border border-white/15">
                Mouse / Touch
              </strong>{' '}
              Steer
            </span>
            <span>
              <strong className="text-white bg-white/10 px-1.5 py-0.5 rounded border border-white/15">
                Left Click / F
              </strong>{' '}
              Shoot
            </span>
            <span>
              <strong className="text-amber-300 bg-amber-950/80 px-1.5 py-0.5 rounded border border-amber-500/30">
                Right Click / H
              </strong>{' '}
              Seekers
            </span>
            <span>
              <strong className="text-white bg-white/10 px-1.5 py-0.5 rounded border border-white/15">
                Spacebar
              </strong>{' '}
              Shield
            </span>
            <span>
              <strong className="text-cyan-300 bg-cyan-950 px-1.5 py-0.5 rounded border border-cyan-700">V</strong>{' '}
              Live Voice
            </span>
          </div>

          {/* Mobile On-Screen Action Buttons */}
          <div className="flex sm:hidden gap-2 pointer-events-auto">
            <button
              onClick={handleToggleVoice}
              className={`w-12 h-12 rounded-full border-2 flex items-center justify-center text-xs font-bold shadow-lg transition-all ${
                isVoiceActive
                  ? 'bg-cyan-500 border-cyan-300 text-slate-950 shadow-cyan-500/50 scale-95'
                  : 'bg-slate-900/90 border-slate-700 text-slate-400'
              }`}
              title="Live Voice Comms"
            >
              <Mic className="w-4 h-4" />
            </button>

            <button
              onClick={() => fireMissilesRef.current()}
              className={`w-12 h-12 rounded-full border-2 font-bold text-[10px] uppercase flex items-center justify-center active:scale-90 transition-all ${
                expansionUnlocked
                  ? 'bg-amber-500/90 border-amber-300 text-slate-950 shadow-lg shadow-amber-500/35'
                  : 'bg-slate-900/95 border-amber-500/50 text-amber-300'
              }`}
              title={expansionUnlocked ? 'Launch Seekers' : 'Unlock Seekers ($1.99)'}
            >
              {expansionUnlocked ? `SEEK ${missileAmmo}` : '$1.99'}
            </button>

            <button
              onClick={() => fireLaserRef.current()}
              className="w-12 h-12 rounded-full bg-cyan-500/90 border-2 border-cyan-300 text-slate-950 font-bold text-xs uppercase shadow-lg shadow-cyan-500/40 flex items-center justify-center active:scale-90 transition-all"
            >
              FIRE
            </button>

            <button
              onMouseDown={() => activateShield(true)}
              onMouseUp={() => activateShield(false)}
              onTouchStart={(e) => {
                e.preventDefault();
                activateShield(true);
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                activateShield(false);
              }}
              className={`w-14 h-14 rounded-full flex items-center justify-center text-xs font-bold uppercase tracking-wider text-white border-2 transition-all ${
                shieldActive
                  ? 'bg-indigo-500 border-indigo-300 shadow-[0_0_20px_rgba(99,102,241,0.9)] scale-95'
                  : 'bg-indigo-600/90 border-indigo-400 shadow-[0_0_15px_rgba(99,102,241,0.6)]'
              }`}
            >
              SHIELD
            </button>
          </div>
        </div>
      </div>

      {/* Audio & Synthwave Settings Drawer */}
      {showAudioSettings && (
        <div className="absolute top-20 right-6 z-40 w-72 bg-slate-900/95 border border-cyan-500/40 rounded-2xl p-5 shadow-2xl">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-800">
            <h4 className="text-xs font-bold text-white flex items-center gap-2 font-display uppercase tracking-wider">
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              <span>Sound & Music Engine</span>
            </h4>
            <button
              onClick={() => setShowAudioSettings(false)}
              className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Master Volume</span>
                <span className="font-mono-num">{Math.round(masterVol * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={masterVol}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setMasterVol(val);
                  audioSynth.setMasterVolume(val);
                }}
                className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Synthwave BGM</span>
                <span className="font-mono-num">{Math.round(musicVol * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={musicVol}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setMusicVol(val);
                  audioSynth.setMusicVolume(val);
                }}
                className="w-full accent-indigo-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Combat & Physics SFX</span>
                <span className="font-mono-num">{Math.round(sfxVol * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={sfxVol}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setSfxVol(val);
                  audioSynth.setSfxVolume(val);
                }}
                className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {/* Start / Intro Screen */}
      {!isPlaying && !isGameOver && !isLevelComplete && (
        <div className="absolute inset-0 bg-slate-950/90 z-30 flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-xl w-full bg-slate-900/95 border border-sky-500/30 rounded-2xl p-6 sm:p-7 text-center shadow-2xl shadow-sky-500/10">
            <h2 className="text-2xl sm:text-3xl font-black font-display tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-sky-400 via-indigo-400 to-purple-400 mb-1.5 uppercase">
              Sector {activeSector}: {currentSectorDef.codeName}
            </h2>
            <p className="text-xs text-slate-300 mb-4 leading-relaxed">
              Destroy {coresTarget} planetary cores or fly {distanceTarget} AU to clear Sector {activeSector} and unlock Earth Telemetry &amp; Terraform World Expeditions.
            </p>

            {/* 8-Sector Campaign Selector (1-3 Free, 4-8 $1.99 Expansion) */}
            <div className="mb-4 text-left">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                <span>Select Mission Sector</span>
                {expansionUnlocked ? (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <Flame className="w-3 h-3" />
                    Seekers &amp; Sectors 4–8 Active
                  </span>
                ) : (
                  <button
                    onClick={onOpenExpansionStore}
                    className="text-amber-300 hover:text-amber-200 underline cursor-pointer"
                  >
                    Unlock Extra Levels 4–8 + Seekers ($1.99)
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {CAMPAIGN_SECTORS.map((sec) => {
                  const locked = sec.isPremium && !expansionUnlocked;
                  const isSelected = activeSector === sec.sector;
                  return (
                    <button
                      key={sec.sector}
                      onClick={() => {
                        if (locked) {
                          onOpenExpansionStore?.();
                          return;
                        }
                        stateRef.current.sectorLevel = sec.sector;
                        setActiveSector(sec.sector);
                      }}
                      className={`px-2 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-cyan-500/15 border-cyan-400 text-white'
                          : locked
                            ? 'bg-slate-950/70 border-amber-500/25 text-slate-400 hover:border-amber-400/50'
                            : 'bg-slate-800/60 border-slate-700/70 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span>S-{sec.sector}</span>
                        {locked ? (
                          <Lock className="w-3 h-3 text-amber-400" />
                        ) : sec.isPremium ? (
                          <Flame className="w-3 h-3 text-amber-400" />
                        ) : null}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">{sec.codeName}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-left mb-5 text-xs">
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="font-bold text-sky-400 mb-1 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5" />
                  <span>Blasters &amp; Seekers</span>
                </div>
                <div className="text-slate-400">
                  Left-Click / F fires plasma bolts. {expansionUnlocked ? 'H or Right-Click launches heat-seeking missiles.' : 'Unlock $1.99 pack for twin homing missiles.'}
                </div>
              </div>

              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="font-bold text-indigo-400 mb-1 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" />
                  <span>Refractive Repel Shield</span>
                </div>
                <div className="text-slate-400">Spacebar emits repulsion particles &amp; gravitational lensing waves.</div>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => handleStartGame(true)}
                className="flex-1 py-3 px-4 rounded-xl font-bold text-xs text-cyan-300 bg-cyan-950/70 border border-cyan-500/40 hover:bg-cyan-900/60 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Award className="w-4 h-4" />
                <span>FLIGHT TUTORIAL</span>
              </button>

              <button
                onClick={() => handleStartGame(false, activeSector)}
                className="flex-1 py-3 px-4 rounded-xl font-bold text-xs text-white bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 shadow-lg shadow-indigo-500/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>ENGAGE SECTOR {activeSector}</span>
              </button>
            </div>

            {worldsUnlocked && onOpenWorldExpeditions && (
              <button
                onClick={onOpenWorldExpeditions}
                className="w-full mt-3 py-2.5 px-4 rounded-xl font-bold text-xs text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-500/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Globe className="w-4 h-4 text-emerald-400" />
                <span>TRAVEL TO GLOBAL WORLD EXPEDITIONS (UNLOCKED)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Level Complete / Sector Cleared Overlay */}
      {isLevelComplete && (
        <div className="absolute inset-0 bg-slate-950/92 z-30 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-slate-900 border border-emerald-400/50 rounded-2xl p-8 text-center shadow-2xl shadow-emerald-500/20">
            <div className="text-[11px] font-bold uppercase tracking-widest text-emerald-400 mb-1">
              Objective Achieved · Jump Gate Open
            </div>
            <h3 className="text-2xl font-extrabold font-display tracking-wider text-white mb-2 uppercase">
              Sector {activeSector} Cleared
            </h3>
            <p className="text-xs text-slate-300 mb-6">
              You conquered Sector {activeSector}. All planetary Telemetry &amp; Terraform World Expeditions across the globe are now open for live Genie 4 flight!
            </p>

            <div className="grid grid-cols-2 gap-3 text-left mb-6">
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Flight Score</div>
                <div className="text-2xl font-bold font-mono-num text-white">{score.toLocaleString()}</div>
              </div>
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Distance</div>
                <div className="text-2xl font-bold font-mono-num text-cyan-300">
                  {distance.toFixed(1)}
                  <span className="text-xs font-sans text-slate-400 ml-1">AU</span>
                </div>
              </div>
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Cores Destroyed</div>
                <div className="text-2xl font-bold font-mono-num text-amber-300">{coresDestroyed}</div>
              </div>
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Near Misses</div>
                <div className="text-2xl font-bold font-mono-num text-emerald-400">{nearMisses}</div>
              </div>
            </div>

            {onOpenWorldExpeditions && (
              <button
                onClick={onOpenWorldExpeditions}
                className="w-full mb-3 py-3 px-4 rounded-xl font-bold text-xs text-slate-950 bg-gradient-to-r from-emerald-400 via-cyan-400 to-sky-400 hover:from-emerald-300 hover:to-sky-300 shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Globe className="w-4 h-4" />
                <span>TRAVEL TO DIFFERENT PARTS OF THE WORLD (TELEMETRY + TERRAFORM)</span>
              </button>
            )}

            <div className="flex gap-3">
              {nextSectorRequiresExpansion && onOpenExpansionStore ? (
                <button
                  onClick={onOpenExpansionStore}
                  className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs text-slate-950 bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>UNLOCK SECTORS 4–8 ($1.99)</span>
                </button>
              ) : (
                <button
                  onClick={() => handleStartGame(false, nextSector)}
                  className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs text-white bg-indigo-600 hover:bg-indigo-500 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>ADVANCE TO SECTOR {nextSector}</span>
                </button>
              )}

              {onOpenLeaderboard && (
                <button
                  onClick={onOpenLeaderboard}
                  className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs text-amber-300 bg-amber-950/70 hover:bg-amber-900/70 border border-amber-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trophy className="w-4 h-4 text-amber-400" />
                  <span>LEADERBOARD</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Game Over Screen */}
      {isGameOver && (
        <div className="absolute inset-0 bg-slate-950/92 z-30 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900 border border-rose-500/40 rounded-2xl p-8 text-center shadow-2xl shadow-rose-500/20">
            <h3 className="text-2xl font-extrabold font-display tracking-wider text-rose-500 mb-1 uppercase">
              Singularity Collapse
            </h3>
            <p className="text-xs text-slate-400 mb-6">Your craft crossed the event horizon and collapsed.</p>

            <div className="grid grid-cols-2 gap-3 text-left mb-6">
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Flight Score</div>
                <div className="text-2xl font-bold font-mono-num text-white">{score.toLocaleString()}</div>
              </div>
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Distance</div>
                <div className="text-2xl font-bold font-mono-num text-white">
                  {distance.toFixed(1)}
                  <span className="text-xs font-sans text-slate-400 ml-1">AU</span>
                </div>
              </div>
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Near Misses</div>
                <div className="text-2xl font-bold font-mono-num text-emerald-400">{nearMisses}</div>
              </div>
              <div className="bg-slate-800/70 border border-slate-700/60 p-3 rounded-xl">
                <div className="text-[10px] text-slate-400 font-semibold uppercase">Cores · Tier</div>
                <div className="text-2xl font-bold font-mono-num text-amber-300">
                  {coresDestroyed} <span className="text-xs text-sky-400 font-semibold">· T-{stateRef.current.difficultyTier}</span>
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => handleStartGame(true)}
                className="flex-1 py-3 px-4 rounded-xl font-bold text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Award className="w-4 h-4" />
                <span>TUTORIAL</span>
              </button>

              <button
                onClick={() => handleStartGame(false)}
                className="flex-1 py-3 px-4 rounded-xl font-bold text-xs text-white bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 shadow-lg shadow-indigo-500/30 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>RELAUNCH</span>
              </button>
            </div>

            <div className="flex gap-2.5 mt-3">
              {onOpenMedals && (
                <button
                  onClick={onOpenMedals}
                  className="flex-1 py-2.5 px-3 rounded-xl font-bold text-xs text-amber-200 bg-slate-800 hover:bg-slate-700 border border-amber-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Medal className="w-4 h-4 text-amber-400" />
                  <span>MEDALS ({unlockedMedalCount}/{totalMedalCount})</span>
                </button>
              )}

              {onOpenLeaderboard && (
                <button
                  onClick={onOpenLeaderboard}
                  className="flex-1 py-2.5 px-3 rounded-xl font-bold text-xs text-amber-300 bg-amber-950/70 hover:bg-amber-900/70 border border-amber-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trophy className="w-4 h-4 text-amber-400" />
                  <span>LEADERBOARD</span>
                </button>
              )}
            </div>

            {onSaveToDrive && (
              <button
                onClick={onSaveToDrive}
                className="w-full mt-2.5 py-2.5 px-4 rounded-xl font-bold text-xs text-cyan-300 bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-500/50 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-cyan-950"
              >
                <HardDrive className="w-4 h-4 text-cyan-400" />
                <span>SAVE FLIGHT TELEMETRY TO GOOGLE DRIVE</span>
              </button>
            )}

            <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] text-cyan-400/80 font-mono flex items-center justify-center gap-2">
              <Mic className="w-3.5 h-3.5 text-cyan-400" />
              <span>Voice active with Gemini Live: say &ldquo;Relaunch&rdquo; or &ldquo;Open Drive&rdquo;</span>
            </div>
          </div>
        </div>
      )}

      {/* Voice Commands Guide Modal */}
      {showVoiceHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90">
          <div className="bg-slate-900 border border-cyan-500/40 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-cyan-950 border border-cyan-700 text-cyan-300">
                  <Mic className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base font-display">Pollux Live Voice Comms</h3>
                  <div className="text-[11px] text-slate-400">
                    Real-time Gemini 3.8 Live conversation &amp; cockpit control (Press V)
                  </div>
                </div>
              </div>
              <button
                onClick={() => setShowVoiceHelp(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl flex items-start gap-3">
                <span className="font-mono text-cyan-400 font-bold shrink-0">&ldquo;Fire&rdquo; / &ldquo;Shoot&rdquo;</span>
                <span className="text-slate-300">Pollux discharges dual plasma blasters via Live tool calling.</span>
              </div>
              <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl flex items-start gap-3">
                <span className="font-mono text-cyan-400 font-bold shrink-0">&ldquo;Shield Up&rdquo; / &ldquo;Drop&rdquo;</span>
                <span className="text-slate-300">Engages or drops your refractive antigravity shield mid-flight.</span>
              </div>
              <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl flex items-start gap-3">
                <span className="font-mono text-cyan-400 font-bold shrink-0">&ldquo;Status Report&rdquo;</span>
                <span className="text-slate-300">Pollux reads live shields, distance AU, near misses, and tier aloud.</span>
              </div>
              <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl flex items-start gap-3">
                <span className="font-mono text-cyan-400 font-bold shrink-0">&ldquo;Relaunch&rdquo;</span>
                <span className="text-slate-300">Relaunches the AGP-1 starcraft hands-free.</span>
              </div>
              <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl flex items-start gap-3">
                <span className="font-mono text-cyan-400 font-bold shrink-0">Natural Conversation</span>
                <span className="text-slate-300">
                  Talk freely with Pollux about incoming threats, strategy, or multi-cloud mesh status!
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                onClick={() => {
                  handleToggleVoice();
                  setShowVoiceHelp(false);
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isVoiceActive
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30'
                    : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 font-bold'
                }`}
              >
                {isVoiceActive ? 'Disconnect Live Voice' : 'Connect Live Voice Now'}
              </button>

              <button
                onClick={() => setShowVoiceHelp(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
