"use client";
import UiMessage from "@/lib/i18n/UiMessage";
import UserText from "@/lib/i18n/UserText";

import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import ToothChart from "@/app/ToothChart";
import { cleanToothPlan } from "@/lib/tooth-plan";
import type { ReactNode } from "react";
import "./cad-job-setup.css";
import { CAD_ATTACHMENT_OPTIONS, CAD_MORPHOLOGY_OPTIONS, CAD_RESTORATION_OPTIONS, CAD_TOOTH_FORM_OPTIONS, CAD_UNIT_ROLE_OPTIONS, buildDefaultCadJobSetup, cadAttachmentLabel, cadRestorationLabel, fdiToothLabel, type CadJobSetup, type CadRestorationDesignType, type CadUnitSetup, } from "@/lib/cad-job-setup";
const FDI_CODES = [
    "18", "17", "16", "15", "14", "13", "12", "11",
    "21", "22", "23", "24", "25", "26", "27", "28",
    "48", "47", "46", "45", "44", "43", "42", "41",
    "31", "32", "33", "34", "35", "36", "37", "38",
];
type Props = {
    open: boolean;
    caseNumber?: string;
    caseTitle?: string;
    setup: CadJobSetup;
    onChange: (setup: CadJobSetup) => void;
    onClose: () => void;
    onConfirm: () => void;
    onOpenLibrary?: (unitId:string) => void;
    libraryNames?:Record<string,string>;
};
export default function CadJobSetupPanel({ open, caseNumber, caseTitle, setup, onChange, onClose, onConfirm, onOpenLibrary, libraryNames={}, }: Props) {
    const { t: uiText } = useTranslation();
    if (!open)
        return null;
    function patchUnit(id: string, patch: Partial<CadUnitSetup>) {
        onChange({
            ...setup,
            complete: false,
            active_unit_id: setup.active_unit_id ?? id,
            updated_at: new Date().toISOString(),
            units: setup.units.map((unit) => {
                if (unit.id !== id)
                    return unit;
                const next = { ...unit, ...patch };
                if(patch.anatomy_code!==undefined&&patch.anatomy_code!==unit.anatomy_code||patch.tooth_form!==undefined||['primary_telescope','secondary_telescope'].includes(next.design_type))next.form_library_id=undefined;
                next.temporary = next.design_type === "temporary_crown" || next.design_type === "temporary_pontic";
                if (next.design_type === "anatomic_pontic" || next.design_type === "reduced_pontic" || next.design_type === "temporary_pontic") {
                    next.role = "pontic";
                }
                if (next.design_type === "framework")
                    next.role = "framework";
                return next;
            }),
        });
    }
    function addUnit(toothCode: string) {
        if (!toothCode || setup.units.some((unit) => unit.tooth_code === toothCode))
            return;
        const created = buildDefaultCadJobSetup([toothCode], "", setup.units[0]?.material ?? null).units[0];
        if (!created)
            return;
        onChange({
            ...setup,
            complete: false,
            active_unit_id: created.id,
            updated_at: new Date().toISOString(),
            units: [...setup.units, created],
        });
    }
    function removeUnit(id: string) {
        const units = setup.units.filter((unit) => unit.id !== id);
        onChange({
            ...setup,
            complete: false,
            active_unit_id: setup.active_unit_id === id
                ? (units[0]?.id ?? null)
                : setup.active_unit_id,
            updated_at: new Date().toISOString(),
            units,
            tooth_plan: cleanToothPlan(setup.tooth_plan, units.map(u => u.tooth_code)),
        });
    }
    function applyAll(designType: CadRestorationDesignType) {
        onChange({
            ...setup,
            complete: false,
            updated_at: new Date().toISOString(),
            units: setup.units.map((unit) => {
                const preservePontic = unit.role === "pontic";
                const unitDesign = preservePontic
                    ? designType === "temporary_crown"
                        ? "temporary_pontic"
                        : designType === "coping" || designType === "cutback_crown"
                            ? "reduced_pontic"
                            : designType === "anatomic_crown"
                                ? "anatomic_pontic"
                                : designType
                    : designType;
                return {
                    ...unit,
                    design_type: unitDesign,
                    role: unitDesign === "anatomic_pontic" || unitDesign === "reduced_pontic" || unitDesign === "temporary_pontic"
                        ? "pontic"
                        : unitDesign === "framework"
                            ? "framework"
                            : setup.units.length > 1
                                ? "abutment"
                                : "single",
                    temporary: unitDesign === "temporary_crown" || unitDesign === "temporary_pontic",
                };
            }),
        });
    }
    const completeEnough = setup.units.length > 0 && setup.units.every((unit) => Boolean(unit.design_type && unit.anatomy_code));
    function setPrimaryDesign(unit: CadUnitSetup, design: "crown" | "coping" | "cutback") {
        const designType: CadRestorationDesignType = unit.role === "pontic"
            ? design === "crown"
                ? "anatomic_pontic"
                : "reduced_pontic"
            : design === "crown"
                ? "anatomic_crown"
                : design === "coping"
                    ? "coping"
                    : "cutback_crown";
        patchUnit(unit.id, { design_type: designType });
    }
    return (<UiNode as="div" className="cad-job-overlay" role="dialog" aria-modal="true" aria-label="CAD iş tanımı">
      <UiNode as="section" className="cad-job-dialog">
        <UiNode as="header" className="cad-job-header">
          <UiNode as="div">
            <UiNode as="h2" className="cad-job-title">CAD iş tanımı</UiNode>
            <UiNode as="p" className="cad-job-case">
              {caseNumber ? <UserText>{caseNumber}</UserText> : "Vaka"}
              {caseTitle && <UiMessage source=" · {0}" values={[caseTitle]} userValues={[0]}/>}
            </UiNode>
          </UiNode>
          <UiNode as="button" type="button" className="cad-job-button" onClick={onClose}>{uiText("Kapat")}</UiNode>
        </UiNode>

        <UiNode as="div" className="cad-job-actions">
          <UiNode as="span" className="cad-job-label">Hızlı kurulum</UiNode>
          <UiNode as="button" type="button" className="cad-job-button" onClick={() => applyAll("anatomic_crown")}>Monolitik</UiNode>
          <UiNode as="button" type="button" className="cad-job-button" onClick={() => applyAll("coping")}>Kapşon / Coping</UiNode>
          <UiNode as="button" type="button" className="cad-job-button" onClick={() => applyAll("cutback_crown")}>Cutback / İskelet</UiNode>
          <UiNode as="button" type="button" className="cad-job-button" onClick={() => applyAll("temporary_crown")}>Geçici</UiNode>
          <UiNode as="button" type="button" className="cad-job-button" onClick={() => applyAll("primary_telescope")}>Primer teleskop</UiNode>
          <UiNode as="select" aria-label="CAD ünitesi ekle" defaultValue="" onChange={(event) => {
            addUnit(event.target.value);
            event.currentTarget.value = "";
        }} className="cad-job-add">
            <UiNode as="option" value="">+ Diş / pontic ünitesi ekle…</UiNode>
            {FDI_CODES
            .filter((code) => !setup.units.some((unit) => unit.tooth_code === code))
            .map((code) => <UiNode as="option" key={code} value={code}>{fdiToothLabel(code)}</UiNode>)}
          </UiNode>
        </UiNode>

        <UiNode as="div" className="cad-job-body">
          <UiNode as="div" className="cad-job-chart"><ToothChart selected={setup.units.map(u => u.tooth_code)} plan={{ roles: Object.fromEntries(setup.units.map(u => [u.tooth_code, u.role === 'pontic' ? 'pontic' : u.role === 'abutment' ? 'abutment' : 'single'])), links: setup.tooth_plan?.links ?? [] }} onChange={(codes, plan) => { const units = codes.map(code => { const prior = setup.units.find(u => u.tooth_code === code); const unit = prior ?? buildDefaultCadJobSetup([code], "", setup.units[0]?.material ?? null).units[0]; return { ...unit, role: plan.roles[code], design_type: plan.roles[code] === 'pontic' ? (unit.design_type === 'reduced_pontic' ? 'reduced_pontic' as const : 'anatomic_pontic' as const) : unit.design_type.includes('pontic') ? 'anatomic_crown' as const : unit.design_type }; }); onChange({ ...setup, units, tooth_plan: plan, complete: false, active_unit_id: units.some(u => u.id === setup.active_unit_id) ? setup.active_unit_id : units[0]?.id ?? null, updated_at: new Date().toISOString() }); }}/><UiNode as="p" className="cad-job-plan-note">Bağlantı planı projeyle kaydedilir. Üretim geometrisi için CAD bağlantılarını ayrıca yerleştirin ve kontrol edin.</UiNode></UiNode>
          <UiNode as="div" className="cad-job-unit-pane">
          {setup.units.length === 0 ? (<UiNode as="div" className="cad-job-empty">Bu vakada henüz CAD ünitesi yok. Yukarıdaki “Diş / pontic ünitesi ekle” alanından FDI dişini seçerek başlayabilirsin.</UiNode>) : setup.units.map((unit) => (<UiNode as="article" key={unit.id} className="cad-job-unit" data-active={setup.active_unit_id === unit.id}>
              <UiNode as="button" type="button" onClick={() => onChange({ ...setup, active_unit_id: unit.id })} className="cad-job-unit-heading" aria-pressed={setup.active_unit_id === unit.id}>
                <UiNode as="span" className="cad-job-unit-code">{unit.tooth_code}</UiNode>
                <UiNode data-dy-copy-stack as="span">
                  <UiNode as="strong" className="cad-job-unit-title">{fdiToothLabel(unit.tooth_code)}</UiNode>
                  <UiNode as="small" className="cad-job-unit-summary">
                    {cadRestorationLabel(unit.design_type)} · {unit.form_library_id?<UiNode as="span" translateChildren={false}>{libraryNames[unit.form_library_id]??unit.form_library_id}</UiNode>:CAD_TOOTH_FORM_OPTIONS.find((item) => item.value === unit.tooth_form)?.label ?? "Natural"} · {cadAttachmentLabel(unit.attachment_type)}
                  </UiNode>
                </UiNode>
              </UiNode>

              <UiNode as="div" className="cad-job-presets">
                <UiNode as="button" type="button" className="cad-job-button" onClick={() => setPrimaryDesign(unit, "crown")}
                  aria-pressed={unit.design_type === "anatomic_crown" || unit.design_type === "anatomic_pontic"}>Tam Kron</UiNode>
                <UiNode as="button" type="button" className="cad-job-button" onClick={() => setPrimaryDesign(unit, "coping")}
                  aria-pressed={unit.design_type === "coping" || unit.design_type === "reduced_pontic"}>Kapşon / Coping</UiNode>
                <UiNode as="button" type="button" className="cad-job-button" onClick={() => setPrimaryDesign(unit, "cutback")}
                  aria-pressed={unit.design_type === "cutback_crown"}>Cutback</UiNode>
              </UiNode>

              <UiNode as="div" className="cad-job-fields">
                <Field label="Ünite rolü">
                  <UiNode as="select" value={unit.role} onChange={(e) => patchUnit(unit.id, { role: e.target.value as CadUnitSetup["role"] })} className="cad-job-input">
                    {CAD_UNIT_ROLE_OPTIONS.map((option) => <UiNode as="option" key={option.value} value={option.value}>{option.label}</UiNode>)}
                  </UiNode>
                </Field>

                <Field label="Restorasyon / altyapı">
                  <UiNode as="select" value={unit.design_type} onChange={(e) => patchUnit(unit.id, { design_type: e.target.value as CadUnitSetup["design_type"] })} className="cad-job-input">
                    {CAD_RESTORATION_OPTIONS.map((option) => <UiNode as="option" key={option.value} value={option.value}>{option.label}</UiNode>)}
                  </UiNode>
                </Field>

                <Field label="Anatomi / kron formu">
                  <UiNode as="select" value={unit.anatomy_code} onChange={(e) => patchUnit(unit.id, { anatomy_code: e.target.value })} className="cad-job-input">
                    {FDI_CODES.map((code) => <UiNode as="option" key={code} value={code}>{fdiToothLabel(code)}</UiNode>)}
                  </UiNode>
                </Field>

                {!unit.form_library_id&&<Field label="Diş formu">
                  <UiNode as="select" aria-label="Diş formu" value={unit.tooth_form} onChange={e=>patchUnit(unit.id,{tooth_form:e.target.value as CadUnitSetup['tooth_form']})} className="cad-job-input">
                    {CAD_TOOTH_FORM_OPTIONS.map(option=><UiNode as="option" key={option.value} value={option.value}>{option.label}</UiNode>)}
                  </UiNode>
                </Field>}
                {!["primary_telescope","secondary_telescope"].includes(unit.design_type)&&<UiNode as="div" className="cad-job-field">
                  <UiNode as="span">Form kütüphanesi</UiNode>
                  {unit.form_library_id&&<UiNode as="strong" translateChildren={false}>{libraryNames[unit.form_library_id]??unit.form_library_id}</UiNode>}
                  <UiNode as="button" type="button" className="cad-job-input" onClick={()=>onOpenLibrary?.(unit.id)}>Form kütüphanesi</UiNode>
                  {unit.form_library_id&&<UiNode as="button" type="button" className="cad-job-input" onClick={()=>patchUnit(unit.id,{form_library_id:undefined})}>Sıfırla</UiNode>}
                </UiNode>}

                {!unit.form_library_id&&<Field label="Morfoloji karakteri">
                  <UiNode as="select" value={unit.morphology_style} onChange={(e) => patchUnit(unit.id, { morphology_style: e.target.value as CadUnitSetup["morphology_style"] })} className="cad-job-input">
                    {CAD_MORPHOLOGY_OPTIONS.map((option) => <UiNode as="option" key={option.value} value={option.value}>{option.label}</UiNode>)}
                  </UiNode>
                </Field>}

                <Field label="Materyal">
                  <UiNode as="input" value={unit.material ?? ""} onChange={(e) => patchUnit(unit.id, { material: e.target.value || null })} placeholder="Örn. Zirkonya" className="cad-job-input"/>
                </Field>

                <Field label="Ek bileşen / attachment">
                  <UiNode as="select" value={unit.attachment_type} onChange={(e) => patchUnit(unit.id, { attachment_type: e.target.value as CadUnitSetup["attachment_type"] })} className="cad-job-input">
                    {CAD_ATTACHMENT_OPTIONS.map((option) => <UiNode as="option" key={option.value} value={option.value}>{option.label}</UiNode>)}
                  </UiNode>
                </Field>
              </UiNode>

              <UiNode as="label" className="cad-job-notes">
                <UiNode as="span">Teknik not</UiNode>
                <UiNode as="input" value={unit.notes} onChange={(e) => patchUnit(unit.id, { notes: e.target.value })} placeholder="Örn. bukkal cutback artır, topuzu distal konumlandır..." className="cad-job-input"/>
              </UiNode>
              <UiNode as="div" className="cad-job-unit-footer">
                <UiNode as="button" type="button" className="cad-job-button cad-job-remove" onClick={() => removeUnit(unit.id)}>
                  Üniteyi kaldır
                </UiNode>
              </UiNode>
            </UiNode>))}
          </UiNode>
        </UiNode>

        <UiNode as="footer" className="cad-job-footer">
          <UiNode as="span" className="cad-job-footer-info">{setup.units.length} ünite tanımlı</UiNode>
          <UiNode as="button" type="button" disabled={!completeEnough} onClick={onConfirm} className="cad-job-button cad-job-confirm">
            İş tanımını onayla · CAD&apos;e başla
          </UiNode>
        </UiNode>
      </UiNode>
    </UiNode>);
}
function Field({ label, children }: {
    label: string;
    children: ReactNode;
}) {
    const { t: uiText } = useTranslation();
    return <UiNode as="label" className="cad-job-field"><UiNode as="span">{uiText(label)}</UiNode>{children}</UiNode>;
}
