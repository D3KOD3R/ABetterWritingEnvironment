import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { createDesktopSettingsSnapshot, updateDesktopSettingsSnapshot } from "../apps/desktop/src/settings.ts";
import { dictationHost } from "../apps/desktop/src/dictation-host.ts";
export async function runNarrationListeningSettingsTest() {
  const file=new URL('../apps/desktop/.desktop-state.json',import.meta.url),original=await readFile(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  try {
    await writeFile(file,JSON.stringify({speech:{liveModelId:'existing-model'}}));
    assert.equal(createDesktopSettingsSnapshot().speech.retentionPolicy,'ram-only');
    for (const retentionPolicy of ['manual-deletion','until-durable-save','until-refinement-accepted','ram-only']) {
      await dictationHost.handle('settings',{retentionPolicy},{});
      assert.equal(createDesktopSettingsSnapshot().speech.retentionPolicy,retentionPolicy);
    }
    updateDesktopSettingsSnapshot({speech:{retentionPolicy:'manual-deletion'}});
    updateDesktopSettingsSnapshot({speech:{channel:0}});
    assert.equal(createDesktopSettingsSnapshot().speech.retentionPolicy,'manual-deletion','partial machine writers preserve the preference');
    for(const retentionPolicy of ['disk',null,12]) {
      await assert.rejects(dictationHost.handle('settings',{retentionPolicy},{}),/Invalid/);
      assert.throws(()=>updateDesktopSettingsSnapshot({speech:{retentionPolicy}}),/Invalid/);
    }
    assert.equal(createDesktopSettingsSnapshot().speech.silenceSeconds,5);
    updateDesktopSettingsSnapshot({speech:{...createDesktopSettingsSnapshot().speech,silenceSeconds:7}});
    assert.equal(createDesktopSettingsSnapshot().speech.silenceSeconds,7);assert.equal(createDesktopSettingsSnapshot().speech.liveModelId,'existing-model');
    // Old flags cannot silently bypass new microphone/refinement evidence.
    updateDesktopSettingsSnapshot({speech:{setupComplete:true,setupStage:3}});
    assert.equal(createDesktopSettingsSnapshot().speech.setupComplete,false);
    const evidence={version:1,deviceId:'mic',channel:0,groupId:'group'};
    updateDesktopSettingsSnapshot({speech:{liveModelId:'existing-model',deviceId:'mic',channel:0,microphoneValidation:evidence,refinementPreference:'deferred',setupComplete:true,pinnedSections:['microphone','runtime','microphone','invalid']}});
    assert.equal(createDesktopSettingsSnapshot().speech.setupComplete,true);
    assert.deepEqual(createDesktopSettingsSnapshot().speech.pinnedSections,['microphone','runtime']);
    await dictationHost.handle('settings',{channel:1},{});
    assert.equal(createDesktopSettingsSnapshot().speech.setupComplete,false);
    assert.equal(createDesktopSettingsSnapshot().speech.microphoneValidation,null);
    assert.equal(createDesktopSettingsSnapshot().speech.refinementPreference,'deferred','returning users keep independent completed preference');
    assert.deepEqual(createDesktopSettingsSnapshot().speech.pinnedSections,['microphone','runtime']);
    const before=await readFile(file);
    for(const value of [0,61,1.5,'5',null])assert.throws(()=>updateDesktopSettingsSnapshot({speech:{silenceSeconds:value}}),/1 to 60/);
    assert.deepEqual(await readFile(file),before,'invalid values cannot write machine state');
    const owner=await dictationHost.handle('arm',{kind:'input-test'},{});
    await assert.rejects(dictationHost.handle('arm',{kind:'input-test'},{}),/Another microphone/);
    await assert.rejects(dictationHost.handle('settings',{retentionPolicy:'ram-only'},{}),/Stop and finalize/);
    assert.throws(()=>updateDesktopSettingsSnapshot({speech:{retentionPolicy:'ram-only'}}),/Stop and finalize/);
    assert.throws(()=>updateDesktopSettingsSnapshot({speech:{silenceSeconds:2}}),/Stop and finalize/);
    await assert.rejects(dictationHost.handle('disarm',{ownerId:'wrong'},{}),/stale/);
    await dictationHost.handle('disarm',owner,{});await dictationHost.handle('disarm',owner,{});
  } finally {if(original)await writeFile(file,original);else await unlink(file).catch(()=>{});}
}
