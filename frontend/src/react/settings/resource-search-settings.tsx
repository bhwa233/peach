import { clearResourceCache } from '../wants/resource-cache';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/base/buttons/button';
import { SettingsRow } from '@/components/application/settings/settings-rows';
import { apiGet, apiSend, errorMessage } from '../../api';
import { t } from '../../i18n';
import { SCRAPING_CHECK_URL, type Check } from '../scraping/scraping';
import { sourceDisplayName } from '../wants/resource-display';
import { ErrorText, Footer, Help, Rows, Section } from './section';
import { busyProps, useAction } from './use-action';

const endpoint = '/api/configuration/resource-search';
const limits = { parallel: [1, 4], works: [1, 4], timeout: [2, 30], total: [3, 60] } as const;
const toggles = ['stale', 'progressive', 'prefer_hd', 'reviews'] as const;
type Options = { sources: string[] } & Record<keyof typeof limits, number> & Record<typeof toggles[number], boolean>;
const label = (key: string) => t('settings:resourceSearch.' + key);

export function ResourceSearchSettings({ receipt }: { receipt(text: string): void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: [endpoint], queryFn: ({ signal }) => apiGet<Options>(endpoint, signal) });
  const [draft, edit] = useState<Options>();
  const [reports, report] = useState<Record<string, string>>({});
  const action = useAction();
  const options = draft ?? query.data;
  if (!options) return query.error ? <ErrorText>{errorMessage(query.error)}</ErrorText> : null;
  const valid = options.sources.length > 0 && (Object.keys(limits) as (keyof typeof limits)[]).every(key =>
    Number.isInteger(options[key]) && options[key] >= limits[key][0] && options[key] <= limits[key][1]);
  const check = (source: string) => void action.run(source, signal =>
    apiSend<{ results: Check[] }>(SCRAPING_CHECK_URL, { source, lookup: true }, 'POST', signal),
    response => report(previous => ({ ...previous, [source]: label(response.results.some(row => row.ok && row.kind !== 'unchecked') ? 'online' : 'failed') })));
  const save = () => void action.run('save', signal => apiSend<Options>(endpoint, options, 'POST', signal), next => {
    clearResourceCache();
    client.setQueryData([endpoint], next);
    edit(undefined);
    for (const key of ['work-resources', 'want-magnets']) void client.invalidateQueries({ queryKey: [key] });
    receipt(t('settings:shared.settingsSaved'));
  });
  return <Section title={label('title')}>
    <Help>{label('description')}</Help>
    <Rows>
      {['manko', 'javdb', 'sukebei', 'javbus'].map(source => <SettingsRow key={source} label={sourceDisplayName(source)}>
        <div className="flex items-center gap-3">
          <span role="status" className="text-xs text-text-secondary">{reports[source]}</span>
          <Button size="small" variant="secondary" disabled={!!action.busy} {...busyProps(action.busy === source)}
            onClick={() => check(source)}>{label('check')}</Button>
          <input type="checkbox" aria-label={sourceDisplayName(source)} checked={options.sources.includes(source)}
            onChange={e => edit({ ...options, sources: e.target.checked ? [...options.sources, source] : options.sources.filter(k => k !== source) })} />
        </div>
      </SettingsRow>)}
      {(Object.keys(limits) as (keyof typeof limits)[]).map(key => <SettingsRow key={key} label={label(key)}>
        <input type="number" className="w-20 rounded-lg border border-separator-border bg-transparent p-2 text-right"
          aria-label={label(key)} min={limits[key][0]} max={limits[key][1]} value={options[key] || ''}
          onChange={e => edit({ ...options, [key]: Number(e.target.value) })} />
      </SettingsRow>)}
      {toggles.map(key => <SettingsRow key={key} label={label(key)}>
        <input type="checkbox" aria-label={label(key)} checked={options[key]}
          onChange={e => edit({ ...options, [key]: e.target.checked })} />
      </SettingsRow>)}
    </Rows>
    {!valid && <ErrorText>{label('invalid')}</ErrorText>}
    {action.error && <ErrorText>{action.error}</ErrorText>}
    <Footer><Button disabled={!draft || !valid || !!action.busy} {...busyProps(action.busy === 'save')} onClick={save}>
      {t('settings:shared.saveSettings')}</Button></Footer>
  </Section>;
}
