// Selection translation. Select text on a page and a small Translocal button
// appears next to it; nothing is sent until it is clicked. A word or short
// phrase is looked up like a dictionary (pronunciation, meanings by part of
// speech, the meaning in this sentence); a longer selection is translated.
// Runs on every http(s) page, so it stays small and does nothing until text is
// selected; the page translator (content.js) is still injected only on click.
(() => {
  if (globalThis.__translocalSelection) return;
  globalThis.__translocalSelection = true;
  const core = globalThis.CodexTranslatorCore;
  if (!core?.selectionKind || window.top !== window) return;
  // Interface language (i18n.js): the card's own words only, never the translation in it.
  const T = (text, ...values) => globalThis.TranslocalI18n?.T(text, ...values) ?? text.replace(/\{(\d)\}/g, (_, n) => values[n] ?? "");
  const instance = globalThis.__translocalInstance ||= crypto.randomUUID?.() || [...crypto.getRandomValues(new Uint32Array(4))].map(value => value.toString(16)).join("");
  const MAX_SELECTION = 4000;
  const SAVED = ["selectionTranslate", "engine", "model", "targetLanguage", "engineLabel", "modelLabels"];
  let settings = { selectionTranslate: true, targetLanguage: "zh-CN" };
  chrome.storage.local.get(SAVED).then(values => { settings = { ...settings, ...values }; if (settings.selectionTranslate === false) hide(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of SAVED) if (changes[key]) settings[key] = changes[key].newValue;
    if (settings.selectionTranslate === false) hide();
  });
  // An extension update or reload cuts this script off from the extension.
  const alive = () => { try { return Boolean(chrome.runtime?.id); } catch { return false; } };

  let host, shadow, dot, card, range = null, picked = "", open = false, lookupId = 0, nextItem = 0, used = false, frame = 0, current = null;
  const LOGO = `<svg viewBox="0 0 124 124" aria-hidden="true"><rect width="124" height="124" rx="34" fill="#2845D6"/><g transform="translate(62 62) scale(.7)" fill="none" stroke-linecap="round" stroke-linejoin="round"><g color="#fff"><path stroke="currentColor" stroke-width="18" d="M0 -48 V -28 A 28 28 0 0 0 28 0 H 34"/><path fill="currentColor" stroke="currentColor" stroke-width="8" d="M34 -17 L53 0 L34 17 Z"/></g><g color="#A9B5F0" transform="rotate(180)"><path stroke="currentColor" stroke-width="18" d="M0 -48 V -28 A 28 28 0 0 0 28 0 H 34"/><path fill="currentColor" stroke="currentColor" stroke-width="8" d="M34 -17 L53 0 L34 17 Z"/></g></g></svg>`;
  const ICON = {
    speak: `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></g></svg>`,
    copy: `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/></g></svg>`,
    check: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2 8.8-9.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    close: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`
  };
  // Blue for actions, light blue for translation, red only for problems; no black.
  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .wrap { --card: #fff; --ink: #232B4A; --muted: #6B7491; --line: #E3E7F2; --blue: #2845D6; --blue-soft: #EBEFFD; --light: #A9B5F0; --ok: #1F9D6B; --hl: rgba(40,69,214,.14); --err: #D9434B; --err-soft: #FDECEC; --bar: rgba(169,181,240,.45); --bar-2: rgba(169,181,240,.16);
      font: 14px/1.55 -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif; color: var(--ink); }
    @media (prefers-color-scheme: dark) { .wrap { --card: #1A2036; --ink: #E8ECF8; --muted: #9AA3BE; --line: #2A3250; --blue: #7C90F2; --blue-soft: #222C55; --ok: #3CC48C; --hl: rgba(124,144,242,.28); --err-soft: #3E1E22; --bar: rgba(124,144,242,.4); --bar-2: rgba(124,144,242,.14); } }
    button { font: inherit; color: inherit; border: 0; background: none; padding: 0; margin: 0; cursor: pointer; }
    button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
    .dot { position: fixed; width: 28px; height: 28px; border-radius: 9px; box-shadow: 0 1px 2px rgba(35,43,74,.12), 0 6px 16px -6px rgba(35,43,74,.4); transition: transform .15s ease; transform: scale(.6); opacity: 0; }
    .dot.on { transform: scale(1); opacity: 1; transition: transform .2s cubic-bezier(.3,1.5,.5,1), opacity .12s; }
    .dot:hover { transform: scale(1.08); }
    .dot svg { width: 100%; height: 100%; display: block; }
    .card { position: fixed; width: min(380px, calc(100vw - 16px)); max-height: min(440px, calc(100vh - 16px)); overflow: auto; background: var(--card); border: 1px solid var(--line); border-radius: 14px;
      box-shadow: 0 1px 2px rgba(35,43,74,.06), 0 16px 40px -12px rgba(35,43,74,.32); padding: 12px 14px 10px; opacity: 0; transform: translateY(4px); transition: opacity .18s ease, transform .18s ease; }
    .card.on { opacity: 1; transform: none; }
    .card.wide { width: min(460px, calc(100vw - 16px)); }
    .head { display: flex; align-items: flex-start; gap: 8px; }
    .head .word { flex: 1; min-width: 0; font-weight: 700; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
    .head .label { flex: 1; min-width: 0; font-size: 12px; color: var(--muted); padding-top: 3px; }
    .ph { display: block; font-weight: 400; font-size: 13px; color: var(--muted); margin-top: 2px; }
    .tool { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; color: var(--muted); flex: none; }
    .tool:hover { background: var(--blue-soft); color: var(--blue); }
    .tool svg { width: 17px; height: 17px; }
    .senses { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 6px; }
    .senses li { display: flex; gap: 8px; align-items: baseline; }
    .pos { flex: none; font-size: 11.5px; font-weight: 600; color: var(--blue); background: var(--blue-soft); border-radius: 6px; padding: 1px 6px; font-style: italic; }
    .here { margin-top: 10px; padding: 8px 10px; border-radius: 10px; background: var(--blue-soft); }
    .here b { display: block; font-size: 11.5px; color: var(--blue); font-weight: 600; margin-bottom: 1px; }
    .here .meaning { font-weight: 600; }
    .here .src { margin-top: 6px; font-size: 13px; line-height: 1.55; color: var(--muted); overflow-wrap: anywhere; }
    .here .dst { margin-top: 3px; font-size: 13.5px; line-height: 1.6; overflow-wrap: anywhere; }
    .here .bars { margin-top: 8px; }
    .hl { background: var(--hl); color: var(--blue); font-weight: 600; border-radius: 4px; padding: 0 2px; }
    .text { margin-top: 6px; font-size: 15px; line-height: 1.65; overflow-wrap: anywhere; white-space: pre-wrap; }
    .fade { animation: fade .35s ease both; }
    @keyframes fade { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
    .bars { margin-top: 10px; display: grid; gap: 9px; }
    .bars span { display: block; height: 10px; border-radius: 999px; background: linear-gradient(90deg, var(--bar-2) 0%, var(--bar) 50%, var(--bar-2) 100%); background-size: 200% 100%; animation: shimmer 1.1s linear infinite; }
    @keyframes shimmer { from { background-position: 0% 0; } to { background-position: -200% 0; } }
    @media (prefers-reduced-motion: reduce) { .bars span, .fade { animation: none; } .card, .dot { transition: none; } }
    .err { margin-top: 10px; padding: 8px 10px; border-radius: 10px; background: var(--err-soft); color: var(--err); font-size: 13px; }
    .foot { display: flex; align-items: center; gap: 6px; margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--line); color: var(--muted); font-size: 11.5px; }
    .foot .who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .foot .logo { width: 16px; height: 16px; border-radius: 4px; flex: none; }
    .foot .tool { width: 26px; height: 26px; }
    .foot .tool svg { width: 15px; height: 15px; }
    /* Copied: the button turns into a green check with "已复制" beside it for a moment. */
    .foot .copied { flex: none; color: var(--ok); font-weight: 600; animation: fade .2s ease both; }
    .foot .copied.bad { color: var(--err); }
    .foot .tool.done, .foot .tool.done:hover { color: var(--ok); background: none; }
  `;
  function build() {
    if (host?.isConnected) return;
    host = document.createElement("translocal-selection");
    host.setAttribute("translate", "no"); host.className = "notranslate";
    host.style.cssText = "all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;z-index:2147483647!important;";
    shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `<style>${STYLE}</style><div class="wrap"><button class="dot" type="button" title="${T("Translocal 翻译选中的文字")}" aria-label="${T("翻译选中的文字")}" hidden>${LOGO}</button><div class="card" role="dialog" aria-label="${T("Translocal 划词翻译")}" hidden></div></div>`;
    dot = shadow.querySelector(".dot"); card = shadow.querySelector(".card");
    // Keep the page's selection when the button is pressed.
    dot.addEventListener("mousedown", event => { event.preventDefault(); event.stopPropagation(); });
    dot.addEventListener("click", event => { event.stopPropagation(); lookup(); });
    card.addEventListener("click", onCardClick);
    document.documentElement.append(host);
  }
  const ours = event => host && event.composedPath().includes(host);
  function editable(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return Boolean(el?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'));
  }
  // The selection after a mouse or keyboard selection settles.
  function onSelect(event) {
    if (ours(event) || settings.selectionTranslate === false || !alive()) return;
    setTimeout(() => {
      const selection = getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount) { if (!open) hide(); return; }
      const text = selection.toString();
      if (!core.selectionKind(text) || editable(selection.anchorNode) || editable(selection.focusNode)) { if (!open) hide(); return; }
      if (open) close();
      range = selection.getRangeAt(0).cloneRange(); picked = text;
      showDot();
    }, 0);
  }
  function rangeRect() {
    if (!range) return null;
    const rects = [...range.getClientRects()].filter(rect => rect.width || rect.height);
    const box = range.getBoundingClientRect();
    return rects.length || box.width || box.height ? { last: rects.at(-1) || box, box } : null;
  }
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  function place() {
    frame = 0;
    const rect = rangeRect();
    if (!rect) { if (!open) hide(); return; }
    if (!dot.hidden) {
      dot.style.left = clamp(rect.last.right + 4, 4, innerWidth - 32) + "px";
      dot.style.top = clamp(rect.last.bottom + 4, 4, innerHeight - 32) + "px";
    }
    if (open) {
      const width = card.offsetWidth, height = card.offsetHeight, gap = 8;
      const below = rect.box.bottom + gap, above = rect.box.top - gap - height;
      const top = below + height <= innerHeight - 8 || above < 8 ? below : above;
      card.style.left = clamp(rect.box.left, 8, innerWidth - width - 8) + "px";
      card.style.top = clamp(top, 8, Math.max(8, innerHeight - height - 8)) + "px";
    }
  }
  const schedule = () => { if (!frame && (open || (dot && !dot.hidden))) frame = requestAnimationFrame(place); };
  function showDot() {
    build();
    dot.hidden = false; dot.classList.remove("on"); place();
    requestAnimationFrame(() => dot.classList.add("on"));
  }
  function hide() {
    if (!dot) return;
    dot.hidden = true; dot.classList.remove("on");
    if (open) close();
    range = null;
  }
  function close() {
    open = false; lookupId++;
    card.hidden = true; card.classList.remove("on"); card.replaceChildren();
    globalThis.speechSynthesis?.cancel?.();
  }

  // The sentence around the selection, for the meaning in context.
  function around(selected) {
    const start = selected.startContainer.nodeType === 1 ? selected.startContainer : selected.startContainer.parentElement;
    const block = start?.closest("p,li,td,th,dd,dt,blockquote,figcaption,h1,h2,h3,h4,h5,h6,pre,div,section,article") || document.body;
    const before = document.createRange(), after = document.createRange();
    try {
      before.selectNodeContents(block); before.setEnd(selected.startContainer, selected.startOffset);
      after.selectNodeContents(block); after.setStart(selected.endContainer, selected.endOffset);
    } catch { return { before: "", after: "", head: "", tail: "" }; }
    // Whitespace collapsed but not trimmed, so "coding " + "interview" keeps its space.
    const squash = value => value.replace(/\s+/g, " ");
    let head = squash(before.toString()), tail = squash(after.toString());
    const stop = /[.!?。！？](?=\s|$)|[。！？]/g;
    const ends = [...head.matchAll(stop)].at(-1);
    if (ends) head = head.slice(ends.index + 1);
    head = head.replace(/^\s+/, "");
    const next = stop.exec(tail);
    if (next) tail = tail.slice(0, next.index + 1);
    tail = tail.replace(/\s+$/, "");
    // A very long sentence: keep up to 300 characters on each side.
    if (head.length > 300) head = "…" + head.slice(-300);
    if (tail.length > 300) tail = tail.slice(0, 300) + "…";
    return { before: head.trim().slice(-240), after: tail.trim().slice(0, 240), head, tail };
  }
  function speechLanguage(text) {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja-JP";
    if (/\p{Script=Hangul}/u.test(text)) return "ko-KR";
    if (/\p{Script=Han}/u.test(text)) return "zh-CN";
    const page = document.documentElement.lang;
    return page && !/^(zh|ja|ko)/i.test(page) ? page : "en-US";
  }

  async function lookup() {
    if (!range || !alive()) return;
    const text = picked.length > MAX_SELECTION ? picked.slice(0, MAX_SELECTION) : picked;
    const kind = core.selectionKind(text), clean = core.cleanSelection(text);
    if (!kind) return;
    const id = ++lookupId, context = around(range);
    const targetLanguage = core.lookupLanguage(clean, settings.targetLanguage || "zh-CN");
    const parts = kind === "word" ? [clean] : core.splitText(core.normalize(text), 600);
    const items = parts.map((part, index) => ({ id: `b${++nextItem}`, text: part, kind: kind === "word" ? "word" : "article", contextTitle: core.normalize(document.title).slice(0, 240),
      contextBefore: index ? parts[index - 1].slice(-240) : context.before, contextAfter: parts[index + 1]?.slice(0, 240) ?? context.after }));
    // The sentence around a word, with the word in <b>…</b>: the local connector
    // keeps bold words marked in translations, so its translation comes back
    // with the matching words marked too.
    let sentence = "";
    if (kind === "word" && (context.head.trim() || context.tail.trim())) {
      const selected = text.replace(/\s+/g, " "), at = selected.indexOf(clean);
      const marked = at < 0 ? `<b>${clean}</b>` : selected.slice(0, at) + `<b>${clean}</b>` + selected.slice(at + clean.length);
      const whole = core.normalize(context.head + marked + context.tail);
      // Text that already shows a literal <b> would be ambiguous.
      if (core.stripMarks(whole) === core.normalize(context.head + (at < 0 ? clean : selected) + context.tail) && whole.length <= 1200) sentence = whole;
    }
    if (sentence) items.push({ id: `b${++nextItem}`, text: sentence, kind: "article", contextTitle: core.normalize(document.title).slice(0, 240), contextBefore: "", contextAfter: "" });
    const state = { id, kind, word: clean, items, sentence, results: new Map(), error: "", truncated: picked.length > MAX_SELECTION };
    current = state;
    if (!icons[settings.engine || "codex"]) loadIcon(settings.engine || "codex");
    open = true; dot.hidden = true; dot.classList.remove("on");
    card.hidden = false; card.classList.toggle("wide", kind !== "word"); render(state); place();
    requestAnimationFrame(() => card.classList.add("on"));
    used = true;
    try {
      const response = await chrome.runtime.sendMessage({ type: "translateStream", runId: globalThis.__translocalLookupRun?.() || `${instance}:1`, slot: "lookup", engine: settings.engine || "codex", model: settings.model, targetLanguage, foreground: true, items,
        context: { scope: "article", title: core.normalize(document.title).slice(0, 500), headings: "", previous: [], glossary: [] } });
      if (state.id !== lookupId) return;
      if (!response?.ok) throw new Error(response?.error || "翻译失败。");
      for (const item of response.translations || []) accept(state, item, response);
      if (state.results.size < items.length) throw new Error("部分文字缺少译文，请再试一次。");
    } catch (error) {
      if (state.id !== lookupId) return;
      state.error = explain(error); render(state); place();
    }
  }
  function accept(state, item, meta = {}) {
    if (!state.items.some(part => part.id === item?.id) || state.results.has(item.id) || typeof item.text !== "string") return;
    state.results.set(item.id, item.text);
    if (typeof meta.model === "string") state.model = meta.model;
    render(state); place();
  }
  function explain(error) {
    const text = String(error?.message || error || "");
    if (/Extension context invalidated|Receiving end does not exist|message port closed/i.test(text)) return T("插件刚更新过，请刷新这个网页再试。");
    if (/没有安装本地连接/.test(text)) return T("还没有安装本地连接。点浏览器右上角的 Translocal 图标，按提示安装。");
    return T(text.slice(0, 300) || "翻译失败，请再试一次。");
  }
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "translationChunk" && message.lookup && current?.id === lookupId) accept(current, message.item, message);
  });

  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const tool = (name, label) => { const button = el("button", "tool"); button.type = "button"; button.dataset.action = name; button.title = label; button.setAttribute("aria-label", label); button.innerHTML = ICON[name]; return button; };
  // Text with <b>…</b> marks: the marked words are highlighted; broken marks are dropped.
  function highlighted(className, text) {
    const line = el("div", className);
    const pieces = core.parseMarked(text) || [{ text: core.stripMarks(text), bold: false }];
    for (const piece of pieces) line.append(piece.bold ? el("mark", "hl", piece.text) : document.createTextNode(piece.text));
    return line;
  }
  // Footer: the engine's icon and a readable model name ("GPT‑6.1 Terra").
  const icons = {}, iconLoading = new Set();
  function loadIcon(engine) {
    if (iconLoading.has(engine)) return;
    iconLoading.add(engine);
    chrome.runtime.sendMessage({ type: "engineIcon", engine }).then(result => {
      if (!result?.icon) return;
      icons[engine] = result.icon;
      if (current && current.results.size === current.items.length) render(current);
    }).catch(() => {});
  }
  function modelName(id) {
    const labels = settings.modelLabels || {};
    return labels[id] || labels[settings.model] || id || settings.model || settings.engineLabel || "Agent";
  }
  function render(state) {
    const done = state.results.size === state.items.length, children = [];
    const head = el("div", "head");
    if (state.kind === "word") {
      const word = el("div", "word", state.word);
      const entryText = state.results.get(state.items[0].id), entry = entryText == null ? null : core.parseEntry(entryText);
      if (entry?.phonetic) word.append(el("span", "ph", entry.phonetic));
      head.append(word);
      if ("speechSynthesis" in window) head.append(tool("speak", T("朗读")));
      head.append(tool("close", T("关闭")));
      children.push(head);
      if (entry) {
        const list = el("ul", "senses" + (state.entryShown ? "" : " fade"));
        for (const sense of entry.senses) { const line = el("li"); if (sense.pos) line.append(el("span", "pos", sense.pos)); line.append(el("span", "", sense.text)); list.append(line); }
        if (entry.senses.length) children.push(list);
        // In this sentence: the meaning, then the sentence and its translation with the word highlighted.
        if (entry.context || state.sentence) {
          const here = el("div", "here" + (state.entryShown ? "" : " fade"));
          here.append(el("b", "", T("在这句话里")));
          if (entry.context) here.append(el("div", "meaning", entry.context));
          if (state.sentence) {
            here.append(highlighted("src", state.sentence));
            const translated = state.results.get(state.items[1].id);
            if (translated != null) { here.append(highlighted("dst" + (state.sentenceShown ? "" : " fade"), translated)); state.sentenceShown = true; }
            else if (!state.error) { const bar = el("div", "bars"); bar.append(el("span")); here.append(bar); }
          }
          children.push(here);
        }
        state.entryShown = true;
      }
    } else {
      head.append(el("div", "label", T("译文")), tool("close", T("关闭")));
      children.push(head);
      const leading = [];
      for (const part of state.items) { const value = state.results.get(part.id); if (value == null) break; leading.push(value); }
      if (leading.length) children.push(el("div", "text" + (state.shown ? "" : " fade"), leading.join(" ")));
      if (leading.length) state.shown = true;
    }
    if (!done && !state.error && !(state.kind === "word" && state.results.has(state.items[0].id))) {
      const bars = el("div", "bars");
      const lines = state.kind === "word" ? ["62%", "88%"] : state.items.length > 1 || state.items[0].text.length > 90 ? ["100%", "100%", "64%"] : ["100%", "58%"];
      for (const width of lines) { const bar = el("span"); bar.style.width = width; bars.append(bar); }
      children.push(bars);
    }
    if (state.error) children.push(el("div", "err", state.error));
    if (done) {
      const foot = el("div", "foot");
      const who = el("span", "who");
      const engine = settings.engine || "codex";
      if (icons[engine]) { const logo = el("img", "logo"); logo.src = icons[engine]; logo.alt = ""; who.append(logo); }
      else loadIcon(engine);
      who.append(document.createTextNode(modelName(state.model) + (state.truncated ? T(" · 只翻译了前 {0} 字", MAX_SELECTION) : "")));
      foot.append(who);
      foot.append(tool("copy", T("复制")));
      children.push(foot);
    }
    card.replaceChildren(...children);
  }
  async function onCardClick(event) {
    event.stopPropagation();
    const button = event.target.closest("[data-action]"); if (!button || !current) return;
    const action = button.dataset.action;
    if (action === "close") { hide(); return; }
    if (action === "speak") {
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(current.word); utterance.lang = speechLanguage(current.word);
      speechSynthesis.speak(utterance); return;
    }
    if (action === "copy") {
      const text = current.kind === "word"
        ? [current.word, current.results.get(current.items[0].id) || "", current.sentence && core.stripMarks(current.sentence), current.sentence && core.stripMarks(current.results.get(current.items[1].id) || "")].filter(Boolean).join("\n")
        : current.items.map(part => current.results.get(part.id) || "").join(" ");
      copied(button, await copy(text));
    }
  }
  // http pages have no navigator.clipboard: fall back to a hidden text box.
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback below */ }
    const box = document.createElement("textarea");
    box.value = text; box.setAttribute("readonly", ""); box.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
    shadow.append(box); box.select();
    let done = false; try { done = document.execCommand("copy"); } catch { /* not allowed */ }
    box.remove(); return done;
  }
  let copyTimer;
  function copied(button, ok) {
    const foot = button.closest(".foot");
    let note = foot.querySelector(".copied");
    if (!note) { note = el("span", "copied"); note.setAttribute("role", "status"); button.before(note); }
    note.textContent = ok ? T("已复制") : T("复制失败，请手动选择文字");
    note.classList.toggle("bad", !ok);
    if (ok) { button.innerHTML = ICON.check; button.classList.add("done"); }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { note.remove(); button.innerHTML = ICON.copy; button.classList.remove("done"); }, 1500);
  }

  addEventListener("mouseup", onSelect, true);
  addEventListener("keyup", event => { if (event.shiftKey || event.key === "Shift") onSelect(event); }, true);
  addEventListener("mousedown", event => { if (!ours(event) && (open || (dot && !dot.hidden))) hide(); }, true);
  addEventListener("keydown", event => { if (event.key === "Escape" && (open || (dot && !dot.hidden))) hide(); }, true);
  document.addEventListener("selectionchange", () => { if (!open && dot && !dot.hidden && getSelection()?.isCollapsed) hide(); });
  addEventListener("scroll", schedule, { capture: true, passive: true });
  addEventListener("resize", schedule, { passive: true });
  // The page's lookups share its session in the local connector: free it when the page goes away.
  addEventListener("pagehide", () => { if (used && alive()) chrome.runtime.sendMessage({ type: "pageClosed", page: instance }).catch(() => {}); });
})();
