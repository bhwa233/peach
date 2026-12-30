import { useEffect, useState, type RefObject } from 'react';

// Share observers across date groups. Once loaded, preserve the image and its crop.
const observers = new Map<number, IntersectionObserver>();
const listeners = new WeakMap<Element, (entry: IntersectionObserverEntry) => void>();

export function useNearArt(ref: RefObject<HTMLElement | null>, margin = 240, immediate = false) {
  const [near, setNear] = useState(immediate || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const node = ref.current;
    if (near || !node) return;
    let observer = observers.get(margin);
    if (!observer) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) listeners.get(entry.target)?.(entry);
      }, { rootMargin: margin + 'px 0px' });
      observers.set(margin, observer);
    }
    let timer: number | undefined;
    listeners.set(node, entry => {
      window.clearTimeout(timer);
      if (!entry.isIntersecting) return;
      const { top, bottom } = entry.boundingClientRect;
      if (margin && top < window.innerHeight && bottom > 0) setNear(true);
      else timer = window.setTimeout(() => setNear(true), 100);
    });
    observer.observe(node);
    return () => {
      window.clearTimeout(timer);
      listeners.delete(node);
      observer.unobserve(node);
    };
  }, [ref, near, margin]);
  return near;
}
