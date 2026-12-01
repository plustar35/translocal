// Rare-word highlighting for the page translator (content.js). The model picks
// the less common words and expressions of each paragraph ([phrase, meaning]);
// they get a light blue wash in the original text, and the words that
// translate them a dotted underline in the translation. Pointing at either
// lights up both and, on the original, shows the meaning in a small card.
// The page's own DOM is never changed: the marks are CSS custom highlights
// (::highlight() rules in content.css), so the page's scripts and our text
// scan see exactly the text they saw before.
(() => {
  if (globalThis.TranslocalWords) return;
  const copyLabel = () => globalThis.TranslocalI18n?.T("复制") ?? "复制";
  const supported = typeof Highlight === "function" && Boolean(globalThis.CSS?.highlights);
  const SKIP = "script,style,noscript,template,textarea,input,select,svg,canvas,translocal-selection,translocal-word";
  const LATIN = /[\p{L}\p{N}]/u;

  // Text nodes under root (our own translation node and hidden parts left out),
  // squeezed: whitespace removed, every character mapped back to its node.
  function squeezed(root, skip) {
    const chars = [], nodes = [], offsets = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: node => { const parent = node.parentElement; return !parent || parent.closest(SKIP) || (skip && skip(parent)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.data;
      for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) { chars.push(text[i]); nodes.push(node); offsets.push(i); }
    }
    return { text: chars.join(""), lower: chars.join("").toLowerCase(), nodes, offsets };
  }
  // First place where phrase stands as whole words (letters may not run on
  // into it on either side); case is matched exactly first, then loosely.
  function locate(map, phrase) {
    const wanted = phrase.replace(/\s+/g, "");
    if (!wanted) return null;
    const whole = start => {
      const end = start + wanted.length;
      const before = start > 0 && map.nodes[start - 1] === map.nodes[start] && map.offsets[start - 1] === map.offsets[start] - 1 ? map.text[start - 1] : "";
      const after = end < map.text.length && map.nodes[end] === map.nodes[end - 1] && map.offsets[end] === map.offsets[end - 1] + 1 ? map.text[end] : "";
      const latin = value => value && LATIN.test(value) && !/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(value);
      return !(latin(before) && latin(wanted[0])) && !(latin(after) && latin(wanted.at(-1)));
    };
    for (const [haystack, needle] of [[map.text, wanted], [map.lower, wanted.toLowerCase()]]) {
      for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
        if (!whole(at)) continue;
        const range = document.createRange();
        range.setStart(map.nodes[at], map.offsets[at]);
        const last = at + wanted.length - 1;
        range.setEnd(map.nodes[last], map.offsets[last] + 1);
        return range;
      }
    }
    return null;
  }

  function create() {
    const marks = supported ? { word: new Highlight(), pair: new Highlight(), hot: new Highlight() } : null;
    if (marks) marks.hot.priority = 1;
    const entries = new Map(); // record -> [{ phrase, meaning, source: Range, pair: Range|null }]
    let installed = false, hovered = null;

    function install() {
      if (installed || !marks) return;
      CSS.highlights.set("translocal-word", marks.word);
      CSS.highlights.set("translocal-pair", marks.pair);
      CSS.highlights.set("translocal-hot", marks.hot);
      addEventListener("mousemove", onMove, { passive: true, capture: true });
      addEventListener("scroll", hideSoon, { passive: true, capture: true });
      installed = true;
    }
    function uninstall() {
      if (!installed) return;
      for (const name of ["translocal-word", "translocal-pair", "translocal-hot"]) CSS.highlights.delete(name);
      removeEventListener("mousemove", onMove, true); removeEventListener("scroll", hideSoon, true);
      installed = false;
    }
    function drop(record) {
      for (const entry of entries.get(record) || []) { marks.word.delete(entry.source); if (entry.pair) marks.pair.delete(entry.pair); if (hovered === entry) unhover(); }
      entries.delete(record);
    }
    // words: [[phrase, meaning], …]; translation: our translation node, or null
    // when only the original is marked.
    function set(record, { element, translation, words, skip }) {
      if (!marks) return;
      drop(record);
      if (!words?.length || !element?.isConnected) { if (!entries.size) uninstall(); return; }
      const source = squeezed(element, skip), target = translation?.isConnected ? squeezed(translation) : null;
      const list = [];
      for (const [phrase, meaning] of words) {
        const range = locate(source, phrase);
        if (!range || list.some(entry => entry.source.compareBoundaryPoints(Range.START_TO_START, range) === 0)) continue;
        let pair = null;
        if (target) pair = locate(target, meaning) || (/[的地得]$/.test(meaning) && meaning.length > 2 ? locate(target, meaning.slice(0, -1)) : null);
        list.push({ phrase, meaning, source: range, pair });
        marks.word.add(range); if (pair) marks.pair.add(pair);
      }
      if (list.length) { entries.set(record, list); install(); }
      else if (!entries.size) uninstall();
    }
    function remove(record) { if (marks && entries.has(record)) { drop(record); if (!entries.size) uninstall(); } }
    function clear() { if (!marks) return; for (const record of [...entries.keys()]) drop(record); uninstall(); hideCard(); }
    const count = () => [...entries.values()].reduce((sum, list) => sum + list.length, 0);
    // The page replaced the text the marks were on (its ranges collapsed).
    const stale = record => (entries.get(record) || []).some(entry => entry.source.collapsed || !entry.source.startContainer.isConnected);

    // ---- pointing at a word ----
    let frame = 0, lastX = 0, lastY = 0, showTimer = 0, hideTimer = 0;
    function onMove(event) {
      lastX = event.clientX; lastY = event.clientY;
      if (card && event.composedPath().includes(host)) { clearTimeout(hideTimer); return; }
      if (!frame) frame = requestAnimationFrame(check);
    }
    const inside = range => [...range.getClientRects()].some(rect => lastX >= rect.left - 1 && lastX <= rect.right + 1 && lastY >= rect.top - 1 && lastY <= rect.bottom + 1);
    function hit() {
      const caret = document.caretPositionFromPoint?.(lastX, lastY), node = caret ? caret.offsetNode : document.caretRangeFromPoint?.(lastX, lastY)?.startContainer;
      if (!node || node.nodeType !== Node.TEXT_NODE) return null;
      for (const list of entries.values()) for (const entry of list) {
        for (const [range, side] of [[entry.source, "source"], [entry.pair, "pair"]]) {
          if (!range || !range.intersectsNode(node) || !inside(range)) continue;
          return { entry, side };
        }
      }
      return null;
    }
    function check() {
      frame = 0;
      const found = hit();
      if (found?.entry === hovered) { if (found.side === "source") clearTimeout(hideTimer); return; }
      if (!found) { if (hovered) { clearTimeout(showTimer); hideTimer = setTimeout(unhover, 200); } return; }
      unhover(); hovered = found.entry;
      marks.hot.add(found.entry.source); if (found.entry.pair) marks.hot.add(found.entry.pair);
      if (found.side === "source") showTimer = setTimeout(() => showCard(found.entry), 220);
    }
    function unhover() {
      clearTimeout(showTimer); clearTimeout(hideTimer);
      marks?.hot.clear(); hovered = null; hideCard();
    }
    function hideSoon() { if (hovered) unhover(); }

    // ---- the meaning card (same look as the selection card) ----
    let host, card;
    const STYLE = `
      :host { all: initial; }
      * { box-sizing: border-box; }
      .card { --card: #fff; --ink: #232B4A; --muted: #6B7491; --line: #E3E7F2; --blue: #2845D6; --blue-soft: #EBEFFD; --ok: #1F9D6B;
        position: fixed; max-width: min(300px, calc(100vw - 16px)); min-width: 160px; background: var(--card); color: var(--ink); border: 1px solid var(--line); border-radius: 12px;
        box-shadow: 0 1px 2px rgba(35,43,74,.06), 0 14px 32px -12px rgba(35,43,74,.32); padding: 9px 8px 9px 12px; display: flex; align-items: flex-start; gap: 8px;
        font: 14px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif; opacity: 0; transform: translateY(3px); transition: opacity .15s ease, transform .15s ease; }
      @media (prefers-color-scheme: dark) { .card { --card: #1A2036; --ink: #E8ECF8; --muted: #9AA3BE; --line: #2A3250; --blue: #7C90F2; --blue-soft: #222C55; --ok: #3CC48C; } }
      @media (prefers-reduced-motion: reduce) { .card { transition: none; } }
      .card[hidden] { display: none; }
      .card.on { opacity: 1; transform: none; }
      .body { flex: 1; min-width: 0; }
      .word { font-weight: 700; font-size: 15px; line-height: 1.3; overflow-wrap: anywhere; }
      .meaning { color: var(--blue); font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; }
      button { font: inherit; color: var(--muted); border: 0; background: none; padding: 0; margin: 0; cursor: pointer; width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; flex: none; }
      button:hover { background: var(--blue-soft); color: var(--blue); }
      button.done, button.done:hover { color: var(--ok); background: none; }
      button svg { width: 15px; height: 15px; }
    `;
    const COPY = `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/></g></svg>`;
    const CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2 8.8-9.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    function build() {
      if (host?.isConnected) return;
      host = document.createElement("translocal-word");
      host.setAttribute("translate", "no"); host.className = "notranslate";
      host.style.cssText = "all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;z-index:2147483646!important;";
      const shadow = host.attachShadow({ mode: "closed" });
      shadow.innerHTML = `<style>${STYLE}</style><div class="card" role="tooltip" hidden><div class="body"><div class="word"></div><div class="meaning"></div></div><button type="button" title="${copyLabel()}" aria-label="${copyLabel()}">${COPY}</button></div>`;
      card = shadow.querySelector(".card");
      card.addEventListener("mouseenter", () => clearTimeout(hideTimer));
      card.addEventListener("mouseleave", () => { hideTimer = setTimeout(unhover, 200); });
      card.querySelector("button").addEventListener("click", copy);
      document.documentElement.append(host);
    }
    let shownEntry = null;
    function showCard(entry) {
      if (hovered !== entry) return;
      build(); shownEntry = entry;
      card.querySelector(".word").textContent = entry.phrase;
      card.querySelector(".meaning").textContent = entry.meaning;
      const button = card.querySelector("button"); button.innerHTML = COPY; button.classList.remove("done");
      card.hidden = false; card.classList.remove("on");
      const rects = [...entry.source.getClientRects()], rect = rects.find(item => lastY >= item.top - 1 && lastY <= item.bottom + 1) || entry.source.getBoundingClientRect();
      const width = card.offsetWidth, height = card.offsetHeight, gap = 6;
      const top = rect.bottom + gap + height <= innerHeight - 8 ? rect.bottom + gap : Math.max(8, rect.top - gap - height);
      card.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + "px";
      card.style.top = top + "px";
      requestAnimationFrame(() => card.classList.add("on"));
    }
    function hideCard() { if (card) { card.hidden = true; card.classList.remove("on"); } shownEntry = null; }
    async function copy(event) {
      event.stopPropagation();
      if (!shownEntry) return;
      const text = `${shownEntry.phrase}  ${shownEntry.meaning}`, button = event.currentTarget;
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch {
        const box = document.createElement("textarea"); box.value = text; box.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
        card.append(box); box.select(); try { ok = document.execCommand("copy"); } catch { /* not allowed */ } box.remove();
      }
      if (ok) { button.innerHTML = CHECK; button.classList.add("done"); }
    }

    return { supported, set, remove, clear, count, stale };
  }
  globalThis.TranslocalWords = { create, locate, squeezed };
})();
