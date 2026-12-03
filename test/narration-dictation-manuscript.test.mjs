import assert from "node:assert/strict";
import { createDictationTextSession } from "../apps/editor/public/features/narration/dictation-manuscript.js";
import { dictationSetup, renderSetup, renderDictationTransport } from "../apps/editor/public/features/narration/dictation-panel.js";
export async function runNarrationDictationManuscriptTest() {
  for (const offset of [0, 4, 9]) {
    let text = "Left Tail", edits = 0;
    const session = createDictationTextSession({ offset, read: () => text, insert: (at, words) => { edits++; text = text.slice(0,at)+words+text.slice(at); } });
    const partial = { utteranceId: "u1", revision: 1, status: "partial", text: "one" };
    assert.equal(session.apply([partial]).provisional.trim(), "one");
    assert.equal(text, "Left Tail");assert.equal(edits,0);
    const final = { ...partial, revision: 2, status: "final", text: "two" };
    session.apply([final]); const committed=text;
    session.apply([final, { ...partial, revision: 3 }]);assert.equal(text,committed);assert.equal(edits,1);
    assert.equal(text.slice(0,offset),"Left Tail".slice(0,offset));assert.ok(text.endsWith("Left Tail".slice(offset)));
    text+=" manual mutation";assert.throws(()=>session.apply([final]),/changed/);
  }
  let across = "";
  const continuous = createDictationTextSession({ offset: 0, read: () => across, insert: (at, text) => { across = across.slice(0, at) + text + across.slice(at); } });
  for (const sessionId of ["segment-one", "segment-two", "segment-two"]) continuous.apply([{ sessionId, utteranceId: "1", revision: 1, status: "final", text: "word" }]);
  assert.equal(across.trim(), "word word", "provider IDs restart per segment; each final inserts once");
  // Delayed finals follow their sealed anchor, rebasing later clicks in canonical text.
  let anchored = "Left Tail", insertions = 0;
  const moving = createDictationTextSession({ offset: 0, read: () => anchored, insert: (at, words) => { insertions++; anchored = anchored.slice(0,at)+words+anchored.slice(at); } });
  const meta = id => ({ id: `segment-${id}`, destination: { anchorId:id } });
  const event = (text, status="final") => ({ utteranceId:"reused-provider-id", status, text });
  moving.apply([event("old pending", "partial")],meta(0));
  assert.throws(()=>moving.relocate(4,()=>{throw new Error("boundary refused");}),/refused/);
  assert.equal(moving.snapshot().cursor,0,"failed audio cut cannot move the editor");
  const cuts=[];moving.relocate(anchored.length,id=>cuts.push(id));
  moving.apply([event("first")],meta(0));
  assert.equal(moving.snapshot().cursor,anchored.length,"end anchor rebases after delayed insertion at the beginning");
  moving.relocate(anchored.indexOf("Tail"),id=>cuts.push(id));
  moving.apply([event("second")],meta(1));
  moving.apply([event("third")],meta(2));
  assert.equal(anchored,"first Left third Tail second");
  const finalText=anchored;
  moving.apply([event("first"),event("stale", "partial")],meta(0));
  assert.equal(anchored,finalText); assert.equal(insertions,3); assert.deepEqual(cuts,[1,2]);
  assert.equal(moving.snapshot().partials.length,0);
  assert.throws(()=>moving.apply([event("wrong")],meta(42)),/Unknown/);
  // Equal-offset anchors have deterministic chronological affinity, including a return click.
  let equal="Base";
  const same=createDictationTextSession({offset:0,read:()=>equal,insert:(at,t)=>{equal=equal.slice(0,at)+t+equal.slice(at);}});
  same.relocate(4);same.relocate(0);same.apply([event("earlier")],meta(0));same.apply([event("later")],meta(2));
  assert.equal(equal,"earlier later Base");
  const ready={permission:"granted",devices:[{deviceId:"mic"}],inputTested:true,settings:{setupStage:2},readiness:{modelReady:true},runtime:{recordingReady:true}};
  assert.equal(dictationSetup(ready).ready,false);
  assert.equal(dictationSetup({...ready,refinementDeferred:true}).ready,true);
  assert.equal(dictationSetup({...ready,settings:{setupStage:3}}).ready,true,'refinement choice survives reload');
  assert.equal(dictationSetup({...ready,devices:[],refinementDeferred:true}).ready,false,'a remembered input test cannot hide a disconnected microphone');
  const wizard=renderSetup({...ready,refinementDeferred:true});assert.match(wizard,/dictation-finish/);assert.doesNotMatch(wizard,/<select|type="file"|dictation-record"/);
  assert.match(renderDictationTransport({settings:{setupComplete:true},readiness:{ready:true}}),/is-ready/);
}
