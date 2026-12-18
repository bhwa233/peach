/* 列级筛选面板按需装载：侧栏分组与排序字段展开时再取，不把日期、滑块等控件带进首屏。 */
import type { ComponentProps } from 'react';
import { DeferredComponent } from '../router/deferred-component';
import { routeChunk } from '../router/route-chunk';

type FilterProps = ComponentProps<typeof import('./catalog-column-filter').CatalogColumnFilter>;
type RangeProps = ComponentProps<typeof import('./catalog-column-filter').CatalogColumnRangeFilter>;

const chunk = routeChunk(() => import('./catalog-column-filter'));
const pickFilter = (module: typeof import('./catalog-column-filter')) => module.CatalogColumnFilter;
const pickRange = (module: typeof import('./catalog-column-filter')) => module.CatalogColumnRangeFilter;

export function LazyCatalogColumnFilter(props: FilterProps) {
  return <DeferredComponent chunk={chunk} pick={pickFilter} props={props} />;
}

export function LazyCatalogColumnRangeFilter(props: RangeProps) {
  return <DeferredComponent chunk={chunk} pick={pickRange} props={props} />;
}
