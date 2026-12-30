'use client';
import UiNode from '@/lib/i18n/UiNode';
import {useLayoutEffect,useRef,useState} from 'react';
import {selectAyaModel} from '@/lib/aya-ui-state';
import {scanStatusQuery,scanStatusText,scanAction,scanPrompt,scanAdvice,type ScanAction,type ScanFacts} from '@/lib/aya-scan';
import {useTranslation} from '@/lib/i18n';
import UserText from '@/lib/i18n/UserText';

const labels={
  mesh:['Geometri kontrolü','Geometry check'],record:['Kayıt bilgileri','Record details'],
  frame:['Kadrajı sıfırla','Fit to view'],wire:['Tel kafesi aç','Show wireframe'],solid:['Tel kafesi kapat','Hide wireframe'],
  upper:['Üst çene','Upper arch'],lower:['Alt çene','Lower arch'],bite:['Kapanış','Bite']
};
export default function ScanAya({facts,file,scope,onApply}:{facts:ScanFacts;file:File|null;scope:string;onApply:(a:ScanAction)=>void}){
  const {locale,t}=useTranslation(),lang=locale==='tr'?0:1;
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [question,setQuestion]=useState(''),[answer,setAnswer]=useState('');
  const [suggestion,setSuggestion]=useState<ScanAction|null>(null);
  const active=useRef(''),allowed=useRef<ScanAction|null>(null);
  const revision=JSON.stringify(facts);
  function invalidate(){
    const id=active.current;
    active.current='';allowed.current=null;
    if(id)void window.dentayaDesktop?.localAyaCancel?.(id).catch(()=>{});
  }
  useLayoutEffect(()=>{
    setSuggestion(null);setAnswer('');setBusy(false);
    return invalidate;
  },[scope,revision,file,open,locale]);
  useLayoutEffect(()=>{setQuestion('');},[scope]);
  async function ask(){
    if(busy||active.current||!question.trim()||facts.saving)return;
    if(scanStatusQuery(question)) {
      setSuggestion(null);allowed.current=null;
      const status=locale==='tr'||locale==='en'?scanStatusText(facts,locale):[
        t(arch),!facts.loaded&&!facts.saved?t('Dosya seçilmedi'):t(facts.saved?'Kaydedildi':'Kaydedilmedi'),
        facts.loaded?(facts.confirmed?'mm ✓':'mm ?'):''
      ].filter(Boolean).join(' · ');
      setAnswer(t('Uygulama durumu')+' · '+status);
      return;
    }
    const api=window.dentayaDesktop,id=crypto.randomUUID();
    active.current=id;allowed.current=null;
    setBusy(true);setSuggestion(null);setAnswer('');
    try{
      const status=await api?.localAyaStatus?.();
      if(active.current!==id)return;
      const model=status?.ok&&!status.progress.running?selectAyaModel('',status.models):'';
      if(!model||!api?.localAyaChat)throw Error('local');
      const reply=await api.localAyaChat({model,agent:false,moduleId:'scan-studio',allowModuleActions:false,
        useMemory:false,requestId:id,history:[],prompt:scanPrompt(question,facts,locale),locale,detail:'concise'});
      if(active.current!==id)return;
      if(!reply.ok||!reply.output?.trim())throw Error('local');
      const action=scanAction(question,facts);
      allowed.current=action;
      setSuggestion(action);
      setAnswer(scanAdvice(reply.output)||t('İşlem yapılmadı. Güncel durumu kontrol edin.'));
    }catch{
      if(active.current===id)setAnswer(t('Yerel model yanıt vermedi. İşlem yapılmadı.'));
    }finally{
      if(active.current===id){active.current='';setBusy(false);}
    }
  }
  function apply(){
    if(!suggestion||allowed.current!==suggestion||busy||facts.saving||scanAction(question,facts)!==suggestion)return;
    allowed.current=null;setSuggestion(null);setOpen(false);onApply(suggestion);
  }
  const arch=facts.arch==='full'?'Tam ark':facts.arch==='tooth'?'Tek diş':labels[facts.arch][0];
  return <>
    <UiNode as="button" type="button" data-scan-aya-toggle aria-expanded={open} className="scan-tool scan-aya-toggle" onClick={()=>setOpen(!open)}>AYA</UiNode>
    {open&&<UiNode as="section" data-scan-aya className="scan-aya" aria-label="AYA SCAN" onKeyDown={e=>{if(e.key==='Escape')setOpen(false);}}>
      <UiNode as="header"><UiNode as="strong">AYA · SCAN</UiNode><UiNode as="button" type="button" aria-label="Kapat" onClick={()=>setOpen(false)}>×</UiNode></UiNode>
      <UiNode as="div">{arch} · {facts.triangles??'—'} {'üçgen'} · {facts.confirmed?'mm ✓':'mm ?'} · {facts.saving?'Kaydediliyor':facts.saved?'Kaydedildi':'Kaydedilmedi'}</UiNode>
      <UiNode as="textarea" aria-label="AYA" rows={3} maxLength={1000} value={question} disabled={busy}
        placeholder="Tarama hakkında sor…"
        onChange={e=>{setQuestion(e.currentTarget.value);allowed.current=null;setSuggestion(null);setAnswer('');}}/>
      <UiNode as="button" data-scan-ask type="button" disabled={!question.trim()||busy||facts.saving} onClick={ask}>
        {busy?'…':scanStatusQuery(question)?'Durumu göster':'Yerel modele sor'}
      </UiNode>
      <UiNode as="div" role="status">{answer&&<UserText>{answer}</UserText>}</UiNode>
      {suggestion&&<UiNode as="button" data-scan-apply type="button" disabled={busy||facts.saving} onClick={apply}>
        {'Uygula'} · {labels[suggestion][lang]}
      </UiNode>}
    </UiNode>}
  </>;
}
