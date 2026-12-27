import { AdaptiveDpr } from '@react-three/drei/core/AdaptiveDpr';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CanvasTexture, ExtrudeGeometry, MathUtils, MeshBasicMaterial, MeshLambertMaterial, Shape, ShapeGeometry, SRGBColorSpace, type Group, type Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COVERS, type Cover } from './covers';
import { MOMENTS } from './moments';

const W = 1.08, H = 1.44, D = 0.06, INK = '#14121f', TEX = 5, FAMILY = '"Schibsted Grotesk Variable", sans-serif';
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), mix = MathUtils.lerp;

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas'); el.width = w; el.height = h; draw(el.getContext('2d')!);
  const t = new CanvasTexture(el); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}
function lines(c: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, step: number) {
  let row = ''; for (const word of text.split(' ')) { const next = row ? `${row} ${word}` : word; if (row && c.measureText(next).width > max) { c.fillText(row, x, y); y += step; row = word; } else row = next; } c.fillText(row, x, y);
}
const face = (color: string, ink: string, text: string, size: number, moment = '', frame = color) => paint(384, 512, (c) => { c.fillStyle = frame; c.fillRect(0, 0, 384, 512); c.fillStyle = color; c.beginPath(); c.roundRect(12, 12, 360, 488, 28); c.fill(); c.fillStyle = ink; if (moment) { c.font = `600 48px ${FAMILY}`; c.fillText(moment, 34, 66); c.translate(0, 62); } c.font = `650 ${size}px ${FAMILY}`; lines(c, text, 34, 34 + size, 322, size * 1.12); });
const cover = (v: Cover) => paint(108 * TEX, 144 * TEX, (c) => {
  c.scale(TEX, TEX); c.fillStyle = v.color; c.fillRect(0, 0, 108, 144); c.fillStyle = c.strokeStyle = v.ink; c.lineWidth = 2.6; c.lineCap = c.lineJoin = 'round';
  c.font = `650 14px ${FAMILY}`; c.fillText(v.name, 10, 22);
  if (v.glyph) { c.font = `700 112px ${FAMILY}`; c.textAlign = 'center'; c.fillText(v.glyph, 54, 124); }
  for (const d of v.lines) c.stroke(new Path2D(d)); for (const d of v.fills) c.fill(new Path2D(d));
});

/** A card with round corners. Its three parts take the materials in this order: front, back, edge. */
function slab() {
  const x = W / 2, y = H / 2, q = 0.11, shape = new Shape().moveTo(-x + q, -y).lineTo(x - q, -y).absarc(x - q, -y + q, q, -Math.PI / 2, 0).lineTo(x, y - q).absarc(x - q, y - q, q, 0, Math.PI / 2).lineTo(-x + q, y).absarc(-x + q, y - q, q, Math.PI / 2, Math.PI).lineTo(-x, -y + q).absarc(-x + q, -y + q, q, Math.PI, Math.PI * 1.5);
  const side = () => { const g = new ShapeGeometry(shape, 8), uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / W + 0.5, uv.getY(i) / H + 0.5); return g.translate(0, 0, D / 2 + 0.002).toNonIndexed(); };
  return mergeGeometries([side(), side().rotateY(Math.PI), new ExtrudeGeometry(shape, { depth: D, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -D / 2)], true);
}

function useAssets(tall: boolean) {
  const assets = useMemo(() => {
    const box = slab(), ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || INK, plain = (map: CanvasTexture) => new MeshLambertMaterial({ map });
    const soft = paint(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(20,18,31,.42)'); g.addColorStop(1, 'rgba(20,18,31,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
    return {
      box, soft,
      // On a phone the cards stand in front of each other, so the moment is printed on the card and not on the floor.
      sets: COVERS.map((v, i) => { const moment = tall ? MOMENTS[i]!.label : undefined, edge = new MeshLambertMaterial({ color: v.color }), first = cover(v), answer = face(v.color, v.ink, 'Osmosis', 72, moment); return { first, answer, front: plain(first), edge, back: plain(face('#ffffff', INK, 'What moves water across a membrane?', 48, moment, v.color)) }; }).map((x) => ({ ...x, all: [x.front, x.back, x.edge] })),
      labels: MOMENTS.map((m) => new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: paint(384, 96, (c) => { c.fillStyle = ink; c.font = `700 62px ${FAMILY}`; c.textAlign = 'center'; c.fillText(m.label, 192, 68); }) })),
    };
  }, [tall]);
  useEffect(() => () => { assets.box.dispose(); assets.soft.dispose(); for (const x of assets.sets) { x.first.dispose(); x.answer.dispose(); } for (const m of [...assets.sets.flatMap((x) => x.all), ...assets.labels]) { (m as MeshLambertMaterial).map?.dispose(); m.dispose(); } }, [assets]);
  return assets;
}

