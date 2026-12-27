import { AdaptiveDpr } from '@react-three/drei/core/AdaptiveDpr';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CanvasTexture, MathUtils, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, type Group, type Mesh } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MOMENTS } from './moments';

const W = 0.9, H = 1.2, D = 0.07, BACKS = ['#c7b5fb', '#bfe5b8', '#b5d3f7', '#ffd084', '#ff8a6b', '#c7b5fb'], INK = '#14121f';
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), mix = MathUtils.lerp;

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas'); el.width = w; el.height = h; draw(el.getContext('2d')!);
  const t = new CanvasTexture(el); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}
function lines(c: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, step: number) {
  let row = ''; for (const word of text.split(' ')) { const next = row ? `${row} ${word}` : word; if (row && c.measureText(next).width > max) { c.fillText(row, x, y); y += step; row = word; } else row = next; } c.fillText(row, x, y);
}
const face = (color: string, text: string, size: number) => paint(384, 512, (c) => { c.fillStyle = color; c.fillRect(0, 0, 384, 512); c.fillStyle = INK; c.font = `700 ${size}px "Gabarito Variable", sans-serif`; lines(c, text, 34, 34 + size, 322, size * 1.12); });

function useAssets() {
  const assets = useMemo(() => {
    const box = new RoundedBoxGeometry(W, H, D, 3, 0.034), front = new MeshStandardMaterial({ map: face('#fdfdfb', 'What moves water across a membrane?', 54), roughness: 0.92 });
    const soft = paint(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(60,50,0,.42)'); g.addColorStop(1, 'rgba(60,50,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
    return {
      box, soft,
      sets: BACKS.map((color) => { const edge = new MeshStandardMaterial({ color, roughness: 0.95 }); return [edge, edge, edge, edge, front, new MeshStandardMaterial({ map: face(color, 'Osmosis', 78), roughness: 0.92 })]; }),
      labels: MOMENTS.map((m) => new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: paint(384, 96, (c) => { c.fillStyle = INK; c.font = '700 62px "Gabarito Variable", sans-serif'; c.textAlign = 'center'; c.fillText(m.label, 192, 68); }) })),
    };
  }, []);
  useEffect(() => () => { assets.box.dispose(); assets.soft.dispose(); for (const m of [...assets.sets.flat(), ...assets.labels]) { (m as MeshStandardMaterial).map?.dispose(); m.dispose(); } }, [assets]);
  return assets;
}

