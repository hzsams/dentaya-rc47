import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {joinSolids} from '../public/cad-kernel/union.mjs';
import {solidInputs,checkUnion} from '../src/lib/cad-solid-union.ts';
import {createConnectorMesh} from '../src/lib/cad-connector-engine.ts';
import {analyzeCadMesh} from '../src/lib/cad-mesh-qc.ts';
for (const path of ['manifold.js','manifold.wasm','LICENSE']) {
  assert.ok(readFileSync('node_modules/manifold-3d/'+path).equals(readFileSync('public/cad-kernel/'+path)));
}
const units=[-3,3].map(x=>{const mesh=new THREE.Mesh(new THREE.SphereGeometry(2,32,18));mesh.position.set(x,4,1);return mesh});
const bridge=createConnectorMesh({id:'ab',a:{x:-3,y:4,z:1},b:{x:3,y:4,z:1},shape:'oval',diameterMm:2});
const before=units[0].geometry.attributes.position.array.slice();
const result=checkUnion(await joinSolids(solidInputs([...units,bridge])));
assert.ok(result);assert.deepEqual(units[0].geometry.attributes.position.array,before);
const qc=analyzeCadMesh(result);assert.equal(qc.connectedComponents,1);assert.equal(qc.boundaryEdges,0);
assert.ok(qc.boundingSizeMm.x>9.9);assert.equal(qc.degenerateTriangles,0);
await assert.rejects(()=>joinSolids(solidInputs(units)),/Disconnected/);
assert.throws(()=>solidInputs([new THREE.Mesh(new THREE.PlaneGeometry())]),/Open/);
console.log('PASS isolated boolean, welded transformed units and connector, disconnected / open rejected',qc.triangleCount);
