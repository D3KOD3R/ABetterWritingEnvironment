// Speech uses the existing native editor history. Provisional words are render-only;
// only final utterances enter canonical text through the ordinary input pipeline.
export function speechInsertion(text, offset, speech) {
  const words = String(speech || "").trim();
  if (!words) return "";
  const before = text.slice(0, offset), after = text.slice(offset);
  return (before && !/\s$/.test(before) && !/^[,.;:!?)]/.test(words) ? " " : "") + words
    + (after && !/^\s|^[,.;:!?)]/.test(after) ? " " : "");
}
export function createDictationTextSession({ read, insert, offset }) {
  let expected = read(), active = 0;
  const anchors = new Map([[0, offset]]), committed = new Set(), partials = new Map();
  const validate = () => { if (read() !== expected) throw new Error("Manuscript changed during dictation. Stop and recover the transcript before continuing."); };
  const validOffset = value => { if (!Number.isInteger(value) || value < 0 || value > expected.length) throw new Error("Click a valid manuscript insertion point first."); };
  validOffset(offset);
  const snapshot = () => ({ cursor: anchors.get(active), text: expected, anchorId: active,
    partials: [...partials].map(([key, value]) => ({ key, cursor: anchors.get(value.anchorId), text: speechInsertion(expected, anchors.get(value.anchorId), value.text) })),
    provisional: [...partials.values()].filter(p => p.anchorId === active).map(p => speechInsertion(expected, anchors.get(active), p.text)).join("") });
  return {
    snapshot,
    relocate(offset, boundary = () => {}) {
      validate(); validOffset(offset);
      if (offset === anchors.get(active)) return snapshot();
      const next = active + 1;
      // Seal audio before publishing the new cursor. A rejected boundary leaves the old anchor intact.
      boundary(next); active = next; anchors.set(active, offset); return snapshot();
    },
    apply(events = [], meta = {}) {
      validate();
      const anchorId = meta.destination?.anchorId ?? 0;
      if (!anchors.has(anchorId)) throw new Error("Unknown dictation insertion anchor; recover the protected transcript.");
      const segmentKey = meta.id || "legacy";
      const eventKey = event => `${segmentKey}:${event.sessionId || ""}:${event.utteranceId}`;
      for (const event of events) {
        if (event.status !== "final" || committed.has(eventKey(event))) continue;
        const cursor = anchors.get(anchorId), addition = speechInsertion(expected, cursor, event.text);
        if (addition) {
          const next = expected.slice(0, cursor) + addition + expected.slice(cursor);
          insert(cursor, addition);
          if (read() !== next) throw new Error("Manuscript insertion was not accepted. Final transcript remains pending; audio recovery depends on the selected retention policy.");
          expected = next;
          // Right affinity for later anchors prevents delayed earlier speech overwriting or
          // reversing a newer destination. At equal offsets creation order breaks the tie.
          for (const [id, at] of anchors) if (at > cursor || at === cursor && id >= anchorId) anchors.set(id, at + addition.length);
        }
        committed.add(eventKey(event));
      }
      const provisional = events.filter(e => e.status === "partial" && !committed.has(eventKey(e))).map(e => e.text).join(" ");
      if (provisional) partials.set(segmentKey, { anchorId, text: provisional }); else partials.delete(segmentKey);
      return snapshot();
    },
  };
}
export function createDictationManuscript({ state, getText, beforeInput }) {
  let surface, session, identity, overlay, bookmark, projection, relocateAudio, reportError, bodyMinHeight, pointerStart;
  const current = () => document.querySelector('textarea[data-edit-field="editor-text"]');
  function validateIdentity() {
    if (state.workspace?.project?.id !== identity.projectId || state.selectedSceneId !== identity.sceneId || state.projectFilePath !== identity.root || surface !== current()) throw new Error("Dictation destination changed. Original final transcript remains pending; audio recovery depends on the selected retention policy.");
  }
  function selectDestination(result) {
    // Native insertion can move selection to an older anchor; restore only the active
    // destination, without turning the resulting select event into another audio boundary.
    if (surface.selectionStart === result.cursor && surface.selectionEnd === result.cursor) return;
    const top = surface.scrollTop, left = surface.scrollLeft;
    surface.setSelectionRange(result.cursor, result.cursor);
    surface.scrollTop = top; surface.scrollLeft = left;
  }
  function projectedOffset(event) {
    if (!overlay) return surface.selectionStart;
    // Native hit testing must see the visible wrapping (including provisional words),
    // then map render-only spans back to their canonical insertion offset.
    overlay.style.pointerEvents = "auto";
    let range;
    try { range = document.caretRangeFromPoint?.(event.clientX, event.clientY); }
    finally { overlay.style.pointerEvents = ""; }
    if (!range || !projection.content.contains(range.startContainer)) return surface.selectionStart;
    const word = range.startContainer.parentElement?.closest(".dictation-provisional-word");
    if (word) return Number(word.dataset.offset);
    const prefix = document.createRange(); prefix.selectNodeContents(projection.content); prefix.setEnd(range.startContainer, range.startOffset);
    const fragment = prefix.cloneContents();
    for (const transient of fragment.querySelectorAll(".dictation-provisional-word, .dictation-insertion-caret")) transient.remove();
    return fragment.textContent.length;
  }
  document.addEventListener("mousedown", event => {
    pointerStart = session && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  });
  const remember = event => {
    const gesture = pointerStart;
    if (event.type === "mouseup") pointerStart = null;
    const clicked = event.target;
    const target = session && clicked?.closest?.(".editor-document-body") === surface?.closest(".editor-document-body") ? surface : clicked;
    if (!target?.matches?.('textarea[data-edit-field="editor-text"]')) return;
    if (!session && !target.readOnly) bookmark = { surface: target, sceneId: target.dataset.sceneId, offset: target.selectionStart, end: target.selectionEnd };
    else if (session && event.type === "mouseup" && event.button === 0) {
      try {
        validateIdentity();
        // Selected-text replacement is outside this contract. Only a collapsed click moves speech.
        // A final arriving during a drag can collapse native selection. Remember the
        // gesture as well so it cannot turn selected-text interaction into a cursor cut.
        const dragged = gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 4;
        const result = !dragged && event.detail < 2 && (clicked !== surface || target.selectionStart === target.selectionEnd)
          ? session.relocate(projectedOffset(event), relocateAudio) : session.snapshot();
        selectDestination(result); project(result);
      } catch (error) { reportError?.(error); }
    }
  };
  for (const name of ["mouseup", "keyup", "select", "focusin"]) document.addEventListener(name, remember);
  function clearProjection() {
    extentResize?.disconnect();
    overlay?.remove(); overlay = null; projection = null;
    const body = surface?.closest(".editor-document-body");
    body?.classList.remove("dictation-projecting");
    if (body) body.style.minHeight = bodyMinHeight || "";
  }
  function alignProjection() {
    if (!projection) return;
    const { content } = projection, style = getComputedStyle(surface);
    for (const key of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textIndent", "paddingTop", "paddingLeft", "paddingRight", "paddingBottom", "boxSizing", "wordBreak", "overflowWrap", "tabSize"]) content.style[key] = style[key];
    content.style.whiteSpace = "pre-wrap"; content.style.width = `${surface.clientWidth}px`;
    content.style.transform = `translate(${-surface.scrollLeft}px, ${-surface.scrollTop}px)`;
  }
  function project(result, refreshFormatting = false) {
    const marks = (result.partials || []).map(p => ({ ...p, className: "dictation-provisional-word" }));
    marks.push({ key: "caret", cursor: result.cursor, text: "", className: "dictation-insertion-caret" });
    const layout = JSON.stringify(marks.map(m => [m.key, m.cursor]));
    // Frequent hypothesis revisions mutate only their spans. Canonical edits/anchor moves
    // rebuild once; no full manuscript clone or text walk per partial update.
    if (!refreshFormatting && projection?.text === result.text && projection.layout === layout) {
      marks.forEach((mark, i) => { if (projection.spans[i].textContent !== mark.text) projection.spans[i].textContent = mark.text; });
      return;
    }
    const body = surface.closest(".editor-document-body");
    const formatted = body.querySelector(".editor-inline-format-layer__content");
    const nextOverlay = document.createElement("div"); nextOverlay.className = "dictation-provisional-projection"; nextOverlay.setAttribute("aria-hidden", "true");
    const content = formatted?.cloneNode(true) || document.createElement("div");
    content.classList.add("editor-inline-format-layer__content");
    if (content.textContent !== result.text) content.textContent = result.text;
    const spans = marks.map(mark => { const span = document.createElement("span"); span.className = mark.className; span.textContent = mark.text; span.dataset.offset = mark.cursor; return span; });
    // Descending offsets keep all Range positions canonical while adding render-only text.
    for (const { mark, index } of marks.map((mark, index) => ({ mark, index })).sort((a,b) => b.mark.cursor-a.mark.cursor || b.index-a.index)) {
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, { acceptNode: node => node.parentElement.closest(".dictation-provisional-word") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      let node, remaining = mark.cursor;
      while ((node = walker.nextNode())) {
        if (remaining <= node.length) { const range = document.createRange(); range.setStart(node, remaining); range.collapse(true); range.insertNode(spans[index]); break; }
        remaining -= node.length;
      }
      if (!spans[index].parentNode) content.append(spans[index]);
    }
    projection = { content, spans, text: result.text, layout };
    alignProjection(); nextOverlay.append(content);
    // Replace complete projections within one turn, retaining exclusive visible glyph ownership.
    extentResize?.disconnect(); overlay?.remove(); overlay = nextOverlay; body.append(overlay); body.classList.add("dictation-projecting");
    extentResize?.observe(content);
  }
  // Native text input refreshes author marks on the editor's next layout frame. Follow
  // that existing projection before paint so a finalized word cannot erase formatting.
  const formatting = typeof MutationObserver === "function" ? new MutationObserver(() => {
    if (session && surface?.isConnected) project(session.snapshot(), true);
  }) : null;
  const extentResize = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    if (!projection || !surface?.isConnected) return;
    const body = surface.closest(".editor-document-body"), style = getComputedStyle(body);
    const height = projection.content.offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    // Extra provisional lines need scrollable space; keep that extent render-only.
    body.style.minHeight = `max(${bodyMinHeight || "100%"}, ${height}px)`;
  }) : null;
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(alignProjection) : null;
  return {
    begin({ relocate, onError } = {}) {
      relocateAudio = relocate; reportError = onError;
      surface = current();
      if (!surface || surface.readOnly || bookmark?.surface !== surface || bookmark.sceneId !== state.selectedSceneId || bookmark.offset !== bookmark.end) throw new Error("Click once in the manuscript to choose the insertion point before recording.");
      bodyMinHeight = surface.closest(".editor-document-body").style.minHeight;
      const formatted = surface.closest(".editor-document-body").querySelector(".editor-inline-format-layer");
      if (formatted) formatting?.observe(formatted, { childList: true, subtree: true, characterData: true, attributes: true });
      identity = { projectId: state.workspace?.project?.id, sceneId: state.selectedSceneId, root: state.projectFilePath };
      session = createDictationTextSession({ offset: bookmark.offset, read: () => getText(identity.sceneId), insert(offset, text) {
        if (!surface.isConnected || surface !== current() || surface.value !== getText(identity.sceneId)) throw new Error("Original manuscript editor is unavailable; transcript recovery is required.");
        const scrollers = [surface, surface.closest(".scene-editor-codeframe")].filter(Boolean).map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));
        surface.readOnly = false;
        try {
          surface.focus({ preventScroll: true }); surface.setSelectionRange(offset, offset);
          beforeInput(surface);
          // No scripted-value fallback: it would bypass the browser's existing undo chronology.
          if (!document.execCommand("insertText", false, text)) throw new Error("Native undo-preserving speech insertion is unavailable in this browser.");
        } finally { surface.readOnly = true; for (const { element, top, left } of scrollers) { element.scrollTop = top; element.scrollLeft = left; } }
      } });
      surface.readOnly = true; surface.addEventListener("scroll", alignProjection); resize?.observe(surface); project(session.snapshot());
    },
    apply(events, meta) {
      if (!session) return;
      validateIdentity();
      if (meta?.destination && (meta.destination.projectId !== identity.projectId || meta.destination.sceneId !== identity.sceneId || meta.destination.activeProjectRoot !== identity.root)) throw new Error("Recognition belongs to another dictation destination.");
      const result = session.apply(events, meta); selectDestination(result); project(result);
    },
    finish() { surface?.removeEventListener("scroll", alignProjection); resize?.disconnect(); formatting?.disconnect(); clearProjection(); if (surface?.isConnected) surface.readOnly = false; session = null; },
    isActive: () => Boolean(session),
  };
}
