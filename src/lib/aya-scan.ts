export type ScanArch='upper'|'lower'|'bite'|'full'|'tooth';
export type ScanFacts={
  arch:ScanArch;loaded:boolean;triangles:number|null;degenerate:number|null;
  confirmed:boolean;saving:boolean;saved:boolean;wireframe:boolean;
  intake:'pending'|'reject'|'warning'|'ready'; slots:string[];
};
export type ScanAction='mesh'|'record'|'frame'|'wire'|'solid'|'upper'|'lower'|'bite';
export function scanStatusText(s:ScanFacts,locale:string) {
  const tr=locale==='tr';
  const arch=tr?({upper:'Üst çene',lower:'Alt çene',bite:'Kapanış',full:'Tam ark',tooth:'Tek diş'})[s.arch]:
    ({upper:'Upper arch',lower:'Lower arch',bite:'Bite',full:'Full arch',tooth:'Single tooth'})[s.arch];
  if(!s.loaded&&!s.saved)return arch+(tr?' · Dosya yok.':' · No file.');
  const state=tr?s.saving?'Kayıt sürüyor.':s.saved?'Dosya kaydedildi.':'Dosya kaydedilmedi.':
    s.saving?'Save pending.':s.saved?'File saved.':'File not saved.';
  const unit=tr?s.confirmed?'Milimetre birimi doğrulandı.':'Milimetre birimi doğrulanmadı.':
    s.confirmed?'Millimetres confirmed.':'Millimetres unconfirmed.';
  return arch+' · '+state+(s.loaded?' '+unit:'');
}
export function scanStatusQuery(question:string){
  return /kayded|kaydett|kayıt durumu|kayit durumu|kaydı var|milimetre|mm onay|hangi çene|hangi aşama|saved|which arch|unit confirmed|save status/iu.test(question);
}
export function scanPrompt(question:string,s:ScanFacts,locale:string){
  const tr=locale==='tr';
  // Deliberately enumerate safe fields. Never serialize files, customer or case data.
  const facts={arch:s.arch,loaded:s.loaded,triangles:s.triangles,degenerate:s.degenerate,
    mmConfirmed:s.confirmed,saving:s.saving,saved:s.saved,wireframe:s.wireframe,
    quality:s.intake,slots:s.slots.filter(v=>['upper','lower','bite','full','tooth'].includes(v))};
  const jaw=({upper:'Üst çene',lower:'Alt çene',bite:'Kapanış',full:'Tam ark',tooth:'Tek diş'})[s.arch];
  return [
    tr?'DentAYA SCAN. Etkin aşama '+jaw+'. Önce mevcut durumu açıkla. Yalnızca aşağıdaki doğrulanmış verilere dayanarak kısa Türkçe öneri ver. İşlem yapamazsın. Kayıt, onay veya araç çalıştırdığını söyleme.':
      'DentAYA SCAN. Summarise the active arch first. Use only these verified facts, give concise advice. You cannot run tools, save or confirm any operation.',
    JSON.stringify(facts),question.trim().slice(0,1000),
    (tr?'Güncel uygulama bilgisi. Birim onayı ve kayıt iki bağımsız durumdur. ':'Unit and save states are independent. ')+scanStatusText(s,locale)
  ].join('\n');
}
export function scanAction(question:string,s:ScanFacts):ScanAction|null {
  if(s.saving||scanStatusQuery(question))return null;
  const q=question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
  if(/\b(no|not|never|don.t|hayir|iptal|yapma|acma|gecme|istemiyorum|kapatma|sil|kaydet|save|delete|upload|onayla)\b/.test(q))return null;
  const actions:ScanAction[]=[];
  if(/\b(g[eo]c|switch|select|sec|go to)\b/.test(q)){
    if(/\b(ust|upper)\b/.test(q))actions.push('upper');
    if(/\b(alt|lower)\b/.test(q))actions.push('lower');
    if(/\b(kapanis\w*|bite)\b/.test(q))actions.push('bite');
  }
  if(/\b(kayit bilgileri\w*|record details|birim\w*|units?)\b/.test(q))actions.push('record');
  if(s.loaded && s.triangles!==null){
    if(/\b(geometri\w*|geometry|mesh|qc|kalite\w*)\b/.test(q))actions.push('mesh');
    if(s.intake!=='reject'){
      if(/\b(kadraj\w*|sigdir\w*|ortala\w*|frame|fit)\b/.test(q))actions.push('frame');
      if(/\b(tel kafes\w*|wireframe)\b/.test(q)){
        const off=/\b(kapat|off|disable)\b/.test(q);
        if(off===s.wireframe)actions.push(off?'solid':'wire');
      }
    }
  }
  return actions.length===1 && actions[0]!==s.arch ? actions[0] : null;
}

// Local inference supplies advice only. No model-produced command, id or completion
// can enter the dispatcher. Conservatively discard unsupported execution claims.
export function scanAdvice(text:string){
  const plain=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
  if(/\b(?:saved|confirmed|verified|performed|approved|opened|completed|executed|uploaded|applied|deleted|switched|successful|success|succeeded|done)\b/.test(plain))return '';
  if(/basarili|kayded|kaydett|uygulad|uygulandi|yapti|yapildi|acti|acildi|onayla(?:d|n)|yukled|yuklendi|calistird|gectim|gecildi|tamamla(?:d|n)|dogrula(?:d|n)|silindi|sildim|aktarildi|aktardim/.test(plain))return '';
  return text.trim().slice(0,1600);
}
