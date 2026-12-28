import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { prepareScanSurface, scanSurfaceRecord } from "@/lib/cad-scan-surface";
import { nearestDistanceField, rigidRegisterGeometry } from "@/lib/scan-registration";
import { compareScans } from "@/lib/scan-comparison";

const plane = new THREE.PlaneGeometry(20, 20);
const sample = new THREE.BufferGeometry();
sample.setAttribute("position", new THREE.Float32BufferAttribute([
    2, -3, 0, 2, -3, .25, 5, -3, -1.5, 0, 0, 250, 14, 13, 0
], 3));
const distances = nearestDistanceField(plane, sample);
assert.ok(distances[0] < 1e-10, "Projected on the face within floating point precision");
assert.deepEqual([...distances.slice(1)], [.25, 1.5, 250, 5], "Project to triangle interiors, edges and distant surfaces");
assert.equal(rigidRegisterGeometry(plane, sample).pairCount, 0);
assert.throws(() => nearestDistanceField(new THREE.BufferGeometry(), sample));
assert.equal(compareScans({ reference: scanSurfaceRecord(plane).positions, indices: scanSurfaceRecord(plane).triangles, query: sample.getAttribute("position").array as Float32Array }), null);
const mesh = new THREE.TorusKnotGeometry(4, 1.2, 96, 12);
const offset = new THREE.Vector3(.3, -.2, .14);
const moved = mesh.clone().translate(offset.x, offset.y, offset.z);
const reg = rigidRegisterGeometry(mesh, moved, 12);
assert.ok(reg.pairCount > 1000 && reg.rms < .02);
assert.ok(new THREE.Vector3().setFromMatrixPosition(reg.matrix).add(offset).length() < .03);

const file = readFileSync("public/training-scans/608.stl");
const geometry = new STLLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
assert.equal(prepareScanSurface(geometry), 905782);
geometry.center();
const { positions, triangles } = scanSurfaceRecord(geometry);
const started = performance.now();
const copy = positions.slice();
const result = compareScans({reference: positions, indices: triangles, query: copy});
assert.ok(result);
assert.equal(result.stats.vertexCount, 452833);
assert.equal(result.colors.length, positions.length);
assert.ok(result.stats.max < 1e-5 && result.stats.rms < 1e-6);
assert.ok(result.colors.every(Number.isFinite));
assert.deepEqual(copy, positions);
assert.equal(geometry.index?.count, 905782 * 3);
console.log(JSON.stringify({
  scan: 608, referenceFaces: 905782, distances: [...distances], knownOffsetRms: reg.rms,
  identity: result.stats, peakRssKiB: process.resourceUsage().maxRSS,
  milliseconds: Math.round(performance.now() - started),
}));
