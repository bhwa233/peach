export const groups = {
  activity: ['unread', 'magnets', 'subtitles', 'newLtx', 'matches'],
  work: ['s', 'shared', 'released', 'upcoming'],
  resource: ['d', 'l', 'c', 'noMagnet'],
  library: ['unowned', 'owned', 'downloading', 'upgrade'],
} as const;
export type Filter = (typeof groups)[keyof typeof groups][number];
const keys: Filter[] = Object.values(groups).flat();
const conflicts: [Filter, Filter][] = [
  ['s', 'shared'], ['released', 'upcoming'], ['owned', 'unowned'], ['upgrade', 'unowned'],
  ['noMagnet', 'd'], ['noMagnet', 'l'], ['noMagnet', 'c'],
  ['noMagnet', 'magnets'], ['noMagnet', 'subtitles'], ['noMagnet', 'newLtx'],
];

function combine(current: Filter[], key: Filter) {
  return [...current.filter(other => other !== key &&
    !conflicts.some(pair => pair.includes(key) && pair.includes(other))), key];
}

export function parseFilters(value: string) {
  return value.split(',').filter((id): id is Filter => keys.some(k => k === id)).reduce<Filter[]>(combine, []);
}

export function toggleFilter(current: Filter[], key: Filter) {
  return current.includes(key) ? current.filter(k => k !== key) : combine(current, key);
}

// Count the result of adding each condition, replacing only its incompatible peers.
export function filterReleases<T>(items: T[], active: Filter[], flags: (row: T) => Record<Filter, boolean>,
  inRange: (row: T) => boolean) {
  const counts = {} as Record<Filter, number>;
  const options = keys.map(key => {
    counts[key] = 0;
    return { key, required: combine(active, key) };
  });
  const filtered = items.filter(row => {
    const values = flags(row);
    if (inRange(row)) {
      for (const { key, required } of options) {
        if (required.every(k => values[k])) counts[key]++;
      }
    }
    return active.every(k => values[k]);
  });
  return { filtered, counts };
}
