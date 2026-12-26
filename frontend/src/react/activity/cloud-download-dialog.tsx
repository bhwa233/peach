/* 资源查找弹层：JAV、想要与高清版目标共用搜索、作品资料和下载提交。
 * 下载配置在弹层打开时读取；已提交的任务在活动页查看。 */
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ImageWithFallback } from '../components/image-with-fallback';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import { Select, SelectItem } from '@/components/base/select/select';

import { apiGet, apiSend } from '../../api';
import type { DownloadProviderKey, DownloadsSnapshot, DownloadSubmitResult } from '../bundle';
import { ModalFrame, ModalHeader } from '../components/modal-frame';
import { Note } from '../components/note';
import { QueryErrorNote } from '../components/query-error-note';
import { ErrorText, FieldLabel, Help } from '../settings/section';
import { busyProps, useAction } from '../settings/use-action';
import { DOWNLOADS_KEY, DOWNLOADS_URL, downloadsInterval, failureText } from './downloads-panel';
import { ResourceSearch } from './resource-search';
import { resolveXunleiUrls, createXunleiTasks, XUNLEI_TASKS_KEY, fetchXunleiTasks, formatBytes } from '../xunlei/xunlei-api';
import { sameWorkCode } from './work-code';
import { SourceLabel } from '../components/source-label';
import { t } from '../../i18n';

/** 入口带进来的上下文。`origin` 记在任务上，如 `asset:12`、`wishlist:5`。 */
export interface DownloadPrefill { local?: string; code?: string; title?: string; origin?: string; searchReason?: string;
  resource?: { uri: string; selection?: { name: string; details: string } };
  cover?: string; performers?: string; release_date?: string; duration?: number | null; studio?: string }

const RECEIPTS: Partial<Record<DownloadSubmitResult['outcome'], string>> = {
  submitted: t('manage:cloudDownloadDialog.submitted'),
  adopted: t('manage:cloudDownloadDialog.adopted'),
  adopted_remote: t('manage:cloudDownloadDialog.adoptedRemote'),
  deferred: t('manage:cloudDownloadDialog.deferred'),
};

export function CloudDownloadDialog({ prefill, close, receipt, provider }: {
  /** 空就是关着；不带番号与标题的空对象是「随手贴一条磁力」。 */
  prefill: DownloadPrefill | null;
  close(): void;
  receipt(message: string): void;
  /** 打开时先选中的下载方式，入库页把页上那一份交进来。 */
  provider?: string;
}) {
  return (
    <ModalFrame isOpen={Boolean(prefill)} onOpenChange={(open) => { if (!open) close() }} width={provider === 'xunlei' && !prefill?.resource ? 'resources' : 'form'}>
      {prefill ? <Body prefill={prefill} close={close} receipt={receipt} provider={provider} /> : null}
    </ModalFrame>
  );
}

function Body({ prefill, close, receipt, provider }: {
  prefill: DownloadPrefill; close(): void; receipt(message: string): void; provider?: string;
}) {
  const query = useQuery({
    queryKey: DOWNLOADS_KEY,
    queryFn: ({ signal }) => apiGet<DownloadsSnapshot>(`${DOWNLOADS_URL}?limit=50`, signal),
    refetchInterval: downloadsInterval,
  });
  const data = query.data;
  const header = <ModalHeader title={t('manage:resourceSearch.searchTorrents')}
    closeLabel={t('manage:cloudDownloadDialog.closePanel')} onClose={close} />;
  if (data) {
    return <SubmitForm header={header} snapshot={data} prefill={prefill} close={close} receipt={receipt} provider={provider} />;
  }
  return (
    <div className="flex min-h-0 flex-col">
      {header}
      <div data-modal-body="" data-modal-content="" className="flex flex-col gap-4 overflow-y-auto">
        {query.error ? <QueryErrorNote titleKey="manage:cloudDownloadDialog.settingsLoadFailed" query={query} /> : null}
      </div>
    </div>
  );
}

