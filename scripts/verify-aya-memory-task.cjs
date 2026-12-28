'use strict';
const assert=require('node:assert/strict');
const {createLocalAya}=require('../electron/aya-local.cjs');
const {CONTEXT_MARKER}=require('../electron/aya/agent.cjs');
const {modelMessages}=require('../electron/aya/model-messages.cjs');
const model={name:'qwen3:4b',size:2500000000,details:{format:'gguf'}};
const memory={goal:'Cuma teslimini hazırla',decisions:['Kole korunacak'],openQuestions:['Kurye saati?']};
const input={task:'memory',agent:true,model:model.name,prompt:'Kurye saatini 16.40 olarak belirledik; diğer kararımız aynı.',assistantReply:'Teslim planını 16.40 kurye saatine göre sürdürebiliriz.',workingMemory:memory,locale:'tr',history:[{role:'user',content:'OLD_HISTORY_MUST_NOT_ENTER_MEMORY_EXTRACTION'}],cadContext:{scope:'source-a:46',snapshot:'current-a',unit:'46',stage:'inspect',restoration:'Kron',availableTools:['inspect'],marginPoints:32},knowledge:[{id:'note',title:'Kurye',content:'NOTE_MUST_NOT_ENTER_MEMORY_EXTRACTION'}],options:{useKnowledge:true,useNote:true,note:'PERSONAL_NOTE_MUST_NOT_ENTER_MEMORY_EXTRACTION',maxTokens:2048,creativity:.8}};
const keep={operation:'keep'},empty={operation:'replace',values:[]},clear={operation:'clear'};
const decisions=[...memory.decisions,'Kurye 16.40'];
const update={answer:'Memory updated',goal:keep,decisions:{operation:'replace',values:decisions},openQuestions:empty,actions:[]};
(async()=>{
 let payload,mode='valid',calls=0,customReply;
 const api=createLocalAya({fetchImpl:async(url,options)=>{
  assert.ok(url.startsWith('http://127.0.0.1:11434/api/'));assert.equal(options.redirect,'error');
  if(url.endsWith('/tags'))return Response.json({models:[model]});
  if(url.endsWith('/show'))return Response.json({capabilities:['completion']});
  assert.ok(url.endsWith('/chat'));calls++;payload=JSON.parse(options.body);
  if(mode==='private-error')throw Error('PRIVATE_PATH_C:/patients/scan.stl');
  if(mode==='bad-json')return Response.json({done:true,message:{content:'invalid private model detail'}});
  const reply=mode==='tool'?{...update,actions:[{tool:'inspect',reason:'Do this'}]}:
   mode==='clear'?{...update,goal:clear,decisions:empty,openQuestions:empty}:
   mode==='unchanged'?{...update,goal:keep,decisions:keep,openQuestions:keep}:
   mode==='partial'?{...update,goal:clear,decisions:keep,openQuestions:keep}:
   mode==='custom'?customReply:update;
  return Response.json({done:true,message:{content:JSON.stringify(reply)}});
 }});
 const original=JSON.stringify(input);let tokens=0;
 let result=await api.chat(input,7,s=>s,()=>tokens++);
 assert.equal(result.ok,true,result.error);assert.deepEqual(result.workingMemory,{goal:memory.goal,decisions:[...memory.decisions,'Kurye 16.40'],openQuestions:[]});assert.deepEqual(result.proposals,[]);assert.deepEqual(result.references,[]);assert.equal(tokens,0,'Memory JSON must never stream into the conversation');
 assert.equal(payload.stream,false);assert.equal(payload.think,false);assert.equal(payload.options.num_predict,512);assert.equal(payload.options.temperature,0);assert.equal(payload.format.properties.actions.maxItems,0);assert.deepEqual(payload.format.properties.goal.oneOf.map(rule=>rule.properties.operation.enum[0]),['keep','set','clear']);
 assert.equal(payload.messages.length,3,'Only policy, bounded untrusted evidence and the latest user enter extraction');
 assert.equal(payload.messages.at(-1).content,input.prompt);
 const context=JSON.parse(payload.messages[1].content.slice(CONTEXT_MARKER.length));
 assert.deepEqual(context,{workingMemory:memory,assistantReply:input.assistantReply});assert.match(payload.messages[0].content,/never infer agreement from the assistant reply/);
 const nativeTurns=modelMessages(payload.messages,payload.format);
 assert.deepEqual(nativeTurns.map(m=>m.role),['system','user']);
 assert.ok(nativeTurns[1].content.includes(JSON.stringify(memory)));
 assert.ok(nativeTurns[1].content.endsWith(input.prompt));
 assert.ok(!nativeTurns[1].content.includes(input.assistantReply),'An assistant answer is not a new user agreement');
 assert.ok(!nativeTurns[0].content.includes(memory.goal),'User data cannot be promoted to policy');
 assert.doesNotMatch(JSON.stringify(payload),/OLD_HISTORY_MUST_NOT_ENTER_MEMORY_EXTRACTION|NOTE_MUST_NOT_ENTER_MEMORY_EXTRACTION|PERSONAL_NOTE_MUST_NOT_ENTER_MEMORY_EXTRACTION|source-a:46/);
 assert.equal(JSON.stringify(input),original,'Input and memory remain immutable');
 mode='unchanged';result=await api.chat(input,7);assert.equal(result.ok,true);assert.deepEqual(result.workingMemory,memory,'An empty extraction retains established goals and decisions');
 mode='tool';assert.equal((await api.chat(input,7)).error,'LOCAL_INVALID_PLAN','Even an injected CAD context cannot permit a memory task to propose tools');
 mode='clear';assert.equal((await api.chat(input,7)).error,'LOCAL_INVALID_PLAN','A model cannot authorize deleting memory with an unrelated latest request');
 result=await api.chat({...input,prompt:'Lütfen çalışma belleğini temizle.'},7);
 assert.deepEqual(result.workingMemory,{goal:'',decisions:[],openQuestions:[]});
 mode='partial';result=await api.chat({...input,prompt:'Şimdilik yalnız hedefi kaldır ve geri kalanını koru.'},7);
 assert.deepEqual(result.workingMemory,{...memory,goal:''},'A partial clear preserves existing decisions and questions');
 mode='custom';
 const preserve={...input,prompt:'Hedefi kaldır. Verdiğim kararları ve açık soruları aynen koru.'};
 customReply={...update,goal:clear,decisions:keep,openQuestions:keep};
 result=await api.chat(preserve,7);
 assert.deepEqual(result.workingMemory,{...memory,goal:''});
 for(const field of ['decisions','openQuestions']){
  assert.deepEqual(payload.format.properties[field].properties.operation.enum,['keep']);
  customReply={...update,goal:clear,decisions:keep,openQuestions:keep,[field]:empty};
  assert.equal((await api.chat(preserve,7)).error,'LOCAL_INVALID_PLAN','A model cannot edit an explicitly retained list');
  assert.equal((await api.chat({...input,prompt:'Clear the goal. Leave decisions and questions unchanged.'},7)).error,'LOCAL_INVALID_PLAN');
 }
 customReply={...update,goal:keep,decisions:keep,openQuestions:keep};
 await api.chat({...input,prompt:'Önceki soruyu yanıtlarken kole hattını aynen koru.'},7);
 assert.ok(payload.format.properties.decisions.oneOf, 'Preserving the contour does not lock the decision list');
 for(const change of [
  {goal:{operation:'keep',value:'Contradictory goal'}},
  {goal:{operation:'set'}},
  {goal:{operation:'set',value:'  '}},
  {goal:{operation:'clear',value:memory.goal}},
  {decisions:{operation:'keep',values:decisions}},
  {decisions:{operation:'replace',values:Array(6).fill('Too many')}},
  {openQuestions:{operation:'replace',values:[7]}},
  {goal:'Legacy mask'},
 ]){
  customReply={...update,...change};
  assert.equal((await api.chat(input,7)).error,'LOCAL_INVALID_PLAN');
 }
 for (const item of ['PDF kullan','Kurye 19.40','operation=set, value=Kurye 16.40','Yalnız asistanın uydurduğu plan']) {
  customReply={...update,decisions:{operation:'replace',values:[item]}};
  result=await api.chat({...input,assistantReply:item},7);
  assert.equal(result.error,'LOCAL_INVALID_PLAN','Assistant-only or fabricated memory must fail before committing a change');
 }
 customReply={...update,goal:{operation:'set',value:'Yeni hedef'},decisions:keep,openQuestions:keep};
 result=await api.chat({...input,prompt:'Yeni hedefi belirle: Yeni hedef'},7);
 assert.deepEqual(result.workingMemory,{...memory,goal:'Yeni hedef'});

 mode='bad-json';assert.equal((await api.chat(input,7)).error,'LOCAL_INVALID_PLAN');
 mode='private-error';result=await api.chat(input,7);assert.equal(result.ok,false);assert.equal(result.error,'LOCAL_UNAVAILABLE');assert.doesNotMatch(JSON.stringify(result),/PRIVATE|patients|scan/);
 const beforeInvalid=calls;
 for(const invalid of [{task:'shell'},{agent:false},{assistantReply:''},{assistantReply:'x'.repeat(12001)}])assert.equal((await api.chat({...input,...invalid},7)).error,'INVALID_PROMPT');
 assert.equal(calls,beforeInvalid,'Invalid extraction never reaches a model');
 mode='valid';result=await api.chat({...input,assistantReply:'FIRST_SENTENCE '+'.'.repeat(11900)+' LAST_SENTENCE'},7);assert.equal(result.ok,true,result.error);
 const shortened=JSON.parse(payload.messages[1].content.slice(CONTEXT_MARKER.length)).assistantReply;
 assert.ok(shortened.startsWith('FIRST_SENTENCE '));assert.ok(shortened.endsWith(' LAST_SENTENCE'));assert.ok(shortened.length<2400);assert.match(shortened,/assistant reply shortened/);
 assert.ok(payload.messages.reduce((n,item)=>n+Buffer.byteLength(item.content)+16,0)+512+64<=8192);
 // The managed path receives the identical no-CAD validated schema and context.
 let managedInput;
 const managed=createLocalAya({managed:{isBusy:()=>false,chat:async value=>{managedInput=value;value.onToken('DO_NOT_DISPLAY_MEMORY_JSON');return {output:JSON.stringify(update)};}}});
 tokens=0;result=await managed.chat({...input,model:'aya-local:fixture'},7,s=>s,()=>tokens++);
 assert.equal(result.ok,true,result.error);assert.deepEqual(result.workingMemory.decisions,decisions);assert.deepEqual(result.proposals,[]);assert.equal(tokens,0);assert.equal(managedInput.responseSchema.properties.actions.maxItems,0);assert.equal(managedInput.options.maxTokens,512);
 console.log('PASS memory task: bounded separate field operations without contradictory masks, latest-user authority, original memory retained on no-op, no CAD/history/RAG/personal-note input, no streamed JSON, immutable caller data, strict tool/reset rejection, static private-error handling, input limits, managed parity. Mock transport only; no semantic model inference.');
})().catch(error=>{console.error(error);process.exitCode=1;});
