/* 构建时把 zh-CN 与 en 的语言 JSON 压成可同步还原的模块；测试与开发保持原 JSON 导入。 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { mergeLocaleTrees, packLocale } from './locale-pack.ts';

const LOCALE_IMPORT = /^import\s+(\w+)\s+from\s+'\.\.\/\.\.\/\.\.\/resources\/locales\/([^/']+)\/([^/']+)\.json'\s+with\s+\{\s*type:\s*'json'\s*\};$/gm;

export function localeBundle(): Plugin {
  return {
    name: 'peach-locale-bundle',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]src[\\/]i18n[\\/]index\.ts$/.test(id) || !code.includes('resources/locales/')) return null;
      const imports: Array<{ name: string; language: string; namespace: string }> = [];
      for (const match of code.matchAll(LOCALE_IMPORT)) {
        imports.push({ name: match[1]!, language: match[2]!, namespace: match[3]! });
      }
      if (!imports.length) return null;
      const root = resolve(dirname(id), '../../../resources/locales');
      const data: Record<string, Record<string, unknown>> = {};
      for (const entry of imports) {
        const namespaces = data[entry.language] ??= {};
        namespaces[entry.namespace] = JSON.parse(readFileSync(resolve(root, entry.language, `${entry.namespace}.json`), 'utf8'));
      }
      const languages = Object.keys(data);
      const merged: Record<string, unknown> = {};
      for (const namespace of new Set(imports.map(entry => entry.namespace))) {
        merged[namespace] = mergeLocaleTrees(data[languages[0]!]?.[namespace], data[languages[1]!]?.[namespace]);
      }
      const replacement = [
        "import { unpackLocaleBundle } from './locale-codec';",
        `const __peachLocales = unpackLocaleBundle(${JSON.stringify(packLocale(JSON.stringify(merged)))}, ${JSON.stringify(languages)}) as Record<string, Record<string, never>>;`,
        ...imports.map(entry => `const ${entry.name} = __peachLocales[${JSON.stringify(entry.language)}][${JSON.stringify(entry.namespace)}];`),
      ].join('\n');
      let inserted = false;
      const output = code.replace(LOCALE_IMPORT, () => {
        if (inserted) return '';
        inserted = true;
        return replacement;
      });
      return { code: output, map: null };
    },
  };
}
