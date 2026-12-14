// npm's postinstall: brings the c2n skill, its agent instructions and MCP settings up to date (`c2n-skill install`,
// from the @c2n/skill dev dependency), then formats the files it writes as Prettier would, so an install leaves the
// tree as it was. Only those files: the rest of the project is the developers'.
//
// An install without dev dependencies (`npm ci --omit=dev`) has no @c2n/skill: there is nothing to write, and the
// install goes on. Nothing is ever fetched from the registry.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Release jobs version the checked-in files. Regenerating agent guidance during npm ci dirties the checkout and
// makes `npm version` refuse to run, so the release workflow uses the reviewed copies already in Git.
if (process.env['C2N_SKIP_SKILL_INSTALL'] === '1') {
  console.log('c2n-skill: using the checked-in agent guidance for this release.');
  process.exit(0);
}

const root = resolve(import.meta.dirname, '..');
const bin = (name: string) =>
  resolve(root, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);

if (!existsSync(bin('c2n-skill'))) {
  console.log('c2n-skill: @c2n/skill is not installed (dev dependencies omitted), skipped.');
  process.exit(0);
}

// Windows runs a `.cmd` only through a shell, which reads the command line as one string: the path is quoted, so a
// project folder with a space in its name still works. The arguments are this script's own, with no spaces.
const windows = process.platform === 'win32';
const run = (name: string, args: string[]) =>
  execFileSync(windows ? `"${bin(name)}"` : bin(name), args, { cwd: root, stdio: 'inherit', shell: windows });

run('c2n-skill', ['install']);

/** What `c2n-skill install` writes: its managed blocks, MCP settings and the skill folders of each agent. */
const written = [
  'CLAUDE.md',
  'AGENTS.md',
  '.mcp.json',
  '.agents/mcp_config.json',
  '.github/copilot-instructions.md',
  ...['.agents', '.claude', '.github'].flatMap((agent) =>
    ['c2n-components', 'c2n-upgrade'].map((skill) => `${agent}/skills/${skill}`),
  ),
].filter((path) => existsSync(resolve(root, path)));

if (written.length > 0 && existsSync(bin('prettier'))) {
  run('prettier', ['--write', '--log-level', 'warn', ...written]);
}
