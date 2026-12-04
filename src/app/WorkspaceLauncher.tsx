"use client";
import UserText from "@/lib/i18n/UserText";
import {useTranslation} from '@/lib/i18n';
import UiNode from "@/lib/i18n/UiNode";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, } from "react";
import { launcherRegistry } from '@/lib/launcher-ownership';
import { ayaHrefFromPathname } from '@/lib/aya-module-navigation';
import { professionalShellText } from '@/lib/i18n/professional-shell';
import { moduleDestinationLabel, moduleDestinations, normalizeModuleQuery, workspaceModuleTree } from '@/lib/module-navigation';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { useWorkspaceSession } from './WorkspaceSession';
import { usePathname, useRouter } from "next/navigation";
import { dy } from "@/app/dentaya-theme";
import DentayaIcon from "@/app/DentayaIcon";
export default function WorkspaceLauncher() {
    const pathname = usePathname();
    if (pathname !== '/start' && !pathname.startsWith('/start/')) return null;
    return <StartWorkspaceLauncher pathname={pathname}/>;
}

function StartWorkspaceLauncher({ pathname }: { pathname: string }) {
    const { t: uiText, locale } = useTranslation();
    const copy = professionalShellText(locale);
    const { workspace } = useWorkspaceSession();
    const area = workspaceText(locale);
    const router = useRouter();
    const inputRef = useRef<HTMLInputElement | null>(null);
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const ownerId = `launcher-${useId()}`;
    const isOwner = useSyncExternalStore(launcherRegistry.subscribe, () => launcherRegistry.owner() === ownerId, () => false);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [selectedIndex, setSelectedIndex] = useState(0);
    useEffect(() => launcherRegistry.register(ownerId), [ownerId]);
    useEffect(() => {
        if (!isOwner || !workspace) return;
        function key(event: KeyboardEvent) {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
                if (document.querySelector('dialog[open]') && !dialogRef.current?.open) return;
                event.preventDefault();
                setOpen(v => !v);
            }
            if (event.key === "Escape")
                setOpen(false);
        }
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, [isOwner, workspace]);
    useEffect(() => {
        if (!open) {
            dialogRef.current?.close();
            setQuery("");
            setSelectedIndex(0);
            return;
        }
        if (!dialogRef.current?.open) dialogRef.current?.showModal();
        const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
        return () => window.clearTimeout(timer);
    }, [open]);
    useEffect(() => { setOpen(false); }, [pathname]);
    const items = useMemo(() => moduleDestinations(workspaceModuleTree(workspace)), [workspace]);
    const filtered = useMemo(() => {
        const search = normalizeModuleQuery(query);
        if (!search) return items;
        return items.filter(item => normalizeModuleQuery([
            moduleDestinationLabel(item, locale, uiText), item.label, item.keywords,
        ].join(' ')).includes(search));
    }, [items, query, locale, uiText]);
    const activeIndex = Math.min(selectedIndex, Math.max(0, filtered.length - 1));
    useEffect(() => { if (open) document.getElementById(ownerId+'-result-'+activeIndex)?.scrollIntoView({block:'nearest'}); }, [open,activeIndex,ownerId]);
    function go(href: string) {
        const destination = href === '/ai' ? ayaHrefFromPathname(pathname) : href;
        if (!window.dispatchEvent(new CustomEvent('dentaya:before-navigation', { cancelable: true, detail: { href: destination } }))) return;
        setOpen(false);
        router.push(destination);
    }
    if (!isOwner || !workspace) return null;
    return <>


    <UiNode as="button" type="button" data-dentaya-launcher="true" onClick={() => setOpen(true)} style={ui.trigger} title="Hızlı Git · Ctrl/⌘ K" aria-label="Hızlı Git">
      <DentayaIcon name="search" size={17}/>
      <UiNode as="span" className="dentaya-launcher-label">Hızlı Git</UiNode>
      <UiNode as="kbd" style={ui.kbd}>⌘K</UiNode>
    </UiNode>

    <UiNode as="dialog" ref={dialogRef} className="workspace-launcher-dialog" aria-label="DentAYA hızlı navigasyon" onClose={()=>setOpen(false)} onCancel={()=>setOpen(false)} onKeyDown={event=>{
        if(event.key!=='Tab')return;
        const controls=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(node=>node.getClientRects().length>0);
        const first=controls[0],last=controls.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }} style={{...ui.overlay,display:undefined,margin:0,border:0,maxWidth:'none',maxHeight:'none',width:'100%',height:'100%',color:dy.text}} onMouseDown={event => {
                if (event.target === event.currentTarget)
                    setOpen(false);
            }}>
      <UiNode as="section" style={ui.palette}>
        <UiNode as="div" style={ui.searchRow}>
          <DentayaIcon name="search" size={17} style={ui.searchIcon}/>
          <UiNode as="input" ref={inputRef} value={query} role="combobox" aria-expanded={open} aria-controls={ownerId+'-results'} aria-activedescendant={filtered.length?ownerId+'-result-'+activeIndex:undefined} onChange={e => {setQuery(e.target.value);setSelectedIndex(0);}} onKeyDown={e => {
                if ((e.key==='ArrowDown'||e.key==='ArrowUp')&&filtered.length) {e.preventDefault();setSelectedIndex((activeIndex+(e.key==='ArrowDown'?1:-1)+filtered.length)%filtered.length);}
                if (e.key === "Enter" && filtered[activeIndex]) {
                    e.preventDefault();
                    go(filtered[activeIndex].href);
                }
            }} placeholder={area.moduleSearch} aria-label={area.moduleSearch} style={ui.search}/>
          <UiNode as="kbd" style={ui.escape}>ESC</UiNode>
        </UiNode>

        <UiNode as="div" style={ui.context}>
          <UiNode as="strong"><UserText>{workspace.name}</UserText></UiNode>
          <UiNode as="span" translateChildren={false}>{area[workspace.type]}</UiNode>
        </UiNode>

        <UiNode as="div" id={ownerId+'-results'} role="listbox" aria-label="Hızlı Git" style={ui.results}>
          {filtered.length
                ? filtered.map((item, index) => <UiNode as="button" role="option" aria-selected={index===activeIndex} id={ownerId+'-result-'+index} type="button" key={item.href} onMouseEnter={()=>setSelectedIndex(index)} onClick={() => go(item.href)} style={{ ...ui.result, ...(index === activeIndex ? ui.firstResult : {}) }}>
                <UiNode as="span" data-dy-module-icon style={ui.resultIcon}>
                  <DentayaIcon name={item.icon} size={19}/>
                </UiNode>
                <UiNode as="div" style={ui.copy}>
                  <UiNode as="strong" translateChildren={false}>{moduleDestinationLabel(item, locale, uiText)}</UiNode>
                </UiNode>
                <UiNode as="span" style={ui.arrow}>→</UiNode>
              </UiNode>)
                : <UiNode as="div" style={ui.empty}>Sonuç bulunamadı.</UiNode>}
        </UiNode>

        <UiNode as="footer" style={ui.footer}>
          <UiNode as="span" translateChildren={false}>{copy.navigationHint}</UiNode>
          <UiNode as="span">Esc · Kapat</UiNode>
        </UiNode>
      </UiNode>
    </UiNode>

    <style>{`
      @media(max-width:700px){
        [data-dentaya-launcher="true"]{right:14px!important;bottom:14px!important}
        .dentaya-launcher-label{display:none}
      }
      .workspace-launcher-dialog[open]{display:grid}
      .workspace-launcher-dialog::backdrop{background:transparent}
    `}</style>
  </>;
}
const ui: Record<string, CSSProperties> = {
    trigger: { position: "fixed", zIndex: 1100, right: 20, bottom: 20, minHeight: 42, display: "inline-flex", alignItems: "center", gap: 8, padding: "0 10px", border: `1px solid ${dy.border}`, borderRadius: 4, background: dy.surface, color: dy.text, boxShadow: `0 16px 42px ${dy.shadow}`, fontSize: 12, fontWeight: 850, cursor: "pointer" },
    kbd: { minWidth: 34, padding: "4px 6px", border: `1px solid ${dy.border}`, borderRadius: 7, background: dy.input, color: dy.muted, fontSize: 10, textAlign: "center" },
    overlay: { position: "fixed", inset: 0, zIndex: 1500, display: "grid", placeItems: "start center", padding: "min(12vh,100px) 16px 30px", background: "rgba(2,9,14,.72)", color: dy.text },
    palette: { width: "min(720px,100%)", maxHeight: "min(720px,78vh)", overflow: "hidden", display: "grid", gridTemplateRows: "auto auto minmax(0,1fr) auto", border: `1px solid ${dy.border}`, borderRadius: 6, background: dy.surface, color: dy.text, boxShadow: `0 30px 90px ${dy.shadow}` },
    searchRow: { minHeight: 44, display: "grid", gridTemplateColumns: "26px minmax(0,1fr) auto", alignItems: "center", gap: 8, padding: "0 14px", borderBottom: `1px solid ${dy.border}` },
    searchIcon: { color: dy.accent, fontSize: 20 },
    search: { width: "100%", minHeight: 34, border: 0, outline: 0, background: "transparent", color: dy.text, fontSize: 13 },
    escape: { padding: "4px 7px", border: `1px solid ${dy.border}`, borderRadius: 7, background: dy.input, color: dy.muted, fontSize: 10 },
    context: { padding: "9px 14px 10px", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", borderBottom: `1px solid ${dy.border}`, color: dy.muted, fontSize: 12 },
    results: { overflowY: "auto", padding: 8, display: "grid", alignContent: "start", gap: 4 },
    result: { width: "100%", minHeight: 36, padding: "4px 7px", display: "grid", gridTemplateColumns: "27px minmax(0,1fr) auto", alignItems: "center", gap: 10, borderWidth: 1, borderStyle: "solid", borderColor: "transparent", borderRadius: 4, background: "transparent", color: dy.text, textAlign: "left", cursor: "pointer" },
    resultIcon: { width: 27, height: 27, display: "grid", placeItems: "center", borderRadius: 4, background: dy.accentSoft, color: dy.accent, border: `1px solid ${dy.border}` },
    firstResult: { borderColor: dy.border, background: dy.surface2 },
    copy: { minWidth: 0, display: "grid", gap: 2 },
    arrow: { color: dy.muted, fontWeight: 900 },
    empty: { minHeight: 60, display: "grid", placeItems: "center", color: dy.muted },
    footer: { minHeight: 42, padding: "0 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, borderTop: `1px solid ${dy.border}`, color: dy.muted, fontSize: 11 },
};
