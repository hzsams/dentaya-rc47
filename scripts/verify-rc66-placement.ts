import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { cadMarginCenter, placeCadCrownOnMargin } from '../src/lib/cad-margin-placement';
import { sizeCadRestorationAboveSource } from '../src/lib/cad-preparation-envelope';
import { createRestorationGeometry } from '../src/lib/cad-restoration-shape';

const axis = new Vector3(.21,-.34,-1).normalize();
const rotation = new Quaternion().setFromUnitVectors(new Vector3(0,0,1),axis);
const origin = new Vector3(27,-13,6);
const rim = Array.from({length:32},(_,i)=>{
    const a=i*Math.PI/16;
    return new Vector3(2.4*Math.cos(a),2*Math.sin(a),.23*Math.cos(2*a)).applyQuaternion(rotation).add(origin);
});
const dense = [rim[0], ...Array.from({length:201},(_,i)=>rim[0].clone().lerp(rim[1],i/201)), ...rim.slice(1),rim[0]];
assert.ok(cadMarginCenter(rim)!.distanceTo(cadMarginCenter(dense)!)<1e-9);
const create = () => createRestorationGeometry(10,'46','anatomic_crown','natural','balanced');
const sparse = create(), retraced = create();
const placed = placeCadCrownOnMargin(sparse,rim,axis);
const repeated = placeCadCrownOnMargin(retraced,dense.reverse(),axis);
assert.ok(placed && repeated && placed.axis.dot(axis)>.999999);
assert.ok(placed.position.distanceTo(repeated.position)<1e-8);
const before = sparse.getAttribute('position').array;
const after = retraced.getAttribute('position').array;
assert.ok(before.every((v,i)=>Math.abs(v-after[i])<1e-5),'Uneven edge sampling and winding preserve cervical geometry');
sparse.dispose();retraced.dispose();

const clean = create();
const initial = Float32Array.from(clean.getAttribute('position').array);
for(const bad of [rim.concat(rim),[rim[0],rim[14],rim[3],rim[22]],rim.map(v=>v.clone().multiplyScalar(Infinity))]) {
    assert.equal(placeCadCrownOnMargin(clean,bad,axis),null);
}
for(const direction of [new Vector3(),new Vector3(NaN,0,1),new Vector3(1,0,0).cross(axis)]) {
    assert.equal(placeCadCrownOnMargin(clean,rim,direction),null);
}
assert.deepEqual(clean.getAttribute('position').array,initial,'An invalid placement cannot modify the mesh');
clean.dispose();

// One elevated sample amongst repeated STL triangle corners must survive a reorder.
const samples=Array.from({length:1200},(_,i)=>new Vector3(i===513?0:i%2?1:-1,0,i===513?3.5:.5)
    .applyQuaternion(placed.quaternion).add(placed.center).toArray());
function sampleEnvelope(points:number[][]) {
    const mesh=create();
    const raw=Float32Array.from(points.flat()),copy=raw.slice();
    const result=sizeCadRestorationAboveSource(mesh,raw,rim,placed,{minimumAxialClearanceMm:.65});
    assert.deepEqual(raw,copy);
    assert.ok(result.sampleCount<=81 && result.scaleZ>1 && result.minimumAxialClearanceMm!>=.65-1e-6);
    mesh.dispose();
    return result;
}
assert.deepEqual(sampleEnvelope(samples),sampleEnvelope(samples.reverse()));
console.log('PASS tilted non-planar rim, uneven sampling, winding, ambiguous contours and axes, dense source order');