const DIST = 8;
/** The fan opens once. Then the cards leave it one after another, turn to their question in the air, and stand at the moment they come back. */
function Scene({ progress, top, onReady }: { progress: RefObject<number>; top: RefObject<number>; onReady: () => void }) {
  const size = useThree((s) => s.size), camera = useThree((s) => s.camera), invalidate = useThree((s) => s.invalidate), wide = size.width / size.height, tall = wide < 0.9, { box, soft, sets, labels } = useAssets(tall);
  const cards = useRef<(Group | null)[]>([]), shades = useRef<(Mesh | null)[]>([]), texts = useRef<(Mesh | null)[]>([]), now = useRef(0), spread = useRef(0), told = useRef(false);
  const spots = useMemo(() => {
    let run = 0; const xs = MOMENTS.map((m) => (run += m.gap)), mid = run / 2;
    // A phone is too narrow for a row, so there the same row runs away from you across the desk.
    return xs.map((x, i) => (tall ? { x: i % 2 ? 0.68 : -0.68, z: 1.3 - x * 0.65, yaw: i % 2 ? -0.16 : 0.16 } : { x: x - mid, z: 0.2 + Math.sin(i * 1.7) * 0.12, yaw: 0.16 - i * 0.055 }));
  }, [tall]);
  useEffect(() => {
    const go = () => invalidate(); addEventListener('scroll', go, { passive: true }); invalidate();
    return () => removeEventListener('scroll', go);
  }, [invalidate]);
  useFrame((state, delta) => {
    const want = progress.current; now.current = MathUtils.damp(now.current, want, 9, Math.min(delta, 0.05));
    const p = now.current; if (Math.abs(want - p) > 0.0004) { state.invalidate(); state.performance.regress(); }
    if (told.current && spread.current < 1) { spread.current = Math.min(1, spread.current + Math.min(delta, 0.05) / 0.9); state.invalidate(); }
    const open = 1 - (1 - spread.current) ** 4;
    const pull = ease(MathUtils.clamp((p - 0.03) / 0.32, 0, 1));
    const far = Math.max(9, 17.4 / wide), eye = tall ? [6.3, 9.9, 1.4, -2] as const : [2.6, far, 1.75, 0] as const;
    camera.position.set(0, mix(0, eye[0], pull), mix(DIST, eye[1], pull)); camera.lookAt(0, mix(0, eye[2], pull), mix(0, eye[3], pull));
    // The fan fills the space under the button. Its measurements follow from the window, in scene units.
    const vh = 2 * Math.tan(MathUtils.degToRad(17)) * DIST, vw = vh * wide, peak = vh * (0.5 - top.current / size.height), s1 = MathUtils.clamp(Math.min((peak + vh / 2) / 1.3, vw / (tall ? 1.8 : 5.2)), 0.5, 1.75), radius = s1 * (tall ? 2.5 : 4.2), gap = (tall ? 0.235 : 0.19) * open;
    MOMENTS.forEach((_, i) => {
      const g = cards.current[i], s = shades.current[i], l = texts.current[i], to = spots[i]!; if (!g || !s || !l) return;
      const set = sets[i]!, t = ease(MathUtils.clamp((p - 0.08 - i * 0.125) / 0.2, 0, 1)), n = MOMENTS.length - 1 - i;
      // Once the next card has left, this one was answered: it turns to its colour.
      const known = n ? ease(MathUtils.clamp((p - 0.3 - i * 0.125) / 0.11, 0, 1)) : 0;
      const pile = tall ? { x: spots[5]!.x, z: spots[5]!.z } : { x: spots[5]!.x - 0.2, z: 0.7 }, arc = Math.sin(t * Math.PI) * 1.25, py = 0.05 + n * (D + 0.012);
      const wobble = (n % 2 ? 1 : -1) * (0.05 + n * 0.025);
      // The first card lies on top at the right, so every name on the left edge can be read.
      const turn = ((MOMENTS.length - 1) / 2 - i) * gap, fan = { x: Math.sin(turn) * radius, y: peak - s1 * H * 0.53 - (1 - Math.cos(turn)) * radius - (1 - open) * s1 * 0.9, z: n * 0.085 };
      const home = { x: mix(fan.x, pile.x + wobble * 0.5, pull), y: mix(fan.y, py, pull), z: mix(fan.z, pile.z, pull) };
      g.position.set(mix(home.x, to.x, t), mix(home.y, H / 2, t) + arc, mix(home.z, to.z, t)); g.scale.setScalar(mix(mix(s1, 1, pull), 1, t));
      g.rotation.set(mix(-Math.PI / 2 * pull, -0.07, t), mix(0, to.yaw, t) + t * Math.PI + known * Math.PI, mix(mix(-turn, -0.42 + wobble, pull), 0, t), 'YXZ');
      // While the question faces you, the side behind it changes from the cover to the answer.
      const map = t > 0.98 ? set.answer : set.first; if (set.front.map !== map) set.front.map = map;
      const high = MathUtils.clamp(g.position.y - H / 2, 0, 1.4), lying = 1 - t;
      s.position.set(g.position.x, 0.002 + n * 0.0004, g.position.z + 0.04); s.scale.set(1.75 + high * 0.5, mix(0.62, 1.9, lying) + high * 0.4, 1); (s.material as MeshBasicMaterial).opacity = (1 - high * 0.55) * (lying > 0.98 && n > 0 ? 0 : 1) * Math.max(pull, t) ** 3;
      l.position.set(to.x * (tall ? 1 : 0.95), 0.05, to.z + (tall ? 0.42 : 0.5)); (l.material as MeshBasicMaterial).opacity = tall ? 0 : MathUtils.clamp((t - 0.8) * 5, 0, 1);
    });
    if (!told.current) { told.current = true; onReady(); state.invalidate(); }
  });
  return (
    <>
      <hemisphereLight args={['#ffffff', '#f4f4fa', 2.15]} /><directionalLight position={[-3, 6, 7]} intensity={1.45} />
      {MOMENTS.map((m, i) => (
        <group key={m.label}>
          <mesh ref={(el) => { shades.current[i] = el; }} rotation-x={-Math.PI / 2}><planeGeometry /><meshBasicMaterial map={soft} transparent depthWrite={false} toneMapped={false} /></mesh>
          <mesh ref={(el) => { texts.current[i] = el; }} rotation-x={-Math.PI / 2 + (tall ? 0.5 : 0.9)} material={labels[i]!}><planeGeometry args={tall ? [1, 0.25] : [1.12, 0.28]} /></mesh>
          <group ref={(el) => { cards.current[i] = el; }}><mesh geometry={box} material={sets[i]!.all} /></group>
        </group>
      ))}
    </>
  );
}

export default function Hero3d({ progress, top, area, onReady, onFail }: { progress: RefObject<number>; top: RefObject<number>; area: RefObject<HTMLElement>; onReady: () => void; onFail: () => void }) {
  const [fonts, setFonts] = useState(false), [visible, setVisible] = useState(true);
  useEffect(() => { let live = true; void document.fonts.load('700 54px "Schibsted Grotesk Variable"').catch(() => undefined).then(() => { if (live) setFonts(true); }); return () => { live = false; }; }, []);
  useEffect(() => { const o = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting)); o.observe(area.current); return () => o.disconnect(); }, [area]);
  if (!fonts) return null;
  return (
    <Canvas flat dpr={[1, 1.75]} frameloop={visible ? 'demand' : 'never'} performance={{ min: 0.7 }} camera={{ fov: 34, near: 0.1, far: 60 }} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }} style={{ pointerEvents: 'none' }}
      onCreated={({ gl }) => { gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail(); }); }}>
      <Scene progress={progress} top={top} onReady={onReady} /><AdaptiveDpr />
    </Canvas>
  );
}
