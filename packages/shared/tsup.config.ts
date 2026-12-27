import { defineConfig } from 'tsup';
export default defineConfig({ entry: ['src/index.ts'], format: ['esm'], dts: true, clean: !process.argv.includes('--watch'), target: 'es2022', treeshake: true });
