/** The six cards in the hero. Drawn in a 108 by 144 box, so the 3D scene and the still version share one drawing. */
export interface Cover { name: string; color: string; ink: string; lines: string[]; fills: string[]; glyph?: string }
const INK = '#14121f';
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
export const COVERS: Cover[] = [
  { name: 'Biology', color: '#2fc274', ink: INK, lines: ['M54 46C80 42 99 58 96 86C94 113 76 130 52 128C27 127 11 110 13 85C15 62 31 49 54 46Z', ring(46, 84, 17), 'M70 62c8-3 15 3 13 10s-12 7-15 1 0-10 2-11ZM68 104c5-6 14-6 17-1s-3 12-10 11-10-6-7-10Z', 'M29 108c4 5 9 8 15 9'], fills: [ring(50, 80, 7), ring(29, 66, 3), ring(62, 118, 3), ring(86, 88, 3)] },
  { name: 'Chemistry', color: '#ff6b3d', ink: INK, lines: ['M54 58L78 72V100L54 114L30 100V72Z', 'M54 66L71 76M71 96L54 106M37 96V76', 'M78 72L92 62M54 114V130M30 72L16 62'], fills: [ring(93, 61, 7), ring(54, 130, 7), ring(15, 61, 7)] },
  { name: 'Spanish', color: '#ff93cb', ink: INK, lines: [], fills: [], glyph: 'ñ' },
  { name: 'Physics', color: '#a653ff', ink: INK, lines: ['M54 46C64 46 71 64 71 87S64 128 54 128S37 110 37 87S44 46 54 46Z', 'M18.500 66.500C23.500 58 42.600 60.800 62.500 72.300S94.500 99 89.500 107.500S65.400 113.200 45.500 101.700S13.500 75 18.500 66.500Z', 'M89.500 66.500C94.500 75 82.400 90.200 62.500 101.700S23.500 116 18.500 107.500S25.600 83.800 45.500 72.300S84.500 58 89.500 66.500Z'], fills: [ring(54, 87, 7), ring(71, 87, 4.5), ring(22, 62, 4.5), ring(24, 112, 4.5)] },
  { name: 'History', color: '#7cc4ff', ink: INK, lines: ['M14 66L54 44L94 66Z', 'M26 74V112M42 74V112M66 74V112M82 74V112', 'M18 74H90M18 112H90M12 124H96'], fills: [ring(54, 58, 4)] },
  { name: 'Maths', color: '#3d4ee0', ink: '#ffffff', lines: ['M20 44V126H98', 'M24 54C32 134 70 134 90 48', 'M38 122L98 84'], fills: [ring(75.500, 98.500, 5)] },
];
