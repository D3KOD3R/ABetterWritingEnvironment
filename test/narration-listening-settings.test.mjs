import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { createDesktopSettingsSnapshot, updateDesktopSettingsSnapshot } from "../apps/desktop/src/settings.ts";
import { dictationHost } from "../apps/desktop/src/dictation-host.ts";
export async function runNarrationListeningSettingsTest() {
  const file=new URL('../apps/desktop/.desktop-state.json',import.meta.url),original=await readFile(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  try {
    await writeFile(file,JSON.stringify({speech:{liveModelId:'existing-model'}}));
    assert.equal(createDesktopSettingsSnapshot().speech.silenceSeconds,5);
    updateDesktopSettingsSnapshot({speech:{...createDesktopSettingsSnapshot().speech,silenceSeconds:7}});
    assert.equal(createDesktopSettingsSnapshot().speech.silenceSeconds,7);assert.equal(createDesktopSettingsSnapshot().speech.liveModelId,'existing-model');
    const before=await readFile(file);
    for(const value of [0,61,1.5,'5',null])assert.throws(()=>updateDesktopSettingsSnapshot({speech:{silenceSeconds:value}}),/1 to 60/);
    assert.deepEqual(await readFile(file),before,'invalid values cannot write machine state');
    const owner=await dictationHost.handle('arm',{kind:'input-test'},{});
    await assert.rejects(dictationHost.handle('arm',{kind:'input-test'},{}),/Another microphone/);
    assert.throws(()=>updateDesktopSettingsSnapshot({speech:{silenceSeconds:2}}),/Stop and finalize/);
    await assert.rejects(dictationHost.handle('disarm',{ownerId:'wrong'},{}),/stale/);
    await dictationHost.handle('disarm',owner,{});await dictationHost.handle('disarm',owner,{});
  } finally {if(original)await writeFile(file,original);else await unlink(file).catch(()=>{});}
}
