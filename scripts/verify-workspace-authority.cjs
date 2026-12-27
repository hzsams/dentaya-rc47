'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createWorkspaceAuthority} = require('../electron/workspace-authority.cjs');
const {canAccessWorkspaceRoute, canManageClinicRecords, canSaveWorkspaceScan, canProposeWorkspaceAction} = require('../electron/workspace-policy.cjs');

const clinic = 'abcd0000-0000-4000-8000-000000000001';
const laboratory = 'abcd0000-0000-4000-8000-000000000002';
const userId = 'abcd0000-0000-4000-8000-000000000010';
const accessToken = 'synthetic_test_credential';

test('clinical writes, schedule access and scan recording follow the active institution and role', () => {
    for (const type of ['clinic', 'laboratory', 'academic', 'courier']) {
        for (const role of ['owner', 'admin', 'dentist', 'assistant', 'viewer', 'technician', 'courier', 'student', '', null]) {
            const workspace = {type, role};
            const clinical = type === 'clinic' && ['owner', 'admin', 'dentist', 'assistant'].includes(role);
            const laboratory = type === 'laboratory' && ['owner', 'admin', 'technician'].includes(role);
            assert.equal(canManageClinicRecords(workspace), clinical);
            assert.equal(canSaveWorkspaceScan(workspace), clinical || laboratory);
            assert.equal(canAccessWorkspaceRoute(workspace, '/appointments?day=2026-12-27'), clinical);
            assert.equal(canProposeWorkspaceAction(workspace, 'appointments'), clinical);
            assert.equal(canProposeWorkspaceAction(workspace, 'new-appointment-draft'), clinical);
        }
    }
    assert.equal(canManageClinicRecords(null), false);
    assert.equal(canSaveWorkspaceScan(null), false);
    assert.equal(canAccessWorkspaceRoute({type:'clinic', role:'viewer'}, '/patients'), true);
    assert.equal(canAccessWorkspaceRoute({type:'laboratory', role:'viewer'}, '/scan-studio'), true);
});

test('workspace policy denies CAD through route aliases and AYA for clinic and courier', () => {
    for (const type of ['clinic','courier','academic']) {
        const scope = {type,role:'owner'};
        for (const route of ['/cad','/design','/design?case=123','/cad-library']) assert.equal(canAccessWorkspaceRoute(scope,route),false);
        assert.equal(canProposeWorkspaceAction(scope,'design'),false);
    }
    assert.equal(canAccessWorkspaceRoute({type:'laboratory',role:'technician'},'/cad'),true);
    assert.equal(canAccessWorkspaceRoute({type:'laboratory',role:'viewer'},'/design'),false);
    assert.equal(canAccessWorkspaceRoute({type:'clinic',role:'dentist'},'/scan-studio'),true);
    assert.equal(canProposeWorkspaceAction({type:'clinic',role:'viewer'},'new-appointment-draft'),false);
    assert.equal(canProposeWorkspaceAction({type:'clinic',role:'assistant'},'new-appointment-draft'),true);
    assert.equal(canAccessWorkspaceRoute({type:'courier',role:'courier'},'/patients'),false);
    assert.equal(canAccessWorkspaceRoute({type:'courier',role:'courier'},'/ops-health'),false);
    assert.equal(canAccessWorkspaceRoute({type:'courier',role:'admin'},'/ops-health'),true);
    assert.equal(canProposeWorkspaceAction({type:'courier',role:'owner'},'finance'),false);
    assert.equal(canAccessWorkspaceRoute({type:'laboratory',role:'owner'},'//unknown.example/design'),false);
});

test('native role comes from the verified service and is rechecked on use', async () => {
    let denied = false;
    let count = 0;
    const revoked = [];
    const authority = createWorkspaceAuthority({baseUrl:'http://127.0.0.1:3210', onScopeExit:id => revoked.push(id), fetchImpl:async (url, options)=>{
        assert.equal(url.href,'http://127.0.0.1:3210/api/workspace/authority');
        assert.equal(options.headers.authorization,`Bearer ${accessToken}`);
        assert.equal(options.headers['x-dentaya-organization'],clinic);
        count++;
        return denied ? new Response(null,{status:403}) : Response.json({id:clinic,userId,type:'clinic',role:'dentist'});
    }});
    assert.equal((await authority.bind(1,{organizationId:clinic,accessToken,type:'laboratory',role:'owner',windowScoped:true})).ok,true);
    assert.equal(authority.isWindowScoped(1),true);
    assert.equal(canAccessWorkspaceRoute(await authority.verify(1),'/design'),false);
    assert.equal(await authority.verify(2),null);
    denied = true;
    assert.equal(await authority.verify(1),null);
    assert.deepEqual(revoked,[1]);
    assert.equal(authority.isWindowScoped(1),false);
    assert.equal(count,3);
});

test('pending verification cannot restore a cleared or replaced native binding', async () => {
    let release;
    const revoked = [];
    const authority = createWorkspaceAuthority({baseUrl:'http://localhost:3010', onScopeExit:id => revoked.push(id), fetchImpl:async (_url, options)=>{
        const id = options.headers['x-dentaya-organization'];
        if (id === clinic) await new Promise(resolve => {release=resolve;});
        return Response.json({id,userId,type:id === laboratory ? 'laboratory' : 'clinic',role:'owner'});
    }});
    const first = authority.bind(17,{organizationId:clinic,accessToken});
    assert.equal((await authority.bind(17,{organizationId:laboratory,accessToken})).ok,true);
    release();
    assert.equal((await first).ok,false);
    assert.equal((await authority.verify(17)).id,laboratory);
    await authority.bind(17,null);
    assert.equal(await authority.verify(17),null);
    assert.deepEqual(revoked,[17,17]);
});
