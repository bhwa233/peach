import { useState } from 'react';
import { Input } from 'react-aria-components';
import { RiNotification3Line, RiNotification3Fill, RiSearchLine } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { errorMessage } from '../../api';
import { t } from '../../i18n';
import { CloudDownloadDialog, type DownloadPrefill } from '../activity/cloud-download-dialog';
import { ModalFrame, ModalHeader } from '../components/modal-frame';
import { Note } from '../components/note';
import { formatBytes } from '../xunlei/xunlei-api';
import {
  alertRefs, centerLabel as label, controlClass, stamp, useReleaseCenter, useReleaseCommand,
  type Center, type Criteria, type Evidence, type Subscription,
} from './release-center';

import { BatchVersions, VersionAction, VersionSettings, edition, word } from './replacement-actions';

const GiB = 1024 ** 3;
const flags = ['release', 'magnet', 'cn', 'ltx'] as const;
const pixels = (height: number) => height >= 2160 ? '4K' : height + 'p';

function criteriaLabel(spec: Criteria) {
  return [...flags.filter(key => spec[key]).map(key => label('rules.' + key)),
    spec.height ? '≥ ' + pixels(spec.height) : '', spec.minimum ? '≥ ' + formatBytes(spec.minimum) : '',
    spec.maximum ? '≤ ' + formatBytes(spec.maximum) : ''].filter(Boolean).join(' · ');
}

function evidenceLabel(data: Evidence) {
  if (data.id || data.token) return edition(data);
  return [data.height ? pixels(data.height) : '', data.size ? formatBytes(data.size) : '',
    data.cn && label('rules.cn'), data.ltx && 'LTX', data.magnet && label('rules.magnet'),
    data.release && label('rules.release'), data.catalog && label('catalogHint')].filter(Boolean).join(' · ') || label('unspecified');
}

