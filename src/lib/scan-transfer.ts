type Arch='upper'|'lower'|'bite';
type Scan={id:string;patient_id:string;case_id:string|null;arch:string;storage_path:string|null;storage_bucket:string|null;
  captured_at:string;scan_purpose:string|null;captured_by_org_id?:string;client_request_id?:string|null;
  metrics?:{unit_confirmed?:boolean;unit?:string}|null};
export type ScanTransfer=Partial<Record<Arch,{id:string;captured_at:string;coordinates:'source';unit:'mm'}>>;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function captureUrl(caseId:string,requests:Record<string,string|undefined>){
  const ids=Object.values(requests).filter((id):id is string => !!id && uuid.test(id));
  return '/design?case='+encodeURIComponent(caseId)+(ids.length?'&capture='+ids.join(','):'');
}
export function isBite(scan:Scan) {return scan.arch==='bite'||scan.scan_purpose==='bite';}

/** The URL names requests, never file locations or patient records. Verify every row
 * against the authorized case query; partial, duplicate and stale bundles are ignored. */
export function scanTransfer(rows:Scan[],capture:string,caseId:string,patientId:string,orgId:string):ScanTransfer|null {
  if(!capture||capture.length>184)return null;
  const ids=capture.split(',');
  if(ids.length>5||new Set(ids).size!==ids.length||!ids.every(id=>uuid.test(id)))return null;
  const result:ScanTransfer={};
  for(const id of ids){
    const matches=rows.filter(s=>s.client_request_id===id && s.case_id===caseId && s.patient_id===patientId &&
      s.captured_by_org_id===orgId && s.storage_path && s.storage_bucket && s.metrics?.unit==='mm' &&
      s.metrics?.unit_confirmed===true && Number.isFinite(Date.parse(s.captured_at)));
    if(matches.length!==1)return null;
    const scan=matches[0];
    const slot=isBite(scan)?'bite':scan.arch;
    if(slot!=='upper' && slot!=='lower' && slot!=='bite') continue;
    if(result[slot])return null;
    result[slot]={id:scan.id,captured_at:scan.captured_at,coordinates:'source',unit:'mm'};
  }
  return Object.keys(result).length ? result : null;
}
export function primaryScan<T extends Scan>(rows:T[],caseId:string,patientId:string,arch:'upper'|'lower',transfer?:ScanTransfer|null){
  const eligible=rows.filter(s=>s.patient_id===patientId&&s.case_id===caseId&&s.storage_path&&!isBite(s));
  const same=eligible.filter(s=>s.arch===arch);
  return same.find(s=>s.id===transfer?.[arch]?.id && s.captured_at===transfer[arch]?.captured_at)
    ?? same.find(s=>s.scan_purpose==='master_model') ?? same[0]
    ?? eligible.find(s=>s.scan_purpose==='master_model') ?? eligible[0] ?? null;
}
