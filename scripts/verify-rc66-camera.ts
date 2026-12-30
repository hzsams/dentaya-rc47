import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { zoomAtSurface, orbitAnchorOffset, createCameraMotion, sampleCameraMotion } from '../src/lib/cad-camera-motion';
const c=new PerspectiveCamera(38,1.6,.01,5000), origin=new Vector3(1,-2,3), hit=new Vector3(12,3,-4);
c.position.set(0,1,80);
function project(target:Vector3) {
 c.lookAt(target);c.updateMatrixWorld();const v=hit.clone().project(c);return v.setZ(0);
}
const pixel=project(origin);
const goal=zoomAtSurface(c.position,origin,hit,-135);
assert.ok(goal.position.distanceTo(goal.target)<c.position.distanceTo(origin));
const motion=createCameraMotion(c.position,origin,goal.position,goal.target,105,0);
for(const t of [5,20,65,105]){
 const s=sampleCameraMotion(motion,t);c.position.copy(s.position);
 assert.ok(project(s.target).distanceTo(pixel)<1e-8);
}
const previous=c.quaternion.clone();
c.position.sub(goal.target).applyAxisAngle(new Vector3(0,1,0),.35).add(goal.target);
c.lookAt(goal.target);
const delta=orbitAnchorOffset(goal.target,hit,previous,c.quaternion);
c.position.add(delta);assert.ok(project(goal.target.add(delta)).distanceTo(pixel)<1e-8);
console.log('PASS fixed screen projection through zoom samples and off-centre orbit');
