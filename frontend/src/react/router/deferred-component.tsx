/* 可选常驻面与页面内组件按需装载：首帧不等待，打开或后台空闲时再取 chunk；已装载后同步画出。 */
import { useEffect, useState, type ComponentType } from 'react';

interface LoadableChunk<M> {
  loaded(): M | null;
  preload(): Promise<M>;
}

export function DeferredComponent<M, P extends object>({ chunk, pick, props, when = true }: {
  chunk: LoadableChunk<M>;
  pick(module: M): ComponentType<P>;
  props: P;
  when?: boolean;
}) {
  const [Component, setComponent] = useState<ComponentType<P> | null>(() => {
    const module = chunk.loaded();
    return module ? pick(module) : null;
  });
  useEffect(() => {
    if (!when || Component) return;
    let live = true;
    void chunk.preload().then(() => {
      if (!live) return;
      const module = chunk.loaded();
      if (module) setComponent(() => pick(module));
    }).catch(() => {});
    return () => { live = false };
  }, [chunk, pick, Component, when]);
  if (!when || !Component) return null;
  return <Component {...props} />;
}
