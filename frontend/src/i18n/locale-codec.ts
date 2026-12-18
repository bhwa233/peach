/* 语言资源在构建时由 `frontend/scripts/locale-pack.ts` 压紧，这里同步还原成与 JSON 导入相同的对象。
 * 还原只在模块求值时做一次，不需要异步解码器；改动压缩格式时两边一起改。 */
const ALPHABET = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  .filter(ch => ch !== '"' && ch !== '\\').join('');
const LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i;

function decodePayload(text: string): Uint8Array {
  const bytes = new Uint8Array(Math.floor(text.length / 5) * 4);
  let at = 0;
  for (let i = 0; i < text.length; i += 5) {
    let value = 0;
    for (let j = 4; j >= 0; j--) {
      const digit = LOOKUP[text.charCodeAt(i + j)]!;
      if (digit < 0) throw new Error('corrupt locale payload');
      value = value * 92 + digit;
    }
    bytes[at++] = value >>> 24; bytes[at++] = value >>> 16 & 255;
    bytes[at++] = value >>> 8 & 255; bytes[at++] = value & 255;
  }
  return bytes;
}

/** 还原一份语言资源对象。 */
export function unpackLocale(text: string): unknown {
  const bytes = decodePayload(text);
  const size = (bytes[0]! << 24) >>> 0 | bytes[1]! << 16 | bytes[2]! << 8 | bytes[3]!;
  const out = new Uint8Array(size);
  let written = 0, bitPosition = 32;
  const read = (bits: number): number => {
    let value = 0;
    for (let i = 0; i < bits; i++) {
      value |= ((bytes[bitPosition >>> 3]! >>> (bitPosition & 7)) & 1) << i;
      bitPosition++;
    }
    return value;
  };
  while (written < size) {
    if (read(1) === 0) {
      out[written++] = read(8);
    } else {
      const length = read(4) + 3;
      const distance = read(1) === 0 ? read(8) + 1 : read(1) === 0 ? read(12) + 1 : read(16) + 1;
      const from = written - distance;
      for (let i = 0; i < length; i++) out[written++] = out[from + i]!;
    }
  }
  return JSON.parse(new TextDecoder().decode(out));
}

type LocaleTree = { [key: string]: unknown };
const MISSING = Symbol('missing');
const isTree = (value: unknown): value is LocaleTree =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** ? `mergeLocaleTrees` ? `[??, ??]` ???????????????????????? */
export function unpackLocaleBundle(text: string, languages: readonly string[]): Record<string, Record<string, unknown>> {
  const split = (node: unknown): unknown[] => {
    if (Array.isArray(node)) return node.map(value => value == null ? MISSING : value);
    if (!isTree(node)) return languages.map(() => MISSING);
    const outputs = languages.map(() => ({} as LocaleTree));
    for (const [key, value] of Object.entries(node)) {
      const parts = split(value);
      for (let i = 0; i < languages.length; i++) {
        const part = parts[i];
        if (part !== MISSING && part !== undefined) outputs[i]![key] = part;
      }
    }
    return outputs;
  };
  const parts = split(unpackLocale(text));
  return Object.fromEntries(languages.map((language, index) => [language, (parts[index] ?? {}) as Record<string, unknown>])) as Record<string, Record<string, unknown>>;
}
