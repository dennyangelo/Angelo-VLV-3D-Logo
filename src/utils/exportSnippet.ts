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
  glowFx: boolean;
  speed: number;
  customSvgText?: string | null;
}

/**
 * Generates a lightweight, production-ready React + Three.js web component
 * tailored specifically to the VLV logo (or user's imported SVG), including:
 * - Optional external `loadProgress?: number` (0..100) prop with continuous damping & C² easing
 * - 100% seamless handoff from intro (100%) into the active loop scene
 * - Rigidly mounted architectural 3D Golden Halo with 3D volumetric Fresnel Glow FX
 * - Transparent WebGL background & optional animated circular medallion
 */
export function buildWebEmbedSnippet(opts: ExportSnippetOptions): string {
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
