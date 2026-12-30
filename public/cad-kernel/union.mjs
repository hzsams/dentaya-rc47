// Isolated, single-use worker. No credentials, network models or mutable CAD state.
import load from './manifold.js';
export async function joinSolids(inputs) {
  if (!Array.isArray(inputs) || inputs.length<2 || inputs.length>48) throw new Error('Invalid component count');
  const kernel=await load();
  kernel.setup();
  const owned=[];
  try {
    const parts=inputs.map(({positions,triangles})=>{
      const source=new kernel.Mesh({numProp:3,vertProperties:positions,triVerts:triangles});
      const solid=new kernel.Manifold(source);
      owned.push(solid);
      if (solid.status()!=='NoError'||solid.isEmpty()||solid.volume()<=0) throw new Error('Invalid solid');
      return solid;
    });
    const union=kernel.Manifold.union(parts);
    owned.push(union);
    if (union.status()!=='NoError'||union.isEmpty()) throw new Error('Invalid union');
    const components=union.decompose();
    owned.push(...components);
    if (components.length!==1) throw new Error('Disconnected result');
    const mesh=union.getMesh();
    return {positions:mesh.vertProperties.slice(),triangles:mesh.triVerts.slice()};
  } finally { for(const obj of owned.reverse())obj.delete(); }
}
if (typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage=async ({data})=>{
    try {
      const result=await joinSolids(data);
      self.postMessage(result,[result.positions.buffer,result.triangles.buffer]);
    } catch { self.postMessage(null); }
  };
}
