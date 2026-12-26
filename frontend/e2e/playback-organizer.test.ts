import assert from 'node:assert/strict';
import { it } from 'node:test';
import { launch, VIEWPORTS } from './harness.ts';
import { ITEM, openItemPage } from './item-fixture.ts';

it('播放整理：快捷键、取消、移入、返回首页和撤销', async () => {
  const browser = await launch();
  try {
    const opened = await openItemPage(browser, '/assets/' + ITEM.plain, VIEWPORTS.find(view => !view.mobile)!);
    const { page } = opened;
    try {
      const changes: unknown[] = [];
      await page.route('**/api/batch', route => {
        changes.push(route.request().postDataJSON());
        return route.fulfill({ json: { ok: true, changed: 1 } });
      });
      const stage = page.locator('#stage[open]');
      const trash = stage.locator('[data-item-delete]');
      assert.ok(await trash.isEnabled());
      await stage.locator('[data-rail-tab="details"]').click();
      await trash.focus();
      await page.keyboard.press('l');
      await stage.locator('[aria-keyshortcuts="L"][aria-pressed="true"]').waitFor();
      await page.keyboard.press('Delete');
      await page.locator('[data-modal-cancel]').click();
      await page.locator('[data-confirm-modal]').waitFor({ state: 'detached' });
      assert.deepEqual(changes, []);
      await trash.click();
      await page.locator('[data-modal-confirm]').click();
      await stage.waitFor({ state: 'detached' });
      assert.equal(new URL(page.url()).pathname, '/');
      const restored = page.waitForResponse(response => response.url().endsWith('/api/batch'));
      await page.locator('#toasts').getByRole('button', { name: '撤销' }).last().click();
      await restored;
      assert.deepEqual(changes, [{ ids: [ITEM.plain], operation: 'dispose' }, { ids: [ITEM.plain], operation: 'restore' }]);
    } finally { await opened.close() }
  } finally { await browser.close() }
});

for (const viewport of VIEWPORTS) it('播放列表与画面在当前视口共存 · ' + viewport.name, async () => {
  const browser = await launch();
  try {
    const opened = await openItemPage(browser, '/assets/' + ITEM.part + '?parts=' + ITEM.part, viewport);
    const { page } = opened;
    try {
      const stage = page.locator('#stage[open]');
      const rail = stage.locator('[data-playback-rail]');
      const media = stage.locator('[data-item-media]');
      const geometry = await rail.boundingBox();
      const frame = await media.boundingBox();
      assert.ok(geometry && frame);
      if (viewport.width > 1080) {
        assert.ok(geometry.x >= frame.x + frame.width - 1);
        assert.ok(Math.abs(geometry.height - frame.height) < 2);
      } else assert.ok(geometry.y >= frame.y + frame.height - 1);
      assert.equal(await stage.locator('[data-detail-continuation]').count(), 0);
      assert.equal(await rail.locator('[data-queue-item]').count(), 3);
      assert.equal(await rail.locator('[data-rail-tab]').count(), 5);
      await rail.locator('[data-rail-tab="related"]').click();
      await rail.locator('[data-rail-row]').first().waitFor();
      await rail.locator('[data-rail-tab="queue"]').click();
      assert.equal(await rail.locator('[aria-current=true]').getAttribute('data-queue-item'), String(ITEM.part));
      await rail.locator('[data-rail-search]').fill('no such file');
      assert.equal(await rail.locator('[data-queue-item]').count(), 0);
      await rail.locator('[data-rail-search]').fill('');
      await rail.locator('[data-rail-tab="queue"]').focus();
      await page.keyboard.press('b');
      assert.equal(await rail.isVisible(), false);
      await page.keyboard.press('b');
      assert.equal(await rail.isVisible(), true);
      assert.equal(await stage.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      if (!viewport.mobile) {
        const grip = rail.locator('[data-rail-resize]');
        const box = (await grip.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x - 52, box.y + box.height / 2);
        await page.mouse.up();
        assert.ok((await rail.boundingBox())!.width > geometry.width);
        await grip.dblclick();
        assert.equal((await rail.boundingBox())!.width, 400);
        await stage.locator('.vjs-fullscreen-control').click();
        await page.waitForFunction(() => !!document.fullscreenElement);
        assert.equal(await rail.isVisible(), false);
        await page.keyboard.press('b');
        await rail.waitFor();
        await page.evaluate(() => document.exitFullscreen());
      }
      await rail.locator('[data-queue-item="22"]').click();
      await rail.locator('[data-queue-item="22"][aria-current="true"]').waitFor();
      await page.keyboard.press('n');
      await rail.locator('[data-queue-item="23"][aria-current="true"]').waitFor();
      await page.keyboard.press('p');
      await rail.locator('[data-queue-item="22"][aria-current="true"]').waitFor();
    } finally { await opened.close() }
  } finally { await browser.close() }
});

it('首页队列按卡片顺序换片，切换标签不会打断或重排播放', async () => {
  const browser = await launch();
  try {
    const ids = [14, 11, 16, 15];
    const ready = '#grid [data-media-card][data-id="11"]';
    const opened = await openItemPage(browser, '/', VIEWPORTS.find(view => !view.mobile)!, { ready, catalogIds: ids });
    try {
      const { page } = opened;
      await page.locator(ready + ' [data-media-title]').first().click();
      const stage = page.locator('#stage[open]');
      const rows = stage.locator('[data-rail-panel="queue"] [data-queue-item]');
      await rows.first().waitFor();
      const order = () => rows.evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('data-queue-item'))));
      assert.deepEqual(await order(), ids);
      const original = await stage.locator('[data-item-media]').elementHandle();
      for (const tab of ['related', 'performer', 'details', 'queue']) {
        await stage.locator('[data-rail-tab="' + tab + '"]').click();
        assert.equal(await original.evaluate(node => node.isConnected), true);
      }
      await page.keyboard.press('n');
      await stage.locator('[data-queue-item="16"][aria-current="true"]').waitFor();
      assert.deepEqual(await order(), ids);
      await page.keyboard.press('p');
      await stage.locator('[data-queue-item="11"][aria-current="true"]').waitFor();
      assert.deepEqual(await order(), ids);
    } finally { await opened.close() }
  } finally { await browser.close() }
});

