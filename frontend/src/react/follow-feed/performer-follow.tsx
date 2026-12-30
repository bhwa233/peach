import { useUrlFilter } from '../use-url-filter';
import { useQuery } from '@tanstack/react-query';
import { RiHeartLine } from '@remixicon/react';
import { useState } from 'react';
import { Button } from '@/components/base/buttons/button';
import { apiGet } from '../../api';
import { t } from '../../i18n';
import { showToast } from '../toaster';
import { RELEASE_URL, controlClass, useReleaseCommand } from './release-center';
import type { WorkContextOperation } from '../components/work-context-menu';

type Choice = 'always' | 'ignore' | 'auto';
type Person = { id: number; name: string; aliases: string[]; choice: Choice; active: number; paused: number;
  total: number; solo: number; shared: number; latest: string };
type Rule = { enabled: boolean; minimum: number; mode: string };
type Roster = { rule?: Rule; people: Person[] };
export type Cast = { asset?: number; code?: string; person?: number; names?: string[] };
const label = (key: string, args: Record<string, string | number> = {}) => t('catalog:performerFollow.' + key, args);
const choices: Choice[] = ['always', 'ignore', 'auto'];

function useRoster(cast?: Cast, enabled = true) {
  const params = new URLSearchParams({ roster: cast ? 'cast' : '1' });
  if (cast?.names?.length) params.set('names', cast.names.join('\n'));
  if (cast?.asset) params.set('asset', String(cast.asset));
  if (cast?.person) params.set('person', String(cast.person));
  if (cast?.code) params.set('code', cast.code);
  return useQuery({ queryKey: ['release-feed', 'roster', String(params)], enabled,
    queryFn: ({ signal }) => apiGet<Roster>(RELEASE_URL + '?' + params, signal) });
}

function useChoices() {
  const command = useReleaseCommand();
  const save = async (people: Person[], choice: Choice) => {
    const apply = (changes: { id: number; choice: Choice }[]) => command.mutateAsync({ action: 'roster_choice', changes });
    try {
      await apply(people.map(({ id }) => ({ id, choice })));
      showToast('performer-follow', { html: label('saved'), alert: false, timeout: 8000,
        action: { label: label('undo'), run: () => { void apply(people.map(({ id, choice }) => ({ id, choice }))).catch(failed) } } });
    } catch { failed() }
  };
  return { save, busy: command.isPending };
}

function failed() {
  showToast('performer-follow', { html: label('failed'), alert: true, timeout: 5000, action: null });
}

export function useFollowOperations(cast?: Cast): WorkContextOperation[] {
  const roster = useRoster(cast, !!cast);
  const { save } = useChoices();
  if (!cast) return [];
  const matches = roster.data?.people ?? [];
  if (!matches.length) return [{ id: 'cast-empty', icon: RiHeartLine, disabled: true,
    label: label(roster.isPending ? 'loading' : roster.isError ? 'failed' : 'empty'), run: () => {} }];
  return matches.map(p => ({ id: 'cast-' + p.id, icon: RiHeartLine,
    label: label(p.active ? 'unfollow' : 'follow', { name: p.name }) + ' · ' + label(p.choice),
    run: () => save([p], p.active ? 'ignore' : 'always') }));
}

export function PerformerFollow({ person }: { person: number }) {
  const p = useRoster({ person }, !!person).data?.people[0];
  const { busy, save } = useChoices();
  return p ? <Button size="small" variant="secondary" disabled={busy} onClick={() => void save([p], p.active ? 'ignore' : 'always')}>
    {label(p.active ? 'cancel' : 'always')}</Button> : null;
}

function qualifies(p: Person, rule: Rule) {
  return p.choice === 'always' || (p.choice === 'auto' && rule.enabled &&
    (rule.mode === 'solo' ? p.solo : p.total) >= rule.minimum && (rule.mode !== 'one' || p.solo > 0));
}

