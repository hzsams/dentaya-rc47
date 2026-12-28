import assert from 'node:assert/strict';

export async function checkLabDirectory({page,base,backend,clinic,lab,actor,thread,group}) {
  const rows = page.locator('.lab-directory-select');
  const search = page.locator('.lab-directory input[type=search]');
  const open = page.locator('.lab-directory-properties footer button');
  const pick = async () => {
    await rows.filter({hasText:'Örnek Dental Laboratuvar'}).click();
    await open.waitFor();
  };
  assert.equal(await rows.count(),2);
  if(group==='lab') {
    assert.equal(await open.count(),0);
    assert.equal(await page.locator('#lab-directory-selected').textContent(),'Örnek Dental Laboratuvar');
  }
  await search.fill('zirkonya');
  assert.equal(await rows.count(),1);
  await search.fill('no matching laboratory');
  assert.equal(await rows.count(),0);
  assert.equal(await open.count(),0);
  await search.fill('');
  if(group!=='clinic') return;

  const headers = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*', 'access-control-allow-methods':'GET,POST,PATCH,OPTIONS' };
  const endpoint = backend+'/rest/v1/organization_conversations*';
  const directory = backend+'/rest/v1/lab_profiles*';
  const request = {clinic_org_id:clinic,lab_org_id:lab,created_by:actor,status:'active'};
  const record = { ...request, id:thread };
  const errors = [];
  let failList = true, mode = 'lookup-error', posts = [], reads = 0;
  const profileRequest = async route => {
    if (route.request().method() !== 'GET' || !failList) return route.fallback();
    failList = false;
    return route.fulfill({status:403,headers,json:{code:'42501',message:'private database details'}});
  };
  const conversations = async route => {
    const req = route.request(), filters=new URL(req.url()).searchParams;
    if (req.method()==='POST') {
      posts.push(req.postDataJSON());
      if(filters.has('on_conflict') || req.headers().prefer?.includes('merge-duplicates')) errors.push('Unexpected upsert');
      if(mode==='race') return route.fulfill({status:409,headers,json:{code:'23505',message:'unique'}});
      return route.fulfill({status:201,headers,json:record});
    }
    if(req.method()==='PATCH' && Object.keys(req.postDataJSON()).some(key=>key!=='clinic_last_read_at')) errors.push('Mutated existing thread');
    if(req.method()!=='GET' || !filters.has('lab_org_id') || !filters.has('clinic_org_id')) return route.fallback();
    if(filters.get('lab_org_id')!=='eq.'+lab || filters.get('clinic_org_id')!=='eq.'+clinic) errors.push('Wrong directory scope');
    reads++;
    if(mode==='lookup-error') return route.fulfill({status:403,headers,json:{code:'42501',message:'private database details'}});
    const found = mode==='existing' || (mode==='race' && reads===2);
    return route.fulfill({headers,json:found?[record]:[]});
  };
  await page.route(directory,profileRequest);
  await page.route(endpoint,conversations);
  try {
    await page.reload({waitUntil:'domcontentloaded'});
    const error = page.locator('.lab-directory-error');
    await error.waitFor();
    assert.doesNotMatch(await error.innerText(),/private database/);
    await error.locator('button').click();
    await pick();
    await open.click();
    await error.waitFor();
    assert.doesNotMatch(await error.innerText(),/private database/);
    assert.equal(reads,1);
    assert.equal(posts.length,0);
    for(const scenario of ['existing','race','create']) {
      mode=scenario;
      reads=0; posts=[];
      if(scenario!=='existing') {
        await page.goto(base+'/labs',{waitUntil:'domcontentloaded'});
        await pick();
      }
      await open.evaluate(button=>{ button.click(); button.click(); });
      await page.waitForURL(base+'/messages?conversation='+thread,{timeout:12_000});
      await page.locator('.thread-row[aria-pressed=true]').filter({hasText:'Örnek Dental Laboratuvar'}).waitFor();
      assert.equal(reads,scenario==='race'?2:1);
      assert.deepEqual(posts,scenario==='existing'?[]:[request]);
      assert.deepEqual(errors,[]);
    }
    console.log('PASS directory retry, existing thread preservation, conflict recovery, single insert');
  } finally {
    await page.unroute(directory,profileRequest);
    await page.unroute(endpoint,conversations);
  }
}
