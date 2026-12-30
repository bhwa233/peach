import { useMemo, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { PaginationState, SortingState } from '@tanstack/react-table';
import { useRememberedPageSize } from '../components/page-size-preferences';

import { filterSearch, patchFilters } from '../use-url-filter';
import { peachHistory } from '../../history';

export interface CatalogListPosition {
  sorting: SortingState;
  pagination: PaginationState;
  filters: Record<string, string>;
}

function readPosition(search: string, defaultSize: number): CatalogListPosition {
  const params = new URLSearchParams(search);
  const page = Number(params.get('page'));
  const size = Number(params.get('pageSize'));
  const order = params.get('tableSort')?.match(/^(name|dur|size|new|release|rating|o|plays|played)-(asc|desc)$/);
  const filters: Record<string, string> = {};
  if (params.get('tableQuery')) filters.table_q = params.get('tableQuery')!;
  if (params.get('tableFilters')) filters.column_filters = params.get('tableFilters')!;
  return { filters, sorting: order ? [{ id: order[1]!, desc: order[2] === 'desc' }] : [],
    pagination: { pageIndex: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0,
      pageSize: [10,20,50,100,200].includes(size) ? size : defaultSize } };
}

export const getCatalogListPosition = () => readPosition(filterSearch(), 20);

export function useCatalogListPosition() {
  const search = useSyncExternalStore(peachHistory.listen, filterSearch);
  const [pageSize, rememberSize] = useRememberedPageSize('catalog');
  const position = useMemo(() => readPosition(search, pageSize), [search, pageSize]);
  const setPosition: Dispatch<SetStateAction<CatalogListPosition>> = update => {
    const next = typeof update === 'function' ? update(position) : update;
    const order = next.sorting[0];
    const push = next.pagination.pageIndex !== position.pagination.pageIndex &&
      next.filters === position.filters && next.sorting === position.sorting;
    const url = location.href;
    queueMicrotask(() => {
      if (location.href !== url) return;
      patchFilters({
        page: next.pagination.pageIndex ? String(next.pagination.pageIndex + 1) : '',
        pageSize: String(next.pagination.pageSize),
        tableSort: order ? order.id + (order.desc ? '-desc' : '-asc') : '',
        tableQuery: next.filters.table_q || '',
        tableFilters: next.filters.column_filters || '',
      }, push);
      rememberSize(next.pagination.pageSize);
    });
  };
  return [position, setPosition] as const;
}
