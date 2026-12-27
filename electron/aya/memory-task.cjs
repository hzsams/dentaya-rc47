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

function memoryTaskSchema(){
 return {
  type:'object',additionalProperties:false,required:['answer','goal','decisions','openQuestions','actions'],
  properties:{
   answer:{type:'string',enum:['Memory updated']},
   goal:{oneOf:[operation('keep'),operation('set',{value:textField(500)}),operation('clear')]},
   decisions:listField(5),
   openQuestions:listField(3),
   actions:{type:'array',maxItems:0,items:{type:'string'}},
  },
 };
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
 verifyMemorySource(input,[...(goalOperation==='set'?[goal.value]:[]),...(decisions.values??[]),...(openQuestions.values??[])]);
 // Reuse the established latest-user reset guard and normalized storage format.
 return readAgentReply(JSON.stringify({
  answer:value.answer,
  goal:goalOperation==='set'?goal.value:'',
  decisions:decisions.values??[],
  openQuestions:openQuestions.values??[],
  actions:[],
  memoryUpdate:'patch',
  memoryPatch:{goal:goalOperation,decisions:decisions.operation,openQuestions:openQuestions.operation},
 }),{...input,cadContext:undefined});
}

module.exports={memoryTaskSchema,readMemoryTaskReply};
