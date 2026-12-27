import workflows from './module-workflows.json';

export const AYA_NEW_APPOINTMENT_DRAFT: 'new-appointment-draft';
export type AyaModuleActionId = keyof typeof workflows | 'workspace' | 'design' | typeof AYA_NEW_APPOINTMENT_DRAFT;
export const AYA_MODULE_ACTION_IDS: readonly AyaModuleActionId[];
export function isAyaModuleActionId(value: unknown): value is AyaModuleActionId;
export function allowsAyaModuleActions(input: unknown): boolean;
export function parseModuleActionReply(output: string): {output:string;openModuleId?:AyaModuleActionId};
export function moduleActionStreamText(output: string): string;
export function requestedModuleActions(input: {locale?:string;prompt:string;allowModuleActions?:boolean;allowedModuleActions?:string[]}): readonly AyaModuleActionId[];
