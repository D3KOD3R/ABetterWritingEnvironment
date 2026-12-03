import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareRun, startRun } from "./regression-run-controller.mjs";

// Deterministic editor integration CASE: native UI/history/persistence, controlled speech events.
// No microphone, model downloads or user project packages are involved.
const args = process.argv.slice(2), option = key => args[args.indexOf(key) + 1];
for (const key of ["--workspace", "--playwright-root"]) if (!args.includes(key)) throw new Error(`Required ${key}`);
const root = fileURLToPath(new URL("../../", import.meta.url));
const { chromium } = createRequire(path.join(path.resolve(option("--playwright-root")), "package.json"))("playwright");
const result = { checkpoints: [], observations: [] }; let run, browser, page, prepared, evidence;
const seam = `
window.__WP04__ = { manuscript: dictationManuscript,
 read: () => structuredClone({text:getSelectedScene()?.editorText, path:state.projectFilePath, scene:state.selectedSceneId, project:state.workspace?.project?.id}),
 configured() { state.dictationView.settings = {...state.dictationView.settings,setupComplete:true}; state.dictationView.setupOpen=false; render(); }
};`;
async function instrument(context) {
 await context.route('**/app.js', async route => { const response = await route.fetch(); await route.fulfill({response,body:(await response.text()).replace('  wireEvents();','  wireEvents(); window.__WP04_WIRED__=true;') + seam}); });
}
try {
 prepared = await prepareRun({workspaceRoot:path.resolve(option('--workspace')), worktree:root, caseId:args.includes('--diagnose')?'vtt-wp04-diagnosis':'vtt-wp04-editor', allowDirty:args.includes('--allow-dirty'), expectedRegressionInvariant:'Visible provisional manuscript and anchor-bound delayed speech with native history, protected audio continuity and package reopen.'});
 evidence = path.join(prepared.manifest.evidenceRoot,'manual-test-results');
 const settingsPath = path.join(prepared.manifest.applicationDataRoot,'Settings','desktop-settings.json');
 await mkdir(path.dirname(settingsPath),{recursive:true});
 await writeFile(settingsPath,JSON.stringify({executionMode:'local-only',projectRoot:prepared.manifest.allocatedProjectLocations.locationA,lastProjectFilePath:'',lastProjectFilePathExplicit:false}));
 run = await startRun(prepared.manifestPath,{mode:'vtt-wp04-editor'});
 browser = await chromium.launch({channel:'chrome',headless:true});
 const context = await browser.newContext({viewport:{width:1450,height:1100}}); await instrument(context);
 page = await context.newPage(); page.setDefaultTimeout(20000);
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
 if (!args.includes('--diagnose')) {
  // Use real authoring surfaces and formatting controls; partials are deterministic to
  // hold the formerly invisible state long enough for style, geometry and screenshot checks.
  for (const pane of ['manuscript','narration']) {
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
     if(formatted) assert.ok(measurement.bold>0);
     result.observations.push({pane,formatted,theme,...measurement});
     await page.screenshot({path:path.join(evidence,`${pane}-${formatted?'formatted':'plain'}-${theme}.png`),fullPage:true,animations:'disabled'});
     await page.evaluate(()=>window.__WP04__.manuscript.finish());
    }
    // Restore the original formatting so the next surface starts from the same fixture.
    if(formatted) { await editor.click();await page.keyboard.press('Control+Home');for(let i=0;i<8;i++)await page.keyboard.press('Shift+ArrowRight');await page.locator('[data-action="toggle-inline-format"][data-inline-format="bold"]').click(); }
   }
  }
  result.checkpoints.push('Both surfaces, light/dark, plain/formatted: visible aligned dotted projection; 100 partials reuse DOM and preserve canonical text');
 }
 result.status='passed';
} catch(error) { result.status='failed'; result.failure=error.stack; if(page&&evidence) await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{}); }
finally { await browser?.close(); if(run) await run.stop(); if(evidence) await writeFile(path.join(evidence,'wp04-acceptance.json'),JSON.stringify(result,null,2)); console.log(JSON.stringify({...result,evidence,manifest:prepared?.manifestPath})); }
if(result.status!=='passed') process.exitCode=1;
