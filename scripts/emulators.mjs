// Runs the Firebase emulators. `node scripts/emulators.mjs test` runs the online tests too.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';

const env = { ...process.env };
// Java on Windows can't create its internal socket under a user folder with non-Latin
// characters ("Unable to establish loopback connection"), so point it somewhere plain.
if (process.platform === 'win32' && /[^\x20-\x7e]/.test(homedir())) {
  const folder = `${process.env.PUBLIC ?? 'C:\\Users\\Public'}\\ilegal-javatmp`;
  mkdirSync(folder, { recursive: true });
  env.JAVA_TOOL_OPTIONS = `${env.JAVA_TOOL_OPTIONS ?? ''} -Djdk.net.unixdomain.tmpdir=${folder}`.trim();
}

const base = '--only database,auth --project demo-ilegal';
const command =
  process.argv[2] === 'test'
    ? `firebase emulators:exec ${base} "vitest run -c vitest.rules.config.ts"`
    : `firebase emulators:start ${base}`;

process.exit(spawnSync(command, { stdio: 'inherit', shell: true, env }).status ?? 1);
