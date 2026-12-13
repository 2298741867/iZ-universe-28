import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CloudNode, NetworkConnection } from '../types/cloud';
import { isRendererSoftwareWebGL } from '../services/threeHelpers';

interface PlanetaryMeshCanvasProps {
  nodes: CloudNode[];
  connections: NetworkConnection[];
  selectedNodeId: string | null;
  onSelectNode: (node: CloudNode) => void;
}

const _midPoint = new THREE.Vector3();

function latLngToVector3(lat: number, lng: number, radius: number): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  const x = -(radius * Math.sin(phi) * Math.cos(theta));
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

function createProceduralPlanetSurfaceTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#020617');
    grad.addColorStop(0.5, '#07142b');
    grad.addColorStop(1, '#020617');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle geodesic meridian / parallel grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    // Procedural continent silhouette clusters
    ctx.fillStyle = 'rgba(14, 165, 233, 0.15)';
    for (let i = 0; i < 65; i++) {
      const cx = (Math.sin(i * 19.31) * 0.5 + 0.5) * 480 + 16;
      const cy = (Math.cos(i * 41.77) * 0.5 + 0.5) * 196 + 30;
      const rx = 12 + (i % 7) * 6;
      const ry = 8 + (i % 5) * 4;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, i * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  return tex;
}

