'use client';
import {useEffect,useRef,useState} from 'react';
import UiNode from '@/lib/i18n/UiNode';
import UserText from '@/lib/i18n/UserText';
import {ayaDownloadStatus} from '@/lib/aya-download-status';
import {ayaSetupError} from '@/lib/aya-setup-status';
import {ayaInspectorText,ayaModelCenterText,ayaSetupText} from '@/lib/i18n/aya-setup';
import {useTranslation} from '@/lib/i18n';
import {saveAyaOptions,useAyaState} from '@/lib/aya-local-state';
import {recommendAyaProfile} from '@/lib/aya-model-profile';
import modelCatalog from '../../../electron/aya/model-catalog.json';
import AyaSetupProgress from './AyaSetupProgress';
import AyaAcceptancePanel from './AyaAcceptancePanel';
import './aya-engine-setup.css';
type Status=Awaited<ReturnType<NonNullable<NonNullable<Window['dentayaDesktop']>['localAyaStatus']>>>;
export default function AyaEngineSetup({status,model,busy,checking,onChoose,onRefresh,onError,beforeAcceptance,onAcceptanceBusyChange}:{status:Status;model:string;busy:boolean;checking:boolean;onChoose:(model:string)=>void;onRefresh:()=>Promise<void>;onError:(error:string)=>void;beforeAcceptance?:()=>Promise<boolean>;onAcceptanceBusyChange?:(busy:boolean)=>void}){
 const [working,setWorking]=useState(false),lock=useRef(false);
 const [acceptanceBusy,setAcceptanceBusy]=useState(false);
 const acceptanceLock=useRef(false);
 const alternatives=useRef<HTMLDetailsElement>(null);
 busy=busy||acceptanceBusy;
 const {locale,t}=useTranslation();
 async function run(action:'install'|'import'|'stop'|'cancel'|'refresh'|'ollama'|'ollama-cancel'){
  if(lock.current||busy||checking||acceptanceLock.current)return;lock.current=true;setWorking(true);onError('');
  try{
   if(action!=='refresh'){
    const api=window.dentayaDesktop,result=await(action==='install'?api?.localAyaInstall?.():action==='import'?api?.localAyaImportModel?.():action==='cancel'?api?.localAyaInstallCancel?.():action==='ollama'?api?.localAyaDownload?.():action==='ollama-cancel'?api?.localAyaCancelDownload?.():api?.localAyaEngineStop?.());
    if(!result?.ok&&result?.error!=='LOCAL_CANCELLED')onError(ayaSetupError(result?.error,locale));
   }
  }catch{onError(ayaSetupError(undefined,locale));}
  finally{
   try{await onRefresh();}catch{onError(ayaSetupError(undefined,locale));}
   lock.current=false;setWorking(false);
  }
 }
 const ollamaProgress=status.ollama?.progress;
 useEffect(()=>{if(ollamaProgress?.running&&alternatives.current)alternatives.current.open=true;},[ollamaProgress?.running]);
 const downloadCopy=ayaSetupText(locale),copy=ayaInspectorText(locale),center=ayaModelCenterText(locale);
 const {options}=useAyaState();
 const selected=status.models.find(item=>item.name===model);
 const selectedLoaded=Boolean(selected&&status.managed?.running&&status.managed.loadedModel===selected.name);
 const managedModel=modelCatalog.managed;
 const managedFileFound=Boolean(status.managed?.models.some(item=>item.name===managedModel.id));
 const hardware=status.managed?.hardware,profile=recommendAyaProfile(hardware);
 const numberFormat=new Intl.NumberFormat(locale==='tr'?'tr-TR':'en',{maximumFractionDigits:2});
 const progress=status.progress,stage=progress.status==='engine'?copy.engineDownload:progress.status==='model'?'Model indiriliyor…':progress.status==='ready'?'Model indirildi. Model listesini yenileyip seçin.':progress.status==='cancelled'?'İndirme durduruldu.':progress.status==='failed'?ayaSetupError(status.managed?.error,locale):ayaDownloadStatus(progress.status);
 return <UiNode as="section" className="aya-local-setup aya-engine-setup"><UiNode as="h3" translateChildren={false}>{copy.title}</UiNode><UiNode as="div">
  <UiNode as="p" translateChildren={false}>{copy.privacy}</UiNode>
  <UiNode as="ol" className="aya-setup-steps" translateChildren={false}>
   <UiNode as="li"><UiNode as="strong">{copy.engine}</UiNode><UiNode as="span" data-ready={Boolean(status.managed?.installed||status.ollama?.online)}>{status.managed?.installed?`${copy.managed} · ${status.managed.version}`:status.ollama?.online?copy.ollamaOnline:copy.missing}</UiNode></UiNode>
   <UiNode as="li"><UiNode as="strong">{copy.model}</UiNode><UiNode as="span" data-ready={Boolean(selected)} data-aya-model-state={selectedLoaded?'loaded':selected?'listed':'missing'}><UserText>{selected?`${selected.label??selected.name} · ${(selected.size/1e9).toFixed(2)} GB${selectedLoaded?` · ${center.loaded}`:''}`:copy.choose}</UserText></UiNode></UiNode>
   <UiNode as="li"><UiNode as="strong">{copy.ready}</UiNode><UiNode as="span">{copy.replyHint}</UiNode></UiNode>
  </UiNode>
  <UiNode as="label">Kurulu yerel model<UiNode as="select" aria-label="Kurulu yerel model" value={model} disabled={busy||working||checking} onChange={e=>{if(!busy&&!working&&!checking&&!acceptanceLock.current)onChoose(e.target.value);}}><UiNode as="option" value="">Model seçin</UiNode>{status.models.map(m=><UiNode as="option" key={m.name} value={m.name} translateChildren={false}>{m.label??m.name} · {(m.size/1e9).toFixed(2)} GB</UiNode>)}</UiNode></UiNode>
  <UiNode as="section" translateChildren={false} className="aya-model-profile" aria-label={center.hardware} data-aya-profile={profile?.name}>
   <UiNode as="strong" translateChildren={false}>{center.hardware}</UiNode>
   {hardware&&profile?<>
    <UiNode as="p" translateChildren={false}>{`${profile.name} · ${numberFormat.format(hardware.memoryBytes/(1024**3))} ${center.ramUnit} · ${hardware.cpuThreads} ${center.threads}`}</UiNode>
    <UiNode as="p" translateChildren={false}>{`${profile.maxTokens} ${center.tokenUnit} · ${center.maxTokens}`}</UiNode>
    {options.maxTokens===profile.maxTokens?<UiNode as="small" translateChildren={false}>{center.activeLimit}</UiNode>:<UiNode as="button" translateChildren={false} type="button" disabled={busy||working||checking} onClick={()=>{onError(saveAyaOptions({maxTokens:profile.maxTokens})?'':center.saveError);}}>{center.applyLimit}</UiNode>}
   </>:<UiNode as="p" translateChildren={false}>{center.unknownHardware}</UiNode>}
  </UiNode>
  <UiNode as="details" translateChildren={false} className="aya-model-catalog">
   <UiNode as="summary" translateChildren={false}>{center.catalog}</UiNode>
   {[{kind:'managed',entry:managedModel,caption:center.managed},{kind:'experimental',entry:modelCatalog.experimental,caption:center.experimental}].map(({kind,entry,caption})=><UiNode as="article" translateChildren={false} key={entry.id} data-aya-catalog-kind={kind}>
    <UiNode as="strong" translateChildren={false}>{entry.label}</UiNode>
    <UiNode as="p" translateChildren={false}>{caption} · {numberFormat.format(entry.bytes/1e9)} GB{kind==='managed'?` · ${managedFileFound?center.fileAvailable:center.fileMissing}`:''}</UiNode>
    <UiNode as="dl" translateChildren={false}><UiNode as="dt" translateChildren={false}>{center.publisher}</UiNode><UiNode as="dd" translateChildren={false}>{entry.publisher}</UiNode><UiNode as="dt" translateChildren={false}>{center.license}</UiNode><UiNode as="dd" translateChildren={false}>{entry.license}</UiNode><UiNode as="dt" translateChildren={false}>{center.hashAlgorithm}</UiNode><UiNode as="dd" translateChildren={false}><UiNode as="code" translateChildren={false}>{entry.sha256}</UiNode></UiNode></UiNode>
    <UiNode as="a" translateChildren={false} href={`${entry.repository}/tree/${entry.revision}`} target="_blank" rel="noopener noreferrer">{center.source}</UiNode>
   </UiNode>)}
  </UiNode>
  {status.managed?.installerAvailable===false&&<UiNode as="p" translateChildren={false}>{center.windowsInstall}</UiNode>}
  <UiNode as="div" className="aya-engine-actions"><UiNode as="button" type="button" disabled={busy||working||checking||progress.running||ollamaProgress?.running||status.managed?.running||status.managed?.installerAvailable===false} onClick={()=>void run('install')}>Yerel motoru kur</UiNode><UiNode as="button" type="button" disabled={checking||busy||working} onClick={()=>void run('refresh')}>{checking?'Kontrol ediliyor…':'Motoru ve modelleri yenile'}</UiNode>{status.managed?.running&&<UiNode as="button" type="button" disabled={busy||working} onClick={()=>void run('stop')}>Durdur</UiNode>}</UiNode>
  {progress.running&&<UiNode as="button" type="button" disabled={working} onClick={()=>void run('cancel')}>İndirmeyi durdur</UiNode>}
  {status.managed&&!status.managed.installed&&status.managed.models.length>0&&<UiNode as="p" role="status" translateChildren={false}>{ayaSetupError('AYA_ENGINE_MISSING',locale)}</UiNode>}
  {progress.status&&<AyaSetupProgress progress={progress} label={copy.progress} stage={progress.status==='failed'||progress.status==='engine'?stage:t(stage)} locale={locale}/>}
  <UiNode as="details" ref={alternatives} className="aya-other-models"><UiNode as="summary" translateChildren={false}>{copy.alternative}</UiNode>
  <UiNode as="button" type="button" disabled={busy||working||checking||progress.running||ollamaProgress?.running||status.managed?.running} onClick={()=>void run('import')}>Yerel model ekle</UiNode>
  <UiNode as="section" className="aya-ollama-setup" translateChildren={false}><UiNode as="strong">{downloadCopy.title}</UiNode><UiNode as="p">{downloadCopy.hint}</UiNode>{status.ollama?.online?<UiNode as="button" type="button" disabled={busy||working||checking||progress.running||ollamaProgress?.running} onClick={()=>void run('ollama')}>{downloadCopy.download}</UiNode>:<UiNode as="p">{downloadCopy.offline} <UiNode as="a" href="https://ollama.com/download/windows" target="_blank" rel="noopener noreferrer">{downloadCopy.getOllama} ↗</UiNode></UiNode>}
  {ollamaProgress?.running&&<UiNode as="button" type="button" disabled={working} onClick={()=>void run('ollama-cancel')}>{downloadCopy.cancel}</UiNode>}
  {ollamaProgress?.status&&<AyaSetupProgress progress={ollamaProgress} label={copy.ollamaProgress} stage={t(ayaDownloadStatus(ollamaProgress.status))} locale={locale}/>}</UiNode></UiNode>
  <AyaAcceptancePanel model={selected?.name??''} disabled={busy||working||checking||progress.running||Boolean(ollamaProgress?.running)} beforeAcceptance={async()=>{if(lock.current)return false;return await beforeAcceptance?.()??true;}} onAcceptanceBusyChange={onAcceptanceBusyChange} onRunningChange={value=>{acceptanceLock.current=value;setAcceptanceBusy(value);}}/>
 </UiNode></UiNode>;
}
