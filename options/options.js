// Translocal settings page (opened from the popup's gear).
globalThis.TranslocalI18n?.watch();
const $ = selector => document.querySelector(selector);
const INSTALLER_URL = "https://github.com/plustar35/translocal-releases/releases/latest/download/Translocal-Installer.pkg"; // same as popup.js; set before publishing
// Official install commands (checked 2026-11-29 on each tool's install page).
const INSTALL = { codex: "curl -fsSL https://chatgpt.com/codex/install.sh | sh", claude: "curl -fsSL https://claude.ai/install.sh | bash",
  codebuddy: "curl -fsSL https://www.codebuddy.cn/cli/install.sh | bash", antigravity: "curl -fsSL https://antigravity.google/cli/install.sh | bash" };
let features = [], busy = null; // what the connector can do for the user; the tool it is installing / signing in to
// Display order of the AI tools; the local connector's own order is older. Unknown ones go last.
const ORDER = ["codex", "antigravity", "claude", "codebuddy"];
const inOrder = list => [...list].sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));
const LANGUAGES = [["zh-CN", "简体中文"], ["zh-TW", "繁體中文"], ["en", "English"], ["ja", "日本語"], ["ko", "한국어"], ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"]];
const CACHE_LIMIT = 3 * 1024 * 1024;
const escape = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cmd = command => `<button type="button" class="cmd" data-copy="${escape(command)}">${escape(command)} <small>复制</small></button>`;
const label = (engine, id) => (engine.models.find(model => model.id === id)?.label || id).split(" · ")[0];
// "0.5.10" is newer than "0.5.9"; a connector that does not report a release is older than any.
const newer = (a, b) => { const parts = value => String(value || "0").split(".").map(Number); const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let settings = {}, engines = [];
// Update reminder: latest = newest installer on GitHub, release = the running
// connector; waiting = the new installer was downloaded and is being installed;
// waitFrom = the release before the download (null: none was installed).
let latest = null, notes = [], release = "", connected = false, update = false, waiting = false, waitFrom = null, waitTimer;
// The installer download, as in the popup's first run: the plugin saves it to
// Downloads itself (no GitHub page, no "save as"). null, or
// { state: "fetching" | "in_progress" | "complete" | "interrupted", percent, id }.
let download = null, downloadTimer;

async function load() {
  settings = await chrome.storage.local.get(["targetLanguage", "engine", "models", "knownLogin", "selectionTranslate"]);
  $("#selection-toggle").setAttribute("aria-checked", String(settings.selectionTranslate !== false));
  settings.models ||= {};
  const lang = $("#lang");
  lang.replaceChildren(...LANGUAGES.map(([id, name]) => new Option(name, id)));
  lang.value = settings.targetLanguage || "zh-CN";
  const ui = $("#ui-lang"), i18n = globalThis.TranslocalI18n;
  await i18n?.ready;
  ui.replaceChildren(...(i18n?.LANGS || [["zh-CN", "中文"]]).map(([id, name]) => new Option(name, id)));
  ui.value = i18n?.lang || "zh-CN";
  $("#plugin-version").textContent = "版本 " + chrome.runtime.getManifest().version;
  refreshCache();
  await refreshEngines(true);
}
// fresh: also ask GitHub for the newest installer now, not the answer kept
// for 6 hours (page opening and "重新检查" only; the install wait polls without it).
async function refreshEngines(fresh = false) {
  const [listed, newest] = await Promise.all([
    chrome.runtime.sendMessage({ type: "listEngines", checkLogin: true }).catch(error => ({ ok: false, error: error?.message })),
    chrome.runtime.sendMessage({ type: "latestRelease", fresh: fresh === true }).catch(() => null)
  ]);
  latest = newest?.version || null; notes = Array.isArray(newest?.notes) ? newest.notes : []; release = listed?.ok ? listed.release || "" : ""; connected = Boolean(listed?.ok);
  update = Boolean(listed?.ok && latest && newer(latest, release));
  document.querySelector('nav a[href="#connector"]').innerHTML = "本地连接" + (update ? '<span class="dot-new" aria-label="有新版本"></span>' : "");
  // Stop waiting once the connector is there (first install) or newer than before the download (update).
  if (waiting && listed?.ok && (waitFrom === null || newer(release, waitFrom))) { waiting = false; download = null; clearTimeout(waitTimer); clearTimeout(downloadTimer); }
  const pill = $("#connector-pill"), detail = $("#connector-detail");
  if (!listed?.ok) {
    pill.className = "pill no"; pill.textContent = "没安装"; detail.textContent = "插件靠它使用你电脑上的本地 Agent";
    renderConnectorAction();
    $("#engine-list").innerHTML = `<div class="line"><span class="muted">先装好下面的本地连接，才能看到。</span></div>`;
    return;
  }
  pill.className = "pill"; pill.textContent = "已连接"; detail.textContent = `版本 ${release || "0.5.1 或更早"}`;
  renderConnectorAction();
  engines = inOrder(listed.engines || []);
  features = Array.isArray(listed.features) ? listed.features : [];
  for (const engine of engines) if (engine.loggedIn == null && engine.available && typeof settings.knownLogin?.[engine.id] === "boolean") engine.loggedIn = settings.knownLogin[engine.id];
  // One row per AI tool: installed and signed in, which model. The tools that
  // can translate are a single choice (radio): click a row to use it.
  const current = settings.engine || "codex";
  $("#engine-list").innerHTML = engines.map(engine => {
    const ready = engine.available && engine.loggedIn !== false, inUse = ready && engine.id === current;
    const state = !engine.available ? ["na", "没安装"] : engine.loggedIn === false ? ["no", "不可用"] : engine.loggedIn === true ? ["", "可用"] : ["na", "已安装"];
    // The connector can install every tool (a button); the terminal command
    // stays as the other way. Signing in is the user's own step, in a terminal.
    const autoInstall = !engine.available && features.includes("install");
    const note = busy === engine.id ? "正在安装，一般不到 1 分钟…"
      : autoInstall ? "在终端运行这条命令安装，或直接点「安装」"
      : !engine.available ? (INSTALL[engine.id] ? "在终端运行这条命令安装，装好点上面的「重新检查」" : escape(engine.setup || ""))
      : engine.loggedIn === false ? "未登录或未填 API Key" : "";
    const model = engine.models.some(item => item.id === settings.models[engine.id]) ? settings.models[engine.id] : engine.defaultModel;
    // Not installed: the install command, then the install button. "重新检查"
    // is once, next to the 翻译引擎 heading, not on every row.
    const command = !engine.available ? INSTALL[engine.id] : "";
    const doIt = autoInstall ? `<button type="button" class="btn pri" data-setup="install"${busy ? " disabled" : ""}>${busy === engine.id ? "请稍等…" : "安装"}</button>` : "";
    const controls = !ready ? (command || doIt ? `<div class="login-row">${command ? cmd(command) : ""}${doIt}</div>` : "")
      : `<select data-model aria-label="${escape(engine.label)} 模型">${engine.models.map(item => `<option value="${escape(item.id)}"${item.id === model ? " selected" : ""}>${escape(label(engine, item.id))}${item.id === engine.defaultModel ? "（推荐）" : ""}</option>`).join("")}</select>
`;
    const choice = ready ? ` role="radio" tabindex="0" aria-checked="${inUse}" aria-label="用 ${escape(engine.label)} 翻译"` : "";
    return `<div class="line${ready ? " pick" : ""}" data-engine="${engine.id}"${choice}><span class="radio${ready ? "" : " off"}"></span><div class="lbl"><b>${escape(engine.label)}<span class="pill ${state[0]}">${state[1]}</span></b>${note ? `<span>${note}</span>` : ""}</div>${controls}</div>`;
  }).join("") || `<div class="line"><span class="muted">没找到能用的本地 Agent。</span></div>`;
}
// The row under the 本地连接 status: install it, or a newer version (with
// what changed). Once a download starts, the same steps as the popup's first run.
function renderConnectorAction() {
  const box = $("#connector-action");
  if (connected && !update) { box.innerHTML = ""; return; }
  const title = connected ? `<b><span class="dot-new"></span>有新版本<span class="new">${escape(latest)}</span></b>` : "<b>安装本地连接</b>";
  const note = connected ? `现在是 ${escape(release || "0.5.1 或更早")} · 装新版会自动替换旧版本` : "Translocal-Installer.pkg · 插件靠它使用你电脑上的本地 Agent";
  const changes = connected && notes.length ? `<div class="notes"><b>更新内容</b><ul>${notes.map(item => `<li>${escape(noteIn(item))}</li>`).join("")}</ul></div>` : "";
  if (!download) {
    box.innerHTML = `<div class="lbl">${title}<span>${note}</span></div>
      <button type="button" class="btn pri" data-download${INSTALLER_URL ? "" : " disabled title=\"下载地址还没设置\""}>${connected ? "下载新版" : "下载安装程序"}</button>${changes}`;
    return;
  }
  const fetching = download.state === "fetching", retry = download.state === "interrupted";
  box.innerHTML = `<div class="lbl">${title}</div>
    <div class="flow">${installSteps(download)}
      ${fetching ? `<button type="button" class="btn pri" disabled><span class="spin" aria-hidden="true"></span>正在获取安装包…</button>`
        : `<button type="button" class="${retry ? "btn pri" : "linkish"}" data-download>重新下载</button>`}</div>${changes}`;
}
// A release note line is "中文 | English"; older ones are Chinese only.
function noteIn(line) {
  const [zh, en] = String(line).split(/\s+\|\s+/);
  return globalThis.TranslocalI18n?.lang === "en" && en ? en : zh;
}
// Same steps and wording as the popup (popup.js installSteps).
function installSteps(state) {
  const step = (n, done, current, html) => `<li class="${done ? "done" : current ? "cur" : ""}"><span>${done ? "✓" : n}</span><div>${html}</div></li>`;
  const downloaded = state?.state === "complete", file = "<b>Translocal-Installer.pkg</b>";
  const first = downloaded ? `已下载 ${file}`
    : state?.state === "fetching" ? `正在获取安装包<span class="spin" aria-hidden="true"></span>`
    : state?.state === "in_progress" ? `正在下载 ${file}${state.percent != null ? ` · ${state.percent}%` : "…"}`
    : state?.state === "interrupted" ? "下载没完成，请重新下载" : "下载安装程序";
  return `<ol class="mini-steps">
    ${step(1, downloaded, !downloaded, first)}
    ${step(2, false, downloaded, "在下载文件夹里双击它，一路点\"继续\"，输入电脑密码" + (downloaded && state.id != null ? `<button type="button" class="linkish" data-reveal>在访达里找到它</button>` : ""))}
    ${step(3, false, false, "如果提示\"无法验证开发者\"：打开 <b>系统设置 → 隐私与安全性</b>，点\"仍要打开\"")}
    ${step(4, false, false, connected ? "装好后这里会自动换成新版本" : "装好后这里会自动连上")}</ol>`;
}
async function startDownload() {
  if (download?.state === "fetching") return;
  download = { state: "fetching" }; renderConnectorAction(); clearTimeout(downloadTimer);
  const shownSince = Date.now();
  const result = await chrome.runtime.sendMessage({ type: "downloadInstaller", url: INSTALLER_URL, from: "settings" }).catch(() => null);
  // Keep the loader up a moment, as in the popup, so it never just flickers.
  await new Promise(resolve => setTimeout(resolve, Math.max(0, 900 - (Date.now() - shownSince))));
  if (result?.ok) { download = { state: "in_progress", percent: 0, id: result.id }; trackDownload(); }
  else { chrome.tabs.create({ url: INSTALLER_URL }); download = { state: "complete" }; } // plain link as a fallback
  renderConnectorAction();
  waitFrom = connected ? release : null; waiting = true; waitForConnector();
}
// Follow the download's real progress until it is saved or stopped.
async function trackDownload() {
  clearTimeout(downloadTimer);
  if (!download?.id && download?.id !== 0) return;
  const [item] = await chrome.downloads.search({ id: download.id }).catch(() => []);
  if (!download) return;
  if (item) download = { id: download.id, state: item.state, percent: item.totalBytes > 0 ? Math.floor(item.bytesReceived / item.totalBytes * 100) : null };
  renderConnectorAction();
  if (download.state === "in_progress") downloadTimer = setTimeout(trackDownload, 400);
}
// After a download: notice the install by itself. An update is looked for on a
// freshly started connector (cheap, no sign-in checks); once it is newer than
// before the download, refreshEngines switches over and stops waiting.
function waitForConnector() {
  clearTimeout(waitTimer);
  const until = Date.now() + 30 * 60_000; // give up after 30 minutes; "重新检查" still works
  const poll = async () => {
    if (!waiting || Date.now() > until) return;
    if (connected) {
      const fresh = await chrome.runtime.sendMessage({ type: "connectorRelease" }).catch(() => null);
      if (!(fresh?.ok && newer(fresh.release, waitFrom))) { waitTimer = setTimeout(poll, 3000); return; }
    }
    await refreshEngines();
    if (waiting) waitTimer = setTimeout(poll, 3000);
  };
  waitTimer = setTimeout(poll, 3000);
}
async function refreshCache() {
  const bytes = await chrome.storage.local.getBytesInUse(["translationSegmentsV2", "translationCacheV1"]).catch(() => 0);
  $("#cache-size").textContent = `${(bytes / 1024 / 1024).toFixed(1)} / ${CACHE_LIMIT / 1024 / 1024} MB`;
}
async function saveSettings() {
  const engine = engines.find(item => item.id === settings.engine);
  const model = engine ? (settings.models[engine.id] || engine.defaultModel) : undefined;
  await chrome.storage.local.set({ engine: settings.engine, model, models: settings.models, targetLanguage: settings.targetLanguage, setupDone: true });
}

// Interface language: saved, then the page starts over in it (the popup and
// page buttons pick it up the next time they appear).
$("#ui-lang").addEventListener("change", async event => { await chrome.storage.local.set({ uiLanguage: event.target.value }); try { localStorage.setItem("translocal.uiLanguage", event.target.value); } catch {} location.reload(); });
$("#lang").addEventListener("change", async event => { settings.targetLanguage = event.target.value; await saveSettings(); });
$("#selection-toggle").addEventListener("click", async event => {
  const on = event.currentTarget.getAttribute("aria-checked") !== "true";
  event.currentTarget.setAttribute("aria-checked", String(on));
  await chrome.storage.local.set({ selectionTranslate: on });
});
$("#clear").addEventListener("click", async () => { await chrome.runtime.sendMessage({ type: "clearCache" }).catch(() => {}); refreshCache(); });
$("#recheck").addEventListener("click", () => refreshEngines(true));
document.addEventListener("click", event => { if (event.target.closest("[data-recheck]")) refreshEngines(true); });
// Install for the user through the connector, then look again.
document.addEventListener("click", async event => {
  const button = event.target.closest("[data-setup]"); if (!button || busy) return;
  const id = busy = button.closest("[data-engine]").dataset.engine;
  await refreshEngines();
  const result = await chrome.runtime.sendMessage({ type: "setupEngine", engine: id, step: button.dataset.setup }).catch(error => ({ ok: false, error: error?.message }));
  busy = null;
  await refreshEngines(true);
  if (result?.ok === false && result.error) $(`[data-engine="${CSS.escape(id)}"] .lbl > span`)?.replaceChildren(String(result.error));
});
$("#reload").addEventListener("click", () => chrome.runtime.reload());
document.addEventListener("change", async event => {
  const select = event.target.closest("[data-model]"); if (!select) return;
  const id = select.closest("[data-engine]").dataset.engine;
  settings.models[id] = select.value; await saveSettings();
  if (id === (settings.engine || "codex")) chrome.runtime.sendMessage({ type: "bridgeHealth", engine: id, model: select.value }).catch(() => {});
});
document.addEventListener("click", async event => {
  const use = event.target.closest('[role="radio"][data-engine]');
  if (use && !event.target.closest("select, button") && use.getAttribute("aria-checked") !== "true") {
    const id = use.dataset.engine; settings.engine = id; await saveSettings();
    chrome.runtime.sendMessage({ type: "bridgeHealth", engine: id, model: settings.models[id] }).catch(() => {});
    refreshEngines(); return;
  }
  if (event.target.closest("[data-download]") && INSTALLER_URL) { startDownload(); return; }
  if (event.target.closest("[data-reveal]") && download?.id != null) { chrome.downloads.show(download.id); return; }
  const copy = event.target.closest("[data-copy]");
  if (copy) {
    const small = copy.querySelector("small");
    try { await navigator.clipboard.writeText(copy.dataset.copy); small.textContent = "已复制"; } catch { small.textContent = "请手动复制"; }
    setTimeout(() => { small.textContent = "复制"; }, 1400);
  }
});
load();
document.addEventListener("keydown", event => {
  const row = event.target.closest?.('[role="radio"][data-engine]');
  if (row && event.target === row && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); row.click(); }
});
