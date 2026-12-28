import { fmtClock } from '@peach/legacy/core';

export interface SeekPreview {
  show(ratio: number, duration: number): void;
  hide(): void;
  dispose(): void;
}

/** 指针和触摸拖动时只显示目标时间，贴近进度条两端时让时间标签留在条内。 */
export function createSeekPreview(host: HTMLElement, inset = 0): SeekPreview {
  const preview = document.createElement('div');
  preview.className = 'vjs-peach-seek-preview';
  preview.dataset.playerSeekPreview = '';
  preview.hidden = true;
  const label = document.createElement('span');
  label.className = 'mono';
  preview.append(label);
  host.append(preview);
  return {
    show(ratio, duration) {
      const position = Math.min(1, Math.max(0, ratio));
      label.textContent = fmtClock(position * duration);
      preview.hidden = false;
      const track = host.getBoundingClientRect().width;
      const edge = Math.min(track / 2, inset + preview.offsetWidth / 2);
      preview.style.left = `${Math.min(track - edge, Math.max(edge, position * track))}px`;
    },
    hide() { preview.hidden = true },
    dispose() { preview.remove() },
  };
}
