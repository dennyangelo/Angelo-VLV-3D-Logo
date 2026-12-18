import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  INTRO_DURATION_SECONDS,
  clamp01,
  computeHaloDrawState,
  computeIntroState,
  computeLoopPose,
  computeMedallionLoopState,
  type IntroTimelineState,
  type LoopPreset,
  type StageBackdrop,
  type StageShape,
} from '../motion/choreography';
import type { HaloColorPalette } from '../motion/svgCleanup';
import {
  createBrushedGrainTexture,
  createHaloSatinGrainTexture,
  createLuxuryStudioEnvironment,
} from './materials';
import { createSculptedHaloGeometry } from './haloGeometry';
import {
  DEFAULT_VLV_LOGO_URL,
  LUXURY_GOLD_HALO_PALETTE,
  NORMAL_LOGO_HALO_PALETTE,
  VLV_DEFAULT_HALO_PLACEMENT,
  buildVlvLogoFromImage,
  buildVlvLogoFromSvgText,
  loadImageAsset,
  rasterizeSvgToImage,
  type BuiltVlvLogo,
  type CustomLogoSource,
  type HaloPlacement,
} from './logoBuilders';

export const MIN_STAGE_ZOOM = 0.65;
export const MAX_STAGE_ZOOM = 4.5;

export interface StageConfig {
  loopPreset: LoopPreset;
  stageShape: StageShape;
  backdrop: StageBackdrop;
  goldMode: boolean;
  glowFx: boolean;
  speed: number;
  paused: boolean;
  customLogo: CustomLogoSource | null;
  reducedMotion: boolean;
  /** Manual loading progress override [0..100], or null for automatic intro -> loop playback */
  manualLoadProgress: number | null;
  /** True when cinema/fullscreen view is active (centers framing & maximizes logo scale) */
  fullscreenView: boolean;
  /** True when bottom dock is collapsed */
  dockCollapsed: boolean;
  /** Suspends WebGL render ticks while an alternate renderer (e.g. ASCII Variation) is active */
  suspended?: boolean;
}

export interface StageMetrics {
  triangles: number;
  parts: number;
  isSoftwareGl: boolean;
}

export interface StageCallbacks {
  onIntroUpdate: (state: IntroTimelineState) => void;
  onMetricsUpdate: (metrics: StageMetrics) => void;
  onZoomChange?: (zoom: number) => void;
  onError: (message: string | null) => void;
}

const BACKDROP_THEME: Record<
  StageBackdrop,
  {
    pageBg: string;
    medallionInner: string;
    medallionEdge: string;
    hemiSky: string;
    hemiGround: string;
    rimTint: string;
  }
> = {
  obsidian: {
    pageBg: '#070709',
    medallionInner: '#131317',
    medallionEdge: '#07070a',
    hemiSky: '#d4dce8',
    hemiGround: '#14151a',
    rimTint: '#f2f4fa',
  },
  'warm-dark': {
    pageBg: '#12100E',
    medallionInner: '#1a1612',
    medallionEdge: '#0a0907',
    hemiSky: '#ebe0cf',
    hemiGround: '#18140f',
    rimTint: '#ffe8b8',
  },
  gallery: {
    pageBg: '#F4F2ED',
    medallionInner: '#15151a',
    medallionEdge: '#09090c',
    hemiSky: '#ffffff',
    hemiGround: '#d4d0c8',
    rimTint: '#f0f2f7',
  },
};

/**
 * Custom EffectComposer Pass that renders our 2-layer Medallion + Hero scene
 * directly into the multisampled HDR HalfFloat render target with clean depth separation.
 */
class DualStageRenderPass extends Pass {
  private clearColor = new THREE.Color('#070709');
  private renderCallback: () => void;

  constructor(renderCallback: () => void) {
    super();
    this.needsSwap = false;
    this.renderCallback = renderCallback;
  }

  public setBackdropColor(hex: string): void {
    this.clearColor.set(hex);
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    const prevAutoClear = renderer.autoClear;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 1);
    renderer.clear(true, true, true);
    this.renderCallback();
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = prevAutoClear;
  }
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Soft radial shimmer texture for subtle medallion perimeter light */
function createSparkTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
    grad.addColorStop(0.0, 'rgba(255, 253, 244, 0.96)');
    grad.addColorStop(0.16, 'rgba(255, 236, 170, 0.62)');
    grad.addColorStop(0.42, 'rgba(235, 190, 82, 0.16)');
    grad.addColorStop(1.0, 'rgba(220, 165, 45, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Refined 4-point horology diamond-glint optical texture:
 * Crisp pinpoint specular core + delicate anamorphic champagne cross-rays
 * (replaces blurry yellow fog balls with authentic watchmaking specular sparkle).
 */
function createOpticalGlintTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // 1. Tight crisp champagne-white optical core
    const core = ctx.createRadialGradient(cx, cx, 0.5, cx, cx, size * 0.14);
    core.addColorStop(0.0, 'rgba(255, 254, 248, 1.0)');
    core.addColorStop(0.28, 'rgba(255, 242, 200, 0.85)');
    core.addColorStop(0.68, 'rgba(242, 204, 110, 0.22)');
    core.addColorStop(1.0, 'rgba(230, 180, 72, 0.0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);

    // 2. Slender horizontal anamorphic glint ray
    ctx.save();
    ctx.translate(cx, cx);
    ctx.scale(1.0, 0.045);
    const hRay = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 0.46);
    hRay.addColorStop(0.0, 'rgba(255, 253, 245, 0.95)');
    hRay.addColorStop(0.32, 'rgba(255, 236, 178, 0.48)');
    hRay.addColorStop(0.7, 'rgba(235, 194, 98, 0.10)');
    hRay.addColorStop(1.0, 'rgba(235, 194, 98, 0.0)');
    ctx.fillStyle = hRay;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Delicate vertical cross ray (shorter for authentic anamorphic lens feel)
    ctx.save();
    ctx.translate(cx, cx);
    ctx.scale(0.042, 0.62);
    const vRay = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 0.44);
    vRay.addColorStop(0.0, 'rgba(255, 253, 245, 0.88)');
    vRay.addColorStop(0.35, 'rgba(255, 236, 178, 0.36)');
    vRay.addColorStop(1.0, 'rgba(235, 194, 98, 0.0)');
    ctx.fillStyle = vRay;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural radial studio lighting disc for the circular "Rondje" medallion backdrop */
function createMedallionDiscTexture(
  innerHex: string,
  edgeHex: string
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(
      size * 0.54,
      size * 0.34,
      size * 0.04,
      cx,
      cx,
      size * 0.5
    );
    grad.addColorStop(0.0, innerHex);
    grad.addColorStop(0.68, edgeHex);
    grad.addColorStop(1.0, '#040406');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Smooth analytical elliptical studio shadow texture for the floating 3D emblem on the medallion plate */
function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.48);
    grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.12)');
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Mathematically true horizontal 3D circular curve in the XZ plane */
class CircularHaloCurve extends THREE.Curve<THREE.Vector3> {
  private radius: number;
  private startPhase: number;

  constructor(radius: number, startPhase = Math.PI) {
    super();
    this.radius = radius;
    this.startPhase = startPhase;
  }

  public getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const angle = this.startPhase + t * Math.PI * 2;
    return optionalTarget.set(
      Math.cos(angle) * this.radius,
      0,
      Math.sin(angle) * this.radius
    );
  }
}

/** Clockwise XY circle curve starting at 12 o'clock for the live-drawing circular medallion rim */
class CircularMedallionCurve extends THREE.Curve<THREE.Vector3> {
  private radius: number;

  constructor(radius: number) {
    super();
    this.radius = radius;
  }

  public getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const angle = Math.PI * 0.5 - t * Math.PI * 2;
    return optionalTarget.set(
      Math.cos(angle) * this.radius,
      Math.sin(angle) * this.radius,
      0
    );
  }
}

/** Smooth arc curve in the XY plane for travelling chamfer highlight & outer horology orbital accents */
class CircularArcCurve extends THREE.Curve<THREE.Vector3> {
  private radius: number;
  private startAngle: number;
  private sweepAngle: number;

  constructor(radius: number, startAngle: number, sweepAngle: number) {
    super();
    this.radius = radius;
    this.startAngle = startAngle;
    this.sweepAngle = sweepAngle;
  }

  public getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const angle = this.startAngle + t * this.sweepAngle;
    return optionalTarget.set(
      Math.cos(angle) * this.radius,
      Math.sin(angle) * this.radius,
      0
    );
  }
}

interface DrawingHaloRig {
  /** Rigidly mounted directly inside rigGroup above the A's crown (ZERO counter-rotation!) */
  group: THREE.Group;
  tiltX: number;
  rollZ: number;
  curve: CircularHaloCurve;
  coreGeo: THREE.BufferGeometry;
  coreMat: THREE.MeshPhysicalMaterial;
  trimUniforms: {
    uTrimStart: { value: number };
    uTrimEnd: { value: number };
    uRadius: { value: number };
    uSweepU: { value: number };
    uTipU: { value: number };
    uGlowFx: { value: number };
    uGlowStrength: { value: number };
    uTipGlow: { value: number };
    uClosureFlash: { value: number };
  };
  coreMesh: THREE.Mesh;
  sparkSprite: THREE.Sprite;
  sparkMat: THREE.SpriteMaterial;
  sparkFlareSprite: THREE.Sprite;
  sparkFlareMat: THREE.SpriteMaterial;
  tubularSegments: number;
  triangleCount: number;
  basePos: THREE.Vector3;
  dispose: () => void;
}

