import { t } from '../../i18n';
export const JAV_TABS = [['discover', t('catalog:javTabs.discover')], ['online', t('catalog:javTabs.online')], ['releases', t('catalog:javTabs.newReleases')], ['popular', t('catalog:javTabs.popular')], ['wants', t('catalog:javTabs.wants')]] as const;
export const javTab = (value: string | null) => value === 'library' || JAV_TABS.some(([key]) => key === value) ? value! : 'discover';
export const javPath = (tab: string) => javTab(tab) === 'library' ? '/?type=jav' : `/discover?tab=${tab}`;
export function javLibraryPath(search: string) {
  const params = new URLSearchParams(search);
  params.delete('tab'); params.set('type', 'jav');
  return '/?' + params;
}
/** 页头筛选框的名称；馆藏用顶栏搜索，没有。在线目录的框只筛取回的这一页。 */
export const JAV_SEARCH_LABELS: Record<string, string> = { popular: t('catalog:javTabs.filterPopular'), releases: t('catalog:javSearch.filterReleases'), discover: t('catalog:javSearch.filterRecommended'), wants: t('catalog:javSearch.filterWants'), online: t('catalog:javSearch.filterOnlinePage') };
