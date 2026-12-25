import { describe, expect, it } from 'vitest';
import { formatBytes, formatEta, formatSpeed, formatSubFileIndex } from '../../src/react/xunlei/xunlei-api';
import { DEFAULT_SIDEBAR_ORDER, normalizeSidebarOrder } from '../../src/sidebar';
import { ROUTE_META } from '../../src/history/route-meta';

describe('xunlei helpers & route registration', () => {
  it('formats byte sizes, transfer speeds, ETAs, and sub_file_index cleanly', () => {
    expect(formatBytes(0)).toBe('--');
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(6_442_450_944)).toBe('6.00 GB');
    expect(formatSpeed(0)).toBe('0 B/s');
    expect(formatSpeed(25_794_969)).toBe('24.6 MB/s');
    expect(formatEta(null)).toBe('');
    expect(formatEta(45)).toBe('45s');
    expect(formatEta(135)).toBe('2m 15s');
    expect(formatEta(3665)).toBe('1h 1m');
    expect(formatSubFileIndex([0, 1, 3, 4, 7])).toBe('0-1,3-4,7');
    expect(formatSubFileIndex([0])).toBe('0');
    expect(formatSubFileIndex([])).toBe('');
  });

  it('registers /xunlei in ROUTE_META and DEFAULT_SIDEBAR_ORDER', () => {
    expect(DEFAULT_SIDEBAR_ORDER).toContain('xunlei');
    expect(normalizeSidebarOrder(['', 'xunlei', 'manage'])).toEqual(['', 'xunlei', 'manage']);
    expect(ROUTE_META['/xunlei']?.nav).toBe('xunlei');
  });
});
