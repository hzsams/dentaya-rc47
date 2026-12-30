import assert from 'node:assert/strict';
import {scanStatusText,scanStatusQuery,scanAction,scanAdvice,scanPrompt,type ScanFacts} from '../src/lib/aya-scan';
const facts:ScanFacts={arch:'upper',triangles:100,loaded:true,degenerate:0,saved:false,saving:false,confirmed:false,intake:'ready',wireframe:false,slots:['upper']};
for(const [q,tool] of Object.entries({'Alt çeneye geç':'lower','Üst çeneye geç':null,'Kapanışa geç':'bite','Geometri kontrolü':'mesh','Tel kafesi aç':'wire','Kadrajı sıfırla':'frame','Kayıt bilgilerini aç':'record','Kaydet':null,'Tel kafesi açma':null,'Switch to lower arch':'lower','Do not switch to lower':null,'Tel kafesi aç ve alt çeneye geç':null})){
 assert.equal(scanAction(q,facts),tool,q);
 assert.equal(scanAction(q,{...facts,saving:true}),null);
}
assert.equal(scanAction('Tel kafesi aç',{...facts,intake:'reject'}),null);
assert.equal(scanAction('Tel kafesi kapat',{...facts,wireframe:true}),'solid');
const data={...facts,patientId:'SECRET',fileName:'NAME.stl'};
const prompt=scanPrompt('Merhaba',data,'tr');
assert.ok(!prompt.includes('SECRET')&&!prompt.includes('NAME.stl')&&prompt.includes('Üst çene'));
assert.equal(scanAdvice('Dosya kaydedildi.'),'');
assert.equal(scanAdvice('I saved your file.'),'');
assert.equal(scanAdvice('Tel kafesi açtım.'),'');


assert.ok(scanStatusQuery('Hangi çene etkin ve dosya kaydedildi mi?'));
assert.match(scanStatusText({...facts,arch:'lower',confirmed:true},'tr'),/Alt çene .*Dosya kaydedilmedi.*birimi doğrulandı/);
assert.match(scanStatusText({...facts,saving:true},'tr'),/Kayıt sürüyor/);
assert.equal(scanAction('Milimetre birimi doğrulandı mı?',facts),null);

for(const claim of ['Kayıt başarılı.', 'Milimetre birimi doğrulandı.', 'Tarama silindi.',
  'TARAMA YÜKLENDİ', 'Save successful.', 'The unit is verified.', 'Silindi.']) {
  assert.equal(scanAdvice(claim),'',claim);
}
assert.equal(scanAdvice('Geometriyi kontrol edin.'),'Geometriyi kontrol edin.');
console.log('PASS SCAN explicit action, no write, stale, quality and identity controls');
