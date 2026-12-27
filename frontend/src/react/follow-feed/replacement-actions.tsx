import { useState } from 'react';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Button } from '@/components/base/buttons/button';
import { errorMessage } from '../../api';
import { t } from '../../i18n';
import { formatBytes } from '../xunlei/xunlei-api';
import { controlClass, stamp, useReleaseCenter, useReleaseCommand,
  type Center, type Evidence, type Upgrade, type VersionOptions } from './release-center';

export const word = (k: string) => t('catalog:replacement.' + k);
const active = ['submitting', 'downloading', 'checking', 'paused', 'uncertain', 'importing'];
const states = (center: Center, code: string) => center.replacements?.find(j => j.code === code && active.includes(j.state));
const tag = (k: string) => word(k === 'quality' ? 'lower' : k);
const selectStyle = controlClass + ' max-w-full text-sm';
export function edition(e: Evidence) {
  return [e.ltx && 'LTX', e.uc && 'UC', e.cn && word('cn'), !e.ltx && !e.uc && !e.cn && word('original'),
    e.height && (e.height >= 2160 ? '4K' : e.height + 'p'), e.fps && e.fps + ' FPS',
    e.size && formatBytes(e.size)].filter(Boolean).join(' · ');
}

type Command = ReturnType<typeof useReleaseCommand>;
type Report = (message: string) => void;
export function proposal(center: Center, code: string, upgrade?: Upgrade) {
  const job = states(center, code);
  if (job) return { label: word(job.state) + ' ' + job.progress + '%', job };
  const sub = center.subscriptions.find(r => r.code === code && r.state === 'matched');
  const candidate = upgrade?.candidate ?? sub?.evidence;
  if (!candidate) return null;
  const risks = upgrade?.risks ?? [];
  const policy = !upgrade ? 'keep' : center.versions.policy === 'trash' && risks.includes('keep') ? 'keep' : center.versions.policy;
  const find = !candidate.token;
  const label = word(find ? 'find' : !upgrade ? 'download' : policy === 'trash' ? 'replace' :
    policy === 'download' ? 'downloadOnly' : 'keepBoth');
  return { label, risks, policy, candidate, body: { action: find ? 'version_find' : 'version_start',
    code, subscription: !upgrade, candidate, risks, policy, local: upgrade?.local, token: candidate.token } };
}

export async function submitVersion(command: Command, body: Record<string, unknown>, report: Report) {
  try {
    const response = await command.mutateAsync(body);
    report(word(response.outcome || 'updated'));
    return response.ok;
  } catch (e) { report(errorMessage(e)); return false }
}

export function authorize(plan: ReturnType<typeof proposal>, command: Command, report: Report) {
  if (!plan?.body || command.isPending) return;
  if (plan.risks.length && !window.confirm([plan.body.code, edition(plan.candidate),
    word('risks') + ' · ' + plan.risks.map(tag).join(' / '), word('confirm')].join('\n'))) return;
  void submitVersion(command, plan.body, report);
}

export function VersionAction({ center, code, upgrade, report }: {
  center: Center; code: string; upgrade?: Upgrade; report: Report;
}) {
  const command = useReleaseCommand();
  const plan = proposal(center, code, upgrade);
  if (!plan) return null;
  if (plan.job) return <a className="text-sm text-accent-500" href="/xunlei">{plan.label}</a>;
  return <>
    <Button size="small" disabled={command.isPending} onClick={() => authorize(plan, command, report)}>{plan.label}</Button>
    {upgrade && <select className={selectStyle} aria-label={word('ignore')} value="" disabled={command.isPending}
      onChange={e => void submitVersion(command, { ...plan.body, action: 'version_ignore', rule: e.target.value }, report)}>
      <option value="" disabled>{word('ignore')}</option>
      {['resource', 'version', 'ltx', 'quality', 'all'].map(k => <option key={k} value={k}
        disabled={k === 'resource' && !upgrade.candidate.token}>{word(k === 'ltx' ? 'ltxOnly' : k)}</option>)}
    </select>}
  </>;
}

export function VersionSettings({ center, report }: { center: Center; report: Report }) {
  const [prefs, set] = useState<VersionOptions>(center.versions);
  const command = useReleaseCommand();
  function move(from: number, to: number) {
    const order = [...prefs.order];
    if (from < 0 || from >= order.length || to < 0 || to >= order.length) return;
    order.splice(to, 0, ...order.splice(from, 1));
    set({ ...prefs, order });
  }
  return <details className="rounded-xl border border-separator-border p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{word('options')} · {center.versions.order.map(word).join(' › ')}</summary>
    <p className="mt-3 text-text-secondary">{word('order')}</p>
    <div className="my-2 flex flex-wrap gap-2">
      {prefs.order.map((key, i) => <span key={key} draggable className="cursor-grab"
        onDragStart={e => e.dataTransfer.setData('text/plain', key)} onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); move(prefs.order.indexOf(e.dataTransfer.getData('text/plain')), i) }}
        ><Button size="small" variant="secondary" onKeyDown={e => {
          if (['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); move(i, i + (e.key === 'ArrowLeft' ? -1 : 1)) }
        }} onClick={() => move(i, i === 0 ? prefs.order.length - 1 : i - 1)}>{i + 1} · {word(key)}</Button></span>)}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <label>{word('height')} <select className={selectStyle} value={prefs.height}
        onChange={e => set({ ...prefs, height: Number(e.target.value) })}>
        {[0, 720, 1080, 2160].map(h => <option key={h} value={h}>{h ? h + 'p' : word('any')}</option>)}</select></label>
      <Checkbox isSelected={prefs.fps} onChange={fps => set({ ...prefs, fps })}>{word('fps')}</Checkbox>
      <label>{word('policy')} <select className={selectStyle} value={prefs.policy}
        onChange={e => set({ ...prefs, policy: e.target.value })}>
        {['trash', 'keep', 'download'].map(p => <option key={p} value={p}>{word(p === 'download' ? 'only' : p)}</option>)}</select></label>
      <Button size="small" disabled={command.isPending}
        onClick={() => void submitVersion(command, { action: 'version_options', options: prefs }, report)}>{word('save')}</Button>
      <Button variant="ghost" size="small" onClick={() => set({ order: ['ltx','uc','cn','original'], height: 1080, fps: true, policy: 'trash' })}>{word('reset')}</Button>
    </div>
    {Array.from(new Set(center.ignored.map(r => r.key))).map(key =>
      <Button key={key} variant="secondary" size="small"
        onClick={() => void submitVersion(command, { action: 'version_reset', key }, report)}>{key} · {word('unmute')}</Button>)}
  </details>;
}

