import { useLayoutEffect, useRef } from 'react';
import { useStore } from './store';

export function useTabScroll<T extends HTMLElement>(path: string, mode: 'reading' | 'editor' | 'raw', enabled = true) {
  const ref = useRef<T>(null);
  const scroll = useStore((s) => s.tabs.find((tab) => tab.path === path)?.scroll);

  // Leer antes de retirar el DOM y restaurar antes de pintar. Los saltos explícitos
  // de búsqueda y enlaces se aplican después, en los efectos de cada vista.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element || !scroll) return;
    if (mode !== 'editor') restore();
    return () => {
      scroll[mode] = element.scrollTop;
    };
  }, [scroll, mode, enabled]);

  function restore() {
    if (ref.current && scroll) ref.current.scrollTop = scroll[mode] ?? 0;
  }

  return { ref, restore };
}
