/* 界面文字打包进主包时占三分之一以上；把每份资源压成小字典再在模块求值时还原，运行期对象与直接导入 JSON 完全一致。 */
const ALPHABET = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  .filter(ch => ch !== '"' && ch !== '\\').join('');

function encodePayload(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const chunk = ((bytes[i] ?? 0) << 24 | (bytes[i + 1] ?? 0) << 16 | (bytes[i + 2] ?? 0) << 8 | (bytes[i + 3] ?? 0)) >>> 0;
    let value = chunk;
    const digits = new Array<number>(5);
    for (let j = 0; j < 5; j++) { digits[j] = value % 92; value = Math.floor(value / 92); }
    for (let j = 0; j < 5; j++) parts.push(ALPHABET[digits[j]!]!);
  }
  return parts.join('');
}

/** 把一份语言 JSON 文本压成可嵌入 JavaScript 字符串的文本；解压看 `src/i18n/locale-codec.ts`。 */
export function packLocale(json: string): string {
  const raw = new TextEncoder().encode(json);
  const out: number[] = [];
  let bitBuffer = 0, bitCount = 0;
  const put = (value: number, bits: number) => {
    bitBuffer |= value << bitCount;
    bitCount += bits;
    while (bitCount >= 8) { out.push(bitBuffer & 255); bitBuffer >>>= 8; bitCount -= 8; }
  };
  const head = new Map<number, number>();
  const prev = new Int32Array(raw.length).fill(-1);
  let i = 0;
  while (i < raw.length) {
    let matchLength = 0, matchDistance = 0;
    if (i + 2 < raw.length) {
      const key = raw[i]! << 16 | raw[i + 1]! << 8 | raw[i + 2]!;
      let candidate = head.get(key) ?? -1;
      prev[i] = candidate;
      head.set(key, i);
      let chain = 0;
      while (candidate >= 0 && i - candidate <= 65535 && chain++ < 128) {
        let length = 0;
        const max = Math.min(18, raw.length - i);
        while (length < max && raw[candidate + length] === raw[i + length]) length++;
        if (length > matchLength) {
          matchLength = length; matchDistance = i - candidate;
          if (length === max) break;
        }
        candidate = prev[candidate] ?? -1;
      }
    }
    if (matchLength >= 3) {
      put(1, 1); put(matchLength - 3, 4);
      if (matchDistance <= 256) { put(0, 1); put(matchDistance - 1, 8); }
      else if (matchDistance <= 4096) { put(1, 1); put(0, 1); put(matchDistance - 1, 12); }
      else { put(1, 1); put(1, 1); put(matchDistance - 1, 16); }
      for (let k = 1; k < matchLength; k++) {
        const at = i + k;
        if (at + 2 < raw.length) {
          const key = raw[at]! << 16 | raw[at + 1]! << 8 | raw[at + 2]!;
          prev[at] = head.get(key) ?? -1;
          head.set(key, at);
        }
      }
      i += matchLength;
    } else {
      put(0, 1); put(raw[i]!, 8); i++;
    }
  }
  if (bitCount > 0) out.push(bitBuffer & 255);
  const payload = new Uint8Array(out.length + 4);
  payload[0] = raw.length >>> 24; payload[1] = raw.length >>> 16 & 255;
  payload[2] = raw.length >>> 8 & 255; payload[3] = raw.length & 255;
  payload.set(out, 4);
  return encodePayload(payload);
}

type LocaleTree = { [key: string]: unknown };
const isTree = (value: unknown): value is LocaleTree =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** ???????????????????????? `[??, ??]`?????????????????? */
export function mergeLocaleTrees(source: unknown, target: unknown): unknown {
  if (isTree(source) && isTree(target)) {
    const merged: LocaleTree = {};
    for (const key of new Set([...Object.keys(source), ...Object.keys(target)])) {
      merged[key] = key in source || key in target ? mergeLocaleTrees(source[key], target[key]) : null;
    }
    return merged;
  }
  return [source ?? null, target ?? null];
}
