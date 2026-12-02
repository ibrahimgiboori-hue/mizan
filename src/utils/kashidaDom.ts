import { applyKashida } from './kashida';

/** Elements whose Arabic text receives automatic kashida. */
export const KASHIDA_SELECTOR = 'h1,h2,h3,h4,.t-page,.t-section,.t-sub,.t-brand,[data-kashida]';
const EXCLUDED = '[data-no-kashida],input,textarea,select,option,svg,code,pre';
/** Tatweel characters per elongation: visible at every heading size without looking stretched. */
export const KASHIDA_LENGTH = 2;

function processText(node: Node) {
  const value = node.nodeValue;
  if (!value) return;
  const parent = node.parentElement;
  if (!parent || parent.closest(EXCLUDED)) return;
  const next = applyKashida(value, KASHIDA_LENGTH);
  if (next !== value) node.nodeValue = next;
}

function processHost(host: Element) {
  if (host.closest(EXCLUDED)) return;
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) processText(n);
}

function processAdded(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const host = node.parentElement?.closest(KASHIDA_SELECTOR);
    if (host) processText(node);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  const host = el.closest(KASHIDA_SELECTOR);
  if (host) {
    processHost(host);
    return;
  }
  el.querySelectorAll(KASHIDA_SELECTOR).forEach(processHost);
}

/**
 * Keeps every heading's Arabic text elongated with kashida, including text
 * React renders or updates later. Our own edits are idempotent, so the
 * observer settles after one pass.
 */
export function installKashida(root: HTMLElement = document.body): () => void {
  if (typeof MutationObserver === 'undefined') return () => {};
  root.querySelectorAll(KASHIDA_SELECTOR).forEach(processHost);
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'characterData') {
        if (m.target.parentElement?.closest(KASHIDA_SELECTOR)) processText(m.target);
        continue;
      }
      m.addedNodes.forEach(processAdded);
    }
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}
