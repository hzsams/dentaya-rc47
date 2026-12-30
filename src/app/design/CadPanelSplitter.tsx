'use client';
import UiNode from '@/lib/i18n/UiNode';

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '@/lib/i18n';

const STORAGE = 'dentaya:cad-inspector-size:v1';
const min = 250;
const max = 460;
const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)));

/** Resize the shared dock or the floating inspector without changing model state. */
export default function CadPanelSplitter({ docked }: { docked: boolean }) {
  const {locale} = useTranslation();
  const grip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; start: number; width: number; original: number | null } | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [actual, setActual] = useState(min);
  useLayoutEffect(() => {
    const panel = grip.current?.closest<HTMLElement>('.cad-floating-panel');
    if (!panel) return;
    const observer = new ResizeObserver(() => setActual(Math.round(panel.getBoundingClientRect().width)));
    observer.observe(panel);
    const reset = () => { setWidth(null); try { localStorage.removeItem(STORAGE); } catch {} };
    try {
      const saved = Number(localStorage.getItem(STORAGE));
      if (saved >= min && saved <= max) setWidth(saved);
    } catch {}
    window.addEventListener('dentaya:reset-cad-panel',reset);
    return () => { observer.disconnect(); window.removeEventListener('dentaya:reset-cad-panel',reset); };
  }, []);
  useLayoutEffect(() => {
    const panel = grip.current?.closest<HTMLElement>('.cad-floating-panel');
    const root = docked ? panel?.closest<HTMLElement>('.cad-professional') : panel;
    if (!root || width === null) return;
    root.style.setProperty('--cad-inspector-width', 'min(' + (width + (docked ? 14 : 0)) + 'px, max(250px, 36vw))');
    return () => { root.style.removeProperty('--cad-inspector-width'); };
  }, [width, docked]);
  function commit(value: number | null) {
    setWidth(value);
    try {
      if (value === null) localStorage.removeItem(STORAGE);
      else localStorage.setItem(STORAGE, String(value));
    } catch {}
  }
  function cancel() {
    if (drag.current) setWidth(drag.current.original);
    drag.current = null;
  }
  const label = locale === 'tr' ? 'Panel genişliği' : 'Genişlik';
  return <UiNode as="div" ref={grip} role="separator" aria-orientation="vertical" tabIndex={0}
    className="cad-panel-splitter" aria-label={label} title={label}
    aria-valuemin={Math.min(min,actual)} aria-valuenow={actual} aria-valuemax={Math.max(max,actual)}
    onDoubleClick={() => commit(null)}
    onPointerDown={e => {
      if (e.button !== 0 || drag.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id:e.pointerId, start:e.clientX, width:actual, original:width };
    }}
    onPointerMove={e => {
      const d=drag.current;
      if (d?.id===e.pointerId) setWidth(clamp(d.width + e.clientX - d.start));
    }}
    onPointerUp={e => {
      const d=drag.current;
      if (d?.id!==e.pointerId) return;
      drag.current=null;
      if (e.clientX!==d.start) commit(clamp(d.width + e.clientX - d.start));
      else setWidth(d.original);
    }}
    onLostPointerCapture={cancel} onPointerCancel={cancel}
    onKeyDown={e => {
      if (!['ArrowLeft','ArrowRight','Home','End','Enter','Escape'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key==='Escape') { cancel(); return; }
      if (e.key==='Enter') { commit(null); return; }
      commit(e.key==='Home' ? min : e.key==='End' ? max : clamp(actual + (e.key==='ArrowRight'?1:-1)*(e.shiftKey?40:10)));
    }}/>;
}
