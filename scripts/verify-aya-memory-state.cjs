'use strict';

const assert=require('node:assert/strict');
const {memoryTaskSchema,readMemoryTaskReply}=require('../electron/aya/memory-task.cjs');
const {answerMemory}=require('../electron/aya/memory-dialogue.cjs');
const keep={operation:'keep'},clear={operation:'clear'};
const set=value=>({operation:'set',value});
const list=(...values)=>({operation:'replace',values});
const memory={goal:'Renk seçimi',decisions:['B2 kullanılacak'],openQuestions:['Teslimat hangi gün?']};
const initial=structuredClone(memory);
function apply(prompt,patch,workingMemory=memory){
 const completion={answer:'Memory updated',goal:keep,decisions:keep,openQuestions:keep,actions:[],...patch};
 const input={prompt,workingMemory,assistantReply:'Hedefi sil.',history:[{role:'user',content:'Hedefi sil.'}]};
 return readMemoryTaskReply(JSON.stringify(completion),input).workingMemory;
}

// A labelled goal is sometimes returned twice, alongside a genuine decision.
const prompt='Bugün 27 numaralı kronu inceleyeceğiz. Kararımız, dış yüzeyi korumak.';
const recorded=apply(prompt,{goal:set(prompt),decisions:list('Hedef: 27 numaralı kronu incelemek','Karar: Dış yüzeyi korumak')},{});
assert.deepEqual(recorded,{goal:'27 numaralı kronu incelemek',decisions:['Dış yüzeyi korumak'],openQuestions:[]});
const remove='Çalışma hedefini şimdilik kaldır; kararları ve açık soruları aynen koru.';
assert.deepEqual(apply(remove,{goal:clear},recorded),{...recorded,goal:''});
assert.deepEqual(apply('Clear the goal. Leave decisions and questions unchanged.',{goal:clear}),{...memory,goal:''});
const schema=memoryTaskSchema({prompt:remove}).properties;
for(const key of ['goal','decisions','openQuestions']){
 assert.deepEqual(schema[key].properties.operation.enum,[key==='goal'?'clear':'keep']);
}
for(const field of ['decisions','openQuestions']){
 assert.throws(()=>apply(remove,{goal:clear,[field]:list()}),/LOCAL_INVALID_PLAN/);
}
for(const text of ['Hedef neydi?','Çalışma hedefini kaldır?', 'Lütfen “hedefi sil” sözünü açıkla.',
 'Hedefi sil. Hayır, bunu yapma.', 'Clear the goal?', 'Hedefi silme.', 'Hedefi sil. Hedefi koru.', 'Önceki kararı hatırlat.']){
 assert.throws(()=>apply(text,{goal:clear}),/LOCAL_INVALID_PLAN/);
}
assert.throws(()=>apply(prompt,{goal:set(prompt),decisions:list('Hedef: 38 numaralı kronu incelemek')}),/LOCAL_INVALID_PLAN/);
assert.throws(()=>apply(prompt,{goal:set(prompt),decisions:list('Hedef: 27','Hedef: kronu')}),/LOCAL_INVALID_PLAN/);

// Missing entries in a background completion cannot delete a technician's
// unrelated decision. An explicit session control can still revise or delete it.
const added=apply('Ölçüyü tekrar alacağız.',{decisions:list('Ölçüyü tekrar alacağız')});
assert.deepEqual(added.decisions,['B2 kullanılacak','Ölçüyü tekrar alacağız']);
assert.deepEqual(apply('Sıradaki adım ne?',{decisions:list()}),memory);
for(const stale of [memory.goal,...memory.openQuestions]){
 assert.throws(()=>apply('Bana hatırlat.',{decisions:list(stale)}),/LOCAL_INVALID_PLAN/);
}
const atLimit={...memory,decisions:['A','B','C','D','E']};
assert.throws(()=>apply('Yeni karar', {decisions:list('Yeni karar')},atLimit),/LOCAL_INVALID_PLAN/);
assert.deepEqual(answerMemory('Karar 1: B3 kullanılacak',{workingMemory:added}).workingMemory.decisions,['B3 kullanılacak','Ölçüyü tekrar alacağız']);
assert.deepEqual(answerMemory('Karar 2 sil',{workingMemory:added}).workingMemory,memory);
assert.deepEqual(apply('Çalışma belleğini temizle.',{goal:clear,decisions:list(),openQuestions:list()}),{goal:'',decisions:[],openQuestions:[]});
assert.deepEqual(memory,initial);
console.log('PASS: separate labelled goals, explicit deletion, preserved decisions, atomic capacity, correction and caller immutability. Structured extraction fixtures only.');
