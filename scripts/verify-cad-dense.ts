import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { prepareScanSurface, scanPreviewDirection } from "@/lib/cad-scan-surface";
import { buildScanSpatialIndex } from "@/lib/cad-spatial-engine";
import { nearestPointOnCadMesh } from "@/lib/cad-mesh-bvh";
import { applyScanColors } from "@/lib/cad-display";
import { frameScanCamera } from "@/lib/scan-camera";
import { cadSectionContours } from "@/lib/cad-section-engine";

function verifyScanFrame(geometry: THREE.BufferGeometry, preview: THREE.Vector3) {
  const cam = new THREE.PerspectiveCamera(42, 1, .01, 5000);
  const target = new THREE.Vector3();
  const scan = new THREE.Mesh(geometry), comparison = new THREE.Mesh(geometry);
  comparison.position.set(67, 2, -3);
  comparison.rotateZ(.12);
  const point = new THREE.Vector3();
  const attribute = geometry.getAttribute('position');
  const frames = [];
  for (const [width, height, pair] of [[1610,910,false],[360,700,false],[1920,900,true]] as const) {
    cam.aspect = width / height;
    cam.up.set(0, pair ? 1 : 0, pair ? 0 : 1);
    const meshes = pair ? [scan, comparison] : [scan];
    assert.ok(frameScanCamera(cam,target,preview,meshes));
    let max = 0;
    for (const mesh of meshes) {
      const projection = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).multiply(mesh.matrixWorld);
      for (let v = 0; v < attribute.count; v++) {
        point.fromBufferAttribute(attribute, v).applyMatrix4(projection);
        max = Math.max(max, Math.abs(point.x), Math.abs(point.y));
        if (!(point.z >= -1 && point.z <= 1)) assert.fail('Near/far plane clips scan vertex '+v);
      }
    }
    assert.ok(Math.abs(max - .86) < 1e-5,'All vertices fit, including a rotated and offset pair');
    frames.push({width,height,pair,vertices:attribute.count*meshes.length,ndcMax:Number(max.toFixed(4))});
  }
  const saved = cam.position.clone();
  assert.equal(frameScanCamera(cam,target,preview,[]),false);
  assert.equal(frameScanCamera(cam,target,new THREE.Vector3(),[scan]),false);
  assert.ok(saved.equals(cam.position));
  assert.ok(comparison.position.equals(new THREE.Vector3(67,2,-3)));
  scan.material.dispose();
  comparison.material.dispose();
  return frames;
}

function exercise(id: string) {
  const started = performance.now();
  const file = readFileSync('public/training-scans/' + id + '.stl');
  const count = file.readUInt32LE(80);
  assert.equal(file.length, 84 + 50 * count);
  const geometry = new STLLoader().parse(file.buffer as ArrayBuffer);
  assert.equal(prepareScanSurface(geometry), count);
  const positions = geometry.getAttribute('position');
  const indices = geometry.index!;
  assert.equal(indices.count, count * 3);
  // Compare every corner (not just the count or bounding box) to raw binary STL.
  for (let corner = 0; corner < indices.count; corner++) {
    const offset = 84 + 50 * Math.floor(corner / 3) + 12 + (corner % 3) * 12;
    const vertex = indices.getX(corner);
    for (let axis = 0; axis < 3; axis++) {
      if (positions.array[vertex * 3 + axis] !== file.readFloatLE(offset + axis * 4)) {
        assert.fail('Corner changed at ' + corner);
      }
    }
  }
  geometry.computeBoundingBox();
  const preview = scanPreviewDirection(geometry);
  assert.ok(preview && preview.z * (["605", "608"].includes(id) ? -1 : 1) > .8, "Frame the relief, not the base: " + id);
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  const frames = verifyScanFrame(geometry, preview);
  const { bvh, meshRecord } = buildScanSpatialIndex(geometry);
  assert.equal(meshRecord.positions, positions.array);
  assert.equal(meshRecord.triangles, indices.array);
  assert.equal(meshRecord.normals, geometry.getAttribute("normal").array);
  const seen = new Uint8Array(count);
  for (const node of bvh.nodes) {
    if (node.left >= 0) continue;
    for (let i = node.start; i < node.start + node.count; i++) {
      const face = bvh.triangleOrder[i];
      if (face >= count || seen[face]) assert.fail('Duplicated or invalid BVH face');
      seen[face] = 1;
    }
  }
  assert.ok(seen.every(Boolean), 'Every input triangle must be reachable');
  const point = new THREE.Vector3(), cornerPosition = new THREE.Vector3();
  for (let sample = 0; sample <= 100; sample++) {
    const face = Math.floor((count - 1) * sample / 100);
    point.setScalar(0);
    for (let k = 0; k < 3; k++) point.add(cornerPosition.fromBufferAttribute(positions, indices.getX(face * 3 + k)));
    const hit = nearestPointOnCadMesh(point.divideScalar(3), bvh);
    assert.ok(hit && hit.distance < 1e-6, 'Missing surface at ' + face);
  }
  const section = cadSectionContours(geometry, new THREE.Matrix4(), new THREE.Plane(new THREE.Vector3(1,0,0),0), {scanBvh:bvh});
  assert.equal(section.truncated, false);
  assert.ok(section.segmentCount > 0);
  const bufferBytes = meshRecord.positions.byteLength + meshRecord.normals.byteLength + meshRecord.triangles.byteLength;
  assert.ok(bufferBytes < count * 3 * 3 * 4 * 2, 'Indexed mesh smaller than raw STL position + normal buffers');
  const result = {
    id, count, vertices: positions.count, bvhTriangles: bvh.triangleOrder.length, bvhNodes: bvh.nodes.length,
    sectionSegments:section.segmentCount, frames, preview: preview.toArray(), bufferBytes, rssBytes:process.memoryUsage().rss,
    arrayBufferBytes: process.memoryUsage().arrayBuffers, peakRssKiB:process.resourceUsage().maxRSS,
    milliseconds: Math.round(performance.now() - started),
  };
  geometry.dispose();
  return result;
}

