import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');
const source = resolve(projectRoot, '..', 'frontend', 'out');
const destination = resolve(projectRoot, 'www');

try {
  await readFile(resolve(source, 'index.html'));
} catch {
  throw new Error('frontend/out/index.html is missing. Run the frontend build before preparing the mobile bundle.');
}

await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true });

const indexPath = resolve(destination, 'index.html');
const index = await readFile(indexPath, 'utf8');
const mobileEntry = `<meta data-vaceup-mobile-entry http-equiv="refresh" content="0;url=/login/?mobile=1" />
<script data-vaceup-mobile-entry>
(() => {
  try { window.localStorage.setItem('vaceup:mobile-portal', '1'); } catch {}
  if (window.location.pathname === '/' || window.location.pathname === '/index.html') {
    window.location.replace('/login/?mobile=1');
  }
})();
</script>`;

await writeFile(indexPath, index.replace('</head>', `${mobileEntry}\n</head>`), 'utf8');
console.log(`Prepared static web bundle at ${destination}`);
