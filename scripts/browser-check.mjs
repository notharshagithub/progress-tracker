import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const delay = ms => new Promise(r => setTimeout(r, ms));
const profile = await mkdtemp('/tmp/resume-my-work-chrome-');
const build = resolve(process.argv[2] || 'dist');
const fixtureExtension = await mkdtemp('/tmp/resume-my-work-fixture-');
let extension = build;
const fixture = createServer((_req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end(`<title>Nested reading fixture</title><main id="reading" style="height:520px;overflow:auto">${Array.from({length:120}, (_,i) => `<h2>Heading ${i}</h2><p style="height:120px">Unique reading paragraph number ${i} with distinguishable sample text for restoration.</p>`).join('')}</main>`);
});
fixture.listen(0,'127.0.0.1');
await once(fixture,'listening');
const url = `http://127.0.0.1:${fixture.address().port}/fixture`;
let child, ws, seq = 0;
const pending = new Map();
async function boot() {
  await rm(profile+'/DevToolsActivePort',{force:true});
  child = spawn(process.env.CHROME_BIN || 'chromium',['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--disable-background-networking','--remote-debugging-port=0',`--user-data-dir=${profile}`,`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'about:blank'], {stdio:'ignore'});
  const [port,path] = await until(async () => (await readFile(profile+'/DevToolsActivePort','utf8')).trim().split('\n'));
  ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await once(ws,'open');
  ws.addEventListener('message', e => {
    const v = JSON.parse(e.data), handler = pending.get(v.id);
    if (!handler) return;
    pending.delete(v.id);
    v.error ? handler.reject(new Error(v.error.message)) : handler.resolve(v.result);
  });
}
async function until(fn) {
  let error;
  for (let i=0;i<100;i++) {
    try { const found = await fn(); if (found) return found; } catch (e) { error=e; }
    await delay(100);
  }
  throw error ?? new Error('Timed out waiting for browser state');
}
function call(method,params={},sessionId) {
  const id=++seq;
  return new Promise((resolve,reject) => {
    const timer=setTimeout(() => { pending.delete(id); reject(new Error('Timed out '+method)); }, 12000);
    pending.set(id,{resolve: v=>{clearTimeout(timer);resolve(v)}, reject:e=>{clearTimeout(timer);reject(e)}});
    ws.send(JSON.stringify({id,method,params,sessionId}));
  });
}
async function attach(id) {
  return (await call('Target.attachToTarget',{targetId:id,flatten:true})).sessionId;
}
async function targets() { return (await call('Target.getTargets')).targetInfos; }
async function open(url) { return attach((await call('Target.createTarget',{url})).targetId); }
async function run(sessionId, expression) {
  const result = await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}
async function stop() {
  const exited = once(child,'exit');
  await call('Browser.close').catch(()=>{});
  await exited;
}
try {
  await boot();
  async function workerOrigin() {
    const target = await until(async () => (await targets()).find(item => item.type === 'service_worker' && item.url.endsWith('/background.js')));
    return target.url.replace('/background.js','');
  }
  const cleanDashboard = await open(await workerOrigin() + '/popup.html');
  await until(() => run(cleanDashboard, '!!chrome?.runtime?.id'));
  assert.equal(await run(cleanDashboard, "chrome.permissions.contains({origins:['*://127.0.0.1/*']})"), false);
  assert.equal(await run(cleanDashboard, "chrome.scripting.getRegisteredContentScripts().then(s => s.length)"), 0);
  const cleanSite = await open(url);
  await until(() => run(cleanSite, "!!document.querySelector('#reading')"));
  assert.equal(await run(cleanSite, "document.querySelectorAll('html > div').length"), 0);
  await stop();

  // Headless Chromium cannot accept the permission dialog. Grant only the
  // localhost fixture host in a disposable build and test registration separately.
  await cp(build, fixtureExtension, { recursive: true });
  const manifestPath = fixtureExtension + '/manifest.json';
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = ['*://127.0.0.1/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  extension = fixtureExtension;
  await rm(profile,{recursive:true,force:true});
  await mkdir(profile);
  await boot();
  const origin = await workerOrigin();
  const site = await open(url);
  await until(() => run(site,"!!document.querySelector('#reading')"));
  const dashboard = await open(origin+'/popup.html?dashboard=1');
  await until(() => run(dashboard,"!!chrome?.runtime?.id"));
  assert.equal(await run(dashboard,"chrome.storage.local.get('checkpoints').then(x=>x.checkpoints?.length??0)"),0);
  assert.equal(await run(site, "document.querySelectorAll('html > div').length"), 0);
  assert.equal(await run(dashboard, "chrome.runtime.sendMessage({type:'ADD_SITE',host:'127.0.0.1'}).then(x=>x.ok)"), true);
  await run(site,"document.querySelector('#reading').scrollTop = 5300");
  const save = "chrome.tabs.query({}).then(ts=>chrome.tabs.sendMessage(ts.find(t=>t.url?.endsWith('/fixture')).id,{type:'SAVE'}))";
  // The dashboard is itself the active tab. Save should find the most recent website.
  await run(dashboard, "globalThis.alert = globalThis.confirm = globalThis.prompt = () => { throw new Error('Unexpected native dialog'); }; document.querySelector('#save-current').click()");
  await until(() => run(dashboard, "!document.querySelector('#feedback').hidden && document.querySelector('#feedback-text').textContent.startsWith('Saved')"));
  await run(dashboard, "document.querySelector('#feedback-close').click()");
  assert.equal(await run(dashboard, "document.querySelector('#feedback').hidden"), true);
  const [saved] = await run(dashboard, "chrome.storage.local.get('checkpoints').then(x => x.checkpoints.map(checkpoint => ({ ok:true, checkpoint })))");
  assert.equal(saved.ok,true);
  assert.ok(saved.checkpoint.scrollY > 5000);
  assert.ok(saved.checkpoint.anchor.exact.includes('Unique reading'));
  // Click the in-page Save button inside its closed shadow root using Chromium's DOM tooling.
  const floatingButton = await until(async () => {
    const { root } = await call('DOM.getDocument', { depth: -1, pierce: true }, site);
    function visit(node) {
      if (node.nodeName === 'BUTTON' && node.attributes?.includes('save')) return node.backendNodeId;
      for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) {
        const found = visit(child);
        if (found) return found;
      }
    }
    return visit(root);
  });
  const wrapped = await call('DOM.resolveNode', { backendNodeId: floatingButton }, site);
  await call('Runtime.callFunctionOn', { objectId: wrapped.object.objectId, functionDeclaration: 'function() { this.click(); }' }, site);
  const floatingText = await until(async () => {
    const result = await call('Runtime.callFunctionOn', {
      objectId: wrapped.object.objectId,
      functionDeclaration: "function() { const m = this.getRootNode().querySelector('.message'); return !m.hidden && m.textContent; }",
      returnByValue: true
    }, site);
    return result.result.value;
  });
  assert.match(floatingText, /Progress saved/);
  await call('Runtime.callFunctionOn', { objectId: wrapped.object.objectId, functionDeclaration: "function() { this.getRootNode().querySelector('[aria-label=\"Dismiss message\"]').click(); }" }, site);
  assert.equal(await run(dashboard, "chrome.storage.local.get('checkpoints').then(x => x.checkpoints.length)"), 1);
  await until(() => run(dashboard,"document.querySelectorAll('.card').length === 1"));
  if (process.env.CHECK_SCREENSHOT) {
    await call('Emulation.setDeviceMetricsOverride', { width: 420, height: 560, deviceScaleFactor: 1, mobile: false }, dashboard);
    const pic = await call('Page.captureScreenshot', { format: 'png' }, dashboard);
    await writeFile(process.env.CHECK_SCREENSHOT, Buffer.from(pic.data, 'base64'));
  }
  await run(dashboard, "document.querySelector('.card-menu summary').click(); Array.from(document.querySelectorAll('.menu-actions button')).find(b => b.textContent==='Edit').click()");
  await until(() => run(dashboard, "document.querySelector('#edit-dialog').open"));
  await run(dashboard, "document.querySelector('#edit-notes').value='Browser smoke test'; document.querySelector('#edit-form').requestSubmit()");
  await until(() => run(dashboard, "document.querySelector('.card-note')?.textContent==='Browser smoke test'"));
  const firstSite = (await targets()).find(target => target.url === url);
  await call('Target.activateTarget', { targetId: firstSite.targetId });
  await until(() => run(site, "!document.hidden"));
  await run(site, "document.querySelector('#reading').scrollTop = 5600");
  await delay(3700);
  assert.equal(await run(dashboard, "chrome.storage.local.get('checkpoints').then(x => x.checkpoints[0].scrollY)"), saved.checkpoint.scrollY);
  const message = (type, rest = {}) => run(dashboard,`chrome.runtime.sendMessage(${JSON.stringify({type,id:saved.checkpoint.id,...rest})})`);
  assert.equal((await message('RESUME')).ok,true);
  const resumed = await until(async () => {
    const pages=(await targets()).filter(t=>t.url===url);
    return pages.length===2 ? pages.at(-1) : undefined;
  });
  // Identify the new tab by inspecting both pages for the restoration animation.
  const sessions = await Promise.all((await targets()).filter(t => t.url===resumed.url).map(t => attach(t.targetId)));
  const resumeState = s => run(s, "document.querySelector('#reading')?.scrollTop");
  await until(async () => (await Promise.all(sessions.map(resumeState))).filter(top => top > 4800).length === 2)
    .catch(async error => {
      console.error('Restore diagnostic', saved.checkpoint.anchor, await Promise.all(sessions.map(resumeState)), await run(dashboard, "Promise.all([chrome.storage.session.get(),chrome.scripting.getRegisteredContentScripts()])"));
      throw error;
    });
  assert.equal((await message('STATUS',{status:'completed'})).ok,true);
  await until(() => run(dashboard,"document.querySelectorAll('.card').length === 0"));
  assert.equal((await message('STATUS',{status:'in-progress'})).ok,true);
  assert.equal((await message('IMPORT',{data:{version:1,checkpoints:[{...saved.checkpoint,url:'javascript:alert(1)'}]}})).ok,false);
  await run(dashboard, "chrome.storage.local.set({settings:{floating:true,excluded:[],autoUpdate:true,autoplay:false}})");
  await run(site, "document.querySelector('#reading').scrollTop = 7200");
  // Only the foreground fixture may update its checkpoint.
  const original = (await targets()).filter(t=>t.url===url).find(t=>t.targetId!==resumed.targetId)
    ?? (await targets()).find(t=>t.url===url);
  await call('Target.activateTarget',{targetId:original.targetId});
  const originalSession = await attach(original.targetId);
  await run(originalSession, "document.querySelector('#reading').scrollTop = 7400");
  await until(() => run(dashboard,"chrome.storage.local.get('checkpoints').then(x=>x.checkpoints.length===1 && x.checkpoints[0].scrollY>7000)"));
  const unsaved = await open(url.replace('/fixture', '/unsaved'));
  await until(() => run(unsaved, "document.querySelectorAll('html > div').length > 0"));
  await until(() => run(unsaved, "!document.hidden"));
  await run(unsaved, "document.querySelector('#reading').scrollTop = 8000");
  await delay(3750);
  assert.equal(await run(dashboard, "chrome.storage.local.get('checkpoints').then(x => x.checkpoints.length)"), 1);
  await run(dashboard, "chrome.storage.local.set({settings:{floating:true,excluded:['127.0.0.1'],autoUpdate:false,autoplay:false}})");
  assert.equal((await run(dashboard,save)).ok,false);
  await run(dashboard, "document.querySelector('#save-current').click()");
  await until(() => run(dashboard, "document.querySelector('#feedback').dataset.kind==='error' && document.querySelector('#feedback-text').textContent.includes('excluded')"));
  await run(dashboard, "document.querySelector('#feedback-close').click()");
  assert.equal(await run(dashboard, "document.querySelector('#feedback').hidden"), true);
  await stop();
  await boot();
  const restoredDashboard = await open(origin+'/popup.html');
  await until(() => run(restoredDashboard,"document.querySelectorAll('.card').length === 1"));
  await run(restoredDashboard, "chrome.storage.local.set({settings:{floating:true,excluded:[],autoUpdate:false,autoplay:false}})");
  const resumedSite = await open(url);
  await until(() => run(resumedSite, "document.querySelectorAll('html > div').length > 0"));
  const options = await open(origin + '/options.html');
  await until(() => run(options, "!!document.querySelector('#enabled-sites button')"));
  await run(options, "document.querySelector('#enabled-sites button').click()");
  await until(() => run(options, "document.querySelector('#enabled-sites').textContent.includes('No websites added')"));
  await until(() => run(resumedSite, "document.querySelectorAll('html > div').length === 0"));
  assert.equal(await run(options, "chrome.scripting.getRegisteredContentScripts().then(s => s.length)"), 0);
  assert.equal(await run(options, "chrome.storage.local.get('checkpoints').then(x => x.checkpoints.length)"), 1);
  console.log('Chrome passed: no default site access, adding a fixture website, removing it on an open tab, checkpoint preservation, dashboard Save click, floating Save click, dismissible success and error messages, inline editing, deduplication, dashboard, nested scroll resume, completion, reopening, invalid backup rejection, manual mode without background updates, opt-in auto-update restricted to saved activities, website exclusion, browser restart persistence.');
} finally {
  if (child && child.exitCode === null) { child.kill(); await once(child,'exit').catch(()=>{}); }
  fixture.close();
  await rm(profile,{recursive:true,force:true}).catch(()=>{});
  await rm(fixtureExtension,{recursive:true,force:true}).catch(()=>{});
}
