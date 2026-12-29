'use strict';
const assert=require('node:assert/strict');
const {readAgentReply}=require('../electron/aya/agent.cjs');
const {createLocalAya}=require('../electron/aya-local.cjs');

const memory={goal:'12 numaralı kuronun marjinini incelemek',decisions:['Palatinal yüzey korunacak'],openQuestions:['Materyal nedir?']};
const stamp={scope:'case-A:scan-A:12',snapshot:'snap-2',dataToken:'geometry-2'};
const active={...stamp,unit:'12',modelReady:true,sourceReady:true,unsaved:true,saveFailed:true,localRecoveryReady:true,availableTools:['inspect','save']};
const declined={...stamp,tool:'save',ok:false,result:'Incorrect free text: saved and closed.'};
const checked={...stamp,tool:'inspect',ok:true,result:'Model ready.'};
const cad=(patch,answer='İşlem tamamlandı. Kaydı başarıyla yaptım.',actions=[],locale='tr')=>
 readAgentReply(JSON.stringify({answer,actions}),{locale,cadContext:{...active,...patch},workingMemory:memory});
const failed=cad({recentActions:[checked,declined],report:{dataToken:stamp.dataToken,minimumWallEstimateMm:0.73}});
assert.match(failed.output,/sunucuya kaydedilemedi/);
assert.match(failed.output,/yerel kurtarma kopyası bu cihazda korundu/);
assert.match(failed.output,/yeniden deneyin/);
assert.match(failed.output,/inspect/);
assert.match(failed.output,/0,73 mm/);
assert.doesNotMatch(failed.output,/tamamlandı|yaptım|saved and closed/);
assert.deepEqual(failed.workingMemory,memory);
for(const patch of [{localRecoveryReady:false},{localRecoveryReady:undefined},{dataToken:''},{modelReady:false},{sourceReady:false},{unsaved:false}]){
 const r=cad({...patch,recentActions:[{...declined,result:'A verified backup exists.'}]},'The project was saved, and the backup is ready.',[],'en');
 assert.match(r.output,/save failed/);
 assert.match(r.output,/recovery copy could not be verified/);
 assert.doesNotMatch(r.output,/backup is ready|backup exists|was saved/);
}
assert.match(cad({isSaving:true}).output,/denemesi sürüyor/);
assert.doesNotMatch(cad({saveFailed:false,unsaved:false,recentActions:[declined]},'Ölçüm önerisi.').output,/kaydedilemedi|kurtarma/);
for(const other of [{scope:'case-B'},{dataToken:'geometry-1'},{snapshot:'snap-1'},{ok:false}]){
 const v=cad({saveFailed:false,recentActions:[{...checked,...other}],report:{dataToken:'stale',minimumWallEstimateMm:1.95}},
  'Yüzeyi inceledim.',[{tool:'inspect',reason:'Yüzey kontrolü tamamlandı.'}]);
 assert.doesNotMatch(v.output,/inceledim|doğrulanan araçlar|1,95/);
 assert.doesNotMatch(v.proposals[0].reason,/tamamlandı/);
 assert.equal(v.proposals[0].snapshot,stamp.snapshot);
 assert.equal(v.proposals[0].scope,stamp.scope);
 assert.match(v.output,/onaylarsanız/);
}
assert.throws(()=>cad({},'Öneri',[{tool:'undo',reason:'Test'}]),/LOCAL_INVALID_PLAN/);
assert.throws(()=>readAgentReply('broken',{cadContext:active}),/LOCAL_INVALID_PLAN/);
const saved=cad({unsaved:false,saveFailed:false,recentActions:[{...declined,ok:true}]},'Kaydedildi.');
assert.match(saved.output,/sunucu tarafından onaylandı/);
assert.doesNotMatch(saved.output,/kurtarma/);

(async()=>{
 let response='',fail=false;
 const managed={isBusy:()=>false,chat:async({onToken})=>{
  onToken(response.slice(0,10));onToken(response);
  if(fail)throw Error('LOCAL_TIMEOUT');
  return {output:response};
 }};
 const api=createLocalAya({managed});
 const input={prompt:'Hangi kararları almıştık?',locale:'tr',workingMemory:memory,model:'aya-local:test',agent:false};
 for(response of ['Kuron incelendi ve marjin değiştirildi.','Kuronun marjinini düzelttim.','The crown has been adjusted.']){
  const seen=[];
  const reply=await api.chat(input,9,s=>s,v=>seen.push(v));
  assert.ok(reply.ok);
  assert.match(reply.output,/12 numaralı/);
  assert.match(reply.output,/Palatinal yüzey korunacak/);
  assert.equal(reply.workingMemory,undefined);
  assert.deepEqual(seen,[reply.output]);
  assert.ok(!seen.some(s=>s.includes(response)));
 }
 response='Marjini incelemeyi planladık.';
 assert.equal((await api.chat(input,9)).output,response);
 response='Hedefi kaldırdım ve tüm kararları sildim.';
 const correction=await api.chat({...input,prompt:'Çalışma hedefini kaldır.'},9);
 assert.ok(correction.ok);
 assert.doesNotMatch(correction.output,/kaldırdım|sildim|12 numaralı/);
 assert.match(correction.output,/isteğinizi aldım/);
 assert.equal(correction.workingMemory,undefined);
 fail=true;
 response='İncelemeyi yaptım.';
 const seen=[];
 const err=await api.chat(input,9,s=>s,v=>seen.push(v));
 assert.equal(err.error,'LOCAL_TIMEOUT');
 assert.equal(err.output,undefined);
 assert.deepEqual(seen,[]);
 console.log('PASS: current save, recovery verified / stale / absent, retry, scoped CAD results, proposal-only actions, unchanged decisions, guarded TR/EN recall and no fallback on a model error. Synthetic transport.');
})().catch(error=>{console.error(error);process.exitCode=1;});
