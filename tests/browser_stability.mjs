import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const { chromium, webkit } = await import(process.env.GUGUDAN_PLAYWRIGHT_MODULE || 'playwright-core');
const build = spawnSync('python3', ['local_web_build.py'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
assert.equal(build.status, 0, 'Local web build must succeed');
const root = build.stdout.trim().split('\n').at(-1);
const profile = await mkdtemp(join(tmpdir(), 'gugudan-browser-'));
let server, url, browser;
async function startServer(port = 0) {
  server = spawn('python3', ['tests/serve_browser_fixture.py', root, profile, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ready = new Promise((resolve, reject) => {
    let output = '';
    server.stdout.on('data', chunk => { output += chunk; if (output.includes('\n')) resolve(output.trim()); });
    server.once('exit', () => reject(Error('Test server exited before startup')));
  });
  url = await ready;
}
async function stopServer() {
  const exited = once(server, 'exit');
  server.kill('SIGINT');
  await exited;
}
async function listTab(page, tab) {
  await page.evaluate(tab => {
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    document.querySelector('.teacher-nav [data-route=learning]').click();
    document.querySelector(`.view-tabs [data-view="${tab}"]`).click();
  }, tab);
}
async function records(page) {
  return page.evaluate(async () => (await (await fetch('/api/data')).json()).data);
}
try {
  await startServer();
  browser = process.env.GUGUDAN_WEBKIT
    ? await webkit.launch({ executablePath: process.env.GUGUDAN_WEBKIT, headless: true })
    : await chromium.launch({ channel: 'chrome', headless: true });
  for (const [width, height] of [[1280, 800], [1920, 1080], [2560, 1440], [375, 667], [390, 844], [430, 932]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
    await page.goto(url);
    await page.locator('#learningUIHealth[data-state=ok]').waitFor({ state: 'attached' });
    await listTab(page, 'wrong');
    await page.locator('.wrong-panel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.matrix [data-a][data-b]').count(), 72);
    assert.equal(await page.locator('.student-exam-row').isVisible(), false);
    await listTab(page, 'days');
    assert.equal(await page.locator('.day-tile').count(), 23);
    await page.locator('#mapEnabled').evaluate(input => { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); });
    const map = page.locator('#home .adventure-map');
    assert.equal(await map.locator('.map-point').count(), 23);
    // A locked checkpoint must ignore pointer and keyboard movement.
    const target = await map.getAttribute('data-target-day');
    await map.locator('[data-day="19"]').evaluate(point => point.click());
    assert.equal(await map.getAttribute('data-target-day'), target);
    await map.locator('[data-day="7"]').evaluate(point => point.click());
    await page.waitForFunction(() => document.querySelector('#home .adventure-map').dataset.arrivedDay === '7');
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
    await map.locator('[data-day="7"]').focus();
    for (let index = 0; index < 6; index++) await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('#home .adventure-map').dataset.arrivedDay === document.querySelector('#home .adventure-map').dataset.targetDay);
    assert.ok(Number(await map.getAttribute('data-arrived-day')) <= 8);
    if (width === 390) {
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#home .adventure-map')).backgroundImage.includes('3172x1984'));
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#home .adventure-map')).backgroundImage.includes('portrait_planted'));
    }
    console.log(`PASS essential screens and map input ${width}×${height}`);
    await page.close();
  }
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator('#runtimeVersion').waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#runtimeVersion').textContent.includes('화면 버전'));
  await listTab(page, 'days');
  for (const [name, completed] of [['가상 학생 B', 0], ['가상 학생 A', 7]]) {
    await page.locator('#student').evaluate((select, name) => { select.value = name; select.dispatchEvent(new Event('change', { bubbles: true })); }, name);
    await page.waitForFunction(completed => document.querySelector('#summary').textContent.startsWith(`${completed} / 23`), completed);
    await page.waitForFunction(async name => (await (await fetch('/api/data')).json()).data.active === name, name);
  }
  const before = await records(page);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#importFile').setInputFiles({ name: 'invalid-backup.json', mimeType: 'application/json', buffer: Buffer.from('{"students":{}}') });
  assert.deepEqual(await records(page), before);
  console.log('PASS student switching and invalid backup rejection');
  const versionResponse = await page.request.get(url + 'api/version');
  assert.match((await versionResponse.json()).version, /^[a-f0-9]{64}$/);
  await page.locator('.bulk-pass-toolbar button').click();
  assert.equal(await page.locator('#bulkPassDialog .bulk-pass-group').count(), 3);
  assert.deepEqual(await page.locator('#bulkPassDialog .bulk-pass-group-grid').evaluateAll(groups => groups.map(group => group.querySelectorAll('input').length)), [8, 8, 7]);
  for (const day of [8, 9]) await page.locator(`#bulkPassDialog input[value="${day}"]`).check();
  await page.locator('#bulkPassDialog [type=submit]').click();
  await page.locator('#confirmationAccept').click();
  await page.waitForFunction(() => document.querySelector('#manualPassTitle').textContent.includes('저장 완료'));
  let saved = await records(page);
  assert.deepEqual(saved.students['가상 학생 A'].passed, [1,2,3,4,5,6,7,8,9]);
  assert.deepEqual(saved.students['가상 학생 A'].wrong, before.students['가상 학생 A'].wrong);
  await page.evaluate(() => document.querySelector('#manualPassDialog').close());
  await page.locator('.day-tile[data-day="9"] .day-delete').evaluate(button => button.click());
  await page.locator('#confirmationAccept').click();
  await page.waitForFunction(async () => !(await (await fetch('/api/data')).json()).data.students['가상 학생 A'].passed.includes(9));
  // Restore a real exported document through the file-input entry point.
  await page.locator('#importFile').setInputFiles({ name: 'fixture-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(before)) });
  await page.locator('#confirmationAccept').click();
  await page.waitForFunction(async expected => JSON.stringify((await (await fetch('/api/data')).json()).data) === expected, JSON.stringify(before));
  // An unavailable server must retain the local pending journal for retry.
  await page.route('**/api/changes', route => route.abort());
  await page.locator('.bulk-pass-toolbar button').click();
  await page.locator('#bulkPassDialog input[value="8"]').check();
  await page.locator('#bulkPassDialog [type=submit]').click();
  await page.locator('#confirmationAccept').click();
  await page.waitForFunction(() => document.querySelector('#manualPassTitle').textContent.includes('저장 대기'));
  assert.ok(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('gugudan-v27-pending:'))));
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
  await page.route('**/api/version', route => route.fulfill({ json: { version: 'f'.repeat(64) } }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('.app-update-notice').waitFor({ state: 'visible' });
  await page.locator('.app-update-notice button').click();
  await page.waitForFunction(() => document.querySelector('.app-update-notice span').textContent.includes('기록'));
  assert.ok(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('gugudan-v27-pending:'))));
  await page.unroute('**/api/version');
  await page.unroute('**/api/changes');
  await page.locator('#retryConnection').evaluate(button => button.click());
  await page.waitForFunction(() => !Object.keys(localStorage).some(key => key.startsWith('gugudan-v27-pending:')));
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
  // A new server version prompts instead of interrupting an active screen.
  await page.route('**/api/version', route => route.fulfill({ json: { version: 'f'.repeat(64) } }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('.app-update-notice').waitFor({ state: 'visible' });
  await page.unroute('**/api/version');
  const finalRecords = await records(page);
  assert.deepEqual(finalRecords.students['가상 학생 B'], before.students['가상 학생 B']);
  const port = new URL(url).port;
  await stopServer();
  await startServer(port);
  await page.reload();
  await page.locator('#learningUIHealth[data-state=ok]').waitFor({ state: 'attached' });
  assert.deepEqual(await records(page), finalRecords);
  console.log('PASS bulk pass, delete, backup restore, offline retry, version notice, restart persistence');
  await page.close();
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) await stopServer();
  await rm(profile, { recursive: true, force: true });
}
