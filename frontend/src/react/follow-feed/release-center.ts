import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiSend } from '../../api';
import { t } from '../../i18n';

export const RELEASE_URL = '/api/follow/releases';
export const centerLabel = (key: string, args: Record<string, number | string> = {}) => t('catalog:releaseCenter.' + key, args);
export const controlClass = 'min-w-0 rounded-lg border border-separator-border bg-background-primary-default px-2.5 py-1.5 text-sm text-text-primary focus:border-accent-500';
export const releaseTabs = ['releases', 'calendar', 'subscriptions', 'upgrades', 'posts', 'manage'] as const;
export type ReleaseTab = typeof releaseTabs[number];
export type ReleaseKind = 'release' | 'subscription' | 'upgrade' | 'ingested' | 'attention';
export type Criteria = {
  release: boolean; magnet: boolean; cn: boolean; ltx: boolean;
  height: number; minimum: number; maximum: number;
};
export type Evidence = {
  uc?: boolean; fps?: number; token?: string;
  name?: string; id?: number; height?: number; size?: number; cn?: boolean; ltx?: boolean;
  magnet?: boolean; catalog?: boolean; release?: boolean;
};
export type Subscription = {
  key: string; code: string; day: string; title: string; want_id: number | null; checked: number;
  state: 'upcoming' | 'waiting' | 'matched' | 'acquired'; owned: boolean;
  criteria: Criteria; evidence: Evidence | null;
};
export type Choice = { candidate: Evidence; risks: string[]; reasons: string[] };
export type Upgrade = Choice & { key: string; code: string; title: string; local: Evidence; alternatives: Choice[] };
export type VersionOptions = { order: string[]; height: number; policy: string; fps: boolean };
export type Replacement = { id: number; code: string; state: string; progress: number; updated: number;
  candidate: Evidence; local?: Evidence; policy: string; error?: string; asset?: number; trashed?: boolean };
export type Alert = {
  id?: number; key: string; code: string; at: number; kind: ReleaseKind;
  value: { asset?: number; reason?: string; errors?: number; until?: number; events?: string[] };
};
export type Center = {
  today: string;
  subscriptions: Subscription[];
  upgrades: Upgrade[];
  versions: VersionOptions;
  ignored: { key: string; rule: string }[];
  replacements: Replacement[];
  ingested: number[];
  notices: Alert[][];
  preferences: Record<ReleaseKind, boolean>;
  overview: { total: number; unread: number; magnets: number; subtitles: number; week: number };
};
export const centerKey = ['release-feed', 'center'] as const;

export function useReleaseCenter(poll = false, background = false) {
  return useQuery({
    queryKey: centerKey, staleTime: 15_000, refetchInterval: poll ? 60_000 : false, refetchIntervalInBackground: background,
    queryFn: ({ signal }) => apiGet<Center>(RELEASE_URL + '?center=1', signal),
  });
}

export type CenterResult = { ok?: boolean; deferred?: boolean; busy?: boolean; idle?: boolean; outcome?: string };
export function useReleaseCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => apiSend<CenterResult>(RELEASE_URL, body),
    onSuccess: async (_, body) => {
      if (body.action === 'subscribe') void client.invalidateQueries({ queryKey: ['wants'] });
      await client.invalidateQueries({ queryKey: ['release-feed'] });
    },
  });
}

export function alertPath(group: Alert[]) {
  const match = (kind: ReleaseKind) => group.find(r => r.kind === kind);
  const asset = match('ingested')?.value.asset;
  if (asset) return '/assets/' + asset;
  if (match('attention')) return '/follow?tab=manage';
  if (match('subscription')) return '/follow?tab=subscriptions';
  if (match('upgrade')) return '/follow?tab=upgrades';
  return '/works/' + encodeURIComponent(group[0].code);
}

export const alertId = (group: Alert[]) =>
  'release:' + group.map(r => [r.key, r.kind, r.at].join(':')).join('|');
export const alertRefs = (group: Alert[]) => group.map(({ id, key, kind, at }) => ({ id, key, kind, at }));
export const stamp = (seconds: number) => new Date(seconds * 1000).toLocaleString();
export const dateKey = (day: Date) => day.toISOString().slice(0, 10);
export const asDate = (day: string) => new Date(day + 'T00:00:00Z');
export const offsetDay = (day: string, offset: number) => dateKey(new Date(asDate(day).getTime() + offset * 86400000));
