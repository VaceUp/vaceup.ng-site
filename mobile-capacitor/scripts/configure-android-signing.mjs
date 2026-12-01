import { access, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');
const gradlePath = resolve(projectRoot, 'android', 'app', 'build.gradle');
const keystorePath = process.env.VACEUP_KEYSTORE_PATH;
const storePassword = process.env.VACEUP_KEYSTORE_PASSWORD;
const keyAlias = process.env.VACEUP_KEY_ALIAS;
const keyPassword = process.env.VACEUP_KEY_PASSWORD;

if (!keystorePath || !storePassword || !keyAlias || !keyPassword) {
  throw new Error('Set VACEUP_KEYSTORE_PATH, VACEUP_KEYSTORE_PASSWORD, VACEUP_KEY_ALIAS and VACEUP_KEY_PASSWORD before signing.');
}

await access(keystorePath);
let gradle = await readFile(gradlePath, 'utf8');

const escapeGroovy = (value) => value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
const escapePath = (value) => escapeGroovy(value.replaceAll('\\', '/'));
const signingBlock = `    // VACEUP_RELEASE_SIGNING\n    signingConfigs {\n        release {\n            storeFile file("${escapePath(keystorePath)}")\n            storePassword "${escapeGroovy(storePassword)}"\n            keyAlias "${escapeGroovy(keyAlias)}"\n            keyPassword "${escapeGroovy(keyPassword)}"\n        }\n    }\n    // END_VACEUP_RELEASE_SIGNING`;

const existingBlock = /    \/\/ VACEUP_RELEASE_SIGNING[\s\S]*?    \/\/ END_VACEUP_RELEASE_SIGNING\r?\n?/;
if (existingBlock.test(gradle)) {
  gradle = gradle.replace(existingBlock, `${signingBlock}\n`);
} else {
  gradle = gradle.replace(/android \{\r?\n/, `android {\n${signingBlock}\n`);
}

if (!/signingConfig signingConfigs\.release/.test(gradle)) {
  gradle = gradle.replace(/(buildTypes \{\r?\n\s*release \{\r?\n)/, '$1            signingConfig signingConfigs.release\n');
}

await writeFile(gradlePath, gradle, 'utf8');
console.log('Configured the generated Android release build for signing.');