const _targetSkyColor = new THREE.Color();
const _targetGroundColor = new THREE.Color();
const _sparkPos = new THREE.Vector3();
const _sparkWorldPos = new THREE.Vector3();
const _arcMidLocal = new THREE.Vector3();
const _arcMidWorld = new THREE.Vector3();
const _tipWorldPos = new THREE.Vector3();
const _rimSparkPos = new THREE.Vector3();

export class LogoStageController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private stageRenderPass: DualStageRenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private rigGroup: THREE.Group;
  private medallionGroup: THREE.Group;
  private medallionDiscMesh: THREE.Mesh;
  private medallionDiscMat: THREE.MeshPhysicalMaterial;
  private medallionDiscTex: THREE.CanvasTexture;
  private medallionShadowMesh: THREE.Mesh;
  private medallionShadowMat: THREE.MeshBasicMaterial;
  private medallionShadowTex: THREE.CanvasTexture;
  private medallionRimCurve: CircularMedallionCurve;
  private medallionRimGeo: THREE.TubeGeometry;
  private medallionRimMesh: THREE.Mesh;
  private medallionRimMat: THREE.MeshPhysicalMaterial;
  private medallionRimSegs = 288;
  private medallionRimRadialSegs = 32;
  private medallionSweepGroup: THREE.Group;
  private medallionSweepGeo: THREE.TubeGeometry;
  private medallionSweepMat: THREE.MeshBasicMaterial;
  private medallionSweepMesh: THREE.Mesh;
  private medallionOuterOrbitGroup: THREE.Group;
  private medallionOuterOrbitGeos: THREE.TubeGeometry[] = [];
  private medallionOuterOrbitMat: THREE.MeshPhysicalMaterial;
  private medallionSparkSprite: THREE.Sprite;
  private medallionSparkMat: THREE.SpriteMaterial;
  private medallionCoronaSprite: THREE.Sprite;
  private medallionCoronaMat: THREE.SpriteMaterial;

  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private haloLight: THREE.PointLight;
  private haloTipLight: THREE.PointLight;
  private softboxLight: THREE.RectAreaLight | null = null;
  private sparkTex: THREE.CanvasTexture;
  private glintTex: THREE.CanvasTexture;
  private grainTexture: THREE.CanvasTexture;
  private haloGrainTexture: THREE.CanvasTexture;
  private envRenderTarget: THREE.WebGLRenderTarget;

  private defaultVlvImage: HTMLImageElement | null = null;
  private currentLogo: BuiltVlvLogo | null = null;
  private activeHaloPalette: HaloColorPalette = { ...NORMAL_LOGO_HALO_PALETTE };
  private haloRig: DrawingHaloRig;
  private logoLoadNonce = 0;

  private isSoftwareGl: boolean;
  private config: StageConfig;
  private callbacks: StageCallbacks;

  private disposed = false;
  private frameId = 0;
  private lastTimestamp = 0;
  private introElapsed = 0;
  private smoothedIntroProgress = 0;
  private loopBlend = 0;
  private lightOrbitBlend = 0;
  private skipIntro = false;
  private loopTime = 0;
  private lastIntroEmit = -1;
  private lastReportedPercent = -1;
  private lastSettledReported = false;

  // Smoothly damped camera framing, zoom & pan inspection state
  private targetBaseDist = 8.4;
  private currentBaseDist = 8.4;
  private targetLookOffsetY = -0.44;
  private currentLookOffsetY = -0.44;
  private targetZoom = 1.0;
  private currentZoom = 1.0;
  private lastReportedZoom = 1.0;
  private panTargetX = 0;
  private panTargetY = 0;
  private panCurrentX = 0;
  private panCurrentY = 0;

  private pointerTargetX = 0;
  private pointerTargetY = 0;
  private pointerCurrentX = 0;
  private pointerCurrentY = 0;
  private isDragging = false;
  private isPanning = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private dragSpinY = 0;
  private dragSpinX = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private resizeObserver: ResizeObserver | null = null;

  private boundResize: () => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundDblClick: (e: MouseEvent) => void;
  private boundContextMenu: (e: MouseEvent) => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;

  constructor(
    container: HTMLElement,
    initialConfig: StageConfig,
    callbacks: StageCallbacks,
    skipIntro = false
  ) {
    this.container = container;
    this.config = { ...initialConfig };
    this.callbacks = callbacks;
    this.skipIntro = skipIntro;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.smoothedIntroProgress = skipIntro ? 1 : 0;
    this.loopBlend = skipIntro ? 1 : 0;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    // Supersampled 1.5x-2x backing store + 4x MSAA HalfFloat + HDR UnrealBloom + OutputPass + post-tonemap SMAA:
    // Eliminates ALL geometric stair-stepping AND post-tonemap metallic bevel specular aliasing!
    const pixelRatio = this.isSoftwareGl
      ? 1
      : Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    // Keep shadow maps disabled for floating jewelry emblem (eliminates blocky self-shadowing across bevels!)
    this.renderer.shadowMap.enabled = false;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'logo-stage-canvas');
    container.appendChild(this.renderer.domElement);

    const theme = BACKDROP_THEME[this.config.backdrop];
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 60);
    this.updateCameraFraming(width, height, true);

    if (!this.isSoftwareGl) {
      this.composerTarget = new THREE.WebGLRenderTarget(
        Math.max(1, Math.round(width * pixelRatio)),
        Math.max(1, Math.round(height * pixelRatio)),
        {
          type: THREE.HalfFloatType,
          samples: 4,
        }
      );
      this.composer = new EffectComposer(this.renderer, this.composerTarget);
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);

      this.stageRenderPass = new DualStageRenderPass(() =>
        this.renderSceneLayers()
      );
      this.stageRenderPass.setBackdropColor(
        this.config.backdrop === 'gallery' ? '#faf8f3' : theme.pageBg
      );
      this.composer.addPass(this.stageRenderPass);

      // Crisp selective HDR optical bloom (threshold 1.42 -> ONLY genuine hot champagne glint peaks bloom, ZERO yellow fog or haze!)
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.24,
        0.42,
        1.42
      );
      this.composer.addPass(this.bloomPass);

      // ACES Filmic tone-mapping + sRGB output
      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);

      // Subpixel Morphological Anti-Aliasing AFTER tone-mapping: silky smooth specular bevels & curved edges!
      this.smaaPass = new SMAAPass();
      this.composer.addPass(this.smaaPass);
    }

    // Custom high-contrast Luxury Jewelry Studio HDR environment
    this.envRenderTarget = createLuxuryStudioEnvironment(this.renderer);
    this.scene.environment = this.envRenderTarget.texture;

    // Balanced luxury studio 3-point lighting tailored to satin porcelain & 18k champagne gold
    this.hemiLight = new THREE.HemisphereLight(
      theme.hemiSky,
      theme.hemiGround,
      0.72
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#fff6e8', 1.88);
    this.keyLight.position.set(3.2, 4.4, 5.6);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(theme.rimTint, 1.38);
    this.rimLight.position.set(-4.0, 2.4, -3.2);
    this.scene.add(this.rimLight);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      this.softboxLight = new THREE.RectAreaLight('#fff8eb', 1.75, 4.4, 1.4);
      this.softboxLight.position.set(0.4, 3.8, 2.8);
      this.softboxLight.lookAt(0, 0, 0);
      this.scene.add(this.softboxLight);
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.grainTexture = createBrushedGrainTexture(maxAniso);
    this.haloGrainTexture = createHaloSatinGrainTexture(maxAniso);
    this.sparkTex = createSparkTexture();
    this.glintTex = createOpticalGlintTexture();

    // Subtle physical indirect bounce rig (disabled in Pass 1 Medallion, active in Pass 2 Hero):
    // 1) haloLight casts gentle warm champagne bounce onto the curved top arch & bevels of the A
    // 2) haloTipLight tracks the moving tip for a clean subtle specular catch along the A's upper curve
    this.haloLight = new THREE.PointLight('#ffe3a3', 0.42, 3.2, 2.0);
    this.haloLight.position.set(0.5, 0.94, 0.18);
    this.scene.add(this.haloLight);

    this.haloTipLight = new THREE.PointLight('#ffefc4', 0.28, 2.2, 2.0);
    this.haloTipLight.position.set(0.5, 0.94, 0.18);
    this.scene.add(this.haloTipLight);

    // Animated Circular Studio Medallion ("Rondje" background with deep satin obsidian finish + exact logo silhouette shadow)
    this.medallionGroup = new THREE.Group();
    this.medallionGroup.position.set(0, 0, -0.68);

    this.medallionDiscTex = createMedallionDiscTexture(
      theme.medallionInner,
      theme.medallionEdge
    );
    this.medallionDiscMat = new THREE.MeshPhysicalMaterial({
      map: this.medallionDiscTex,
      bumpMap: this.grainTexture,
      bumpScale: 0.0008,
      metalness: 0.22,
      roughness: 0.72,
      clearcoat: 0.14,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.38,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    const discGeo = new THREE.CircleGeometry(1.92, 192);
    this.medallionDiscMesh = new THREE.Mesh(discGeo, this.medallionDiscMat);
    this.medallionDiscMesh.renderOrder = -10;
    this.medallionGroup.add(this.medallionDiscMesh);

    // Soft directional silhouette shadow cast by the floating 3D emblem onto the satin obsidian medallion
    this.medallionShadowTex = createSoftShadowTexture();
    this.medallionShadowMat = new THREE.MeshBasicMaterial({
      map: this.medallionShadowTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const shadowGeo = new THREE.PlaneGeometry(2.8, 2.8);
    this.medallionShadowMesh = new THREE.Mesh(shadowGeo, this.medallionShadowMat);
    this.medallionShadowMesh.position.set(-0.08, -0.09, 0.003);
    this.medallionShadowMesh.renderOrder = -9;
    this.medallionGroup.add(this.medallionShadowMesh);

    // 1. Live-drawing precision-milled perimeter loading ring (brushed silver-platinum in Normaal, 18k gold in Goud)
    this.medallionRimCurve = new CircularMedallionCurve(1.925);
    this.medallionRimGeo = new THREE.TubeGeometry(
      this.medallionRimCurve,
      this.medallionRimSegs,
      0.017,
      this.medallionRimRadialSegs,
      true
    );
    this.medallionRimMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#c6cbd4'),
      emissive: new THREE.Color('#1d2129'),
      emissiveIntensity: 0.08,
      bumpMap: this.grainTexture,
      bumpScale: 0.0014,
      metalness: 0.86,
      roughness: 0.25,
      clearcoat: 0.48,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.32,
      depthWrite: false,
    });
    this.medallionRimMesh = new THREE.Mesh(
      this.medallionRimGeo,
      this.medallionRimMat
    );
    this.medallionRimMesh.position.z = 0.01;
    this.medallionRimMesh.renderOrder = -8;
    this.medallionGroup.add(this.medallionRimMesh);

    // 2. Crisp travelling specular sweep arc gliding 360° around the medallion rim
    this.medallionSweepGroup = new THREE.Group();
    this.medallionSweepGroup.position.z = 0.012;
    const sweepCurve = new CircularArcCurve(1.925, Math.PI * 0.5, Math.PI * 0.34);
    this.medallionSweepGeo = new THREE.TubeGeometry(sweepCurve, 64, 0.025, 16, false);
    this.medallionSweepMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffd96b'),
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.medallionSweepMesh = new THREE.Mesh(
      this.medallionSweepGeo,
      this.medallionSweepMat
    );
    this.medallionSweepMesh.renderOrder = -7;
    this.medallionSweepGroup.add(this.medallionSweepMesh);
    this.medallionGroup.add(this.medallionSweepGroup);

    // 3. Crisp counter-rotating outer brushed-gold horology orbital arcs (0.0092 radius avoids sub-pixel aliasing!)
    this.medallionOuterOrbitGroup = new THREE.Group();
    this.medallionOuterOrbitGroup.position.z = 0.008;
    this.medallionOuterOrbitMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(LUXURY_GOLD_HALO_PALETTE.coreHex),
      emissive: new THREE.Color(LUXURY_GOLD_HALO_PALETTE.emissiveHex),
      emissiveIntensity: 0.12,
      bumpMap: this.grainTexture,
      bumpScale: 0.0015,
      metalness: 0.93,
      roughness: 0.22,
      transparent: true,
      opacity: 0.66,
      envMapIntensity: 1.42,
      depthWrite: false,
    });
    const arcSpan = Math.PI * 0.22;
    for (let k = 0; k < 2; k++) {
      const outerArcCurve = new CircularArcCurve(
        2.03,
        k * Math.PI + Math.PI * 0.18,
        arcSpan
      );
      const outerArcGeo = new THREE.TubeGeometry(
        outerArcCurve,
        64,
        0.0092,
        16,
        false
      );
      this.medallionOuterOrbitGeos.push(outerArcGeo);
      const outerArcMesh = new THREE.Mesh(
        outerArcGeo,
        this.medallionOuterOrbitMat
      );
      outerArcMesh.renderOrder = -8;
      this.medallionOuterOrbitGroup.add(outerArcMesh);
    }
    this.medallionGroup.add(this.medallionOuterOrbitGroup);

    // 4. Refined optical diamond glint & warm golden halo riding the medallion perimeter
    this.medallionSparkMat = new THREE.SpriteMaterial({
      map: this.glintTex,
      color: new THREE.Color('#fff5d4'),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.medallionSparkSprite = new THREE.Sprite(this.medallionSparkMat);
    this.medallionSparkSprite.scale.setScalar(0.24);
    this.medallionSparkSprite.position.z = 0.03;
    this.medallionSparkSprite.renderOrder = -6;
    this.medallionGroup.add(this.medallionSparkSprite);

    this.medallionCoronaMat = new THREE.SpriteMaterial({
      map: this.sparkTex,
      color: new THREE.Color('#f7c64d'),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.medallionCoronaSprite = new THREE.Sprite(this.medallionCoronaMat);
    this.medallionCoronaSprite.scale.setScalar(0.36);
    this.medallionCoronaSprite.position.z = 0.025;
    this.medallionCoronaSprite.renderOrder = -6;
    this.medallionGroup.add(this.medallionCoronaSprite);

    this.medallionGroup.visible = this.config.stageShape === 'circle';
    this.scene.add(this.medallionGroup);

    // Hero logo rig (holds the calligraphic A + rigidly mounted architectural 3D Golden Halo)
    this.rigGroup = new THREE.Group();
    this.scene.add(this.rigGroup);

    // Build initial Live-Drawing 3D Golden Halo rig (ZERO flat 2D aura plane!)
    this.haloRig = this.createDrawingHaloRig(
      VLV_DEFAULT_HALO_PLACEMENT,
      this.activeHaloPalette
    );
    this.rigGroup.add(this.haloRig.group);
    this.syncGlowMaterialMode();

    // Load user's exact VLV PNG asset asynchronously (and build custom SVG/PNG immediately if saved)
    if (this.config.customLogo) {
      this.rebuildActiveLogo();
    }
    loadImageAsset(DEFAULT_VLV_LOGO_URL)
      .then((img) => {
        if (this.disposed) return;
        this.defaultVlvImage = img;
        if (!this.config.customLogo) {
          this.rebuildActiveLogo();
        }
      })
      .catch((err) => {
        if (!this.disposed) {
          this.callbacks.onError(
            err instanceof Error ? err.message : 'Logo kon niet laden.'
          );
        }
      });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.boundResize = () => this.handleResize();
    this.boundPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
    this.boundPointerDown = (e: PointerEvent) => this.handlePointerDown(e);
    this.boundPointerUp = (e: PointerEvent) => this.handlePointerUp(e);
    this.boundWheel = (e: WheelEvent) => this.handleWheel(e);
    this.boundDblClick = (e: MouseEvent) => this.handleDoubleClick(e);
    this.boundContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.cancelScheduledFrame();
    };
    this.boundContextRestored = () => {
      this.lastTimestamp = performance.now();
      this.scheduleNextTick();
    };

    window.addEventListener('resize', this.boundResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('pointermove', this.boundPointerMove, {
      passive: true,
    });
    this.renderer.domElement.addEventListener(
      'pointerdown',
      this.boundPointerDown
    );
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    this.renderer.domElement.addEventListener('wheel', this.boundWheel, {
      passive: false,
    });
    this.renderer.domElement.addEventListener('dblclick', this.boundDblClick);
    this.renderer.domElement.addEventListener(
      'contextmenu',
      this.boundContextMenu
    );
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.boundContextLost
    );
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.boundContextRestored
    );

    const initialIntro = computeIntroState(0, this.skipIntro);
    this.callbacks.onIntroUpdate(initialIntro);
    this.lastSettledReported = initialIntro.isSettled;
    this.lastReportedPercent = initialIntro.loaderPercent;

    this.lastTimestamp = performance.now();
    this.tick();
  }

  private createDrawingHaloRig(
    placement: HaloPlacement,
    palette: HaloColorPalette
  ): DrawingHaloRig {
    // RIGIDLY mounted directly inside rigGroup above the A's crown:
    // ZERO counter-rotation gimmick -> 100% physically locked to the A from EVERY 360° Orbit angle!
    const group = new THREE.Group();
    const rollZ = placement.rollZ ?? 0.024;
    group.position.set(placement.centerX, placement.centerY, placement.centerZ);
    group.rotation.set(placement.tiltX, 0, rollZ);

    const tubularSegments = 320;
    const curve = new CircularHaloCurve(placement.radius);
    // High-definition sculpted jewelry signet-band proportions calibrated from image_4724cbe5.png:
    // Lush cushion-bevel cross-section (40 profile points × 320 tubular segments) — razor-sharp even at 450% macro zoom!
    const bandWidth = placement.tubeRadius * 2.04;
    const bandHeight = placement.tubeRadius * 1.22;

    // 1. Sculpted High-Resolution 18k Satin Gold Ring — EXACT 1:1 PBR alloy match with the A logo gold chassis!
    const coreRes = createSculptedHaloGeometry({
      radius: placement.radius,
      bandWidth,
      bandHeight,
      tubularSegments,
      profileSteps: 9,
      squirclePower: 2.35,
    });

    const goldMode = this.config.goldMode;
    const baseGoldColor = goldMode ? '#e5b93a' : '#d4a62a';
    const baseMetalness = goldMode ? 0.82 : 0.62;
    const baseRoughness = goldMode ? 0.19 : 0.25;
    const baseClearcoat = goldMode ? 0.45 : 0.35;
    const baseClearcoatRoughness = goldMode ? 0.12 : 0.18;
    const baseEnvIntensity = goldMode ? 1.32 : 1.15;
    const baseEmissiveIntensity = goldMode ? 0.06 : 0.04;

    const trimUniforms = {
      uTrimStart: { value: 0 },
      uTrimEnd: { value: 1 },
      uRadius: { value: placement.radius },
      uSweepU: { value: 0 },
      uTipU: { value: 0 },
      uGlowFx: { value: this.config.glowFx ? 1 : 0 },
      uGlowStrength: { value: 0.9 },
      uTipGlow: { value: 0 },
      uClosureFlash: { value: 0 },
    };

    const coreMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(baseGoldColor),
      emissive: new THREE.Color(palette.emissiveHex),
      emissiveIntensity: baseEmissiveIntensity,
      metalness: baseMetalness,
      roughness: baseRoughness,
      bumpMap: this.haloGrainTexture,
      bumpScale: 0.00028,
      clearcoat: baseClearcoat,
      clearcoatRoughness: baseClearcoatRoughness,
      envMapIntensity: baseEnvIntensity,
    });
    // Continuous parametric arc-remapping GPU shader:
    // - ALL 320 tubular segments smoothly span [uTrimStart, uTrimEnd] with ZERO fragment discard & ZERO step-snapping!
    // - Analytical hemispherical rounded tips with smooth axial normals kiss and weld seamlessly as span -> 1.0
    // - Pure opaque PBR HDR Fresnel optical glow feeds UnrealBloomPass with ZERO transparent shell ghost lines behind the A!
    coreMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTrimStart = trimUniforms.uTrimStart;
      shader.uniforms.uTrimEnd = trimUniforms.uTrimEnd;
      shader.uniforms.uRadius = trimUniforms.uRadius;
      shader.uniforms.uSweepU = trimUniforms.uSweepU;
      shader.uniforms.uTipU = trimUniforms.uTipU;
      shader.uniforms.uGlowFx = trimUniforms.uGlowFx;
      shader.uniforms.uGlowStrength = trimUniforms.uGlowStrength;
      shader.uniforms.uTipGlow = trimUniforms.uTipGlow;
      shader.uniforms.uClosureFlash = trimUniforms.uClosureFlash;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTrimStart;
uniform float uTrimEnd;
uniform float uRadius;
varying float vHaloU;
varying float vTipHot;`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
float haloSpan = clamp(uTrimEnd - uTrimStart, 0.0, 1.0);
float haloU = mix(uTrimStart, uTrimEnd, uv.x);
vHaloU = haloU;

float origTheta = 3.14159265359 + uv.x * 6.28318530718;
vec3 origRadDir = vec3(cos(origTheta), 0.0, sin(origTheta));
float haloROff = dot(position, origRadDir) - uRadius;
float haloYOff = position.y;
float haloNR = dot(objectNormal, origRadDir);
float haloNY = objectNormal.y;

float newTheta = 3.14159265359 + haloU * 6.28318530718;
vec3 newRadDir = vec3(cos(newTheta), 0.0, sin(newTheta));
vec3 newTanDir = vec3(-sin(newTheta), 0.0, cos(newTheta));

float openFactor = 1.0 - smoothstep(0.90, 0.999, haloSpan);
float emergeScale = smoothstep(0.0, 0.055, haloSpan);
float dStart = uv.x * haloSpan;
float dEnd = (1.0 - uv.x) * haloSpan;
float capLen = min(0.055, max(0.0005, haloSpan * 0.36));
float tStart = clamp(dStart / capLen, 0.0, 1.0);
float tEnd = clamp(dEnd / capLen, 0.0, 1.0);
float capStart = sqrt(clamp(tStart * (2.0 - tStart), 0.0, 1.0));
float capEnd = sqrt(clamp(tEnd * (2.0 - tEnd), 0.0, 1.0));
float haloTipScale = mix(1.0, capStart * capEnd, openFactor) * emergeScale;

float tipAxial = ((1.0 - tEnd) - (1.0 - tStart)) * openFactor;
vec3 remappedBaseNormal = newRadDir * haloNR + vec3(0.0, haloNY, 0.0);
objectNormal = normalize(remappedBaseNormal * max(0.08, haloTipScale) + newTanDir * tipAxial);

float hotLen = min(0.055, max(0.001, haloSpan * 0.28));
float hotStart = (1.0 - smoothstep(0.0, hotLen, dStart)) * openFactor;
float hotEnd = (1.0 - smoothstep(0.0, hotLen, dEnd)) * openFactor;
vTipHot = max(hotStart, hotEnd);`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
transformed = newRadDir * (uRadius + haloROff * haloTipScale) + vec3(0.0, haloYOff * haloTipScale, 0.0);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uSweepU;
uniform float uTipU;
uniform float uGlowFx;
uniform float uGlowStrength;
uniform float uTipGlow;
uniform float uClosureFlash;
varying float vHaloU;
varying float vTipHot;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
float haloNdotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
float haloRim = pow(1.0 - haloNdotV, 4.2);

float wrapDist = abs(fract(vHaloU - uSweepU + 0.5) - 0.5);
float sweepBand = pow(max(0.0, 1.0 - wrapDist / 0.068), 3.4);

float tipDist = abs(fract(vHaloU - uTipU + 0.5) - 0.5);
float tipWave = pow(max(0.0, 1.0 - tipDist / 0.055), 2.8) * uTipGlow;

vec3 rimGold = vec3(0.72, 0.56, 0.24);
vec3 sweepGold = vec3(1.55, 1.28, 0.72);
vec3 moltenGold = vec3(1.75, 1.42, 0.78);
vec3 closureGold = vec3(1.55, 1.32, 0.82);

totalEmissiveRadiance += rimGold * haloRim * (0.20 + uGlowStrength * 0.22) * uGlowFx;
totalEmissiveRadiance += sweepGold * sweepBand * (0.28 + uGlowStrength * 0.24) * uGlowFx;
totalEmissiveRadiance += moltenGold * (vTipHot * vTipHot * 0.65 + tipWave * 0.42) * (0.16 + uGlowFx * 0.54);
totalEmissiveRadiance += closureGold * uClosureFlash * (0.20 + 0.46 * uGlowFx);`
        );
    };
    coreMat.customProgramCacheKey = () => 'vlv-halo-parametric-arc-v4';

    const coreMesh = new THREE.Mesh(coreRes.geometry, coreMat);
    coreMesh.renderOrder = 2;
    group.add(coreMesh);

    // 2. Refined Precision Tip Glint: delicate 4-point diamond star + subtle champagne kiss
    const sparkMat = new THREE.SpriteMaterial({
      map: this.glintTex,
      color: new THREE.Color('#fffaf0').multiplyScalar(1.18),
      transparent: true,
      opacity: 0.62,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkSprite = new THREE.Sprite(sparkMat);
    sparkSprite.scale.setScalar(0.11);
    sparkSprite.renderOrder = 6;
    group.add(sparkSprite);

    const sparkFlareMat = new THREE.SpriteMaterial({
      map: this.sparkTex,
      color: new THREE.Color('#ffe39c'),
      transparent: true,
      opacity: 0.2,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkFlareSprite = new THREE.Sprite(sparkFlareMat);
    sparkFlareSprite.scale.setScalar(0.18);
    sparkFlareSprite.renderOrder = 5;
    group.add(sparkFlareSprite);

    const triangleCount = (coreRes.geometry.index?.count ?? 0) / 3;

    return {
      group,
      tiltX: placement.tiltX,
      rollZ,
      curve,
      coreGeo: coreRes.geometry,
      coreMat,
      trimUniforms,
      coreMesh,
      sparkSprite,
      sparkMat,
      sparkFlareSprite,
      sparkFlareMat,
      tubularSegments,
      triangleCount,
      basePos: group.position.clone(),
      dispose: () => {
        coreRes.geometry.dispose();
        coreMat.dispose();
        sparkMat.dispose();
        sparkFlareMat.dispose();
      },
    };
  }

  private syncGlowMaterialMode(): void {
    const isLightCanvas =
      this.config.backdrop === 'gallery' && this.config.stageShape === 'full';
    const goldMode = this.config.goldMode;
    const blending = isLightCanvas ? THREE.NormalBlending : THREE.AdditiveBlending;

    // Instantaneously toggle A front/trim materials between Normaal (original clean colors) and Goud (18k luxury)
    this.currentLogo?.setGoldMode(goldMode);

    const p = goldMode ? LUXURY_GOLD_HALO_PALETTE : NORMAL_LOGO_HALO_PALETTE;
    this.activeHaloPalette = { ...p };

    // Exact 1:1 PBR gold alloy parity with the A logo's gold chassis (realistic metallic shading, zero plastic glow!)
    const goldColor = goldMode ? '#e5b93a' : '#d4a62a';
    const metalness = goldMode ? 0.82 : 0.62;
    const roughness = goldMode ? 0.19 : 0.25;
    const clearcoat = goldMode ? 0.45 : 0.35;
    const clearcoatRoughness = goldMode ? 0.12 : 0.18;
    const envMapIntensity = goldMode ? 1.32 : 1.15;

    this.haloRig.coreMat.color.set(goldColor);
    this.haloRig.coreMat.emissive.set(p.emissiveHex);
    this.haloRig.coreMat.emissiveIntensity = goldMode ? 0.06 : 0.04;
    this.haloRig.coreMat.metalness = metalness;
    this.haloRig.coreMat.roughness = roughness;
    this.haloRig.coreMat.clearcoat = clearcoat;
    this.haloRig.coreMat.clearcoatRoughness = clearcoatRoughness;
    this.haloRig.coreMat.envMapIntensity = envMapIntensity;

    this.haloRig.sparkMat.blending = blending;
    this.haloRig.sparkMat.color
      .set(isLightCanvas ? '#cfa12c' : '#fffaf0')
      .multiplyScalar(isLightCanvas ? 0.9 : 1.18);
    this.haloRig.sparkMat.needsUpdate = true;

    this.haloRig.sparkFlareMat.blending = blending;
    this.haloRig.sparkFlareMat.color
      .set(isLightCanvas ? '#d8aa38' : '#ffe39c')
      .multiplyScalar(isLightCanvas ? 0.8 : 1.0);
    this.haloRig.sparkFlareMat.needsUpdate = true;

    this.haloLight.color.set(goldMode ? '#ffe5a8' : '#ffe3a3');
    this.haloTipLight.color.set('#ffefc4');
    if (this.stageRenderPass) {
      const bg =
        this.config.backdrop === 'gallery'
          ? '#faf8f3'
          : BACKDROP_THEME[this.config.backdrop].pageBg;
      this.stageRenderPass.setBackdropColor(bg);
    }

    // Outer loading ring: crisp brushed silver-platinum in Normaal mode, warm VLV 18k gold in Goud mode
    if (goldMode) {
      this.medallionRimMat.color.set(LUXURY_GOLD_HALO_PALETTE.coreHex);
      this.medallionRimMat.emissive.set(LUXURY_GOLD_HALO_PALETTE.emissiveHex);
      this.medallionRimMat.metalness = 0.84;
      this.medallionRimMat.roughness = 0.23;
      this.medallionRimMat.envMapIntensity = 1.38;

      this.medallionOuterOrbitMat.color.set(LUXURY_GOLD_HALO_PALETTE.coreHex);
      this.medallionOuterOrbitMat.emissive.set(LUXURY_GOLD_HALO_PALETTE.emissiveHex);
      this.medallionOuterOrbitMat.metalness = 0.84;
      this.medallionOuterOrbitMat.roughness = 0.24;

      this.medallionSweepMat.color.set('#ffe494');
      this.medallionSparkMat.color.set('#fff8d8');
      this.medallionCoronaMat.color.set('#e8c058');
    } else {
      this.medallionRimMat.color.set('#c6cbd4');
      this.medallionRimMat.emissive.set('#1d2129');
      this.medallionRimMat.metalness = 0.86;
      this.medallionRimMat.roughness = 0.25;
      this.medallionRimMat.envMapIntensity = 1.32;

      this.medallionOuterOrbitMat.color.set('#a8b0be');
      this.medallionOuterOrbitMat.emissive.set('#181c24');
      this.medallionOuterOrbitMat.metalness = 0.84;
      this.medallionOuterOrbitMat.roughness = 0.26;

      this.medallionSweepMat.color.set('#e8eefc');
      this.medallionSparkMat.color.set('#ffffff');
      this.medallionCoronaMat.color.set('#b8c6e0');
    }
  }

  public updateConfig(next: StageConfig): void {
    const logoChanged = next.customLogo !== this.config.customLogo;
    const backdropChanged = next.backdrop !== this.config.backdrop;
    const shapeChanged = next.stageShape !== this.config.stageShape;
    const goldModeChanged = next.goldMode !== this.config.goldMode;
    const framingChanged =
      next.fullscreenView !== this.config.fullscreenView ||
      next.dockCollapsed !== this.config.dockCollapsed;
    const prevManual = this.config.manualLoadProgress;
    const prevSuspended = Boolean(this.config.suspended);
    const nextSuspended = Boolean(next.suspended);

    this.config = { ...next };

    if (nextSuspended && !prevSuspended) {
      this.cancelScheduledFrame();
    } else if (!nextSuspended && prevSuspended) {
      this.lastTimestamp = performance.now();
      this.scheduleNextTick();
    }

    // When entering manual scrub mode for the first time, sync from current intro progress
    if (prevManual === null && next.manualLoadProgress !== null) {
      this.skipIntro = false;
    }

    if (shapeChanged) {
      this.medallionGroup.visible = this.config.stageShape === 'circle';
    }

    if (backdropChanged) {
      const theme = BACKDROP_THEME[this.config.backdrop];
      const nextTex = createMedallionDiscTexture(
        theme.medallionInner,
        theme.medallionEdge
      );
      this.medallionDiscMat.map = nextTex;
      this.medallionDiscMat.needsUpdate = true;
      this.medallionDiscTex.dispose();
      this.medallionDiscTex = nextTex;
    }

    if (backdropChanged || shapeChanged || goldModeChanged) {
      this.syncGlowMaterialMode();
    }

    if (framingChanged) {
      this.updateCameraFraming(
        Math.max(1, this.container.clientWidth),
        Math.max(1, this.container.clientHeight),
        false
      );
    }

    if (logoChanged) {
      this.rebuildActiveLogo();
    }
  }

  public setZoom(zoom: number): void {
    const clamped = Math.max(MIN_STAGE_ZOOM, Math.min(MAX_STAGE_ZOOM, zoom));
    this.targetZoom = clamped;
    if (clamped <= 1.03) {
      this.panTargetX = 0;
      this.panTargetY = 0;
    } else {
      this.clampPanTargets();
    }
    this.emitZoomIfChanged(clamped);
  }

  public zoomBy(factor: number): void {
    this.setZoom(this.targetZoom * factor);
  }

  public focusHalo(): void {
    this.targetZoom = 3.2;
    this.panTargetX = this.haloRig.basePos.x;
    this.panTargetY = this.haloRig.basePos.y;
    this.clampPanTargets();
    this.emitZoomIfChanged(this.targetZoom);
  }

  public resetView(): void {
    this.targetZoom = 1.0;
    this.panTargetX = 0;
    this.panTargetY = 0;
    this.dragSpinX = 0;
    this.dragSpinY = 0;
    this.emitZoomIfChanged(1.0);
  }

  private emitZoomIfChanged(zoom: number): void {
    const rounded = Math.round(zoom * 100) / 100;
    if (Math.abs(rounded - this.lastReportedZoom) >= 0.01) {
      this.lastReportedZoom = rounded;
      this.callbacks.onZoomChange?.(rounded);
    }
  }

  private clampPanTargets(): void {
    const maxPanX = Math.max(0, (this.targetZoom - 1) * 0.65);
    const maxPanY = Math.max(0, (this.targetZoom - 1) * 0.72);
    this.panTargetX = Math.max(-maxPanX, Math.min(maxPanX, this.panTargetX));
    this.panTargetY = Math.max(-maxPanY, Math.min(maxPanY, this.panTargetY));
  }

  public replayIntro(): void {
    this.skipIntro = false;
    this.introElapsed = 0;
    this.smoothedIntroProgress = 0;
    this.loopBlend = 0;
    this.loopTime = 0;
    this.dragSpinX = 0;
    this.dragSpinY = 0;
    this.lastIntroEmit = -1;
    this.lastReportedPercent = -1;
    this.lastSettledReported = false;
    this.currentLogo?.setRevealOpacity(0);
    this.callbacks.onIntroUpdate(computeIntroState(0, false));
  }

  private renderSceneLayers(): void {
    if (this.config.stageShape === 'circle') {
      // Pass 1: Medallion disc + exact silhouette shadow + outer loading ring (halo lights OFF -> ZERO spotlight circle on backdrop!)
      this.medallionGroup.visible = true;
      this.rigGroup.visible = false;
      this.haloLight.visible = false;
      this.haloTipLight.visible = false;
      this.renderer.render(this.scene, this.camera);
      this.renderer.clearDepth();
    }
    // Pass 2: Hero 3D logo + parametric sculpted halo + real-time golden reflection lights onto the A
    this.medallionGroup.visible = false;
    this.rigGroup.visible = true;
    this.haloLight.visible = true;
    this.haloTipLight.visible = true;
    this.renderer.render(this.scene, this.camera);
  }

  private renderDirect(transparentBg: boolean): void {
    this.renderer.setRenderTarget(null);
    this.renderer.autoClear = false;
    if (transparentBg) {
      this.renderer.setClearColor(0x000000, 0);
    } else {
      const bg = BACKDROP_THEME[this.config.backdrop].pageBg;
      this.renderer.setClearColor(bg, 1);
    }
    this.renderer.clear(true, true, true);
    this.renderSceneLayers();
  }

  private renderFrame(): void {
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderDirect(true);
    }
  }

  public capturePngDataUrl(transparent = true): string {
    if (transparent) {
      this.renderDirect(true);
      const dataUrl = this.renderer.domElement.toDataURL('image/png');
      this.renderFrame();
      return dataUrl;
    }
    this.renderFrame();
    const src = this.renderer.domElement;
    if (this.composer && !this.isSoftwareGl) {
      return src.toDataURL('image/png');
    }
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.fillStyle = BACKDROP_THEME[this.config.backdrop].pageBg;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(src, 0, 0);
      return out.toDataURL('image/png');
    }
    return src.toDataURL('image/png');
  }

  private applyBuiltLogo(built: BuiltVlvLogo): void {
    // Reset shadow map back to fallback before disposing previous logo's shadowTexture
    this.medallionShadowMat.map = this.medallionShadowTex;
    if (this.currentLogo) {
      this.rigGroup.remove(this.currentLogo.group);
      this.currentLogo.dispose();
      this.currentLogo = null;
    }

    this.currentLogo = built;
    // Bind exact Gaussian-blurred calligraphic silhouette shadow of this logo onto the satin obsidian medallion!
    this.medallionShadowMat.map = built.shadowTexture ?? this.medallionShadowTex;
    this.medallionShadowMat.needsUpdate = true;

    // Immediately synchronize reveal opacity so the logo NEVER pops opaque on its first frame!
    const currentIntro = computeIntroState(
      this.introElapsed,
      this.skipIntro || this.config.reducedMotion
    );
    this.currentLogo.setRevealOpacity(currentIntro.logoOpacity);
    this.currentLogo.setGoldMode(this.config.goldMode);

    this.activeHaloPalette = this.config.goldMode
      ? { ...LUXURY_GOLD_HALO_PALETTE }
      : { ...NORMAL_LOGO_HALO_PALETTE };
    this.rigGroup.add(this.currentLogo.group);

    this.rigGroup.remove(this.haloRig.group);
    this.haloRig.dispose();
    this.haloRig = this.createDrawingHaloRig(
      this.currentLogo.haloPlacement,
      this.activeHaloPalette
    );
    this.rigGroup.add(this.haloRig.group);
    this.syncGlowMaterialMode();

    this.callbacks.onError(null);
    this.callbacks.onMetricsUpdate({
      triangles: Math.round(
        this.currentLogo.triangleCount + this.haloRig.triangleCount
      ),
      parts: this.currentLogo.partCount,
      isSoftwareGl: this.isSoftwareGl,
    });
  }

  private rebuildActiveLogo(): void {
    const nonce = ++this.logoLoadNonce;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    try {
      const custom = this.config.customLogo;
      if (custom?.kind === 'svg') {
        rasterizeSvgToImage(custom.content)
          .then((img) => {
            if (this.disposed || nonce !== this.logoLoadNonce) return;
            // Parse NATIVE MATHEMATICAL BEZIER VECTORS via SVGLoader (zero pixel stair-stepping!)
            const built = buildVlvLogoFromSvgText(
              custom.content,
              img,
              this.grainTexture,
              maxAniso
            );
            this.applyBuiltLogo(built);
          })
          .catch((err) => {
            if (!this.disposed && nonce === this.logoLoadNonce) {
              this.callbacks.onError(
                err instanceof Error
                  ? err.message
                  : 'Kon het SVG-bestand niet renderen.'
              );
            }
          });
      } else if (custom?.kind === 'png') {
        loadImageAsset(custom.content)
          .then((img) => {
            if (this.disposed || nonce !== this.logoLoadNonce) return;
            const built = buildVlvLogoFromImage(
              img,
              this.grainTexture,
              maxAniso,
              false
            );
            this.applyBuiltLogo(built);
          })
          .catch((err) => {
            if (!this.disposed && nonce === this.logoLoadNonce) {
              this.callbacks.onError(
                err instanceof Error
                  ? err.message
                  : 'Kon de PNG niet inladen.'
              );
            }
          });
      } else if (this.defaultVlvImage) {
        const built = buildVlvLogoFromImage(
          this.defaultVlvImage,
          this.grainTexture,
          maxAniso,
          true
        );
        this.applyBuiltLogo(built);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Kon het logo niet inladen. Controleer het bestand.';
      this.callbacks.onError(msg);
      if (this.defaultVlvImage) {
        const built = buildVlvLogoFromImage(
          this.defaultVlvImage,
          this.grainTexture,
          maxAniso,
          true
        );
        this.applyBuiltLogo(built);
      }
    }
  }

  private updateCameraFraming(
    width: number,
    height: number,
    immediate = false
  ): void {
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;

    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const halfTanV = Math.tan(vFovRad * 0.5);
    const halfTanH = halfTanV * aspect;

    const heroRadius = 2.04;
    const isNarrow = width < 640;
    const isUnobstructed =
      this.config.fullscreenView || this.config.dockCollapsed;

    // Maximize presence cleanly in Fullscreen / Cinema mode; clear dock in Studio mode
    const vertFill = isUnobstructed
      ? isNarrow
        ? 0.66
        : 0.78
      : isNarrow
        ? 0.42
        : 0.64;
    const horizFill = isUnobstructed ? 0.84 : 0.78;

    const distV = heroRadius / (halfTanV * vertFill);
    const distH = heroRadius / (halfTanH * horizFill);
    this.targetBaseDist = Math.max(distV, distH);

    // Dead-center in Fullscreen / Cinema mode; offset slightly above bottom dock in Studio mode
    this.targetLookOffsetY = isUnobstructed ? 0 : isNarrow ? -1.08 : -0.44;

    if (immediate) {
      this.currentBaseDist = this.targetBaseDist;
      this.currentLookOffsetY = this.targetLookOffsetY;
      this.applyCameraPose();
    }
    this.camera.updateProjectionMatrix();
  }

  private applyCameraPose(): void {
    const zoom = Math.max(MIN_STAGE_ZOOM, this.currentZoom);
    const dist = this.currentBaseDist / zoom;
    const lookX = this.panCurrentX;
    // Scale baseline dock offset out gracefully when zooming in so panTargetY maps directly to logo world Y!
    const dockWeight = Math.max(0, Math.min(1, 1 - (zoom - 1) * 1.4));
    const lookY = this.currentLookOffsetY * dockWeight + this.panCurrentY;
    // Scale camera elevation by 1/zoom to preserve the exact 3D halo perspective tilt at every zoom level!
    const elevY = 0.3 / zoom;

    this.camera.position.set(lookX, lookY + elevY, dist);
    this.camera.lookAt(lookX, lookY, 0);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const pixelRatio = this.isSoftwareGl
      ? 1
      : Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2);
    this.updateCameraFraming(width, height, true);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);
    }
  }

  private screenPointToWorldOffset(clientX: number, clientY: number): {
    wx: number;
    wy: number;
  } {
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { wx: 0, wy: 0 };
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const dist = this.currentBaseDist / Math.max(MIN_STAGE_ZOOM, this.currentZoom);
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist;
    const halfW = halfH * this.camera.aspect;
    const dockWeight = Math.max(0, Math.min(1, 1 - (this.currentZoom - 1) * 1.4));
    const curLookY = this.currentLookOffsetY * dockWeight + this.panCurrentY;
    return {
      wx: this.panCurrentX + nx * halfW,
      wy: curLookY + ny * halfH,
    };
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    const delta = Math.max(-140, Math.min(140, e.deltaY));
    const zoomFactor = Math.exp(-delta * 0.0022);
    const prevZoom = this.targetZoom;
    const nextZoom = Math.max(
      MIN_STAGE_ZOOM,
      Math.min(MAX_STAGE_ZOOM, prevZoom * zoomFactor)
    );

    // Gently glide focus toward cursor when zooming in so hovering over the halo zooms straight into it!
    if (nextZoom > prevZoom && nextZoom > 1.05) {
      const worldPt = this.screenPointToWorldOffset(e.clientX, e.clientY);
      const pull = Math.min(0.32, (nextZoom - prevZoom) / nextZoom);
      this.panTargetX = THREE.MathUtils.lerp(this.panTargetX, worldPt.wx, pull);
      this.panTargetY = THREE.MathUtils.lerp(this.panTargetY, worldPt.wy, pull);
    }

    this.targetZoom = nextZoom;
    if (nextZoom <= 1.03) {
      this.panTargetX = 0;
      this.panTargetY = 0;
    } else {
      this.clampPanTargets();
    }
    this.emitZoomIfChanged(nextZoom);
  }

  private handleDoubleClick(e: MouseEvent): void {
    if (this.targetZoom > 1.35) {
      this.resetView();
    } else {
      const worldPt = this.screenPointToWorldOffset(e.clientX, e.clientY);
      this.targetZoom = 2.6;
      this.panTargetX = worldPt.wx * 0.72;
      this.panTargetY = worldPt.wy * 0.72;
      this.clampPanTargets();
      this.emitZoomIfChanged(this.targetZoom);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist > 10 && dist > 10) {
          const factor = dist / this.lastPinchDist;
          this.setZoom(this.targetZoom * factor);
        }
        this.lastPinchDist = dist;
        return;
      }
    }

    // Ignore pointer parallax when hovering/clicking UI panels (bottom dock / header) so buttons never tilt the halo closed!
    const targetEl = e.target instanceof HTMLElement ? e.target : null;
    if (
      !this.isDragging &&
      !this.isPanning &&
      targetEl &&
      targetEl.closest('aside, header, button, input')
    ) {
      this.pointerTargetX = 0;
      this.pointerTargetY = 0;
      return;
    }

    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    this.pointerTargetX = Math.max(-1, Math.min(1, nx));
    this.pointerTargetY = Math.max(-1, Math.min(1, ny));

    if (this.isPanning) {
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      const dist = this.currentBaseDist / Math.max(MIN_STAGE_ZOOM, this.currentZoom);
      const worldPerPx =
        (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist) /
        Math.max(1, rect.height);
      this.panTargetX -= dx * worldPerPx;
      this.panTargetY += dy * worldPerPx;
      this.clampPanTargets();
    } else if (this.isDragging) {
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.dragSpinY += dx * 0.008;
      this.dragSpinX = Math.max(
        -0.55,
        Math.min(0.55, this.dragSpinX + dy * 0.006)
      );
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      this.isDragging = false;
      this.isPanning = false;
      return;
    }

    const wantsPan =
      e.button === 2 || e.button === 1 || (e.shiftKey && this.targetZoom > 1.05);
    this.isPanning = wantsPan;
    this.isDragging = !wantsPan;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
  }

  private handlePointerUp(e: PointerEvent): void {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      this.isPanning = false;
    }
  }

  private cancelScheduledFrame(): void {
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.frameId = 0;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed || this.config.suspended) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTimestamp) / 1000);
    const dt = Math.min(0.1, rawDt);
    const timelineDt = Math.min(this.isSoftwareGl ? 0.45 : 0.1, rawDt);
    this.lastTimestamp = now;

    const isManualScrub = this.config.manualLoadProgress !== null;
    let intro: IntroTimelineState;

    if (isManualScrub) {
      // Continuously velocity-damped smooth progress target:
      // Even dragging the slider super slowly 1% at a time ALWAYS has silky cinema easing & inertia!
      const targetProgress = clamp01((this.config.manualLoadProgress ?? 0) / 100);
      const dampRate = this.isSoftwareGl ? 18.0 : 6.2;
      this.smoothedIntroProgress = THREE.MathUtils.damp(
        this.smoothedIntroProgress,
        targetProgress,
        dampRate,
        timelineDt
      );

      // Snap cleanly when converged to 100% (or 0%) so 100% seamlessly unlocks the live loop!
      if (targetProgress >= 0.999 && this.smoothedIntroProgress >= 0.997) {
        this.smoothedIntroProgress = 1;
      } else if (targetProgress <= 0.001 && this.smoothedIntroProgress <= 0.002) {
        this.smoothedIntroProgress = 0;
      }

      this.introElapsed = this.smoothedIntroProgress * INTRO_DURATION_SECONDS;
      const reachedFull = targetProgress >= 0.999 && this.smoothedIntroProgress >= 1;
      intro = computeIntroState(this.introElapsed, reachedFull);

      if (!reachedFull) {
        this.loopTime = 0;
      }
    } else {
      const skip = this.skipIntro || this.config.reducedMotion;
      // Hold auto-intro cleanly at 0% until the 3D logo mesh is built so it NEVER pops in mid-intro!
      if (!skip && this.currentLogo) {
        this.introElapsed += timelineDt;
      }
      this.smoothedIntroProgress = skip
        ? 1
        : clamp01(this.introElapsed / INTRO_DURATION_SECONDS);
      intro = computeIntroState(this.introElapsed, skip);
    }

    if (!this.config.paused && intro.isSettled) {
      this.loopTime += timelineDt * this.config.speed;
    }

    // Smoothly blend loop pose in/out so scrubbing backward from 100% -> 95% never pops!
    this.loopBlend = THREE.MathUtils.damp(
      this.loopBlend,
      intro.isSettled ? 1 : 0,
      7.5,
      dt
    );

    // Heavy, realistic physical pointer damping
    this.pointerCurrentX = THREE.MathUtils.damp(
      this.pointerCurrentX,
      this.pointerTargetX,
      4.8,
      dt
    );
    this.pointerCurrentY = THREE.MathUtils.damp(
      this.pointerCurrentY,
      this.pointerTargetY,
      4.8,
      dt
    );
    if (!this.isDragging) {
      this.dragSpinY = THREE.MathUtils.damp(this.dragSpinY, 0, 2.5, dt);
      this.dragSpinX = THREE.MathUtils.damp(this.dragSpinX, 0, 2.5, dt);
    }

    // Silky-smooth exponential damping for camera zoom, pan, and fullscreen/dock centering
    this.currentZoom = THREE.MathUtils.damp(
      this.currentZoom,
      this.targetZoom,
      9.0,
      dt
    );
    this.panCurrentX = THREE.MathUtils.damp(
      this.panCurrentX,
      this.panTargetX,
      8.5,
      dt
    );
    this.panCurrentY = THREE.MathUtils.damp(
      this.panCurrentY,
      this.panTargetY,
      8.5,
      dt
    );
    this.currentBaseDist = THREE.MathUtils.damp(
      this.currentBaseDist,
      this.targetBaseDist,
      6.5,
      dt
    );
    this.currentLookOffsetY = THREE.MathUtils.damp(
      this.currentLookOffsetY,
      this.targetLookOffsetY,
      6.5,
      dt
    );
    this.applyCameraPose();

    const theme = BACKDROP_THEME[this.config.backdrop];
    _targetSkyColor.set(theme.hemiSky);
    _targetGroundColor.set(theme.hemiGround);
    this.hemiLight.color.lerp(_targetSkyColor, 1 - Math.exp(-7 * dt));
    this.hemiLight.groundColor.lerp(_targetGroundColor, 1 - Math.exp(-7 * dt));

    // Grounded sculptural rig pose (starts at exact 0 when loopTime = 0 -> seamless handoff!)
    const pose = computeLoopPose(
      this.loopTime,
      this.config.loopPreset,
      this.pointerCurrentX,
      this.pointerCurrentY,
      this.config.reducedMotion
    );
    const lb = this.loopBlend;

    this.medallionGroup.scale.setScalar(intro.medallionScale);
    this.medallionGroup.rotation.y = this.pointerCurrentX * 0.055;
    this.medallionGroup.rotation.x = -this.pointerCurrentY * 0.035;

    this.rigGroup.position.set(
      pose.posX * lb,
      pose.posY * lb + intro.rigOffsetY,
      pose.posZ * lb + intro.rigOffsetZ
    );
    this.rigGroup.rotation.set(
      pose.rotX * lb + intro.rigRotX + this.dragSpinX,
      pose.rotY * lb + intro.rigRotY + this.dragSpinY,
      pose.rotZ * lb
    );
    this.rigGroup.scale.setScalar(intro.rigScale);
    if (this.currentLogo) {
      this.currentLogo.setRevealOpacity(intro.logoOpacity);
    }

    // Live-Drawing / Solid Sculpted VLV 3D Golden Halo + Refined Horology Sheen
    const draw = computeHaloDrawState(
      this.loopTime,
      intro,
      this.config.reducedMotion,
      this.config.loopPreset
    );
    const glowMult = this.config.glowFx ? 1.0 : 0.0;

    // Continuous parametric GPU arc remapping — ALL 320 tubular segments smoothly span [trimStart, trimEnd]
    // with analytical rounded liquid-gold tips that weld seamlessly into an unbroken ring (ZERO discard, ZERO chop!)
    const arcSpanFrac = Math.max(0, draw.trimEnd - draw.trimStart);
    const hasArc = arcSpanFrac > 0.002;
    const isDrawingEdge = arcSpanFrac > 0.002 && arcSpanFrac < 0.996;
    const tipU = ((draw.tipAngle / (Math.PI * 2)) % 1 + 1) % 1;
    const sweepU = (((this.loopTime * 0.24) % 1) + 1) % 1;

    const isLightCanvas =
      this.config.backdrop === 'gallery' && this.config.stageShape === 'full';
    const lightDamp = isLightCanvas ? 0.36 : 1.0;
    const goldMode = this.config.goldMode;

    this.haloRig.coreMesh.visible = hasArc;
    this.haloRig.trimUniforms.uTrimStart.value = draw.trimStart;
    this.haloRig.trimUniforms.uTrimEnd.value = draw.trimEnd;
    this.haloRig.trimUniforms.uSweepU.value = sweepU;
    this.haloRig.trimUniforms.uTipU.value = tipU;
    this.haloRig.trimUniforms.uGlowFx.value = glowMult * lightDamp;
    this.haloRig.trimUniforms.uGlowStrength.value = draw.glowStrength;
    this.haloRig.trimUniforms.uTipGlow.value = isDrawingEdge
      ? 0.45 + draw.sparkIntensity * 0.85
      : draw.closureFlash * 0.55;
    this.haloRig.trimUniforms.uClosureFlash.value = draw.closureFlash;

    // RIGID physical crown mount: ZERO counter-rotation, preserves exact PNG calligraphic rollZ!
    this.haloRig.group.position.set(
      this.haloRig.basePos.x,
      this.haloRig.basePos.y + draw.poiseY,
      this.haloRig.basePos.z
    );
    this.haloRig.group.rotation.set(
      this.haloRig.tiltX,
      0,
      this.haloRig.rollZ + draw.poiseTiltZ
    );

    // Keep solid gold metal base emissive near-zero (0.04 Normaal / 0.06 Goud) so real PBR metallic
    // studio reflections & shadows define the 3D form cleanly; bloom only kisses genuine specular peaks!
    this.haloRig.coreMat.emissiveIntensity = goldMode ? 0.06 : 0.04;

    // Clean, restrained optical HDR bloom (subtle luxury sheen — zero radioactive haze!)
    if (this.bloomPass) {
      const bloomActive = this.config.glowFx && !isLightCanvas;
      this.bloomPass.enabled = bloomActive;
      if (bloomActive) {
        this.bloomPass.strength =
          (0.18 + draw.glowStrength * 0.12 + draw.closureFlash * 0.2) *
          (goldMode ? 1.08 : 0.95) *
          intro.progress;
      }
    }

    // Precision optical diamond glint riding the active calligraphic tip
    this.haloRig.curve.getPoint(tipU, _sparkPos);
    this.haloRig.sparkSprite.position.copy(_sparkPos);
    this.haloRig.sparkFlareSprite.position.copy(_sparkPos);

    const sparkVis =
      draw.sparkIntensity > 0.04 && glowMult > 0 && intro.progress > 0.02;
    this.haloRig.sparkSprite.visible = sparkVis;
    this.haloRig.sparkFlareSprite.visible = sparkVis;
    this.haloRig.sparkMat.opacity =
      clamp01(
        draw.sparkIntensity * (goldMode ? 0.62 : 0.54) + draw.closureFlash * 0.25
      ) * lightDamp;
    this.haloRig.sparkSprite.scale.setScalar(
      0.07 + draw.sparkIntensity * 0.09 + draw.closureFlash * 0.09
    );
    this.haloRig.sparkFlareMat.opacity =
      clamp01(draw.sparkIntensity * 0.2 + draw.closureFlash * 0.18) * lightDamp;
    this.haloRig.sparkFlareSprite.scale.setScalar(
      0.13 + draw.sparkIntensity * 0.13 + draw.closureFlash * 0.14
    );

    // Subtle, physically realistic indirect warm champagne reflection onto the A's curved top arch & gold bevels:
    // Kisses the upper curve & clearcoat specular rim without staining the clean porcelain A yellow!
    this.rigGroup.updateMatrixWorld(true);
    const midU = ((draw.trimStart + draw.trimEnd) * 0.5) % 1;
    this.haloRig.curve.getPoint(midU, _arcMidLocal);
    _arcMidWorld.copy(_arcMidLocal);
    this.haloRig.group.localToWorld(_arcMidWorld);
    this.haloRig.group.getWorldPosition(_tipWorldPos);
    const centerBlend = clamp01((arcSpanFrac - 0.55) / 0.45);
    this.haloLight.position.set(
      THREE.MathUtils.lerp(_arcMidWorld.x, _tipWorldPos.x, centerBlend),
      THREE.MathUtils.lerp(_arcMidWorld.y, _tipWorldPos.y, centerBlend) - 0.04,
      THREE.MathUtils.lerp(_arcMidWorld.z, _tipWorldPos.z, centerBlend) + 0.14
    );
    const arcLightFactor = clamp01(arcSpanFrac * 2.2);
    this.haloLight.intensity =
      arcLightFactor *
      (0.26 + draw.glowStrength * 0.24 + draw.closureFlash * 0.34) *
      (0.35 + 0.65 * glowMult) *
      intro.progress;

    _sparkWorldPos.copy(_sparkPos);
    this.haloRig.group.localToWorld(_sparkWorldPos);
    this.haloTipLight.position.set(
      _sparkWorldPos.x,
      _sparkWorldPos.y - 0.03,
      _sparkWorldPos.z + 0.12
    );
    this.haloTipLight.intensity =
      (isDrawingEdge
        ? 0.16 + draw.sparkIntensity * 0.3
        : draw.closureFlash * 0.36) *
      (0.25 + 0.75 * glowMult) *
      intro.progress;

    // Dynamic studio lighting tailored per scene (computed BEFORE medallion shadow so shadow tracks keyLight 1:1!)
    this.lightOrbitBlend = THREE.MathUtils.damp(
      this.lightOrbitBlend,
      pose.lightOrbitStrength * lb,
      3.5,
      dt
    );
    const sweep = pose.lightSweepAngle;
    const introKeyAngle = (1 - intro.lightReveal) * -2.2;
    const orbitAmp = this.lightOrbitBlend;

    const baseKeyX = 3.1 + Math.cos(sweep + introKeyAngle) * 1.45;
    const baseKeyY = 4.2 + Math.sin(sweep) * 0.65;
    const baseKeyZ = 5.4;

    const sweepKeyX = Math.cos(sweep + 0.6) * 5.8;
    const sweepKeyY = 3.2 + Math.sin(sweep * 2) * 1.6;
    const sweepKeyZ = Math.sin(sweep + 0.6) * 5.2 + 2.2;

    this.keyLight.intensity =
      (1.88 + orbitAmp * 0.65) * intro.lightReveal;
    this.rimLight.intensity =
      (1.38 + orbitAmp * 0.55) * (0.45 + 0.55 * intro.lightReveal);

    this.keyLight.position.set(
      THREE.MathUtils.lerp(baseKeyX, sweepKeyX, orbitAmp),
      THREE.MathUtils.lerp(baseKeyY, sweepKeyY, orbitAmp),
      THREE.MathUtils.lerp(baseKeyZ, sweepKeyZ, orbitAmp)
    );
    this.rimLight.position.set(
      THREE.MathUtils.lerp(
        -3.9 + Math.sin(sweep) * 1.5,
        -Math.cos(sweep + 0.6) * 5.4,
        orbitAmp
      ),
      2.3 + Math.cos(sweep) * 0.65,
      THREE.MathUtils.lerp(-3.1, -Math.sin(sweep + 0.6) * 4.4 - 1.2, orbitAmp)
    );

    // === ANIMATED CIRCULAR MEDALLION RIM, REFLECTIONS & EXACT CALLIGRAPHIC SILHOUETTE SHADOW ===
    const med = computeMedallionLoopState(
      this.loopTime,
      intro,
      draw,
      this.config.reducedMotion
    );
    this.medallionDiscMat.opacity = med.discOpacity;

    // Exact logo silhouette shadow behind the floating 3D A — shifts opposite keyLight & foreshortens cleanly!
    const shadowForeshorten = 0.42 + 0.58 * Math.abs(Math.cos(this.rigGroup.rotation.y));
    const shadowScale = intro.rigScale * (0.98 + Math.max(0, -this.rigGroup.position.z) * 0.06);
    this.medallionShadowMesh.position.set(
      this.rigGroup.position.x - this.keyLight.position.x * 0.034,
      this.rigGroup.position.y - this.keyLight.position.y * 0.026,
      0.003
    );
    this.medallionShadowMesh.scale.set(
      shadowScale * shadowForeshorten,
      shadowScale,
      1
    );
    this.medallionShadowMat.opacity =
      0.34 * intro.logoOpacity * med.discOpacity * intro.lightReveal;

    const rimStartSeg = Math.floor(med.rimTrimStart * this.medallionRimSegs);
    const rimEndSeg = Math.ceil(med.rimTrimEnd * this.medallionRimSegs);
    const rimSpanSegs = Math.max(0, rimEndSeg - rimStartSeg);
    const rimStride = this.medallionRimRadialSegs * 6;
    this.medallionRimGeo.setDrawRange(
      rimStartSeg * rimStride,
      rimSpanSegs * rimStride
    );
    this.medallionRimMat.emissiveIntensity =
      (goldMode ? 0.09 : 0.05) + med.rimGlowPulse * (goldMode ? 0.34 : 0.22) * (0.4 + 0.6 * glowMult);

    const showSweep =
      this.config.stageShape === 'circle' &&
      !this.config.reducedMotion &&
      med.rimTrimEnd > 0.02;
    this.medallionSweepGroup.visible = showSweep;
    const sweepSegs = Math.min(64, Math.ceil((med.rimTrimEnd / 0.17) * 64));
    this.medallionSweepGeo.setDrawRange(0, Math.max(0, sweepSegs) * 16 * 6);
    this.medallionSweepGroup.rotation.z = -med.sparkProgress * Math.PI * 2;
    this.medallionSweepMat.opacity =
      (0.11 + med.rimGlowPulse * 0.16) * (0.35 + 0.65 * glowMult);

    this.medallionOuterOrbitGroup.visible =
      this.config.stageShape === 'circle' && med.rimTrimEnd > 0.25;
    this.medallionOuterOrbitGroup.rotation.z = med.outerOrbitAngle;
    this.medallionOuterOrbitMat.opacity =
      Math.max(0, Math.min(1, (med.rimTrimEnd - 0.25) / 0.75)) *
      (0.52 + med.rimGlowPulse * 0.22);

    const rimU = ((med.sparkProgress % 1) + 1) % 1;
    this.medallionRimCurve.getPoint(rimU, _rimSparkPos);
    this.medallionSparkSprite.position.set(_rimSparkPos.x, _rimSparkPos.y, 0.03);
    this.medallionCoronaSprite.position.set(_rimSparkPos.x, _rimSparkPos.y, 0.025);
    const rimSparkVis =
      this.config.stageShape === 'circle' &&
      med.sparkIntensity > 0.03 &&
      glowMult > 0;
    this.medallionSparkSprite.visible = rimSparkVis;
    this.medallionCoronaSprite.visible = rimSparkVis;
    this.medallionSparkMat.opacity = med.sparkIntensity * 0.85;
    this.medallionCoronaMat.opacity = med.sparkIntensity * 0.24;
    this.medallionSparkSprite.scale.setScalar(
      0.13 + med.sparkIntensity * 0.13 + intro.medallionRimFlash * 0.14
    );
    this.medallionCoronaSprite.scale.setScalar(
      0.24 + med.sparkIntensity * 0.18 + intro.medallionRimFlash * 0.18
    );

    const introChanged =
      intro.isSettled !== this.lastSettledReported ||
      intro.loaderPercent !== this.lastReportedPercent;
    if (introChanged && (intro.isSettled || now - this.lastIntroEmit >= 45)) {
      this.lastIntroEmit = now;
      this.lastSettledReported = intro.isSettled;
      this.lastReportedPercent = intro.loaderPercent;
      this.callbacks.onIntroUpdate(intro);
    }

    this.renderFrame();
    this.scheduleNextTick();
  }

  public dispose(): void {
    this.disposed = true;
    this.cancelScheduledFrame();

    window.removeEventListener('resize', this.boundResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('pointermove', this.boundPointerMove);
    this.renderer.domElement.removeEventListener(
      'pointerdown',
      this.boundPointerDown
    );
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    this.renderer.domElement.removeEventListener('wheel', this.boundWheel);
    this.renderer.domElement.removeEventListener('dblclick', this.boundDblClick);
    this.renderer.domElement.removeEventListener(
      'contextmenu',
      this.boundContextMenu
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.boundContextLost
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.boundContextRestored
    );

    this.medallionShadowMat.map = this.medallionShadowTex;
    if (this.currentLogo) this.currentLogo.dispose();
    this.haloRig.dispose();
    this.medallionDiscMesh.geometry.dispose();
    this.medallionDiscMat.dispose();
    this.medallionDiscTex.dispose();
    this.medallionShadowMesh.geometry.dispose();
    this.medallionShadowMat.dispose();
    this.medallionShadowTex.dispose();
    this.medallionRimGeo.dispose();
    this.medallionRimMat.dispose();
    this.medallionSweepGeo.dispose();
    this.medallionSweepMat.dispose();
    this.medallionOuterOrbitGeos.forEach((g) => g.dispose());
    this.medallionOuterOrbitMat.dispose();
    this.medallionSparkMat.dispose();
    this.medallionCoronaMat.dispose();
    this.sparkTex.dispose();
    this.glintTex.dispose();
    this.grainTexture.dispose();
    this.haloGrainTexture.dispose();
    this.envRenderTarget.dispose();
    this.bloomPass?.dispose();
    this.outputPass?.dispose();
    this.smaaPass?.dispose();
    this.composer?.dispose();
    this.composerTarget?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