/** Cards leave the pile one after another, turn once in the air, and stand at the moment they come back. */
function Scene({ progress, onReady }: { progress: RefObject<number>; onReady: () => void }) {
  const { box, soft, sets, labels } = useAssets(), size = useThree((s) => s.size), camera = useThree((s) => s.camera), invalidate = useThree((s) => s.invalidate), tall = size.width / size.height < 0.9;
  const cards = useRef<(Group | null)[]>([]), shades = useRef<(Mesh | null)[]>([]), texts = useRef<(Mesh | null)[]>([]), now = useRef(0), told = useRef(false);
  const spots = useMemo(() => {
    let run = 0; const xs = MOMENTS.map((m) => (run += m.gap)), mid = run / 2;
    // A phone is too narrow for a row, so there the same row runs away from you across the desk.
    return xs.map((x, i) => (tall ? { x: (i % 2 ? 0.62 : -0.62) + (i > 3 ? 0.1 : 0), z: 1.5 - x * 0.98, yaw: i % 2 ? -0.22 : 0.22 } : { x: x - mid, z: 0.2 + Math.sin(i * 1.7) * 0.12, yaw: 0.16 - i * 0.055 }));
  }, [tall]);
  useEffect(() => {
    const go = () => invalidate(); addEventListener('scroll', go, { passive: true }); invalidate();
    return () => removeEventListener('scroll', go);
  }, [invalidate]);
  useFrame((state, delta) => {
    const want = progress.current; now.current = MathUtils.damp(now.current, want, 9, Math.min(delta, 0.05));
    const p = now.current; if (Math.abs(want - p) > 0.0004) { state.invalidate(); state.performance.regress(); }
    const pull = ease(MathUtils.clamp((p - 0.03) / 0.32, 0, 1));
    if (tall) { camera.position.set(0, mix(2.9, 3.6, pull), mix(6.2, 5.9, pull)); camera.lookAt(0, mix(1.35, 0.35, pull), mix(0, -0.9, pull)); }
    else { const far = Math.max(7.6, 15.4 / Math.max(1, size.width / size.height)); camera.position.set(mix(-0.4, 0, pull), mix(2.6, 1.9, pull), mix(6.2, far, pull)); camera.lookAt(mix(-0.4, 0, pull), mix(0.7, 1.15, pull), 0); }
    MOMENTS.forEach((_, i) => {
      const g = cards.current[i], s = shades.current[i], l = texts.current[i], to = spots[i]!; if (!g || !s || !l) return;
      const t = ease(MathUtils.clamp((p - 0.08 - i * 0.125) / 0.2, 0, 1)), n = MOMENTS.length - 1 - i;
      const pile = tall ? { x: 0.35, z: 1.0 } : { x: 2.15, z: 0.9 }, arc = Math.sin(t * Math.PI) * 1.25, py = 0.05 + n * (D + 0.012);
      const wobble = (n % 2 ? 1 : -1) * (0.05 + n * 0.025);
      g.position.set(mix(pile.x + wobble * 0.5, to.x, t), mix(py, H / 2, t) + arc, mix(pile.z, to.z, t));
      g.rotation.set(mix(-Math.PI / 2, -0.07, t), mix(0, to.yaw, t) + t * Math.PI * 2, mix(-0.42 + wobble, 0, t), 'YXZ');
      const high = MathUtils.clamp(g.position.y - H / 2, 0, 1.4), lying = 1 - t;
      s.position.set(g.position.x, 0.002 + n * 0.0004, g.position.z + 0.04); s.scale.set(1.5 + high * 0.5, mix(0.62, 1.9, lying) + high * 0.4, 1); (s.material as MeshBasicMaterial).opacity = (1 - high * 0.55) * (lying > 0.98 && n > 0 ? 0 : 1);
      l.position.set(to.x, 0.01, to.z + (tall ? 0.27 : 0.42)); (l.material as MeshBasicMaterial).opacity = MathUtils.clamp((t - 0.8) * 5, 0, 1);
    });
    if (!told.current) { told.current = true; onReady(); }
  });
  return (
    <>
      <hemisphereLight args={['#ffffff', '#f0dc3a', 1.9]} /><directionalLight position={[-3, 6, 5]} intensity={1.9} />
      {MOMENTS.map((m, i) => (
        <group key={m.label}>
          <mesh ref={(el) => { shades.current[i] = el; }} rotation-x={-Math.PI / 2}><planeGeometry /><meshBasicMaterial map={soft} transparent depthWrite={false} toneMapped={false} /></mesh>
          <mesh ref={(el) => { texts.current[i] = el; }} rotation-x={-Math.PI / 2 + 0.35} material={labels[i]!}><planeGeometry args={tall ? [1, 0.25] : [1.12, 0.28]} /></mesh>
          <group ref={(el) => { cards.current[i] = el; }}><mesh geometry={box} material={sets[i]!} /></group>
        </group>
      ))}
    </>
  );
}

export default function Hero3d({ progress, area, onReady, onFail }: { progress: RefObject<number>; area: RefObject<HTMLElement>; onReady: () => void; onFail: () => void }) {
  const [fonts, setFonts] = useState(false), [visible, setVisible] = useState(true);
  useEffect(() => { let live = true; void document.fonts.load('700 54px "Gabarito Variable"').catch(() => undefined).then(() => { if (live) setFonts(true); }); return () => { live = false; }; }, []);
  useEffect(() => { const o = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting)); o.observe(area.current); return () => o.disconnect(); }, [area]);
  if (!fonts) return null;
  return (
    <Canvas flat dpr={[1, 1.75]} frameloop={visible ? 'demand' : 'never'} performance={{ min: 0.7 }} camera={{ fov: 34, near: 0.1, far: 60 }} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }} style={{ pointerEvents: 'none' }}
      onCreated={({ gl }) => { gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail(); }); }}>
      <Scene progress={progress} onReady={onReady} /><AdaptiveDpr />
    </Canvas>
  );
}
