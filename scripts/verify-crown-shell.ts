import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRestorationGeometry } from '../src/lib/cad-restoration-shape';
import { buildCrownShell, type CrownShellParameters } from '../src/lib/cad-crown-shell-engine';
import { buildMeshSpatialIndex } from '../src/lib/cad-spatial-engine';
import { CAD_TOOTH_FORM_OPTIONS } from '../src/lib/cad-job-setup';

const params: CrownShellParameters = {
  wallThicknessMm: .9, minimumThicknessMm: .8, innerFitBlend: 0, cervicalCutRatio: .12,
  cementGapMm: .06, marginGapMm: .02, axialGapMm: .08, radialGapMm: .12,
  transitionMm: 1, millingCompensationMm: 0,
};

let maximumPlaneErrorMm = 0, maximumOffsetErrorMm = 0, clipped = 0, tested = 0;
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();

function check(mesh: THREE.Mesh, cut: number, label: string, nonIndexed = false) {
  const saved = mesh.geometry.getAttribute('position').array.slice();
  const { geometry, report } = buildCrownShell(mesh, null, {...params,cervicalCutRatio:cut});
  const { qc, outerVertexCount: n } = report;
  const box = mesh.geometry.boundingBox!;
  const z = box.min.z + (box.max.z - box.min.z) * cut;
  const p = geometry.getAttribute('position'), indices = geometry.getIndex()!;
  assert.equal(qc.boundaryEdges, 0, label);
  assert.equal(qc.nonManifoldEdges, 0, label);
  assert.equal(qc.inconsistentWindingEdges, 0, label);
  assert.equal(qc.degenerateTriangles, 0, label);
  assert.equal(qc.connectedComponents, 1, label);
  assert.equal(qc.watertight, true, label);
  assert.equal(qc.eulerCharacteristic, 2, label);
  assert.equal(report.shellOffsetMm, params.wallThicknessMm);
  assert.deepEqual(mesh.geometry.getAttribute('position').array, saved, 'Original restoration must be unchanged');
  if (nonIndexed) assert.equal(mesh.geometry.index, null);
  // Every exterior rim vertex must lie on the selected plane, even between
  // two rings of samples. No whole strip of surface may disappear.
  let volume = 0, rim = 0;
  for(let offset=0; offset<indices.count; offset+=3) {
    const ids = [indices.getX(offset),indices.getX(offset+1),indices.getX(offset+2)];
    a.fromBufferAttribute(p,ids[0]); b.fromBufferAttribute(p,ids[1]); c.fromBufferAttribute(p,ids[2]);
    volume += a.dot(b.cross(c))/6;
    if (ids.some(id=>id>=n) && ids.some(id=>id<n)) {
      for(const id of ids) if(id<n) maximumPlaneErrorMm = Math.max(maximumPlaneErrorMm,Math.abs(p.getZ(id)-z));
      rim++;
    }
  }
  assert.ok(volume > 0, label+' has outward orientation');
  assert.ok(rim>4 && rim===report.boundaryEdgeCountBeforeStitch*2, label+' rim pairs');
  clipped+=rim/2;
  assert.ok(maximumPlaneErrorMm < 1e-5,label+' cervical plane');
  for(let i=0; i<n; i++) {
    a.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(p,i+n).applyMatrix4(mesh.matrixWorld);
    maximumOffsetErrorMm = Math.max(maximumOffsetErrorMm,Math.abs(a.distanceTo(b)-params.wallThicknessMm));
  }
  assert.ok(maximumOffsetErrorMm < 1e-5, label+' world offset');
  assert.ok(Math.abs(report.minimumWallEstimateMm - params.wallThicknessMm)<1e-6, label+' reported offset');
  assert.ok(Math.abs(report.maximumWallEstimateMm - params.wallThicknessMm)<1e-6, label+' reported offset');
  geometry.dispose();
  tested++;
}

const codes = ['11','13','14','16','24','25','31','33','35','36','37','46','47'];
for(const [i,code] of codes.entries()) {
  for(const [j,cut] of [.04,.12,.18,.32].entries()) {
    const form = CAD_TOOTH_FORM_OPTIONS[(i+j)%CAD_TOOTH_FORM_OPTIONS.length].value;
    const geometry = createRestorationGeometry(12,code,'anatomic_crown',form,'balanced');
    const mesh = new THREE.Mesh(j===0 ? geometry.toNonIndexed() : geometry);
    mesh.scale.set(1.25,.85,1.1);
    mesh.rotation.set(.12,.2,-.1);
    mesh.position.set(-12.4,7,1.35);
    check(mesh,cut,[code,form,cut].join('/'),j===0);
    mesh.geometry.dispose();
    geometry.dispose();
  }
}
// Also test a sphere with a synthetic preparation and a separate minimum threshold.
const sphere = new THREE.Mesh(new THREE.SphereGeometry(6, 32, 20));
check(sphere,.25,'sphere');
const base = new THREE.Mesh(new THREE.SphereGeometry(4.8, 24, 16));
const fit = buildCrownShell(sphere, buildMeshSpatialIndex(base), {...params, innerFitBlend:.5,minimumThicknessMm:1.2});
assert.ok(fit.report.fittedInnerVertices>0);
assert.equal(fit.report.qc.inconsistentWindingEdges,0);
assert.ok(fit.report.warnings.some(warning=>warning.includes('1.20 mm')));
assert.equal(fit.report.shellOffsetMm,.9);
fit.geometry.dispose();
sphere.geometry.dispose();
base.geometry.dispose();
console.log(JSON.stringify({pass:true, tested, clippedRimEdges:clipped, maximumPlaneErrorMm, maximumOffsetErrorMm,
  fittedVertices:fit.report.fittedInnerVertices, shellOffsetMm:fit.report.shellOffsetMm,minimumThresholdMm:1.2,
  closure:'boundary=0, winding=0, nonmanifold=0, degenerate=0, Euler=2, components=1',clinicalValidation:false}));