export function WatchButton({ code, owned, disabled }: { code: string; owned: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const center = useReleaseCenter();
  const sub = center.data?.subscriptions?.find(r => r.code === code);
  return <>
    <Button variant="secondary" size="small" disabled={disabled || !center.data?.subscriptions}
      leadingIcon={sub ? RiNotification3Fill : RiNotification3Line} onClick={() => setOpen(true)}>
      {label(sub ? 'edit' : 'subscribe')}
    </Button>
    {open && <WatchDialog code={code} owned={owned} sub={sub} close={() => setOpen(false)} />}
  </>;
}

export function WatchDialog({ code, sub, owned, close }: {
  code: string; sub?: Subscription; owned: boolean; close(): void;
}) {
  const editor = useReleaseCommand();
  const [spec, setSpec] = useState<Criteria>(sub?.criteria ?? {
    release: false, magnet: true, cn: false, ltx: false, height: owned ? 2160 : 0, minimum: 0, maximum: 0,
  });
  const invalid = !!spec.maximum && spec.minimum > spec.maximum;
  const empty = !flags.some(key => spec[key]) && !spec.height && !spec.minimum && !spec.maximum;
  const title = label(sub ? 'edit' : 'subscribe') + ' · ' + code;
  const save = (action: 'subscribe' | 'unsubscribe') => editor.mutate({ action, code, criteria: spec }, { onSuccess: close });
  return <ModalFrame isOpen width="form" label={title} onOpenChange={open => { if (!open && !editor.isPending) close() }}>
    <ModalHeader title={title} onClose={close} closeDisabled={editor.isPending} />
    <form data-subscription="" className="flex min-w-0 flex-col gap-4 px-5 pb-5"
      onSubmit={e => { e.preventDefault(); if (!empty && !invalid) save('subscribe') }}>
      <p className="text-sm text-text-secondary">{label(owned ? 'ownedHint' : 'wantHint')}</p>
      <div className="inline-grid w-full grid-cols-2 gap-3">
        {flags.map(key => <Checkbox key={key} isSelected={spec[key]} onChange={on => setSpec({ ...spec, [key]: on })}>
          {label('rules.' + key)}
        </Checkbox>)}
      </div>
      <label className="flex flex-col gap-1.5 text-sm">{label('height')}
        <select className={controlClass} value={spec.height} onChange={e => setSpec({ ...spec, height: Number(e.target.value) })}>
          {[0, 720, 1080, 2160].map(n => <option key={n} value={n}>{n ? pixels(n) : label('any')}</option>)}
        </select>
      </label>
      <div className="inline-grid w-full grid-cols-2 gap-3">
        {(['minimum', 'maximum'] as const).map(key => <label key={key} className="flex min-w-0 flex-col gap-1.5 text-sm">
          {label(key)}
          <Input type="number" step="any" min={0} max={1048576} className={controlClass} placeholder={label('any')}
            defaultValue={spec[key] ? String(spec[key] / GiB) : ''}
            onChange={event => setSpec({ ...spec, [key]: Math.round(Number(event.target.value) * GiB) })} />
        </label>)}
      </div>
      <Note tone="neutral">{label('reminderOnly')}</Note>
      {invalid && <Note tone="error">{label('sizeError')}</Note>}
      {editor.error && <Note tone="error">{errorMessage(editor.error)}</Note>}
      <div className="flex flex-wrap justify-end gap-2">
        {sub && <Button type="button" className="mr-auto" variant="ghost" disabled={editor.isPending}
          onClick={() => save('unsubscribe')}>{label('unsubscribe')}</Button>}
        <Button type="button" variant="secondary" disabled={editor.isPending} onClick={close}>{label('cancel')}</Button>
        <Button type="submit" disabled={empty || invalid || editor.isPending}>{label('save')}</Button>
      </div>
    </form>
  </ModalFrame>;
}

export function WatchList({ center, search, upgrades, blocked, receipt, setReady, matched = false }: {
  center: Center; search: string; upgrades: boolean; blocked: boolean; receipt(message: string): void; matched?: boolean; setReady(value: boolean): void;
}) {
  const command = useReleaseCommand();
  const [download, setDownload] = useState<DownloadPrefill | null>(null);
  const ready = matched;
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState<{ code: string; owned: boolean } | null>(null);
  const [message, setMessage] = useState('');
  const needle = search.trim().toLowerCase();
  const matches = (r: { code: string; title: string }) => (r.code + ' ' + r.title).toLowerCase().includes(needle);
  const watches = center.subscriptions.filter(r => matches(r) && (!ready || r.state === 'matched'));
  const [selected, select] = useState<string[]>([]);
  const [choices, choose] = useState<Record<string, string>>({});
  const comparisons = center.upgrades.filter(matches).map(row => {
    const picked = row.alternatives.find(c => c.candidate.token === choices[row.key]);
    return picked ? { ...row, ...picked } : row;
  });
  const run = (r: Subscription) => {
    setMessage('');
    command.mutate({ action: 'check_rule', code: r.code }, { onSuccess: result => {
      setMessage(label(result.deferred ? 'deferred' : result.busy ? 'busy' : result.idle ? 'idle' :
        result.outcome === 'error' ? 'checkFailed' : 'checked', { code: r.code }));
    } });
  };
  const searchButton = (row: { code: string; title: string }, local?: string) =>
    <Button size="small" variant="secondary" leadingIcon={RiSearchLine}
      onClick={() => setDownload({ code: row.code, title: row.title, local, origin: 'subscription:' + row.code })}>
      {t('catalog:actressCatalog.findResources')}
    </Button>;
  const dismiss = (key: string, kind: 'upgrade' | 'subscription') => {
    const alerts = center.notices.flat().filter(n => n.key === key && n.kind === kind);
    return !!alerts.length && <Button size="small" variant="ghost" disabled={command.isPending}
      onClick={() => command.mutate({ action: 'dismiss', alerts: alertRefs(alerts) })}>{label('markRead')}</Button>;
  };
  return <div data-release-watch="" className="flex flex-col gap-3">
    <p className="text-sm text-text-secondary">{label(upgrades ? 'upgradeHint' : 'watchHint')}</p>
    {center.versions && <VersionSettings key={JSON.stringify(center.versions)} center={center} report={receipt} />}
    {upgrades && <BatchVersions center={center} rows={comparisons} selected={selected} select={select} report={receipt} />}
    {!upgrades && <div className="flex flex-wrap items-center gap-2">
      <Button variant={ready ? 'secondary' : 'primary'} size="small" onClick={() => setReady(false)}>{t('follow:shared.all')} · {center.subscriptions.length}</Button>
      <Button variant={ready ? 'primary' : 'secondary'} size="small" onClick={() => setReady(true)}>{label('states.matched')} · {center.subscriptions.filter(s => s.state === 'matched').length}</Button>
      <form className="ml-auto flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (code.trim()) setEditing({ code: code.trim().toUpperCase(), owned: false }) }}>
        <Input value={code} className={controlClass} aria-label={label('code')} placeholder={label('code')} maxLength={60} onChange={e => setCode(e.target.value)} />
        <Button type="submit" size="small" disabled={!code.trim()}>{label('subscribe')}</Button>
      </form>
    </div>}
    {command.error && <Note tone="error">{errorMessage(command.error)}</Note>}
    {message && <div role="status" className="text-sm text-text-secondary">{message}</div>}
    {!(upgrades ? comparisons : watches).length && <Note tone="neutral">{label(upgrades ? 'noUpgrade' : 'noWatch')}</Note>}
    {!upgrades && watches.map(r => <article key={r.key} data-watch-code={r.code}
      className="flex flex-wrap items-center gap-4 rounded-xl border border-separator-border p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <a className="text-sm font-semibold hover:underline" href={'/works/' + encodeURIComponent(r.code)}>{r.code}</a>
          <span className={r.state === 'matched' ? 'text-sm text-status-lime-text' : 'text-sm text-text-secondary'}>{label('states.' + r.state)}</span>
          {r.day && <time className="text-xs text-text-secondary">{r.day}</time>}
        </div>
        {r.title && r.title !== r.code && <p className="line-clamp-1 text-sm">{r.title}</p>}
        <p className="text-xs text-text-secondary">{criteriaLabel(r.criteria)}</p>
        {r.evidence && r.state === 'matched' && <div className="text-sm text-status-lime-text">{evidenceLabel(r.evidence)}</div>}
        {r.checked > 0 && <p className="text-xs text-text-secondary">{t('catalog:releases.last')} {stamp(r.checked)}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {r.state === 'matched' && <VersionAction center={center} code={r.code} report={receipt} />}
        {dismiss(r.key, 'subscription')}
        <Button variant="ghost" size="small" onClick={() => setEditing(r)}>{label('edit')}</Button>
        {!['upcoming', 'acquired'].includes(r.state) && <>
          <Button size="small" variant="secondary" disabled={blocked || command.isPending} onClick={() => run(r)}>{label('check')}</Button>
          {searchButton(r)}
        </>}
      </div>
    </article>)}
    {upgrades && comparisons.map(({ local: copy, ...r }) => <article key={r.key} data-upgrade-code={r.code}
      className="flex flex-col gap-3 rounded-xl border border-separator-border p-4">
      <div className="flex flex-wrap items-baseline gap-3">
        {r.candidate.token && <Checkbox aria-label={word('select') + ' ' + r.code}
          isSelected={selected.includes(r.candidate.token)} onChange={on => select(on ?
            [...selected, r.candidate.token!] : selected.filter(token => token !== r.candidate.token))} />}
        <a className="font-semibold hover:underline" href={'/assets/' + copy.id}>{r.code}</a>
        <span className="text-sm text-accent-500">{r.reasons.map(k => label('better.' + k)).join(' · ')}</span>
      </div>
      <div className="inline-grid w-full gap-3 text-sm sm:grid-cols-2">
        {[copy, r.candidate].map((item, i) => <div key={i} className="rounded-lg bg-background-secondary-default p-3">
          <p className="mb-1 text-xs text-text-secondary">{label(i ? 'available' : 'local')}</p>
          <p>{evidenceLabel(item)}</p>
          {item.name && <p className="mt-1 truncate text-xs text-text-secondary" title={item.name}>{item.name}</p>}
        </div>)}
      </div>
      {r.risks.length > 0 && <Note tone="neutral">{word('risks')} · {r.risks.map(k => word(k === 'quality' ? 'lower' : k)).join(' / ')}</Note>}
      {r.alternatives.length > 0 && <select className={controlClass + ' w-full'} aria-label={word('more')}
        value={r.candidate.token} onChange={e => choose({ ...choices, [r.key]: e.target.value })}>
        {[center.upgrades.find(u => u.key === r.key)!, ...r.alternatives].map(c =>
          <option key={c.candidate.token} value={c.candidate.token}>{edition(c.candidate)} · {c.candidate.name}</option>)}
      </select>}
      <div className="flex flex-wrap items-center gap-2">
        <VersionAction center={center} code={r.code} upgrade={{ ...r, local: copy }} report={receipt} />
        {dismiss(r.key, 'upgrade')}<WatchButton code={r.code} owned />
        {searchButton(r, evidenceLabel(copy))}</div>
    </article>)}
    {editing && <WatchDialog code={editing.code} owned={editing.owned}
      sub={center.subscriptions.find(r => r.code === editing.code)} close={() => { setEditing(null); setCode('') }} />}
    {download && <CloudDownloadDialog prefill={download} provider="xunlei" close={() => setDownload(null)} receipt={receipt} />}
  </div>;
}
