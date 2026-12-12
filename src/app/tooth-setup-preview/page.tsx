'use client';
import UiNode from '@/lib/i18n/UiNode';

import { useState } from 'react';
import { BrandLogo } from '@/app/BrandLogo';
import ToothAnatomyView from '@/app/ToothAnatomyView';
import CadIcon, { type CadIconName } from '@/app/design/CadIcon';
import { useTranslation } from '@/lib/i18n';
import { DEFAULT_TOOTH_APPEARANCE, TOOTH_VIEWS, type ToothView } from '@/lib/tooth-appearance';
import { ALL_TEETH, EMPTY_TOOTH_PLAN, LOWER_TEETH, UPPER_TEETH, cleanToothPlan, linkKey, type ToothPlan, type ToothRole } from '@/lib/tooth-plan';
import { toothSetupPreviewText } from '@/lib/i18n/tooth-setup-preview';
import './tooth-setup-preview.css';

const restorations = [
    { id:'anatomic', icon:'design' },
    { id:'monolithic', icon:'natural' },
    { id:'coping', icon:'undercut' },
    { id:'cutback', icon:'reduce' },
    { id:'framework', icon:'layers' },
    { id:'anatomic-pontic', icon:'round' },
    { id:'reduced-pontic', icon:'flatten' },
    { id:'temporary-crown', icon:'wireframe' },
    { id:'temporary-pontic', icon:'pointed' },
    { id:'bridge', icon:'connector' },
    { id:'implant', icon:'isolate' },
    { id:'abutment', icon:'margin' },
    { id:'skeleton', icon:'section' },
    { id:'telescope', icon:'contacts' },
    { id:'ball', icon:'orbit' },
] as const satisfies ReadonlyArray<{id:string;icon:CadIconName}>;

type Restoration = typeof restorations[number]['id'];
type Parameter = 'cement' | 'extraCement' | 'wall' | 'edge' | 'margin' | 'milling' | 'connector';
type Unit = { restoration: Restoration; material: string; values: Partial<Record<Parameter, string>> };

const unitsOfMeasure: Record<Parameter, string> = {
    cement:'mm',
    extraCement:'mm',
    wall:'mm',
    edge:'mm',
    margin:'mm',
    milling:'mm',
    connector:'mm²',
};
const supportedParams: Partial<Record<Restoration, Parameter[]>> = {
    coping:['cement','extraCement','wall','edge','margin'],
    cutback:['cement','wall','edge','margin','milling'],
    framework:['wall','milling'],
    'anatomic-pontic':['wall','connector'],
    'reduced-pontic':['wall','connector'],
    'temporary-crown':['cement','wall','edge'],
    'temporary-pontic':['wall','connector'],
    bridge:['wall','connector'],
    implant:['wall','edge','milling'],
    abutment:['wall','margin','milling'],
    skeleton:['wall'],
    telescope:['cement','extraCement','wall','margin'],
    ball:[],
};
const fallbackParams: Parameter[] = ['cement','extraCement','wall','edge','margin','milling'];
const appearance = { ...DEFAULT_TOOTH_APPEARANCE, style:'clinical' as const, showRoots:false };
const defaultUnit: Unit = { restoration:'anatomic', material:'', values:{} };

function toothRole(restoration: Restoration): ToothRole {
    if (restoration.endsWith('pontic')) return 'pontic';
    return restoration === 'abutment' || restoration === 'bridge' ? 'abutment' : 'single';
}

