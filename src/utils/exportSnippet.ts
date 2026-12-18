import { VLV_ASCII_A_LINES } from '../ascii/asciiEngine';
import type {
  LoopPreset,
  StageBackdrop,
  StageShape,
} from '../motion/choreography';

export interface ExportSnippetOptions {
  logoName: string;
  loopPreset: LoopPreset;
  stageShape: StageShape;
  backdrop: StageBackdrop;
  goldMode?: boolean;
  glowFx: boolean;
  speed: number;
  customSvgText?: string | null;
}

function buildAsciiEmbedSnippet(opts: ExportSnippetOptions): string {
  const serializedA = JSON.stringify(VLV_ASCII_A_LINES, null, 2);
  const bgColor =
    opts.backdrop === 'gallery'
      ? '#F4F2ED'
      : opts.backdrop === 'warm-dark'
        ? '#12100E'
        : '#070709';
  const bodyColor =
    opts.backdrop === 'gallery'
      ? opts.goldMode
        ? '#8B620A'
        : '#141519'
      : opts.goldMode
        ? '#E4BC4E'
        : '#F2F0EB';
  const goldColor = opts.backdrop === 'gallery' ? '#996C08' : '#E6BA3C';
  const ringColor =
    opts.backdrop === 'gallery'
      ? '#565C68'
      : opts.goldMode
        ? '#C69A32'
        : '#9DA6B6';

  return `// VLV ASCII Motion Logo & Loader — ${opts.logoName} (${opts.stageShape === 'circle' ? 'Rondje' : 'Volledig'})
// 100% pure ASCII tekens (0 KB WebGL), inclusief geanimeerde ASCII cirkel, tekenende halo & ASCII loader
import { useEffect, useState } from 'react';

const COLS = 76;
const ROWS = 41;
const VLV_A = ${serializedA};
const DECODE = ['.', ':', '-', '=', '+', 'o', 'g', 'Q', '@'];
const SPINNER = ['|', '/', '-', '\\\\'];

const tangentChar = (a: number) => {
  const tx = -Math.sin(a), ty = Math.cos(a);
  const slope = Math.abs(ty) / Math.max(0.0001, Math.abs(tx));
  if (slope < 0.44) return '-';
  if (slope > 2.05) return '|';
  return tx * ty >= 0 ? '\\\\' : '/';
};

export function VlvAsciiLoader({ loadProgress }: { loadProgress?: number }) {
  const [frame, setFrame] = useState<{ text: string; loader: string; pct: number }>({
    text: '',
    loader: '',
    pct: 0,
  });

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    let introT = reduced ? 2.8 : 0;
    let loopT = 0;
    const speed = ${opts.speed.toFixed(2)};

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - last) * 0.001));
      last = now;

      const p = typeof loadProgress === 'number'
        ? Math.max(0, Math.min(1, loadProgress / 100))
        : (introT = Math.min(2.8, introT + dt)) / 2.8;
      const settled = p >= 0.999;
      if (settled && !reduced) loopT += dt * speed;

      const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(' '));
      const cx = (COLS - 1) * 0.5;
      const cy = (ROWS - 1) * 0.5;
${
  opts.stageShape === 'circle'
    ? `
      // Clean mathematical outer ASCII circle (clockwise from 12 o'clock)
      const rimEnd = settled ? 1 : Math.min(1, p / 0.44);
      const sparkU = settled ? (loopT % 6.4) / 6.4 : rimEnd;
      for (let i = 0; i <= 240; i++) {
        const u = i / 240;
        if (u > rimEnd) continue;
        const a = -Math.PI * 0.5 + u * Math.PI * 2;
        const x = Math.round(cx + Math.cos(a) * 33.0);
        const y = Math.round(cy + Math.sin(a) * 18.6);
        let d = Math.abs(u - sparkU);
        if (d > 0.5) d = 1 - d;
        if (x >= 0 && x < COLS && y >= 0 && y < ROWS) {
          grid[y][x] = d < 0.015 ? '*' : tangentChar(a);
        }
      }`
    : ''
}
      // Calligraphic VLV 'a' with 3D horizontal turn & ASCII character decode
      const rotY = settled ? Math.sin((loopT / 6.4) * Math.PI * 2) * 0.24 : (1 - Math.min(1, Math.max(0, (p - 0.06) / 0.7))) * -1.32;
      const sx = Math.max(0.24, Math.abs(Math.cos(rotY)));
      for (let r = 0; r < VLV_A.length; r++) {
        for (let c = 0; c < VLV_A[r].length; c++) {
          const ch = VLV_A[r][c];
          if (ch === ' ') continue;
          const cellP = settled ? 1 : Math.max(0, Math.min(1, (p - (0.08 + ((1 - c / 47) * 0.35 + (r / 17) * 0.35) * 0.5)) / 0.18));
          if (cellP <= 0.01) continue;
          const x = Math.round(cx + (c - 22.5) * sx);
          const y = Math.round(cy + 1.8 + (r - 8.5));
          if (x >= 0 && x < COLS && y >= 0 && y < ROWS) {
            grid[y][x] = cellP < 0.94 ? DECODE[Math.floor(cellP * (DECODE.length - 1))] : ch;
          }
        }
      }

      // Animated ASCII Halo above the VLV 'a' crown
      const haloEnd = settled ? 1 : Math.max(0, Math.min(1, (p - 0.42) / 0.52));
      for (let i = 0; i <= 96; i++) {
        const u = i / 96;
        if (u > haloEnd) continue;
        const a = Math.PI + u * Math.PI * 2;
        const x = Math.round(cx + 5.6 * sx + Math.cos(a) * 8.4 * sx);
        const y = Math.round(cy - 10.2 + Math.sin(a) * 1.95);
        if (x >= 0 && x < COLS && y >= 0 && y < ROWS) {
          grid[y][x] = Math.cos(a) < -0.84 ? '(' : Math.cos(a) > 0.84 ? ')' : Math.sin(a) > 0.25 ? '=' : '-';
        }
      }

      const pct = Math.round(p * 100);
      const filled = Math.floor((pct / 100) * 22);
      const bar = '='.repeat(filled) + (pct > 0 && pct < 100 && filled < 22 ? '>' : '') + '.'.repeat(Math.max(0, 22 - filled - (pct > 0 && pct < 100 && filled < 22 ? 1 : 0)));
      const spin = pct >= 100 ? '*' : SPINNER[Math.floor(p * 28) % 4];

      setFrame({
        text: grid.map((row) => row.join('')).join('\\n'),
        loader: \`\${spin} [\${bar}] \${String(pct).padStart(3, '0')}%\`,
        pct,
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loadProgress]);

  return (
    <div style={{ background: '${bgColor}', color: '${bodyColor}', display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
      <div style={{ textAlign: 'center', fontFamily: '"JetBrains Mono", monospace' }}>
        <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.08, color: '${bodyColor}', textShadow: ${opts.glowFx ? `'0 0 10px ${goldColor}44'` : `'none'`} }}>
          {frame.text}
        </pre>
        {frame.pct < 100 && (
          <div style={{ marginTop: 12, fontSize: 12, color: '${ringColor}' }}>{frame.loader}</div>
        )}
      </div>
    </div>
  );
}
`;
}

