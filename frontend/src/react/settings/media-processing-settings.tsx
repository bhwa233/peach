/* 播放时整片与 HLS 转码的编解码方式与画质上限。 */
import { useQuery } from '@tanstack/react-query';
import { RiCodeSSlashLine, RiCpuLine } from '@remixicon/react';
import { SettingsRow } from '@/components/application/settings/settings-rows';
import { Select, SelectItem } from '../components/select';

import { apiSend, errorMessage } from '../../api';
import { queryClient } from '../query';
import {
  MEDIA_PROCESSING_KEY, MEDIA_PROCESSING_URL, fetchMediaProcessing, type MediaProcessingPolicy,
} from '../settings-panel/settings-data';
import { TaskProgress } from '../components/task-progress';
import { ErrorText, Rows, Section, Stack } from './section';
import { useAction } from './use-action';
import { t } from '../../i18n';

/** 画质上限的档位，与服务端 `PLAYBACK_QUALITY_CHOICES` 一致；0 是原画。 */
const QUALITY_CHOICES = [0, 1080, 720, 480];

export function PlaybackTranscodeSettings({ receipt }: { receipt(message: string): void }) {
  const policy = useQuery({ queryKey: MEDIA_PROCESSING_KEY, queryFn: ({ signal }) => fetchMediaProcessing(signal) });
  const action = useAction();
  const error = action.error || (policy.error ? errorMessage(policy.error) : '');
  const blocked = !policy.data || policy.isFetching || !!action.busy;
  return (
    <Section guide="transcode" title={t('settings:transcoding.title')}>
      <Rows>
        <SettingsRow label={t('settings:transcoding.mode')}>
          <div id="playbackAccelerationSetting">
            <Select aria-label={t('settings:transcoding.mode')} selectedKey={policy.data?.playback_acceleration || 'auto'}
              isDisabled={blocked}
              onSelectionChange={(mode) => {
                if (mode === null) return;
                void action.run('playback_acceleration', (signal) => apiSend<MediaProcessingPolicy>(MEDIA_PROCESSING_URL,
                  { playback_acceleration: String(mode) }, 'POST', signal), (saved) => {
                  queryClient.setQueryData(MEDIA_PROCESSING_KEY, saved);
                  receipt(t('settings:playbackTranscode.saved'));
                });
              }}>
              <SelectItem id="auto" glyph={RiCpuLine}>{t('settings:videoProcessing.autoHardwareFirst')}</SelectItem>
              <SelectItem id="software" glyph={RiCodeSSlashLine}>{t('settings:playbackTranscode.software')}</SelectItem>
            </Select>
          </div>
        </SettingsRow>
        <SettingsRow label={t('settings:transcoding.quality')} description={t('settings:transcoding.qualityHelp')}>
          <div id="playbackQualitySetting">
            <Select aria-label={t('settings:transcoding.quality')} selectedKey={String(policy.data?.playback_max_height ?? 0)}
              isDisabled={blocked}
              onSelectionChange={(key) => {
                if (key === null) return;
                void action.run('playback_max_height', (signal) => apiSend<MediaProcessingPolicy>(MEDIA_PROCESSING_URL,
                  { playback_max_height: Number(key) }, 'POST', signal), (saved) => {
                  queryClient.setQueryData(MEDIA_PROCESSING_KEY, saved);
                  receipt(t('settings:playbackTranscode.qualitySaved'));
                });
              }}>
              {QUALITY_CHOICES.map((height) => <SelectItem key={height} id={String(height)}>
                {height ? t('settings:transcoding.qualityHeight', { height }) : t('settings:transcoding.original')}
              </SelectItem>)}
            </Select>
          </div>
        </SettingsRow>
      </Rows>
      {action.busy ? <Stack divided><TaskProgress embedded kind="gather" label={t('settings:shared.saving')} /></Stack> : null}
      {error ? <Stack divided><ErrorText>{error}</ErrorText></Stack> : null}
    </Section>
  );
}
