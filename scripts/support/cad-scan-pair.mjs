// Dense arches are the default. For software WebGL interaction tests only,
// request the intact demo twice under distinct URLs. This is a display fixture,
// never a clinical bite or an independent second scan.
const smallScan=process.env.DENTAYA_SMALL_SCAN==='1';
export const scanDirectory=smallScan?'/demo-scans/':'/training-scans/';
export const upperScan=smallScan?'DentAYA_DemoScan_New.stl':'602.stl';
export const lowerScan=smallScan?'DentAYA_DemoScan_New.stl?arch=lower':'601.stl';

// Status messages may be superseded by an autosave. Require both meshes.
export function waitForScene(page) {
  return page.waitForFunction(()=>{
    const node=document.querySelector('[data-cad-render-state][data-cad-inspection-state]');
    if(!node)return false;
    const scene=JSON.parse(node.dataset.cadRenderState);
    const inspection=JSON.parse(node.dataset.cadInspectionState);
    return scene.state.upperReady && scene.state.lowerReady && inspection.placement?.placed &&
      Boolean(inspection.geometry.hash && inspection.geometry.sourceHash);
  }, undefined, {timeout:90_000});
}
