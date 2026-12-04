export type AyaHardware = {memoryBytes:number;cpuThreads:number};

const GiB=1024**3;

/** CPU guidance based on installed RAM and usable logical threads. */
export function recommendAyaProfile(hardware?:AyaHardware){
 if(!hardware||!Number.isSafeInteger(hardware.memoryBytes)||hardware.memoryBytes<=0||!Number.isSafeInteger(hardware.cpuThreads)||hardware.cpuThreads<=0)return null;
 const {memoryBytes,cpuThreads}=hardware;
 if(memoryBytes>=28*GiB&&cpuThreads>=8)return {name:'Advanced',maxTokens:1536} as const;
 if(memoryBytes>=14*GiB&&cpuThreads>=4)return {name:'Standard',maxTokens:1024} as const;
 return {name:'Lite',maxTokens:512} as const;
}
