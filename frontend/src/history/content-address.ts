import { overlayMatch } from './overlay';

const fields = ['play', 'detail', 'post', 'queue', 'queueKey', 'panel', 'playTime'];
const relative = (url: URL) => url.pathname + url.search + url.hash;

/** 在地址栏里保留背景页，内部仍把播放、帖子和在线详情交给各自的路由。 */
export function contentAddress(path: string, base: string) {
  const target = new URL(path, location.origin);
  const match = overlayMatch(target.pathname, target.search);
  if (!match) return null;
  const url = new URL(base, location.origin);
  const p = url.searchParams;
  const panel = p.get('panel');
  fields.forEach(key => p.delete(key));
  const back = relative(url);
  const item = match.target;
  if (item.kind === 'jav') p.set('detail', item.code);
  else if (item.kind === 'follow') p.set('post', String(item.id));
  else {
    p.set('play', String(item.kind === 'queue' ? item.item : item.id));
    if (item.kind === 'queue') {
      p.set('queue', item.queue);
      p.set('queueKey', String(item.key));
    }
    if (panel) p.set('panel', panel);
  }
  const seconds = target.searchParams.get('t');
  if (seconds) p.set('playTime', seconds);
  return { back, address: relative(url), kind: item.kind === 'queue' ? 'item' : item.kind };
}

export function readContent(href: string) {
  const url = new URL(href, location.origin);
  const p = url.searchParams;
  const key = p.has('play') ? 'play' : p.has('post') ? 'post' : p.has('detail') ? 'detail' : null;
  if (!key) return null;
  const id = p.get(key)!;
  if (!(key === 'detail' ? /^[A-Za-z0-9_-]{2,64}$/ : /^[1-9]\d*$/).test(id)) return null;
  const path = new URL(({ play: '/assets/', post: '/posts/', detail: '/works/' })[key] + id, location.origin);
  const queue = p.get('queue');
  if (key === 'play' && queue && ['mix','parts','editions','playlist','filter'].includes(queue) && p.has('queueKey'))
    path.searchParams.set(queue, p.get('queueKey')!);
  if (p.has('playTime')) path.searchParams.set('t', p.get('playTime')!);
  const parsed = contentAddress(relative(path), href);
  return parsed && { ...parsed, path };
}

const cardSelector = '[data-media-card]';
const cardKey = (node?: HTMLElement) => node?.dataset.id || node?.dataset.followItem ||
  node?.dataset.onlineWork || node?.dataset.rectangleKey;

export function capturePosition() {
  const cards = Array.from(document.querySelectorAll<HTMLElement>(cardSelector));
  const anchor = document.activeElement?.closest<HTMLElement>(cardSelector) ||
    cards.find(card => card.getBoundingClientRect().bottom > 0);
  const index = anchor ? cards.indexOf(anchor) : -1;
  return { y: window.scrollY, top: anchor?.getBoundingClientRect().top ?? 0,
    keys: index < 0 ? [] : [anchor, cards[index + 1], cards[index - 1]].map(cardKey).filter(Boolean) };
}

/** 冷启动或列表数据变化后，等卡片挂上再定位。用户自行滚动时立即让出。 */
export function restorePosition(position: ReturnType<typeof capturePosition>, current: () => boolean) {
  const events = new AbortController();
  const stop = () => events.abort();
  for (const event of ['wheel', 'touchstart', 'keydown']) {
    window.addEventListener(event, stop, { once: true, signal: events.signal });
  }
  const start = performance.now();
  const find = () => {
    if (events.signal.aborted || !current()) return stop();
    const cards = Array.from(document.querySelectorAll<HTMLElement>(cardSelector));
    const anchor = position.keys.map(key => cards.find(card => cardKey(card) === key)).find(Boolean);
    if (!anchor && performance.now() - start < 4000 && (position.keys.length || document.body.scrollHeight < position.y + innerHeight)) {
      window.setTimeout(find, 100);
      return;
    }
    window.scrollTo({ top: anchor ? window.scrollY + anchor.getBoundingClientRect().top - position.top : position.y, behavior: 'instant' });
    stop();
  };
  requestAnimationFrame(() => requestAnimationFrame(find));
}
