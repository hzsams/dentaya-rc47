'use client';
import {useEffect,useEffectEvent,useLayoutEffect,useRef,useState} from 'react';
import UiNode from '@/lib/i18n/UiNode';
import UserText from '@/lib/i18n/UserText';
import {useTranslation} from '@/lib/i18n';
import type {AyaCadContext,AyaCadActionEvidence} from '@/lib/aya-cad-assistance';
import {createAyaStatusRefreshGate,selectAyaModel} from '@/lib/aya-ui-state';
import {ayaSetupError} from '@/lib/aya-setup-status';
import {ayaProposalBlock,type AyaActionResult} from '@/lib/aya-cad-agent';
import {resolveAyaReply} from '@/lib/aya-conversation';
import {normalizeMemory,type AyaWorkingMemory,type AyaProposal,type AyaCadTool} from '../../../electron/aya/agent.cjs';
import {ayaAgentText} from '@/lib/i18n/aya-agent';
import {CopyAyaResponse} from '../ai/AyaMessageTools';
import {WORK_TOOLS_TEXT} from '@/lib/i18n/work-tools';
import {dentalFactLanguage} from '@/lib/dental-language';
import {cadChecklist,nextCadAction} from '../../../electron/aya/assistant.cjs';
import {cadSectionText} from '@/lib/i18n/cad-section';
import {readAyaKnowledge} from '@/lib/aya-knowledge';
import {readAyaState,type AyaMessage} from '@/lib/aya-local-state';
import AyaKnowledgePanel from '../ai/AyaKnowledgePanel';
import AyaSources from '../ai/AyaSources';
type Message=AyaMessage&{proposals?:AyaProposal[];cadScope?:string;guide?:boolean};
type Event=AyaCadActionEvidence;
type PendingMemory={id:string;scope:AyaCadContext['scope'];snapshot:AyaCadContext['snapshot'];cancelled:boolean;done:Promise<void>};
type Session={draft:string;pendingDraft:string;messages:Message[];memory:AyaWorkingMemory;events:Event[]};
type PendingActionReview={evidence:Event;messages:Message[];events:Event[];interaction:number;waitForAutosave:boolean;autosaveObserved:boolean};
const GEOMETRY_EDITS:ReadonlySet<AyaCadTool>=new Set(['place','internal-fit','crown-shell','undo','redo']);
// Panel close/reopen keeps the current task in process memory, scoped to project/source/unit.
const sessions=new Map<string,Session>();
const sessionListeners=new Map<string,Set<(session:Session)=>void>>();
function cacheSession(scope:string,session:Session){
 if(!scope)return;
 sessions.delete(scope);sessions.set(scope,session);
 while(sessions.size>8)sessions.delete(sessions.keys().next().value!);
}
type Props={context:AyaCadContext;onClose:()=>void;onRun?:(p:AyaProposal)=>Promise<AyaActionResult>;onPlace?:()=>void;onSave?:()=>void;onSetup?:()=>void;onShow?:()=>void;onNext?:()=>void};
export default function CadAyaPanel({context,onClose,onRun,onPlace,onSave,onSetup,onShow,onNext}:Props){
 const {t,locale}=useTranslation(),copy=ayaAgentText(locale),toolsCopy=WORK_TOOLS_TEXT[dentalFactLanguage(locale)];
 const scope=context.scope??'',saved=sessions.get(scope);
 // A closed request is cancelled, but its original question stays available for
 // retry. A reopened panel consumes that draft without adopting the old request.
 const [draft,setDraft]=useState(saved?.draft||saved?.pendingDraft||''),[pendingDraft,setPendingDraft]=useState(''),[messages,setMessages]=useState<Message[]>(()=>saved?.messages??[]),[memory,setMemory]=useState(()=>saved?.memory??normalizeMemory(null)),[events,setEvents]=useState<Event[]>(()=>saved?.events??[]);
 const [activeAction,setActiveAction]=useState<AyaCadTool|null>(null);
 const [actionReview,setActionReview]=useState<PendingActionReview|null>(null);
 const [busy,setBusy]=useState(false),[model,setModel]=useState(''),[error,setError]=useState(''),[models,setModels]=useState<{name:string;size:number;label?:string}[]>([]);
 const [runtimeBusy,setRuntimeBusy]=useState(false),[guideMode,setGuideMode]=useState(false);
 const live=useRef(true),lock=useRef(false),request=useRef(''),contextRef=useRef(context),inputRef=useRef<HTMLTextAreaElement|null>(null),logRef=useRef<HTMLDivElement|null>(null),followBottom=useRef(true);
 const cancelPending=useRef<((reason:string)=>void)|null>(null),requestSnapshot=useRef('');
 const pendingMemory=useRef<PendingMemory|null>(null);
 const interaction=useRef(0);
 const initialFocusPending=useRef(true);
 const refreshGate=useRef(createAyaStatusRefreshGate()),modelPreference=useRef('');
 // Publish committed context before a click; render must never mutate a shared ref.
 useLayoutEffect(()=>{
  contextRef.current=context;
  if(request.current&&requestSnapshot.current!==context.snapshot)cancelPending.current?.('LOCAL_CONTEXT_CHANGED');
  const pending=pendingMemory.current;
  if(pending&&!pending.cancelled&&(pending.scope!==context.scope||pending.snapshot!==context.snapshot)){
   pending.cancelled=true;
   void window.dentayaDesktop?.localAyaCancel?.(pending.id).catch(()=>{});
  }
 },[context]);
 function cancel(){cancelPending.current?.('LOCAL_CANCELLED');void window.dentayaDesktop?.localAyaCancel?.();}

 useLayoutEffect(()=>{cacheSession(scope,{draft,pendingDraft,messages:messages.slice(-64),memory,events:events.slice(-8)});},[scope,draft,pendingDraft,messages,memory,events]);
 useEffect(()=>{
  if(!scope)return;
  // Late tool results update evidence/history, never the reopened composer's draft.
  const update=(session:Session)=>{if(live.current){setMessages(session.messages);setMemory(session.memory);setEvents(session.events);}};
  const listeners=sessionListeners.get(scope)??new Set<(session:Session)=>void>();listeners.add(update);sessionListeners.set(scope,listeners);
  return()=>{listeners.delete(update);if(!listeners.size)sessionListeners.delete(scope);};
 },[scope]);
 useEffect(()=>{const log=logRef.current;if(log&&followBottom.current)log.scrollTop=log.scrollHeight;},[messages,busy]);
 useLayoutEffect(()=>{
  initialFocusPending.current=true;
  const previous=document.activeElement;
  return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
 },[]);
 useLayoutEffect(()=>{
  if(!initialFocusPending.current||context.isSaving||!inputRef.current||inputRef.current.disabled)return;
  inputRef.current.focus();initialFocusPending.current=false;
 },[context.isSaving]);
 async function refreshModels(){
  const id=refreshGate.current.begin();
  try{const result=await window.dentayaDesktop?.localAyaStatus?.();if(!live.current||!refreshGate.current.isCurrent(id))return;const available=result&&!result.progress.running&&(result.ok||(pendingMemory.current&&result.error==='LOCAL_BUSY'))?result.models:[];setRuntimeBusy(Boolean(result?.progress.running||result?.error==='LOCAL_BUSY'));setModels(available);setModel(current=>selectAyaModel(current||modelPreference.current,available));}
  catch{if(live.current&&refreshGate.current.isCurrent(id)){setRuntimeBusy(false);setModels([]);setModel('');}}
 }
 useEffect(()=>{const gate=refreshGate.current;live.current=true;void refreshModels();const focus=()=>void refreshModels();window.addEventListener('focus',focus);
  return()=>{live.current=false;gate.invalidate();window.removeEventListener('focus',focus);
   const pending=pendingMemory.current;
   if(pending){pending.cancelled=true;void window.dentayaDesktop?.localAyaCancel?.(pending.id).catch(()=>{});}
   if(request.current){cancelPending.current?.('LOCAL_CANCELLED');void window.dentayaDesktop?.localAyaCancel?.();}};
 },[]);
 useEffect(()=>{if(!runtimeBusy)return;const timer=setInterval(()=>void refreshModels(),1500);return()=>clearInterval(timer);},[runtimeBusy]);
 function extractMemory(prompt:string,answer:string,captured:AyaCadContext){
  const api=window.dentayaDesktop;
  if(!api?.localAyaChat||answer.length>12000)return;
  const pending:PendingMemory={id:crypto.randomUUID(),scope:captured.scope,snapshot:captured.snapshot,cancelled:false,done:Promise.resolve()};
  pendingMemory.current=pending;
  pending.done=(async()=>{
   try{
    // Only the actual user message and its reply reach the isolated memory task.
    const result=await api.localAyaChat!({task:'memory',agent:true,assistantReply:answer,requestId:pending.id,prompt,model,locale,detail:'concise',history:[],workingMemory:memory});
    const current=contextRef.current;
    if(live.current&&!pending.cancelled&&pendingMemory.current===pending&&current.scope===captured.scope&&current.snapshot===captured.snapshot&&result.ok&&result.workingMemory){
     setMemory(normalizeMemory(result.workingMemory));
    }
   }catch{ /* Memory failure leaves the completed answer and prior agreements available. */ }
   finally{if(pendingMemory.current===pending)pendingMemory.current=null;}
  })();
 }
 async function settleMemoryWork(){
  const pending=pendingMemory.current;
  if(!pending)return true;
  pending.cancelled=true;
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   return await Promise.race([
    (async()=>{await window.dentayaDesktop?.localAyaCancel?.(pending.id).catch(()=>{});await pending.done;return true;})(),
    new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),2000);}),
   ]);
  }finally{clearTimeout(timer);}
 }
 // The bounded action follow-up must never replace an unsent question.
 async function send(text=draft,previous=messages,actionEvents=events,preserveDraft=false){
  const prompt=text.trim();if(!prompt||prompt.length>8000||lock.current||contextRef.current.isSaving)return;
  ++interaction.current;setActionReview(null);
  lock.current=true;followBottom.current=true;setBusy(true);setPendingDraft(preserveDraft?'':prompt);if(!preserveDraft)setDraft('');setError('');
  const requestId=crypto.randomUUID(),captured=contextRef.current;
  const priorMemory=pendingMemory.current;
  if(priorMemory)priorMemory.cancelled=true;
  request.current=requestId;requestSnapshot.current=captured.snapshot??'';
  const prior=previous.at(-1);
  const base=(prior?.role==='user'&&prior.content===prompt&&prior.cadScope===captured.scope?previous.slice(0,-1):previous).slice(-64),guide=guideMode,user:Message={role:'user',content:prompt,cadScope:captured.scope,guide};
  const modelHistory=base.filter(message=>!message.guide&&message.engine!=='guide');
  setMessages([...base,user]);
  let timeout:ReturnType<typeof setTimeout>|undefined,aborted=false;
  try{
   const notebook=readAyaKnowledge(),api=window.dentayaDesktop,options=readAyaState().options,cadContext={...captured,recentActions:actionEvents.slice(-8)};
   const result=await resolveAyaReply({prompt,cadContext,workingMemory:memory,knowledge:notebook.enabled?notebook.items:[],history:guide?base:modelHistory,options,locale,mode:guide?'guide':'conversation'},{t,callModel:!guide&&model&&api?.localAyaChat?()=>{
    const cancelled=new Promise<{ok:false;error:string}>(resolve=>{cancelPending.current=reason=>{aborted=true;resolve({ok:false,error:reason});if(reason!=='LOCAL_CANCELLED')void api.localAyaCancel?.();};timeout=setTimeout(()=>cancelPending.current?.('LOCAL_TIMEOUT'),185000);});
    const planned=(async()=>{
     if(!await settleMemoryWork())return {ok:false,error:'LOCAL_BUSY'};
     if(!live.current||request.current!==requestId||aborted)return {ok:false,error:'LOCAL_CANCELLED'};
     return api.localAyaChat!({agent:true,workingMemory:memory,requestId,prompt,model,locale,detail:'detailed',options,history:modelHistory,knowledge:notebook.enabled?notebook.items:[],useMemory:notebook.enabled,cadContext});
    })();
    return Promise.race([planned,cancelled]);
   }:undefined});
   if(!live.current||request.current!==requestId)return;
   // A response for another geometry/task cannot change this task's memory or offer executable tools.
   if(captured.scope!==contextRef.current.scope||captured.snapshot!==contextRef.current.snapshot){if(!preserveDraft)setDraft(prompt);setError(copy.stale);return;}
   if(!result.ok){
    if(!preserveDraft)setDraft(prompt);
    setError(result.error==='LOCAL_INVALID_PLAN'?copy.invalid:result.error.startsWith('AYA_ENGINE_')?ayaSetupError(result.error,locale):result.error==='LOCAL_CANCELLED'?copy.cancelled:result.error==='GUIDE_NO_MATCH'?copy.guideNoMatch:copy.modelUnavailable);
    return;
   }
   setMessages([...base,user,{role:'assistant',content:result.output,engine:guide?'guide':result.engine,references:result.references,proposals:result.proposals,cadScope:captured.scope,guide}]);
   if(result.kind==='control'&&result.workingMemory)setMemory(result.workingMemory);
   if(result.kind==='model'&&!preserveDraft)extractMemory(prompt,result.output,captured);
  }catch{if(live.current&&request.current===requestId){if(!preserveDraft)setDraft(prompt);setError(copy.modelUnavailable);}}

  finally{if(timeout)clearTimeout(timeout);if(request.current===requestId){lock.current=false;request.current='';cancelPending.current=null;if(live.current){setPendingDraft('');setBusy(false);}}}
 }
 async function apply(proposal:AyaProposal,fromModel=false){
  if(!onRun||lock.current)return;
  const captured=contextRef.current;
  if(ayaProposalBlock(proposal,captured)){setError(copy.stale);return;}
  const actionInteraction=++interaction.current;
  setActionReview(null);
  lock.current=true;setBusy(true);setActiveAction(proposal.tool);setError('');followBottom.current=true;
  let result:AyaActionResult;
  try{result=await onRun(proposal);}catch{result={ok:false,message:copy.failed};}
  lock.current=false;
  const evidence=result.evidence;
  // Only the host can bind a completed callback to its committed post-action state.
  // A result without that provenance remains visible as history, not current evidence.
  const cached=sessions.get(captured.scope??''),nextEvents=[...(cached?.events??events),...(evidence&&evidence.scope===captured.scope?[evidence]:[])].slice(-8);
  const nextMessages:Message[]=[...(cached?.messages??messages),{role:'assistant',engine:'core',content:copy.toolResult+' · '+copy.tools[proposal.tool]+'\n'+(result.ok?copy.done:copy.failed)+' · '+result.message,cadScope:captured.scope}];
  // Publish the actual result into its original unit, including a panel reopened before completion.
  const session={draft:cached?.draft??draft,pendingDraft:cached?.pendingDraft??pendingDraft,messages:nextMessages.slice(-64),memory:cached?.memory??memory,events:nextEvents};
  if(captured.scope)cacheSession(captured.scope,session);
  if(!live.current){if(captured.scope)for(const update of sessionListeners.get(captured.scope)??[])update(session);return;}
  setBusy(false);setActiveAction(null);
  if(captured.scope!==contextRef.current.scope)return;
  setEvents(nextEvents);setMessages(nextMessages);if(!result.ok)setError(result.message);
  const geometryEdit=GEOMETRY_EDITS.has(proposal.tool);
  const reviewable=proposal.tool==='inspect'||fromModel&&(geometryEdit||proposal.tool==='save');
  if(result.ok&&reviewable&&!guideMode&&model&&evidence?.ok&&evidence.tool===proposal.tool){
   setActionReview({evidence,messages:nextMessages,events:nextEvents,interaction:actionInteraction,waitForAutosave:geometryEdit,autosaveObserved:false});
  }
 }
 const reviewAction=useEffectEvent((review:PendingActionReview)=>{
  const current=contextRef.current,{evidence}=review;
  if(!live.current||guideMode||!model||interaction.current!==review.interaction||evidence.scope!==current.scope||evidence.dataToken!==current.dataToken){
   setActionReview(null);return;
  }
  if(current.isSaving||review.waitForAutosave&&(!review.autosaveObserved||current.unsaved&&!current.saveFailed))return;
  setActionReview(null);
  if(evidence.snapshot!==current.snapshot||lock.current)return;
  const prompt=evidence.tool==='inspect'?copy.interpret:`${copy.reviewAction} ${copy.tools[evidence.tool]}.`;
  void send(prompt,review.messages,review.events,true);
 });
 useEffect(()=>{
  if(!actionReview)return;
  // A geometry edit queues the editor's existing autosave. Wait for it to settle
  // before starting the next inference, so its busy state cannot invalidate it.
  if(actionReview.waitForAutosave&&context.isSaving&&!actionReview.autosaveObserved){
   setActionReview({...actionReview,autosaveObserved:true});return;
  }
  const frame=requestAnimationFrame(()=>reviewAction(actionReview));
  return()=>cancelAnimationFrame(frame);
 },[actionReview,context,guideMode,model]);
 const checks=cadChecklist(context,t),legacy=nextCadAction(context),legacyActions={setup:{label:t('İş tanımı'),run:onSetup},show:{label:t('Tümünü göster'),run:onShow},place:{label:t('Koleye yerleştir'),run:onPlace},save:{label:t('Kaydet ve çık'),run:onSave},next:{label:t('Sonraki'),run:onNext}};
 const currentProposal=(tool:AyaCadTool):AyaProposal=>({tool,reason:copy.tools[tool],scope:context.scope??'',snapshot:context.snapshot??''});
 // These facts come only from the committed host, independently of reply text.
 // A report for a different geometry, or an unloaded CAD model, is not current.
 const currentReport=context.sourceReady&&context.modelReady&&context.dataToken&&context.report?.dataToken===context.dataToken?context.report:null;
 const antagonistState=context.antagonistReady===true?'loaded':context.antagonistReady===false?'missing':'unknown';
 const saveState=context.isSaving===true?'saving':context.saveFailed===true?'failed':context.unsaved===true?'unsaved':context.unsaved===false?'saved':'unknown';
 const saveLabel=saveState==='saving'?copy.saving:saveState==='failed'?copy.saveFailed:saveState==='unsaved'?copy.unsaved:saveState==='saved'?copy.saved:copy.saveUnknown;
 return <UiNode as="section" className="cad-aya-panel" role="dialog" aria-label="AYA çalışma asistanı" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}>
  <UiNode as="header"><UiNode as="strong" translateChildren={false}>{copy.title}</UiNode><UiNode as="button" type="button" onClick={onClose}>Kapat</UiNode></UiNode>
  <UiNode as="p"><UiNode as="span">Çalışma ünitesi</UiNode><UserText>{' · '+(context.unit||'—')}</UserText></UiNode>
  <UiNode as="p" className="aya-agent-status" translateChildren={false}>{guideMode?copy.guide:model?copy.model:copy.fallback}</UiNode>
  <UiNode as="ul" className="cad-aya-live-facts" data-aya-live-facts aria-label={copy.liveFacts} translateChildren={false}>
   <UiNode as="li" data-aya-fact="antagonist" data-state={antagonistState}>{antagonistState==='loaded'?copy.antagonistLoaded:antagonistState==='missing'?copy.antagonistMissing:copy.antagonistUnknown}</UiNode>
   {context.biteScanLinked && <UiNode as="li" data-aya-fact="bite">{locale==='tr'?'Kapanış kaydı bağlı. Hizalama doğrulanmadı.':'Bite scan linked. Alignment unverified.'}</UiNode>}
   <UiNode as="li" data-aya-fact="report" data-state={currentReport?'current':'missing'}>{currentReport?copy.reportCurrent:copy.noReport}</UiNode>
   <UiNode as="li" data-aya-fact="save" data-state={saveState}>{saveLabel}</UiNode>
  </UiNode>
  {!onRun&&legacy&&<UiNode as="div" className="cad-aya-next" translateChildren={false}><UiNode as="small">{toolsCopy.nextAction}</UiNode><UiNode as="button" type="button" onClick={legacyActions[legacy].run}>{legacyActions[legacy].label}</UiNode></UiNode>}
  {onRun&&<UiNode as="div" className="cad-aya-actions" translateChildren={false}><UiNode as="button" type="button" disabled={busy||context.isSaving} onClick={()=>void send(copy.review)}>{copy.refresh}</UiNode>{(['inspect','show-all','undo','save'] as const).filter(id=>context.availableTools?.includes(id)).map(id=><UiNode as="button" type="button" key={id} data-aya-tool={id} disabled={busy} onClick={()=>void apply(currentProposal(id))}>{copy.tools[id]}</UiNode>)}</UiNode>}
  <UiNode as="details" className="cad-aya-context" translateChildren={false}><UiNode as="summary">{copy.context}<UiNode as="small">{checks.filter(item=>item.state==='ready').length} / {checks.length}</UiNode></UiNode><UiNode as="div" className="cad-aya-context-body">
  <UiNode as="details" className="cad-aya-checklist"><UiNode as="summary" translateChildren={false}>{toolsCopy.check}<UiNode as="small">{checks.filter(item=>item.state==='ready').length} / {checks.length}</UiNode></UiNode><UiNode as="p" translateChildren={false}>{toolsCopy.snapshot}</UiNode><UiNode as="ul">{checks.map(item=><UiNode as="li" key={item.id} data-check-id={item.id} data-check-state={item.state} title={item.state==='ready'?undefined:item.message} translateChildren={false}><UiNode as="span">{toolsCopy[item.id]}</UiNode><UiNode as="strong">{toolsCopy[item.state]}</UiNode></UiNode>)}</UiNode></UiNode>
  <UiNode as="details" className="aya-working-memory" translateChildren={false}><UiNode as="summary">{copy.memory}</UiNode><UiNode as="strong">{copy.goal}</UiNode><UserText>{memory.goal||'—'}</UserText>{memory.decisions.map((s,i)=><UiNode as="p" key={'d'+i}><UserText>{s}</UserText></UiNode>)}{memory.openQuestions.map((s,i)=><UiNode as="p" key={'q'+i}><UserText>{s}</UserText></UiNode>)}<UiNode as="button" disabled={busy} onClick={()=>{if(pendingMemory.current)pendingMemory.current.cancelled=true;setMemory(normalizeMemory(null));}}>{copy.clear}</UiNode></UiNode>
  {onRun&&<UiNode as="details" className="aya-cad-evidence" data-aya-section-evidence={context.section?JSON.stringify(context.section):undefined} translateChildren={false}><UiNode as="summary">{copy.evidence}</UiNode>{context.section&&<UiNode as="p">{cadSectionText(locale).ayaReady}</UiNode>}{currentReport?<UiNode as="div"><UiNode as="p">{currentReport.boundaryEdges??'—'} {copy.openEdges}</UiNode><UiNode as="p">{currentReport.contactReference==='antagonist'?`${currentReport.collisionSamples??0} / ${currentReport.samples??0} ${copy.samples}`:copy.noAntagonist}</UiNode>{currentReport.minimumWallEstimateMm!==undefined&&<UiNode as="p">{copy.estimate}: {currentReport.minimumWallEstimateMm.toFixed(2)} mm</UiNode>}{currentReport.warnings.map((s,i)=><UiNode as="p" key={i}><UserText>{s}</UserText></UiNode>)}</UiNode>:<UiNode as="p">{copy.noReport}</UiNode>}</UiNode>}
  <AyaKnowledgePanel/>
  </UiNode></UiNode>
  <UiNode as="label" translateChildren={false}>{copy.source}<UiNode as="select" aria-label={copy.source} value={guideMode?'guide':'conversation'} disabled={busy} onChange={e=>{setGuideMode(e.target.value==='guide');setError('');}}><UiNode as="option" value="conversation">{copy.localSource}</UiNode><UiNode as="option" value="guide">{copy.guide}</UiNode></UiNode></UiNode>
  {models.length>0&&<UiNode as="label">Kurulu yerel model<UiNode as="select" value={model} disabled={busy} onChange={e=>{modelPreference.current=e.target.value;setModel(e.target.value);}} aria-label="Kurulu yerel model">{models.map(m=><UiNode as="option" key={m.name} value={m.name} translateChildren={false}>{m.label??m.name}</UiNode>)}</UiNode></UiNode>}
  <UiNode as="div" role="log" ref={logRef} onScroll={e=>{const log=e.currentTarget;followBottom.current=log.scrollHeight-log.scrollTop-log.clientHeight<40;}} className="cad-aya-messages" aria-live="polite">
   {messages.map((m,i)=><UiNode as="article" key={i}><UiNode as="strong">{m.role==='user'?'Siz':m.engine==='model'?'AYA · yerel':m.engine==='core'?'AYA Core':'Uygulama rehberi · belge metni'}</UiNode><UserText>{m.content}</UserText><AyaSources references={m.references}/>
    {Boolean(m.proposals?.length)&&<UiNode as="div" className="aya-proposals" translateChildren={false}><UiNode as="strong">{copy.actions}</UiNode>{m.proposals!.map(p=>{const stale=ayaProposalBlock(p,context)!==null;return <UiNode as="div" key={p.tool} data-proposal-tool={p.tool}><UiNode as="strong">{copy.tools[p.tool]}</UiNode><UserText>{p.reason}</UserText><UiNode as="button" type="button" disabled={busy||stale||!onRun} onClick={()=>void apply(p,m.engine==='model')}>{stale?copy.stale:copy.apply}</UiNode></UiNode>;})}</UiNode>}
    {m.role==='assistant'&&<CopyAyaResponse text={m.content}/>}</UiNode>)}
   {busy&&<UiNode as="p" role="status" translateChildren={false}>{copy.planning}</UiNode>}
  </UiNode>
  {error&&<UiNode as="p" role="alert"><UserText>{error}</UserText></UiNode>}
  <UiNode as="form" onSubmit={e=>{e.preventDefault();void send();}}><UiNode as="textarea" ref={inputRef} aria-keyshortcuts="Control+Enter Meta+Enter" onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();void send();}}} aria-label="AYA’ya mesajınız" placeholder="AYA’ya bir şey sorun…" maxLength={8000} rows={3} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy||context.isSaving}/>{busy?activeAction?<UiNode as="button" key="action" type="button" disabled translateChildren={false}>{copy.tools[activeAction]}</UiNode>:<UiNode as="button" key="stop" type="button" onClick={e=>{e.preventDefault();cancel();}}>Durdur</UiNode>:<UiNode as="button" key="send" type="submit" disabled={context.isSaving||!draft.trim()}>Gönder</UiNode>}</UiNode>
  <UiNode as="small" translateChildren={false}>{copy.copied}</UiNode>
 </UiNode>;
}
