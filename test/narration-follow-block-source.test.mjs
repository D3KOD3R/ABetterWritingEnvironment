// Intent: verify Narration Follow aligns against the displayed editor text when stored scene blocks have drifted
// from it. Regression from a real project whose blocks joined to 7,173 characters against 9,176 of editorText:
// follow painted ~55 characters early and froze in "recovering" at a paragraph the stored blocks split differently.
import assert from "node:assert/strict";

import {
  createNarrationFollowAlignmentService,
  resolveNarrationFollowBlockSource,
} from "../apps/editor/public/features/narration/narration-follow-alignment-service.js";

const PARAGRAPHS = [
  "Icicles clung to the cavern roof and the wind moved through the narrow gap above the sleeping captain.",
  "Lets see if the autosave actually works this time.",
  "Waking from what felt like a decade of sleep he reached for the rifle and pulled it free of the ice.",
  "John pondered how he was still alive as the sun pressed warmth across his face.\nThen the silence stopped and he could feel again as he was falling through the cold piercing wind.",
];

function createDriftedScene() {
  const editorText = PARAGRAPHS.join("\n\n");
  return {
    sceneId: "scene-drift",
    editorText,
    // Stale blocks: the autosave paragraph is missing and the last paragraph is split at its single newline.
    blocks: [
      { blockId: "block-0001", text: PARAGRAPHS[0] },
      { blockId: "block-0003", text: PARAGRAPHS[2] },
      { blockId: "block-0004", text: "John pondered how he was still alive as the sun pressed warmth across his face." },
      { blockId: "block-0005", text: "Then the silence stopped and he could feel again as he was falling through the cold piercing wind." },
    ],
  };
}

export function runNarrationFollowBlockSourceTest() {
  // Consistent scenes pass through untouched (same object, so caches keyed on identity keep working).
  const consistent = { sceneId: "s", editorText: "One two.\n\nThree four.", blocks: [{ blockId: "a", text: "One two." }, { blockId: "b", text: "Three four." }] };
  assert.equal(resolveNarrationFollowBlockSource(consistent).scene, consistent);
  assert.equal(resolveNarrationFollowBlockSource(consistent).consistent, true);

  // Drifted scenes follow the displayed text; matching paragraphs keep their stored IDs.
  const drifted = createDriftedScene();
  const source = resolveNarrationFollowBlockSource(drifted);
  assert.equal(source.consistent, false);
  assert.deepEqual(source.scene.blocks.map((block) => block.blockId), [
    "block-0001",
    "scene-drift:follow-text-block-1",
    "block-0003",
    "scene-drift:follow-text-block-3",
  ]);
  assert.equal(source.scene.blocks.map((block) => block.text).join("\n\n"), drifted.editorText);

  // Verbatim reading across the single newline must keep tracking, with offsets that point at the spoken words
  // in the displayed text.
  const service = createNarrationFollowAlignmentService({ getScene: () => drifted });
  const runtime = {
    selection: { sceneId: drifted.sceneId, blockId: "block-0003", startOffset: drifted.editorText.indexOf("Waking"), projectId: "p" },
    followSelection: null,
  };
  const words = drifted.editorText.slice(drifted.editorText.indexOf("Waking")).match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu);
  let lastFollow = null;
  for (let spoken = 3; spoken <= words.length; spoken += 2) {
    const transcript = words.slice(Math.max(0, spoken - 24), spoken).join(" ");
    const follow = service.alignTranscript({ transcript, changedTranscript: words.slice(Math.max(0, spoken - 6), spoken).join(" "), runtime });
    if (follow?.followSelection) {
      runtime.followSelection = follow.followSelection;
    }
    lastFollow = follow;
  }
  assert.equal(lastFollow.status, "tracking", "still tracking after the single-newline paragraph break");
  const trackedText = drifted.editorText.slice(runtime.followSelection.trackingStartOffset, runtime.followSelection.trackingEndOffset);
  // The newest word may still be awaiting confirmation; the span must sit on the final words of the reading.
  assert.equal(/cold piercing( wind)?$/.test(trackedText), true, `tracked span points at the spoken words: "${trackedText}"`);
  // The final paragraph only exists in the displayed text, so its selection is flagged runtime-only for saving.
  assert.equal(runtime.followSelection.followDerivedBlock, true);
}