export const PlanetaryMeshCanvas: React.FC<PlanetaryMeshCanvasProps> = ({
  nodes,
  connections,
  selectedNodeId,
  onSelectNode,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const nodesRef = useRef(nodes);
  const selectedNodeIdRef = useRef(selectedNodeId);
  const onSelectNodeRef = useRef(onSelectNode);

  nodesRef.current = nodes;
  selectedNodeIdRef.current = selectedNodeId;
  onSelectNodeRef.current = onSelectNode;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const width = mount.clientWidth || 800;
    const height = mount.clientHeight || 550;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030712);
    scene.fog = new THREE.FogExp2(0x030712, 0.018);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 4, 11);
    camera.lookAt(0, 0, 0);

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
        throw new Error('WebGL unavailable.');
      }
      isSoftwareGl = isRendererSoftwareWebGL(renderer);
      renderer.setSize(width, height);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      mount.appendChild(renderer.domElement);
      setWebglError(null);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL unavailable.');
      return;
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      setWebglError('WebGL context lost or blocked by browser.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    // Studio RoomEnvironment reflection + Warm Key + Cool Hemisphere Fill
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

    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe6cc, 1.75);
    keyLight.position.set(7, 10, 9);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6366f1, 1.1);
    rimLight.position.set(-7, -5, -8);
    scene.add(rimLight);

    const earthGroup = new THREE.Group();
    scene.add(earthGroup);

    const globeRadius = 3.6;
    const surfaceTex = createProceduralPlanetSurfaceTexture(renderer.capabilities.getMaxAnisotropy());

    // 1. Textured PBR Globe Core
    const globeGeom = new THREE.SphereGeometry(globeRadius, 48, 48);
    const globeMat = new THREE.MeshStandardMaterial({
      color: 0x0b162c,
      map: surfaceTex,
      roughness: 0.62,
      metalness: 0.35,
    });
    const globe = new THREE.Mesh(globeGeom, globeMat);
    earthGroup.add(globe);

    // 2. Holographic Latitude & Longitude Wireframe
    const wireframeGeom = new THREE.WireframeGeometry(new THREE.SphereGeometry(globeRadius + 0.02, 24, 24));
    const wireframeMat = new THREE.LineBasicMaterial({
      color: 0x1e3a8a,
      transparent: true,
      opacity: 0.32,
    });
    const wireframe = new THREE.LineSegments(wireframeGeom, wireframeMat);
    earthGroup.add(wireframe);

    // 3. Atmosphere Glow Outer Shell
    const atmoGeom = new THREE.SphereGeometry(globeRadius * 1.12, 32, 32);
    const atmoMat = new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.12,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
    });
    const atmo = new THREE.Mesh(atmoGeom, atmoMat);
    earthGroup.add(atmo);

    // 4. Composite 4-Part Procedural Cloud Node Relay Beacons
    const nodeMeshes: { id: string; group: THREE.Group; ring: THREE.Mesh }[] = [];
    const interactiveRaycastTargets: THREE.Object3D[] = [];

    const collarGeom = new THREE.CylinderGeometry(0.11, 0.14, 0.06, 12);
    const pylonGeom = new THREE.CylinderGeometry(0.03, 0.05, 0.24, 8);
    const coreGeom = new THREE.SphereGeometry(0.09, 14, 14);
    const ringGeom = new THREE.RingGeometry(0.16, 0.24, 24);

    nodesRef.current.forEach((node) => {
      const surfacePos = latLngToVector3(node.lat, node.lng, globeRadius);
      const outwardNormal = surfacePos.clone().normalize();

      let color = 0x38bdf8;
      if (node.provider === 'AWS') color = 0xf59e0b;
      else if (node.provider === 'Azure') color = 0x60a5fa;
      else if (node.provider === 'Edge') color = 0x34d399;
      if (node.status === 'degraded' || node.status === 'failing') {
        color = 0xf43f5e;
      }

      const relayGroup = new THREE.Group();
      relayGroup.position.copy(surfacePos);
      relayGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), outwardNormal);

      const collarMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.9,
        roughness: 0.25,
      });
      const collar = new THREE.Mesh(collarGeom, collarMat);
      collar.position.y = 0.03;
      relayGroup.add(collar);

      const pylonMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.45,
        roughness: 0.6,
      });
      const pylon = new THREE.Mesh(pylonGeom, pylonMat);
      pylon.position.y = 0.16;
      relayGroup.add(pylon);

      const coreMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.9,
        metalness: 0.2,
        roughness: 0.15,
      });
      const core = new THREE.Mesh(coreGeom, coreMat);
      core.position.y = 0.3;
      core.userData = { nodeId: node.id };
      relayGroup.add(core);
      interactiveRaycastTargets.push(core);

      const ringMat = new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.08;
      relayGroup.add(ring);

      earthGroup.add(relayGroup);
      nodeMeshes.push({ id: node.id, group: relayGroup, ring });
    });

    // 5. Network Arc Lines
    const nodePositionsMap = new Map<string, THREE.Vector3>();
    nodesRef.current.forEach((n) => {
      nodePositionsMap.set(n.id, latLngToVector3(n.lat, n.lng, globeRadius + 0.28));
    });

    connections.forEach((conn) => {
      const posA = nodePositionsMap.get(conn.fromId);
      const posB = nodePositionsMap.get(conn.toId);
      if (!posA || !posB) return;

      _midPoint.addVectors(posA, posB).multiplyScalar(0.5);
      const dist = posA.distanceTo(posB);
      _midPoint.setLength(globeRadius + 0.28 + dist * 0.22);

      const curve = new THREE.QuadraticBezierCurve3(posA, _midPoint.clone(), posB);
      const points = curve.getPoints(24);
      const curveGeom = new THREE.BufferGeometry().setFromPoints(points);
      const curveMat = new THREE.LineBasicMaterial({
        color: conn.active ? 0x6366f1 : 0x475569,
        transparent: true,
        opacity: conn.active ? 0.5 : 0.2,
      });
      earthGroup.add(new THREE.Line(curveGeom, curveMat));
    });

    // Damped Drag Rotation & Raycasting
    let isDragging = false;
    let prevMouseX = 0;
    let prevMouseY = 0;
    let downX = 0;
    let downY = 0;
    let targetRotX = 0.15;
    let targetRotY = 0;
    const raycaster = new THREE.Raycaster();
    const mouseVec = new THREE.Vector2();

    const onPointerDown = (e: MouseEvent) => {
      isDragging = true;
      prevMouseX = e.clientX;
      prevMouseY = e.clientY;
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerMove = (e: MouseEvent) => {
      if (isDragging) {
        const deltaX = e.clientX - prevMouseX;
        const deltaY = e.clientY - prevMouseY;
        targetRotY += deltaX * 0.006;
        targetRotX = THREE.MathUtils.clamp(targetRotX + deltaY * 0.006, -1.2, 1.2);
        prevMouseX = e.clientX;
        prevMouseY = e.clientY;
      }
    };

    const onPointerUp = (e: MouseEvent) => {
      if (!isDragging) return;
      isDragging = false;

      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved < 5) {
        const rect = mount.getBoundingClientRect();
        mouseVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        mouseVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(mouseVec, camera);

        const intersects = raycaster.intersectObjects(interactiveRaycastTargets);
        if (intersects.length > 0) {
          const hitId = intersects[0].object.userData?.nodeId;
          const found = nodesRef.current.find((n) => n.id === hitId);
          if (found) onSelectNodeRef.current(found);
        }
      }
    };

    mount.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);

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

    const tick = (timestamp?: number) => {
      if (disposed || renderer.getContext().isContextLost()) return;
      timer.update(timestamp);
      const delta = Math.min(timer.getDelta(), 0.08);
      const time = timer.getElapsed();

      if (!isDragging) {
        targetRotY += delta * 0.1;
      }

      const damp = 1 - Math.exp(-8 * delta);
      earthGroup.rotation.y = THREE.MathUtils.lerp(earthGroup.rotation.y, targetRotY, damp);
      earthGroup.rotation.x = THREE.MathUtils.lerp(earthGroup.rotation.x, targetRotX, damp);

      nodeMeshes.forEach((item) => {
        const isSelected = item.id === selectedNodeIdRef.current;
        const scale = isSelected ? 1.45 + Math.sin(time * 6) * 0.25 : 1.0 + Math.sin(time * 3) * 0.12;
        item.ring.scale.set(scale, scale, 1);
      });

      renderer.render(scene, camera);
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
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      timer.dispose();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      mount.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      window.removeEventListener('resize', handleResize);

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
      surfaceTex.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [connections]);

  return (
    <div className="relative w-full h-full min-h-[520px] bg-slate-950 rounded-2xl overflow-hidden border border-slate-800">
      <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {webglError && (
        <div className="absolute inset-0 z-20 bg-slate-950/95 flex items-center justify-center p-6 text-center text-xs text-slate-400">
          3D Planetary Mesh requires WebGL ({webglError}).
        </div>
      )}

      {/* Subtle UI Guide (Solid RGBA surface, zero backdrop-filter over WebGL) */}
      <div className="absolute top-4 left-4 z-10 bg-slate-900/90 border border-white/10 px-3.5 py-1.5 rounded-lg text-xs text-slate-300 pointer-events-none flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-cyan-400" />
        <span>Drag to rotate planet · Click any cloud relay node to inspect telemetry</span>
      </div>

      <div className="absolute bottom-4 left-4 z-10 flex gap-2 flex-wrap">
        <span className="px-2.5 py-1 rounded bg-slate-900/92 border border-cyan-500/30 text-[11px] text-cyan-300">
          GCP Nodes
        </span>
        <span className="px-2.5 py-1 rounded bg-slate-900/92 border border-amber-500/30 text-[11px] text-amber-300">
          AWS Nodes
        </span>
        <span className="px-2.5 py-1 rounded bg-slate-900/92 border border-blue-500/30 text-[11px] text-blue-300">
          Azure Nodes
        </span>
        <span className="px-2.5 py-1 rounded bg-slate-900/92 border border-emerald-500/30 text-[11px] text-emerald-300">
          Sovereign Edge
        </span>
      </div>
    </div>
  );
};
