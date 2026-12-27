/* 缺少封面的补齐提示：按需装载，不把补齐动作和设置控件带进目录入口。 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/base/buttons/button';
import { LinkButton } from '@/components/base/buttons/link-button';
import { RiArrowRightLine, RiCloseLine } from '@remixicon/react';
import { cx } from '@/utils/cx';

import { apiSend, errorMessage } from '../../api';
import { Note } from '../components/note';
import { queryClient } from '../query';
import {
  DISCONNECTED_TEXT, fetchLibraryProcessing, LIBRARY_PROCESSING_KEY, LIBRARY_PROCESSING_URL,
  processingActive, type LibraryProcessingCommand, type LibraryProcessingData,
} from './library-processing';
import { ProcessingActions } from './processing-actions';
import { busyProps } from '../settings/use-action';
import { jobText } from '../../core/server-text';
import { t } from '../../i18n';
import { appSettingsStore } from '../../appearance/settings';

export function LibraryCompletionPrompt({ assetIds, onComplete, className = 'mb-4' }: {
  assetIds: number[]; onComplete?(): void; className?: string;
}) {
  const settings = appSettingsStore();
  useSyncExternalStore(settings.subscribe, settings.version);
  if (settings.value.completionPrompt === false || !assetIds.length) return null;
  return <Completion assetIds={assetIds} onComplete={onComplete} className={className} />;
}

function Completion({ assetIds, onComplete, className }: {
  assetIds: number[]; onComplete?(): void; className: string;
}) {
  /* 只读缓存：这个键的轮询由壳里常驻的停靠栏一处驱动（`use-library-processing.ts`）。 */
  const job = useQuery({ queryKey: LIBRARY_PROCESSING_KEY,
    queryFn: ({ signal }) => fetchLibraryProcessing(signal) });
  const [started, setStarted] = useState<string | null>(null);
  const [outcome, setOutcome] = useState('');
  const completed = useRef<string | null>(null);
  const start = useMutation({
    mutationFn: (command: LibraryProcessingCommand) =>
      apiSend<LibraryProcessingData>(LIBRARY_PROCESSING_URL, { ...command, asset_ids: assetIds }),
    onSuccess: next => {
      setStarted(next.job_id || null);
      queryClient.setQueryData(LIBRARY_PROCESSING_KEY, next);
      void queryClient.invalidateQueries({ queryKey: LIBRARY_PROCESSING_KEY });
    },
  });
  const state = job.data;
  useEffect(() => {
    if (!state || !started || state.job_id !== started || processingActive(state)
      || completed.current === started) return;
    completed.current = started;
    if (state.status === 'complete') {
      setOutcome(t('manage:completionPrompt.done', { count: state.covers || 0 }));
    }
    void queryClient.invalidateQueries({ queryKey: ['catalog-grid'] });
    onComplete?.();
  }, [state, started, onComplete]);
  // 运行时保留缺图数量；新范围等待当前任务结束，不隐式追加或替换。
  const busy = start.isPending || processingActive(state);
  const problem = start.error ? errorMessage(start.error) : job.error ? DISCONNECTED_TEXT
    : started && state?.job_id === started && state.status === 'failed' ? jobText(state, 'error') || t('manage:completionPrompt.failed') : '';
  const later = processingActive(state) ? t('manage:completionPrompt.afterCurrentTask') : '';
  const summary = t('manage:completionPrompt.missingCovers', { count: assetIds.length, tail: later || t('manage:completionPrompt.tailMetadata') });
  const message = problem || (start.isPending ? t('manage:completionPrompt.starting') : outcome || summary);
  const dismiss = () => { const settings = appSettingsStore(); settings.value.completionPrompt = false; settings.save() };
  const actions = <div className="flex flex-wrap items-center gap-2">
      <ProcessingActions busy={busy} onRun={command => {
        if (busy) return;
        setOutcome('');
        start.mutate(command);
      }} />
      <Button variant="ghost" size="small" iconOnly leadingIcon={RiCloseLine} data-completion-dismiss=""
        aria-label={t('manage:completionPrompt.dismiss')} title={t('manage:completionPrompt.dismiss')} onClick={dismiss} />
    </div>;
  return <section aria-label={t('manage:completionPrompt.regionLabel')} aria-live="polite" data-library-completion="" className={cx('@container', className)}>
    <Note tone={problem ? 'warning' : 'neutral'} action={actions}>
      {message}{' '}<LinkButton href="/data-cleanup#libraryProcessing" size="small" trailingIcon={RiArrowRightLine}>
      {problem ? t('manage:completionPrompt.openScanFetch') : t('manage:completionPrompt.viewDetails')}
    </LinkButton></Note>
  </section>;
}
