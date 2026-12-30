import * as THREE from "three";

/** Position-only welding: UV seams must not become cracks during deformation.
 * Call only for untextured editable restoration geometry, never patient scans.
 */
export function synchronizeSculptSeams(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute("position") as THREE.BufferAttribute;
  const n = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const key = Math.round(p.getX(i) * 1e5) + ":" + Math.round(p.getY(i) * 1e5) + ":" + Math.round(p.getZ(i) * 1e5);
    const group = groups.get(key);
    if (group) group.push(i); else groups.set(key, [i]);
  }
  const seams = [...groups.values()].filter(group => group.length > 1);
  for (const group of seams) {
    const normal = new THREE.Vector3();
    for (const i of group) normal.add(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)));
    normal.normalize();
    for (const i of group) n.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return seams;
}

/** Reject non-finite positions, collapsed or locally inverted triangles.
 * This is a local deformation guard, not a global self-intersection proof.
 */
export function commitSculptDeformation(
  geometry: THREE.BufferGeometry,
  before: Float32Array,
  seams: number[][],
  rejected?: { positions?: Float32Array },
): boolean {
  const p = geometry.getAttribute("position") as THREE.BufferAttribute;
  for (const group of seams) {
    const first = group[0];
    // Average displacement preserves coincident corners even when smoothing differed.
    const delta = new THREE.Vector3();
    for (const i of group) delta.add(new THREE.Vector3(
      p.getX(i) - before[i * 3], p.getY(i) - before[i * 3 + 1], p.getZ(i) - before[i * 3 + 2],
    ));
    delta.divideScalar(group.length);
    for (const i of group) p.setXYZ(i, before[first * 3] + delta.x, before[first * 3 + 1] + delta.y, before[first * 3 + 2] + delta.z);
  }
  let valid = p.array.every(Number.isFinite);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const previous = new THREE.Vector3(), next = new THREE.Vector3();
  const count = geometry.index?.count ?? p.count;
  for (let t = 0; valid && t < count; t += 3) {
    const i = geometry.index?.getX(t) ?? t;
    const j = geometry.index?.getX(t + 1) ?? t + 1;
    const k = geometry.index?.getX(t + 2) ?? t + 2;
    a.fromArray(before, i * 3); b.fromArray(before, j * 3); c.fromArray(before, k * 3);
    previous.crossVectors(b.sub(a), c.sub(a));
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j); c.fromBufferAttribute(p, k);
    next.crossVectors(b.sub(a), c.sub(a));
    valid = next.lengthSq() > 1e-18 && previous.dot(next) > 0;
  }
  if (!valid) {
    // Keep a retry candidate only for a rejected deformation. Always roll back first.
    if (rejected) rejected.positions = new Float32Array(p.array);
    p.array.set(before);
  }
  p.needsUpdate = true;
  return valid;
}

export function sculptNeighbors(geometry: THREE.BufferGeometry, region?: ReadonlySet<number>) {
  const result = new Map<number, Set<number>>();
  const count = geometry.index?.count ?? geometry.getAttribute("position").count;
  const connect = (i: number, a: number, b: number) => {
    if (region && !region.has(i)) return;
    let neighbors = result.get(i);
    if (!neighbors) result.set(i, neighbors = new Set());
    if (a !== i) neighbors.add(a);
    if (b !== i) neighbors.add(b);
  };
  for (let t = 0; t < count; t += 3) {
    const i = geometry.index?.getX(t) ?? t;
    const j = geometry.index?.getX(t + 1) ?? t + 1;
    const k = geometry.index?.getX(t + 2) ?? t + 2;
    connect(i, j, k);
    connect(j, k, i);
    connect(k, i, j);
  }
  return result;
}

/** Preserve both stacks on a miss, reject, or an exact no-op, even at the undo limit. */
export function recordSculptChange<T extends { positions: Float32Array }>(
  undo: T[], redo: T[], before: T, current: ArrayLike<number>,
) {
  if (before.positions.length !== current.length || !before.positions.some((v, i) => v !== current[i])) return false;
  undo.push(before);
  if (undo.length > 50) undo.shift();
  redo.length = 0;
  return true;
}
