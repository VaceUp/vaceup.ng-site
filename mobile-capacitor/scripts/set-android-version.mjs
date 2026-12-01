import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');
const packageJson = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'));
const gradlePath = resolve(projectRoot, 'android', 'app', 'build.gradle');
const source = await readFile(gradlePath, 'utf8');
const withCode = source.replace(/versionCode\s+\d+/, 'versionCode 5');
const updated = withCode.replace(/versionName\s+"[^"]+"/, `versionName "${packageJson.version}"`);

if (!/versionCode\s+\d+/.test(source) || !/versionName\s+"[^"]+"/.test(source)) {
  throw new Error(`Could not find the Android version fields in ${gradlePath}`);
}

if (updated !== source) await writeFile(gradlePath, updated, 'utf8');
console.log(`Android version set to ${packageJson.version} (versionCode 5)`);
