import { rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

/** One self-contained file per Lambda. CDK uploads this folder as it is. */
await rm('dist', { recursive: true, force: true });
const r = await build({
  entryPoints: ['src/jobs.ts', 'src/dispatcher.ts', 'src/ses-events.ts'], outdir: 'dist', outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', target: 'node22', format: 'esm', minify: true, metafile: true, logLevel: 'warning',
  // Some dependencies are CommonJS and call require().
  banner: { js: "import{createRequire as __cr}from'node:module';import{fileURLToPath as __fu}from'node:url';import{dirname as __dn}from'node:path';const require=__cr(import.meta.url),__filename=__fu(import.meta.url),__dirname=__dn(__filename);" },
});
await writeFile('dist/package.json', '{"type":"module"}');
for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(f, `${(o.bytes / 1e6).toFixed(1)} MB`);
