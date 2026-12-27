import { defineConfig } from 'tsup';
export default defineConfig({ entry: ['src/index.ts', 'src/jobs.ts'], format: ['esm'], dts: true, clean: !process.argv.includes('--watch'), target: 'node22', platform: 'node', splitting: true });
