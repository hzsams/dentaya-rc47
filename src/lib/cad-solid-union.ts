import * as THREE from 'three';
import { buildIndexedMeshRecord } from './cad-mesh-record';
import { analyzeCadMesh } from './cad-mesh-qc';
type Solid={positions:Float32Array;triangles:Uint32Array};

/** Copy and weld in scene coordinates. Never touch source geometry or the edit stacks. */
export function solidInputs(meshes: THREE.Mesh[]): Solid[] {
  let count=0;
  return meshes.map(mesh=>{
    mesh.updateWorldMatrix(true,false);
    count+=(mesh.geometry.index?.count??mesh.geometry.getAttribute('position').count)/3;
    if (count>400000) throw new Error('Union budget exceeded');
    const record=buildIndexedMeshRecord(mesh.geometry,{matrix:mesh.matrixWorld});
    const t=record.topology;
    if (record.removedDegenerateTriangles || t.nonManifoldEdgeCount || t.boundaryHalfEdgeCount ||
        t.connectedComponentCount!==1 || t.inconsistentWindingEdgeCount || t.isolatedVertices.length ||
        !record.positions.every(Number.isFinite)) throw new Error('Open or inconsistent solid');
    const triangles=record.triangles;
    const positions=new Float32Array(record.positions);
    const a=new THREE.Vector3(),b=a.clone(),c=a.clone();
    let volume=0;
    for(let i=0;i<triangles.length;i+=3){
      a.fromArray(positions,3*triangles[i]); b.fromArray(positions,3*triangles[i+1]); c.fromArray(positions,3*triangles[i+2]);
      volume+=a.dot(b.cross(c));
    }
    if (volume<0) for(let i=0;i<triangles.length;i+=3){
      const temp=triangles[i]; triangles[i]=triangles[i+1]; triangles[i+1]=temp;
    }
    return {positions,triangles};
  });
}
export function checkUnion(result:Solid) {
  if(!result.positions.every(Number.isFinite)||!result.triangles.length||result.triangles.length>1500000) return null;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(result.positions,3));
  geometry.setIndex(new THREE.BufferAttribute(result.triangles,1));
  const qc=analyzeCadMesh(geometry);
  if (!qc.watertight||qc.connectedComponents!==1||qc.degenerateTriangles||qc.inconsistentWindingEdges||qc.isolatedVertices) {
    geometry.dispose();
    return null;
  }
  return geometry;
}
export async function unionForStudy(meshes:THREE.Mesh[]) {
  const inputs=solidInputs(meshes);
  const worker=new Worker('/cad-kernel/union.mjs',{type:'module'});
  let timeout:number|undefined;
  try {
    const result=await new Promise<Solid|null>((resolve,reject)=>{
      timeout=window.setTimeout(()=>resolve(null),30000);
      worker.onmessage=e=>resolve(e.data);
      worker.onerror=()=>reject(new Error('CAD kernel unavailable'));
      worker.postMessage(inputs,inputs.flatMap(p=>[p.positions.buffer,p.triangles.buffer]));
    });
    return result?checkUnion(result):null;
  } finally {clearTimeout(timeout);worker.terminate();}
}
