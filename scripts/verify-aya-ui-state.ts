import assert from 'node:assert/strict';
import {beginAyaMemoryEdit,checkAyaMemoryEdit,createAyaStatusRefreshGate,selectAyaModel} from '../src/lib/aya-ui-state';
import {addAyaMemory,importAyaKnowledgeFile,readAyaKnowledge,saveAyaKnowledge} from '../src/lib/aya-knowledge';
import {ayaSessionRevision,readAyaState,saveAyaOptions,saveAyaSessionIfCurrent,deleteAyaSession,type AyaSession} from '../src/lib/aya-local-state';
import {ayaCadSessionScope,ayaScopedKey,enterAyaWorkspace} from '../src/lib/aya-storage-scope';
import {ayaProposalBlock} from '../src/lib/aya-cad-agent';

const memory={goal:'Cuma teslim',decisions:['Önce prova'],openQuestions:['Kurye saati?']};
const draft={...beginAyaMemoryEdit('session-a',memory),goal:'Kullanıcının tamamlanmamış taslağı'};
assert.deepEqual(checkAyaMemoryEdit(draft,'session-a',memory,true),{ok:false,reason:'busy'},'A submitted form cannot bypass the busy guard.');
assert.deepEqual(checkAyaMemoryEdit(draft,'session-b',{goal:'',decisions:[],openQuestions:[]},false),{ok:false,reason:'session-changed'},'A draft from another conversation cannot commit.');
const incoming={goal:'Pazartesi teslim',decisions:['Önce kayıt'],openQuestions:[]};
assert.deepEqual(checkAyaMemoryEdit(draft,'session-a',incoming,false),{ok:false,reason:'memory-changed'},'A newer model or explicit memory control cannot be overwritten by a stale editor.');
assert.equal(draft.goal,'Kullanıcının tamamlanmamış taslağı','Conflict detection preserves the draft.');
const reloaded=beginAyaMemoryEdit('session-a',incoming);
assert.deepEqual(checkAyaMemoryEdit(reloaded,'session-a',incoming,false),{ok:true,memory:incoming},'Explicit reload permits editing the current memory.');
assert.deepEqual(checkAyaMemoryEdit({...reloaded,decisions:'1\n2\n3\n4\n5\n6'},'session-a',incoming,false),{ok:false,reason:'invalid'});
assert.deepEqual(checkAyaMemoryEdit({...reloaded,questions:'a'.repeat(241)},'session-a',incoming,false),{ok:false,reason:'invalid'});
const accepted=checkAyaMemoryEdit({...reloaded,goal:'  Güncel hedef  ',decisions:'\n Kontrol \n\n Kaydet \n'},'session-a',incoming,false);
assert.deepEqual(accepted,{ok:true,memory:{goal:'Güncel hedef',decisions:['Kontrol','Kaydet'],openQuestions:[]}});

const gate=createAyaStatusRefreshGate();
const first=gate.begin(),second=gate.begin();
assert.equal(gate.isCurrent(first),false,'An earlier status result cannot replace the latest model list.');
assert.equal(gate.isCurrent(second),true);
let selected='model-b';
if(gate.isCurrent(second))selected=selectAyaModel(selected,[{name:'model-a'},{name:'model-b'}]);
if(gate.isCurrent(first))selected=selectAyaModel(selected,[]);
assert.equal(selected,'model-b','A valid chosen model survives both list reordering and a stale empty status result.');
const third=gate.begin();assert.equal(gate.isCurrent(second),false,'An older finally/catch cannot change a newer pending refresh.');
gate.invalidate();assert.equal(gate.isCurrent(third),false,'Cleanup invalidates pending status results.');
const afterRemount=gate.begin();assert.equal(gate.isCurrent(third),false);assert.equal(gate.isCurrent(afterRemount),true);
assert.equal(selectAyaModel('missing',[{name:'available'}]),'available');assert.equal(selectAyaModel('missing',[]),'');
assert.equal(selectAyaModel('',[{name:'first-model'},{name:'chosen-model'}],'chosen-model'),'chosen-model','A temporary empty runtime list cannot discard the explicit model preference on recovery.');
assert.equal(selectAyaModel('current-model',[{name:'first-model'},{name:'current-model'}],'missing-model'),'current-model','An available current model survives a missing saved preference.');
assert.equal(selectAyaModel('',[{name:'first-model'}],'missing-model'),'first-model','A genuinely removed preferred model falls back to an installed model.');

const oldWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
const store=new Map<string,string>();
const drafts=new Map<string,string>();
let storageWrites=0;
Object.defineProperty(globalThis,'window',{configurable:true,value:Object.assign(new EventTarget(),{sessionStorage:{getItem:(key:string)=>drafts.get(key)??null,setItem:(key:string,value:string)=>{drafts.set(key,value);},removeItem:(key:string)=>{drafts.delete(key);}}})});
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{storageWrites++;store.set(key,value);}}});
const note=(id:string)=>({id,title:id,content:'Synthetic note '+id,kind:'memory' as const});
function pendingFile(name='incoming.txt') {
 let resolve!:(value:string)=>void;
 const text=new Promise<string>(done=>{resolve=done;});
 return {file:{name,size:100,text:()=>text} as File,finish:resolve};
}
try {
 assert.equal(saveAyaOptions({saveHistory:true}),true);
 const session:AyaSession={id:'revision-session',title:'First goal',updatedAt:100,messages:[{role:'user',content:'Initial question'}],workingMemory:memory};
 assert.equal(saveAyaSessionIfCurrent(session,null),'saved');
 const staleRevision=ayaSessionRevision(readAyaState().sessions[0]);
 const beforeReadOnly=store.get('dentaya:aya-core:v1'),writesBeforeReadOnly=storageWrites;
 assert.equal(saveAyaSessionIfCurrent({...session,updatedAt:200},staleRevision),'unchanged','Opening an unchanged stored conversation does not create a new revision.');
 assert.equal(store.get('dentaya:aya-core:v1'),beforeReadOnly,'A read-only save leaves the exact persisted bytes and updatedAt untouched.');
 assert.equal(storageWrites,writesBeforeReadOnly,'A no-op save does not write storage or trigger other windows.');
 assert.equal(ayaSessionRevision(readAyaState().sessions[0]),staleRevision);
 const otherSession={...session,id:'other-session',title:'Other work',updatedAt:150};
 assert.equal(saveAyaSessionIfCurrent(otherSession,null),'saved');
 assert.equal(saveAyaSessionIfCurrent({...session,updatedAt:201},staleRevision),'unchanged');
 assert.equal(readAyaState().sessions[0].id,'other-session','A read-only open must not move an old conversation ahead of newer work.');
 assert.equal(deleteAyaSession('other-session'),true);
 const newer={...session,messages:[{role:'user' as const,content:'A newer question in another window'}],workingMemory:incoming};
 assert.equal(saveAyaSessionIfCurrent(newer,staleRevision),'saved');
 assert.equal(saveAyaSessionIfCurrent({...session,updatedAt:101},staleRevision),'conflict','A delayed reply cannot replace newer content even when timestamps did not change.');
 assert.equal(saveAyaSessionIfCurrent(newer,staleRevision),'conflict','The full revision gate still rejects a stale writer even if its proposed content happens to match.');
 assert.equal(readAyaState().sessions[0].messages[0].content,'A newer question in another window');
 const currentRevision=ayaSessionRevision(readAyaState().sessions[0]);
 assert.equal(saveAyaOptions({role:'lab'}),true);
 assert.equal(saveAyaSessionIfCurrent({...newer,updatedAt:102},currentRevision),'unchanged','Unrelated preference changes do not rewrite conversation activity.');
 assert.equal(readAyaState().options.role,'lab');
 const deletedRevision=ayaSessionRevision(readAyaState().sessions[0]);
 assert.equal(deleteAyaSession(session.id),true);
 assert.equal(saveAyaSessionIfCurrent(newer,deletedRevision),'conflict','A stale active window must not resurrect a deleted stored conversation.');
 assert.equal(readAyaState().sessions.length,0);
 assert.equal(saveAyaSessionIfCurrent({...newer,id:'separate-copy'},null),'saved','An explicit separate conversation can preserve the local work without replacing the original.');
 assert.equal(saveAyaOptions({saveHistory:false}),true);
 assert.equal(saveAyaSessionIfCurrent(newer,null),'disabled');
 assert.equal(readAyaState().sessions.length,0,'History opt-out remains effective at the time of commit.');

 assert.equal(saveAyaKnowledge([note('delete-me')]),true);
 const firstImport=pendingFile(),importing=importAyaKnowledgeFile(firstImport.file);
 assert.equal(saveAyaKnowledge([]),true);assert.equal(addAyaMemory('Concurrent note','Synthetic concurrent content'),true);
 const concurrentId=readAyaKnowledge().items[0].id;
 assert.equal(saveAyaKnowledge(readAyaKnowledge().items,false),true);
 firstImport.finish('Synthetic imported document');await importing;
 assert.equal(readAyaKnowledge().items.some(item=>item.id==='delete-me'),false,'An import must not resurrect a note deleted while the file was being read.');
 assert.equal(readAyaKnowledge().items.some(item=>item.id===concurrentId),true,'An import preserves notes added while reading.');
 assert.equal(readAyaKnowledge().enabled,false,'A concurrent notebook opt-out is preserved.');
 assert.equal(readAyaKnowledge().items.length,2);

 assert.equal(saveAyaKnowledge([],true),true);
 const fileA=pendingFile('first.txt'),fileB=pendingFile('second.txt');
 const importA=importAyaKnowledgeFile(fileA.file),importB=importAyaKnowledgeFile(fileB.file);
 fileB.finish('Second document');await importB;fileA.finish('First document');await importA;
 assert.deepEqual(readAyaKnowledge().items.map(item=>item.title).sort(),['first','second'],'Concurrent imports merge with the latest committed notebook.');

 assert.equal(saveAyaKnowledge(Array.from({length:63},(_,i)=>note('capacity-'+i))),true);
 const capacityFile=pendingFile(),capacityImport=importAyaKnowledgeFile(capacityFile.file);
 assert.equal(addAyaMemory('Last available slot','Concurrent content'),true);
 capacityFile.finish('An additional document');await assert.rejects(capacityImport,/AYA_KNOWLEDGE_INVALID/);
 assert.equal(readAyaKnowledge().items.length,64,'Capacity is checked at commit; failure preserves existing notes.');
 assert.equal(readAyaKnowledge().items.at(-1)?.title,'Last available slot');

 assert.equal(saveAyaKnowledge([note('same-id')]),true);
 const duplicateFile=pendingFile('notes.json'),duplicateImport=importAyaKnowledgeFile(duplicateFile.file);
 duplicateFile.finish(JSON.stringify({format:'dentaya-aya-knowledge',version:1,items:[{...note('same-id'),content:'Explicit imported content'}]}));await duplicateImport;
 assert.equal(readAyaKnowledge().items.length,1,'Imports deduplicate by stable note id.');
 assert.equal(readAyaKnowledge().items[0].content,'Explicit imported content');

 const {AYA_CHAT_WORKSPACE_KEY,getAyaChatWorkspace}=await import('../src/lib/aya-chat-workspace');
 enterAyaWorkspace('test-user','clinic');
 assert.equal(readAyaState().sessions.length,0);
 assert.equal(saveAyaOptions({saveHistory:true}),true);
 assert.equal(saveAyaSessionIfCurrent(session,null),'saved');
 assert.equal(saveAyaKnowledge([note('clinic-only')]),true);
 const clinic=getAyaChatWorkspace(),clinicDraftKey=ayaScopedKey(AYA_CHAT_WORKSPACE_KEY);
 const work={...session,workingMemory:memory,draft:'Clinic draft',pendingQuestion:'Clinic pending',revision:null};
 clinic.remember(work,true);
 assert.ok(drafts.has(clinicDraftKey));
 assert.equal(readAyaKnowledge().items[0].id,'clinic-only');
 const delayed=pendingFile(),delayedImport=importAyaKnowledgeFile(delayed.file);

 enterAyaWorkspace('test-user','laboratory');
 store.set(ayaScopedKey('dentaya:aya-knowledge:v1'),'{broken');
 assert.deepEqual(readAyaKnowledge().items,[],'Malformed new-scope storage fails closed');
 assert.deepEqual(readAyaKnowledge().items,[],'Repeated reads cannot recover the cached note from another scope');
 assert.equal(readAyaState().sessions.length,0,'Saved chats are distinct by organization');
 assert.equal(getAyaChatWorkspace().restore(false,[]),undefined,'Transient chats are distinct by organization');
 assert.equal(clinic.isCurrent(),false);
 assert.equal(drafts.has(clinicDraftKey),false,'Leaving a workspace clears prior tab draft cache');
 clinic.remember(work,true);
 assert.equal(drafts.has(clinicDraftKey),false,'A late callback cannot recreate a cleared workspace cache');
 enterAyaWorkspace('test-user','clinic');
 delayed.finish('File completed after switching out and back');
 await assert.rejects(delayedImport,/AYA_KNOWLEDGE_INVALID/);
 assert.deepEqual(readAyaKnowledge().items.map(item=>item.id),['clinic-only']);
 assert.equal(readAyaState().sessions[0].id,session.id,'Returning after authorization restores only the persistent scoped history');
 assert.equal(getAyaChatWorkspace().restore(true,[session])?.draft,'','Returning cannot restore a cleared transient draft');
 enterAyaWorkspace(null,null);
 assert.equal(readAyaState().sessions.length,0);
 assert.deepEqual(readAyaKnowledge().items.map(item=>item.id),['same-id'],'Existing guest data stays isolated from authenticated workspaces');

 const cadScope=({user='technician-a',org='shared-lab',job='job-a',scan='scan:master',unit='46'}={})=>ayaCadSessionScope(user,org,job,scan,unit);
 assert.equal(cadScope(),'','A signed-out renderer cannot open a cached CAD session');
 enterAyaWorkspace('technician-a','shared-lab');
 const original=cadScope();
 assert.ok(original&&!original.includes('technician-a')&&!original.includes('shared-lab'));
 const decisions=new Map([[original,memory]]);
 enterAyaWorkspace('technician-a','shared-lab');
 assert.equal(decisions.get(cadScope()),memory,'A session refresh keeps the current CAD decisions');
 for(const key of [cadScope({job:'job-b'}),cadScope({scan:'scan:other'}),cadScope({unit:'47'})]){
  assert.ok(key&&!decisions.has(key),'Another case, scan or unit cannot inherit a decision');
 }
 assert.equal(cadScope(),original,'Returning to the original unit in the same session keeps its decisions');
 assert.equal(cadScope({job:'x'.repeat(201)}),'','Do not truncate a scope to the bridge limit');
 for(const [user,org] of [['technician-b','shared-lab'],['technician-a','other-lab'],['technician-a','shared-lab']]){
  enterAyaWorkspace(user,org);
  const next=cadScope({user,org});
  assert.ok(next&&!decisions.has(next),'Account or workspace changes invalidate previous transient CAD sessions');
  if(user!=='technician-a'||org!=='shared-lab')assert.equal(cadScope(),'','An older editor cannot bind to a newer workspace');
  assert.equal(ayaProposalBlock({tool:'save',reason:'Save',scope:original,snapshot:'same'},
   {scope:next,snapshot:'same',availableTools:['save'],unit:'46',restoration:'crown',stage:'review',setupComplete:true,
    sourceReady:true,modelReady:true,marginPoints:22,placed:true,visible:true,unsaved:true,saveFailed:false}),'stale');
 }
} finally {
 if(oldWindow)Object.defineProperty(globalThis,'window',oldWindow);else Reflect.deleteProperty(globalThis,'window');
 if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else Reflect.deleteProperty(globalThis,'localStorage');
}
console.log('PASS: stale session/model-memory editor rejection, no-op conversation saves, explicit separate copy, draft and status guards, notebook merge and capacity, organization-scoped history/notebook/cache isolation, malformed storage and stale import rejection. No browser or model inference.');
