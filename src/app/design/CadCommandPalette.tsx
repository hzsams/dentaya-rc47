'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from '@/lib/i18n';
import UiNode from '@/lib/i18n/UiNode';
import type { CadToolMatrixItem } from '@/lib/dentaya-cad-tool-matrix';
import CadIcon, { type CadIconName } from './CadIcon';
import './cad-command-palette.css';

type Box = { x: number; y: number; width: number; height: number };
type Area = { left: number; top: number; right: number; bottom: number };
type Preference = { pinned: boolean; docked: boolean; box?: Box };
type Operation = 'move' | 'resize';
type Gesture = { operation: Operation; pointer: number; x: number; y: number; start: Box; current: Box; docked: boolean };

const STORAGE_KEY = 'dentaya:cad-command-palette:v1';
const ALL = 'Tümü';
const DEFAULT_PREFERENCE: Preference = { pinned: false, docked: false };
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const;
const GROUP_ICONS: Partial<Record<string, CadIconName>> = {
  'Serbest biçim': 'add', Marjin: 'margin', Analiz: 'measure', Görünüm: 'eye', Anatomi: 'design',
  Connector: 'connector', 'İç yüzey': 'undercut', Dosya: 'file', 'İş akışı': 'review',
  'İnceleme': 'flashlight', Inspection: 'flashlight', Restorasyon: 'design',
};
const ACTION_ICONS: Partial<Record<string, CadIconName>> = {
  'tool:orbit': 'orbit', 'tool:margin': 'margin', 'tool:measure': 'measure', 'tool:add': 'add',
  'tool:reduce': 'reduce', 'tool:smooth': 'smooth', 'tool:flatten': 'flatten', 'tool:connector': 'connector',
  'view:contact': 'contacts', 'view:natural': 'natural', 'view:wireframe': 'wireframe', 'view:section': 'section',
  'view:thickness': 'thickness', 'view:undercut': 'undercut', 'command:fit': 'fit', 'command:save': 'save',
  'command:undo': 'undo', 'command:redo': 'redo', 'command:export-stl': 'export',
};

function loadPreference(): Preference {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const box = raw?.box;
    const valid = box && [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0;
    return { pinned: raw?.pinned === true, docked: raw?.docked === true, box: valid ? box : undefined };
  } catch { return DEFAULT_PREFERENCE; }
}

function fitBox(area: Area, requested?: Box, docked = false): Box {
  const maxWidth = Math.max(0, area.right - area.left);
  const maxHeight = Math.max(0, area.bottom - area.top);
  const width = Math.min(maxWidth, Math.max(248, requested?.width ?? 358));
  const height = Math.min(maxHeight, Math.max(220, requested?.height ?? 438));
  return {
    x: docked ? area.right - width : Math.max(area.left, Math.min(area.right - width, requested?.x ?? area.right - width)),
    y: docked ? area.top : Math.max(area.top, Math.min(area.bottom - height, requested?.y ?? area.top + 34)),
    width, height,
  };
}

function changeBox(box: Box, operation: Operation, dx: number, dy: number, area: Area, docked: boolean): Box {
  if (operation === 'move') return fitBox(area, { ...box, x: box.x + dx, y: box.y + dy });
  if (docked) return fitBox(area, { ...box, width: box.width - dx, height: box.height + dy }, true);
  return fitBox({ ...area, left: box.x, top: box.y }, { ...box, width: box.width + dx, height: box.height + dy });
}

