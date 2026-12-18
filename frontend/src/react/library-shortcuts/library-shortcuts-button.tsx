/* 收藏与保存筛选的入口键：弹层和表格按需装载，首屏只留这枚图标键。 */
import { useState } from 'react';
import { FilterIconButton } from '../components/filter-glass';
import { spriteGlyph } from '../components/sprite-glyph';
import { DeferredComponent } from '../router/deferred-component';
import { routeChunk } from '../router/route-chunk';
import { t } from '../../i18n';

const dialogChunk = routeChunk(() => import('./shortcut-controls'));
const pickDialog = (module: typeof import('./shortcut-controls')) => module.LibraryShortcutsDialog;
const Star = spriteGlyph('star');

export function LibraryShortcuts({ currentHref, kind }: { currentHref?: () => string; kind?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <span data-shortcuts-entry=""><FilterIconButton data-shortcuts-trigger="" label={t('settings:favoritesPanel.title')} icon={Star}
      aria-haspopup="dialog" aria-expanded={open} onPress={() => setOpen(true)} /></span>
    <DeferredComponent chunk={dialogChunk} pick={pickDialog}
      props={{ open, onOpenChange: setOpen, currentHref, kind }} when={open} />
  </>;
}
