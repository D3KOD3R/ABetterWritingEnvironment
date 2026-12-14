import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareRun, startRun } from "./regression-run-controller.mjs";

// Deterministic editor integration CASE: native UI/history/persistence, controlled speech events.
// No microphone, model downloads or user project packages are involved.
const args = process.argv.slice(2), option = key => args[args.indexOf(key) + 1];
for (const key of ["--workspace", "--playwright-root"]) if (!args.includes(key)) throw new Error(`Required ${key}`);
let savedText, projectPath, coldSettings, coldStorage;
const root = fileURLToPath(new URL("../../", import.meta.url));
const { chromium } = createRequire(path.join(path.resolve(option("--playwright-root")), "package.json"))("playwright");
let stage='startup';
const watchdog=setTimeout(()=>{console.error('WP04 watchdog at '+stage);process.exit(1);},240000);watchdog.unref();
const result = { checkpoints: [], observations: [] }; let run, browser, page, prepared, evidence;
const legacySettings=path.join(root,'apps/desktop/.desktop-state.json');
let originalSettings, touchedLegacy=false;
async function settingsFor(manifest) {
 if(manifest.applicationDataRoot) return path.join(manifest.applicationDataRoot,'Settings','desktop-settings.json');
 // Older branch controller: opt-in only from a disposable linked worktree, preserving
 // its installation-local settings byte-for-byte. Never seed a user's main installation.
 if(!args.includes('--disposable-worktree')) throw new Error('This controller requires --disposable-worktree for isolated legacy settings.');
 if(!touchedLegacy){originalSettings=await readFile(legacySettings).catch(e=>{if(e.code==='ENOENT')return null;throw e;});touchedLegacy=true;}
 return legacySettings;
}
const seam = `
window.__WP04__ = { manuscript: dictationManuscript,
 read: () => structuredClone({text:getSelectedScene()?.editorText, path:state.projectFilePath, scene:state.selectedSceneId, project:state.workspace?.project?.id}),
 async synthetic() {
  const {startListeningSession}=await import('/services/audio/browser/listening-session.js');
  let live, input, time=0, sample=0, release, stops=0; const saved=[];
  const destination={projectId:state.workspace.project.id,sceneId:state.selectedSceneId,activeProjectRoot:state.projectFilePath,anchorId:0};
  dictationManuscript.begin({relocate:anchorId=>live.relocate({...destination,anchorId}),onError:error=>{window.__WP04_ERROR__=error.message;}});
  live=await startListeningSession({destination,now:()=>time,timers:{setInterval(){},clearInterval(){}},
   vadFactory:async()=>({classify:()=>({speech:true}),snapshot:()=>({}),dispose(){}}),
   captureFactory:async options=>{input=options;return {async stop(){stops++;},resources:()=>({tracks:[{readyState:stops?'ended':'live'}],contextState:stops?'closed':'running'})};},
   request:async(action,payload)=>{
    if(action==='arm')return {ownerId:'fixture',captureEpoch:'fixture'};
    if(action==='start')return {sessionId:payload.segmentId};
    if(action==='audio')return {events:[{sessionId:payload.sessionId,utteranceId:'one',status:'partial',text:'pending words that shift visible hit testing'}]};
    if(action==='stop') { if(payload.sessionId==='fixture:1')await new Promise(r=>{release=r;}); return {kind:'text-only',text:{id:payload.sessionId,events:[{sessionId:payload.sessionId,utteranceId:'one',status:'final',text:payload.sessionId==='fixture:1'?'OLD':'NEW'}]}}; }
    return {};
   },insert:(events,meta)=>dictationManuscript.apply(events,meta),save:async(record,meta)=>{await projectPersistenceService.saveDictationText(meta.destination,meta.destination.activeProjectRoot);saved.push(record.id);}
  });
  window.__WP04_LIVE__={feed(count){for(let i=0;i<count;i++){const start=sample;sample+=320;time+=20;input.onFrame({pcm:new Int16Array(320),startSample:start,endSample:sample,sourceStartSample:start,sourceEndSample:sample,sourceSampleRate:16000});}},snapshot:()=>live.snapshot(),release:()=>release?.(),ready:()=>!!release,async stop(){console.log('WP04 stopping');await live.stop();console.log('WP04 stopped');dictationManuscript.finish();return {stops,saved};}};
 },
 // Explicit editor-only fixture: onboarding itself is exercised by the WP-03 CASE.
 configured() { state.dictationView.settings = {...state.dictationView.settings,setupComplete:true}; state.dictationView.setupOpen=false; render(); }
};`;
async function instrument(context) {
 await context.route('**/app.js', async route => { const response = await route.fetch(); await route.fulfill({response,body:(await response.text()).replace('  wireEvents();','  wireEvents(); window.__WP04_WIRED__=true;') + seam}); });
}
try {
 prepared = await prepareRun({workspaceRoot:path.resolve(option('--workspace')), worktree:root, caseId:args.includes('--diagnose')?'vtt-wp04-diagnosis':'vtt-wp04-editor', allowDirty:args.includes('--allow-dirty'), expectedRegressionInvariant:'Visible provisional manuscript and anchor-bound delayed speech with native history, protected audio continuity and package reopen.'});
 evidence = path.join(prepared.manifest.evidenceRoot,'manual-test-results');
 const settingsPath = await settingsFor(prepared.manifest);
 await mkdir(path.dirname(settingsPath),{recursive:true});
 await writeFile(settingsPath,JSON.stringify({speech:{setupComplete:true,setupStage:3,liveModelId:'editor-fixture',microphoneValidation:{version:1,deviceId:'',channel:0},refinementPreference:'deferred'},executionMode:'local-only',projectRoot:prepared.manifest.allocatedProjectLocations.locationA,lastProjectFilePath:'',lastProjectFilePathExplicit:false}));
 run = await startRun(prepared.manifestPath,{mode:'vtt-wp04-editor'});
 browser = await chromium.launch({channel:'chrome',headless:true});
 const context = await browser.newContext({viewport:{width:1450,height:1100}}); await instrument(context);
 page = await context.newPage(); page.setDefaultTimeout(20000); page.on('console',msg=>{if(msg.text().startsWith('WP04'))console.log(msg.text());});
 await page.goto(run.launchUrl); await page.waitForFunction(()=>window.__WP04_WIRED__ && window.__WP04__);
 await page.getByRole('button',{name:'File',exact:true}).click(); await page.getByRole('button',{name:'New Project...',exact:true}).click();
 await page.locator('[data-project-package-field="projectName"]').fill('WP04 Disposable'); await page.locator('[data-project-package-field="folderName"]').fill('WP04 Disposable');
 await page.getByRole('button',{name:'Create Project',exact:true}).click();
 const discard=page.getByRole('button',{name:'Discard Changes and Create Project',exact:true});
 await Promise.race([discard.waitFor(),page.waitForFunction(()=>window.__WP04__.read().path.endsWith('WP04 Disposable'))]);
 if(await discard.isVisible()) await discard.click();
 await page.waitForFunction(()=>window.__WP04__.read().path.endsWith('WP04 Disposable'));
 await page.evaluate(()=>window.__WP04__.configured());
 const editor=page.locator('textarea[data-edit-field="editor-text"]');
 await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.type('Existing manuscript remains visible.');
 await page.waitForFunction(()=>window.__WP04__.read().text==='Existing manuscript remains visible.');
 await editor.click(); await page.keyboard.press('Control+Home'); for(let i=0;i<9;i++) await page.keyboard.press('ArrowRight');
 await page.evaluate(()=>{window.__WP04__.manuscript.begin();window.__WP04__.manuscript.apply([{utteranceId:'diagnosis',status:'partial',text:'provisional speech'}]);});
 const observed=await page.evaluate(()=>{const content=document.querySelector('.dictation-provisional-projection > div'),editor=document.querySelector('textarea[data-edit-field="editor-text"]');return {color:getComputedStyle(content).color,fill:getComputedStyle(content).webkitTextFillColor,opacity:getComputedStyle(editor).opacity,content:content.textContent,canonical:window.__WP04__.read().text};});
 result.observations.push(observed);
 await page.screenshot({path:path.join(evidence,'projection.png'),fullPage:true,animations:'disabled'});
 if(args.includes('--diagnose')) assert.equal(observed.color,'rgba(0, 0, 0, 0)');
 else { assert.notEqual(observed.color,'rgba(0, 0, 0, 0)'); assert.equal(observed.canonical,'Existing manuscript remains visible.'); }
 await page.evaluate(()=>window.__WP04__.manuscript.finish());
 result.checkpoints.push(args.includes('--diagnose')?'Reproduced transparent cloned text with hidden native manuscript':'Visible render-only provisional text');
 if (!args.includes('--diagnose') && !args.includes('--quick')) {
  // Use real authoring surfaces and formatting controls; partials are deterministic to
  // hold the formerly invisible state long enough for style, geometry and screenshot checks.
  for (const pane of ['manuscript','narration']) {
   if(pane==='narration') {
    // A fresh disposable package makes the plain-text case independent of author marks
    // created by the preceding surface's toolbar/history exercises.
    await page.getByRole('button',{name:'File',exact:true}).click();await page.getByRole('button',{name:'New Project...',exact:true}).click();
    await page.locator('[data-project-package-field="projectName"]').fill('WP04 Narration');await page.locator('[data-project-package-field="folderName"]').fill('WP04 Narration');
    await page.getByRole('button',{name:'Create Project',exact:true}).click();
    await Promise.race([discard.waitFor(),page.waitForFunction(()=>window.__WP04__.read().path.endsWith('WP04 Narration'))]);
    if(await discard.isVisible())await discard.click();await page.waitForFunction(()=>window.__WP04__.read().path.endsWith('WP04 Narration'));
    await editor.click();await page.keyboard.press('Control+A');
    const bold=page.locator('[data-action="toggle-inline-format"][data-inline-format="bold"]');
    if(await bold.getAttribute('aria-pressed')==='true')await bold.click();
    await editor.focus();await page.keyboard.type('Existing manuscript remains visible.');
   }
   await page.locator(`[data-action="select-pane"][data-pane-id="${pane}"]`).click();
   if(pane==='narration') await page.locator('[data-action="dictation-stt"]').click();
   await page.evaluate(()=>window.__WP04__.configured());
   for (const formatted of [false,true]) {
    await editor.click(); await page.keyboard.press('Control+Home');
    if(formatted) { for(let i=0;i<8;i++) await page.keyboard.press('Shift+ArrowRight'); await page.locator('[data-action="toggle-inline-format"][data-inline-format="bold"]').click(); }
    for(const theme of ['light','dark']) {
     await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
     await editor.click(); await page.keyboard.press('Control+Home'); for(let i=0;i<9;i++) await page.keyboard.press('ArrowRight');
     await page.evaluate(()=>window.__WP04__.manuscript.begin());
     const measurement=await page.evaluate(()=>{
      const m=window.__WP04__.manuscript, before=window.__WP04__.read().text;
      m.apply([{utteranceId:'matrix',status:'partial',text:'draft'}]);
      const content=document.querySelector('.dictation-provisional-projection > div'), start=performance.now();
      for(let i=0;i<100;i++) m.apply([{utteranceId:'matrix',status:'partial',text:'draft '+i}]);
      const firstRect=el=>{const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const r=document.createRange();r.setStart(w.nextNode(),0);r.setEnd(w.currentNode,1);return r.getBoundingClientRect().toJSON();};
      return {ms:performance.now()-start,same:content===document.querySelector('.dictation-provisional-projection > div'),color:getComputedStyle(content).color,underline:getComputedStyle(content.querySelector('.dictation-provisional-word')).textDecorationStyle,before,after:window.__WP04__.read().text,projected:firstRect(content),original:firstRect(document.querySelector('.editor-inline-format-layer__content')),bold:content.querySelectorAll('.editor-inline-format-bold').length};
     });
     assert.equal(measurement.same,true); assert.equal(measurement.before,measurement.after); assert.equal(measurement.underline,'dotted'); assert.notEqual(measurement.color,'rgba(0, 0, 0, 0)');
     assert.ok(Math.abs(measurement.projected.x-measurement.original.x)<1,JSON.stringify(measurement)); assert.ok(Math.abs(measurement.projected.y-measurement.original.y)<1,JSON.stringify(measurement));
     if(formatted) assert.ok(measurement.bold>0); else assert.equal(measurement.bold,0,'plain fixture must have no author marks');
     result.observations.push({pane,formatted,theme,...measurement});
     await page.screenshot({path:path.join(evidence,`${pane}-${formatted?'formatted':'plain'}-${theme}.png`),fullPage:true,animations:'disabled'});
     if(formatted) {
      await page.evaluate(()=>window.__WP04__.manuscript.apply([{utteranceId:'matrix',status:'final',text:'final'}]));
      await page.waitForFunction(()=>document.querySelector('.dictation-provisional-projection .editor-inline-format-bold')?.textContent.includes('Existing'));
      assert.ok((await page.locator('.dictation-provisional-projection .editor-inline-format-bold').allTextContents()).join('').includes('Existing'));
      const frames=await page.evaluate(async()=>{const checks=[];for(let i=0;i<3;i++){await new Promise(requestAnimationFrame);const c=document.querySelector('.dictation-provisional-projection > div');checks.push(!!c && c.textContent===window.__WP04__.read().text && getComputedStyle(c).color!=='rgba(0, 0, 0, 0)');}return checks;});
      assert.ok(frames.every(Boolean),'partial-to-final frames retain visible canonical glyphs');
     }
     await page.evaluate(()=>window.__WP04__.manuscript.finish());
     if(formatted) {await editor.focus();await page.keyboard.press('Control+z');await page.waitForFunction(()=>window.__WP04__.read().text==='Existing manuscript remains visible.');}
    }
    // Restore the original formatting so the next surface starts from the same fixture.
    if(formatted) { await editor.click();await page.keyboard.press('Control+Home');for(let i=0;i<8;i++)await page.keyboard.press('Shift+ArrowRight');await page.locator('[data-action="toggle-inline-format"][data-inline-format="bold"]').click(); }
   }
  }
  result.checkpoints.push('Both surfaces, light/dark, plain/formatted: visible aligned dotted projection; 100 partials reuse DOM and preserve canonical text');
 }
 if(!args.includes('--diagnose')) {
  // Hit test the visible projection, not the hidden textarea's obsolete wrapped glyphs.
  await page.locator('[data-action="select-pane"][data-pane-id="manuscript"]').click();
  await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.type('Left Tail');
  await page.keyboard.press('Control+Home');
  await page.evaluate(()=>window.__WP04__.synthetic());
  const clickOffset=async offset=>{
   const point=await page.evaluate(offset=>{
    const content=document.querySelector('.dictation-provisional-projection > div'),walker=document.createTreeWalker(content,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('.dictation-provisional-word')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
    let node,left=offset;while(node=walker.nextNode()){if(left<=node.length){const range=document.createRange();range.setStart(node,left);range.collapse(true);const rect=range.getBoundingClientRect();return {x:rect.x+.2,y:rect.y+rect.height/2};}left-=node.length;}throw new Error('missing offset');
   },offset);
   await page.mouse.click(point.x,point.y);
   assert.equal(await page.evaluate(()=>window.__WP04_ERROR__),undefined);
   return editor.evaluate(el=>el.selectionStart);
  };
  assert.equal(await clickOffset(4),4,'listening click');
  assert.equal(await clickOffset(0),0,'return to beginning');
  await page.evaluate(()=>window.__WP04_LIVE__.feed(16));
  await page.waitForFunction(()=>document.querySelector('.dictation-provisional-word')?.textContent.includes('pending'));
  assert.equal(await clickOffset(9),9,'click end of visible text after long provisional span');
  await page.waitForFunction(()=>window.__WP04_LIVE__.ready());
  assert.equal((await page.evaluate(()=>window.__WP04_LIVE__.snapshot())).resources.tracks[0].readyState,'live');
  assert.equal(await editor.getAttribute('readonly'),'');
  await page.keyboard.type('FORBIDDEN');assert.equal((await page.evaluate(()=>window.__WP04__.read())).text,'Left Tail');
  await page.evaluate(()=>window.__WP04_LIVE__.feed(16));
  assert.equal(await clickOffset(5),5,'relocate while earlier finalization is pending');
  assert.equal(await clickOffset(9),9,'repeat later relocation without empty audio segments');
  await page.evaluate(()=>window.__WP04_LIVE__.release());
  await page.waitForFunction(()=>window.__WP04__.read().text==='OLD Left Tail NEW');
  assert.equal(await editor.evaluate(el=>el.selectionStart),17,'active end anchor rebases after both delayed insertions');
  await page.screenshot({path:path.join(evidence,'relocated-final.png'),fullPage:true,animations:'disabled'});
  const ended=await page.evaluate(()=>window.__WP04_LIVE__.stop());assert.equal(ended.stops,1);assert.equal(ended.saved.length,2);
  // Browser undo chronology includes ordinary typing and both speech commits, without partials.
  await editor.focus();await page.keyboard.press('Control+z');await page.waitForFunction(()=>window.__WP04__.read().text==='OLD Left Tail');
  await page.keyboard.press('Control+z');await page.waitForFunction(()=>window.__WP04__.read().text==='Left Tail');
  stage='redo'; console.log('WP04 redo');await page.keyboard.press('Control+y');await page.keyboard.press('Control+y');await page.waitForFunction(()=>window.__WP04__.read().text==='OLD Left Tail NEW');
  result.checkpoints.push('Single clicks during listening/speech/pending finalization, projected hit testing, delayed anchored finals, one owner, blocked typing and native undo/redo chronology');
  // A long scene retains the same projection DOM during repeated hypotheses and scroll.
  stage='long insertion';console.log('WP04 long insertion');
  const longText=Array.from({length:Number(args.includes('--long-lines')?option('--long-lines'):120)},(_,i)=>`Paragraph ${i}: ${"existing prose with wrapping and indentation. ".repeat(6)}\n`).join('');
  await editor.click();await page.keyboard.press('Control+A');console.log('WP04 paste long');await page.keyboard.insertText(longText);console.log('WP04 end long');await page.keyboard.press('Control+End');
  stage='long begin';console.log('WP04 long begin');await page.evaluate(()=>window.__WP04__.manuscript.begin());
  stage='long projection';console.log('WP04 long projection');
  const longObservation=await page.evaluate(()=>{
   const m=window.__WP04__.manuscript,content=document.querySelector('.dictation-provisional-projection > div');
   m.apply([{utteranceId:'long',status:'partial',text:'pending'}]);const projected=document.querySelector('.dictation-provisional-projection > div');const start=performance.now();
   for(let i=0;i<100;i++)m.apply([{utteranceId:'long',status:'partial',text:'pending revision '+i+' '+('additional provisional words '.repeat(40))}]);
   const frame=document.querySelector('.scene-editor-codeframe');frame.scrollTop=frame.scrollHeight;
   return {characters:window.__WP04__.read().text.length,ms:performance.now()-start,same:projected===document.querySelector('.dictation-provisional-projection > div'),scrollTop:frame.scrollTop};
  });
  assert.equal(longObservation.same,true);result.observations.push({long:longObservation});
  await page.waitForTimeout(200);
  await page.evaluate(()=>{const frame=document.querySelector('.scene-editor-codeframe');frame.style.scrollBehavior='auto';frame.scrollTop=frame.scrollHeight;});
  const extent=await page.evaluate(()=>{const span=document.querySelector('.dictation-provisional-word').getBoundingClientRect(),body=document.querySelector('.editor-document-body').getBoundingClientRect();return {bottom:span.bottom,bodyBottom:body.bottom};});
  assert.ok(extent.bottom<=extent.bodyBottom,'wrapped provisional lines must remain inside scrollable manuscript extent');
  stage='long screenshot';console.log('WP04 long screenshot');
  await page.screenshot({path:path.join(evidence,'long-scene.png'),fullPage:true,animations:'disabled'});
  const scrollBefore=await page.evaluate(()=>{const frame=document.querySelector('.scene-editor-codeframe');frame.style.scrollBehavior='auto';frame.scrollTop=Math.floor(frame.scrollHeight/2);return frame.scrollTop;});
  await page.evaluate(()=>window.__WP04__.manuscript.apply([{utteranceId:'long',status:'final',text:'FINAL LONG'}]));
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await page.locator('.scene-editor-codeframe').evaluate(el=>el.scrollTop),scrollBefore,'final insertion preserves the visible viewport');
  await page.evaluate(()=>window.__WP04__.manuscript.finish());
  savedText=(await page.evaluate(()=>window.__WP04__.read())).text;
  assert.equal(savedText,longText+'FINAL LONG');
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1800);
  projectPath=(await page.evaluate(()=>window.__WP04__.read())).path;
  coldSettings=await readFile(settingsPath,'utf8');coldStorage=await context.storageState();
  result.checkpoints.push('Long scene repeated partial reuse and final-only canonical insertion; Save requested');
  await browser.close();browser=null;await run.stop();run=null;
  const firstManifest=prepared.manifestPath;
  prepared=await prepareRun({workspaceRoot:path.resolve(option('--workspace')),worktree:root,caseId:'vtt-wp04-cold-reopen',allowDirty:args.includes('--allow-dirty'),expectedRegressionInvariant:'Saved WP04 disposable package retains exact final manuscript after host/browser restart.'});
  const nextSettings=await settingsFor(prepared.manifest);await mkdir(path.dirname(nextSettings),{recursive:true});await writeFile(nextSettings,coldSettings);
  run=await startRun(prepared.manifestPath,{mode:'vtt-wp04-cold-reopen'});browser=await chromium.launch({channel:'chrome',headless:true});const cold=await browser.newContext({viewport:{width:1450,height:1100},storageState:coldStorage});await instrument(cold);
  page=await cold.newPage();await page.goto(run.launchUrl);await page.waitForFunction(()=>window.__WP04_WIRED__&&window.__WP04__);await page.waitForFunction(p=>window.__WP04__.read().path===p,projectPath);
  assert.equal((await page.evaluate(()=>window.__WP04__.read())).text,savedText);
  result.runs=[firstManifest,prepared.manifestPath];result.checkpoints.push('Cold host/browser restart retained exact final manuscript in disposable package');
 }
 result.status='passed';
} catch(error) { result.status='failed'; result.failure=error.stack; if(page) result.failureState=await page.evaluate(()=>({state:window.__WP04__?.read(),live:window.__WP04_LIVE__?.snapshot(),error:window.__WP04_ERROR__})).catch(()=>null); if(page&&evidence) await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{}); }
finally { clearTimeout(watchdog); await browser?.close(); if(run) await run.stop(); if(touchedLegacy){if(originalSettings===null)await unlink(legacySettings).catch(e=>{if(e.code!=='ENOENT')throw e;});else await writeFile(legacySettings,originalSettings);} if(result.runs)result.provenance=await Promise.all(result.runs.map(async file=>{const m=JSON.parse(await readFile(file,'utf8'));return {manifest:file,status:m.runStatus,unchanged:m.sourceIdentityUnchanged,head:m.gitHeadSha};})); if(evidence) await writeFile(path.join(evidence,'wp04-acceptance.json'),JSON.stringify(result,null,2)); console.log(JSON.stringify({status:result.status,failure:result.failure,checkpoints:result.checkpoints,long:result.observations.find(x=>x.long),evidence,manifest:prepared?.manifestPath})); }
if(result.status!=='passed') process.exitCode=1;