it('临时插播、加入末尾、移入回收站后继续以及撤销均保留队列顺序', async () => {
  const browser = await launch();
  try {
    const opened = await openItemPage(browser, '/assets/11?playlist=7', VIEWPORTS.find(view => !view.mobile)!);
    try {
      const { page } = opened;
      const changes: unknown[] = [];
      await page.route('**/api/batch', route => {
        changes.push(route.request().postDataJSON());
        return route.fulfill({ json: { ok: true, changed: 1 } });
      });
      const rail = page.locator('[data-playback-rail]');
      const rows = rail.locator('[data-rail-panel="queue"] [data-queue-item]');
      const order = () => rows.evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('data-queue-item'))));
      assert.deepEqual(await order(), [11, 14, 15, 16]);
      await rail.locator('[data-rail-tab="related"]').click();
      await rail.locator('[data-rail-row]').filter({ has: page.locator('[data-queue-item="12"]') }).getByTitle('下一部播放').click();
      await rail.locator('[data-rail-row]').filter({ has: page.locator('[data-queue-item="14"]') }).getByTitle('加入队列').click();
      await rail.locator('[data-rail-tab="queue"]').click();
      assert.deepEqual(await order(), [11, 12, 15, 16, 14]);
      await rail.locator('[data-rail-tab="details"]').click();
      await rail.locator('[aria-keyshortcuts="?"]').click();
      await rail.locator('details select').selectOption('play');
      await rail.locator('[data-rail-tab="queue"]').click();
      await rail.locator('[data-rail-search]').focus();
      await page.keyboard.press('Delete');
      assert.equal(await page.locator('[data-confirm-modal]').count(), 0);
      await rail.locator('[data-rail-tab="queue"]').focus();
      await page.keyboard.press('Delete');
      await page.locator('[data-modal-confirm]').click();
      await rail.locator('[data-queue-item="12"][aria-current=true]').waitFor();
      assert.deepEqual(await order(), [12, 15, 16, 14]);
      await page.locator('#toasts').getByRole('button', { name: '撤销' }).last().click();
      await rail.locator('[data-queue-item="11"]').waitFor();
      assert.deepEqual(await order(), [11, 12, 15, 16, 14]);
      assert.deepEqual(changes, [{ ids: [11], operation: 'dispose' }, { ids: [11], operation: 'restore' }]);
      assert.ok(!opened.stub.writes.some(row => row.url === '/api/playlist' && row.body.action !== 'progress'));
    } finally { await opened.close() }
  } finally { await browser.close() }
});