export default function CadCommandPalette({ open, ready, items, tool, view, taskLabel, onActivate, onClose }: {
  open: boolean;
  ready: boolean;
  items: readonly CadToolMatrixItem[];
  tool: string;
  view: string;
  taskLabel: string;
  onActivate: (item: CadToolMatrixItem) => void;
  onClose: () => void;
}) {
  const { t, locale, intlLocale } = useTranslation();
  const copy = locale === 'tr'
    ? { pin: 'Araç paletini sabitle', dock: 'Araç paletini sağa yanaştır', resize: 'Araç paletini boyutlandır', category: 'Araç kategorisi' }
    : { pin: 'Keep the tool palette open', dock: 'Dock the tool palette on the right', resize: 'Resize the tool palette', category: 'Tool category' };
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [preference, setPreference] = useState<Preference>(DEFAULT_PREFERENCE);
  const [area, setArea] = useState<Area | null>(null);
  const [dragged, setDragged] = useState<Box | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(ALL);

  useEffect(() => { setPreference(loadPreference()); }, []);
  useLayoutEffect(() => {
    const workspace = panel.current?.closest('.cad-professional');
    if (!open || !workspace) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const rail = workspace.querySelector('.cad-main-header');
    const status = workspace.querySelector('.cad-status-bar');
    const frame = workspace.querySelector('.cad-viewport-frame');
    const measure = () => {
      const bounds = workspace.getBoundingClientRect();
      const width = parseFloat(getComputedStyle(workspace).getPropertyValue('--cad-command-width')) || 0;
      const railRight = rail?.getBoundingClientRect().right ?? bounds.right;
      const statusTop = status?.getBoundingClientRect().top ?? bounds.bottom;
      const frameTop = frame?.getBoundingClientRect().top ?? bounds.top;
      setArea({ left: Math.ceil(bounds.left) + 8, top: Math.ceil(frameTop) + 8,
        right: Math.floor(Math.min(bounds.right, railRight - width)) - 8, bottom: Math.floor(statusTop) - 8 });
    };
    setDragged(null);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    if (frame) observer.observe(frame);
    window.addEventListener('resize', measure);
    searchInput.current?.focus({ preventScroll: true });
    return () => { gesture.current = null; observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [open]);

  useEffect(() => {
    if (!open || preference.pinned) return;
    function dismiss(event: globalThis.PointerEvent) {
      const target = event.target;
      if (target instanceof Element && !panel.current?.contains(target) && !target.closest('[data-cad-open-palette]')) onClose();
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open, onClose, preference.pinned]);

  if (!open) return null;
  const box = area ? fitBox(area, dragged ?? preference.box, preference.docked && !dragged) : undefined;
  const live = items.filter(item => item.availability === 'live' && item.activation);
  const categories = [...new Set(live.map(item => item.category))];
  const selectedCategory = categories.includes(category) ? category : ALL;
  const query = search.trim().toLocaleLowerCase(intlLocale());
  const groups = new Map<string, CadToolMatrixItem[]>();
  for (const item of live) {
    if (selectedCategory !== ALL && item.category !== selectedCategory) continue;
    const searchText = [item.label, item.description, item.group, item.category];
    if (query && ![...searchText, ...searchText.map(value => t(value))].join(' ').toLocaleLowerCase(intlLocale()).includes(query)) continue;
    const group = groups.get(item.category) ?? [];
    group.push(item);
    groups.set(item.category, group);
  }

  function remember(next: Preference) {
    setPreference(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  }

  function close(restoreFocus: boolean) {
    gesture.current = null;
    setDragged(null);
    if (restoreFocus && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    onClose();
  }

  function rememberBox(next: Box, operation: Operation, docked: boolean) {
    if (docked && operation === 'resize') {
      const position = preference.box ?? next;
      remember({ ...preference, box: { ...position, width: next.width, height: next.height } });
    } else {
      remember({ ...preference, docked: false, box: next });
    }
  }

  function startGesture(event: PointerEvent<HTMLButtonElement>, operation: Operation) {
    if (event.button !== 0 || !box || gesture.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { operation, pointer: event.pointerId, x: event.clientX, y: event.clientY, start: box, current: box, docked: preference.docked };
  }

  function moveGesture(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId || !area) return;
    current.current = changeBox(current.start, current.operation, event.clientX - current.x, event.clientY - current.y, area, current.docked);
    setDragged(current.current);
  }

  function finishGesture(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    gesture.current = null;
    setDragged(null);
    if (event.type === 'pointerup' && current.current !== current.start) rememberBox(current.current, current.operation, current.docked);
  }

  function adjust(event: KeyboardEvent<HTMLButtonElement>, operation: Operation) {
    const direction = ARROWS[event.key as keyof typeof ARROWS];
    if (!direction || !area || !box) return;
    event.preventDefault();
    const step = event.shiftKey ? 40 : 10;
    rememberBox(changeBox(box, operation, direction[0] * step, direction[1] * step, area, preference.docked), operation, preference.docked);
  }

  return <UiNode as="section" ref={panel} className="cad-command-browser" id="cad-command-palette" role="dialog" aria-label="Tasarım Araçları" data-docked={preference.docked}
    style={box && { left: box.x, right: 'auto', top: box.y, width: box.width, height: box.height }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } }}>
    <UiNode as="header" className="cad-palette-header">
      <UiNode as="button" type="button" className="cad-palette-move" aria-label="Araç panelini taşı" title="Sürükle veya yön tuşlarıyla taşı" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        onPointerDown={event => startGesture(event, 'move')} onPointerMove={moveGesture} onPointerUp={finishGesture}
        onPointerCancel={finishGesture} onLostPointerCapture={finishGesture} onKeyDown={event => adjust(event, 'move')}><CadIcon name="grip" size={16}/></UiNode>
      <UiNode as="div" className="cad-palette-title">
        <UiNode as="h2">Araçlar</UiNode>
        <UiNode as="span" title={taskLabel}>{taskLabel}</UiNode>
      </UiNode>
      <UiNode as="button" type="button" aria-label={copy.dock} title={copy.dock} aria-pressed={preference.docked} onClick={() => remember({ ...preference, docked: !preference.docked })}><CadIcon name="right" size={16}/></UiNode>
      <UiNode as="button" type="button" aria-label={copy.pin} title={copy.pin} aria-pressed={preference.pinned} onClick={() => remember({ ...preference, pinned: !preference.pinned })}>
        <CadIcon name="lock" size={16}/>
      </UiNode>
      <UiNode as="button" type="button" aria-label="Kapat" title="Kapat" onClick={() => close(true)}><CadIcon name="close" size={17}/></UiNode>
    </UiNode>
    <UiNode as="div" className="cad-palette-filters">
      <UiNode as="input" ref={searchInput} type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="CAD aracı ara" placeholder="Araç ara: marjin, ölçüm, bağlantı…"/>
      <UiNode as="select" aria-label={copy.category} value={selectedCategory} onChange={event => setCategory(event.target.value)}>
        <UiNode as="option" value={ALL}>Tümü</UiNode>
        {categories.map(group => <UiNode as="option" key={group} value={group}>{group}</UiNode>)}
      </UiNode>
    </UiNode>
    <UiNode as="div" className="cad-palette-results">
      {!groups.size && <UiNode as="p" role="status">Bu filtreyle eşleşen araç yok.</UiNode>}
      {[...groups].map(([group, commands]) => <UiNode as="section" className="cad-palette-group" key={group}>
        <UiNode as="h3"><CadIcon name={GROUP_ICONS[group] ?? 'tools'} size={14}/>{group}</UiNode>
        <UiNode as="div" className="cad-palette-action-grid">
          {commands.map(item => {
            const action = item.activation!;
            const active = action.startsWith('tool:') ? action === `tool:${tool}` : action.startsWith('view:') ? action === `view:${view}` : undefined;
            return <UiNode as="button" key={action} type="button" className="cad-tool-card" data-cad-activation={action} aria-pressed={active}
              title={item.description} disabled={!ready && action !== 'command:job-setup' && action !== 'command:save'}
              onClick={event => { onActivate(item); if (!preference.pinned) close(event.detail === 0 && action !== 'command:job-setup'); }}>
              <CadIcon name={ACTION_ICONS[action] ?? GROUP_ICONS[group] ?? 'tools'} size={17}/><UiNode as="span">{item.label}</UiNode>
            </UiNode>;
          })}
        </UiNode>
      </UiNode>)}
    </UiNode>
    <UiNode as="footer" className="cad-palette-footer">
      <UiNode as="button" type="button" className="cad-palette-resize" aria-label={copy.resize} title={copy.resize} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        onPointerDown={event => startGesture(event, 'resize')} onPointerMove={moveGesture} onPointerUp={finishGesture}
        onPointerCancel={finishGesture} onLostPointerCapture={finishGesture} onKeyDown={event => adjust(event, 'resize')}><CadIcon name="resize" size={16}/></UiNode>
    </UiNode>
  </UiNode>;
}
