'use client';
import type {CSSProperties, ReactNode} from 'react';
import UserText from '@/lib/i18n/UserText';
import UiNode from '@/lib/i18n/UiNode';
import CadIcon from './CadIcon';
import {useTranslation} from '@/lib/i18n';
import {dentalFactLanguage} from '@/lib/dental-language';
import {WORK_TOOLS_TEXT} from '@/lib/i18n/work-tools';
import {CAD_COLOR_GROUPS,cadRoleColor,type CadColorPreset,type CadColorRole} from '@/lib/cad-color-groups';
import type {CadSettings,ModelSource} from './DesignViewport';
import {layerState} from '@/lib/cad-display';
import {activeCadUnit} from '@/lib/cad-job-setup';
import {cadLayerPatch,allCadHidden,cadScanColor,workingJaw,jawOpening,type CadSceneState} from '@/lib/cad-view-state';
export default function CadSceneControls({settings,patch,sources,referenceKeys,onReference,reset,scene,onBite,children}:{settings:CadSettings;patch:(patch:Partial<CadSettings>)=>void;sources:{key:string;source:ModelSource;detail:string}[];referenceKeys:{upper:string;lower:string};onReference:(arch:'upper'|'lower',value:string)=>void;reset:()=>void;scene?:CadSceneState;onBite?:()=>void;children?:ReactNode}){
 const {locale}=useTranslation(),copy=WORK_TOOLS_TEXT[dentalFactLanguage(locale)];
 const active=activeCadUnit(settings.job_setup),working=workingJaw(active?.tooth_code),layers=[{id:'upper',label:'Üst çene'},{id:'lower',label:'Alt çene'},{id:'design',label:'Restorasyon'},{id:'scan',label:'Taramalar'}] as const;
 return <UiNode as="section" className="cad-layer-controls" aria-label="Nesne görünürlüğü">
  <UiNode as="div" className="cad-layer-actions"><UiNode as="button" type="button" onClick={reset}>Tümünü göster</UiNode><UiNode as="button" type="button" onClick={()=>patch(allCadHidden())}>Tümünü gizle</UiNode></UiNode>
  {layers.map((layer, index) => {
    const state = layerState(settings, layer.id);
    const raw = layer.id === 'design' ? settings.opacity
      : layer.id === 'scan' ? settings.scan_opacity ?? 1 : settings[`${layer.id}_opacity`] ?? 1;
    const color = layer.id === 'design' ? cadRoleColor(settings, 'restoration') : cadScanColor(settings, layer.id, working);
    const id = `cad-layer-${layer.id}`;
    const autoHidden = scene?.autoHidden === layer.id;
    const opacity = Math.round(Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 1)) * 100);
    const value = (source: string) => ({source, values: [layer.label], userValues: []});
    return <UiNode as="div" className="cad-layer-row" key={layer.id} data-layer={layer.id} data-visible={state.visible} data-auto-hidden={autoHidden} style={{'--cad-group-color': color} as CSSProperties}>
      <UiNode as="div" className="cad-layer-name">
        <UiNode as="span" className="cad-layer-eye">
          <UiNode as="input" type="checkbox" id={id} aria-keyshortcuts={`Alt+${index + 1}`} aria-label={`${layer.label} görünür`}
            checked={state.visible} onChange={() => patch(cadLayerPatch(settings,layer.id,'visible',!state.visible))}
            uiMessages={{'aria-label': value('{0} görünür')}}/>
          <CadIcon name={state.visible && !autoHidden ? 'eye' : 'eye-off'} size={17}/>
        </UiNode>
        <UiNode as="span" className="cad-layer-color"/>
        <UiNode as="label" htmlFor={id}>{layer.label}</UiNode>
        <UiNode as="button" type="button" aria-label={`${layer.label} tek başına göster`} title={`${layer.label} tek başına göster`}
          onClick={() => patch(cadLayerPatch(settings,layer.id,'isolate',true))}
          uiMessages={{'aria-label': value('{0} tek başına göster'), title: value('{0} tek başına göster')}}>
          <CadIcon name="isolate" size={15}/>
        </UiNode>
      </UiNode>
      <UiNode as="label" className="cad-layer-opacity">
        <UiNode as="input" type="range" min="0" max="100" step="1" value={opacity} aria-label={`${layer.label} görünürlük yüzdesi`}
          onChange={event => patch(cadLayerPatch(settings,layer.id,'opacity',Number(event.target.value)/100))}
          uiMessages={{'aria-label': value('{0} görünürlük yüzdesi')}}/>
        <UiNode as="output" translateChildren={false}>{opacity}%</UiNode>
      </UiNode>
    </UiNode>;
  })}
  <UiNode as="label" className="cad-render-palette">Model görünümü<UiNode as="select" aria-label="Model görünümü" value={settings.render_palette??'technical'} onChange={e=>patch({render_palette:e.target.value as CadColorPreset,render_colors:{}})}>{CAD_COLOR_GROUPS.map(p=><UiNode as="option" key={p.id} value={p.id}>{p.name}</UiNode>)}</UiNode></UiNode>
  {children}
  <UiNode as="details" className="cad-unit-visibility"><UiNode as="summary">Çalışma ünitesi</UiNode>{settings.job_setup.units.map(unit=><UiNode as="label" key={unit.id}><UiNode as="input" type="checkbox" checked={settings.unit_visibility?.[unit.id]?.visible!==false} onChange={e=>patch({unit_visibility:{...settings.unit_visibility,[unit.id]:{...settings.unit_visibility?.[unit.id],visible:e.target.checked}}})}/><UserText>{'FDI '+unit.tooth_code}</UserText></UiNode>)}</UiNode>
  <UiNode as="details" className="cad-annotation-settings"><UiNode as="summary">Ayrıntılar</UiNode><UiNode as="div" className="cad-annotation-layers"><UiNode as="label"><UiNode as="input" type="checkbox" checked={settings.show_annotations??true} onChange={e=>patch({show_annotations:e.target.checked})}/>Marjin ve ölçüler</UiNode><UiNode as="label"><UiNode as="input" type="checkbox" checked={settings.show_connectors??true} onChange={e=>patch({show_connectors:e.target.checked})}/>Bağlantılar</UiNode><UiNode as="label"><UiNode as="input" type="checkbox" checked={settings.auto_hide_antagonist===true} onChange={e=>patch({auto_hide_antagonist:e.target.checked})}/>Karşıt çeneyi otomatik gizle</UiNode></UiNode></UiNode>
  <UiNode as="div" className="cad-bite-controls"><UiNode as="strong">Kapanış</UiNode><UiNode as="button" type="button" onClick={onBite} disabled={!scene?.upperReady||!scene?.lowerReady}>Kayıtlı kapanış</UiNode><UiNode as="label">Çene açılması<UiNode as="input" type="range" aria-label="Çene açılması" min="0" max="12" step="0.1" value={jawOpening(settings)} disabled={!scene?.antagonistReady} onChange={e=>patch({jaw_opening_mm:Number(e.target.value)})}/><UiNode as="output" translateChildren={false}>{jawOpening(settings).toFixed(1)} mm</UiNode></UiNode></UiNode>
  <UiNode as="details" className="cad-color-groups"><UiNode as="summary" translateChildren={false}>{copy.colors}</UiNode><UiNode as="div" className="cad-color-inputs">{(['working','antagonist','restoration','margin'] as CadColorRole[]).map(role=><UiNode as="label" translateChildren={false} key={role}><UiNode as="span" translateChildren={false}>{copy[role]}</UiNode><UiNode as="input" translateChildren={false} type="color" aria-label={copy[role]} value={cadRoleColor(settings,role)} onChange={e=>patch({render_colors:{...settings.render_colors,[role]:e.target.value}})}/></UiNode>)}</UiNode><UiNode as="button" type="button" onClick={()=>patch({render_palette:'technical',render_colors:{}})}>Varsayılana dön</UiNode></UiNode>
  <UiNode as="details" className="cad-reference-files"><UiNode as="summary">Çene dosyaları</UiNode>{(['upper','lower'] as const).map(arch=><UiNode as="label" key={arch}>{arch==='upper'?'Üst çene dosyası':'Alt çene dosyası'}<UiNode as="select" aria-label={arch==='upper'?'Üst çene dosyası':'Alt çene dosyası'} value={referenceKeys[arch]} onChange={e=>onReference(arch,e.target.value)}><UiNode as="option" value="">Kayıttaki çene</UiNode><UiNode as="option" value="none">Ek model yok</UiNode>{sources.map(s=><UiNode as="option" key={s.key} value={s.key}><UserText>{s.source.fileName}</UserText></UiNode>)}</UiNode></UiNode>)}<UiNode as="p">Dosyalar taramanın ortak koordinatlarıyla gösterilir.</UiNode></UiNode>
 </UiNode>;
}
