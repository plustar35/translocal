// Translocal popup. One body: the logo. Its look follows the state; the line
// under it says what is happening, the bottom chips pick model and language.
globalThis.TranslocalI18n?.watch();
const $ = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const MOCK = params.has("mock") || !globalThis.chrome?.runtime?.id;
const POLICY = "multi-engine-5";
// The plugin needs at least this local connector (native-host/protocol.mjs CONNECTOR_VERSION).
const REQUIRED_CONNECTOR = 2;
// Where users download "Translocal-Installer.pkg". Set before publishing.
const INSTALLER_URL = "https://github.com/plustar35/translocal-releases/releases/latest/download/Translocal-Installer.pkg";
const WAIT_INSTALL_MS = 30 * 60_000;
const PREFERRED = ["codex", "claude", "antigravity", "codebuddy"]; // fastest first, from measurements
const PREPARE_MS = { codex: 18_000, claude: 9_000, codebuddy: 12_000, antigravity: 10_000 }; // typical preparation time
// Display order of the AI tools; the local connector's own order is older. Unknown ones go last.
const ORDER = ["codex", "antigravity", "claude", "codebuddy"];
const inOrder = list => [...list].sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));
const LANGUAGES = [["zh-CN", "简体中文"], ["zh-TW", "繁體中文"], ["en", "English"], ["ja", "日本語"], ["ko", "한국어"], ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"]];

const ui = { pop: $("#pop"), main: $("#main"), pick: $("#pick"), orb: $("#orb"), ring: $("#ring"), t1: $("#t1"), t2: $("#t2"), extra: $("#extra"), meta: $("#meta"),
  chipModel: $("#chip-model"), chipLang: $("#chip-lang"), menuModel: $("#menu-model"), menuLang: $("#menu-lang"), engDot: $("#eng-dot"), wave: $("#wave"), wave2: $("#wave2"), drops: $("#drops") };
const store = { settings: { targetLanguage: "zh-CN", engine: "codex", models: {}, setupDone: false, waitInstallSince: 0, knownLogin: {}, displayMode: "trans" }, engines: [], features: [], page: {}, pageReady: false, pageBlocked: false,
  prepared: false, preparing: false, prepareError: null, state: "scan" };
const api = MOCK ? mockApi() : chromeApi();
let timer = null, pollTimer = null, prepareStarted = 0;

document.addEventListener("DOMContentLoaded", initialize);

/* ---------- helpers ---------- */
const engineById = id => store.engines.find(engine => engine.id === id);
const usable = engine => engine.available && engine.loggedIn !== false;
const current = () => engineById(store.settings.engine) || store.engines.find(usable);
const modelFor = engine => engine.models.some(model => model.id === store.settings.models?.[engine.id]) ? store.settings.models[engine.id] : engine.defaultModel;
const modelLabel = (engine, id) => (engine.models.find(model => model.id === id)?.label || id).split(" · ")[0];
const langLabel = code => (LANGUAGES.find(([id]) => id === code) || LANGUAGES[0])[1];
const escape = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// "0.5.10" is newer than "0.5.9"; a connector that does not report a release is older than any.
const newer = (a, b) => { const parts = value => String(value || "0").split(".").map(Number); const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
// Installed but not usable yet. People sign in or use an API key in their own
// way, so the plugin only says so and does not tell them how.
const UNUSABLE = "未登录或未填 API Key";
// What the page shows once translated. "off" is the page as it was; it is not
// remembered, the others are the default for the next page. The two with rare
// words need a local connector that picks them ("words" feature).
const MODES = [["trans", "只看译文"], ["both", "译文＋生词"], ["words", "只看生词"], ["off", "不显示"]];
const MODE_ICON = {
  trans: '<rect class="ln" x="2" y="3" width="60" height="5" rx="2.5"/><rect class="tl" x="2" y="11" width="54" height="5" rx="2.5"/><rect class="ln" x="2" y="22" width="56" height="5" rx="2.5"/><rect class="tl" x="2" y="30" width="44" height="5" rx="2.5"/>',
  both: '<rect class="ln" x="2" y="3" width="15" height="5" rx="2.5"/><rect class="hl" x="19" y="3" width="16" height="5" rx="2.5"/><rect class="ln" x="37" y="3" width="25" height="5" rx="2.5"/><rect class="tl" x="2" y="11" width="54" height="5" rx="2.5"/><rect class="ln" x="2" y="22" width="30" height="5" rx="2.5"/><rect class="hl" x="34" y="22" width="12" height="5" rx="2.5"/><rect class="ln" x="48" y="22" width="10" height="5" rx="2.5"/><rect class="tl" x="2" y="30" width="44" height="5" rx="2.5"/>',
  words: '<rect class="ln" x="2" y="5" width="15" height="5" rx="2.5"/><rect class="hl" x="19" y="5" width="16" height="5" rx="2.5"/><rect class="ln" x="37" y="5" width="25" height="5" rx="2.5"/><rect class="ln" x="2" y="16" width="38" height="5" rx="2.5"/><rect class="ln" x="42" y="16" width="20" height="5" rx="2.5"/><rect class="ln" x="2" y="27" width="30" height="5" rx="2.5"/><rect class="hl" x="34" y="27" width="12" height="5" rx="2.5"/><rect class="ln" x="48" y="27" width="10" height="5" rx="2.5"/>',
  off: '<rect class="ln" x="2" y="5" width="60" height="5" rx="2.5"/><rect class="ln" x="2" y="16" width="52" height="5" rx="2.5"/><rect class="ln" x="2" y="27" width="40" height="5" rx="2.5"/>'
};
const pageDisplay = () => store.page?.display || store.settings.displayMode;
function modesHTML() {
  const current = pageDisplay(), list = MODES.filter(([id]) => store.features.includes("words") || id === "trans" || id === "off");
  return `<div class="modes-label">显示方式</div><div class="modes" role="radiogroup" aria-label="显示方式" style="--count:${list.length}">${list.map(([id, label]) =>
    `<button type="button" class="mode" role="radio" data-mode="${id}" aria-checked="${id === current}"><svg viewBox="0 0 64 38" aria-hidden="true">${MODE_ICON[id]}</svg>${label}</button>`).join("")}</div>`;
}
async function save(values) { Object.assign(store.settings, values); await api.save(store.settings, current() ? modelFor(current()) : undefined); }
function setRing(fraction) { ui.ring.style.strokeDasharray = `${Math.max(0, Math.min(100, fraction * 100))} 100`; }

/* ---------- motion: engine blocks falling into rising water (preparing) ---------- */
const SVG = "http://www.w3.org/2000/svg";
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
// level: how full of royal blue the tile is (0 = unlit, 1 = ready).
const motion = { level: 1, target: 1, bump: 0, phase: 0, raf: 0, last: 0, nextDrop: 0, drops: [] };
function setFill(fraction, instant) {
  motion.target = Math.max(0, Math.min(1, fraction));
  if (instant || REDUCED) motion.level = motion.target;
  if (!motion.raf) { motion.last = performance.now(); motion.raf = requestAnimationFrame(frame); }
}
function waveD(surface, amp, phase) {
  let d = "";
  for (let x = 10; x <= 150; x += 5) d += `${x === 10 ? "M" : "L"}${x} ${(surface + amp * Math.sin((x + phase) / 40 * Math.PI * 2)).toFixed(2)}`;
  return d + "L150 170L10 170Z";
}
function frame(now) {
  const dt = Math.min(50, now - motion.last), prep = store.state === "prep";
  motion.last = now;
  // Water: eases toward the target, wobbles while preparing, splashes when a block lands.
  motion.level += (motion.target - motion.level) * Math.min(1, dt / 260);
  if (Math.abs(motion.target - motion.level) < .002) motion.level = motion.target;
  motion.bump *= Math.pow(.5, dt / 220); motion.phase = (motion.phase + dt * .02) % 40;
  const surface = 142 - 128 * motion.level, amp = prep && !REDUCED ? 2.4 + motion.bump : 0;
  ui.wave.setAttribute("d", waveD(surface, amp, motion.phase));
  ui.wave2.setAttribute("d", waveD(surface - 3, amp * 1.2, -motion.phase * 1.4 + 13));
  // Blocks with the engine's icon drop in, one every ~0.45 s, and vanish the
  // moment they touch the water (a quick pop and a splash).
  if (prep && !REDUCED && now >= motion.nextDrop) { spawnDrop(); motion.nextDrop = now + 380 + Math.random() * 180; }
  motion.drops = motion.drops.filter(drop => {
    if (!drop.wet) { drop.vy += .0011 * dt; drop.y += drop.vy * dt; drop.rot += drop.spin * dt; }
    if (!drop.wet && drop.y + 11 >= surface) { drop.wet = true; drop.y = surface - 11; motion.bump = Math.min(4, motion.bump + 1.4); }
    if (drop.wet) drop.fade -= dt / 110;
    if (drop.fade <= 0 || !prep) { drop.el.remove(); return false; }
    const scale = drop.wet ? .4 + .6 * drop.fade : 1;
    drop.el.setAttribute("transform", `translate(${drop.x} ${drop.y}) rotate(${drop.rot}) scale(${scale.toFixed(2)}) translate(-11 -11)`);
    drop.el.setAttribute("opacity", Math.min(1, drop.fade, drop.appear += dt / 140).toFixed(2));
    return true;
  });
  const busy = prep || motion.level !== motion.target || motion.drops.length;
  motion.raf = busy ? requestAnimationFrame(frame) : 0;
}
function spawnDrop() {
  const engine = current()?.id || "codex", el = document.createElementNS(SVG, "use");
  el.setAttribute("href", `#blk-${engine}`); el.setAttribute("width", 22); el.setAttribute("height", 22);
  ui.drops.append(el);
  motion.drops.push({ el, x: 36 + Math.random() * 88, y: -6, vy: .02, rot: Math.random() * 40 - 20, spin: (Math.random() - .5) * .12, fade: 1, appear: 0, wet: false });
}

/* ---------- the body ---------- */
function show(state, { t1 = "", t2 = "", extra = "", meta = false, ring = 0, fill = 1, label = "" } = {}) {
  const wasPrep = store.state === "prep", sameState = store.state === state;
  store.state = state;
  // Progress updates redraw the same state many times a second (the page keeps
  // reporting after translating, e.g. when it scrolls or changes); an open
  // model or language menu only closes when the state really changes.
  ui.main.hidden = false; ui.pick.hidden = true; ui.pop.classList.remove("picking"); if (!sameState || !meta) closeMenus();
  ui.pop.dataset.state = state; ui.pop.dataset.hidden = store.page?.display === "off" && state === "done" ? "1" : "0";
  ui.pop.classList.toggle("compact", ["nohost", "hostold", "waitinstall", "nocli", "setup"].includes(state));
  ui.t1.textContent = t1; ui.t2.innerHTML = t2; ui.extra.innerHTML = extra;
  ui.meta.hidden = !meta; setRing(ring); setFill(state === "prep" ? fill : 1, state !== "prep" && !wasPrep);
  ui.orb.setAttribute("aria-label", label || t1);
  ui.orb.disabled = !["ready", "prep", "run"].includes(state);
  if (meta) renderChips();
}
function renderChips() {
  const engine = current(); if (!engine) return;
  const model = modelLabel(engine, modelFor(engine));
  $("#eng-ico").src = `engines/${engine.id}.png`;
  $("#eng-label").textContent = model;
  ui.chipModel.title = ui.chipModel.ariaLabel = `翻译模型：${engine.label} · ${model}`;
  $("#lang-label").textContent = langLabel(store.settings.targetLanguage);
  ui.engDot.className = "dot" + (store.preparing ? " warm" : store.prepareError ? " off" : "");
  const busy = store.page?.phase === "translating";
  ui.chipLang.disabled = busy;
}

/* ---------- start ---------- */
async function initialize() {
  Object.assign(store.settings, await api.load());
  showTrial();
  show("scan", { t1: store.settings.setupDone ? "" : "正在查找本地 Agent" });
  const attached = attachPage();
  store.setupJob = await api.setupState().catch(() => null);
  const listed = await api.listEngines(true).catch(error => ({ ok: false, error: error?.message, code: "host-missing" }));
  await attached;
  route(listed);
}
async function attachPage() {
  try {
    const state = await api.attach(onPageProgress);
    if (state?.protocol !== 7) throw new Error("stale");
    store.pageReady = true; store.page = state || {};
  } catch (error) { store.pageReady = false; store.pageBlocked = error?.message !== "stale"; store.page = {}; store.pageStale = error?.message === "stale"; }
}
function route(listed) {
  if (!listed?.ok) {
    if (listed?.code === "host-missing" || !listed?.code) return Date.now() - (store.settings.waitInstallSince || 0) < WAIT_INSTALL_MS ? waitForInstall() : showNoHost(false);
    return showError(listed.error || "本地连接出错了");
  }
  if ((listed.connectorVersion || 0) < REQUIRED_CONNECTOR) return showNoHost(true);
  if (store.settings.waitInstallSince) save({ waitInstallSince: 0 });
  checkUpdate(listed.release);
  store.engines = inOrder(listed.engines || []);
  store.features = Array.isArray(listed.features) ? listed.features : [];
  // CLIs without a status command report null: use what the last
  // preparation showed (ok = signed in, login error = not signed in).
  for (const engine of store.engines) if (engine.loggedIn == null && engine.available && typeof store.settings.knownLogin?.[engine.id] === "boolean") engine.loggedIn = store.settings.knownLogin[engine.id];
  // An install or sign-in the connector is still running (this popup was closed meanwhile).
  if (store.setupJob?.running) return showSetup(store.setupJob);
  const available = store.engines.filter(engine => engine.available);
  if (!available.length) return showNoTool();
  const ready = available.filter(usable);
  if (!ready.length) {
    const engine = available[0];
    return show("nologin", { t1: `找到 ${engine.label}，还不可用`, t2: UNUSABLE, extra: `<div class="row2"><button type="button" class="btn" data-act="settings">其他工具</button><button type="button" class="btn pri" data-act="recheck">重新检查</button></div>` });
  }
  if (!store.settings.setupDone || !usable(current() || {})) return showPick(ready);
  proceed();
}
// No AI tool yet: the four Translocal works with, each with an install button
// when the connector can install it (older connectors: the settings page).
function showNoTool(failed) {
  const canInstall = store.features.includes("install");
  const rows = store.engines.map(engine => `<li><img src="engines/${engine.id}.png" alt=""><b>${escape(engine.label)}</b>${canInstall ? `<button type="button" class="btn sm" data-act="install" data-engine="${engine.id}">安装</button>` : ""}</li>`).join("");
  const note = failed ? `<p class="note err">${escape(failed)}</p>` : "";
  show("nocli", { t1: "没找到能用的本地 Agent", t2: `Translocal 复用你本地电脑上的 Agent 进行翻译，支持以下 ${store.engines.length} 种：`,
    extra: `<ul class="tools">${rows}</ul>${note}<div class="row2"><button type="button" class="btn" data-act="recheck">重新检查</button><button type="button" class="btn${canInstall ? "" : " pri"}" data-act="settings">${canInstall ? "其他安装方式" : "去安装"}</button></div>` });
}
// Installing: the connector does it; this waits and then looks again.
function showSetup(job) {
  const engine = engineById(job.engine) || { label: job.engine };
  show("setup", { t1: `正在安装 ${engine.label}`, t2: "一般不到 1 分钟；关掉这个窗口也会继续装" });
  clearTimeout(pollTimer);
  const poll = async () => {
    const state = await api.setupState().catch(() => null);
    if (store.state !== "setup") return;
    if (state?.running) { pollTimer = setTimeout(poll, 1000); return; }
    store.setupJob = null;
    if (state && !state.ok && state.error) return showNoTool(`${engine.label} 没装上：${state.error}`);
    show("scan", { t1: "正在查找本地 Agent" });
    route(await api.listEngines(true).catch(error => ({ ok: false, code: "host-missing", error: error?.message })));
  };
  pollTimer = setTimeout(poll, 1000);
}
async function startSetup(id, step) {
  store.setupJob = { engine: id, step, running: true };
  showSetup(store.setupJob);
  api.setup(id, step).catch(() => {}); // the poll above follows the job
}
async function proceed() {
  // After the 7-day trial, translating needs an activation code (extension/license.js).
  if ((await api.access().catch(() => null))?.state === "over") return show("locked", { t1: "试用已结束", extra: '<button type="button" class="btn pri" data-act="activate">填激活码</button>' });
  if (!store.pageReady) {
    if (store.pageStale) return show("blocked", { t1: "请刷新网页后再打开", meta: true });
    return show("blocked", { t1: "这个页面不能翻译", meta: true });
  }
  if (["translating", "translated", "error", "stopped"].includes(store.page.phase)) { renderPage(); prepare(true); return; }
  prepare();
}

// In the trial, "试用 · 剩 N 天" next to the name; a click opens 激活 in the settings.
async function showTrial() {
  const access = await api.access().catch(() => null), tag = $("#trial");
  tag.hidden = access?.state !== "trial";
  if (!tag.hidden) tag.textContent = `试用 · 剩 ${access.daysLeft} 天`;
}

/* ---------- local connector ---------- */
// A newer installer is out: only a blue dot on the gear. The settings page
// (本地连接) says which version and offers the download.
async function checkUpdate(release) {
  const latest = await api.latestRelease().catch(() => null);
  store.update = Boolean(latest && newer(latest, release));
  $("#gear").classList.toggle("has-update", store.update);
  $("#gear").setAttribute("aria-label", store.update ? "设置（本地连接有新版本）" : "设置");
}
// The install steps are listed before the download, so users know what comes
// after it; the download's real state moves the highlight to the next step.
// download: null (not started) or { state: "fetching" | "in_progress" | "complete" | "interrupted", percent }
function installSteps(download) {
  const step = (n, done, current, html) => `<li class="${done ? "done" : current ? "cur" : ""}"><span>${done ? "✓" : n}</span><div>${html}</div></li>`;
  const downloaded = download?.state === "complete", file = "<b>Translocal-Installer.pkg</b>";
  const first = downloaded ? `已下载 ${file}`
    : download?.state === "fetching" ? `正在获取安装包<span class="spin" aria-hidden="true"></span>`
    : download?.state === "in_progress" ? `正在下载 ${file}${download.percent != null ? ` · ${download.percent}%` : "…"}`
    : download?.state === "interrupted" ? "下载没完成，请重新下载" : "下载安装程序";
  return `<ol class="mini-steps">
    ${step(1, downloaded, !downloaded, first)}
    ${step(2, false, downloaded, "在下载文件夹里双击它，一路点\"继续\"，输入电脑密码" + (downloaded && download.id != null ? `<button type="button" class="linkish" data-act="reveal">在访达里找到它</button>` : ""))}
    ${step(3, false, false, "如果提示\"无法验证开发者\"：打开 <b>系统设置 → 隐私与安全性</b>，点\"仍要打开\"")}
    ${step(4, false, false, "装好后回到这里，会自动连上")}</ol>`;
}
function showNoHost(old) {
  show(old ? "hostold" : "nohost", { t1: old ? "本地连接需要更新" : "还差一步：安装本地连接",
    extra: installSteps(null) + `<button type="button" class="btn pri" data-act="download">${old ? "下载新版" : "下载安装程序"}</button>` });
}
async function waitForInstall() {
  // Redraw only when the download's step text changes, so a click on a
  // button is never lost to a redraw.
  let shown = null, lastCheck = Date.now();
  const render = async () => {
    // No record (the plain-link fallback was used): assume it was downloaded.
    const download = await api.downloadState().catch(() => null) || { state: "complete" };
    const html = installSteps(download) + `<button type="button" class="${download.state === "interrupted" ? "btn pri" : "linkish"}" data-act="download">重新下载</button>`;
    store.downloadId = download.id;
    if (html !== shown || store.state !== "waitinstall") { shown = html; show("waitinstall", { t1: download.state === "in_progress" ? "正在下载安装包" : "等待安装完成", extra: html }); }
    return download;
  };
  clearTimeout(pollTimer);
  await render();
  const poll = async () => {
    if (store.state !== "waitinstall") return;
    if (Date.now() - lastCheck >= 3000) {
      lastCheck = Date.now();
      const listed = await api.listEngines(true).catch(() => null);
      if (listed?.ok && (listed.connectorVersion || 0) >= REQUIRED_CONNECTOR) { await save({ waitInstallSince: 0 }); show("scan", { t1: "正在查找本地 Agent" }); route(listed); return; }
    }
    if (store.state !== "waitinstall") return;
    await render();
    pollTimer = setTimeout(poll, 1000);
  };
  pollTimer = setTimeout(poll, 1000);
}
async function download() {
  if (!INSTALLER_URL && !MOCK) { show(store.state, { t1: ui.t1.textContent, extra: `<p class="note">安装程序的下载地址还没设置。</p>` }); return; }
  if (store.fetching) return;
  // Fetching the installer takes a second or two before Chrome shows its
  // "save as" dialog or starts the download: show that it is under way.
  store.fetching = true; clearTimeout(pollTimer);
  show("waitinstall", { t1: "正在获取安装包", extra: installSteps({ state: "fetching" }) + `<button type="button" class="btn pri" disabled><span class="spin" aria-hidden="true"></span>正在获取安装包…</button>` });
  try { await save({ waitInstallSince: Date.now() }); await api.download(INSTALLER_URL); } finally { store.fetching = false; }
  waitForInstall();
}

/* ---------- first run ---------- */
function showPick(ready) {
  // The logo stays as the body, small and centred above the list.
  ui.main.hidden = false; ui.pick.hidden = false; closeMenus(); ui.pop.classList.add("picking"); ui.pop.dataset.state = "pick"; store.state = "pick"; setRing(0); ui.orb.disabled = true;
  $("#pick-title").textContent = `找到 ${ready.length} 个能用的本地 Agent`;
  // Recommend the fastest engine that is known to be signed in.
  const recommended = PREFERRED.find(id => ready.some(engine => engine.id === id && engine.loggedIn === true)) || PREFERRED.find(id => ready.some(engine => engine.id === id));
  const chosen = ready.some(engine => engine.id === store.settings.engine) && store.settings.setupDone ? store.settings.engine : recommended;
  const list = $("#pick-list");
  list.replaceChildren(...ready.map(engine => {
    const li = document.createElement("li");
    li.setAttribute("role", "radio"); li.tabIndex = 0; li.dataset.engine = engine.id; li.setAttribute("aria-checked", String(engine.id === chosen));
    li.innerHTML = `<div class="r1"><span class="radio"></span><b></b>${engine.id === recommended ? '<span class="tag">推荐</span>' : ""}${engine.loggedIn === true ? '<span class="pill">可用</span>' : ""}</div>`;
    li.querySelector("b").textContent = engine.label;
    if (engine.models.length > 1) {
      const select = document.createElement("select"); select.setAttribute("aria-label", `${engine.label} 模型`);
      for (const model of engine.models) select.add(new Option(modelLabel(engine, model.id) + (model.id === engine.defaultModel ? "（推荐）" : ""), model.id));
      select.value = modelFor(engine); li.append(select);
    }
    return li;
  }));
  const label = () => { $("#start").textContent = `用 ${engineById(list.querySelector('[aria-checked="true"]').dataset.engine).label} 开始`; };
  label();
  list.onclick = event => { const li = event.target.closest("li[role=radio]"); if (!li || (event.target.closest("select") && li.getAttribute("aria-checked") === "true")) return; for (const item of list.children) item.setAttribute("aria-checked", String(item === li)); label(); };
  list.onkeydown = event => { const li = event.target.closest("li[role=radio]"); if (li && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); li.click(); } };
  $("#start").onclick = async () => {
    const li = list.querySelector('[aria-checked="true"]'), id = li.dataset.engine, select = li.querySelector("select");
    await save({ engine: id, models: { ...store.settings.models, ...(select ? { [id]: select.value } : {}) }, setupDone: true });
    // The list fades away while the logo grows back into the centre, then the
    // body continues as "preparing" / "点击翻译".
    ui.pick.classList.add("leaving");
    await new Promise(resolve => setTimeout(resolve, 220));
    ui.pop.classList.remove("picking"); ui.pick.hidden = true; ui.pick.classList.remove("leaving");
    ui.main.classList.add("arrive"); setTimeout(() => ui.main.classList.remove("arrive"), 900);
    proceed();
  };
}

function rememberLogin(id, value) { if (store.settings.knownLogin?.[id] !== value) save({ knownLogin: { ...store.settings.knownLogin, [id]: value } }); }

/* ---------- prepare & translate ---------- */
let prepareToken = 0;
async function prepare(quiet = false) {
  const engine = current(), token = ++prepareToken;
  store.preparing = true; store.prepareError = null; store.prepared = false; prepareStarted = Date.now();
  if (!quiet) showPrep();
  const result = await api.health({ engine: engine.id, model: modelFor(engine) }).catch(error => ({ ok: false, error: error?.message }));
  if (token !== prepareToken) return;
  clearInterval(timer); store.preparing = false;
  if (result?.ok && result.clientPolicy && result.clientPolicy !== POLICY) { result.ok = false; result.error = "插件后台是旧版，请在设置里重新加载插件。"; }
  if (!result?.ok) {
    if (result?.code === "host-missing") return showNoHost(false);
    if (/登录|login/i.test(result?.error || "")) rememberLogin(engine.id, false);
    store.prepareError = result?.error || "准备失败";
    if (!quiet || store.state === "ready") showFailure(store.prepareError, "prepare");
    else renderChips();
    return;
  }
  store.prepared = true; rememberLogin(engine.id, true);
  if (store.state === "prep" || store.state === "ready") renderPage(); else renderChips();
}
function showPrep() {
  const engine = current(), expected = PREPARE_MS[engine.id] || 12_000;
  const tick = () => {
    const percent = Math.min(95, Math.round((Date.now() - prepareStarted) / expected * 100));
    show("prep", { t1: `正在准备 ${engine.label}`, t2: `<b>${percent}%</b> · 现在点也行，准备好马上开始翻译`, meta: true, fill: percent / 100, label: "点击翻译（准备好后马上开始）" });
  };
  tick(); clearInterval(timer); timer = setInterval(() => { if (store.state === "prep") tick(); else clearInterval(timer); }, 300);
}
async function translate() {
  const engine = current();
  try {
    const state = await api.page("translatePageV2", { targetLanguage: store.settings.targetLanguage, engine: engine.id, model: modelFor(engine), lanes: engine.lanes, engineLabel: engine.label, includeInterface: true, display: store.settings.displayMode });
    store.page = state || {}; renderPage();
  } catch { show("blocked", { t1: "请刷新网页后再打开", meta: true }); }
}
async function stop() { store.page = await api.page("stopTranslationV2"); renderPage(); }
function onPageProgress(state) { store.page = state; if (["run", "ready", "prep", "done", "partial", "err"].includes(store.state)) renderPage(); }

function renderPage() {
  const state = store.page || {};
  if (state.phase === "translating") {
    clearInterval(timer);
    return show("run", { t1: "正在翻译", t2: `<b>${state.completed || 0}</b> / ${state.total || 0} 段 · 再点一下停止`, meta: true, ring: state.total ? state.completed / state.total : 0, label: "停止翻译", extra: modesHTML() });
  }
  if (state.error) return showFailure(state.error, "page");
  if (state.phase === "translated") {
    const display = pageDisplay(), marking = display === "both" || display === "words";
    return show("done", { t1: display === "off" ? "正在显示原文" : "翻译完成", meta: true, ring: 1,
      t2: marking ? (state.wordsLoading ? "正在挑生词" : `标出 <b>${state.words || 0}</b> 个生词`) : "", extra: modesHTML() });
  }
  if (store.preparing) return showPrep();
  if (store.prepareError) return showFailure(store.prepareError, "prepare");
  show("ready", { t1: state.phase === "stopped" ? "已停止 · 点击继续" : "点击翻译", meta: true, label: "点击翻译" });
}
function showFailure(message, source) {
  const engine = current(), text = String(message || "");
  if (/没有可翻译文字/.test(text)) return show("empty", { t1: "这个页面没有文字", meta: true });
  if (/没有安装本地连接/.test(text)) return showNoHost(false);
  const translated = store.page?.translatedCount || 0;
  const again = source === "page" ? "retry" : "reprepare";
  const buttons = `<div class="row2"><button type="button" class="btn" data-act="model">换个模型</button><button type="button" class="btn pri" data-act="${again}">再试一次</button></div>`;
  if (/登录|login|auth/i.test(text)) return show("err", { t1: `${engine.label} 还不可用`, t2: UNUSABLE, meta: true, extra: `<div class="row2"><button type="button" class="btn" data-act="model">换个模型</button><button type="button" class="btn pri" data-act="reprepare">重新检查</button></div>` });
  if (/额度|quota|usage limit|rate limit|429/i.test(text)) return show("err", { t1: `${engine.label} 额度用完了`, meta: true, extra: buttons });
  if (/网络|network|ENOTFOUND|ECONN|fetch failed|offline/i.test(text)) return show("err", { t1: "网络断了", meta: true, extra: buttons });
  if (source === "page" && translated > 0) return show("partial", { t1: "有段落没翻好", meta: true, ring: 1, extra: `<button type="button" class="btn pri" data-act="retry">重试没翻好的</button>` });
  if (source === "prepare") return show("err", { t1: `${engine.label} 没能启动`, t2: escape(text.slice(0, 120)), meta: true, extra: buttons });
  show("err", { t1: "翻译出错了", t2: escape(text.slice(0, 120)), meta: true, extra: buttons });
}
function showError(message) { show("err", { t1: "本地连接出错了", t2: escape(String(message).slice(0, 120)), extra: `<button type="button" class="btn pri" data-act="recheck">重新检查</button>` }); }

/* ---------- menus ---------- */
function closeMenus() { ui.pop.classList.remove("menu-open"); ui.menuModel.hidden = ui.menuLang.hidden = true; ui.chipModel.setAttribute("aria-expanded", "false"); ui.chipLang.setAttribute("aria-expanded", "false"); }
function openMenu(menu, chip) {
  const open = menu.hidden; closeMenus(); if (!open) return;
  if (menu === ui.menuModel) {
    menu.innerHTML = store.engines.filter(usable).map(engine => `<div class="mg"><div class="mg-h"><img src="engines/${engine.id}.png" alt="">${escape(engine.label)}</div>${engine.models.map(model =>
      `<button type="button" role="option" data-engine="${engine.id}" data-model="${escape(model.id)}" aria-selected="${engine.id === current().id && model.id === modelFor(engine)}">${escape(modelLabel(engine, model.id))}${model.id === engine.defaultModel ? '<span class="tag">推荐</span>' : ""}</button>`).join("")}</div>`).join("");
  } else {
    menu.innerHTML = `<div class="lang-grid">${LANGUAGES.map(([id, label]) => `<button type="button" role="option" data-lang="${id}" aria-selected="${id === store.settings.targetLanguage}">${label}</button>`).join("")}</div>`;
  }
  ui.pop.classList.add("menu-open"); menu.hidden = false; chip.setAttribute("aria-expanded", "true");
}
ui.chipModel.addEventListener("click", event => { event.stopPropagation(); openMenu(ui.menuModel, ui.chipModel); });
ui.chipLang.addEventListener("click", event => { event.stopPropagation(); openMenu(ui.menuLang, ui.chipLang); });
ui.menuModel.addEventListener("click", async event => {
  const option = event.target.closest("[role=option]"); if (!option) return;
  const changed = option.dataset.engine !== store.settings.engine || option.dataset.model !== modelFor(current());
  closeMenus();
  if (!changed) return;
  await clearTranslation();
  await save({ engine: option.dataset.engine, models: { ...store.settings.models, [option.dataset.engine]: option.dataset.model } });
  prepare();
});
ui.menuLang.addEventListener("click", async event => {
  const option = event.target.closest("[role=option]"); if (!option) return;
  closeMenus();
  if (option.dataset.lang === store.settings.targetLanguage) return;
  await save({ targetLanguage: option.dataset.lang });
  await clearTranslation();
  renderPage();
});
// After a new language or model the page's translation is out of date: remove
// it so the body is a "点击翻译" button again.
async function clearTranslation() {
  const state = store.page || {};
  if (state.phase === "translating") await stop();
  if (state.phase === "translated" || state.phase === "stopped" || state.phase === "error" || state.translatedCount) {
    store.page = await api.page("restorePageV2").catch(() => ({}));
  }
}
document.addEventListener("click", event => { if (!event.target.closest(".menu")) closeMenus(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeMenus(); });

/* ---------- actions ---------- */
ui.orb.addEventListener("click", () => {
  if (store.state === "ready" || store.state === "prep") translate();
  else if (store.state === "run") stop();
});
$("#trial").addEventListener("click", () => api.openSettings("license"));
$("#gear").addEventListener("click", () => api.openSettings(store.update ? "connector" : undefined));
ui.pop.addEventListener("click", async event => {
  const copy = event.target.closest("[data-copy]");
  if (copy) {
    const small = copy.querySelector("small");
    try { await navigator.clipboard.writeText(copy.dataset.copy); small.textContent = "已复制"; } catch { small.textContent = "请手动复制"; }
    setTimeout(() => { small.textContent = "复制"; }, 1400); return;
  }
  const mode = event.target.closest("[data-mode]")?.dataset.mode;
  if (mode) {
    if (mode !== "off" && mode !== store.settings.displayMode) save({ displayMode: mode });
    store.page = await api.page("setDisplayV2", { mode }).catch(() => store.page); renderPage();
    return;
  }
  const action = event.target.closest("[data-act]")?.dataset.act;
  if (!action) return;
  if (action === "download") download();
  if (action === "reveal" && store.downloadId != null) api.showDownload(store.downloadId);
  if (action === "settings") api.openSettings("engines");
  if (action === "activate") api.openSettings("license");
  if (action === "recheck") { show("scan", { t1: "正在查找本地 Agent" }); route(await api.listEngines(true).catch(error => ({ ok: false, code: "host-missing", error: error?.message }))); }
  if (action === "reprepare") prepare();
  if (action === "install") startSetup(event.target.closest("[data-engine]").dataset.engine, action);
  if (action === "retry") translate();
  if (action === "model") { event.stopPropagation(); if (!ui.meta.hidden) openMenu(ui.menuModel, ui.chipModel); }
});

/* ---------- browser wiring ---------- */
function chromeApi() {
  let tabId;
  return {
    async load() {
      const saved = await chrome.storage.local.get(["targetLanguage", "engine", "models", "setupDone", "waitInstallSince", "knownLogin", "providerPolicy", "displayMode"]);
      if (saved.providerPolicy !== POLICY) { await chrome.runtime.sendMessage({ type: "clearCache" }).catch(() => {}); await chrome.storage.local.set({ providerPolicy: POLICY }); }
      // Users who already picked an engine before this version skip first-run.
      return { targetLanguage: saved.targetLanguage || "zh-CN", engine: saved.engine || "codex", models: saved.models || {}, setupDone: saved.setupDone ?? Boolean(saved.engine), waitInstallSince: saved.waitInstallSince || 0, knownLogin: saved.knownLogin || {}, displayMode: MODES.some(([id]) => id === saved.displayMode && id !== "off") ? saved.displayMode : "trans" };
    },
    save: (values, model) => chrome.storage.local.set({ targetLanguage: values.targetLanguage, engine: values.engine, model, models: values.models, setupDone: values.setupDone, waitInstallSince: values.waitInstallSince, knownLogin: values.knownLogin, displayMode: values.displayMode, includeInterface: true }),
    listEngines: checkLogin => chrome.runtime.sendMessage({ type: "listEngines", checkLogin }),
    setup: (engine, step) => chrome.runtime.sendMessage({ type: "setupEngine", engine, step }),
    setupState: () => chrome.runtime.sendMessage({ type: "setupState" }),
    latestRelease: () => chrome.runtime.sendMessage({ type: "latestRelease" }).then(result => result?.version || null),
    health: choice => chrome.runtime.sendMessage({ type: "bridgeHealth", ...choice }),
    // The background saves the installer straight into Downloads (no "save as"
    // dialog, which would close this popup). If that fails, fall back to a
    // plain link: GitHub serves the release file as an attachment.
    async download(url) {
      await chrome.storage.local.remove("installerDownload"); // forget an earlier download
      const result = await chrome.runtime.sendMessage({ type: "downloadInstaller", url }).catch(() => null);
      if (result?.ok) return;
      const link = document.createElement("a"); link.href = url; link.rel = "noopener"; document.body.append(link); link.click(); link.remove();
      await new Promise(resolve => setTimeout(resolve, 2000)); // no download events here: keep "fetching" up a moment
    },
    async downloadState() {
      const { installerDownload: id } = await chrome.storage.local.get("installerDownload");
      if (id == null || !chrome.downloads) return null;
      const [item] = await chrome.downloads.search({ id });
      if (!item) return null;
      return { id, state: item.state, percent: item.totalBytes > 0 ? Math.floor(item.bytesReceived / item.totalBytes * 100) : null };
    },
    showDownload: id => chrome.downloads.show(id),
    openSettings: section => chrome.tabs.create({ url: chrome.runtime.getURL("options/options.html" + (section ? "#" + section : "")) }),
    access: () => TranslocalLicense.access(chrome.storage.local),
    async attach(onProgress) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tab?.id;
      if (!tabId || !/^https?:\/\//i.test(tab.url || "")) throw new Error("blocked");
      chrome.runtime.onMessage.addListener((message, sender) => { if (message?.type === "translationProgress" && sender.tab?.id === tabId) onProgress(message); });
      await chrome.scripting.insertCSS({ target: { tabId }, files: ["content/content.css"] });
      await chrome.scripting.executeScript({ target: { tabId }, files: ["i18n.js", "content/core.js", "content/words.js", "content/content.js"] });
      return chrome.tabs.sendMessage(tabId, { type: "getStatusV2" });
    },
    page: (type, options = {}) => chrome.tabs.sendMessage(tabId, { type, ...options })
  };
}

// Simulated plugin for checking each state in a normal browser tab:
// popup.html?mock&state=first|locked|ready|update|translated|nohost|hostold|nocli|nologin|blocked|login|quota|partial|empty|startfail
// (&prepms=20000 / &tickms=1000 slow down preparing / translating to look at them)
function mockApi() {
  const scenario = params.get("state") || "ready";
  const engines = [
    { id: "codex", label: "Codex", lanes: 4, account: "ChatGPT 账号", models: [{ id: "gpt-6.1-terra", label: "GPT‑6.1 Terra" }, { id: "gpt-6-luna", label: "GPT‑6 Luna" }], defaultModel: "gpt-6.1-terra", available: scenario !== "nocli", loggedIn: scenario !== "nologin" },
    { id: "claude", label: "Claude Code", lanes: 2, account: "Claude 账号", models: [{ id: "claude-haiku-5-5", label: "Haiku 5.5 · 最快" }, { id: "claude-sonnet-5-5", label: "Sonnet 5.5 · 更细腻" }], defaultModel: "claude-haiku-5-5", available: scenario !== "nocli", loggedIn: scenario !== "nologin" },
    { id: "codebuddy", label: "WorkBuddy", lanes: 1, account: "腾讯 CodeBuddy 账号", models: [{ id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" }], defaultModel: "deepseek-v4.1-flash", available: params.has("all"), loggedIn: params.has("all") ? null : false },
    { id: "antigravity", label: "Antigravity", lanes: 2, account: "Google 账号", models: [{ id: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen · 最快" }, { id: "gemini-3.8-flash-low", label: "Gemini 3.8 Flash" }], defaultModel: "gemini-4-hydrogen-low", available: params.has("all"), loggedIn: null },
  ];
  let settings = { targetLanguage: params.get("target") || "zh-CN", engine: "codex", models: {}, setupDone: scenario !== "first", waitInstallSince: 0, displayMode: "trans" }, onProgress = () => {}, ticker;
  let state = { phase: "idle", total: 0, completed: 0, protocol: 7 };
  if (scenario === "translated") state = { phase: "translated", total: 86, completed: 86, translatedCount: 86, protocol: 7, display: "trans", words: 0 };
  if (scenario === "partial") state = { phase: "error", total: 86, completed: 83, translatedCount: 83, error: "3 段翻译失败。", protocol: 7 };
  if (scenario === "empty") state = { phase: "error", total: 0, completed: 0, error: "当前页面没有可翻译文字。", protocol: 7 };
  if (scenario === "quota") state = { phase: "error", total: 86, completed: 0, error: "当前账号额度已用完（429）。", protocol: 7 };
  let installed = !["nohost", "hostold"].includes(scenario), downloadStarted = 0, setupJob = null;
  return {
    load: async () => settings, save: async values => { settings = { ...settings, ...values }; },
    listEngines: async () => {
      await new Promise(resolve => setTimeout(resolve, 600));
      if (!installed) return { ok: false, code: "host-missing", error: "没有安装本地连接。" };
      return { ok: true, connectorVersion: scenario === "hostold" && !settings.waitInstallSince ? 1 : 2, release: scenario === "update" ? "0.5.1" : "0.5.2", features: ["install", "words"], engines: engines.map(engine => ({ ...engine })) };
    },
    latestRelease: async () => "0.5.2",
    setup: async (id, step) => { setupJob = { engine: id, step, running: true }; await new Promise(resolve => setTimeout(resolve, Number(params.get("setupms")) || 3000)); const engine = engines.find(item => item.id === id); engine.available = true; engine.loggedIn = true; setupJob = { ...setupJob, running: false, ok: true }; return { ok: true }; },
    setupState: async () => setupJob,
    health: choice => new Promise(resolve => setTimeout(() => resolve(scenario === "login" ? { ok: false, error: "请先在终端运行 claude 并完成登录。" } : scenario === "startfail" ? { ok: false, error: "无法启动 Codex，请重新安装本地连接程序。" } : { ok: true, clientPolicy: POLICY, ...choice }), Number(params.get("prepms")) || 2500)),
    download: async () => { await new Promise(resolve => setTimeout(resolve, 1500)); downloadStarted = Date.now(); setTimeout(() => { installed = true; }, 9000); },
    downloadState: async () => downloadStarted ? { id: 1, ...(Date.now() - downloadStarted < 4000 ? { state: "in_progress", percent: Math.floor((Date.now() - downloadStarted) / 40) } : { state: "complete" }) } : null,
    showDownload: () => {},
    openSettings: () => {},
    access: async () => scenario === "locked" ? { state: "over" } : { state: "trial", daysLeft: 5 },
    attach: async listener => { onProgress = listener; if (scenario === "blocked") throw new Error("blocked"); return { ...state }; },
    page: async (type, options = {}) => {
      if (type === "setDisplayV2") {
        const marking = options.mode === "both" || options.mode === "words";
        state = { ...state, display: options.mode, wordsLoading: marking && !state.words };
        if (state.wordsLoading) setTimeout(() => { state = { ...state, wordsLoading: false, words: 23 }; onProgress({ ...state }); }, 1500);
        return { ...state };
      }
      clearInterval(ticker);
      if (type === "translatePageV2") {
        const marking = options.display === "both" || options.display === "words";
        state = { phase: "translating", total: 86, completed: 0, protocol: 7, display: options.display, words: marking ? 23 : 0 };
        ticker = setInterval(() => { state.completed = Math.min(86, state.completed + 4); if (state.completed >= 86) { clearInterval(ticker); state = { ...state, phase: "translated", translatedCount: 86 }; } onProgress({ ...state }); }, Number(params.get("tickms")) || 150);
      }
      if (type === "stopTranslationV2") state = { ...state, phase: "stopped" };
      if (type === "restorePageV2") state = { phase: "idle", total: 0, completed: 0, protocol: 7 };
      return { ...state };
    }
  };
}