/**
 * Generates a lightweight, production-ready React web component tailored to the
 * active preset (either Three.js 3D logo or zero-dependency real-ASCII loader/animation).
 */
export function buildWebEmbedSnippet(opts: ExportSnippetOptions): string {
  if (opts.loopPreset === 'ascii') {
    return buildAsciiEmbedSnippet(opts);
  }

  const hasSvg = Boolean(opts.customSvgText);
  const escapedSvg = opts.customSvgText
    ? opts.customSvgText.replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
    : '';

  const propsSignature = hasSvg
    ? `{ loadProgress }: { loadProgress?: number }`
    : `{ logoUrl = '/VLV_Logo.png', loadProgress }: { logoUrl?: string; loadProgress?: number }`;

  return `// VLV Motion Logo — ${opts.logoName} (${opts.loopPreset})
// Lichtgewicht WebGL met loadProgress (0..100%), naadloze intro->loop overgang & 3D Fresnel Glow FX
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';${
    hasSvg ? `\n\nconst LOGO_SVG = \`${escapedSvg}\`;` : ''
  }

class CircularHaloCurve extends THREE.Curve<THREE.Vector3> {
  getPoint(t: number, out = new THREE.Vector3()) {
    const a = Math.PI + t * Math.PI * 2;
    return out.set(Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35);
  }
}

const smootherstep = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export function VlvMotionLogo(${propsSignature}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const loadProgressRef = useRef<number | undefined>(loadProgress);
  loadProgressRef.current = loadProgress;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 2), 2.5));
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, el.clientWidth / el.clientHeight, 0.1, 50);
    camera.position.set(0, 0.22, 7.2);
    camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight('#fff6e8', 1.9);
    key.position.set(3.2, 4.4, 5.6);
    scene.add(key, new THREE.HemisphereLight('#c8d2e2', '#1a150e', 0.72));
