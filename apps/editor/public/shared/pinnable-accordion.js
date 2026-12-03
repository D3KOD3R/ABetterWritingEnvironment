import { escapeHtml as e } from "./ui-utils.js";

// Session expansion is owned outside the DOM. Only pins belong in user settings;
// rerenders and telemetry must never reinterpret DOM order as section identity.
export function createPinnableAccordion() {
  let opened = null, target = null;
  const pins = new Set();
  return {
    syncPins(ids = []) { pins.clear(); for (const id of ids) pins.add(id); },
    toggle(id) { if (!pins.has(id)) opened = opened === id ? null : id; },
    pin(id) { if (pins.has(id)) { pins.delete(id); if (opened === id) opened = null; } else pins.add(id); return [...pins]; },
    // A wizard transition is the only automatic expansion. Repeated renders of
    // the same target preserve the author's intervening expansion choices.
    guide(id) { if (target === id) return false; target = id; opened = id; return true; },
    snapshot() { return { opened, target, pins: [...pins] }; },
  };
}

export function renderAccordionSection({ id, title, summary, content, state = {}, scope = "sidebar", pinsDisabled = false, actionPrefix = "accordion" }) {
  const pinned = state.pins?.includes(id), open = pinned || state.opened === id;
  const region = `${scope}-${id}-content`;
  return `<section class="app-accordion ${state.target === id ? "app-wizard-target" : ""}" data-accordion-section="${e(id)}">
    <div class="app-accordion-header"><button data-action="${e(actionPrefix)}-toggle" data-section-id="${e(id)}" aria-expanded="${Boolean(open)}" aria-controls="${e(region)}"><strong>${e(title)}</strong><small>${e(summary)}</small></button>
    <button class="app-accordion-pin" ${pinsDisabled ? "disabled" : ""} data-action="${e(actionPrefix)}-pin" data-section-id="${e(id)}" aria-pressed="${Boolean(pinned)}" aria-label="${pinned ? "Unpin" : "Pin"} ${e(title)}">${pinned ? "Unpin" : "Pin"}</button></div>
    <div id="${e(region)}" class="app-accordion-content" ${open ? "" : "hidden"}>${content}</div></section>`;
}

export function scrollWizardTarget(root, id) {
  const section = [...(root?.querySelectorAll("[data-accordion-section]") || [])].find(el => el.dataset.accordionSection === id);
  const scroll = root?.closest(".console-dock-scroll");
  if (!section || !scroll) return;
  const box = section.getBoundingClientRect(), viewport = scroll.getBoundingClientRect();
  if (box.top < viewport.top || box.bottom > viewport.bottom) section.scrollIntoView({ block: box.height > viewport.height ? "start" : "nearest" });
}
