import { useEffect } from 'react';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { ApiError, errorMessage } from '../../api';
import { t } from '../../i18n';
import { busyProps } from '../settings/busy-props';
import { Note } from './note';

export function QueryErrorNote({ titleKey, query, reason, className }: {
  titleKey: `${string}:${string}`;
  query: { error: unknown; isFetching: boolean; refetch(options?: { cancelRefetch: boolean }): Promise<unknown> };
  reason?: string;
  className?: string;
}) {
  const message = reason ?? errorMessage(query.error);
  const error = query.error;
  const body = error instanceof ApiError ? error.body as Record<string, unknown> | null : null;
  const javdbLogin = body?.message_code === 'errors.javdb.loginRequired';
  useEffect(() => {
    if (!javdbLogin) return;
    const channel = new BroadcastChannel('peach-javdb-session');
    channel.onmessage = () => { void query.refetch({ cancelRefetch: false }) };
    return () => channel.close();
  }, [javdbLogin, query]);
  // serverText 会过滤纯英文的上游错误，原始响应里仍可能带有 HTTP 401。
  const unauthorized = (error instanceof ApiError && error.status === 401)
    || javdbLogin
    || /\bHTTP 401\b/.test(message)
    || (body && ['message', 'detail', 'error'].some(key => {
      const value = body[key];
      return typeof value === 'string' && /\bHTTP 401\b/.test(value);
    }));
  const retry = (
    <Button size="small" {...busyProps(query.isFetching)}
      onClick={() => { if (!query.isFetching) void query.refetch({ cancelRefetch: false }) }}>
      <span data-copy-key="shell.shared.retry">{t('shell:shared.retry')}</span>
    </Button>
  );
  return <Note tone="error" className={className} title={<span data-copy-key={titleKey.replace(':', '.')}>{t(titleKey)}</span>} action={
    unauthorized ? <div className="flex flex-wrap gap-2">
      {javdbLogin ? <ButtonLink size="small" href="https://javdb.com/login" target="_blank" rel="noopener noreferrer">
        {t('manage:sourceSettings.javdbSignIn')}
      </ButtonLink> : null}
      <ButtonLink size="small" variant="secondary" href="/sources" target={javdbLogin ? '_blank' : undefined} rel="noopener">{t('shell:routeTitle.sources')}</ButtonLink>
      {retry}
    </div> : retry
  }>{message}{javdbLogin ? <><br />{t('manage:sourceSettings.javdbSessionHint')}</> : null}</Note>;
}
