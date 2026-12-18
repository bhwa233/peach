/* 目录筛选条上的「文件夹视图」切换键：只依赖路由与地址，不把文件夹树一起带进首屏。 */
import { useContext } from 'react';
import { useInRouterContext, useLocation } from 'react-router';
import { RiFolder3Line } from '@remixicon/react';
import { IconButton } from '@/components/base/buttons/icon-button';
import { isCatalogPath } from '@peach/legacy/core';
import { ShellActionsContext } from '../router/router';
import { folderHref } from './catalog-folders';
import { t } from '../../i18n';

export function FolderBrowseToggle() {
  return useInRouterContext() ? <FolderBrowseControl /> : null;
}

function FolderBrowseControl() {
  const address = useLocation();
  const actions = useContext(ShellActionsContext);
  if (!isCatalogPath(address.pathname) && !/^\/(performers|creators|studios|series|agencies|tags)\/[^/]+$/.test(address.pathname)) return null;
  const params = new URLSearchParams(address.search);
  const active = params.get('browse') === 'folders' || !!params.get('folder');
  return <IconButton size="small" data-folder-mode-toggle="" aria-label={t('catalog:catalogFolders.folderMode')} title={t('catalog:catalogFolders.folderMode')} aria-pressed={active}
    icon={RiFolder3Line}
    onClick={() => actions?.navigate(folderHref(address,
      active ? { browse: null, folder: null, folder_recursive: null } : { browse: 'folders' }))} />;
}