export function RosterRules({ manage = false }: { manage?: boolean }) {
  const { data, error } = useRoster();
  const [draft, setDraft] = useState<Rule>();
  const command = useReleaseCommand();
  const rule = draft ?? data?.rule;
  if (error) return <p>{error.message}</p>;
  if (!rule || !data) return null;
  const valid = Number.isSafeInteger(rule.minimum) && rule.minimum > 0;
  return <section className="flex flex-col gap-3 py-3 text-sm text-text-primary">
    <div className="flex flex-wrap items-center gap-3">
      <label><input type="checkbox" checked={rule.enabled} onChange={e => setDraft({ ...rule, enabled: e.target.checked })} /> {label('title')}</label>
      <label>{label('minimum')} <input className={controlClass + ' w-24'} type="number" min="1" step="1" value={rule.minimum || ''}
        onChange={e => setDraft({ ...rule, minimum: Number(e.target.value) })} /></label>
      <select className={controlClass} aria-label={label('mode')} value={rule.mode} onChange={e => setDraft({ ...rule, mode: e.target.value })}>
        {['one', 'all', 'solo'].map(key => <option key={key} value={key}>{label(key)}</option>)}
      </select>
      <Button size="small" variant="secondary" disabled={!draft || !valid || command.isPending}
        onClick={() => command.mutate({ action: 'roster_rule', ...rule }, { onSuccess: () => setDraft(undefined) })}>{label('save')}</Button>
      {!manage && <a href="/follow?tab=manage">{label('manage')}</a>}
    </div>
    <p className="text-text-secondary">{label('hint')}</p>
    {draft && <p>{valid ? label('preview', { count: data.people.filter(p => qualifies(p, rule)).length }) : label('invalid')}</p>}
    {command.error && <p role="alert">{command.error.message}</p>}
    {manage && <RosterList people={data.people} />}
  </section>;
}

function RosterList({ people }: { people: Person[] }) {
  const [search, setSearch] = useUrlFilter<string>('rosterQuery', '');
  const [filter, setFilter] = useUrlFilter<string>('rosterFilter', 'any');
  const [sort, setSort] = useUrlFilter<string>('rosterSort', 'total');
  const [limit, setLimit] = useState(50);
  const [selected, setSelected] = useState<number[]>([]);
  const { save, busy } = useChoices();
  const rows = people.filter(p => [p.name, ...p.aliases].some(n => n.toLowerCase().includes(search.trim().toLowerCase())) &&
    (filter === 'any' || filter === p.choice || (filter === 'active' && p.active) ||
      (filter === 'shared' && p.total && p.shared === p.total)));
  if (sort === 'latest') rows.sort((a,b) => b.latest.localeCompare(a.latest));
  if (sort === 'name') rows.sort((a,b) => a.name.localeCompare(b.name));
  const visible = rows.slice(0, limit);
  const picked = visible.filter(p => selected.includes(p.id));
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" className={controlClass} placeholder={label('search')} aria-label={label('search')} value={search}
        onChange={e => { setSearch(e.target.value); setSelected([]); setLimit(50) }} />
      <select className={controlClass} aria-label={label('filter')} value={filter} onChange={e => { setFilter(e.target.value); setSelected([]); setLimit(50) }}>
        {['any', 'active', ...choices, 'shared'].map(k => <option key={k} value={k}>{label(k)}</option>)}
      </select>
      <select className={controlClass} aria-label={label('sort')} value={sort} onChange={e => { setSort(e.target.value); setSelected([]) }}>
        {['total', 'latest', 'name'].map(k => <option key={k} value={k}>{label(k)}</option>)}
      </select>
      <label><input type="checkbox" checked={!!visible.length && picked.length === visible.length}
        onChange={e => setSelected(e.target.checked ? visible.map(p => p.id) : [])} /> {label('select')}</label>
      {picked.length > 0 && choices.map(c => <Button key={c} size="small" variant="secondary" disabled={busy}
        onClick={() => { void save(picked, c); setSelected([]) }}>{label(c)} ({picked.length})</Button>)}
    </div>
    <div className="max-h-96 overflow-y-auto">
      {visible.map(p => <div key={p.id} className="flex flex-wrap items-center gap-3 border-b border-separator-border py-2">
        <input type="checkbox" aria-label={p.name} checked={selected.includes(p.id)}
          onChange={e => setSelected(e.target.checked ? [...selected, p.id] : selected.filter(id => id !== p.id))} />
        <a href={'/performers/' + p.id} className="flex-1" title={p.aliases.join(' / ')}>{p.name}</a>
        <span className="text-text-secondary">{label('works', { total: p.total, solo: p.solo, shared: p.shared })}</span>
        <span>{label(p.active ? p.paused ? 'paused' : 'active' : 'inactive')}</span>
        <select className={controlClass} aria-label={p.name} disabled={busy} value={p.choice} onChange={e => void save([p], e.target.value as Choice)}>
          {choices.map(c => <option key={c} value={c}>{label(c)}</option>)}
        </select>
      </div>)}
      {!visible.length && <p>{label('empty')}</p>}
      {limit < rows.length && <Button size="small" variant="ghost" onClick={() => setLimit(limit + 50)}>{label('more')}</Button>}
    </div>
  </>;
}
