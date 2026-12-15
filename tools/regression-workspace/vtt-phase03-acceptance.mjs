import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { privateFlacCodec } from '../../services/audio/src/dictation-codec.ts';
import { measureVadFixtures } from './vtt-vad-fixtures.mjs';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,unlink,readdir} from 'node:fs/promises';
import path from 'node:path';
import {prepareRun,startRun} from './regression-run-controller.mjs';
import {fileURLToPath} from 'node:url';
// Caller owns CASE acceptance; controller owns isolated RUN provenance. No downloads occur here.
const args=process.argv.slice(2);
const option=(key)=>args.includes(key)?args[args.indexOf(key)+1]:undefined;
for(const key of ['--workspace','--playwright-root','--model-root','--audio-fixture']) if(!option(key)) throw new Error(`Required ${key}`);
const root=fileURLToPath(new URL('../../',import.meta.url)),workspaceRoot=path.resolve(option('--workspace'));
const modelRoot=path.resolve(option('--model-root')), audioFixture=path.resolve(option('--audio-fixture'));
const scenario=option('--scenario') || 'segments';
const retentionPolicy=option('--retention-policy') || 'manual-deletion', ramOnly=retentionPolicy==='ram-only';
assert.ok(['ram-only','manual-deletion'].includes(retentionPolicy));
const quick=args.includes('--stop-after-segments');
const caseIds=[ramOnly?'WP05-RAM-ONLY':'WP05-RETAINED-AUDIO',scenario==='rollover'?'WP05-CONTINUOUS-ROLLOVER':'WP05-SILENCE-SEGMENTS'];
if(!['segments','rollover'].includes(scenario)) throw new Error('Scenario must be segments or rollover');
const runtimeRoot=option('--runtime-root') ? path.resolve(option('--runtime-root')) : null;
if(args.includes('--install-runtime') && !runtimeRoot) throw new Error('--install-runtime requires an isolated --runtime-root');
if(runtimeRoot) { process.env.ABE_DICTATION_RUNTIME_ROOT=runtimeRoot; delete process.env.ABE_DICTATION_PYTHON; }

