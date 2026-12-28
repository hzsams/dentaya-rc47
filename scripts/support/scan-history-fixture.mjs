import { checkRowNavigation } from './check-row-navigation.mjs';
import assert from "node:assert/strict";
import path from "node:path";

// Two visits reuse the same research STL so the expected deviation is known.
// The intervening capture is from the opposite arch and must never be paired.
export async function checkScanHistory({page, base, backend, evidence, record, id, actor}) {
  const visit = {...record, id:id(431), scan_ref:'SCAN-A', arch:'upper', file_name:'605.stl',
    storage_path:'/training-scans/605.stl', captured_at:'2026-03-03T12:00:00Z'};
  const visits = [visit, {...record, scan_ref:'SCAN-B',captured_at:'2026-03-02T12:00:00Z'},
    {...visit, id:id(432), scan_ref:'SCAN-C', captured_at:'2026-03-01T12:00:00Z'}];
  const annotations = [];
  const deletions = [];
  const patterns = ['scan_sessions','scan_annotations'].map(table=>backend+'/rest/v1/'+table+'*');
  let posts=0;
  const handler = async route => {
    const request=route.request(), url=new URL(request.url());
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*',
      'access-control-allow-methods':'GET,POST,DELETE,HEAD,OPTIONS','content-type':'application/json'};
    if (request.method() === 'OPTIONS') return route.fulfill({status:200,headers,body:'{}'});
    let data;
    if (url.pathname.endsWith('/scan_sessions')) {
      assert.equal(url.searchParams.get('patient_id'),'eq.'+record.patient_id);
      data=visits;
    } else if (request.method() === 'POST') {
      posts++;
      const item = request.postDataJSON();
      assert.equal(item.created_by,actor);
      assert.equal(item.scan_id,visit.id);
      assert.ok([item.position_x,item.position_y,item.position_z].every(Number.isFinite));
      data={...item,id:id(433),created_at:visit.captured_at};
      annotations.push(data);
    } else if (request.method() === 'DELETE') {
      for (const [key,value] of Object.entries({scan_id:visit.id,created_by:actor,id:id(433)})) {
        assert.equal(url.searchParams.get(key),'eq.'+value);
      }
      deletions.push(url.search);
      // A zero-row response should keep the marker, preserve the error, and allow retry.
      data=deletions.length===1?[]:annotations.splice(0,1);
    } else data=annotations;
    return route.fulfill({status:200,headers,body:JSON.stringify(data)});
  };
  for (const pattern of patterns) await page.route(pattern,handler);
  try {
    await page.setViewportSize({width:1920,height:1080});
    await page.goto(base+'/scans');
    const row=name=>page.locator('.scan-history-table').getByRole('button',{name,exact:true});
  await checkRowNavigation(page.locator('.scan-history-table'));
    await row('SCAN-B').click();
    const details=page.locator('.scan-history-inspector details').filter({hasText:'Tarama Karşılaştırması'});
    assert.equal(await details.count(),0,'The opposite jaw has no corresponding scan');
    await row('SCAN-C').click();
    await details.locator('summary').click();
    await details.getByText('SCAN-C → SCAN-A',{exact:true}).waitFor();
    await details.getByRole('button').click();
    const comparison=page.locator('.scan-compare-modal');
    await comparison.locator('canvas[data-scan-triangles="703034"][data-rendered-faces="703034"]').waitFor({timeout:90000});
    const ready=comparison.getByRole('button',{name:'Üst Üste'});
    await ready.click({timeout:120000});
    const slider=comparison.getByRole('slider');
    await slider.press('End');
    assert.equal(Number(await slider.inputValue()),.8);
    await comparison.getByRole('button',{name:'Fark Haritası'}).click();
    await comparison.locator('canvas[data-rendered-faces="351517"]').waitFor({timeout:60000});
    await comparison.getByText('RMS 0.000',{exact:true}).waitFor();
    if (evidence) await page.screenshot({path:path.join(evidence,'scan-history-difference-1920.png'),timeout:90000});
    await comparison.getByRole('button',{name:'Yan Yana'}).click();
    await comparison.locator('canvas[data-rendered-faces="703034"]').waitFor({timeout:60000});
    await page.keyboard.press('Escape');
    await comparison.waitFor({state:'hidden'});
    await row('SCAN-A').click();
    await page.locator('.scan-history-actions').getByRole('button',{name:'3D Aç'}).click();
    const model=page.locator('.scan-model-modal');
    const canvas=model.locator('canvas');
    await model.locator('canvas[data-rendered-faces="351517"]').waitFor({timeout:60000});
    await model.getByRole('button',{name:'Tel Kafes'}).click();
    await model.locator('canvas[data-rendered-faces="0"]').waitFor({timeout:60000});
    await model.getByRole('button',{name:'Katı'}).click();
    await model.locator('canvas[data-rendered-faces="351517"]').waitFor({timeout:60000});
    await model.getByRole('button',{name:'+ Yüzey Notu'}).click();
    const area=await canvas.boundingBox();
    assert.ok(area);
    const fieldset=model.locator('fieldset');
    for (const [x,y] of [[.5,.72],[.5,.3],[.3,.5],[.7,.5],[.5,.5],[.4,.64],[.6,.35]]) {
      await page.mouse.click(area.x+area.width*x,area.y+area.height*y);
      if (await fieldset.isVisible()) break;
    }
    await fieldset.locator('input').first().fill('Sentetik işaret');
    await fieldset.getByRole('button',{name:'Notu Kaydet'}).evaluate(button=>{button.click();button.click();});
    const remove=model.getByRole('button',{name:'Sil · Sentetik işaret'});
    await remove.waitFor();
    assert.equal(posts,1);
    if(evidence) await page.screenshot({path:path.join(evidence,'scan-history-note-1920.png'),timeout:90000});
    page.once('dialog',dialog=>dialog.dismiss());
    await remove.click();
    assert.equal(deletions.length,0);
    page.once('dialog',dialog=>dialog.accept());
    await remove.click();
    await model.getByRole('alert').waitFor();
    assert.ok(await remove.isVisible());
    page.once('dialog',dialog=>dialog.accept());
    await remove.click();
    await remove.waitFor({state:'hidden'});
    assert.equal(deletions.length,2);
    await page.keyboard.press('Escape');
    await model.waitFor({state:'hidden'});
    console.log('PASS: selected same-arch visits, dense comparison, zero-distance map, marker creation, cancellation, no-row delete and scoped retry.');
  } finally {
    for (const pattern of patterns) await page.unroute(pattern,handler);
  }
}
