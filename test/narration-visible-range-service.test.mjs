// Intent: verify narration viewport math resolves visible wrapped lines to manuscript offsets.
import assert from "node:assert/strict";

import {
  estimateNarrationVisibleTextRange,
  selectNarrationVisibleTextRangeFromWordGeometry,
} from "../apps/editor/public/features/narration/narration-visible-range-service.js";

export function runNarrationVisibleRangeServiceTest() {
  const text = "abcdefghij\nklmnopqrst\nuvwxyz";
  const range = estimateNarrationVisibleTextRange({
    text,
    scrollTop: 20,
    clientHeight: 20,
    lineHeight: 10,
    paddingTop: 0,
    charactersPerLine: 5,
    overscanLines: 0,
  });

  assert.deepEqual(range, {
    startOffset: 10,
    endOffset: 21,
    firstVisibleLine: 2,
    lastVisibleLine: 3,
    overscanLines: 0,
  });

  const overscanned = estimateNarrationVisibleTextRange({
    text,
    scrollTop: 20,
    clientHeight: 20,
    lineHeight: 10,
    paddingTop: 0,
    charactersPerLine: 5,
    overscanLines: 1,
  });
  assert.equal(overscanned.startOffset, 5);
  assert.equal(overscanned.endOffset, 27);

  // Measured geometry: words on lines at tops 0, 10, 20, 30, 40 (two words per line, 10px lines).
  const words = [];
  for (let line = 0; line < 5; line += 1) {
    words.push({ startOffset: line * 12, endOffset: line * 12 + 5, top: line * 10 });
    words.push({ startOffset: line * 12 + 6, endOffset: line * 12 + 11, top: line * 10 });
  }
  const measured = selectNarrationVisibleTextRangeFromWordGeometry({
    words,
    textLength: 60,
    viewportTop: 10,
    viewportBottom: 30,
    lineHeight: 10,
    overscanLines: 0,
  });
  // Lines at tops 10 and 20 are visible; the line at 30 starts at the viewport bottom and is excluded.
  assert.equal(measured.startOffset, 12);
  assert.equal(measured.endOffset, 35);
  assert.equal(measured.measured, true);
  assert.equal(selectNarrationVisibleTextRangeFromWordGeometry({ words: [], textLength: 10 }), null);
}