export function BatchVersions({ center, rows, selected, select, report }: {
  center: Center; rows: Upgrade[]; selected: string[]; select: (v: string[]) => void; report: Report;
}) {
  const command = useReleaseCommand();
  const [busy, setBusy] = useState(false);
  const eligible = rows.filter(r => r.candidate.token && !states(center, r.code));
  const chosen = eligible.filter(r => selected.includes(r.candidate.token!));
  const size = chosen.reduce((n, r) => n + (r.candidate.size || 0), 0);
  const previous = chosen.reduce((n, r) => n + (r.local.size || 0), 0);
  const delta = size - chosen.reduce((n, r) => n + (proposal(center, r.code, r)?.policy === 'trash' ? r.local.size || 0 : 0), 0);
  const summary = [word('total') + ' ' + (chosen.every(r => r.candidate.size) ? formatBytes(size) : word('unknown')),
    word('originalSize') + ' ' + formatBytes(previous), word('delta') + ' ' + (delta < 0 ? '−' : '+') + formatBytes(Math.abs(delta))].join(' · ');
  async function start() {
    const plans = chosen.map(r => proposal(center, r.code, r));
    if (!window.confirm([summary, ...plans.map(p => p?.body ? p.body.code + ' · ' + p.label + ' · ' +
      edition(p.candidate) + ' ' + p.risks.map(tag).join(' / ') : ''), word('confirm')].join('\n'))) return;
    setBusy(true);
    const errors: string[] = [];
    for (const p of plans) if (p?.body) await submitVersion(command, p.body, msg => {
      if (msg !== word('submitted')) errors.push(p.body.code + ' · ' + msg);
    });
    report(errors.join(' / ') || word('submitted'));
    select([]); setBusy(false);
  }
  return eligible.length > 0 && <div className="flex flex-wrap items-center gap-3 text-sm">
    <Button size="small" variant="secondary" disabled={busy} onClick={() => select(chosen.length ? [] : eligible.map(r => r.candidate.token!))}>
      {word(chosen.length ? 'cancelSelect' : 'selectAll')}</Button>
    {chosen.length > 0 && <><span>{summary}</span>
      <Button size="small" disabled={busy} onClick={() => void start()}>{word('batch')} · {chosen.length}</Button></>}
  </div>;
}

export function ReplacementJobs() {
  const { data, refetch } = useReleaseCenter(true);
  const command = useReleaseCommand();
  const [message, report] = useState('');
  const jobs = data?.replacements ?? [];
  const running = jobs.filter(j => active.includes(j.state));
  return <details className="rounded-xl border border-separator-border p-4 text-sm" onToggle={e => { if (e.currentTarget.open) void refetch() }}>
    <summary className="cursor-pointer font-semibold">{word('jobs')} · {running.length} / {jobs.length}</summary>
    {message && <p role="status">{message}</p>}
    {!jobs.length && <p className="mt-3">{word('empty')}</p>}
    {jobs.map(job => <div key={job.id} className="mt-3 flex flex-wrap items-center gap-3 border-t border-separator-border pt-3">
      <div className="min-w-0 flex-1"><strong>{job.code} · {word(job.state)}</strong>
        <p>{job.local && edition(job.local) + ' → '}{edition(job.candidate)}</p>
        <p className="text-xs text-text-secondary">{stamp(job.updated)} · {word(job.policy === 'download' ? 'only' : job.policy)}
          {job.error && ' · ' + word(job.error === 'download' ? 'failedTask' : job.error)}</p></div>
      {active.includes(job.state) && <progress max="100" value={job.progress} />}
      {job.asset && <a className="text-accent-500" href={'/assets/' + job.asset}>{word('play')}</a>}
      {['cancel','retry','restore'].filter(op => op === 'cancel' ? active.includes(job.state) : op === 'retry' ?
        ['failed','paused','cancelled'].includes(job.state) : job.trashed && job.state === 'done').map(op =>
        <Button key={op} size="small" variant="secondary" disabled={command.isPending} onClick={() => {
          if (op !== 'cancel' || window.confirm(word('stop'))) void submitVersion(command,
            { action: 'version_job', operation: op, id: job.id }, report);
        }}>{word(op)}</Button>)}
    </div>)}
  </details>;
}
