import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeLocaleTrees, packLocale } from '../scripts/locale-pack.ts';
import { unpackLocale, unpackLocaleBundle } from '../src/i18n/locale-codec.ts';

type Tree = { [key: string]: unknown };
const root = resolve(__dirname, '../../resources/locales');
const languages = ['zh-CN', 'en'] as const;
const load = (language: string): Record<string, Tree> => Object.fromEntries(
  readdirSync(join(root, language)).filter(name => name.endsWith('.json') && name !== 'cli.json').map(name => [
    name.slice(0, -5),
    JSON.parse(readFileSync(join(root, language, name), 'utf8')) as Tree,
  ]));

describe('语言资源打包', () => {
  it('单份资源压紧后原样还原', () => {
    for (const namespace of Object.keys(load('zh-CN'))) {
      const source = load('zh-CN')[namespace]!;
      expect(unpackLocale(packLocale(JSON.stringify(source)))).toEqual(source);
    }
  });

  it('中英按同一棵树合并压缩后拆回两份资源', () => {
    const trees = Object.fromEntries(languages.map(language => [language, load(language)])) as Record<string, Record<string, Tree>>;
    const merged: Record<string, unknown> = {};
    for (const namespace of Object.keys(trees['zh-CN']!)) {
      merged[namespace] = mergeLocaleTrees(trees['zh-CN']![namespace], trees.en![namespace]);
    }
    expect(unpackLocaleBundle(packLocale(JSON.stringify(merged)), languages)).toEqual(trees);
  });
});