function SubmitForm({ header, snapshot, prefill, close, receipt, provider: preferred }: {
  header: ReactNode; snapshot: DownloadsSnapshot; prefill: DownloadPrefill;
  close(): void; receipt(message: string): void; provider?: string;
}) {
  const client = useQueryClient();
  const configured = snapshot.providers.filter((row) => row.configured);
  const first = configured.find(row => row.key === preferred)
    ?? configured.find(row => row.key === localStorage.getItem('peach.download.provider')) ?? configured[0];
  const [provider, setProvider] = useState<DownloadProviderKey | ''>(first?.key || '');
  const catalog = preferred === 'xunlei';
  const browse = catalog && !prefill.resource;
  const [configOpen, setConfigOpen] = useState(false);
  const [selection, setSelection] = useState(prefill.resource?.selection);
  const [manual, setManual] = useState(!catalog);
  const [magnet, setMagnet] = useState(prefill.resource?.uri ?? '');
  const [code, setCode] = useState(prefill.code ?? '');
  const [target, setTarget] = useState(() => localStorage.getItem('peach.download.target.' + first?.key) ?? first?.target ?? '');
  const [work, setWork] = useState<DownloadPrefill | null>(prefill.code ? prefill : null);
  const [metadataNotice, setMetadataNotice] = useState('');
  const [failure, setFailure] = useState('');
  const taskQuery = useQuery({ queryKey: XUNLEI_TASKS_KEY, enabled: provider === 'xunlei' && catalog,
    queryFn: ({ signal }) => fetchXunleiTasks(signal) });
  const tasks = taskQuery.data;
  const hash = magnet.match(/btih:([^&]+)/i)?.[1]?.toLowerCase();
  const duplicate = provider === 'xunlei' && !!magnet.trim() && tasks?.tasks.some(task =>
    task.status !== 'error' && (task.url === magnet.trim() || (hash && task.info_hash?.toLowerCase() === hash)));
  const saved = (message: string) => {
    localStorage.setItem('peach.download.provider', provider);
    localStorage.setItem('peach.download.target.' + provider, target);
    void client.invalidateQueries({ queryKey: XUNLEI_TASKS_KEY });
    receipt(message);
    close();
  };
  const usable = !duplicate && snapshot.available && configured.some(row => row.key === provider);
  const action = useAction();
  const input = useRef<HTMLInputElement>(null);
  const downloadForm = useId();

  const choose = (key: DownloadProviderKey) => {
    setProvider(key);
    setTarget(localStorage.getItem('peach.download.target.' + key) ?? configured.find((row) => row.key === key)?.target ?? '');
  };

  const send = (uri: string, selectedCode: string) => {
    if (!uri.trim() || !usable) return;
    setFailure('');
    if (provider === 'xunlei' && /^ed2k:\/\//i.test(uri.trim())) {
      void action.run('submit', async () => {
        const { items } = await resolveXunleiUrls([uri.trim()]);
        const item = items[0];
        if (items.length !== 1 || !item?.ok || item.dedup_status === 'too_small' || item.dedup_status === 'in_xunlei') {
          throw new Error(item?.error || t('catalog:actressCatalog.invalidLink'));
        }
        if (item.code && selectedCode && !sameWorkCode(item.code, selectedCode)) throw new Error(t('catalog:actressCatalog.wrongCode'));
        return createXunleiTasks({ target_dir: target, items: [{ url: item.url, name: item.name,
          file_name: item.file_name, file_size: item.effective_size, file_count: item.kept_file_count, sub_file_index: item.sub_file_index }] });
      }, result => {
        if (!result.submitted) { setFailure(result.errors[0]?.error || t('manage:cloudDownloadDialog.failed')); return }
        saved(t('manage:cloudDownloadDialog.submitted'));
      });
      return;
    }
    const body = { magnet: uri, provider, target, code: selectedCode, title: work?.title, origin: work?.origin };
    void action.run('submit', (signal) => apiSend<DownloadSubmitResult>(DOWNLOADS_URL, body, 'POST', signal),
      (next) => {
        void client.invalidateQueries({ queryKey: DOWNLOADS_KEY });
        const text = RECEIPTS[next.outcome];
        if (next.ok && text) { saved(text); return }
        const reason = failureText(next.task);
        setFailure(next.outcome === 'refused' ? t('manage:cloudDownloadDialog.refused')
          : reason ? t('manage:cloudDownloadDialog.failedReason', { reason }) : t('manage:cloudDownloadDialog.failed'));
      });
  };

  const resources = <ResourceSearch autoSearch={catalog} selectedUri={magnet} initialCode={prefill.code ?? ''} reason={prefill.searchReason} onSearch={requested => {
    if (!sameWorkCode(requested, work?.code)) { setWork(sameWorkCode(requested, prefill.code) ? prefill : null); setMagnet(''); setSelection(undefined) }
    setCode(requested);
    setMetadataNotice(t('manage:cloudDownloadDialog.loadingMetadata'));
  }} onWork={(next, error) => {
    setMetadataNotice(next ? '' : error
      ? t('manage:cloudDownloadDialog.metadataLookupFailed', { error })
      : t('manage:cloudDownloadDialog.noMetadata'));
    setWork(current => next ? sameWorkCode(current?.code, next.code)
      ? { ...current, ...next, title: current?.title || next.title, cover: next.cover || current?.cover,
        origin: current?.origin || next.origin } : next
      : sameWorkCode(current?.code, prefill.code) ? current : null);
  }} choose={(uri, selectedCode, selected) => {
    setSelection(selected); setConfigOpen(true);
    setManual(!catalog); setMagnet(uri); setCode(selectedCode);
    if (!catalog) requestAnimationFrame(() => input.current?.focus());
  }} />;
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); send(magnet, code) };
  return (
    <div className="flex min-h-0 flex-col">
      {header}
      {browse ? <div className="flex gap-2 px-4 pb-3 md:hidden">
        <Button type="button" size="small" variant={configOpen ? 'secondary' : 'primary'} aria-pressed={!configOpen}
          onClick={() => setConfigOpen(false)}>{t('catalog:actressCatalog.browsePanel')}</Button>
        <Button type="button" size="small" variant={configOpen ? 'primary' : 'secondary'} aria-pressed={configOpen}
          onClick={() => setConfigOpen(true)}>{t('catalog:actressCatalog.downloadPanel')}</Button>
      </div> : null}
      {/* 长短评列表在左栏滚动，避免把下载操作推到高屏底部。 */}
      <div data-modal-body="footer" data-modal-content={browse ? undefined : ''}
        className={browse ? 'flex max-h-160 min-h-0 border-t border-separator-border' : 'flex flex-col gap-4 overflow-y-auto'}>
        <div className={browse ? `min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6 ${configOpen ? 'max-md:hidden' : ''}` : 'contents'}>
          {browse ? resources : null}
        </div>
        <div className={browse ? `flex w-full min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain bg-background-secondary-default p-4 md:w-80 xl:w-96 md:border-l md:border-separator-border md:p-6 ${configOpen ? '' : 'max-md:hidden'}` : 'contents'}>
        {catalog ? <h3 className="text-body-medium text-text-primary">{t('catalog:actressCatalog.downloadPanel')}</h3> : null}
        {work?.code || metadataNotice ? <div className="flex min-w-0 items-start gap-4" data-resource-work="">
          {work?.cover ? <ImageWithFallback src={work.cover} alt="" referrerPolicy="no-referrer"
            className={catalog ? 'h-24 w-16 shrink-0 rounded-lg object-cover object-right-top' : 'max-h-28 w-card-cover shrink-0 rounded-2lg object-cover object-right-top'} /> : null}
          <div className="flex min-w-0 flex-col gap-2">
            <p className="break-words text-body-medium text-text-primary">{work ? [work.code, work.title].filter(Boolean).join(' · ') : metadataNotice}</p>
            {work ? <Help>{[work.performers, work.studio, work.release_date, work.duration ? t('manage:cloudDownloadDialog.minutes', { count: Math.round(work.duration / 60) }) : ''].filter(Boolean).join(' · ')}</Help> : null}
          </div>
        </div> : null}
        {work?.local ? <Note tone="info">{t('catalog:actressCatalog.localVersion', { version: work?.local })}</Note> : null}
        {catalog ? <div className="flex flex-col gap-1.5 rounded-xl border border-separator-border bg-background-primary-default p-3">
          <FieldLabel>{t('catalog:actressCatalog.selectedResource')}</FieldLabel>
          {selection ? <div aria-live="polite" data-selection-summary="" className="flex flex-col gap-1">
            <p className="wrap-anywhere text-body-2-medium text-text-primary">{selection.name}</p>
            <Help>{selection.details}</Help>
          </div> : <Help>{magnet.trim() ? t('catalog:actressCatalog.customResource') : t('catalog:actressCatalog.selectHint')}</Help>}
        </div> : null}
        {configured.length ? <div className={catalog ? 'flex flex-col gap-4 border-y border-separator-border py-4' : 'inline-grid grid-cols-1 gap-3 rounded-xl border border-separator-border p-3 sm:grid-cols-2'}>
          <div className="flex flex-col gap-1">
            <FieldLabel>{t('manage:cloudDownloadDialog.downloadTo')}</FieldLabel>
            <Select aria-label={t('manage:cloudDownloadDialog.downloadTo')} selectedKey={provider || null} isDisabled={!configured.length}
              onSelectionChange={(key) => { if (key !== null) choose(String(key) as DownloadProviderKey) }}>
              {configured.map((row) => <SelectItem key={row.key} id={row.key} textValue={row.label}><SourceLabel source={row.key} label={row.label} /></SelectItem>)}
            </Select>
            {provider === '115' ? <Help>{t('manage:cloudDownloadDialog.quotaHint')}</Help> : null}
          </div>
          <Input label={t('manage:cloudDownloadDialog.targetDirectory')} placeholder={t('manage:cloudDownloadDialog.targetPlaceholder')} autoComplete="off" maxLength={300}
            value={target} onChange={setTarget} />
        </div> : null}
        {catalog && provider === 'xunlei' && tasks?.config ? <a href="/xunlei" className="text-xs text-text-secondary">
          {t(tasks.config.auto_ingest ? 'catalog:organizer.auto' : 'catalog:organizer.manual')}
          {tasks.summary.disk_total > 0 && ` · ${t('catalog:organizer.space')} ${formatBytes(tasks.summary.disk_total - tasks.summary.disk_used)}`}
        </a> : null}
        {catalog && provider === 'xunlei' && (taskQuery.error || tasks?.error) ?
          <Note tone="warning">{taskQuery.error?.message || tasks?.error}</Note> : null}
        {duplicate ? <Note tone="warning">{t('catalog:organizer.submitted')}</Note> :
          catalog && !magnet.trim() && usable ? <Note tone="neutral">{t('catalog:organizer.select')}</Note> : null}
        {!catalog && !snapshot.available ? <Note tone="neutral">{t('manage:cloudDownloadDialog.primaryOnly')}</Note> : null}
        {!configured.length ? <Note tone="warning">{t('shell:downloadChannels.notConfigured')} <a href={catalog ? '/xunlei' : '/settings/downloads'}>{catalog ? t('manage:xunlei.title') : t('shell:downloadChannels.settingsLink')}</a></Note> : null}
        {!catalog ? resources : null}
        <form id={downloadForm} aria-label={t('manage:cloudDownloadDialog.submit')} noValidate onSubmit={submit}
          className="flex flex-col gap-4">
        {catalog ? <Button size="small" variant="secondary" type="button" aria-expanded={manual} onClick={() => setManual(!manual)}
          className="self-start">{manual ? '− ' : '+ '}{magnet ? t('catalog:actressCatalog.editResourceLink') : t('catalog:actressCatalog.manual')}</Button> : null}
        {manual ? <Input ref={input} label={provider === 'xunlei' ? t('catalog:actressCatalog.links') : t('manage:cloudDownloadDialog.magnetLink')} placeholder="magnet:?xt=urn:btih:…" autoComplete="off" maxLength={4000}
          value={magnet} onChange={value => { setMagnet(value); setSelection(undefined) }} /> : null}
        {/* 带着番号进来时它和搜索框是同一个值，选中候选也会跟着换，不再单列一格。 */}
        {prefill.code ? null
          : <Input label={t('manage:shared.code')} placeholder={t('manage:cloudDownloadDialog.optional')} autoComplete="off" maxLength={60} value={code} onChange={value => {
            setCode(value); setMetadataNotice(''); if (!sameWorkCode(value, work?.code)) setWork(null);
          }} />}
        </form>
        </div>
      </div>
      <footer data-modal-footer="actions" className={catalog ? 'border-t border-separator-border' : undefined}>
        {catalog && !snapshot.available ? <p role="status" className="mr-auto text-xs text-text-secondary">
          {t('catalog:actressCatalog.readOnlyDownload')}</p> : null}
        {failure || action.error ? <ErrorText>{failure || action.error}</ErrorText> : null}
        <Button variant="secondary" onClick={close}>{t('manage:shared.cancel')}</Button>
        {catalog && !configOpen ? <Button className="md:hidden" onClick={() => setConfigOpen(true)}>
          {t('catalog:actressCatalog.downloadPanel')} →
        </Button> : null}
        {manual || catalog ? <Button className={catalog ? `md:w-72 xl:w-80 ${configOpen ? '' : 'max-md:hidden'}` : undefined} type="submit" form={downloadForm} disabled={!magnet.trim() || !usable} {...busyProps(action.busy === 'submit')}>{catalog && provider === 'xunlei' ? t('catalog:actressCatalog.send') : t('manage:cloudDownloadDialog.submit')}</Button> : null}
      </footer>
    </div>
  );
}
