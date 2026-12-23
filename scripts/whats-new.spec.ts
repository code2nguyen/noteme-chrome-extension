import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stampNews } from './whats-new';

const root = resolve(import.meta.dirname, '..');

describe('the version of the new features', () => {
  it('is given to the unreleased ones, and to no other', () => {
    const source = `  { id: 'b', version: 'next' },\n  { id: 'a', version: '3.1.0' },\n`;
    expect(stampNews(source, '3.2.0')).toBe(`  { id: 'b', version: '3.2.0' },\n  { id: 'a', version: '3.1.0' },\n`);
  });

  it('leaves the rest of the real file as it is', () => {
    const source = readFileSync(resolve(root, 'src/app/whats-new/news.ts'), 'utf8');
    const lines = source.split('\n');
    const changed = stampNews(source, '9.9.9')
      .split('\n')
      .filter((line, index) => line !== lines[index]);
    expect(changed).toHaveLength((source.match(/^ {2}\{ id: '[\w-]+', version: 'next' \},$/gm) ?? []).length);
    expect(changed.every((line) => line.endsWith(`version: '9.9.9' },`))).toBe(true);
  });

  it('is written by `npm version`, in the commit of the release', () => {
    const { scripts } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
    expect(scripts.version).toContain('node scripts/whats-new.ts');
    expect(scripts.version).toMatch(/git add .*src\/app\/whats-new\/news\.ts/);
  });
});
