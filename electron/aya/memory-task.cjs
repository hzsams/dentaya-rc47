'use strict';

const {readAgentReply,normalizeMemory}=require('./agent.cjs');
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const operation=(name,fields={})=>({
 type:'object',additionalProperties:false,required:['operation',...Object.keys(fields)],
 properties:{operation:{type:'string',enum:[name]},...fields},
});
const textField=maxLength=>({type:'string',minLength:1,maxLength});
const listField=maxItems=>({oneOf:[
 operation('keep'),
 operation('replace',{values:{type:'array',maxItems,items:textField(240)}}),
]});

// Only an imperative in the latest message can remove a goal. An example in
// a note, a question about deletion or a quoted command is not permission.
function goalRemoval(input){
 const raw=typeof input?.prompt==='string'?input.prompt.trim():'';
 if(!raw||raw.length>8000||/[\r\n\u2028\u2029?？؟"'“”‘’«»\x60]/u.test(raw))return false;
 const [clause,...rest]=raw.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i')
  .split(/[.;!,]/u).map(part=>part.trim().replace(/\s+/g,' '));
 const preserve=/(?:\b(?:koru|koruyun|kalsin|dursun|degistirme|dokunma|unchanged)|\bkeep (?:everything else|the rest|(?:the )?(?:decisions|questions|decisions and questions)))$/;
 if(rest.some(part=>part&&(/\b(?:hedef\w*|goals?)\b/.test(part)||!preserve.test(part))))return false;
 return /^(?:(?:lutfen|simdilik|yalniz|yalnizca|sadece|su an|mevcut|onceki|calisma) )*hedef(?:i|imi|ini|imizi|inizi) (?:simdilik )?(?:kaldir|sil|unut|temizle|sifirla)(?: lutfen| ve geri kalanini koru)?$/.test(clause)||
  /^(?:please )?(?:clear|remove|delete|forget) (?:only )?(?:(?:the|my|our|current|working|previous) )*goal(?: for now)?$/.test(clause);
}

// A user can mark a list read-only while changing a different field. Explicit
// preservation is a veto, never an authorization to add, clear or execute.
function retainedLists(input){
 if(goalRemoval(input))return new Set(['decisions','openQuestions']);
 const prompt=typeof input?.prompt==='string'?input.prompt:'';
 const fields=new Set();
 const folded=prompt.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
 for(const clause of folded.split(/[.!?;\r\n]+/u)){
  if(!/\b(?:aynen koru(?:yun)?|oldugu gibi (?:birak|koru)|ayni kalsin|degistirme(?:yin)?|dokunma(?:yin)?|keep (?:all |the |our |my )?(?:existing |current )?(?:decisions|open questions|questions)|leave .* unchanged|do not (?:alter|change))\b/u.test(clause))continue;
  if(/\b(?:karar[a-z]*|decisions?)\b/.test(clause))fields.add('decisions');
  if(/\b(?:soru(?:lar[a-z]*|yu|mu|muz[a-z]*)?|questions?)\b/.test(clause))fields.add('openQuestions');
 }
 return fields;
}

function memoryTaskSchema(input){
 const readOnly=retainedLists(input);
 return {
  type:'object',additionalProperties:false,required:['answer','goal','decisions','openQuestions','actions'],
  properties:{
   answer:{type:'string',enum:['Memory updated']},
   goal:goalRemoval(input)?operation('clear'):{oneOf:[operation('keep'),operation('set',{value:textField(500)}),operation('clear')]},
   decisions:readOnly.has('decisions')?operation('keep'):listField(5),
   openQuestions:readOnly.has('openQuestions')?operation('keep'):listField(3),
   actions:{type:'array',maxItems:0,items:{type:'string'}},
  },
 };
}

// Some models copy the whole request as a goal and also return a labelled
// goal inside decisions. Split only newly proposed, explicitly tagged values.
// Never reinterpret a previously recorded user decision or move it to a goal.
function extractedFields(input,goal,decisions){
 const prior=normalizeMemory(input.workingMemory);
 const proposed=decisions.values??[];
 const labelled=proposed.filter(item=>!prior.decisions.includes(item)&&/^\s*(?:hedef|goal)\s*:/iu.test(item));
 if(!labelled.length)return {goal:goal.value??'',decisions:proposed};
 if(labelled.length!==1||goal.operation!=='set')throw Error('LOCAL_INVALID_PLAN');
 const task=labelled[0].slice(labelled[0].indexOf(':')+1).trim();
 const entries=proposed.filter(item=>item!==labelled[0]).map(item=>
  prior.decisions.includes(item)?item:item.replace(/^\s*(?:karar|decision)\s*:\s*/iu,''));
 if(!task||entries.some(item=>!item.trim()))throw Error('LOCAL_INVALID_PLAN');
 // Keep a separate, more specific model goal if the goal is not a verbatim
 // copy of the entire user message.
 return {goal:goal.value.trim()===input.prompt?.trim()?task:goal.value,decisions:entries};
}

function exact(value,keys){
 return object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
function validText(value,limit){
 return typeof value==='string'&&value.length<=limit&&value.trim().length>0;
}

// Treat a proposed update as a quotation or a short extract. Reject invented
// numbers and unrelated items before any existing memory can be replaced.
// The answer, reference material and previous assistant text have no authority.
function verifyMemorySource(input, changes) {
 const memory=normalizeMemory(input.workingMemory);
 const prior=[memory.goal,...memory.decisions,...memory.openQuestions];
 const latest=String(input.prompt??'');
 const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/\u0307/g,'').replace(/ı/g,'i');
 const source=normalize([latest,...prior].join('\n'));
 const numbers=value=>value.match(/\p{N}+(?:[.,:]\p{N}+)*/gu)??[];
 const allowedNumbers=new Set(numbers(source));
 const tokens=value=>value.match(/[\p{L}\p{M}]+|\p{N}+/gu)??[];
 const words=new Set(tokens(source).map(w=>w.slice(0,5)));
 for(const entry of changes){
  if(prior.includes(entry))continue;
  const item=normalize(entry.trim());
  if(/(?:^|[, {])(?:operation|values?|answer|actions|memorypatch)\s*[:=]/iu.test(item)||
     numbers(item).some(number=>!allowedNumbers.has(number)))throw Error('LOCAL_INVALID_PLAN');
  if(source.includes(item))continue;
  const terms=tokens(item).filter(word=>word.length>2||/\p{N}/u.test(word));
  if(!terms.length||terms.filter(w=>words.has(w.slice(0,5))).length<Math.ceil(terms.length*.6))throw Error('LOCAL_INVALID_PLAN');
 }
}

function readMemoryTaskReply(raw,input){
 if(typeof raw!=='string'||raw.length>64000)throw Error('LOCAL_INVALID_PLAN');
 let value;
 try{value=JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''));}
 catch{throw Error('LOCAL_INVALID_PLAN');}
 if(!exact(value,['answer','goal','decisions','openQuestions','actions'])||value.answer!=='Memory updated'||!Array.isArray(value.actions)||value.actions.length)throw Error('LOCAL_INVALID_PLAN');

 const {goal,decisions,openQuestions}=value;
 const goalOperation=goal?.operation;
 if(!['keep','set','clear'].includes(goalOperation)||!exact(goal,goalOperation==='set'?['operation','value']:['operation']))throw Error('LOCAL_INVALID_PLAN');
 if(goalOperation==='set'&&!validText(goal.value,500))throw Error('LOCAL_INVALID_PLAN');
 for(const [field,capacity] of [[decisions,5],[openQuestions,3]]){
  const action=field?.operation;
  if(!['keep','replace'].includes(action)||!exact(field,action==='replace'?['operation','values']:['operation']))throw Error('LOCAL_INVALID_PLAN');
  if(action==='replace'&&(!Array.isArray(field.values)||field.values.length>capacity||field.values.some(entry=>!validText(entry,240))))throw Error('LOCAL_INVALID_PLAN');
 }
 const next=extractedFields(input,goal,decisions);
 const prior=normalizeMemory(input.workingMemory);
 const additions=next.decisions.map(item=>item.trim()).filter(item=>!prior.decisions.includes(item));
 // Do not let an old goal, old question or assistant suggestion become a
 // decision merely because the same text exists elsewhere in the context.
 verifyMemorySource({prompt:input.prompt},additions);
 verifyMemorySource(input,[...(goalOperation==='set'?[goal.value,next.goal]:[]),...(openQuestions.values??[])]);
 const readOnly=retainedLists(input);
 // Keep the same protection for runtimes which ignore JSON schema restrictions.
 if(readOnly.has('decisions')&&decisions.operation!=='keep'||readOnly.has('openQuestions')&&openQuestions.operation!=='keep')throw Error('LOCAL_INVALID_PLAN');
 const reset=goalOperation==='clear'&&decisions.operation==='replace'&&!next.decisions.length&&openQuestions.operation==='replace'&&!openQuestions.values.length;
 // Full resets are authorized once, by readAgentReply. A partial reset must
 // not piggyback on an unrelated question or silently erase other fields.
 if(!reset&&goalRemoval(input)!==(goalOperation==='clear'))throw Error('LOCAL_INVALID_PLAN');
 if(!reset&&decisions.operation==='replace'){
  // Numbered corrections and deletions are explicit session controls handled
  // by memory-dialogue. Background extraction can add decisions, never evict
  // an omitted one. Keep their order and reject overflow atomically.
  next.decisions=[...new Set([...prior.decisions,...additions])];
  if(next.decisions.length>5)throw Error('LOCAL_INVALID_PLAN');
 }
 // Reuse the established latest-user reset guard and normalized storage format.
 return readAgentReply(JSON.stringify({
  answer:value.answer,
  goal:next.goal,
  decisions:next.decisions,
  openQuestions:openQuestions.values??[],
  actions:[],
  memoryUpdate:'patch',
  memoryPatch:{goal:goalOperation,decisions:decisions.operation,openQuestions:openQuestions.operation},
 }),{...input,cadContext:undefined});
}

module.exports={memoryTaskSchema,readMemoryTaskReply,goalRemoval};
