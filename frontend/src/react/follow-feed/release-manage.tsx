import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Input } from 'react-aria-components';
import { Button } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { apiGet, apiSend, errorMessage } from '../../api';
import { t } from '../../i18n';
import { Note } from '../components/note';
import type { ReleaseSummary } from './follow-feed';
import {
  centerLabel as label, controlClass, RELEASE_URL, stamp, type Center, type ReleaseKind, useReleaseCommand,
} from './release-center';

export function SyncDetails({ sync, manage, center }: { sync: ReleaseSummary; manage: boolean; center?: Center }) {
  const editor = useReleaseCommand();
  const [retry, setRetry] = useState('');
  const busy = sync.worker || !!sync.reason || ['paused', 'waiting', 'auth', 'running', 'unavailable', 'failed'].includes(sync.state);
  if (sync.state === 'disabled') return null;
  const phases = sync.phases || {};
  const retryErrors = () => editor.mutate({ action: 'retry_errors' }, {
    onSuccess: result => setRetry(label(result.deferred ? 'deferred' : result.busy ? 'busy' : 'retryStarted')),
  });
  return <>
    {!!sync.reason && <Note tone="warning">
      <span data-wait-reason={sync.reason}>{label('wait.' + sync.reason)} {label('until', { time: stamp(sync.resume_at) })}</span>
      {' '}{label(sync.interval && ['waiting', 'unavailable'].includes(sync.state) ? 'autoContinue' : 'saved')}
    </Note>}
    {!!sync.remaining && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary" data-phase-counts="">
      <span>{phases['0'] ? label('listsLeft', { count: phases['0'] }) : label('listsDone')}</span>
      <span>{label('soloLeft', { count: phases['3'] || 0 })}</span><span>{label('ltxLeft', { count: phases['4'] || 0 })}</span>
      <span>{label('used', { used: sync.used, limit: sync.daily_limit })}</span>
    </div>}
    {manage && <div className="flex flex-col gap-3 rounded-xl border border-separator-border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="text-sm">{label('pacing')}</strong>
        <span className="text-xs text-text-secondary">{label('used', { used: sync.used, limit: sync.daily_limit })}</span>
        <div className="flex-1" />
        {(['daily', 'batch'] as const).map(key => <label key={key} className="flex items-center gap-2 text-sm">
          {label(key)}
          <select disabled={editor.isPending} value={key === 'daily' ? sync.daily_limit : sync.batch_limit} className={controlClass}
            onChange={e => editor.mutate({ action: 'limits', daily: sync.daily_limit, batch: sync.batch_limit, [key]: Number(e.target.value) })}>
            {(key === 'daily' ? [48, 96, 144] : [6, 12, 24]).map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>)}
      </div>
      <p className="text-xs text-text-secondary">{label('pacingHint')}</p>
      {sync.interval > 0 && !sync.remaining && sync.next_check > 0 && <p className="text-xs text-text-secondary">
        {label('nextCheck', { time: stamp(sync.next_check) })}
      </p>}
      {center && <div className="flex flex-wrap items-center gap-3 border-t border-separator-border pt-3 text-sm">
        <strong>{label('reminders')}</strong>
        {(Object.keys(center.preferences) as ReleaseKind[]).map(kind =>
          <Checkbox key={kind} isSelected={center.preferences[kind]} isDisabled={editor.isPending}
            onChange={enabled => editor.mutate({ action: 'preferences', kind, enabled })}>{label('notify.' + kind)}</Checkbox>)}
      </div>}
      {!!sync.errors && <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
        <Button variant="secondary" size="small" disabled={editor.isPending || busy} onClick={retryErrors}>{label('retryErrors')}</Button>
        {busy ? label('queueFirst') : retry}
      </div>}
      {editor.error && <Note tone="error">{errorMessage(editor.error)}</Note>}
    </div>}
  </>;
}

type Suggestions = {
  names: string[]; actor: string; local_count: number; fetched: number; deferred?: boolean;
  candidates: { id: string; names: string[]; record: string; linked: boolean; exact: boolean; overlap: string[]; other: string[]; inspected: boolean }[];
};

export function ActorPicker({ id, name, locked, blocked, close }: {
  id: number; name: string; locked: boolean; blocked: boolean; close(): void;
}) {
  const query = useQuery({
    queryKey: ['release-feed', 'matches', id],
    queryFn: ({ signal }) => apiGet<Suggestions>(RELEASE_URL + '?matches=' + id, signal),
  });
  const lookup = useMutation({
    mutationFn: (body: { actor?: string; query?: string }) =>
      apiSend<Suggestions>(RELEASE_URL, { action: 'suggest', person: id, ...body }),
  });
  const bind = useReleaseCommand();
  const [term, setTerm] = useState(name);
  const [actor, setActor] = useState('');
  const data = lookup.data || query.data;
  const error = lookup.error || query.error || bind.error;
  const selected = data?.candidates.find(c => c.id === actor);
  const disabled = locked || lookup.isPending || bind.isPending;
  const canSearch = !blocked && !disabled;
  return <div data-actor-picker="" className="flex w-full min-w-0 flex-col gap-3 rounded-lg bg-background-secondary-default p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <strong>{name}</strong>
      <span className="text-xs text-text-secondary">{label('localCount', { count: data?.local_count || 0 })}</span>
      {data?.names.filter(n => n !== name).map(n => <Button key={n} variant="ghost" size="small" onClick={() => setTerm(n)}>{n}</Button>)}
    </div>
    <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); if (canSearch) lookup.mutate({ query: term }) }}>
      <Input className={controlClass} aria-label={label('artistSearch')} value={term} maxLength={100} onChange={e => setTerm(e.target.value)} />
      <Button type="submit" variant="secondary" size="small" disabled={!canSearch || !term.trim()}>{label('artistSearch')}</Button>
      {(blocked || lookup.data?.deferred) && <span className="text-xs text-text-secondary">{label('localEvidence')}</span>}
    </form>
    {data?.candidates.map(c => <div key={c.id} data-candidate={c.id} className="flex flex-wrap items-center gap-2 border-t border-separator-border pt-2">
      <div className="min-w-0 flex-1">
        <p>{c.names.join(' · ')} <span className="text-xs text-text-secondary">{c.record} · {c.id}</span></p>
        <p className="text-xs text-text-secondary">{[c.linked && label('linked'), c.exact && label('exact'),
          c.inspected && (c.overlap.length ? label('overlap', { codes: c.overlap.join(' · ') }) : label('noOverlap'))].filter(Boolean).join(' · ')}</p>
        {!!c.other.length && <p className="text-xs text-status-yellow-text">{label('other', { names: c.other.join(' · ') })}</p>}
      </div>
      <a className="text-xs text-accent-500 underline" href={'https://javdb.com/actors/' + encodeURIComponent(c.id)} target="_blank" rel="noreferrer">JavDB</a>
      <Button size="small" variant="ghost" disabled={!canSearch} onClick={() => lookup.mutate({ actor: c.id })}>{label('inspect')}</Button>
      <Button size="small" variant={actor === c.id ? 'primary' : 'secondary'} onClick={() => setActor(c.id)}>{label('useCandidate')}</Button>
    </div>)}
    {query.isPending || lookup.isPending ? <span role="status">{t('shell:spinner.loading')}</span> : null}
    {error && <Note tone="error">{errorMessage(error)}</Note>}
    <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
      event.preventDefault();
      if (!disabled && actor && actor !== data?.actor) bind.mutate({ action: 'bind', person: id, actor }, { onSuccess: close });
    }}>
      <Input className={controlClass} aria-label={t('catalog:releases.bind')} placeholder={t('catalog:releases.bind')} required pattern="[A-Za-z0-9]+" maxLength={64}
        value={actor} onChange={e => setActor(e.target.value.trim())} />
      <Button type="submit" size="small" disabled={disabled || !actor || actor === data?.actor}>{label('confirmBind')}</Button>
      <Button type="button" size="small" variant="ghost" onClick={close}>{label('cancel')}</Button>
    </form>
    <span className="text-xs text-text-secondary">{selected ? label('confirmWho', { name, actor: selected.names.join(' · ') || selected.id }) : label('bindHint')}</span>
  </div>;
}
