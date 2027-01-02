"use client";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { Fragment, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Link from "@/lib/i18n/UiLink";
import { usePathname, useSearchParams } from "next/navigation";
import { BrandLogo } from "./BrandLogo";
import ModuleNavigation, { useScanWindowTarget } from "./ModuleNavigation";
import { moduleNavigationText } from '@/lib/i18n/module-navigation';
import DentayaIcon from "./DentayaIcon";
import LanguageSettings, { LanguageSelect } from "./LanguageSettings";
import ExperienceSettings from "./ExperienceSettings";
import AyaPreferencesPanel from "./ai/AyaPreferencesPanel";
import LogoPicker from "./LogoPicker";
import CustomizationPanel from "./CustomizationPanel";
import { desktopShellText } from '@/lib/i18n/desktop-shell';
import { DENTAYA_RELEASE } from '@/lib/release';
import { ayaHrefFromPathname } from '@/lib/aya-module-navigation';
import { isCurrentModule, moduleDestinationLabel, moduleDestinations, workspaceModuleTree, type ModuleDestination, type ModuleNode } from '@/lib/module-navigation';
import { workspaceText } from '@/lib/i18n/workspace-rc64';
import { isStandaloneWorkspacePage, useWorkspaceSession } from './WorkspaceSession';
import { requestedCadCase } from '../../electron/cad-route.cjs';
import './desktop-shell.css';
import './workstation.css';
type Preferences = {
    compact: boolean;
    navigation: boolean;
    reducedMotion: boolean;
};
const defaults: Preferences = { compact: true, navigation: true, reducedMotion: false };
const SHORTCUTS = { modules: "Ctrl K", preferences: "Ctrl+," } as const;
const KEY = "dentaya:workspace-chrome-v1";
const PREFERENCE_TABS = [["appearance", "Renk ve görünüm"], ["brand", "Logo ve masaüstü"], ["work", "Çalışma düzeni"], ["experience", "Geçiş ve ses"], ["language", "Dil ve bölge"], ["aya", "AYA yerel"]] as const;
function readPreferences(): Preferences {
    try {
        const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
        return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, typeof raw?.[key] === "boolean" ? raw[key] : value])) as Preferences;
    }
    catch {
        return defaults;
    }
}
export default function WorkspaceChrome({ children }: {
    children: ReactNode;
}) {
    const { t: uiText, locale } = useTranslation();
    const desktopCopy = desktopShellText(locale);
    const copy = workspaceText(locale);
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { workspace, workspaces, userId, signOut } = useWorkspaceSession();
    const isCad = (pathname === '/design' || pathname === '/cad') && requestedCadCase(searchParams) !== null;
    const isScan = pathname === '/scan-studio';
    const isWorkbench = isCad || isScan;
    const isWorkspace = pathname === '/workspace', isAya = pathname === '/ai';
    const isDesktop = !isStandaloneWorkspacePage(pathname);
    const moduleKey = pathname.split('/')[1];
    const menuNodes = useMemo(() => workspaceModuleTree(workspace), [workspace]);
    const railItems = useMemo(() => menuNodes.filter(node => node.kind === 'module' || node.label === 'scans'), [menuNodes]);
    const [preferences, setPreferences] = useState(defaults);
    const [tab, setTab] = useState("appearance");
    const [message, setMessage] = useState("");
    const [online,setOnline]=useState(true);
    const moduleMenu=useRef<HTMLDialogElement>(null);
    const moduleMenuTrigger=useRef<HTMLElement|null>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const preferencesTrigger=useRef<HTMLElement|null>(null);
    useEffect(() => { dialog.current?.close();moduleMenu.current?.close(); }, [pathname]);
    useEffect(()=>{
        const network=()=>setOnline(navigator.onLine);
        network();window.addEventListener('online',network);window.addEventListener('offline',network);
        return()=>{window.removeEventListener('online',network);window.removeEventListener('offline',network);};
    },[]);
    function openModuleMenu(){
        if (!moduleMenu.current || document.querySelector('dialog[open]')) return;
        moduleMenuTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
        moduleMenu.current?.showModal();
        moduleMenu.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    }
    function restoreModuleMenuFocus(){
        const trigger=moduleMenuTrigger.current;
        const active=document.activeElement;
        // Native close restores focus before its queued close event; preserve any newer focus choice.
        const needsFocus=!active||!active.isConnected||active===document.body||active===document.documentElement||moduleMenu.current?.contains(active);
        if(needsFocus&&!document.querySelector('dialog[open]')&&trigger?.isConnected)trigger.focus();
    }
    useEffect(()=>{
        const keyboard = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase();
            const shortcut = event.altKey && !event.ctrlKey && !event.metaKey && key === 'm';
            const search = !event.altKey && (event.ctrlKey || event.metaKey) && key === 'k';
            if (isDesktop && (shortcut || search)) { event.preventDefault(); openModuleMenu(); }
        };
        window.addEventListener('keydown',keyboard);window.addEventListener('dentaya:open-modules',openModuleMenu);return()=>{window.removeEventListener('keydown',keyboard);window.removeEventListener('dentaya:open-modules',openModuleMenu);};
    },[isDesktop]);
    function openPreferences() {
        if (document.querySelector('dialog[open]')) return;
        preferencesTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
        dialog.current?.showModal();
    }
    function restorePreferencesFocus(){
        const trigger=preferencesTrigger.current;
        const active=document.activeElement;
        const needsFocus=!active||!active.isConnected||active===document.body||active===document.documentElement||dialog.current?.contains(active);
        if(needsFocus&&!document.querySelector('dialog[open]')&&trigger?.isConnected)trigger.focus();
    }
    function navigatePreferenceTabs(event:ReactKeyboardEvent<HTMLElement>){
        const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'];
        if(!keys.includes(event.key))return;
        const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const current=buttons.indexOf(event.target as HTMLButtonElement);
        if(current<0)return;
        event.preventDefault();
        const rtl=document.documentElement.dir==='rtl';
        const forward=event.key==='ArrowDown'||event.key===(rtl?'ArrowLeft':'ArrowRight');
        const index=event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+(forward?1:-1)+buttons.length)%buttons.length;
        setTab(PREFERENCE_TABS[index][0]);buttons[index].focus();
    }
    useEffect(() => {
        const sync = () => setPreferences(readPreferences());
        sync();
        window.addEventListener("storage", sync);
        window.addEventListener("dentaya:workspace-chrome-change",sync);
        return () => {window.removeEventListener("storage", sync);window.removeEventListener("dentaya:workspace-chrome-change",sync);};
    }, []);
    useEffect(() => {
        document.documentElement.dataset.workspaceCompact = String(preferences.compact);
        document.documentElement.dataset.workspaceReducedMotion = String(preferences.reducedMotion);
    }, [preferences]);
    useEffect(() => {
        const open = () => { if (isDesktop) openPreferences(); };
        const keyboard = (event: KeyboardEvent) => { if (isDesktop && (event.ctrlKey || event.metaKey) && event.key === ",") {
            event.preventDefault();
            open();
        } };
        window.addEventListener("keydown", keyboard);
        window.addEventListener("dentaya:open-preferences", open);
        const unsubscribe = window.dentayaDesktop?.onOpenPreferences?.(open);
        return () => { window.removeEventListener("keydown", keyboard); window.removeEventListener("dentaya:open-preferences", open); unsubscribe?.(); };
    }, [isDesktop]);
    // F6 cycles the three window regions without taking over a modal's focus.
    useEffect(() => {
        if (!isDesktop || isWorkbench) return;
        function focusRegion(event: KeyboardEvent) {
            if (event.key !== 'F6' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
                document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])')) return;
            const regions = ['.desktop-titlebar', '.desktop-module-navigation', '.desktop-document']
                .map(selector => document.querySelector<HTMLElement>(selector))
                .filter((el): el is HTMLElement => !!el && !!el.getClientRects().length);
            const current = regions.findIndex(el => el.contains(document.activeElement));
            for (let i = 1; i <= regions.length; i++) {
                const region = regions[(Math.max(0, current) + (event.shiftKey ? -i : i) + regions.length) % regions.length];
                const target = region.querySelector<HTMLElement>('.workspace-module-link[aria-current]') ??
                    Array.from(region.querySelectorAll<HTMLElement>('a[href],button:enabled,input:enabled,select:enabled,[tabindex="0"]'))
                        .find(el => !el.closest('[inert]') && el.getClientRects().length && el.tabIndex >= 0);
                if (target) {
                    event.preventDefault();
                    target.focus();
                    return;
                }
            }
        }
        document.addEventListener('keydown', focusRegion);
        return () => document.removeEventListener('keydown', focusRegion);
    }, [isDesktop, isWorkbench]);
    function update(patch: Partial<Preferences>) {
        const next = { ...preferences, ...patch };
        setPreferences(next);
        try {
            localStorage.setItem(KEY, JSON.stringify(next));
            setMessage("Tercihler bu cihaza kaydedildi.");
        }
        catch {
            setMessage("Tercihler uygulandı; bu cihazda kalıcı kayıt yapılamadı.");
        }
    }
    return <>
    {isDesktop ? <UiNode as="div" className={`desktop-shell professional-chrome ${isCad ? 'desktop-shell--cad' : isScan ? 'desktop-shell--scan' : ''}`} data-desktop-module={moduleKey} data-workspace-type={workspace?.type ?? 'local'}>
      {!isWorkbench && <UiNode as="header" className="desktop-titlebar" translateChildren={false}>
        <UiNode as="div" className="desktop-brand-area">
          <UiNode as="button" type="button" className="workspace-mobile-search desktop-icon-button" aria-label={copy.moduleSearch} title={desktopCopy.menuHint} aria-haspopup="dialog" aria-controls="desktop-module-menu" onClick={openModuleMenu}><DentayaIcon name="search" size={17}/></UiNode>
          <UiNode as="span" className="desktop-brand"><BrandLogo width={108} height={23} priority/></UiNode>
        </UiNode>
        <UiNode as="div" className="workspace-title" title={workspace?.name ?? copy.localStart}>
          <UiNode as="strong">{workspace?.name ?? copy.localStart}</UiNode>
          {workspace && <UiNode as="span">{copy[workspace.type]}</UiNode>}
        </UiNode>
        <UiNode as="div" className="desktop-titlebar-actions">
          <LanguageSelect compact/>
          <UiNode as="button" type="button" className="desktop-preferences" aria-label={desktopCopy.preferences} aria-haspopup="dialog" aria-keyshortcuts="Control+, Meta+," title={desktopCopy.preferences+' · '+SHORTCUTS.preferences} onClick={openPreferences}>
            <DentayaIcon name="settings" size={17}/>
          </UiNode>
          {workspaces.length > 1 && <Link href="/workspace-entry?choose=1" title={copy.switch} aria-label={copy.switch}><DentayaIcon name="switch" size={17}/></Link>}
          {userId && <UiNode as="button" type="button" className="desktop-sign-out" aria-label={copy.logOut} title={copy.logOut} onClick={signOut}><DentayaIcon name="logout" size={17}/><UiNode as="span">{copy.logOut}</UiNode></UiNode>}
        </UiNode>
      </UiNode>}
      <UiNode as="div" className={`desktop-workspace module-workspace ${isWorkbench ? 'module-workspace--wide' : ''} ${!preferences.navigation ? 'module-workspace--collapsed' : ''}`}>
        {!isWorkbench && <UiNode as="aside" className="module-navigation desktop-module-navigation" translateChildren={false}>
          <UiNode as="div" className="workspace-navigation-controls">
            <UiNode as="button" type="button" title={`${copy.moduleSearch} · ${desktopCopy.menuHint}`} aria-label={copy.moduleSearch} aria-haspopup="dialog" aria-controls="desktop-module-menu" onClick={openModuleMenu}><DentayaIcon name="search" size={17}/><UiNode as="span">{copy.moduleSearch}</UiNode><UiNode as="kbd" aria-hidden="true">{SHORTCUTS.modules}</UiNode></UiNode>
            <UiNode as="button" type="button" aria-label={desktopCopy.toggleNavigation} title={desktopCopy.toggleNavigation} aria-controls="workspace-module-links" aria-pressed={preferences.navigation} onClick={() => update({ navigation: !preferences.navigation })}><DentayaIcon name="sidebar" size={17}/></UiNode>
          </UiNode>
          <Suspense fallback={null}><WorkspaceRail items={railItems} pathname={pathname} compact={!preferences.navigation}/></Suspense>
        </UiNode>}
        <UiNode as="div" className="module-body desktop-document">
          <UiNode as="div" className={`module-content desktop-content ${isWorkspace?'desktop-content--manager':''} ${isCad?'desktop-content--cad':isScan?'desktop-content--scan':''} ${isAya?'desktop-content--aya':''}`}>
            {children}
          </UiNode>
        </UiNode>
      </UiNode>
      {!isWorkbench&&<UiNode as="footer" className="desktop-statusbar" translateChildren={false}>
        <Suspense fallback={null}><WorkspaceStatusModule pathname={pathname} nodes={menuNodes}/></Suspense>
        <UiNode as="span" className="desktop-network-status"><UiNode as="i" data-online={online} aria-hidden="true"/>{online?desktopCopy.networkAvailable:desktopCopy.offline}</UiNode>
        <UiNode as="code">{DENTAYA_RELEASE.version.replace('1.0.0-rc.','RC')}</UiNode>
      </UiNode>}
      <UiNode as="dialog" ref={moduleMenu} id="desktop-module-menu" className="desktop-module-menu" aria-label={copy.moduleSearch} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();moduleMenu.current?.close();}}} onClick={event=>{if(event.target===moduleMenu.current)moduleMenu.current?.close();}} onClose={restoreModuleMenuFocus}>
        <UiNode as="header" translateChildren={false}><UiNode as="strong">{copy.moduleSearch}</UiNode><UiNode as="button" type="button" aria-label={desktopCopy.closeMenu} onClick={()=>moduleMenu.current?.close()}>✕</UiNode></UiNode>
        <UiNode as="div" onClick={event=>{if((event.target as HTMLElement).closest('a'))moduleMenu.current?.close();}}><Suspense fallback={null}><WorkspaceModuleMenu pathname={pathname} nodes={menuNodes}/></Suspense></UiNode>
      </UiNode>
    </UiNode> : children}
    {isDesktop && <UiNode as="dialog" ref={dialog} className="workspace-settings" aria-labelledby="workspace-settings-title" onClose={restorePreferencesFocus} onClick={event => { if (event.target === dialog.current)
            dialog.current?.close(); }}>
      <UiNode as="div" className="workspace-settings-inner"><UiNode as="header"><UiNode as="div"><UiNode as="h2" id="workspace-settings-title" translateChildren={false}>{desktopCopy.preferences}</UiNode></UiNode><UiNode as="button" autoFocus aria-label={uiText("Ayarları kapat")} onClick={() => dialog.current?.close()}>✕</UiNode></UiNode>
      <UiNode as="nav" role="tablist" aria-label={uiText("Ayar kategorileri")} onKeyDown={navigatePreferenceTabs}>{PREFERENCE_TABS.map(([id, label]) => <UiNode as="button" type="button" role="tab" key={id} id={`workspace-preference-tab-${id}`} aria-selected={tab===id} aria-controls={`workspace-preference-panel-${id}`} tabIndex={tab===id?0:-1} onClick={() => setTab(id)}>{uiText(label)}</UiNode>)}</UiNode>
      <UiNode as="div" role="tabpanel" id={`workspace-preference-panel-${tab}`} aria-labelledby={`workspace-preference-tab-${tab}`} tabIndex={0} className="workspace-settings-content">{tab === "language" ? <LanguageSettings /> : tab === "appearance" ? <CustomizationPanel /> : tab === "brand" ? <LogoPicker /> : tab === "experience" ? <ExperienceSettings /> : tab === "aya" ? <AyaPreferencesPanel /> : <UiNode as="div" className="workspace-options">
        {([["navigation", desktopCopy.activityRail, desktopCopy.activityRailDetail], ["compact", "Sıkı yerleşim", "Modül çerçevesindeki boşlukları azalt."], ["reducedMotion", "Hareketi azalt", "Animasyon ve geçişleri azalt."]] as const).map(([id, label, detail]) => <UiNode as="label" key={id}><UiNode data-dy-copy-stack as="span"><UiNode as="strong">{uiText(label)}</UiNode><UiNode as="small">{uiText(detail)}</UiNode></UiNode><UiNode as="input" type="checkbox" checked={preferences[id]} onChange={e => update({ [id]: e.target.checked })}/></UiNode>)}
        <UiNode as="p">{uiText("Hızlı ayarlar: ")}<UiNode as="kbd">Ctrl</UiNode> + <UiNode as="kbd">,</UiNode> · Kapat: <UiNode as="kbd">Esc</UiNode></UiNode><Link href="/settings" onClick={() => dialog.current?.close()}>Tüm ayarlara git →</Link><UiNode as="p" role="status">{message}</UiNode>
      </UiNode>}</UiNode></UiNode>
    </UiNode>}
  </>;
}

