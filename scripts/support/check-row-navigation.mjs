import assert from 'node:assert/strict';

// No record writes or link activations. The original row is restored by
// keyboard in the same result set after checking focus and selection.
export async function checkRowNavigation(container, {minimum = 2} = {}) {
  const rows = container.locator('tbody button[data-row-select]:visible');
  await rows.first().waitFor();
  const count = await rows.count();
  assert.ok(count >= minimum, 'Use a result set with enough rows');
  const original = await rows.evaluateAll(buttons => buttons.findIndex(button => button.ariaPressed === 'true'));
  assert.ok(original >= 0, 'Each register has an initial selection');
  const start = rows.nth(original);
  await start.focus();
  async function expect(index) {
    const state = await rows.evaluateAll(buttons => ({
      tabs:buttons.filter(button => button.tabIndex === 0).length,
      pressed:buttons.filter(button => button.ariaPressed === 'true').length,
      current:buttons.findIndex(button => button.tabIndex === 0 && button.ariaPressed === 'true' && button === document.activeElement),
    }));
    assert.deepEqual(state, {tabs:1,pressed:1,current:index}, 'Keyboard focus follows only the selected record');
  }
  await expect(original);
  await start.press('Home');
  await expect(0);
  await rows.first().press('ArrowUp');
  await expect(0);
  await rows.first().press('End');
  await expect(count-1);
  await rows.last().press('ArrowDown');
  await expect(count-1);
  await rows.last().press('Home');
  if(count>1) {
    await rows.first().press('ArrowDown');
    await expect(1);
    await rows.nth(1).press('ArrowUp');
    await expect(0);
  }
  for(let index=0;index<original;index++) await rows.nth(index).press('ArrowDown');
  await expect(original);
}
