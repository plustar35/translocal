// Interface language: Chinese (default) or English. The plugin is written in
// Chinese; this table turns each Chinese line into English. Keys with {0}, {1}
// match any text in that place. In the popup and the settings page every text
// and label is switched as it appears (watch()); page scripts call T() directly.
(() => {
  if (globalThis.TranslocalI18n) return;
  const EN = {
    // popup
    "点击翻译": "Click to translate",
    "设置": "Settings",
    "设置（本地连接有新版本）": "Settings (connector update available)",
    "选择翻译模型": "Choose a translation model",
    "翻译模型": "Translation model",
    "翻译模型：{0}": "Translation model: {0}",
    "翻译成": "Translate into",
    "安装其他本地 Agent": "Install another local Agent",
    "正在查找本地 Agent": "Looking for local Agents",
    "未登录或未填 API Key": "Not signed in or no API key",
    "找到 {0}，还不可用": "Found {0}, not usable yet",
    "其他工具": "Other tools",
    "重新检查": "Check again",
    "安装": "Install",
    "没找到能用的本地 Agent": "No usable local Agent found",
    "没找到能用的本地 Agent。": "No usable local Agent found.",
    "Translocal 复用你本地电脑上的 Agent 进行翻译，支持以下 {0} 种：": "Translocal translates with the AI Agent already on your computer. It works with these {0}:",
    "其他安装方式": "Other ways to install",
    "去安装": "Install",
    "正在安装 {0}": "Installing {0}",
    "一般不到 1 分钟；关掉这个窗口也会继续装": "Usually under a minute. It keeps going if you close this window",
    "{0} 没装上：{1}": "{0} was not installed: {1}",
    "请刷新网页后再打开": "Reload the page, then open again",
    "这个页面不能翻译": "This page can't be translated",
    "已下载": "Downloaded",
    "正在获取安装包": "Getting the installer",
    "正在获取安装包…": "Getting the installer…",
    "正在下载": "Downloading",
    "下载没完成，请重新下载": "The download didn't finish. Please download again",
    "下载安装程序": "Download installer",
    "在下载文件夹里双击它，一路点\"继续\"，输入电脑密码": "Double-click it in Downloads, click \"Continue\" through each step, and enter your Mac password",
    "在访达里找到它": "Show in Finder",
    "如果提示\"无法验证开发者\"：打开": "If macOS says it \"cannot verify the developer\": open",
    "系统设置 → 隐私与安全性": "System Settings → Privacy & Security",
    "，点\"仍要打开\"": " and click \"Open Anyway\"",
    "装好后回到这里，会自动连上": "Come back here after installing. It connects by itself",
    "本地连接需要更新": "The local connector needs an update",
    "还差一步：安装本地连接": "One more step: install the local connector",
    "下载新版": "Download new version",
    "重新下载": "Download again",
    "正在下载安装包": "Downloading the installer",
    "等待安装完成": "Waiting for the install to finish",
    "安装程序的下载地址还没设置。": "The installer download link is not set yet.",
    "找到 {0} 个能用的本地 Agent": "Found {0} usable local Agents",
    "找到 1 个能用的本地 Agent": "Found 1 usable local Agent",
    "推荐": "Recommended",
    "可用": "Ready",
    "{0}（推荐）": "{0} (recommended)",
    "{0} 模型": "{0} model",
    "用 {0} 开始": "Start with {0}",
    "插件后台是旧版，请在设置里重新加载插件。": "The plugin background is out of date. Reload the plugin in Settings.",
    "准备失败": "Preparation failed",
    "正在准备 {0}": "Preparing {0}",
    "· 现在点也行，准备好马上开始翻译": "· Click now if you like. Translation starts as soon as it's ready",
    "点击翻译（准备好后马上开始）": "Click to translate (starts as soon as it's ready)",
    "正在翻译": "Translating",
    "/ {0} 段 · 再点一下停止": "/ {0} paragraphs · Click again to stop",
    "停止翻译": "Stop translating",
    "正在显示原文": "Showing the original",
    "翻译完成": "Translated",
    "正在挑生词": "Picking rare words",
    "标出": "Marked",
    "个生词": "rare words",
    "已停止 · 点击继续": "Stopped · Click to continue",
    "这个页面没有文字": "This page has no text",
    "换个模型": "Change model",
    "再试一次": "Try again",
    "{0} 还不可用": "{0} isn't usable yet",
    "{0} 额度用完了": "{0} is out of quota",
    "网络断了": "No network connection",
    "有段落没翻好": "Some paragraphs weren't translated",
    "重试没翻好的": "Retry the missing ones",
    "{0} 没能启动": "{0} couldn't start",
    "翻译出错了": "Translation failed",
    "本地连接出错了": "The local connector ran into a problem",
    "复制": "Copy",
    "已复制": "Copied",
    "请手动复制": "Please copy by hand",
    "显示方式": "Display",
    "试用 · 剩 {0} 天": "Trial · {0} days left",
    "试用已结束": "Trial ended",
    "填激活码": "Enter activation code",
    "只看译文": "Translation",
    "译文＋生词": "Both",
    "只看生词": "Rare words",
    "不显示": "Off",
    // settings page
    "Translocal 设置": "Translocal Settings",
    "设置分类": "Settings sections",
    "翻译引擎": "Translation engine",
    "语言": "Language",
    "界面语言": "Interface language",
    "划词翻译": "Selection translation",
    "缓存": "Cache",
    "本地连接": "Local connector",
    "关于": "About",
    "激活": "Activate",
    "已激活": "Activated",
    "试用中": "Trial",
    "还剩 {0} 天": "{0} days left",
    "激活码": "Activation code",
    "激活码不对": "This activation code isn't valid",
    "正在读取…": "Loading…",
    "选中文字后显示翻译按钮": "Show a translate button after selecting text",
    "点按钮才会翻译。选一个单词显示词典释义，选一句话显示译文。": "Nothing is translated until you click it. A single word shows dictionary meanings; a sentence shows its translation.",
    "已存的译文": "Saved translations",
    "清除": "Clear",
    "状态": "Status",
    "正在检查…": "Checking…",
    "插件": "Plugin",
    "重新加载插件": "Reload plugin",
    "版本 {0}": "Version {0}",
    "版本 0.5.1 或更早": "Version 0.5.1 or earlier",
    "没安装": "Not installed",
    "插件靠它使用你电脑上的本地 Agent": "The plugin uses it to reach the local Agents on your computer",
    "先装好下面的本地连接，才能看到。": "Install the local connector below first.",
    "已连接": "Connected",
    "不可用": "Not usable",
    "已安装": "Installed",
    "正在安装，一般不到 1 分钟…": "Installing, usually under a minute…",
    "在终端运行这条命令安装，或直接点「安装」": "Run this command in Terminal, or just click Install",
    "在终端运行这条命令安装，装好点上面的「重新检查」": "Run this command in Terminal, then click Check again above",
    "请稍等…": "Please wait…",
    "用 {0} 翻译": "Translate with {0}",
    "有新版本": "New version available",
    "安装本地连接": "Install the local connector",
    "现在是 {0} · 装新版会自动替换旧版本": "You have {0} · The new version replaces it automatically",
    "现在是 0.5.1 或更早 · 装新版会自动替换旧版本": "You have 0.5.1 or earlier · The new version replaces it automatically",
    "Translocal-Installer.pkg · 插件靠它使用你电脑上的本地 Agent": "Translocal-Installer.pkg · The plugin uses it to reach the local Agents on your computer",
    "更新内容": "What's new",
    "下载地址还没设置": "The download link is not set yet",
    "装好后这里会自动换成新版本": "This updates by itself after installing",
    "装好后这里会自动连上": "This connects by itself after installing",
    // selection translation and the page
    "Translocal 翻译选中的文字": "Translocal: translate the selected text",
    "翻译选中的文字": "Translate the selected text",
    "Translocal 划词翻译": "Translocal selection translation",
    "朗读": "Read aloud",
    "关闭": "Close",
    "在这句话里": "In this sentence",
    "译文": "Translation",
    " · 只翻译了前 {0} 字": " · Only the first {0} characters were translated",
    "复制失败，请手动选择文字": "Copy failed. Please select the text by hand",
    "{0} 译文": "{0} translation",
    "插件刚更新过，请刷新这个网页再试。": "The plugin was just updated. Reload this page and try again.",
    "还没有安装本地连接。点浏览器右上角的 Translocal 图标，按提示安装。": "The local connector isn't installed yet. Click the Translocal icon in the toolbar and follow the steps.",
    "翻译失败，请再试一次。": "Translation failed. Please try again.",
    "部分文字缺少译文，请再试一次。": "Some text came back without a translation. Please try again.",
    // messages from the plugin background and the local connector
    "翻译失败。": "Translation failed.",
    "翻译已停止。": "Translation stopped.",
    "翻译超时，请重试。": "Translation timed out. Please try again.",
    "翻译连接已关闭。": "The translation connection closed.",
    "翻译任务过多，请稍后重试。": "Too many translation jobs. Please try again shortly.",
    "翻译请求过大，请重试。": "The translation request is too large. Please try again.",
    "当前账号额度或速率受限，请稍后重试。": "This account hit its quota or rate limit. Please try again later.",
    "部分段落缺少译文，请重试。": "Some paragraphs came back without a translation. Please try again.",
    "本地连接中断，请重新运行本地安装程序后重试。": "The local connector stopped. Run the installer again, then retry.",
    "本地连接已更新，请再试一次。": "The local connector was updated. Please try again.",
    "正在安装另一个工具，请稍等。": "Another tool is being installed. Please wait.",
    "网络连不上安装服务器，请检查网络后再试。": "Can't reach the install server. Check your network and try again.",
    "Google 那边这个模型暂时没有空位，请稍后重试。": "Google has no capacity for this model right now. Please try again later.",
    "无法启动 {0}，请重新安装本地连接程序。": "Couldn't start {0}. Please reinstall the local connector.",
    "{0} 内存不够，已经自动重启，请再试一次。": "{0} ran out of memory and restarted. Please try again.",
    "{0} 翻译失败。": "{0} translation failed.",
    "{0} 连接已断开。": "{0} disconnected.",
    "请先登录 {0}。": "Please sign in to {0} first.",
    "当前页面没有可翻译文字。": "This page has no text to translate.",
    "试用已结束，请在设置里填激活码。": "The trial has ended. Enter an activation code in Settings."
  };
  const SOURCE = "zh-CN", LANGS = [["zh-CN", "中文"], ["en", "English"]];
  const HAN = /[㐀-鿿]/;
  const PATTERNS = Object.keys(EN).filter(key => /\{\d\}/.test(key)).map(key => {
    const names = [];
    const body = key.split(/(\{\d\})/).map(part => /^\{\d\}$/.test(part) ? (names.push(+part[1]), "(.+?)") : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
    return { re: new RegExp(`^${body}$`, "s"), names, out: EN[key] };
  });
  let lang = SOURCE;
  // The plugin's own pages remember the choice for an instant start; on web
  // pages localStorage belongs to the site, so it is never touched there.
  const OWN = !globalThis.chrome?.runtime?.id || globalThis.location?.protocol === "chrome-extension:";
  try { if (OWN) lang = localStorage.getItem("translocal.uiLanguage") || SOURCE; } catch {}
  if (/[?&]lang=en\b/.test(globalThis.location?.search || "")) lang = "en";
  const fill = (text, values) => text.replace(/\{(\d)\}/g, (_, n) => values[n] ?? "");
  // Chinese → English; text with no entry stays as it is.
  function translate(text) {
    if (lang !== "en" || !HAN.test(text)) return null;
    const lead = /^\s*/.exec(text)[0], tail = /\s*$/.exec(text)[0], core = text.trim();
    if (EN[core] != null) return lead + EN[core] + tail;
    for (const { re, names, out } of PATTERNS) {
      const match = re.exec(core);
      if (match) { const values = []; names.forEach((n, i) => { values[n] = translate(match[i + 1]) ?? match[i + 1]; }); return lead + fill(out, values) + tail; }
    }
    return null;
  }
  // For code: T("找到 {0}，还不可用", name).
  const T = (text, ...values) => fill(lang === "en" ? (EN[text] ?? translate(fill(text, values)) ?? text) : text, values);
  const ATTRS = ["aria-label", "title", "placeholder", "alt"];
  function applyNode(node) {
    if (node.nodeType === 3) { const next = translate(node.data); if (next != null && next !== node.data) node.data = next; return; }
    if (node.nodeType !== 1) return;
    for (const name of ATTRS) { const value = node.getAttribute(name); const next = value && translate(value); if (next != null && next !== value) node.setAttribute(name, next); }
    if (node.shadowRoot) apply(node.shadowRoot);
    for (const child of node.childNodes) applyNode(child);
  }
  function apply(root = document.documentElement) {
    if (lang !== "en" || !root) return;
    for (const child of root.childNodes || []) applyNode(child);
    if (root.nodeType === 1) applyNode(root);
    if (root === document.documentElement && HAN.test(document.title)) document.title = translate(document.title) ?? document.title;
  }
  let observer = null;
  // Keep a whole extension page (or one shadow root of a page button) in the
  // interface language as it changes.
  const watched = new WeakSet();
  function watch(root = document.documentElement) {
    if (root === document.documentElement) document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    apply(root);
    if (watched.has(root) || typeof MutationObserver === "undefined") return;
    watched.add(root);
    const seen = new MutationObserver(records => {
      if (lang !== "en") return;
      for (const record of records) {
        if (record.type === "characterData" || record.type === "attributes") applyNode(record.target);
        else record.addedNodes.forEach(applyNode);
      }
    });
    if (root === document.documentElement) observer = seen;
    seen.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function use(next) {
    next = next === "en" ? "en" : SOURCE;
    const changed = next !== lang; lang = next;
    try { if (OWN) localStorage.setItem("translocal.uiLanguage", lang); } catch {}
    return changed;
  }
  const ready = (globalThis.chrome?.storage?.local?.get("uiLanguage") || Promise.resolve({}))
    .then(saved => { if (!/[?&]lang=en\b/.test(globalThis.location?.search || "") && use(saved?.uiLanguage) && observer) { document.documentElement.lang = lang === "en" ? "en" : "zh-CN"; lang === "en" ? apply() : location.reload(); } })
    .catch(() => {});
  globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => { if (area === "local" && changes.uiLanguage) use(changes.uiLanguage.newValue); });
  globalThis.TranslocalI18n = { T, apply, watch, ready, LANGS, get lang() { return lang; } };
})();
