import type {CadRestorationDesignType} from './cad-job-setup';

/** Version only the built-in starting anatomy; technician library IDs stay independent. */
export const CAD_DEFAULT_ANATOMY_VERSION='anatomy-rc55';
const MANDIBULAR_FIRST_MOLAR_VERSION='anatomy-mandibular-molar-v2';

const PERMANENT_VERSION='anatomy-permanent-v3';

export function usesPermanentAnatomy(code:string|undefined,type:CadRestorationDesignType){
 return (type==='anatomic_crown'||type==='anatomic_pontic')&&/^[1-4][1-8]$/.test(code??'');
}

export function cadDefaultAnatomyVersion(code:string|undefined,type:CadRestorationDesignType){
 return usesPermanentAnatomy(code,type)?PERMANENT_VERSION:CAD_DEFAULT_ANATOMY_VERSION;
}
type CachedRestoration={key:string;geometry:{positions:readonly number[]};base:readonly number[];shell?:unknown;anchor?:{placed:boolean}};
export function cadRestorationCacheAction(stored:CachedRestoration|undefined,expectedKey:string,options={marginReady:false}):'restore'|'upgrade'|'replace' {
 if(!stored)return 'replace';
 if(stored.key===expectedKey)return 'restore';
 const refined=expectedKey.endsWith(':'+PERMANENT_VERSION);
 const suffix=':'+(refined?PERMANENT_VERSION:CAD_DEFAULT_ANATOMY_VERSION);
 if(!expectedKey.endsWith(suffix))return 'replace';
 const prefix=expectedKey.slice(0,-suffix.length);
 const compatible=stored.key===prefix+':legacy-rc37'||(refined&&(
  stored.key===prefix+':'+CAD_DEFAULT_ANATOMY_VERSION||
  stored.key===prefix+':'+MANDIBULAR_FIRST_MOLAR_VERSION
 ));
 if(!compatible)return 'replace';
 if(stored.anchor?.placed&&!options.marginReady)return 'restore';
 // Existing work is authoritative. Only a provably untouched default surface can
 // adopt the requested new anatomy automatically; sculpt/internal-fit/shell work stays intact.
 const positions=stored.geometry.positions;
 if(stored.shell!==undefined||positions.length<9||positions.length!==stored.base.length||positions.some((value,i)=>!Number.isFinite(value)||value!==stored.base[i]))return 'restore';
 return 'upgrade';
}
