import * as THREE from 'three';

/**
 * Generates a tileable procedural brushed-metal bump/roughness CanvasTexture
 * with fine directional micro-grain (zero external asset fetches).
 */
export function createBrushedGrainTexture(
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);

    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let y = 0; y < size; y++) {
      const shade = Math.floor(110 + rand() * 36);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, y, size, 1);
    }

    for (let i = 0; i < 420; i++) {
      const y = Math.floor(rand() * size);
      const x = Math.floor(rand() * size);
      const w = Math.floor(24 + rand() * 120);
      const alpha = 0.06 + rand() * 0.12;
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(255,255,255,${alpha.toFixed(3)})`
          : `rgba(0,0,0,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, w, 1);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates an ultra-fine 1024x512 circumferential satin-lathe metal texture
 * specifically for macro close-up inspection of the 3D gold halo (zero blotchy low-res noise).
 */
export function createHaloSatinGrainTexture(
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, width, height);

    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Subtle continuous circumferential lathe polish bands along U
    for (let y = 0; y < height; y++) {
      const wave = Math.sin((y / height) * Math.PI * 18) * 3.5;
      const jitter = (rand() - 0.5) * 9.0;
      const v = Math.max(112, Math.min(144, Math.round(128 + wave + jitter)));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, width, 1);
    }

    // Fine elongated specular satin hairlines wrapping seamlessly across U
    for (let i = 0; i < 650; i++) {
      const y = Math.floor(rand() * height);
      const x = Math.floor(rand() * width);
      const w = Math.floor(90 + rand() * 260);
      const alpha = 0.025 + rand() * 0.055;
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(255,255,255,${alpha.toFixed(3)})`
          : `rgba(0,0,0,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, w, 1);
      if (x + w > width) {
        ctx.fillRect(0, y, x + w - width, 1);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 1);
  texture.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Builds a high-contrast Luxury Jewelry / Motion-Studio HDR PMREM environment
 * with warm champagne softbox strips, overhead silk diffuser, and rich obsidian
 * negative fill so 18k brushed gold reflects liquid metallic gradients instead of
 * flat gray or greenish-yellow plastic.
 */
export function createLuxuryStudioEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#0c0b0e');

  const disposables: Array<{ dispose: () => void }> = [];
  const addSoftbox = (
    w: number,
    h: number,
    colorHex: string,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Overhead warm-champagne silk diffuser (harmonizes halo top bevel with the front-facing A gold)
  addSoftbox(15, 8.5, '#fff9ed', 1.92, [0, 9.5, 2.8]);

  // Right-front soft warm-white key strip (clean architectural metallic specular streak)
  addSoftbox(6.5, 12, '#fff7e8', 2.2, [8.5, 3.2, 6.2]);

  // Left-front warm-ivory fill strip (realistic pearl & brushed-gold balance without cool-gray cast)
  addSoftbox(5.5, 10.5, '#f6f3ec', 1.72, [-8.8, 2.2, 5.5]);

  // Lower-front champagne bounce reflector (eliminates dark/muddy underside mismatch on curved 3D halo!)
  addSoftbox(13.0, 6.0, '#f0d8a8', 1.25, [0.4, -5.6, 7.0]);

  // Rear-left clean studio rim strip (carves sharp 3D contours during Orbit & Subtiel 3D)
  addSoftbox(10.0, 5.5, '#f9f0e0', 1.85, [-5.5, 4.5, -8.5]);

  // Rear-right soft neutral kicker (illuminates back face & bevels during 360° Orbit)
  addSoftbox(8.0, 7.0, '#f6f4ee', 1.55, [6.5, 1.5, -8.0]);

  // Warm burnished studio floor bounce (keeps ring underside rich 18k gold instead of dark charcoal)
  addSoftbox(16, 16, '#524228', 1.02, [0, -9.0, 0]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.055);
  pmrem.dispose();
  disposables.forEach((d) => d.dispose());
  return rt;
}
