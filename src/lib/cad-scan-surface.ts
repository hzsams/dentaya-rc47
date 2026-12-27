import * as THREE from "three";
import type { CadSurfaceRecord } from "@/lib/cad-mesh-record";

// STL stores each corner separately. Reuse only identical Float32 triples.
// Index order stays in file order for picking, section queries and inspection.
// Per-corner colours, UVs and existing PLY indices must remain untouched.
function indexRepeatedCorners(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  if (geometry.index || position.count < 300_000 ||
      Object.keys(geometry.attributes).some(key => key !== "position" && key !== "normal") ||
      !(position instanceof THREE.BufferAttribute) || !(position.array instanceof Float32Array)) return;

  const coords = position.array;
  const bits = new Uint32Array(coords.buffer, coords.byteOffset, coords.length);
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(position.count * 1.5)));
  const mask = slots.length - 1;
  const indices = new Uint32Array(position.count);
  let count = 0;
  // Compact in place in the newly parsed buffer. The write cursor never
  // passes the current input corner. Slice once so the large buffer can die.
  for (let corner = 0; corner < position.count; corner++) {
    const p = corner * 3;
    const x = coords[p], y = coords[p + 1], z = coords[p + 2];
    let hash = Math.imul(x === 0 ? 0 : bits[p], 73856093) ^
      Math.imul(y === 0 ? 0 : bits[p + 1], 19349663) ^
      Math.imul(z === 0 ? 0 : bits[p + 2], 83492791);
    hash ^= hash >>> 16;
    let slot = hash & mask;
    while (slots[slot]) {
      const q = (slots[slot] - 1) * 3;
      if (coords[q] === x && coords[q + 1] === y && coords[q + 2] === z) break;
      slot = (slot + 1) & mask;
    }
    if (!slots[slot]) {
      const q = count * 3;
      coords[q] = x;
      coords[q + 1] = y;
      coords[q + 2] = z;
      slots[slot] = ++count;
    }
    indices[corner] = slots[slot] - 1;
  }
  if (count === position.count) return;
  geometry.setAttribute("position", new THREE.BufferAttribute(coords.slice(0, count * 3), 3));
  geometry.deleteAttribute("normal");
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
}

export function prepareScanSurface(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute("position");
  const index = geometry.index;
  const corners = index?.count ?? p?.count ?? 0;
  if (!p || p.itemSize !== 3 || p.count < 3 || corners < 3 || corners % 3 !== 0) {
    throw Error("Tarama dosyasında geçerli bir üçgen yüzey bulunamadı.");
  }
  for (let i = 0; i < p.count; i++) {
    if (!Number.isFinite(p.getX(i)) || !Number.isFinite(p.getY(i)) || !Number.isFinite(p.getZ(i))) {
      throw Error("Tarama dosyası geçersiz koordinatlar içeriyor.");
    }
  }
  if (index) {
    for (let i = 0; i < corners; i++) {
      const vertex = index.getX(i);
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= p.count) {
        throw Error("Tarama dosyasında geçersiz üçgen köşesi var.");
      }
    }
  }
  indexRepeatedCorners(geometry);
  geometry.computeVertexNormals();
  return corners / 3;
}

// Read-only, centered scan. The BVH consumes the render buffers directly.
// Editable restorations continue to use their independent half-edge topology.
export function scanSurfaceRecord(geometry: THREE.BufferGeometry): CadSurfaceRecord {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  if (!(position instanceof THREE.BufferAttribute) || !(normal instanceof THREE.BufferAttribute) ||
      !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array) ||
      normal.count !== position.count) throw Error("Tarama yüzeyi hazır değil.");
  const index = geometry.index?.array;
  const triangles = index instanceof Uint32Array || index instanceof Uint16Array
    ? index : index ? Uint32Array.from(index) : new Uint32Array(position.count);
  if (!index) for (let i = 0; i < triangles.length; i++) triangles[i] = i;
  return {
    positions: position.array, normals: normal.array, triangles,
    vertexCount: position.count, triangleCount: triangles.length / 3,
  };
}
