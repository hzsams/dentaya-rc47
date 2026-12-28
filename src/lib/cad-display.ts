import * as THREE from 'three';
import type { CadColorPreset } from './cad-color-groups';
export type DisplayLayer='upper'|'lower'|'scan'|'design';
export type LayerPreferences={show_upper?:boolean;show_lower?:boolean;upper_opacity?:number;lower_opacity?:number;scan_opacity?:number;show_scan:boolean;show_design:boolean;opacity:number;show_annotations?:boolean;show_connectors?:boolean};
export function layerState(settings:LayerPreferences,layer:DisplayLayer){
 const visible=layer==='design'?settings.show_design:layer==='scan'?settings.show_scan:settings.show_scan&&(settings[`show_${layer}`]??true);
 const raw=layer==='design'?settings.opacity:layer==='scan'?(settings.scan_opacity??0.64):(settings[`${layer}_opacity`]??0.64);
 const opacity=Number.isFinite(raw)?Math.max(0,Math.min(1,raw)):1;
 return {visible:visible&&opacity>0,opacity};
}
export function applyMeshDisplay(mesh:THREE.Mesh|null,state:{visible:boolean;opacity:number}){
 if(!mesh)return;mesh.visible=state.visible;
 for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
  const transparent=state.opacity<0.999;
  if(material.transparent!==transparent){material.transparent=transparent;material.needsUpdate=true;}
  material.opacity=state.opacity;material.depthWrite=!transparent;
 }
}
export function visibleCadTarget(object:THREE.Object3D|null):object is THREE.Object3D{return Boolean(object?.visible);}
export function isContextClick(start:{x:number;y:number;pointer:number}|null,end:{x:number;y:number;pointer:number}){return Boolean(start&&start.pointer===end.pointer&&Math.hypot(start.x-end.x,start.y-end.y)<5);}

export function createCadLighting(scene: THREE.Scene) {
 const ambient = new THREE.HemisphereLight(0xffffff, 0x383838);
 const key = new THREE.DirectionalLight(0xffffff);
 const rim = new THREE.DirectionalLight(0xffffff);
 const fill = new THREE.DirectionalLight(0xffffff);
 scene.add(ambient, key, rim, fill);
 let studioLighting: boolean | undefined;

 return (palette: CadColorPreset | undefined, view: string, cameraRotation: THREE.Quaternion) => {
  const studio = view === 'natural' && (palette === 'natural' || palette === 'ceramic');
  if (studio !== studioLighting) {
   studioLighting = studio;
   ambient.intensity = studio ? .85 : 1.8;
   key.intensity = studio ? 2.45 : 2.7;
   rim.intensity = studio ? .85 : 1.1;
   fill.intensity = studio ? .42 : .75;
   key.color.setHex(studio ? 0xfff5e9 : 0xffffff);
   rim.color.setHex(studio ? 0xf2f6ff : 0xffffff);
   if (!studio) {
    key.position.set(4, 7, 5);
    rim.position.set(-6, 2, -4);
   }
  }
  if (studio) {
   // A high, off-axis key makes existing cusp and fissure normals visible
   // from any camera orientation. No geometry, normal or texture is generated.
   key.position.set(-5, 6, 5).applyQuaternion(cameraRotation);
   rim.position.set(5, 1, -4).applyQuaternion(cameraRotation);
   fill.position.set(1, -3, 4).applyQuaternion(cameraRotation);
  }
  if (!studio) {
   // The key and rim stay fixed for repeatable inspection. In the neutral
   // shaded view, fill the side facing the user even for inverted arches.
   fill.position.set(0, -5, 3);
   if (view === 'natural') fill.position.set(1, -2, 5).applyQuaternion(cameraRotation);
  }
  return studio ? 'studio' : 'technical';
 };
}

// Keep both attributes on the geometry so WebGL can dispose of either buffer
// even when the other one is currently bound to the material's color slot.
export function applyScanColors(geometry:THREE.BufferGeometry, material:THREE.MeshStandardMaterial,
    flatColor:string, useScanColor:boolean, undercutAxis?:THREE.Vector3) {
 const current = geometry.getAttribute('color');
 let original = geometry.getAttribute('cadScanRGB');
 let analysis = geometry.getAttribute('cadUndercutRGB');
 if (!original && current && current !== analysis) {
  original = current;
  geometry.setAttribute('cadScanRGB',original);
 }
 let vertexColors = Boolean(original && useScanColor);
 if (undercutAxis) {
  const normals = geometry.getAttribute('normal');
  if (!analysis || analysis.count !== normals.count) {
   analysis = new THREE.BufferAttribute(new Float32Array(normals.count*3),3);
   geometry.setAttribute('cadUndercutRGB',analysis);
  }
  const n = new THREE.Vector3();
  for (let i=0;i<normals.count;i++) {
   const facing = n.fromBufferAttribute(normals,i).normalize().dot(undercutAxis);
   if(facing < -.15) analysis.setXYZ(i,.93,.2,.24);
   else if(facing < .18) analysis.setXYZ(i,.98,.69,.18);
   else analysis.setXYZ(i,.2,.73,.5);
  }
  analysis.needsUpdate = true;
  geometry.setAttribute('color',analysis);
  vertexColors = true;
 } else if(original) geometry.setAttribute('color',original);
 else if(current) geometry.deleteAttribute('color');
 material.color.set(vertexColors ? '#ffffff' : flatColor);
 if (material.vertexColors !== vertexColors || current?.itemSize !== geometry.getAttribute('color')?.itemSize) {
  material.vertexColors = vertexColors;
  material.needsUpdate = true;
 }
}
