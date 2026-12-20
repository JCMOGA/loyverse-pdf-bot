/**
 * Mini App yig'uvchisi: webapp/src/main.ts → public/app.js (esbuild, IIFE, minify),
 * webapp/styles.css → public/styles.css, webapp/index.html → public/index.html
 * (fayl xeshlari bilan — brauzer/Telegram keshi eski versiyani ushlab qolmaydi).
 */
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public');
// Telegram iOS (WKWebView, iOS 15+) va Android WebView (Chrome 87+) uchun.
const target = ['es2020', 'safari15', 'chrome87'];

const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 12);

const js = await build({
  entryPoints: [join(root, 'webapp/src/main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target,
  write: false,
  legalComments: 'none',
  logLevel: 'warning',
  tsconfig: join(root, 'webapp/tsconfig.json'),
});
const jsCode = js.outputFiles[0].contents;

const css = await transform(await readFile(join(root, 'webapp/styles.css'), 'utf8'), {
  loader: 'css',
  minify: true,
  target,
  logLevel: 'warning',
});

const html = (await readFile(join(root, 'webapp/index.html'), 'utf8'))
  .replace('__JS_HASH__', hash(jsCode))
  .replace('__CSS_HASH__', hash(css.code));

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await Promise.all([
  writeFile(join(outDir, 'app.js'), jsCode),
  writeFile(join(outDir, 'styles.css'), css.code),
  writeFile(join(outDir, 'index.html'), html),
]);

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(
  `webapp → public/: app.js ${kb(jsCode.byteLength)}, styles.css ${kb(Buffer.byteLength(css.code))}, index.html ${kb(Buffer.byteLength(html))}`,
);
