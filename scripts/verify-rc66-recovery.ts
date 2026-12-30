import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  saveCadRecoveryDraft as save, loadCadRecoveryDraft as load,
  acknowledgeCadRecoveryDraft as acknowledge, pruneCadRecoveryDrafts as prune,
  type CadRecoveryDraft,
} from '../src/lib/cad-recovery';

function draft(savedAt: number, retained = false, key = 'A'): CadRecoveryDraft {
  return {
    savedAt, retained, key, projectId: key, sourceKey: 'upper',
    geometry: new Float32Array([1, 2, savedAt]),
    workspace: {
      settings: {height: savedAt}, marginPoints: [], measurements: [],
      workflowStage: 'design', projectStatus: 'working',
    },
  };
}

await save(draft(200));
const invalid = draft(201);
invalid.workspace.settings = {fn: () => 1};
await assert.rejects(save(invalid), {name:'DataCloneError'});
for (const t of [100, 0]) await assert.rejects(save(draft(t, true)), /Daha yeni/);
for (const t of [NaN, Infinity, -Infinity]) await assert.rejects(save(draft(t)), /geçersiz/);
assert.deepEqual(await load('A'), draft(200));
await save(draft(200, true));
await save(draft(200));
await save(draft(10, false, 'B'));
assert.deepEqual(await load('B'), draft(10, false, 'B'));
await prune(9 * 24 * 60 * 60 * 1000);
assert.deepEqual(await load('A'), draft(200, true));
assert.equal(await load('B'), null);

await save(draft(300));
await acknowledge('A', 200);
assert.deepEqual(await load('A'), draft(300));
await acknowledge('A', 300);
assert.equal(await load('A'), null);
await save(draft(100));
assert.deepEqual(await load('A'), draft(100));

const races = await Promise.allSettled(Array.from({length: 50}, (_, i) => save(draft(200 + i * 23 % 50))));
assert.deepEqual(await load('A'), draft(249));
for (const r of races) if (r.status === 'rejected') assert.match(r.reason.message, /Daha yeni/);
console.log(JSON.stringify({
  latestPreserved: true, retainAndRetry: true, independentKeys: true,
  prune: true, acknowledgment: true, clockChangeAfterAck: true,
  concurrentSaves: races.length, rejected: races.filter(x => x.status === 'rejected').length,
}));
