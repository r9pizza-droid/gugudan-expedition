// Regression: the four-stage reward book must not become the legacy icon grid.
const { chromium } = await import(process.env.GUGUDAN_PLAYWRIGHT_MODULE || 'playwright-core');
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const build=spawnSync('python3',['local_web_build.py'],{encoding:'utf8'});assert.equal(build.status,0);const root=build.stdout.trim().split('\n').at(-1);
const dir=await mkdtemp(tmpdir()+'/reward-check-');
const cases=[[0,false,''],[8,false,'구구단 탐험가'],[16,false,'구구단 도전자'],[23,false,'구구단 마스터'],[23,true,'곱셈구구의 왕']];
let browser,server;
try {
 browser=await chromium.launch({channel:'chrome',headless:true});
 for(const [n,crown,title] of cases){
  await writeFile(dir+'/gugudan_data.json',JSON.stringify({active:'가상 보상 학생',students:{'가상 보상 학생':{passed:Array.from({length:n},(_,i)=>i+1),wrong:{},finalWrong:{},crown}}}));
  server=spawn('python3',['tests/serve_browser_fixture.py',root,dir,'0'],{stdio:['ignore','pipe','inherit']});
  const url=await new Promise(resolve=>server.stdout.once('data',b=>resolve(b.toString().trim())));
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('#learningUIHealth[data-state=ok]').waitFor({state:'attached'});
  await page.evaluate(()=>{const m=document.querySelector('#mapEnabled');m.checked=true;m.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#home .game-hud').waitFor({state:'attached'});
  if(title)assert.equal(await page.locator('#home .game-reward-title').textContent(),title);
  await page.evaluate(()=>document.querySelector('#home .game-dock [data-game-rewards]').click());
  await page.locator('.reward-book').waitFor({state:'visible'});
  assert.equal(await page.locator('.reward-card').count(),4);
  assert.equal(await page.locator('.reward-grid').count(),0);
  assert.equal(await page.locator('.reward-card [role=progressbar]').count(),4);
  assert.equal(await page.locator('.reward-next-goal').count(),1);
  const preview=await page.locator('.reward-hero-bar').evaluate(bar=>{
    const host=bar.querySelector('.reward-hero-avatar'),sprite=host.querySelector('.map-character');
    const b=bar.getBoundingClientRect(),h=host.getBoundingClientRect(),c=sprite.getBoundingClientRect();
    return {centered:Math.abs((h.left+h.width/2)-(b.left+b.width/2))<1,
      size:c.width>=96&&c.height>=112, fits:Math.abs(c.width-h.width)<1&&Math.abs(c.height-h.height)<1};
  });
  assert.ok(preview.centered&&preview.size&&preview.fits,JSON.stringify(preview));

  assert.equal(await page.locator('.reward-card.earned').count(),n===0?0:n===8?1:n===16?2:crown?4:3);
  const toggle=page.locator('.reward-fx-toggle');await toggle.click();
  assert.equal(await page.locator('body').getAttribute('data-reward-fx'),'off');
  if(n>=8)assert.equal(await page.locator('.reward-hero-avatar .party-reward-fx').evaluate(e=>getComputedStyle(e).display),'none');
  await toggle.click();
  assert.equal(await page.locator('body').getAttribute('data-reward-fx'),'on');
  if(crown)assert.equal(await page.locator('.reward-hero-avatar .party-crown').count(),1);
  if(crown){
    await page.locator('#missionDialog .mission-close').click();
    await page.setViewportSize({width:1280,height:800});
    await page.locator('#home .map-detail-actions [data-open-rewards]').click();
    await page.locator('#missionDialog .reward-book').waitFor({state:'visible'});
    assert.equal(await page.locator('#missionDialog .reward-card').count(),4);
    const actions=await page.locator('#home .map-desktop-actions').evaluate(e=>[...e.children].map(b=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right}}));
    assert.equal(actions.length,2);assert.ok(actions[0].right+8<=actions[1].left);
    assert.equal(await page.locator('#home .map-rewards-button').count(),0);
    const labels=await page.locator('#home .map-detail-actions button').allTextContents();assert.ok(labels[1].includes('보상'));assert.ok(!labels.includes('자기주도'));
    await page.locator('#missionDialog .mission-close').click();
    await page.evaluate(()=>document.querySelector('#home .map-point[data-day="23"]').click());
    await page.locator('#missionDialog .mission-start-actions').waitFor({state:'visible'});
    assert.equal(await page.locator('#missionDialog .mission-secondary-actions button').count(),1);
    await page.locator('#missionDialog .mission-start-actions [data-open-rewards]').click();
    await page.locator('#missionDialog .reward-book').waitFor({state:'visible'});
    console.log('PASS rewards beside Start in map and mission popup; alternate exam button removed');
  }
  assert.deepEqual(errors,[]);
  console.log(`PASS rewards ${n} days, crown=${crown}, title/toggle/preview`);
  await page.close();await new Promise(resolve=>{server.once('exit',resolve);server.kill('SIGINT')});server=null;
 }
}finally{server?.kill('SIGINT');await browser?.close();await rm(dir,{recursive:true,force:true})}