const {chromium}=createRequire(path.join(path.resolve(option('--playwright-root')),'package.json'))('playwright');
const settingsPath=path.join(root,'apps/desktop/.desktop-state.json');
const original=await readFile(settingsPath).catch(e=>{if(e.code==='ENOENT')return null;throw e});
let run,browser,page,prepared,evidence,observer;const result={checkpoints:[],errors:[],runtimeRoot,retentionPolicy,quick};
async function instrument(context) {
 await context.route('**/app.js',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace("  wireEvents();", "  wireEvents(); window.__VTT_WIRED__ = true;")+'\nwindow.__VTT_READ__=()=>structuredClone({id:state.activeProjectId,path:state.projectFilePath,storage:state.projectFileStorageMode,scene:state.selectedSceneId,speech:state.workspace?.speech,pane:state.activePane,subpanel:state.narrationSubpanel,view:state.dictationView,text:getSelectedScene()?.editorText});'});});
}
try {
 prepared=await prepareRun({workspaceRoot,worktree:root,caseId:`vtt-wp05-${retentionPolicy}-${scenario}`,allowDirty:args.includes('--allow-dirty'),expectedRegressionInvariant:`Application VAD, real local recognition, ${retentionPolicy} completion, native text durability and bounded queues; fake microphone only.`});
 evidence=path.join(prepared.manifest.evidenceRoot,'manual-test-results');
 const fixture=await makeFixture(audioFixture,scenario,evidence); result.fixture=fixture;
 await writeFile(settingsPath,JSON.stringify({executionMode:'local-only',modelRoot,projectRoot:prepared.manifest.allocatedProjectLocations.locationA,lastProjectFilePath:'',lastProjectFilePathExplicit:false}));
 // Runtime installation is opt-in and confined to the caller's isolated runtime root.
 run=await startRun(prepared.manifestPath,{mode:'vtt-browser-acceptance'});
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${fixture.path}`]});
 const audioFrames=new Map();
 const context=await browser.newContext({viewport:{width:1450,height:1100},permissions:['microphone','clipboard-read','clipboard-write']});
 context.on('request',request=>{if(request.url().endsWith('/api/dictation/audio')) {const body=request.postDataJSON(); if(!audioFrames.has(body.sessionId))audioFrames.set(body.sessionId,new Map());audioFrames.get(body.sessionId).set(body.sequence,Buffer.from(body.pcm16Base64,'base64'));}});
 await instrument(context);
 page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>{result.errors.push(e.message);console.log('BROWSER ERROR',e.message)});
 await page.goto(run.launchUrl);await page.waitForFunction(()=>window.__VTT_WIRED__);await page.waitForFunction(()=>typeof window.__VTT_READ__==='function');
 const token=await page.locator('meta[name="abe-speech-session"]').getAttribute('content');
 assert.equal((await fetch(`${run.baseUrl}/api/dictation/models`,{method:'POST'})).status,403);
 assert.equal((await fetch(`${run.baseUrl}/api/dictation/models`,{method:'POST',headers:{'X-ABE-Speech-Session':token,Origin:'https://untrusted.invalid'}})).status,403);
 result.checkpoints.push('Unauthenticated and foreign-origin speech operations rejected');await page.waitForTimeout(900);
 await page.getByRole('button',{name:'File',exact:true}).click();await page.getByRole('button',{name:'New Project...',exact:true}).click();
 await page.locator('[data-project-package-field="projectName"]').fill('Dictation Acceptance');await page.locator('[data-project-package-field="folderName"]').fill('Dictation Acceptance');
 await page.getByRole('button',{name:'Create Project',exact:true}).click();
 const discard=page.getByRole('button',{name:'Discard Changes and Create Project',exact:true});
 await Promise.race([discard.waitFor(),page.waitForFunction(()=>window.__VTT_READ__().path.endsWith('Dictation Acceptance'))]).catch(()=>{});
 if(await discard.isVisible())await discard.click();
 await page.waitForFunction(()=>window.__VTT_READ__().path.endsWith('Dictation Acceptance'));
 result.project=(await page.evaluate(()=>window.__VTT_READ__())).path;
 await page.locator('[data-action="select-pane"][data-pane-id="narration"]').click();
 await page.waitForFunction(()=>window.__VTT_READ__().pane==='narration');
 await page.locator('[data-action="dictation-stt"]').click();
 await page.locator('[data-dictation-transport]').waitFor();
 await page.locator('.dictation-tabs [data-action="dictation-setup"]').waitFor();
 assert.equal(await page.locator('textarea[data-edit-field="editor-text"]').isEditable(),false);
 assert.equal(await page.locator('[data-action="dictation-finish"]').count(),0);
 const wizardText=(await page.evaluate(()=>window.__VTT_READ__())).text;
 await page.keyboard.press('Control+z');
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).text,wizardText);
 // This recording CASE deliberately pins all sections; the dedicated WP03 CASE verifies default collapse.
 for(const id of ['microphone','live-model','refinement','recording','runtime','recovery']){await page.locator(`[data-dictation-sidebar] [data-action="dictation-section-pin"][data-section-id="${id}"]`).click();await page.waitForFunction(id=>window.__VTT_READ__().view.settings?.pinnedSections?.includes(id)&&!window.__VTT_READ__().view.settingBusy,id);}
 if(runtimeRoot) {
   await page.locator('[data-dictation-sidebar] [data-action="dictation-dependencies"]').first().click();
   await page.waitForFunction(()=>window.__VTT_READ__().view.dependencyPlan?.artifacts?.length>1);
   assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,false);
   await page.screenshot({path:path.join(evidence,'runtime-consent.png'),fullPage:true,animations:'disabled'});
   if(args.includes('--install-runtime')) {
     await page.locator('[data-dictation-sidebar] [data-action="dictation-runtime-install"]').click();
     await page.waitForFunction(()=>['installed','failed','cancelled'].includes(window.__VTT_READ__().view.runtimeInstall?.state),null,{timeout:180000});
     const runtimeJob=(await page.evaluate(()=>window.__VTT_READ__())).view.runtimeInstall;
     assert.equal(runtimeJob.state,'installed',runtimeJob.message);
     result.checkpoints.push('Explicit runtime consent downloaded and verified the private distribution; no microphone activation');
   } else await page.locator('[data-dictation-sidebar] [data-action="dictation-runtime-dismiss"]').click();
 }
 await page.waitForFunction(()=>window.__VTT_READ__().view.runtime?.ready===true);
 // First-use setup uses only explicit fake-microphone actions; never touches physical inputs.
 await page.locator('[data-action="dictation-authorize"]').first().click();
 await page.locator('[data-action="dictation-test"]').first().click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.testing && window.__VTT_READ__().view.active);
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings?.microphoneValidation && !window.__VTT_READ__().view.testing);
 await page.waitForFunction(()=>!window.__VTT_READ__().view.active);
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).speech?.sessions?.length || 0,0);
 await page.locator('[data-action="dictation-refresh"]').first().click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings?.setupStage===2);
 await page.reload();await page.waitForFunction(()=>window.__VTT_WIRED__);await page.waitForFunction(()=>window.__VTT_READ__?.().path?.endsWith('Dictation Acceptance'));
 await page.locator('[data-action="select-pane"][data-pane-id="narration"]').click();
 await page.waitForFunction(()=>window.__VTT_READ__().pane==='narration');
 await page.locator('[data-action="dictation-stt"]').click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings?.setupStage===2);
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,false);
 result.checkpoints.push('Incomplete onboarding resumes stage 2 after reload without capture');
 await page.locator('[data-action="dictation-select"][data-role="live"]').first().click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.readiness?.modelReady);
 await page.locator('[data-action="dictation-defer-refinement"]').first().click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings?.setupStage===3);
 await page.screenshot({path:path.join(evidence,"native-wizard-ready.png"),fullPage:true,animations:'disabled'});
 await page.locator('[data-action="dictation-finish"]').first().click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings?.setupComplete);
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,false);
 result.checkpoints.push('Explicit permission refresh, no-output input test, three-stage setup and Finish Setup without recording');
 await page.locator('[data-dictation-input="retentionPolicy"]').selectOption(retentionPolicy);
 await page.waitForFunction(policy=>window.__VTT_READ__().view.settings?.retentionPolicy===policy&&!window.__VTT_READ__().view.settingBusy,retentionPolicy);
 await page.getByRole('button',{name:'Project',exact:true}).click();
 await page.locator('[data-action="open-keyboard-shortcut-settings"]').click();
 const selectedInput = await page.evaluate(()=>window.__VTT_READ__().view.devices[0].deviceId);
 await page.locator('[data-dictation-settings="user"] [data-dictation-input="deviceId"]').selectOption(selectedInput);
 await page.waitForFunction(id=>window.__VTT_READ__().view.deviceId===id,selectedInput);
 assert.equal(await page.locator('[data-dictation-sidebar] [data-dictation-input="deviceId"]').inputValue(),selectedInput);
 assert.equal(await page.locator('[data-dictation-settings="user"] [data-dictation-input="retentionPolicy"]').inputValue(),retentionPolicy);
 await page.locator('[data-action="close-keyboard-shortcut-settings-window"]').click();
 // Selecting a different input now requires fresh device-specific evidence.
 await page.locator('[data-dictation-sidebar] [data-action="dictation-test"]').click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings?.microphoneValidation&&!window.__VTT_READ__().view.testing);
 await page.locator('[data-action="dictation-finish"]').first().click();

 // Shared silence setting persists through the normal RHS and User Settings paths.
 await page.locator('[data-dictation-sidebar] [data-dictation-input="silenceSeconds"]').fill('7');
 await page.locator('[data-dictation-sidebar] [data-dictation-input="silenceSeconds"]').press('Tab');
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings.silenceSeconds===7);
 await page.getByRole('button',{name:'Project',exact:true}).click();await page.locator('[data-action="open-keyboard-shortcut-settings"]').click();
 assert.equal(await page.locator('[data-dictation-settings="user"] [data-dictation-input="silenceSeconds"]').inputValue(),'7');
 await page.locator('[data-action="close-keyboard-shortcut-settings-window"]').click();
 await page.locator('[data-dictation-sidebar] [data-dictation-input="silenceSeconds"]').fill('5');await page.locator('[data-dictation-sidebar] [data-dictation-input="silenceSeconds"]').press('Tab');
 await page.waitForFunction(()=>window.__VTT_READ__().view.settings.silenceSeconds===5);
 result.checkpoints.push('Both settings surfaces share the persisted configurable silence timeout');
 const editor=page.locator('textarea[data-edit-field="editor-text"]');
 const initialText='John opened the door. The corridor was empty.';
 await editor.click();await page.keyboard.press('Control+A');await page.keyboard.type(initialText);
 await page.keyboard.press('Control+Home');for(let i=0;i<'John opened the door.'.length;i++)await page.keyboard.press('ArrowRight');
 await page.screenshot({path:path.join(evidence,'phase03-ready-before.png'),fullPage:true});
 const cdp=await context.newCDPSession(page);await cdp.send('Performance.enable');
 const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const initialMetrics=await metrics();
 if(ramOnly) assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.runtime.recordingReady,false,'RAM-only arms with encoder readiness unavailable');
 result.armedWallTime=Date.now(); await page.locator('[data-action="dictation-record"]').click();
 await page.waitForFunction(()=>window.__VTT_READ__().view.active);
 await page.waitForFunction(()=>window.__VTT_READ__().view.recording,null,{timeout:30000});
 await page.waitForFunction(text=>window.__VTT_READ__().text!==text,initialText,{timeout:45000});
 result.firstCanonicalWallMs=Date.now()-result.armedWallTime;
 await page.screenshot({path:path.join(evidence,'phase03-progressive-recording.png'),fullPage:true});
 result.checkpoints.push('Application VAD started real model inference and native middle insertion');
 const lockResponse=await fetch(`${run.baseUrl}/api/dictation/settings`,{method:'POST',headers:{'Content-Type':'application/json','X-ABE-Speech-Session':token},body:JSON.stringify({retentionPolicy:ramOnly?'manual-deletion':'ram-only'})});assert.equal(lockResponse.status,400);
 // Opening the developer menu and observer must not invoke the shell's stop-before-navigation path.
 await page.locator('[data-action="toggle-developer-options-menu"]').click();
 const popup=context.waitForEvent('page');await page.locator('[data-action="open-vtt-workbench"]').click();observer=await popup;await observer.waitForLoadState();
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,true);
 await observer.locator('#telemetry').waitFor();
 // Validate import compatibility while the CASE is still running; never fabricate a passing verdict.
 await observer.locator('#evidence').setInputFiles({name:'wp05-running.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,runId:prepared.manifest.runId,cases:caseIds.map(id=>({id,status:'Running',observed:'CASE still executing'}))}))});
 await observer.waitForFunction(()=>document.querySelector('#evidence-identity').textContent.startsWith('Imported local caller evidence'));
 assert.match(await observer.locator('#cases').textContent(),/WP05-.*Running/);
 result.checkpoints.push('Workbench imports retention-specific CASEs without claiming audio playback for text-only results');
 if(scenario==='rollover') {
   // Headless/background fake-device delivery is not guaranteed to advance at wall-clock rate.
   // The production cap remains sample-addressed; this bounded allowance changes only the CASE wait.
   const deadline=Date.now()+480000;
   while(!(await page.evaluate(()=>window.__VTT_READ__().view.capture?.router?.completed.length>=1))){
     const capture=await page.evaluate(()=>window.__VTT_READ__().view.capture);assert.equal(capture.error,'');assert.ok(Date.now()<deadline,'Rollover did not complete within the bounded wall-time allowance');
     console.log(`Rollover: ${(capture.lifecycle.lastSample/16000).toFixed(1)} captured s; ${((capture.lifecycle.now-capture.lifecycle.armedAt)/1000).toFixed(1)} wall s; queue ${capture.router.queuedBytes} bytes`);await page.waitForTimeout(15000);
   }
   await page.waitForFunction(()=>window.__VTT_READ__().view.capture?.lifecycle.lastSample>242*16000,null,{timeout:120000});
   await page.locator('[data-dictation-transport] [data-action="dictation-stop"]').click();
 } else {
   await page.waitForFunction(()=>window.__VTT_READ__().view.capture?.router?.completed.length===2,null,{timeout:80000});
   const stateAfter=await page.evaluate(()=>window.__VTT_READ__());
   assert.equal(stateAfter.view.armed,true);assert.equal(stateAfter.view.recording,false);
   if(!ramOnly) assert.match(stateAfter.speech.sessions[1].events.map(e=>e.text).join(' '),/ever/i);
   result.checkpoints.push('Exactly two completed segments across 20 s source pause');
 }
 await page.waitForFunction(()=>window.__VTT_READ__().view.capture?.router?.completed.length===2,null,{timeout:45000});
 if(!ramOnly) {
 await observer.locator('#refresh').click();await observer.locator('#library button').first().click();
 await observer.waitForFunction(()=>document.querySelector('#asset').textContent.startsWith('SHA-256 verified'));
 await observer.waitForFunction(()=>document.querySelector('#analysis').textContent.includes('result bytes'));
 await observer.waitForFunction(()=>document.querySelector('#trace').textContent.startsWith('Original production metadata'));
 await observer.locator('#player').evaluate(a=>a.play());await observer.waitForFunction(()=>document.querySelector('#player').currentTime>.2);
 await observer.locator('#player').evaluate(a=>a.pause());
 const paused=await observer.locator('#player').evaluate(a=>a.currentTime);await observer.waitForTimeout(250);assert.equal(await observer.locator('#player').evaluate(a=>a.currentTime),paused);
 await observer.locator('#player').evaluate(a=>{a.currentTime=1;});await observer.waitForFunction(()=>Math.abs(document.querySelector('#player').currentTime-1)<.05);
 await observer.screenshot({path:path.join(evidence,'vtt-workbench-recording.png'),fullPage:true});
 result.checkpoints.push('Workbench verified persisted bytes, decoded sample count, waveform/FFT worker, playback, pause and seek');
 } else {
   await observer.waitForFunction(()=>document.querySelector('#library').textContent.includes('no audio asset expected'));
   await observer.screenshot({path:path.join(evidence,'vtt-workbench-text-only.png'),fullPage:true});
   result.checkpoints.push('Workbench distinguishes text-only completion without reporting missing audio');
 }
 if(quick && scenario==='segments') { await page.locator('[data-dictation-transport] [data-action="dictation-stop"]').click(); }
 if(scenario==='segments' && !quick) {
   const cdp=await context.newCDPSession(page);await cdp.send('Performance.enable');
   const metric=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
   const a=await metric(); await page.waitForTimeout(10000); const b=await metric();
   result.observerOpenIdle={seconds:b.Timestamp-a.Timestamp,rendererTaskSeconds:b.TaskDuration-a.TaskDuration,jsHeapUsedStart:a.JSHeapUsedSize,jsHeapUsedEnd:b.JSHeapUsedSize};
   await observer.close();observer=null;
   assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,true);
   const c=await metric();await page.waitForTimeout(10000);const d=await metric();
   result.observerClosedIdle={seconds:d.Timestamp-c.Timestamp,rendererTaskSeconds:d.TaskDuration-c.TaskDuration,jsHeapUsedStart:c.JSHeapUsedSize,jsHeapUsedEnd:d.JSHeapUsedSize};
   result.checkpoints.push('Observer close leaves production listening active; idle renderer measurements recorded without an invented performance verdict');
   // Real elapsed deadline, not a fake clock. Keep polling summaries bounded while the physical API remains armed.
   while(true){const sample=await page.evaluate(()=>window.__VTT_READ__().view.capture);result.lastObserved=sample;
     if(!sample.lifecycle.armed)break;
     if(sample.lifecycle.inactivityMs>=299000 && !result.at299){assert.equal(sample.resources.contextState,'running');assert.ok(sample.resources.tracks.some(t=>t.readyState==='live'));result.at299=sample;}
     if(sample.lifecycle.inactivityMs>305000)throw new Error('Microphone failed to release at 300 seconds');
     console.log(`Listening: ${(sample.lifecycle.inactivityMs/1000).toFixed(1)} s since last speech; ring ${sample.lifecycle.ring.bytes} bytes, queue ${sample.router.queuedBytes} bytes`);
     await page.waitForTimeout(sample.lifecycle.inactivityMs>297000?100:15000);
   }
   await page.waitForFunction(()=>window.__VTT_READ__().view.capture.resources.contextState==='closed');
   assert.ok(result.at299,'Must observe still-live capture at 299 seconds');
   result.after300=await page.evaluate(()=>window.__VTT_READ__().view.capture);
   assert.ok(result.after300.resources.tracks.every(t=>t.readyState==='ended'));assert.equal(result.after300.resources.workletPortClosed,true);assert.equal(result.after300.resources.graphDisconnected,true);
   assert.equal(result.after300.lifecycle.events.at(-1).reason,'speech-inactivity-300s');
   await page.waitForTimeout(1000);assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,false);
   result.checkpoints.push('Real elapsed 299/300 s Chrome fake-device tracks/context/port release, no rearm, bounded ring, no idle files');
 }
 await page.waitForFunction(()=>!window.__VTT_READ__().view.busy);
 const done=await page.evaluate(()=>window.__VTT_READ__());result.capture=done.view.capture;
 result.totalWallMs=Date.now()-result.armedWallTime;
 assert.equal(done.speech?.sessions?.length || 0,ramOnly?0:2);assert.ok(done.text.startsWith('John opened the door.'));assert.ok(done.text.endsWith(' The corridor was empty.'));
 result.diskFiles=(await readdir(path.join(result.project,'assets','audio')).catch(e=>{if(e.code==='ENOENT')return [];throw e;}));assert.equal(result.diskFiles.length,ramOnly?0:2,'RAM-only creates no audio files; retained mode has no extra idle files');
 const segments=done.view.capture.router.completed;assert.equal(segments.length,2);
 for(const segment of segments) {
   assert.equal(segment.kind,ramOnly?'text-only':'retained-audio');
   assert.equal(segment.resources.recordingPublicationCalls,ramOnly?0:1);
   assert.equal(segment.resources.encodingCalls,ramOnly?0:1);
   assert.equal(segment.resources.verificationCalls,ramOnly?0:1);
   assert.equal(segment.resources.retainedPcmHighWaterBytes,ramOnly?0:segment.sampleCount*2);
 }
 assert.ok(done.view.capture.router.highWaterSamples<=done.view.capture.router.maxQueuedSamples+320);
 result.checkpoints.push('Exact codec/PCM counters match retention; transport remains bounded');
 if(scenario==='rollover'){assert.equal(segments[0].reason,'sample-cap-rollover');assert.equal(segments[0].endSample,segments[1].startSample);assert.equal(segments[0].sampleCount,230*16000);}
 else {assert.ok(segments[1].startSample>segments[0].endSample);assert.equal(segments[1].preRollSamples,8000);}
 const active=JSON.parse(await readFile(path.join(runtimeRoot,'active.json'),'utf8'));
 const codec=privateFlacCodec(path.join(runtimeRoot,active.generation,'payload','python.exe'));
 result.assets=[];
 for(const record of done.speech?.sessions || []){const file=await readFile(path.join(result.project,record.recording.projectRelativePath));const frames=audioFrames.get(record.id);const pcm=Buffer.concat([...frames.entries()].sort((a,b)=>a[0]-b[0]).map(([,b])=>b));
   assert.equal(pcm.length,record.sampleCount*2);await codec.verify(file,pcm);assert.equal(createHash('sha256').update(file).digest('hex'),record.recording.sha256);
   result.assets.push({id:record.id,samples:record.sampleCount,bytes:file.length,sha256:record.recording.sha256,pcmSha256:createHash('sha256').update(pcm).digest('hex')});}
 result.checkpoints.push(ramOnly?'No application-managed audio files, recording PCM, encoding or verification calls':'Every saved FLAC decoded exactly equals ordered acknowledged PCM; protected registration hashes match');
 await editor.click();await page.keyboard.press('Control+z');await page.waitForFunction(text=>window.__VTT_READ__().text!==text,done.text);await page.keyboard.press('Control+y');await page.waitForFunction(text=>window.__VTT_READ__().text===text,done.text);
 const finalMetrics=await metrics();result.rendererResources={scope:'Main editor renderer CDP; excludes Python/host and observer',wallSeconds:finalMetrics.Timestamp-initialMetrics.Timestamp,cpuTaskSeconds:finalMetrics.TaskDuration-initialMetrics.TaskDuration,heapStartBytes:initialMetrics.JSHeapUsedSize,heapEndBytes:finalMetrics.JSHeapUsedSize};
 await page.reload();await page.waitForFunction(()=>window.__VTT_WIRED__);await page.waitForFunction(()=>window.__VTT_READ__().path.endsWith('Dictation Acceptance'));
 await page.waitForFunction(policy=>window.__VTT_READ__().view.settings?.retentionPolicy===policy,retentionPolicy);assert.equal((await page.evaluate(()=>window.__VTT_READ__())).text,done.text);
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).view.active,false);
 await page.screenshot({path:path.join(evidence,'phase03-off-after.png'),fullPage:true});
 result.checkpoints.push('Native undo/redo and saved project reload preserve manuscript and retention preference without rearming');
 await page.getByRole('button',{name:'File',exact:true}).click();await page.getByRole('button',{name:'Save As...',exact:true}).click();
 await page.locator('[data-project-package-field="folderName"]').fill('WP05 Copy');
 await page.getByRole('button',{name:'Save As',exact:true}).click();
 await page.waitForFunction(()=>window.__VTT_READ__().path.endsWith('WP05 Copy'));
 result.originalProject=result.project;result.project=(await page.evaluate(()=>window.__VTT_READ__())).path;
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).text,done.text);
 const copiedAudio=await readdir(path.join(result.project,'assets','audio')).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
 assert.equal(copiedAudio.length,ramOnly?0:2);
 for(const record of done.speech?.sessions || []) assert.deepEqual(await readFile(path.join(result.project,record.recording.projectRelativePath)),await readFile(path.join(result.originalProject,record.recording.projectRelativePath)));
 result.checkpoints.push('Save As preserves manuscript and materializes retained assets; RAM-only copy has no audio files');
 // Cold restart uses a fresh attributed RUN and the same disposable settings/browser state.
 const firstManifest=prepared.manifestPath, coldStorage=await context.storageState(), port=new URL(run.baseUrl).port;
 await browser.close();browser=null;await run.stop();run=null;
 prepared=await prepareRun({workspaceRoot,worktree:root,caseId:`vtt-wp05-${retentionPolicy}-cold`,allowDirty:args.includes('--allow-dirty'),expectedRegressionInvariant:'Cold host/browser restart preserves the shared retention policy and exact saved manuscript.'});
 result.runs=[firstManifest,prepared.manifestPath];
 run=await startRun(prepared.manifestPath,{mode:'vtt-wp05-cold',port:Number(port)});
 browser=await chromium.launch({channel:'chrome',headless:true});const cold=await browser.newContext({viewport:{width:1450,height:1100},storageState:coldStorage});await instrument(cold);
 page=await cold.newPage();await page.goto(run.launchUrl);await page.waitForFunction(()=>window.__VTT_WIRED__&&window.__VTT_READ__);
 await page.waitForFunction(p=>window.__VTT_READ__().path===p,result.project);
 await page.waitForFunction(policy=>window.__VTT_READ__().view.settings?.retentionPolicy===policy,retentionPolicy);
 assert.equal((await page.evaluate(()=>window.__VTT_READ__())).text,done.text);
 result.checkpoints.push('Cold host/browser restart preserves retention and exact saved manuscript');
 result.status='passed';
} catch(error){result.status='failed';result.failure=error.stack;console.log(error.stack);if(page){result.failureState=await page.evaluate(()=>window.__VTT_READ__?.()).catch(()=>null);await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{});}}
finally {
 await browser?.close();if(run)await run.stop();if(original)await writeFile(settingsPath,original);else await unlink(settingsPath).catch(()=>{});
 if(prepared){const manifest=JSON.parse(await readFile(prepared.manifestPath,'utf8'));result.provenance={manifest:prepared.manifestPath,sourceCommit:manifest.gitHeadSha,sourceIdentityUnchanged:manifest.sourceIdentityUnchanged,runStatus:manifest.runStatus};if(manifest.sourceIdentityUnchanged!==true){result.status='failed';result.failure ||= 'Source identity changed during RUN';}}
 if(result.runs) for(const file of result.runs) {const m=JSON.parse(await readFile(file,'utf8'));assert.equal(m.sourceIdentityUnchanged,true);assert.equal(m.runStatus,'completed');}
 if(evidence){await writeFile(path.join(evidence,'phase03-acceptance.json'),JSON.stringify(result,null,2));
 const ids=caseIds;
 await writeFile(path.join(evidence,'workbench-case-summary.json'),JSON.stringify({schemaVersion:1,runId:prepared.manifest.runId,sourceCommit:result.provenance?.sourceCommit,timestamp:new Date().toISOString(),inputMode:'Chrome deterministic fake microphone, real elapsed clock and pinned local Moonshine; physical device / OS sleep not tested',cases:ids.map(id=>({id,status:result.status==='passed'?'Pass':'Fail',preconditions:`Isolated RUN, ${scenario} fixture, local Moonshine`,expected:'Assertions in vtt-phase03-acceptance.mjs; fixture/device limits remain explicit',observed:result.failure || result.checkpoints.join('; '),evidence:path.join(evidence,'phase03-acceptance.json')}))},null,2));}
 console.log(JSON.stringify({status:result.status,failure:result.failure,evidence,manifest:prepared?.manifestPath,checkpoints:result.checkpoints}));
}
if(result.status!=='passed')process.exitCode=1;

async function makeFixture(input,scenario,evidence) {
 const wav=await readFile(input);assert.equal(wav.toString('ascii',0,4),'RIFF');let pcm,format;
 for(let offset=12;offset+8<=wav.length;){const size=wav.readUInt32LE(offset+4),tag=wav.toString('ascii',offset,offset+4);if(tag==='fmt ')format=wav.subarray(offset+8,offset+8+size);if(tag==='data')pcm=wav.subarray(offset+8,offset+8+size);offset+=8+size+(size%2);}
 assert.equal(format.readUInt16LE(0),1);assert.equal(format.readUInt16LE(2),1);assert.equal(format.readUInt32LE(4),16000);assert.equal(format.readUInt16LE(14),16);
 await writeFile(path.join(evidence,'vad-fixture-measurements.json'),JSON.stringify(await measureVadFixtures(pcm),null,2));
 // Generated fixtures are test inputs in RUN evidence, never retained production idle microphone audio.
 const content=scenario==='segments'?Buffer.concat([Buffer.alloc(32000),pcm,Buffer.alloc(20*32000),pcm,Buffer.alloc(330*32000)]):Buffer.concat([Buffer.alloc(32000),...Array.from({length:27},()=>pcm),Buffer.alloc(10*32000)]);
 const header=Buffer.alloc(44);header.write('RIFF');header.writeUInt32LE(content.length+36,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(16000,24);header.writeUInt32LE(32000,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(content.length,40);
 const output=Buffer.concat([header,content]),file=path.join(evidence,`${scenario}-input.wav`);await writeFile(file,output);
 return {path:file,sha256:createHash('sha256').update(output).digest('hex'),sourceSha256:createHash('sha256').update(wav).digest('hex'),sampleRate:16000,samples:content.length/2,sourceSamples:pcm.length/2,sourcePauseSeconds:scenario==='segments'?20:0};
}
