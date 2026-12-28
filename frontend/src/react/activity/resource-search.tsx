/* 搜索只选择候选；真正提交由云下载表单确认。 */
import { writeClipboardText } from '../../ui-kit/clipboard';
import { ActionSpinner } from '../components/action-spinner';
import { useEffect, useRef, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { RiCheckboxCircleFill, RiCheckboxBlankCircleLine, RiFileCopyLine, RiCheckLine, RiSearchLine } from '@remixicon/react';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import { Select, SelectItem } from '@/components/base/select/select';
import { apiGet, errorMessage } from '../../api';
import { ErrorText, FieldLabel, Help } from '../settings/section';
import { useAction } from '../settings/use-action';
import { coverUrl } from '@peach/card-art';
import type { MediaPage } from '../catalog-grid/types';
import type { DownloadPrefill } from './cloud-download-dialog';
import { sameWorkCode } from './work-code';
import { composingKey } from '../components/ime';
import { useDatalistSuggest } from '../search/datalist-suggest';
import { librarySuggest } from '../search/library-suggest';

const CODE_SUGGEST = librarySuggest(['asset']);
import { codedText } from '../../core/server-text';
import { joinList, t } from '../../i18n';
import { ScrapeSourceLabel } from '../components/source-label';
import { resourceSourceKey } from '../wants/resource-display';
import { ResourceWarningNotes, type ResourceWarnings } from '../wants/resource-warning-notes';
import { Note } from '../components/note';

interface Candidate {
  date?: string; id: string; uri: string; name: string; size: number; seeders: number; origins: string[];
  resolution: number; codec: string; chinese: boolean; uncensored: boolean;
}
/** 搜索结果：`error`、`warnings` 是 zh-CN 原句，旁边的 code 与参数给当前语言。 */
interface Result extends ResourceWarnings {
  state: string; items: Candidate[]; error: string; error_code?: string; error_params?: Record<string, unknown>;
  source_failures?: string[];
  review_count?: number;
  review_id?: string;
  comments_failed?: boolean;
  login_required?: boolean;
  reviews?: { content: string; date: string; likes?: number; links: { id: string; uri: string; name: string; protocol: string; size?: string }[] }[];
}

function mergeSourceRetry(previous: Result, next: Result, source: string): Result {
  const items = new Map(previous.items.map(item => [item.id, item]));
  for (const item of next.items) {
    const prior = items.get(item.id);
    items.set(item.id, prior ? { ...prior, seeders: Math.max(prior.seeders, item.seeders),
      origins: [...new Set([...prior.origins, ...item.origins])] } : item);
  }
  const warnings = [
    ...(previous.warnings ?? []).flatMap((text, index) => previous.warning_sources?.[index] === source
      ? [] : [{ result: previous, text, index }]),
    ...(next.warnings ?? []).map((text, index) => ({ result: next, text, index })),
  ];
  const ready = previous.state === 'ready' || next.state === 'ready';
  const retrySources = [...(previous.retry_sources ?? []).filter(key => key !== source), ...(next.retry_sources ?? [])];
  return {
    ...next, state: ready ? 'ready' : next.state, error: ready ? '' : next.error,
    items: [...items.values()],
    warnings: warnings.map(({ text }) => text),
    warning_sources: warnings.map(({ result, index }) => result.warning_sources?.[index] ?? ''),
    warning_codes: warnings.map(({ result, index }) => result.warning_codes?.[index] ?? null),
    warning_params: warnings.map(({ result, index }) => result.warning_params?.[index] ?? null),
    connection_checks: [...(previous.connection_checks ?? []).filter(key => key !== source), ...(next.connection_checks ?? [])],
    retry_sources: retrySources,
  };
}

function preferredGoal(reason: string | undefined): string {
  // i18n-exempt: 服务端给的升级原因原文，按原值判断
  if (['中字', '中文字幕'].includes(reason?.trim() ?? '')) return 'chinese';
  // i18n-exempt: 服务端给的升级原因原文，按原值判断
  if (['无码', '无码流出', '无码破解'].includes(reason?.trim() ?? '')) return 'uncensored';
  return 'quality';
}

export function ResourceSearch({ initialCode, reason, choose, onSearch, onWork, autoSearch, selectedUri, versionsOnly }: {
  versionsOnly?: boolean;
  autoSearch?: boolean;
  selectedUri?: string;
  initialCode: string; reason?: string; choose(uri: string, code: string, selection?: { name: string; details: string }): void;
  onSearch?(code: string): void; onWork?(work: DownloadPrefill | null, error?: string): void;
}) {
  const [code, setCode] = useState(initialCode);
  // 敲番号时给馆藏里已有的作品候选：补高清、补字幕多半是找库里已有的那一部。
  const suggestions = useDatalistSuggest('resource-code', code, CODE_SUGGEST, !versionsOnly);
  const [goal, setGoal] = useState(() => preferredGoal(reason));
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [searched, setSearched] = useState('');
  const [edition, setEdition] = useState('all');
  const [sort, setSort] = useState('recommend');
  const [popular, setPopular] = useState(false);
  const [onlyLinks, setOnlyLinks] = useState(false);
  const [copied, setCopied] = useState('');
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [localSelection, setLocalSelection] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(!autoSearch);
  const action = useAction();
  const reviewAction = useAction();
  const [reviewResult, setReviewResult] = useState<Result | null>(null);
  const loadReviews = () => {
    if (!result?.review_id) return;
    const query = new URLSearchParams(lastQuery.current);
    query.set('part', 'reviews');
    query.set('movie_id', result.review_id);
    void reviewAction.run('reviews', signal => apiGet<Result>(`/api/resources/search?${query}`, signal), setReviewResult);
  };
  const metadataRequest = useRef<AbortController | null>(null);
  const lastQuery = useRef('');
  useEffect(() => () => metadataRequest.current?.abort(), []);
  const requestResources = (query: URLSearchParams, signal: AbortSignal) =>
    apiGet<Result>(`/api/resources/search?${query}`,
      versionsOnly ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : signal);
  const search = () => {
    if (!code.trim() || action.busy) return;
    const query = new URLSearchParams({ code: code.trim(), goal });
    if (autoSearch) {
      query.set('source', 'javdb');
      query.set('part', 'magnets');
    }
    if (min) query.set('min_size', String(Math.round(Number(min) * 1024 ** 3)));
    if (max) query.set('max_size', String(Math.round(Number(max) * 1024 ** 3)));
    lastQuery.current = query.toString();
    reviewAction.cancel();
    setReviewResult(null);
    setResult(null);
    setReviewsOpen(false);
    setOnlyLinks(false);
    setCopied('');
    setLocalSelection('');
    setEdition('all');
    const requested = code.trim();
    onSearch?.(requested);
    metadataRequest.current?.abort();
    void action.run('search', signal => requestResources(query, signal), (next) => {
      setResult(next);
      setSearched(requested);
    });
    if (onWork) {
      const controller = new AbortController();
      metadataRequest.current = controller;
      void apiGet<MediaPage>(`/api/items?jav=1&q=${encodeURIComponent(requested)}&limit=10`, controller.signal).then(page => {
        if (controller.signal.aborted) return;
        const item = (page.items || []).find(row => sameWorkCode(row.code, requested));
        onWork(item ? { code: item.code, title: String(item.catalog_title || item.name || ''), performers: item.performers ? joinList(item.performers) : undefined,
          release_date: String(item.release_date || ''), duration: item.duration, studio: item.studio,
          cover: item.has_cover ? coverUrl(item, true) : '', origin: `asset:${item.id}` } : null);
      }, error => { if (!controller.signal.aborted) onWork(null, errorMessage(error)) });
    }
  };
  useEffect(() => {
    if (autoSearch && initialCode) search();
  }, []);
  const editions: Record<string, string> = {
    all: t('catalog:actressCatalog.editionAll'), ltx: 'LTX', k4: '4K',
    uc: t('catalog:actressCatalog.editionUcCracked'), cn: t('manage:shared.chineseSubs'),
    plain: t('catalog:actressCatalog.tagOrdinary'),
  };
  const preferred = localStorage.getItem('peach.edition');
  const matches = result && [...new Map(result.items.map(item => [item.id || item.uri, item])).values()].map(item => {
    const tags = [];
    if (/LTX/i.test(item.name)) tags.push('ltx');
    if (item.resolution >= 2160 || /\b(?:4k|2160p)\b/i.test(item.name)) tags.push('k4');
    if (item.uncensored || /(?:^|[^a-z])uc(?:[^a-z]|$)/i.test(item.name)) tags.push('uc');
    if (item.chinese) tags.push('cn');
    return { item, tags: tags.length ? tags : ['plain'] };
  }).filter(row => edition === 'all' || row.tags.includes(edition));
  if (sort === 'recommend' && preferred) {
    if (preferred === 'small') matches?.sort((a, b) => (a.item.size || Infinity) - (b.item.size || Infinity));
    else matches?.sort((a, b) => Number(b.tags.includes(preferred)) - Number(a.tags.includes(preferred)));
  }
  if (sort === 'size') matches?.sort((a, b) => b.item.size - a.item.size);
  if (sort === 'recent') matches?.sort((a, b) => (b.item.date || '').localeCompare(a.item.date || ''));
  const shown = reviewsOpen && reviewResult ? reviewResult : result;
  const reviews = [...(reviewResult?.reviews ?? result?.reviews ?? [])].sort((a, b) =>
    (popular ? (b.likes ?? 0) - (a.likes ?? 0) : 0) || b.date.localeCompare(a.date));
  const linkedReviews = reviews.filter(review => review.links.length);
  const resourceRow = (uri: string, name: string, details: string, tags: string[]) => {
    const selected = selectedUri === uri;
    const Indicator = selected ? RiCheckboxCircleFill : RiCheckboxBlankCircleLine;
    const CopyIcon = copied === uri ? RiCheckLine : RiFileCopyLine;
    const copyLabel = t(copied === uri ? 'catalog:wantMagnets.linkCopied' : 'catalog:wantMagnets.copyLink');
    return <div className={`flex min-w-0 items-center rounded-xl border transition-colors ${selected
      ? 'border-accent-500 bg-accent-500/10' : 'border-separator-border bg-background-secondary-default hover:border-accent-500/60'}`}>
      <AriaButton type="button" data-resource-choice="" aria-pressed={selected}
        onPress={() => choose(uri, searched, { name, details: [...tags, details].join(' · ') })}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-xl p-3 text-left outline-offset-2 sm:p-4">
        <Indicator aria-hidden className={`size-5 shrink-0 ${selected ? 'text-accent-500' : 'text-text-secondary'}`} />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="wrap-anywhere text-body-2-medium text-text-primary">{name}</span>
          <span className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-text-secondary">
            {tags.map(tag => <span key={tag} className="rounded bg-background-tertiary-default px-1.5 py-0.5 text-text-primary">{tag}</span>)}
            {details}
          </span>
        </span>
      </AriaButton>
      <AriaButton type="button" aria-label={copyLabel}
        className="mr-2 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-secondary hover:bg-background-tertiary-default hover:text-text-primary"
        onPress={() => void action.run('copy', () => writeClipboardText(uri), () => setCopied(uri))}>
        <span title={copyLabel}><CopyIcon aria-hidden className="size-4" /></span>
      </AriaButton>
    </div>;
  };
  const retrySource = (source: string) => {
    const query = new URLSearchParams(lastQuery.current);
    if (reviewsOpen && result?.review_id) { loadReviews(); return }
    reviewAction.cancel();
    setReviewResult(null);
    query.set('retry_source', source);
    void action.run(source, signal => requestResources(query, signal), next => {
      if (next.state === 'busy') {
        action.setError(codedText(next, 'error'));
        return;
      }
      setOnlyLinks(false);
      setResult(previous => !autoSearch && previous ? mergeSourceRetry(previous, next, source) : next);
    });
  };
  return (
    <form aria-label={t('manage:resourceSearch.searchTorrents')} aria-busy={Boolean(action.busy)}
      className="flex min-w-0 flex-col gap-4" onSubmit={event => { event.preventDefault(); search() }}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.defaultPrevented && event.target instanceof HTMLInputElement &&
            !composingKey(event.nativeEvent)) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}>
      {!versionsOnly && <>
      {reason ? <Help>{t('manage:resourceSearch.goal', { reason })}</Help> : null}
      <div className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1">
      <Input label={t('manage:resourceSearch.byCode')} value={code} maxLength={80} placeholder={t('manage:resourceSearch.placeholder')} enterKeyHint="search"
        leadingIcon={action.busy ? ActionSpinner : RiSearchLine} ref={suggestions.bind}
        isReadOnly={Boolean(action.busy)} aria-busy={Boolean(action.busy)} onChange={setCode} />
      {suggestions.list}</div>
      {autoSearch ? <Button type="button" variant="secondary" aria-expanded={filtersOpen}
        onClick={() => setFiltersOpen(!filtersOpen)}>{t('catalog:actressCatalog.filterOptions')}</Button> : null}
      <Button type="submit" disabled={!code.trim() || !!action.busy}>{t('catalog:actressCatalog.search')}</Button></div>
      <div className={filtersOpen ? "inline-grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3" : "hidden"}>
      <div className="flex flex-col gap-1">
        <FieldLabel>{t('manage:resourceSearch.prefer')}</FieldLabel>
        <Select aria-label={t('manage:resourceSearch.prefer')} selectedKey={goal} isDisabled={Boolean(action.busy)}
          onSelectionChange={(key) => { if (key !== null) setGoal(String(key)) }}>
          <SelectItem id="quality">{t('manage:resourceSearch.hd')}</SelectItem><SelectItem id="chinese">{t('manage:shared.chineseSubs')}</SelectItem>
          <SelectItem id="uncensored">{t('manage:shared.uncensored')}</SelectItem>
        </Select>
      </div>
        <Input label={t('manage:resourceSearch.minSize')} inputMode="decimal" value={min} onChange={setMin} />
        <Input label={t('manage:resourceSearch.maxSize')} inputMode="decimal" value={max} onChange={setMax} />
      </div>
      </>}
      {action.busy === 'search' ? <div className="flex items-center justify-between gap-2">
        <Help role="status">{t('manage:resourceSearch.searching')}</Help>
        {versionsOnly && <Button type="button" size="small" variant="secondary" onClick={action.cancel}>
          {t('shell:shared.cancel')}</Button>}
      </div> : null}
      {versionsOnly && !action.busy && (!result || action.error || result.error) ?
        <Button type="submit" size="small" variant="secondary">{t('shell:shared.retry')}</Button> : null}
      {action.error ? <ErrorText>{action.error}</ErrorText> : null}
      {result?.error ? <Note tone="error" action={result.error_code === 'labels.resourceSearch.noIndexer' ?
        <ButtonLink variant="secondary" size="small" href="/settings/subscriptions#sources-indexers">
          {t('manage:resourceSearch.openIndexers')}</ButtonLink> : undefined}>
        {codedText(result, 'error')}
      </Note> : null}
      {autoSearch && !versionsOnly && result ? <div className="sticky -top-4 z-10 flex gap-2 border-b border-separator-border bg-background-full md:-top-6">
        {[false, true].map(isReview => <AriaButton key={String(isReview)} type="button"
          aria-pressed={reviewsOpen === isReview} onPress={() => {
            setReviewsOpen(isReview);
            if (isReview && !reviewResult) loadReviews();
          }}
          className={`cursor-pointer border-b-2 px-3 py-2 text-body-2-medium ${reviewsOpen === isReview
            ? 'border-accent-500 text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}>
          {isReview ? t('catalog:actressCatalog.reviewsTab') : t('catalog:actressCatalog.magnetsTab')}
          {(!isReview || result.review_count != null) ? ` (${isReview ? reviews.length || result.review_count : result.items.length})` : ''}
        </AriaButton>)}
      </div> : null}
      {reviewsOpen && shown?.login_required ? <Note tone="neutral" action={<ButtonLink href="/sources#source-javdb" variant="secondary" size="small">
        {t('manage:sourceSettings.javdbSignIn')}</ButtonLink>}>{t('catalog:actressCatalog.reviewsLogin')}</Note> : null}
      {shown && !(shown.login_required && shown.warning_codes?.length === 1 &&
        shown.warning_codes[0] === 'labels.javdbPublic.commentsUnfetched') ? <ResourceWarningNotes result={shown} onRetry={retrySource} busy={reviewsOpen ? reviewAction.busy : action.busy} /> : null}
      {reviewsOpen ? <>
        {reviewAction.busy ? <Help role="status">{t('manage:resourceSearch.searching')}</Help> : null}
        {reviewAction.error ? <ErrorText>{reviewAction.error}</ErrorText> : null}
        {reviewResult?.error ? <ErrorText>{codedText(reviewResult, 'error')}</ErrorText> : null}
        {reviews.length ? <div className="flex flex-wrap items-center justify-between gap-2">
          <Help>{t('catalog:actressCatalog.reviewsLoaded', { loaded: reviews.length, total: result?.review_count })}</Help>
          {reviews.some(review => review.likes != null) && <Button type="button" size="small"
            aria-pressed={popular} variant={popular ? 'primary' : 'secondary'} onClick={() => setPopular(!popular)}>
            {t('catalog:organizer.popular')}</Button>}
          <Button type="button" size="small" aria-pressed={onlyLinks} variant={onlyLinks ? 'primary' : 'secondary'}
            disabled={!linkedReviews.length} onClick={() => setOnlyLinks(!onlyLinks)}>
            {t('catalog:actressCatalog.reviewsWithLinks')} ({linkedReviews.length})
          </Button>
        </div> : null}
        {!reviews.length && result?.review_count === 0 && !result.comments_failed ? <Help>{t('catalog:actressCatalog.reviewsEmpty')}</Help> : null}
        {(onlyLinks ? linkedReviews : reviews).map((review, index) => <article key={index}
          className="flex min-w-0 flex-col gap-2 border-b border-separator-border pb-4">
          <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-text-secondary">
            <time>{review.date}</time>{review.likes != null && <span>♥ {review.likes}</span>}
            {review.links.length ? <span className="rounded bg-status-lime-background px-2 py-0.5 text-status-lime-text">
              {t('catalog:actressCatalog.attachmentCount', { count: review.links.length })}
            </span> : null}
          </div>
          <p className="wrap-anywhere whitespace-pre-wrap text-body-2-regular text-text-primary">{review.content}</p>
          {review.links.map(link => <div key={link.id}>{resourceRow(link.uri, link.name,
            ['JavDB', t('catalog:actressCatalog.reviewsTab'), link.size, review.date].filter(Boolean).join(' · '),
            [link.protocol.toUpperCase()])}</div>)}
        </article>)}
      </> : <>
      {result?.state === 'ready' && !result.items.length ? <Help role="status">
        {result.source_failures?.length || result.retry_sources?.length
          ? t('manage:resourceSearch.noResultsFromAvailable') : t('manage:resourceSearch.noResults')}
      </Help> : null}
      {!versionsOnly && result?.items.length ? <div className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap">
        <select className="rounded-lg bg-background-secondary-default px-2 text-xs" value={sort}
          aria-label={t('catalog:organizer.recommend')} onChange={event => setSort(event.currentTarget.value)}>
          {['recommend', 'recent', 'size'].map(key => <option key={key} value={key}>{t('catalog:organizer.' + key)}</option>)}
        </select>
        {Object.entries(editions).map(([key, label]) => <AriaButton key={key} type="button" aria-pressed={edition === key}
          className={`shrink-0 cursor-pointer rounded-full border px-3 py-1 text-xs ${edition === key
            ? 'border-accent-500 bg-accent-500/10 text-text-primary' : 'border-separator-border text-text-secondary hover:text-text-primary'}`}
          onPress={() => setEdition(key)}>{label}</AriaButton>)}
      </div> : null}
      {result?.items.length && !matches?.length ? <Help>{t('catalog:actressCatalog.noMatch')}</Help> : null}
      {matches?.length ? <ul className="flex min-w-0 flex-col gap-3">
        {matches.map(({ item, tags }) => autoSearch ? <li key={item.id}>
          {resourceRow(item.uri, item.name, [
            item.size > 0 ? `${(item.size / 1024 ** 3).toFixed(2)} GiB` : t('manage:resourceSearch.sizeNotFound'),
            item.date, item.codec, 'JavDB',
          ].filter(Boolean).join(' · '), tags.map(tag => editions[tag]))}
        </li> : <li key={item.id} className={`flex min-w-0 flex-col gap-2 rounded-xl border p-3 transition-colors sm:p-4 xl:flex-row xl:items-center xl:justify-between ${selectedUri === item.uri ? 'border-accent-500 bg-accent-500/10' : 'border-separator-border bg-background-secondary-default hover:border-accent-500/60'}`}>
          <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">{tags.map(tag =>
            <span key={tag} className="rounded bg-accent-500/10 px-2 py-0.5 text-xs font-medium text-text-primary">{editions[tag]}</span>)}
            <p className="min-w-0 break-all text-body-2-medium text-text-primary">{item.name}</p></div>
          <Help>{[item.size > 0 ? `${(item.size / 1024 ** 3).toFixed(2)} GiB` : t('manage:resourceSearch.sizeNotFound'), item.seeders >= 0 ? t('manage:resourceSearch.seeders', { count: item.seeders }) : t('manage:resourceSearch.seedersNotFound'),
            item.resolution ? `${item.resolution}p` : '', item.codec, item.chinese ? t('manage:shared.chineseSubs') : '',
            item.uncensored ? t('manage:shared.uncensored') : ''].filter(Boolean).join(' · ')}
            {item.origins.map(origin => <span key={origin} className="inline-flex items-center gap-1.5"> · <ScrapeSourceLabel source={resourceSourceKey(origin)} label={origin} /></span>)}</Help>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button type="button" size="small" variant={selectedUri === item.uri ? 'primary' : 'secondary'} onClick={() => {
            choose(item.uri, searched); setLocalSelection(item.uri);
          }}>{(selectedUri ?? localSelection) === item.uri ? t('manage:resourceSearch.magnetFilled') : t('manage:resourceSearch.useTorrent')}</Button></div>
        </li>)}
      </ul> : null}
      </>}
    </form>
  );
}
