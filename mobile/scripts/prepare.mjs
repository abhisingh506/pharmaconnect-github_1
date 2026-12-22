// The app is the web project plus src/. A copy is built, not the original, so both use this folder's single set of Angular packages.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../../web/', import.meta.url));
const to = fileURLToPath(new URL('../web/', import.meta.url));
if (!existsSync(from + 'src/app')) throw new Error('Keep the mobile folder next to the web folder: ../web/src was not found.');
rmSync(to, { recursive: true, force: true });
for (const dir of ['src', 'public']) if (existsSync(from + dir)) cpSync(from + dir, to + dir, { recursive: true });
cpSync(fileURLToPath(new URL('../src/environment.ts', import.meta.url)), to + 'src/environments/environment.ts');
