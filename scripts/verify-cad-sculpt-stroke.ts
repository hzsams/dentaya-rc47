import assert from "node:assert/strict";
import * as THREE from "three";
import type { CadSettings } from "../src/app/design/DesignViewport";
import { applyBrush } from "../src/lib/cad-sculpt-brush";
import { recordSculptChange } from "../src/lib/cad-sculpt-integrity";

const settings = {
  brush_radius_mm: 3, brush_strength_mm: 0.16,
  brush_hardness: 0.2, brush_falloff: 1, brush_shape: "round",
  smoothing: 0.5, preserve_shape: false, occlusal_only: true,
  hold_cusp_tips: false, hold_equator: false,
} as CadSettings;
const point = new THREE.Vector3(0, 0, 0.2);
const normal = new THREE.Vector3(0, 0, 1);
const center = 24, edge = 26;

function patch() {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6, 6, 6));
  const p = mesh.geometry.getAttribute("position");
  p.setZ(center, 0.2);
  p.setZ(edge, 0.2);
  mesh.geometry.computeVertexNormals();
  return mesh;
}

function smooth(strength: number, pressure: number, flat = false) {
  const mesh = patch();
  const p = mesh.geometry.getAttribute("position");
  const before = new Float32Array(p.array);
  const config: CadSettings = { ...settings, brush_strength_mm: strength, brush_shape: flat ? "flat" : "round" };
  assert.equal(applyBrush(mesh, point, normal, "smooth", config, pressure, false, before), true);
  const dz = (i: number) => before[3 * i + 2] - p.getZ(i);
  assert.ok(Math.abs(mesh.geometry.boundingBox!.max.z - Math.max(p.getZ(center), p.getZ(edge))) < 1e-6);
  assert.ok(mesh.geometry.boundingSphere!.radius > 0);
  for (let i = 0; i < p.count; i++) {
    assert.equal(p.getX(i), before[3 * i]);
    assert.equal(p.getY(i), before[3 * i + 1]);
  }
  return { inner: dz(center), outer: dz(edge) };
}
const round = smooth(0.16, 1);
assert.ok(round.inner > round.outer && round.outer > 0, "Equal peaks receive different radial weights");
assert.ok(Math.abs(smooth(0.16, 1, true).outer - round.inner) < 1e-6, "Flat brush applies uniform strength");
assert.ok(Math.abs(smooth(0.16, 0.5).inner * 2 - round.inner) < 1e-6, "Pen pressure affects smoothing");
assert.ok(Math.abs(smooth(0.08, 1).inner * 2 - round.inner) < 1e-6, "Strength affects smoothing");

const mesh = patch();
const p = mesh.geometry.getAttribute("position");
const entry = { positions: new Float32Array(p.array) };
const undo = Array.from({ length: 50 }, () => ({ positions: new Float32Array([1, 2, 3]) }));
const oldest = undo[0], next = undo[1];
const redo = [entry];
const locked = { ...settings, hold_cusp_tips: true };
assert.equal(applyBrush(mesh, point, normal, "smooth", locked), null);
assert.equal(applyBrush(mesh, point, normal.clone().negate(), "add", settings), null);
assert.equal(applyBrush(mesh, new THREE.Vector3(20, 0, 0), normal, "add", settings), null);
assert.equal(recordSculptChange(undo, redo, entry, p.array), false);
assert.equal(undo[0], oldest);
assert.equal(undo.length, 50);
assert.equal(redo[0], entry);
assert.equal(applyBrush(mesh, point, normal, "add", settings, 1, true, entry.positions), true);
assert.equal(recordSculptChange(undo, redo, entry, p.array), true);
assert.equal(undo[0], next);
assert.equal(undo.length, 50);
assert.equal(undo.at(-1), entry);
assert.equal(redo.length, 0);
assert.notDeepEqual(entry.positions, p.array);
console.log("PASS: radial and flat smoothing, pressure, strength, bounds, locked/hidden faces, no-op history and undo capacity.");