function fixtures() {
  const ply = new PLYLoader().parse(['ply','format ascii 1.0','element vertex 4','property float x','property float y','property float z',
    'property uchar red','property uchar green','property uchar blue','element face 2','property list uchar int vertex_indices','end_header',
    '0 0 0 255 0 0','1 0 0 0 255 0','1 1 0 0 0 255','0 1 0 255 255 255','3 0 1 2','3 0 2 3',''].join('\n'));
  const color = ply.getAttribute('color'), index = ply.index;
  assert.equal(prepareScanSurface(ply),2);
  assert.equal(ply.getAttribute('color'),color);
  const original = Array.from(color.array);
  const material = new THREE.MeshStandardMaterial();
  const axis = new THREE.Vector3(0,0,1);
  applyScanColors(ply,material,'#83827e',true,axis);
  const overlay=ply.getAttribute('color');
  assert.notEqual(overlay,color);
  const first=overlay.getX(0);
  applyScanColors(ply,material,'#83827e',true,axis.negate());
  assert.equal(ply.getAttribute('color'),overlay,'Undercut reuses a single GPU attribute');
  assert.notEqual(overlay.getX(0),first);
  applyScanColors(ply,material,'#83827e',false);
  assert.equal(material.vertexColors,false);
  assert.equal(material.color.getHexString(),'83827e');
  applyScanColors(ply,material,'#83827e',true);
  assert.equal(material.vertexColors,true);
  assert.equal(ply.getAttribute('color'),color);
  assert.deepEqual(Array.from(color.array),original);
  material.dispose();
  assert.equal(ply.index,index);
  assert.equal(buildScanSpatialIndex(ply).bvh.triangleOrder.length,2);
  const invalid = ply.clone().setIndex([0,1,4]);
  assert.throws(() => prepareScanSurface(invalid));
  assert.throws(() => prepareScanSurface(ply.clone().setIndex([])));
  const broken = ply.clone();
  broken.getAttribute('position').setY(0,Infinity);
  assert.throws(() => prepareScanSurface(broken));
  const sphere = new THREE.SphereGeometry(2,80,40);
  prepareScanSurface(sphere);
  const {bvh} = buildScanSpatialIndex(sphere);
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(10,0,5),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3,-1.1,0.7)),new THREE.Vector3(4,0.8,-2));
  for (const offset of [-3,-1.93,0,0.09,1,2]) {
    const plane = new THREE.Plane(new THREE.Vector3(0,0,1), offset).applyMatrix4(matrix);
    assert.deepEqual(cadSectionContours(sphere, matrix, plane, {scanBvh:bvh}), cadSectionContours(sphere,matrix,plane));
  }
  const plane = new THREE.Plane(new THREE.Vector3(1,0,0),0);
  assert.equal(cadSectionContours(sphere,new THREE.Matrix4(),plane,{scanBvh:bvh,maxTriangles:4}).truncated,true);
}

if (process.argv[2]) {
  const id = process.argv[2];
  const samples = [];
  for (let round = 0; round < (id === '608' ? 3 : 1); round++) {
    const result = exercise(id);
    // Let V8 finish backing store cleanup and drop the JS invocation frame.
    for (let attempt = 0; attempt < 3; attempt++) {
      global.gc!();
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    samples.push({...result, retainedArrayBufferBytes:process.memoryUsage().arrayBuffers, retainedHeapBytes:process.memoryUsage().heapUsed});
  }
  for (const sample of samples) {
    assert.ok(sample.retainedArrayBufferBytes <= samples[0].retainedArrayBufferBytes + 1024 * 1024);
    assert.ok(sample.retainedHeapBytes <= samples[0].retainedHeapBytes + 4 * 1024 * 1024);
  }
  console.log(JSON.stringify(samples));
} else {
  fixtures();
  for (const id of ['601','602','605','606','608']) {
    const run = spawnSync(process.execPath, ['--expose-gc','--import','tsx',process.argv[1],id], { encoding: 'utf8' });
    if (run.error) throw run.error;
    assert.equal(run.status,0,run.stderr);
    const samples = JSON.parse(run.stdout);
    assert.equal(samples[0].id, id);
    console.log(JSON.stringify(samples));
  }
}
