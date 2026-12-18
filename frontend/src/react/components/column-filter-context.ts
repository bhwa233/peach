import { createContext, type ComponentProps } from 'react';

export type ToolbarFieldDragProps = Pick<ComponentProps<'button'>, 'style' | 'aria-keyshortcuts' | 'onPointerDown'
  | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture' | 'onKeyDown' | 'onDragStart'> & {
    'data-tab': string; 'data-dragging'?: '';
  };
export const ToolbarFieldDrag = createContext<ToolbarFieldDragProps | null>(null);

export const outsideTableDateBound = (element: Element): boolean =>
  !element.closest('[data-trigger="table-date-bound"]');
