import * as THREE from 'three';
import type {CadMarginPoint} from './cad-margin-engine';

export type CadMarginPlacement={position:THREE.Vector3;quaternion:THREE.Quaternion;center:THREE.Vector3;axis:THREE.Vector3;area:number};
function cadMarginFrame(points:CadMarginPoint[]){
 if(points.length<3||points.length>20000||points.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))return null;
 // Start the area fan at the length-weighted rim centre. A point average
 // shifts in depth when a technician traces one non-planar edge slowly.
 const center=new THREE.Vector3(), normal=new THREE.Vector3();
 let perimeter=0;
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length];
  const length=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  center.x+=(a.x+b.x)*length*.5;
  center.y+=(a.y+b.y)*length*.5;
  center.z+=(a.z+b.z)*length*.5;
  perimeter+=length;
 }
 if(!Number.isFinite(perimeter)||perimeter<1e-6)return null;
 center.multiplyScalar(1/perimeter);
 const relative=points.map(p=>new THREE.Vector3(p.x,p.y,p.z).sub(center));
 const cross=new THREE.Vector3();
 for(let i=0;i<relative.length;i++)normal.add(cross.crossVectors(relative[i],relative[(i+1)%relative.length]));
 const area=normal.length()/2;
 if(!Number.isFinite(area)||area<.15)return null;
 normal.normalize();
 const centroid=new THREE.Vector3();
 for(let i=0;i<relative.length;i++){
  const a=relative[i],b=relative[(i+1)%relative.length];
  const weight=normal.dot(cross.crossVectors(a,b))/(6*area);
  centroid.addScaledVector(a,weight).addScaledVector(b,weight);
 }
 center.add(centroid);
 if(!center.toArray().every(Number.isFinite))return null;
 return {center,normal,area};
}
export function cadMarginCenter(points:CadMarginPoint[]){return cadMarginFrame(points)?.center??null;}
/** Register the cervical end to the selected margin, in scan-centered coordinates. */
export function placeCadCrownOnMargin(geometry:THREE.BufferGeometry,points:CadMarginPoint[],requestedAxis:THREE.Vector3):CadMarginPlacement|null{
 const length=requestedAxis.length();
 if(!Number.isFinite(length)||length<1e-6)return null;
 const positions=geometry.getAttribute('position');
 if(!positions||positions.itemSize!==3||positions.count<3)return null;
 for(let i=0;i<positions.count;i++){
  if(!Number.isFinite(positions.getX(i))||!Number.isFinite(positions.getY(i))||!Number.isFinite(positions.getZ(i)))return null;
 }
 const frame=cadMarginFrame(points);if(!frame)return null;const {center,normal,area}=frame;
 const orientation=normal.dot(requestedAxis)/length;
 if(Math.abs(orientation)<1e-8)return null;
 if(orientation<0)normal.negate();
 const x=new THREE.Vector3(1,0,0).addScaledVector(normal,-normal.x);if(x.lengthSq()<.01)x.set(0,1,0).addScaledVector(normal,-normal.y);x.normalize();const y=normal.clone().cross(x).normalize();
 const quaternion=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,normal)),inverse=quaternion.clone().invert();
 const contour=points.map(p=>new THREE.Vector3(p.x,p.y,p.z).sub(center).applyQuaternion(inverse));
 // The radial mapping requires exactly one continuous sweep around the
 // centre. Crossing outlines and double tracing otherwise silently select
 // the nearest of several incompatible cervical heights.
 let sweep=0;
 for(let i=0;i<contour.length;i++){
  const a=contour[i],b=contour[(i+1)%contour.length];
  if(Math.hypot(a.x,a.y)<.05)return null;
  if(a.distanceToSquared(b)<1e-16)continue;
  const angle=Math.atan2(a.x*b.y-a.y*b.x,a.x*b.x+a.y*b.y);
  if(angle*orientation<=0||Math.abs(angle)>=Math.PI-1e-8)return null;
  sweep+=angle;
 }
 if(Math.abs(Math.abs(sweep)-2*Math.PI)>1e-6)return null;
 geometry.computeBoundingBox();const box=geometry.boundingBox!,baseZ=box.min.z,height=box.max.z-baseZ;if(!Number.isFinite(height)||height<.001)return null;
 // Use a radial intersection with the actual margin instead of the full-arch center.
 function radiusAt(theta:number,outline=contour){const dx=Math.cos(theta),dy=Math.sin(theta);let nearest=Infinity,z=0;
  for(let i=0;i<outline.length;i++){const a=outline[i],b=outline[(i+1)%outline.length],ex=b.x-a.x,ey=b.y-a.y,den=dx*ey-dy*ex;if(Math.abs(den)<1e-8)continue;
   const t=(a.x*ey-a.y*ex)/den,u=(a.x*dy-a.y*dx)/den;if(t>0&&u>=-1e-7&&u<=1+1e-7&&t<nearest){nearest=t;z=THREE.MathUtils.lerp(a.z,b.z,THREE.MathUtils.clamp(u,0,1));}}
  return {radius:nearest,z};
 }
 const p=geometry.getAttribute('position'),before=new Float32Array(p.array);
 // Flat cervical caps contain interior vertices. Scale their radial fraction
 // against the outer neck outline; do not collapse every cap point to the rim.
 const flat:THREE.Vector3[]=[];for(let i=0;i<p.count;i++)if(Math.abs(p.getZ(i)-baseZ)<=Math.max(1e-6,height*1e-6))flat.push(new THREE.Vector3(p.getX(i),p.getY(i),0));
 const sorted=flat.sort((a,b)=>a.x-b.x||a.y-b.y),cross=(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x),lower:THREE.Vector3[]=[],upper:THREE.Vector3[]=[];
 for(const point of sorted){while(lower.length>=2&&cross(lower.at(-2)!,lower.at(-1)!,point)<=1e-10)lower.pop();lower.push(point);}
 for(const point of [...sorted].reverse()){while(upper.length>=2&&cross(upper.at(-2)!,upper.at(-1)!,point)<=1e-10)upper.pop();upper.push(point);}
 const neck=lower.slice(0,-1).concat(upper.slice(0,-1));
 let cervicalRadius=0,count=0;for(let i=0;i<p.count;i++)if(p.getZ(i)<box.min.z+height*.005&&Math.hypot(p.getX(i),p.getY(i))>.001){cervicalRadius+=Math.hypot(p.getX(i),p.getY(i));count++;}
 cervicalRadius/=Math.max(1,count);if(cervicalRadius<.001)return null;
 for(let i=0;i<p.count;i++){
  const px=p.getX(i),py=p.getY(i),pz=p.getZ(i),r=Math.hypot(px,py),t=(pz-box.min.z)/height,weight=1-THREE.MathUtils.smoothstep(t,0,.3);if(weight<=0||r<.001)continue;
  const boundary=radiusAt(Math.atan2(py,px));if(!Number.isFinite(boundary.radius)||boundary.radius<.05){p.array.set(before);return null;}
  const source=neck.length>=3?radiusAt(Math.atan2(py,px),neck).radius:r;
  if(!Number.isFinite(source)||source<.001){p.array.set(before);return null;}
  const ratio=THREE.MathUtils.clamp(boundary.radius/source,.25,3);const scale=THREE.MathUtils.lerp(1,ratio,weight);
  p.setXYZ(i,px*scale,py*scale,pz+boundary.z*weight);
 }
 p.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
 return {center,axis:normal,area,quaternion,position:center.clone().addScaledVector(normal,-baseZ)};
}
