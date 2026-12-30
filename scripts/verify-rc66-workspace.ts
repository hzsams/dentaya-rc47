import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  decodeCadWorkspace, encodeCadWorkspace, validateCadWorkspace,
  type CadWorkspaceSnapshot, type CadUnitGeometryState,
} from '../src/lib/cad-project-state';

const positions = [0,0,0, 1,0,0, 0,1,0, 0,0,1];
const indices = [0,2,1, 0,1,3, 1,2,3, 2,0,3];
const unit: CadUnitGeometryState = {
  key: '16', geometry: { positions, indices }, base: positions,
  placementBase: positions, shell: { positions, indices },
  anchor: {position: [1,2,3], quaternion: [0,0,0,1], placed: true, marginKey: '16a'},
};
const snapshot: CadWorkspaceSnapshot = {
  version: 1, sourceKey: 'upper', units: {16: unit}, sources: {lower: {46: {...unit, key:'46'}}},
};
const envelope = (raw: unknown) => ({
  version: 1, encoding: 'gzip-base64', data: gzipSync(JSON.stringify(raw)).toString('base64'), savedAt: 1,
});
assert.deepEqual(await decodeCadWorkspace(envelope(snapshot)), snapshot, 'legacy unpacked v1');
assert.deepEqual(await decodeCadWorkspace(await encodeCadWorkspace(snapshot)), snapshot, 'packed v1');

const manyPositions = new Array<number>(300_000).fill(0);
const manyIndices = new Array<number>(1_800_000).fill(0);
for (const geometry of [
  {positions: manyPositions.concat(0,0,0), indices},
  {positions, indices: manyIndices.concat(0,0,0)},
]) {
  await assert.rejects(encodeCadWorkspace({...snapshot, units: {16: {...unit, geometry, base:geometry.positions, placementBase:geometry.positions}}}), /CAD_RECORD_INVALID/);
}

// All arrays are intentionally very compressible. The limit is for editable
// F32/U32 data across the main and alternative sources, not the gzip payload.
const mesh = {positions: manyPositions, indices: manyIndices};
const main = {...unit, geometry:mesh, base:manyPositions, placementBase:manyPositions, shell:mesh};
const alternate = {key:'46', geometry:{positions:manyPositions, indices:manyIndices.slice(0,300_000)},
  base:manyPositions, placementBase:manyPositions, anchor:unit.anchor};
const atLimit = {...snapshot, units:{16:main}, sources:{lower:{46:alternate}}};
const saved = await encodeCadWorkspace(atLimit);
assert.deepEqual(await decodeCadWorkspace(saved), atLimit, '24,000,000 bytes must reopen');

// One more triangle exceeds the shared limit by twelve bytes.
alternate.geometry.indices.push(0,0,0);
assert.ok(validateCadWorkspace(atLimit), 'geometry alone is still valid');
await assert.rejects(encodeCadWorkspace(atLimit), /CAD_RECORD_TOO_LARGE/);
const packed = JSON.parse(gunzipSync(Buffer.from(saved.data, 'base64')).toString());
packed.sources.lower['46'].geometry.indices += Buffer.alloc(12).toString('base64');
assert.equal(await decodeCadWorkspace(envelope(packed)), null);
console.log('RC66 workspace passed: v1 legacy + packed, per-array caps, 24,000,000-byte reopen and 24,000,012-byte rejection on save/open.');