export default function ToothSetupPreviewPage() {
    const {locale,t} = useTranslation();
    const copy = toothSetupPreviewText(locale);
    const [view, setView] = useState<ToothView>('occlusal');
    const [selected, setSelected] = useState<string[]>([]);
    const [active, setActive] = useState<string | null>(null);
    const [plan, setPlan] = useState<ToothPlan>(EMPTY_TOOTH_PLAN);
    const [units, setUnits] = useState<Record<string, Unit>>({});
    const unit = active ? units[active] ?? defaultUnit : defaultUnit;

    function selectTooth(code: string) {
        const removing = selected.includes(code);
        const next = removing ? selected.filter(item => item !== code) : [...selected, code];
        setActive(removing ? next.at(-1) ?? null : code);
        setSelected(next);
        setPlan(cleanToothPlan({ ...plan, roles:{...plan.roles, [code]:toothRole(units[code]?.restoration ?? 'anatomic')} }, next));
    }

    function updateUnit(update: Partial<Unit>) {
        if (!active) return;
        setUnits(current => ({...current,[active]:{...(current[active] ?? defaultUnit),...update}}));
        if (update.restoration) {
            const role = toothRole(update.restoration);
            setPlan(current => ({...current,roles:{...current.roles,[active]:role === 'single' && current.links.some(link => link.split('-').includes(active)) ? 'abutment' : role}}));
        }
    }

    function toggleLink(first: string, second: string) {
        const key = linkKey(first, second);
        setPlan(current => {
            if (current.links.includes(key)) return {...current,links:current.links.filter(link => link !== key)};
            const roles = {...current.roles};
            for (const code of [first, second]) {
                if (roles[code] === 'single') roles[code] = 'abutment';
            }
            return cleanToothPlan({roles,links:[...current.links,key]},selected);
        });
    }

    return <UiNode as="main" translateChildren={false} className="tooth-setup-preview" aria-label={copy.screen}>
        <UiNode as="header" translateChildren={false} className="tooth-preview-title">
            <BrandLogo width={94} height={21} />
            <UiNode as="h1" translateChildren={false}>{copy.title}</UiNode>
            <UiNode as="span" translateChildren={false}>{copy.prototype}</UiNode>
        </UiNode>
        <UiNode as="div" translateChildren={false} className="tooth-preview-workbench">
            <UiNode as="section" translateChildren={false} className="tooth-preview-document" aria-label={copy.arches}>
                <UiNode as="div" translateChildren={false} className="tooth-preview-viewbar">
                    <UiNode as="div" translateChildren={false} role="group" aria-label={copy.orientation}>
                        {TOOTH_VIEWS.map(({id,name}) => <UiNode as="button" translateChildren={false} key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                            <CadIcon name={id === 'occlusal' ? 'top' : id} size={16}/>{t(name)}
                        </UiNode>)}
                    </UiNode>
                    <UiNode as="button" translateChildren={false} type="button" disabled={!selected.length} onClick={() => {setSelected([]);setActive(null);setUnits({});setPlan(EMPTY_TOOTH_PLAN);}}>
                        <CadIcon name="reset" size={15}/>{copy.clear}
                    </UiNode>
                </UiNode>
                <UiNode as="div" translateChildren={false} data-tooth-style="clinical" className="tooth-chart tooth-preview-canvas">
                    <ToothAnatomyView appearance={appearance} view={view} selected={selected} plan={plan} disabled={false} onTooth={selectTooth} onLink={toggleLink}/>
                </UiNode>
                <UiNode as="div" translateChildren={false} className="tooth-preview-small-dentition" aria-label={copy.toothNumbers}>
                    {[UPPER_TEETH,LOWER_TEETH].map(row => <UiNode as="div" translateChildren={false} key={row[0]}>{row.map(code => <UiNode as="button" translateChildren={false} key={code} type="button" aria-pressed={selected.includes(code)} onClick={() => selectTooth(code)}>{code}</UiNode>)}</UiNode>)}
                </UiNode>
            </UiNode>
            <UiNode as="aside" translateChildren={false} className="tooth-preview-inspector" aria-label={copy.options}>
                <UiNode as="h2" translateChildren={false}>{copy.restoration}</UiNode>
                <UiNode as="div" translateChildren={false} className="tooth-preview-selection">
                    {selected.length ? ALL_TEETH.filter(code => selected.includes(code)).map(code => <UiNode as="button" translateChildren={false} key={code} type="button" aria-pressed={active === code} onClick={() => setActive(code)}>{code}</UiNode>)
                        : <UiNode as="span" translateChildren={false}>{copy.choose}</UiNode>}
                </UiNode>
                <UiNode as="div" translateChildren={false} className="tooth-preview-restorations" role="group" aria-label={copy.type}>
                    {restorations.map(item => <UiNode as="button" translateChildren={false} key={item.id} type="button" disabled={!active} aria-pressed={Boolean(active) && unit.restoration === item.id} onClick={() => updateUnit({restoration:item.id})}>
                        <CadIcon name={item.icon} size={17}/><UiNode as="span" translateChildren={false}>{copy.restorations[item.id]}</UiNode>
                    </UiNode>)}
                </UiNode>
                {active && <UiNode as="fieldset" translateChildren={false} className="tooth-preview-parameters" key={active}>
                    <UiNode as="legend" translateChildren={false}>{copy.settings}</UiNode>
                    <UiNode as="label" translateChildren={false} className="tooth-preview-material">{copy.material}
                        <UiNode as="select" translateChildren={false} value={unit.material} onChange={event => updateUnit({material:event.target.value})}>
                            <UiNode as="option" translateChildren={false} value="">{copy.select}</UiNode>
                            <UiNode as="option" translateChildren={false} value="zirconia">{copy.zirconia}</UiNode>
                            <UiNode as="option" translateChildren={false} value="ceramic">{copy.ceramic}</UiNode>
                            <UiNode as="option" translateChildren={false} value="pmma">{copy.pmma}</UiNode>
                            <UiNode as="option" translateChildren={false} value="metal">{copy.metal}</UiNode>
                        </UiNode>
                    </UiNode>
                    {(supportedParams[unit.restoration] ?? fallbackParams).map(key => <UiNode as="label" translateChildren={false} key={key}>
                        {copy.parameters[key]} <UiNode as="small" translateChildren={false}>{unitsOfMeasure[key]}</UiNode>
                        <UiNode as="input" translateChildren={false} inputMode="decimal" type="number" step=".01" value={unit.values[key] ?? ''} onChange={event => updateUnit({values:{...unit.values,[key]:event.target.value}})}/>
                    </UiNode>)}
                </UiNode>}
            </UiNode>
        </UiNode>
        <UiNode as="footer" translateChildren={false} className="tooth-preview-status">
            <UiNode as="span" translateChildren={false} role="status">{selected.length} / {ALL_TEETH.length} {copy.fdi}</UiNode>
            <UiNode as="span" translateChildren={false}>{copy.temporary}</UiNode>
        </UiNode>
    </UiNode>;
}