function WorkspaceRail({ items, pathname, compact }: { items: ModuleNode[]; pathname: string; compact: boolean }) {
    const { t, locale } = useTranslation();
    const path = useWorkspaceLocation(pathname);
    const windowTarget = useScanWindowTarget();
    const [scansClosed, setScansClosed] = useState(false);
    useEffect(() => {
        if (isCurrentModule(path, '/scans')) setScansClosed(false);
    }, [path]);
    function navigate(event:ReactKeyboardEvent<HTMLElement>) {
        if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const links=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button')).filter(el=>el.getClientRects().length);
        const target=event.target as HTMLElement;
        const folder=event.currentTarget.querySelector<HTMLButtonElement>('.workspace-scan-folder');
        if (folder && event.key==='ArrowLeft' && target.closest('.workspace-scan-group')) {
            event.preventDefault();
            if (target===folder) setScansClosed(true);
            else folder.focus();
            return;
        }
        if (folder && target===folder && event.key==='ArrowRight' && scansClosed) {
            event.preventDefault();
            setScansClosed(false);
            return;
        }
        const index=links.findIndex(link=>link===event.target);
        if(index<0) return;
        const next=event.key==='ArrowUp'?index-1:event.key==='ArrowDown'||(target===folder && event.key==='ArrowRight')?index+1:
            event.key==='Home'?0:event.key==='End'?links.length-1:null;
        if(next===null) return;
        event.preventDefault();
        links[Math.max(0,Math.min(links.length-1,next))]?.focus();
    }
    function railLink(item: ModuleDestination) {
        const label = moduleDestinationLabel(item, locale, t);
        return <Link key={item.href} target={windowTarget(item.href)} href={item.href === '/ai' ? ayaHrefFromPathname(pathname) : item.href} aria-current={isCurrentModule(path, item.href) ? 'page' : undefined} className="workspace-module-link" title={label} aria-label={compact ? label : undefined} translateChildren={false}>
            <DentayaIcon name={item.href === '/scans' ? 'history' : item.icon} size={16}/><UiNode as="span">{label}</UiNode>
        </Link>;
    }
    return <UiNode as="nav" onKeyDown={navigate} aria-label={workspaceText(locale).navigation} className="workspace-module-links" id="workspace-module-links" translateChildren={false}>
        {items.map((item, index) => {
            if (item.kind === 'folder') {
                const children = moduleDestinations(item.children).map(railLink);
                if (compact) return <Fragment key={item.id}>{children}</Fragment>;
                return <UiNode as="div" key={item.id} className="workspace-scan-group">
                    <UiNode as="button" type="button" className="workspace-scan-folder" aria-expanded={!scansClosed} aria-controls="workspace-scan-links" onClick={() => setScansClosed(closed => !closed)}>
                        <svg width="16" height="16" viewBox="0 0 24 22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d={scansClosed ? 'M3 5h7l2 3h9v12H3V5Z' : 'M3 7V4h7l2 3h9v3M2 10h21l-3 10H5L2 10Z'}/></svg>
                        <UiNode as="span">{moduleNavigationText(locale).folders[item.label]}</UiNode>
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 2 4 4-4 4"/></svg>
                    </UiNode>
                    <UiNode as="div" id="workspace-scan-links" hidden={scansClosed}>{children}</UiNode>
                </UiNode>;
            }
            const sectionStart = index > 0 && (index === 1 || item.href === '/messages' || item.href === '/settings');
            return <Fragment key={item.href}>
                {sectionStart && <UiNode as="hr" className="workspace-rail-separator" aria-hidden="true"/>}
                {railLink(item)}
            </Fragment>;
        })}
    </UiNode>;
}

function WorkspaceModuleMenu({ pathname, nodes }: { pathname: string; nodes: ModuleNode[] }) {
    return <ModuleNavigation pathname={useWorkspaceLocation(pathname)} nodes={nodes}/>;
}

function useWorkspaceLocation(pathname: string) {
    const view = useSearchParams().get('view');
    return pathname === '/logistics' && view ? pathname + '?' + new URLSearchParams({ view }) : pathname;
}

function WorkspaceStatusModule({ pathname, nodes }: { pathname: string; nodes: ModuleNode[] }) {
    const { t, locale } = useTranslation();
    const path = useWorkspaceLocation(pathname);
    const selected = moduleDestinations(nodes).find(node => isCurrentModule(path, node.href));
    const label = selected ? moduleDestinationLabel(selected, locale, t) : desktopShellText(locale).workspace;
    return <UiNode as="span" className="desktop-status-module" translateChildren={false}>
        <DentayaIcon name={selected?.icon ?? 'home'} size={12}/>{label}
    </UiNode>;
}
