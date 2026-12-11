/**
 * Procedural Three.js Geometry, PBR Texture, & Post-Processing Helpers
 * Zero external textures or 404 assets — 100% procedural CanvasTextures & ShaderPass GLSL.
 */

import * as THREE from 'three';

/**
 * Inspects an already-created WebGLRenderer context without creating an extra canvas
 * or invoking WEBGL_lose_context.loseContext() (which can trigger Chrome's context-loss block).
 */
export function isRendererSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function createProceduralHullTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }

    ctx.strokeStyle = '#0ea5e9';
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 24, 208, 208);
    ctx.strokeRect(64, 64, 128, 128);
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

export function createProceduralPlanetTexture(
  baseHex: string,
  bandHex: string,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, baseHex);
    grad.addColorStop(0.35, bandHex);
    grad.addColorStop(0.5, baseHex);
    grad.addColorStop(0.7, bandHex);
    grad.addColorStop(1, baseHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    for (let i = 0; i < 42; i++) {
      const x = (Math.sin(i * 12.9898) * 0.5 + 0.5) * 256;
      const y = (Math.cos(i * 78.233) * 0.5 + 0.5) * 128;
      const r = 3 + (i % 6) * 2.5;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

export function createProceduralShieldHexTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.75)';
    ctx.lineWidth = 2;

    const r = 24;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    for (let col = -1; col < 10; col++) {
      for (let row = -1; row < 10; row++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        ctx.beginPath();
        for (let a = 0; a < 6; a++) {
          const angle = (Math.PI / 3) * a;
          const vx = cx + r * Math.cos(angle);
          const vy = cy + r * Math.sin(angle);
          if (a === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

/**
 * Custom Screen-Space Refraction & Chromatic Aberration Shader for Antigravity Shield.
 * Includes built-in filmic exposure & sRGB encoding so it renders cleanly without OutputPass/HalfFloat FBOs.
 */
export const ShieldRefractionShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCenter: { value: new THREE.Vector2(0.5, 0.6) },
    uTime: { value: 0 },
    uDistortion: { value: 0 },
    uChromatic: { value: 0 },
    uShockwaveRadius: { value: -1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uCenter;
    uniform float uTime;
    uniform float uDistortion;
    uniform float uChromatic;
    uniform float uShockwaveRadius;
    varying vec2 vUv;

    vec3 acesFilmic(vec3 x) {
      x *= 1.2;
      vec3 a = x * (2.51 * x + 0.03);
      vec3 b = x * (2.43 * x + 0.59) + 0.14;
      return clamp(a / b, 0.0, 1.0);
    }

    void main() {
      vec2 toPixel = vUv - uCenter;
      float dist = length(toPixel);
      vec2 dir = dist > 0.0001 ? toPixel / dist : vec2(0.0);

      float lensFalloff = exp(-dist * 3.6);
      float wave = sin(dist * 34.0 - uTime * 14.0) * 0.5 + 0.5;
      float refractOffset = uDistortion * lensFalloff * (0.016 + wave * 0.012);

      float ringWarp = 0.0;
      if (uShockwaveRadius > 0.0) {
        float ringDiff = abs(dist - uShockwaveRadius);
        ringWarp = exp(-ringDiff * 42.0) * 0.025 * (1.0 - smoothstep(0.45, 0.95, uShockwaveRadius));
      }

      vec2 refractedUv = clamp(vUv + dir * (refractOffset + ringWarp), 0.001, 0.999);

      float caAmount = uChromatic * (0.004 + lensFalloff * 0.022) + ringWarp * 0.55;
      vec2 rUv = clamp(refractedUv + dir * caAmount, 0.001, 0.999);
      vec2 bUv = clamp(refractedUv - dir * caAmount, 0.001, 0.999);

      float r = texture2D(tDiffuse, rUv).r;
      float g = texture2D(tDiffuse, refractedUv).g;
      float b = texture2D(tDiffuse, bUv).b;
      float a = texture2D(tDiffuse, refractedUv).a;

      vec3 glow = vec3(0.22, 0.72, 1.0) * (ringWarp * 4.5 + uDistortion * lensFalloff * 0.08);
      vec3 mapped = acesFilmic(vec3(r, g, b) + glow);
      vec3 srgb = pow(mapped, vec3(1.0 / 2.2));
      gl_FragColor = vec4(srgb, a);
    }
  `,
};

export interface ShipAssembly {
  shipGroup: THREE.Group;
  fuselageMat: THREE.MeshStandardMaterial;
  wingMat: THREE.MeshStandardMaterial;
  capacitorMat: THREE.MeshStandardMaterial;
  hardeningShell: THREE.Mesh;
  hardeningShellMat: THREE.MeshBasicMaterial;
  shieldSphere: THREE.Mesh;
  shieldSphereMat: THREE.MeshBasicMaterial;
  shieldAura: THREE.Mesh;
  shieldAuraMat: THREE.MeshBasicMaterial;
  shieldRing: THREE.Mesh;
  shieldRingMat: THREE.MeshBasicMaterial;
  rPlume: THREE.Mesh;
  lPlume: THREE.Mesh;
}

export function createCompositeShip(
  hullTex: THREE.CanvasTexture,
  shieldHexTex: THREE.CanvasTexture,
  isSoftwareGl: boolean
): ShipAssembly {
  const shipGroup = new THREE.Group();

  // 1. Primary Fuselage
  const fuselageGeom = new THREE.ConeGeometry(0.56, 2.25, 5);
  fuselageGeom.rotateX(Math.PI / 2);
  fuselageGeom.scale(1, 0.44, 1);
  const fuselageMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    map: hullTex,
    metalness: 0.9,
    roughness: 0.22,
    emissive: 0x0284c7,
    emissiveIntensity: 0.25,
  });
  const fuselage = new THREE.Mesh(fuselageGeom, fuselageMat);
  fuselage.castShadow = !isSoftwareGl;
  fuselage.receiveShadow = !isSoftwareGl;
  shipGroup.add(fuselage);

  // 2. Matte Carbon Dorsal Spine Ridge
  const spineGeom = new THREE.BoxGeometry(0.22, 0.16, 1.45);
  const spineMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.35,
    roughness: 0.65,
  });
  const spine = new THREE.Mesh(spineGeom, spineMat);
  spine.position.set(0, 0.14, 0.2);
  shipGroup.add(spine);

  // 3. Single-pass Clearcoat Optical Cockpit Canopy (avoids heavy multi-pass transmission FBO)
  const canopyGeom = new THREE.SphereGeometry(0.28, 18, 16);
  canopyGeom.scale(0.8, 0.55, 1.5);
  canopyGeom.translate(0, 0.17, -0.2);
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.55,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.88,
  });
  const canopy = new THREE.Mesh(canopyGeom, canopyMat);
  shipGroup.add(canopy);

  // 4. Beveled Swept Wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -0.52);
  wingShape.lineTo(1.85, 0.62);
  wingShape.lineTo(1.62, 0.94);
  wingShape.lineTo(0, 0.3);
  wingShape.closePath();

  const wingGeom = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.02,
    bevelThickness: 0.02,
  });
  wingGeom.rotateX(Math.PI / 2);
  wingGeom.center();

  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    map: hullTex,
    metalness: 0.82,
    roughness: 0.28,
    emissive: 0x3b82f6,
    emissiveIntensity: 0.2,
  });

  const rightWing = new THREE.Mesh(wingGeom, wingMat);
  rightWing.position.set(0.92, 0, 0.2);
  rightWing.castShadow = !isSoftwareGl;
  shipGroup.add(rightWing);

  const leftWing = new THREE.Mesh(wingGeom, wingMat);
  leftWing.position.set(-0.92, 0, 0.2);
  leftWing.scale.x = -1;
  leftWing.castShadow = !isSoftwareGl;
  shipGroup.add(leftWing);

  // 5. Wingtip Energy Capacitor Strips
  const capGeom = new THREE.BoxGeometry(0.12, 0.08, 0.85);
  const capacitorMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.7,
    metalness: 0.2,
    roughness: 0.2,
  });
  const rCap = new THREE.Mesh(capGeom, capacitorMat);
  rCap.position.set(1.52, 0.05, 0.35);
  rCap.rotation.y = -0.35;
  shipGroup.add(rCap);

  const lCap = new THREE.Mesh(capGeom, capacitorMat);
  lCap.position.set(-1.52, 0.05, 0.35);
  lCap.rotation.y = 0.35;
  shipGroup.add(lCap);

  // 6. Dual Plasma Blaster Cannons
  const blasterGeom = new THREE.CylinderGeometry(0.06, 0.08, 0.72, 10);
  blasterGeom.rotateX(Math.PI / 2);
  const blasterMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.65,
    metalness: 0.92,
    roughness: 0.18,
  });
  const rBlaster = new THREE.Mesh(blasterGeom, blasterMat);
  rBlaster.position.set(1.4, 0, -0.2);
  shipGroup.add(rBlaster);

  const lBlaster = new THREE.Mesh(blasterGeom, blasterMat);
  lBlaster.position.set(-1.4, 0, -0.2);
  shipGroup.add(lBlaster);

  // 7. LatheGeometry Thruster Bell Nozzles
  const bellProfile = [
    new THREE.Vector2(0.1, 0),
    new THREE.Vector2(0.17, 0.12),
    new THREE.Vector2(0.21, 0.34),
    new THREE.Vector2(0.16, 0.44),
  ];
  const thrusterGeom = new THREE.LatheGeometry(bellProfile, 16);
  thrusterGeom.rotateX(Math.PI / 2);
  const thrusterMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.95,
    roughness: 0.32,
    emissive: 0x0284c7,
    emissiveIntensity: 0.3,
  });
  const rThruster = new THREE.Mesh(thrusterGeom, thrusterMat);
  rThruster.position.set(0.35, 0, 0.9);
  shipGroup.add(rThruster);

  const lThruster = new THREE.Mesh(thrusterGeom, thrusterMat);
  lThruster.position.set(-0.35, 0, 0.9);
  shipGroup.add(lThruster);

  // 8. Thruster Plasma Plumes
  const plumeGeom = new THREE.ConeGeometry(0.12, 0.95, 10);
  plumeGeom.rotateX(-Math.PI / 2);
  plumeGeom.translate(0, 0, 0.48);
  const plumeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
  });
  const rPlume = new THREE.Mesh(plumeGeom, plumeMat);
  rPlume.position.set(0.35, 0, 1.25);
  shipGroup.add(rPlume);

  const lPlume = new THREE.Mesh(plumeGeom, plumeMat);
  lPlume.position.set(-0.35, 0, 1.25);
  shipGroup.add(lPlume);

  // 9. Ship Armor Hardening / Full-Charge Shell
  const hardeningGeom = new THREE.SphereGeometry(1.55, 24, 18);
  hardeningGeom.scale(1.28, 0.45, 1.05);
  const hardeningShellMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    map: shieldHexTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hardeningShell = new THREE.Mesh(hardeningGeom, hardeningShellMat);
  shipGroup.add(hardeningShell);

  // 10. Antigravity Repulsion Shield Bubble (Radius 5.0) + Inner Aura + Equatorial Ring
  const shieldSphereGeom = new THREE.SphereGeometry(5.0, 32, 24);
  const shieldSphereMat = new THREE.MeshBasicMaterial({
    color: 0x6366f1,
    map: shieldHexTex,
    wireframe: true,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const shieldSphere = new THREE.Mesh(shieldSphereGeom, shieldSphereMat);
  shipGroup.add(shieldSphere);

  const shieldAuraGeom = new THREE.SphereGeometry(1.75, 22, 16);
  const shieldAuraMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shieldAura = new THREE.Mesh(shieldAuraGeom, shieldAuraMat);
  shipGroup.add(shieldAura);

  const shieldRingGeom = new THREE.TorusGeometry(4.95, 0.08, 12, 48);
  shieldRingGeom.rotateX(Math.PI / 2);
  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shieldRing = new THREE.Mesh(shieldRingGeom, shieldRingMat);
  shipGroup.add(shieldRing);

  return {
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
  };
}
