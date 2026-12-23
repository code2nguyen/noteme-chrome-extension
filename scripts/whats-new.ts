// Gives the unreleased features of the "What's new" panel their version. Written as `version: 'next'` in
// src/app/whats-new/news.ts while they wait, they get package.json's version when it is raised.
//
//   node scripts/whats-new.ts    -> stamps the file (the npm `version` script, so `npm version minor` does it)

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The entries' source with `version` in place of every `'next'`. */
export function stampNews(source: string, version: string): string {
  return source.replace(/(\bversion: )'next'/g, `$1'${version}'`);
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..');
  const path = resolve(root, 'src/app/whats-new/news.ts');
  const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };
  const source = readFileSync(path, 'utf8');
  const stamped = stampNews(source, version);
  writeFileSync(path, stamped);
  console.log(
    stamped === source ? 'No new feature to tell about in this version' : `The new features are in ${version}`,
  );
}
