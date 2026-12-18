/* 筛选字段的触发键与弹出容器：单独成文件，让普通下拉菜单不携带表格列筛选的查询与复选框。 */
import { useContext, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Popover } from 'react-aria-components';
import { Button } from '@/components/base/buttons/button';
import { LinkButton } from '@/components/base/buttons/link-button';
import { MenuChevron } from './menu-chevron';
import { MENU_POPOVER_SURFACE } from '@/components/base/dropdown/menu-styles';
import { cx } from '@/utils/cx';
import { ToolbarFieldDrag } from './column-filter-context';
import { FILTER_TOOLBAR_POPOVER_OFFSET } from './filter-glass';
import { t } from '../../i18n';

export function ColumnFilterPopover({ id, label, triggerLabel, triggerButton, copyKey, active, view, toolbar, shouldCloseOnInteractOutside, children }: {
  id: string; label: string; triggerLabel?: string; triggerButton?: boolean; copyKey?: string; active: boolean;
  orderKey?: string;
  toolbar?: boolean;
  view?: { anchor: boolean; onPointerEnter(event: PointerEvent<HTMLButtonElement>): void; onOpenChange(open: boolean): void };
  shouldCloseOnInteractOutside?(element: Element): boolean;
  children(close: () => void): ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const inToolbar = toolbar || !!view;
  const drag = useContext(ToolbarFieldDrag);
  const changeOpen = (next: boolean) => { setOpen(next); view?.onOpenChange(next) };
  const Trigger = inToolbar ? 'button' : triggerButton ? Button : LinkButton;
  const appearance = inToolbar ? {} : {
    variant: active ? 'primary' as const : 'secondary' as const,
    size: triggerButton ? 'small' as const : 'xs' as const,
    trailingIcon: MenuChevron,
  };
  return <>
    <Trigger {...appearance} {...(inToolbar ? drag : null)} ref={trigger} type="button" data-filter-field={inToolbar ? '' : undefined}
      data-inline-popover-trigger={!inToolbar && !triggerButton ? '' : undefined}
      data-table-column-filter={id} data-filter-active={active ? '' : undefined}
      data-catalog-view={inToolbar ? id : undefined} data-glide-anchor={view?.anchor ? '' : undefined}
      data-entity-press={inToolbar ? '' : undefined} onPointerEnter={view?.onPointerEnter}
      className={inToolbar ? undefined : 'min-w-0 max-w-full justify-start [&>span]:min-w-0'}
      aria-label={triggerLabel ?? t('catalog:columnFilter.label', { column: label })} aria-haspopup="dialog" aria-expanded={open}
      onKeyDown={inToolbar ? drag?.onKeyDown : event => {
        if (event.altKey || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        event.stopPropagation();
        changeOpen(true);
      }}
      onClick={event => { if (event.altKey) return; event.stopPropagation(); changeOpen(true) }}>
      <span className="truncate" data-copy-key={copyKey}>{label}</span>
    </Trigger>
    <Popover triggerRef={trigger} isOpen={open} onOpenChange={changeOpen} placement="bottom start" offset={inToolbar ? FILTER_TOOLBAR_POPOVER_OFFSET : 4}
      shouldCloseOnInteractOutside={shouldCloseOnInteractOutside}
      className={cx(MENU_POPOVER_SURFACE, 'peach-react w-80 overflow-hidden p-0')}>
      {children(() => changeOpen(false))}
    </Popover>
  </>;
}
