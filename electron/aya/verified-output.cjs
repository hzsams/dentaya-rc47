'use strict';

// Presentation boundary after a *successful* inference. Neither free text,
// a proposal nor a memory item is a receipt for a CAD operation.
const fold=value=>value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
// Catch direct assertions in prose as well as the reason on a proposal.
// This filter cannot authorize a tool or establish any positive result.
const pastTR=/\b(?:yap|kaydet|uygula|tamamla|incele|azalt|artir|dusur|duzelt|olustur|calistir|olc|yerlestir|degistir|kaldir|onayla|bitir|ac|kapat|isle|yukle|geri al|kontrol et|analiz et|duzenle|kes|hazirla|hesapla|kopyala|aktar|gonder|sil|gerceklestir|kaydedil|kontrol edil|analiz edil|iptal edil)(?:il|ul|in|un|n|l)?(?:[td][iu](?:m|n|k|lar|ler)?|m[ui]s\w*)\b/;
const resultTR=/\b(?:islem|kayit|analiz|kontrol|inceleme|duzenleme|islemi|kaydi|kaydin(?:iz)?) (?:basarili|bitti|tamam)\w*\b/;
const pastEN=/\b(?:saved|finished|completed|reduced|examined|applied|edited|performed|executed|created|inspected|adjusted|deleted|modified|exported|restored|done)\b/;
const saveWords=/\b(?:kay[iu]t\w*|kayd\w*|kurtar\w*|yedek\w*|kopya\w*|cikis\w*|save\w*|saving|recover\w*|backup\w*|exit\w*|local copy|sync\w*)\b/;
function claimsAction(value){
 const s=fold(value);
 return pastTR.test(s)||resultTR.test(s)||pastEN.test(s);
}
const pending=tr=>tr?'Bu öneri yalnızca siz onaylarsanız çalışır.':'This proposal requires your approval.';
function cadReply(answer,proposals,cad,locale){
 const tr=locale==='tr';
 const lines=[];
 // normalizeWorkspace already rejected stale reports and receipts, and
 // requires a loaded source, dirty project and current data token for a copy.
 if(cad.saveFailed){
  lines.push(tr?'CAD projesi sunucuya kaydedilemedi.':'The last CAD project save failed.');
  if(cad.localRecoveryReady===true){
   lines.push(tr?'Güncel değişikliklerin yerel kurtarma kopyası bu cihazda korundu.':'A local recovery copy of the current edits is preserved on this device.');
  }else{
   lines.push(tr?'Güncel bir yerel kurtarma kopyası doğrulanamadı.':'A current local recovery copy could not be verified.');
  }
  lines.push(cad.isSaving
   ?(tr?'Yeni kayıt denemesi sürüyor. Çalışmayı açık tutun.':'A retry is in progress. Keep the project open.')
   :(tr?'Çalışmayı açık tutun. Bağlantıyı kontrol edip kaydı yeniden deneyin ve kayıt onayını bekleyin.':'Keep the project open. Check the connection, retry saving and wait for confirmation.'));
 }
 // Do not repeat a model's account of an executed operation. Describe only
 // typed, scope/snapshot/data-matched receipts. Never echo raw result strings.
 const asserted=claimsAction(answer);
 const confirmedSave=cad.recentActions.some(e=>e.ok&&(e.tool==='save'||e.tool==='save-exit'));
 if(!cad.saveFailed&&asserted&&confirmedSave&&!cad.isSaving){
  lines.push(tr?'Son kayıt sunucu tarafından onaylandı.':'The server confirmed the last save.');
 }
 if(asserted||cad.saveFailed){
  const successful=[...new Set(cad.recentActions.filter(e=>e.ok&&e.tool!=='save'&&e.tool!=='save-exit').map(e=>e.tool))];
  if(successful.length) lines.push((tr?'Bu vakada doğrulanan araçlar — ':'Confirmed tools for this case — ')+successful.join(', ')+'.');
  else if(asserted&&!cad.saveFailed&&!confirmedSave)lines.push(tr?'Bu adım için güncel bir işlem onayı yok.':'There is no current confirmation of this operation.');
  const report=cad.report;
  if(report?.minimumWallEstimateMm!=null){
   const mm=report.minimumWallEstimateMm;
   lines.push(tr?'Kabuk ofsetinden hesaplanan tahmin '+String(mm).replace('.',',')+' mm. Gerçek duvar kalınlığı ayrıca ölçülmeli.':'Shell offset estimate '+mm+' mm. Verify the actual wall thickness separately.');
  }
  if(!cad.antagonistReady||report?.contactReference==='unavailable')lines.push(tr?'Karşı çene verisi yetersiz. Kapanış doğrulanamadı.':'Insufficient opposing jaw data. Occlusion is unverified.');
 }
 // A failed save has a single authoritative description. Model suggestions
 // stay separate and still go through the existing capability/click gates.
 if(!asserted&&!cad.saveFailed)lines.push(answer);
 if(proposals.length)lines.push(pending(tr));
 return {output:lines.join('\n').slice(0,12000),proposals:proposals.map(p=>
  claimsAction(p.reason)||(cad.saveFailed&&saveWords.test(fold(p.reason)))?{...p,reason:pending(tr)}:p)};
}

function planGuard(input,memory,removeGoal=false){
 // The separate memory transaction has not been acknowledged at this point.
 // Do not repeat the outgoing goal or report a successful edit prematurely.
 if(removeGoal){
  return ()=>input.locale==='tr'
   ?'Yalnızca çalışma hedefini kaldırma isteğinizi aldım. Kararlarınız ve açık sorularınız korunacak. Güncelleme sonucunu çalışma belleğinden kontrol edebilirsiniz.'
   :'You asked to remove only the working goal. Decisions and open questions will be retained. Check working memory for confirmation.';
 }
 const question=fold(input.prompt);
 const recall=/\b(?:hatirla\w*|konusmu\w*|karar\w*|anlasmi\w*|kararlastir\w*|hedef\w*|plan\w*|belleg\w*|hafiza\w*|remember\w*|recall\w*|agreed|decid\w*|decision\w*|goals?)\b/.test(question);
 const dentalTerms=/\b(?:cad|kuron\w*|kron\w*|marjin\w*|okluz\w*|restorasyon\w*|kontur\w*|crown\w*|margin\w*|contour\w*|mesh|occlus\w*|islem yapma|do not (?:perform|apply))\b/;
 const records=[memory.goal,...memory.decisions].filter(Boolean);
 const hasCadPlan=dentalTerms.test(fold(records.join(' ')));
 if(!dentalTerms.test(question)&&!(recall&&hasCadPlan))return null;
 // Hold potentially misleading partial past-tense claims until the answer
 // can be checked. Other natural conversations stream without buffering.
 return answer=>{
  if(!claimsAction(answer))return answer;
  const tr=input.locale==='tr';
  const lines=[];
  if(recall&&hasCadPlan&&memory.goal)lines.push((tr?'Çalışma hedefi — ':'Working goal — ')+memory.goal);
  if(recall&&hasCadPlan)for(const item of memory.decisions)lines.push((tr?'Karar — ':'Decision — ')+item);
  lines.push(tr?'Bu sohbet bir CAD işleminin gerçekleştiğini doğrulamıyor. Sonucu CAD ekranından kontrol edin.':'This conversation does not confirm a CAD operation. Check the result in the CAD workspace.');
  return lines.join('\n');
 };
}
module.exports={cadReply,planGuard};
