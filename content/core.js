(() => {
  // Shared deterministic limits and batching, also exercised by the Node tests.
  const MAX_ITEMS = 240;
  const MAX_TEXT = 12_000;
  const MAX_BATCH = 48_000;
  function normalize(text) { return String(text || "").replace(/\s+/g, " ").trim(); }
  function splitText(text, limit = MAX_TEXT) {
    const parts = [];
    let rest = text;
    while (rest.length > limit) {
      let end = rest.lastIndexOf(" ", limit);
      const punctuation = [...rest.slice(0, limit).matchAll(/[.!?。！？；;](?:\s|$)/g)].at(-1);
      if (punctuation && punctuation.index >= limit * .6) end = punctuation.index + 1;
      if (end < limit / 2) end = limit;
      // Avoid cutting a UTF-16 surrogate pair.
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--;
      parts.push(rest.slice(0, end).trim());
      rest = rest.slice(end).trim();
    }
    if (rest) parts.push(rest);
    return parts;
  }
  function createBatches(blocks) {
    // An article that fits is always sent as one request. For long articles,
    // prefer a section boundary in the latter half of a chunk.
    const batches = [];
    let remaining = [...blocks];
    while (remaining.length) {
      let length = 0, count = 0;
      while (count < remaining.length && count < MAX_ITEMS &&
        length + remaining[count].text.length <= MAX_BATCH) {
        length += remaining[count++].text.length;
      }
      if (!count) throw new Error("段落超出单次翻译长度限制。");
      if (count < remaining.length) {
        for (let i = count - 1; i >= Math.floor(count / 2); i--) {
          if (remaining[i].heading) { count = i; break; }
        }
      }
      batches.push(remaining.slice(0, count));
      remaining = remaining.slice(count);
    }
    return batches;
  }
  // Bold words inside a paragraph travel to the AI as <b>…</b> and come back
  // the same way. segments: the paragraph's text pieces in page order, each
  // {text, bold}. A paragraph that is all bold, has no bold, or already
  // contains a literal <b> or </b> is sent as plain text.
  const MARK = /<(\/?)(?:b|strong)>/gi;
  function markSegments(segments) {
    const plain = normalize(segments.map(segment => segment.text).join(" "));
    const bold = segments.some(segment => segment.bold), all = segments.every(segment => segment.bold);
    if (!bold || all || /<\/?(?:b|strong)>/i.test(plain)) return { text: plain, plain, marked: false };
    const groups = [];
    for (const segment of segments) {
      const last = groups.at(-1);
      if (last && last.bold === segment.bold) last.text += " " + segment.text;
      else groups.push({ text: segment.text, bold: segment.bold });
    }
    const text = normalize(groups.map(group => group.bold ? `<b>${normalize(group.text)}</b>` : group.text).join(" "));
    return { text, plain, marked: true };
  }
  function stripMarks(text) { return String(text || "").replace(MARK, ""); }
  // Like splitText, but every piece keeps its own <b>…</b> pairs closed, so a
  // bold phrase cut in two reaches the AI as two closed pairs.
  function splitMarked(text, limit = MAX_TEXT) {
    const parts = splitText(text, limit);
    for (let i = 0; i < parts.length - 1; i++) {
      const cut = /<\/?b?$/.exec(parts[i]);
      if (cut) { parts[i] = parts[i].slice(0, cut.index).trimEnd(); parts[i + 1] = cut[0] + parts[i + 1]; }
    }
    let open = false;
    return parts.map(part => {
      let piece = open ? "<b>" + part : part;
      for (const match of piece.matchAll(/<(\/?)b>/g)) open = !match[1];
      if (open) piece += "</b>";
      return piece.replace(/<b>\s*<\/b>/g, "").trim();
    }).filter(part => stripMarks(part).trim());
  }
  // The translation as [{text, bold}], or null when its tags are unbalanced
  // or nested (the caller then shows it as plain text).
  function parseMarked(output) {
    const pieces = [];
    let open = false, last = 0;
    for (const match of String(output).matchAll(MARK)) {
      const closing = match[1] === "/";
      if (closing !== open) return null;
      if (match.index > last) pieces.push({ text: output.slice(last, match.index), bold: open });
      open = !closing; last = match.index + match[0].length;
    }
    if (open) return null;
    if (last < output.length) pieces.push({ text: output.slice(last), bold: false });
    return pieces.filter(piece => piece.text);
  }
  // Selected text on a page. A single word or a short phrase (up to three
  // words, or up to six CJK characters, without sentence punctuation) is looked
  // up like a dictionary; anything longer is translated as a sentence.
  const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const EDGE = /^[\s"'“”‘’«»()（）\[\]【】「」『』<>《》.,;:!?。，、；：！？…—–-]+|[\s"'“”‘’«»()（）\[\]【】「」『』<>《》.,;:!?。，、；：！？…—–-]+$/g;
  function cleanSelection(text) { return normalize(text).replace(EDGE, ""); }
  function selectionKind(text) {
    const value = cleanSelection(text);
    if (!value || !/\p{L}/u.test(value)) return null;
    if (/[!?。！？;；,，:：]|\.\s/.test(value)) return "sentence";
    const words = value.split(" ").length;
    if (CJK.test(value)) return words <= 2 && [...value.replace(/\s/g, "")].length <= 6 ? "word" : "sentence";
    return words <= 3 && value.length <= 48 ? "word" : "sentence";
  }
  // Text already in the target language is looked up / translated into English.
  function lookupLanguage(text, target = "zh-CN") {
    const value = String(text || "");
    if (target.startsWith("zh") && /\p{Script=Han}/u.test(value) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value) && !/[A-Za-z]{2,}/.test(value)) return "en";
    if (target === "ja" && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value)) return "en";
    if (target === "ko" && /\p{Script=Hangul}/u.test(value)) return "en";
    return target;
  }
  // A dictionary entry from the engine: an optional pronunciation line
  // (/…/ or […]), one line per part of speech ("n. 意思；意思"), and a last
  // line "= …" with the meaning in this sentence. An older local connector
  // answers with a plain translation, which becomes a single meaning.
  function parseEntry(raw) {
    const entry = { phonetic: "", senses: [], context: "" };
    for (const line of String(raw || "").split(/\n+/).map(value => value.trim()).filter(Boolean)) {
      if (!entry.phonetic && !entry.senses.length && line.length <= 80 && /^[/[].*[/\]]$/.test(line)) { entry.phonetic = line; continue; }
      const context = /^[=＝]\s*(.+)$/.exec(line);
      if (context) { entry.context = context[1].trim(); continue; }
      const sense = /^((?:[a-z]{1,6}\.\s*(?:[&/,]\s*)?)+)\s*(\S.*)$/i.exec(line);
      if (sense) entry.senses.push({ pos: sense[1].trim(), text: sense[2].trim() });
      else entry.senses.push({ pos: "", text: line });
    }
    return entry;
  }
  globalThis.CodexTranslatorCore = { MAX_ITEMS, MAX_TEXT, MAX_BATCH, normalize, splitText, createBatches, markSegments, stripMarks, splitMarked, parseMarked, cleanSelection, selectionKind, lookupLanguage, parseEntry };
})();
