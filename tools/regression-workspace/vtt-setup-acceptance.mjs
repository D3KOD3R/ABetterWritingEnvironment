import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,unlink} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareRun,startRun} from './regression-run-controller.mjs';

// Caller-owned WP-03 CASE. Only automated runs use Chrome's fake speech device;
// interactive acceptance starts with empty onboarding and ordinary permission prompts.
const args=process.argv.slice(2),option=key=>args.includes(key)?args[args.indexOf(key)+1]:null;
for(const key of ['--workspace','--playwright-root','--model-root','--runtime-root'])if(!option(key))throw new Error('Required '+key);
const interactive=args.includes('--interactive');
if(!interactive&&!option('--audio-fixture'))throw new Error('Automated CASE requires --audio-fixture');
const root=fileURLToPath(new URL('../../',import.meta.url));
const {chromium}=createRequire(path.join(path.resolve(option('--playwright-root')),'package.json'))('playwright');
process.env.ABE_DICTATION_RUNTIME_ROOT=path.resolve(option('--runtime-root'));
const result={checkpoints:[],physicalAcceptance:'Pending author retest',interactive};
let run,browser,page,prepared,evidence,originalLegacy,touchedLegacy=false;
async function settingsFor(manifest) {
 if(manifest.applicationDataRoot)return path.join(manifest.applicationDataRoot,'Settings','desktop-settings.json');
 // Older committed controllers isolate project/log data but need an explicitly disposable
 // checkout for installation-local settings. Never use the author's normal legacy state.
 if(!args.includes('--disposable-worktree'))throw new Error('Legacy controller requires --disposable-worktree.');
 const file=path.join(root,'apps/desktop/.desktop-state.json');
 if(!touchedLegacy){originalLegacy=await readFile(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});touchedLegacy=true;}
 return file;
}
const stateSeam='\nwindow.__WP03__={read:()=>structuredClone({path:state.projectFilePath,text:getSelectedScene()?.editorText,view:state.dictationView,sessions:state.workspace?.speech?.sessions||[],pane:state.activePane}),rerender:()=>render()};';
async function configureContext(context){
 await context.route('**/app.js',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace('  wireEvents();','  wireEvents(); window.__WP03_WIRED__=true;')+stateSeam});});
}
async function read(){return page.evaluate(()=>window.__WP03__.read());}
async function checkpoint(name){result.checkpoints.push(name);console.log(name);}
async function enter(){await page.locator('[data-action="select-pane"][data-pane-id="narration"]').click();await page.locator('[data-action="dictation-stt"]').click();}
async function section(id){await page.locator(`[data-dictation-sidebar] [data-action="dictation-section-toggle"][data-section-id="${id}"]`).click();}
async function capture(name){await page.screenshot({path:path.join(evidence,name+'.png'),fullPage:true,animations:'disabled'});}
try{
 prepared=await prepareRun({workspaceRoot:path.resolve(option('--workspace')),worktree:root,caseId:interactive?'vtt-wp03-author-first-use':'vtt-wp03-guided-setup',allowDirty:args.includes('--allow-dirty'),expectedRegressionInvariant:'Fresh device-specific guided onboarding, automatic non-recording signal validation, stable pinnable sections and tab-row transport; physical acceptance remains author-owned.'});
 evidence=path.join(prepared.manifest.evidenceRoot,'manual-test-results');
 const settingsFile=await settingsFor(prepared.manifest);
 await mkdir(path.dirname(settingsFile),{recursive:true});
 await writeFile(settingsFile,JSON.stringify({executionMode:'local-only',modelRoot:path.resolve(option('--model-root')),speech:{setupComplete:false,setupStage:1},projectRoot:prepared.manifest.allocatedProjectLocations.locationA,lastProjectFilePath:'',lastProjectFilePathExplicit:false}));
 run=await startRun(prepared.manifestPath,{mode:interactive?'interactive-author-acceptance':'wp03-browser-acceptance'});
 browser=await chromium.launch({channel:'chrome',headless:!interactive,args:interactive?[]:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${path.resolve(option('--audio-fixture'))}`]});
 const context=await browser.newContext({viewport:{width:1500,height:1050}});await configureContext(context);
 page=await context.newPage();page.setDefaultTimeout(20000);await page.goto(run.launchUrl);await page.waitForFunction(()=>window.__WP03_WIRED__&&window.__WP03__);
 await enter();await page.locator('[data-dictation-wizard]').waitFor();
 await page.waitForFunction(()=>window.__WP03__.read().view.settings);
 assert.equal((await read()).view.settings.setupComplete,false);
 if(interactive){
  await writeFile(path.join(root,'.tools/wp03-interactive.json'),JSON.stringify({url:run.launchUrl,manifest:prepared.manifestPath,evidence,settingsFile,physicalAcceptance:'Pending author retest',precompleted:false},null,2));
  console.log(JSON.stringify({url:run.launchUrl,manifest:prepared.manifestPath,precompleted:false}));
  await new Promise(resolve=>browser.on('disconnected',resolve));
 }else{
  await capture('01-first-use');
  assert.equal((await read()).view.readiness.projectReady,false);
  assert.equal(await page.locator('.dictation-steps li').count(),4);
  // Exercise the existing project command; cancellation cannot manufacture saved eligibility.
  await page.locator('[data-dictation-project] [data-action="save-project-file-as"]').click();
  await page.getByRole('button',{name:'Cancel',exact:true}).last().click();
  assert.equal((await read()).view.readiness.projectReady,false);
  await page.locator('[data-dictation-project] [data-action="save-project-file-as"]').click();
  await page.locator('[data-project-package-field="folderName"]').fill('WP03 Four Stage');
  await page.getByRole('button',{name:'Save As',exact:true}).click();
  await page.waitForFunction(()=>window.__WP03__.read().view.readiness.projectReady);

  await checkpoint('Fresh STT entry opens stage 1 without precompleted flags');
  const geometry=await page.evaluate(()=>{const t=document.querySelector('.dictation-tabs'),m=t.querySelector('[data-dictation-transport]'),r=t.getBoundingClientRect(),b=m.getBoundingClientRect();return {count:document.querySelectorAll('[data-dictation-transport]').length,row:r.toJSON(),microphone:b.toJSON(),headerTransport:Boolean(document.querySelector('.scene-editor-context [data-dictation-transport]'))};});
  assert.equal(geometry.count,1);assert.equal(geometry.headerTransport,false);assert.ok(Math.abs((geometry.row.top+geometry.row.bottom)/2-(geometry.microphone.top+geometry.microphone.bottom)/2)<2);result.geometry=geometry;
  await checkpoint('One compact transport mounted and vertically centred in the narration tab row');
  await page.locator('.dictation-tabs [data-dictation-transport] button').click();
  assert.equal((await read()).view.active,false);await checkpoint('Transport before completion enters setup without microphone capture');
  for(const id of ['microphone','runtime'])await page.locator(`[data-dictation-sidebar] [data-action="dictation-section-pin"][data-section-id="${id}"]`).click();
  await section('recording');await section('recovery');
  await page.evaluate(()=>window.__WP03__.rerender());
  for(const id of ['microphone','runtime','recovery'])assert.equal(await page.locator(`[data-dictation-sidebar] [data-accordion-section="${id}"] button[aria-expanded]`).getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('[data-dictation-sidebar] [data-accordion-section="recording"] button[aria-expanded]').getAttribute('aria-expanded'),'false');
  await checkpoint('Unpinned sections collapse; multiple pins and expansion survive a component rerender');
  // Restore wizard focus explicitly; refresh must not reset manual expansion repeatedly.
  await section('microphone');
  await page.locator('[data-dictation-sidebar] [data-action="dictation-authorize"]').click();
  const before=await read();
  await page.locator('[data-dictation-sidebar] [data-action="dictation-test"]').click();
  await page.waitForFunction(()=>window.__WP03__.read().view.testSignal?.passed&&!window.__WP03__.read().view.testing&&window.__WP03__.read().view.settings?.microphoneValidation,null,{timeout:20000});
  const after=await read();assert.equal(after.text,before.text);assert.equal(after.sessions.length,before.sessions.length);assert.equal(after.view.testResources.contextState,'closed');assert.ok(after.view.testResources.tracks.every(t=>t.readyState==='ended'));
  await capture('02-microphone-accepted');await checkpoint('Actual PCM/VAD speech automatically releases capture, persists input evidence and advances without text or recording creation');
  await page.reload();await page.waitForFunction(()=>window.__WP03_WIRED__);await enter();
  await page.waitForFunction(()=>window.__WP03__.read().view.settings?.microphoneValidation);
  assert.equal((await read()).view.settings.setupComplete,false);assert.deepEqual((await read()).view.settings.pinnedSections,['microphone','runtime']);
  await checkpoint('Incomplete onboarding and pins survive reload');
  await page.locator('[data-dictation-sidebar] [data-action="dictation-select"][data-role="live"]').first().click();
  await page.waitForFunction(()=>window.__WP03__.read().view.accordion?.target==='refinement');
  await page.waitForFunction(()=>{const el=document.querySelector('[data-dictation-sidebar] [data-accordion-section="refinement"]'),scroll=el.closest('.console-dock-scroll'),box=el.getBoundingClientRect(),viewport=scroll.getBoundingClientRect();return box.top>=viewport.top-1&&box.top<viewport.bottom;});await capture('03-refinement');
  await page.locator('[data-dictation-sidebar] [data-action="dictation-defer-refinement"]').click();
  await page.waitForFunction(()=>document.querySelector('.dictation-tabs .dictation-microphone')?.classList.contains('is-ready'));
  assert.equal((await read()).view.active,false);
  await capture('04-four-stage-complete');
  await page.locator('.dictation-setup-complete').click();
  await page.waitForFunction(()=>window.__WP03__.read().view.settings?.setupComplete&&!window.__WP03__.read().view.setupOpen);
  await capture('04-configured');await checkpoint('Verified live model plus explicit refinement preference complete setup without arming capture');
  await page.locator('[data-dictation-sidebar] [data-action="dictation-setup"]').click();await page.locator('[data-dictation-wizard]').waitFor();await page.locator('[data-action="dictation-finish"]').first().click();
  await checkpoint('Returning user can deliberately reopen and finish setup');
  // Channel changes invalidate only microphone evidence, retaining model/refinement preference.
  await page.locator('[data-dictation-sidebar] [data-dictation-input="channel"]').fill('2');await page.locator('[data-dictation-sidebar] [data-dictation-input="channel"]').press('Tab');
  await page.waitForFunction(()=>!window.__WP03__.read().view.settings.setupComplete);
  assert.equal((await read()).view.settings.refinementPreference,'deferred');assert.equal((await read()).view.settings.microphoneValidation,null);
  await page.locator('[data-dictation-sidebar] [data-dictation-input="channel"]').fill('1');await page.locator('[data-dictation-sidebar] [data-dictation-input="channel"]').press('Tab');
  await page.waitForFunction(()=>window.__WP03__.read().view.channel===0&&!window.__WP03__.read().view.settingBusy);
  await page.locator('[data-dictation-sidebar] [data-action="dictation-test"]').click();await page.locator('[data-dictation-sidebar] [data-action="dictation-stop-test"]').first().click();
  await page.waitForFunction(()=>!window.__WP03__.read().view.testing);assert.equal((await read()).view.settings.microphoneValidation,null);
  await page.locator('[data-dictation-sidebar] [data-action="dictation-test"]').click();await page.waitForFunction(()=>window.__WP03__.read().view.settings.microphoneValidation&&!window.__WP03__.read().view.testing);
  await page.locator('[data-action="dictation-finish"]').first().click();await checkpoint('Changed channel invalidates validation; cancellation and retry release resources and preserve independent completed stages');
  // Measure highlight containment in an intentionally narrow rail, without changing saved user layout.
  await page.locator('[data-dictation-sidebar] [data-action="dictation-setup"]').click();
  result.narrow=await page.evaluate(()=>{const root=document.querySelector('[data-dictation-sidebar]');root.style.width='240px';const target=root.querySelector('.app-wizard-target'),r=root.getBoundingClientRect(),b=target.getBoundingClientRect();return {root:r.toJSON(),target:b.toJSON(),outlineOffset:getComputedStyle(target).outlineOffset};});
  assert.ok(result.narrow.target.left>=result.narrow.root.left);assert.ok(result.narrow.target.right<=result.narrow.root.right);assert.equal(result.narrow.outlineOffset,'-2px');await capture('05-narrow-highlight');
  await page.locator('[data-action="dictation-finish"]').first().click();
  const persisted=await readFile(settingsFile);
  await browser.close();browser=null;await run.stop();run=null;
  // Cold host/browser restart uses copied disposable machine settings, never personal state.
  const cold=await prepareRun({workspaceRoot:path.resolve(option('--workspace')),worktree:root,caseId:'vtt-wp03-cold-reopen',allowDirty:args.includes('--allow-dirty'),expectedRegressionInvariant:'Legitimate input validation, refinement and pin settings survive a host/browser restart.'});
  const coldFile=await settingsFor(cold.manifest);await mkdir(path.dirname(coldFile),{recursive:true});await writeFile(coldFile,persisted);
  run=await startRun(cold.manifestPath,{mode:'wp03-cold-reopen'});
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
  const coldContext=await browser.newContext();await configureContext(coldContext);page=await coldContext.newPage();await page.goto(run.launchUrl);await page.waitForFunction(()=>window.__WP03_WIRED__);await enter();
  await page.waitForFunction(()=>window.__WP03__.read().view.settings?.setupComplete);assert.equal(await page.locator('[data-dictation-wizard]').count(),0);assert.deepEqual((await read()).view.settings.pinnedSections,['microphone','runtime']);
  result.coldManifest=cold.manifestPath;await checkpoint('Cold restart retains legitimate onboarding and pins without automatically capturing audio');
 }
 result.passed=true;
}catch(error){result.passed=false;result.error=error.stack;if(page)await capture('failure').catch(()=>{});console.error(error);process.exitCode=1;}
finally{if(browser)await browser.close();if(run)await run.stop();if(touchedLegacy){const file=path.join(root,'apps/desktop/.desktop-state.json');if(originalLegacy)await writeFile(file,originalLegacy);else await unlink(file).catch(()=>{});}if(evidence)await writeFile(path.join(evidence,'wp03-acceptance.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({passed:result.passed,checkpoints:result.checkpoints.length,evidence}));}