${
  opts.stageShape === 'circle'
    ? `
    const medallion = new THREE.Group();
    medallion.position.z = -0.68;
    medallion.add(
      new THREE.Mesh(new THREE.CircleGeometry(1.92, 96), new THREE.MeshBasicMaterial({ color: '#111014' })),
      new THREE.Mesh(
        new THREE.TorusGeometry(1.925, 0.018, 20, 144),
        new THREE.MeshPhysicalMaterial({ color: '#d8b04a', metalness: 0.94, roughness: 0.22, clearcoat: 0.54 })
      )
    );
    scene.add(medallion);`
    : ''
}
    const rig = new THREE.Group();
    scene.add(rig);

    // Architecturale 3D Gouden Halo (fysiek vast op de A) + 3D Fresnel Volumetric Glow
    const segs = 256;
    const curve = new CircularHaloCurve();
    const haloGeo = new THREE.TubeGeometry(curve, segs, 0.022, 32, true);
    haloGeo.scale(1, 0.72, 1);
    haloGeo.computeVertexNormals();
    const haloMat = new THREE.MeshPhysicalMaterial({
      color: '#e4ba58', emissive: '#5e3c06', emissiveIntensity: 0.08,
      metalness: 0.94, roughness: 0.21, clearcoat: 0.54,
    });
    const glowGeo = new THREE.TubeGeometry(curve, segs, 0.048, 16, true);
    glowGeo.scale(1, 0.78, 1);
    glowGeo.computeVertexNormals();
    const glowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color('#ffd878') }, uOpacity: { value: ${opts.glowFx ? '0.32' : '0.0'} } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; varying vec3 vN; varying vec3 vV; void main(){ float core=pow(abs(dot(normalize(vN),normalize(vV))),2.8); gl_FragColor=vec4(uColor, core*uOpacity); }',
    });

    const haloGroup = new THREE.Group();
    haloGroup.position.set(0.485, 0.96, 0);
    haloGroup.rotation.x = 0.28;
    haloGroup.add(new THREE.Mesh(haloGeo, haloMat), new THREE.Mesh(glowGeo, glowMat));
    const tipLight = new THREE.PointLight('#ffdca0', 2.2, 4.8, 1.8);
    haloGroup.add(tipLight);
    rig.add(haloGroup);
${
  hasSvg
    ? `
    const blob = new Blob([LOGO_SVG], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 1024;
      c.getContext('2d')!.drawImage(img, 0, 0, 1024, 1024);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      rig.add(new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, alphaTest: 0.18, clearcoat: 0.52 })));
    };
    img.src = url;`
    : `
    new THREE.TextureLoader().load(logoUrl, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      rig.add(new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, alphaTest: 0.18, clearcoat: 0.52 })));
    });`
}

    let raf = 0;
    let last = performance.now();
    let autoIntro = reduced ? 1 : 0;
    let smoothedP = reduced ? 1 : 0;
    let loopT = 0;
    const speed = ${opts.speed.toFixed(2)};
    const tip = new THREE.Vector3();

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - last) * 0.001));
      last = now;

      const ext = loadProgressRef.current;
      if (typeof ext === 'number') {
        smoothedP = THREE.MathUtils.damp(smoothedP, Math.max(0, Math.min(1, ext / 100)), 6.0, dt);
      } else {
        autoIntro = Math.min(1, autoIntro + dt / 2.6);
        smoothedP = autoIntro;
      }

      const settled = smoothedP >= 0.998;
      if (settled && !reduced) loopT += dt * speed;

      const rigEase = smootherstep((smoothedP - 0.1) / 0.68);
      const uRaw = (loopT % 6) / 6;
      const theta = uRaw * Math.PI * 2;
      // Seamless handoff phase offset (+0.44 = Full Solid Gleam Hold)
      const uDraw = (uRaw + 0.44) % 1;

      let trimStart = 0;
      let trimEnd = settled ? 1 : smootherstep((smoothedP - 0.4) / 0.54);
      if (settled && '${opts.loopPreset}' === 'halo-draw' && !reduced) {
        trimStart = uDraw > 0.78 && uDraw < 0.94 ? smootherstep((uDraw - 0.78) / 0.16) : 0;
        trimEnd = uDraw < 0.34 ? smootherstep(uDraw / 0.34) : uDraw >= 0.94 ? 0 : 1;
      }

      const s0 = Math.floor(trimStart * segs);
      const s1 = Math.ceil(trimEnd * segs);
      haloGeo.setDrawRange(s0 * 24 * 6, Math.max(0, s1 - s0) * 24 * 6);
      glowGeo.setDrawRange(s0 * 16 * 6, Math.max(0, s1 - s0) * 16 * 6);

      curve.getPoint(settled ? uRaw : trimEnd, tip);
      tipLight.position.set(tip.x, tip.y - 0.05, tip.z + 0.16);

      rig.scale.setScalar(0.72 + 0.28 * rigEase);
      rig.position.set(0, (1 - rigEase) * -0.22 + (settled ? Math.sin(theta) * 0.016 : 0), (1 - rigEase) * -1.25);
      rig.rotation.y = (1 - rigEase) * -1.18 + (settled ? ${
        opts.loopPreset === 'orbit'
          ? '(uRaw - (Math.sin(theta) / (Math.PI * 2)) * 0.52) * Math.PI * 2'
          : opts.loopPreset === 'subtle-3d' || opts.loopPreset === 'pendulum'
            ? 'Math.sin(theta) * 0.44'
            : 'Math.sin(theta) * 0.14'
      } : 0);

      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      envRT.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [${hasSvg ? '' : 'logoUrl'}]);

  return <div ref={hostRef} className="w-full h-screen" />;
}
`;
}
