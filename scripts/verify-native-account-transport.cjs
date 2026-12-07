'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createAccountTransport} = require('../electron/account-transport.cjs');
const connection = {url:'https://accounts.fixture.invalid',key:'sb_publishable_ava-fixture-cfg'};

test('the native bridge sends one request to the configured account service and preserves its Auth response',async ()=>{
    const tried = [];
    const request = createAccountTransport(connection,{fetchImpl:async (url,init)=>{
        tried.push([url,init]);
        return new Response('{"code":"signup_disabled"}',{status:422,headers:{'x-supabase-api-version':'2024-01-01','content-type':'application/json','set-cookie':'secret=hidden'}});
    }});
    const body = '{"email":"fixture@example.invalid","password":"synthetic"}';
    const result = await request({
        method:'POST',path:'/auth/v1/signup?redirect_to=http%3A%2F%2F127.0.0.1%3A3210%2Fworkspace-entry',body,
    });
    assert.equal(tried.length,1);
    const [[url,init]] = tried;
    assert.equal(new URL(url).origin,connection.url);
    assert.equal(new URL(url).searchParams.get('redirect_to'),'http://127.0.0.1:3210/workspace-entry');
    assert.equal(init.headers.apikey,connection.key);
    assert.equal(init.redirect,'error');
    assert.equal(init.credentials,'omit');
    assert.equal(init.body,body);
    assert.deepEqual(result,{ok:true,status:422,body:'{"code":"signup_disabled"}',contentType:'application/json',apiVersion:'2024-01-01'});
});

test('arbitrary hosts, privileged paths, external confirmation links and malformed sessions never leave the process', async ()=>{
    let hits=0;
    const request=createAccountTransport(connection,{fetchImpl:async()=>{hits++;throw Error('Unexpected request');}});
    for (const input of [
        {method:'POST',path:'https://foreign.fixture.invalid/auth/v1/signup'},
        {method:'POST',path:'/auth/v1/admin/users'},
        {method:'GET',path:'/auth/v1/signup'},
        {method:'POST',path:'/auth/v1/signup?redirect_to=https%3A%2F%2Fforeign.fixture.invalid'},
        {method:'POST',path:'/auth/v1/token?grant_type=password&grant_type=pkce'},
        {method:'GET',path:'/auth/v1/user',authorization:'Bearer invalid\r\nX-Injected: true'},
        {method:'POST',path:'/auth/v1/signup',body:'a'.repeat(24_001)},
    ]) assert.deepEqual(await request(input),{ok:false,error:'ACCOUNT_INVALID_REQUEST'});
    assert.equal(hits,0);
});

test('response limits and fetch errors surface no raw credentials', async ()=>{
    for (const fixture of [
        () => new Response('a'.repeat(256_001)),
        () => { throw Error('private transport details'); },
        () => new Response(null,{status:302,headers:{location:'https://foreign.fixture.invalid'}}),
    ]) {
        const request=createAccountTransport(connection,{fetchImpl:fixture});
        assert.deepEqual(await request({method:'POST',path:'/auth/v1/signup',body:'{}'}),{ok:false,error:'ACCOUNT_UNAVAILABLE'});
    }
});
