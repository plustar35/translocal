import "./license.js";
const HOST = "com.local_translate.bridge";
const running = new Map();
const cacheKey = "translationCacheV1";
let cacheQueue = Promise.resolve();
let preparingBridge, preparingKey, prepareTimer, prepareRetries = 0, bridgePrepared = false, lastChoice = null;
const POLICY = "multi-engine-5";
const ENGINES = ["codex", "claude", "codebuddy", "antigravity"];
function normalizeChoice(value = {}) {
  const engine = ENGINES.includes(value.engine) ? value.engine : "codex";
  return { engine, model: typeof value.model === "string" && /^[\w.\-/]{1,80}$/.test(value.model) ? value.model : undefined };
}
async function storedChoice() {
  try { const saved = await chrome.storage.local.get(["engine", "model"]); return normalizeChoice(saved); } catch { return normalizeChoice(); }
}
const PREPARE_BACKOFF = [2000, 5000, 15000];
// The popup and the settings page (an extension page, which may sit in a tab
// and so carries sender.tab), never a web page or its content script.
const ownPage = sender => !sender.tab || String(sender.url || "").startsWith(`chrome-extension://${chrome.runtime.id}/`);

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if(message?.type==='translateLocal'||message?.type==='localStatus'){respond({ok:false,ready:false,error:'本地机器翻译已移除，请选择一个 Agent CLI 引擎。'});return;}
  if (message?.type === "listEngines" && ownPage(sender)) {
    listEngines(Boolean(message.checkLogin)).then(result => respond(result)).catch(error => respond({ ok: false, error: publicError(error), code: error?.code }));
    return true;
  }
  if (message?.type === "engineIcon" && sender.tab?.id) { engineIcon(message.engine).then(icon => respond({ icon })); return true; }
  if (message?.type === "translationProgress" && sender.tab?.id) { showBadge(sender.tab.id, message); return; }
  if (message?.type === "pageClosed" && sender.tab?.id && typeof message.page === "string") { pageClosed(`${sender.tab.id}:${message.page.slice(0, 80)}:`); return; }
  if (message?.type === "cancelTranslation" && sender.tab?.id) {
    cancelStreams(sender.tab.id,message.runId);
    running.get(sender.tab.id)?.cancel(); respond({ ok: true }); return;
  }
  // The installer is downloaded by the extension itself, straight into the
  // Downloads folder: Chrome's "save as" dialog would close the popup.
  if (message?.type === "downloadInstaller" && ownPage(sender) && typeof message.url === "string" && message.url.startsWith("https://")) {
    chrome.downloads.download({ url: message.url, filename: "Translocal-Installer.pkg", saveAs: false, conflictAction: "overwrite" })
      .then(async id => { await chrome.storage.local.set({ installerDownload: id, installerDownloadFrom: message.from === "settings" ? "settings" : "popup" }); respond({ ok: true, id }); })
      .catch(error => respond({ ok: false, error: publicError(error) }));
    return true;
  }
  // Install an AI tool for the user. The job runs in the connector; the popup
  // may close meanwhile, so its state is kept for the next popup to pick up.
  if (message?.type === "setupEngine" && ownPage(sender) && message.step === "install" && typeof message.engine === "string") {
    runSetup(message.engine, message.step).then(respond); return true;
  }
  if (message?.type === "setupState" && ownPage(sender)) { setupState().then(respond); return true; }
  if (message?.type === "latestRelease" && ownPage(sender)) { latestRelease(message.fresh === true).then(respond); return true; }
  if (message?.type === "connectorRelease" && ownPage(sender)) { freshEngines().then(respond); return true; }
  if (message?.type === "bridgeHealth" && ownPage(sender)) {
    const choice = message.engine ? normalizeChoice(message) : null;
    (choice ? Promise.resolve(choice) : storedChoice()).then(value => prepareBridge(true, value))
      .then(result=>respond({...result,clientPolicy:POLICY})).catch(error => respond({ ok: false, error: publicError(error), code: error?.code, engines: error?.engines, clientPolicy: POLICY }));
    return true;
  }
  if (message?.type === "clearCache" && ownPage(sender)) {
    segmentCache = {}; segmentLoading = Promise.resolve(segmentCache); clearTimeout(cacheTimer);
    chrome.storage.local.remove("translationSegmentsV2").catch(() => {});
    cacheQueue = cacheQueue.then(() => chrome.storage.local.remove(cacheKey)).catch(() => {});
    cacheQueue.then(() => respond({ ok: true })); return true;
  }
  if (message?.type === "translateStream" && sender.tab?.id && /^https?:/.test(sender.tab.url || "")) {
    allowed().then(ok => ok ? translateStream({...message,...normalizeChoice(message)}, sender.tab.id, sender.documentId) : TRIAL_OVER).then(respond).catch(error => respond({ ok: false, error: publicError(error) }));
    return true;
  }
  if (message?.type !== "translateBatch" || !sender.tab?.id || !/^https?:/.test(sender.tab.url || "")) return;
  allowed().then(ok => ok ? translate({...message,engine:"codex"}, sender.tab.id) : TRIAL_OVER).then(respond).catch(error => respond({ ok: false, error: publicError(error) }));
  return true;
});
// After the 7-day trial, translating needs an activation code (license.js).
// A page sends many requests: a yes is kept for a minute; a no is asked again
// each time, so a code typed into the settings page counts at once.
const TRIAL_OVER = { ok: false, error: "试用已结束，请在设置里填激活码。", code: "trial_over" };
let allowedUntil = 0;
async function allowed() {
  if (Date.now() < allowedUntil) return true;
  const ok = (await globalThis.TranslocalLicense.access(chrome.storage.local).catch(() => ({ state: "trial" }))).state !== "over";
  if (ok) allowedUntil = Date.now() + 60_000;
  return ok;
}
chrome.tabs.onRemoved.addListener(id => { running.get(id)?.cancel(); cancelStreams(id); pageClosed(`${id}:`); });
// A page that was translated is gone: the local connector hands its engine
// channels back right away (WorkBuddy gets a clean process for the next page).
function pageClosed(prefix) { if (streamPort) streamNative({ type: "pageClosed", prefix }).promise.catch(() => {}); }
// URL changes are not a reason to stop: single-page sites (Reddit, X…) change the
// URL on clicks and while scrolling without leaving the page. The page script
// cancels its own run when the document really goes away (pagehide).
// Prepare the subscription CLI when the extension/browser starts. Only fixed
// readiness text is sent; page text is collected after the user clicks translate.
function prepareBridge(resetRetries = false, choice = lastChoice || normalizeChoice()) {
  const key = choice.engine + ":" + (choice.model || "");
  if (preparingBridge && preparingKey === key) return preparingBridge;
  if (resetRetries) prepareRetries = 0;
  clearTimeout(prepareTimer);
  lastChoice = choice; preparingKey = key;
  const operation = streamNative({ type: 'health', ...choice }).promise.then(result => {
    if (!result?.ok) { const error = new Error(result?.error || '翻译引擎准备失败。'); error.engines = result?.engines; throw error; }
    if (lastChoice === choice) bridgePrepared = true;
    prepareRetries = 0;
    // Remember the lane count so the page sends one first-screen request per channel.
    chrome.storage.local.set({ lanes: result.lanes || 8, engineLabel: result.label || '' }).catch?.(() => {});
    saveModelLabels(result.engines);
    return result;
  }).catch(error => {
    if (lastChoice === choice) bridgePrepared = false;
    if (lastChoice === choice && prepareRetries < PREPARE_BACKOFF.length) {
      prepareTimer = setTimeout(() => { prepareBridge(false, choice).catch(() => {}); }, PREPARE_BACKOFF[prepareRetries++]);
      prepareTimer?.unref?.();
    }
    throw error;
  }).finally(() => { if (preparingBridge === operation) preparingBridge = null; });
  preparingBridge = operation;
  return operation;
}
// Only the selected engine is prepared at startup; others are prepared when
// first chosen and then kept ready by the native host.
const prepareAutomatically = () => { storedChoice().then(choice => prepareBridge(true, choice)).catch(() => {}); };
chrome.runtime.onInstalled?.addListener(prepareAutomatically);
chrome.runtime.onStartup?.addListener(prepareAutomatically);
// The browser may stop this background script (and with it the local program
// and the prepared engine) at any time. Whenever it starts again, and once a
// minute as a safety net, the selected engine is prepared again without
// waiting for a click.
const keepPrepared = () => { if (!bridgePrepared && !preparingBridge) prepareAutomatically(); };
keepPrepared();
chrome.alarms?.create?.("keep-prepared", { periodInMinutes: 1 });
chrome.alarms?.onAlarm?.addListener(alarm => { if (alarm.name === "keep-prepared") keepPrepared(); });
// If something still closed the popup during the download (for example
// Chrome asking whether to keep a .pkg), open it again once the installer is
// saved, so the user lands on the next install step.
chrome.downloads?.onChanged?.addListener(async delta => {
  if (delta.state?.current !== "complete") return;
  const { installerDownload, installerDownloadFrom } = await chrome.storage.local.get(["installerDownload", "installerDownloadFrom"]);
  // Started from the settings page: that page shows the next step itself.
  if (installerDownload === delta.id && installerDownloadFrom !== "settings") chrome.action.openPopup?.().catch(() => {});
});

async function translate(message, tabId) {
  if (!Array.isArray(message.items) || !message.items.length || message.items.length > 240) throw new Error("翻译段落数量无效。");
  // Native host repeats full validation: this boundary also caps extension storage work.
  const payload = { type: "translate", version: 1, engine:"codex", profile:"codex-only-4", targetLanguage: message.targetLanguage, items: message.items, context: message.context };
  const serialized = JSON.stringify(payload);
  if (serialized.length > 90_000) throw new Error("翻译请求过大，请重试。");
  running.get(tabId)?.cancel();
  const controller = new AbortController();
  const entry = { cancel: () => controller.abort() };
  running.set(tabId, entry);
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const stored = (await chrome.storage.local.get(cacheKey))[cacheKey] || {};
    if (controller.signal.aborted) throw new Error("翻译已停止。");
    if (stored[key]) return { ...stored[key].result, cached: true };
    const operation = nativeRequest(payload);
    controller.signal.addEventListener("abort", operation.cancel, { once: true });
    let result;
    try { result = await operation.promise; }
    finally { controller.signal.removeEventListener("abort", operation.cancel); }
    if (controller.signal.aborted) throw new Error("翻译已停止。");
    if (!result?.ok) throw new Error(result?.error || "本地翻译服务返回异常。");
    if (!Array.isArray(result.translations)) throw new Error("本地翻译服务返回格式异常。");
    // Serialize concurrent writes from separate tabs and retain at most 3 MiB.
    cacheQueue = cacheQueue.then(async () => {
      const cache = (await chrome.storage.local.get(cacheKey))[cacheKey] || {};
      cache[key] = { at: Date.now(), result };
      const entries = Object.entries(cache).sort((a, b) => b[1].at - a[1].at);
      const bounded = {}; let bytes = 0;
      for (const [id, value] of entries.slice(0, 120)) {
        bytes += JSON.stringify(value).length * 2;
        if (bytes > 3 * 1024 * 1024) break;
        bounded[id] = value;
      }
      await chrome.storage.local.set({ [cacheKey]: bounded });
    }).catch(() => {});
    await cacheQueue;
    return { ...result, cached: false };
  } finally { if (running.get(tabId) === entry) running.delete(tabId); }
}

function nativeRequest(payload) {
  let port, rejectPromise, finished = false;
  const promise = new Promise((resolve, reject) => {
    rejectPromise = reject;
    try {
      // Persistent native ports keep the MV3 worker alive for long articles.
      port = chrome.runtime.connectNative(HOST);
      port.onMessage.addListener(result => {
        finished = true; resolve(result); port.disconnect();
      });
      port.onDisconnect.addListener(() => {
        const detail = chrome.runtime.lastError?.message || "";
        if (!finished) {
          finished = true;
          const hint = /forbidden|not permitted|access.*denied/i.test(detail)
            ? "浏览器拒绝连接，请重新运行本地安装程序以匹配扩展 ID。"
            : /not found/i.test(detail)
              ? "本地连接程序尚未安装，请按安装说明完成设置。"
              : "本地连接中断，请重新运行本地安装程序后重试。";
          reject(new Error(detail ? `${hint}（${detail.slice(0, 200)}）` : hint));
        }
      });
      port.postMessage(payload);
    } catch (error) { finished = true; reject(error); }
  });
  return { promise, cancel: () => { if (!finished) { finished = true; port?.disconnect(); rejectPromise(new Error("翻译已停止。")); } } };
}
// Readable model names for the selection card ("gpt-6.1-terra" → "GPT‑6.1 Terra"),
// without the popup's notes after " · ".
function saveModelLabels(engines) {
  if (!Array.isArray(engines)) return;
  const labels = {};
  for (const engine of engines) for (const model of engine?.models || []) if (typeof model?.id === "string" && typeof model.label === "string") labels[model.id] = model.label.split(" · ")[0].slice(0, 40);
  if (Object.keys(labels).length) chrome.storage.local.set({ modelLabels: labels }).catch?.(() => {});
}
// The engine's icon for the selection card, as a data URL: the page itself
// never gets a link into the extension.
const engineIcons = new Map();
async function engineIcon(engine) {
  if (!ENGINES.includes(engine)) return null;
  if (!engineIcons.has(engine)) engineIcons.set(engine, fetch(chrome.runtime.getURL(`popup/engines/${engine}.png`)).then(response => response.arrayBuffer()).then(buffer => {
    let binary = ""; for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
    return "data:image/png;base64," + btoa(binary);
  }).catch(() => { engineIcons.delete(engine); return null; }));
  return engineIcons.get(engine);
}
// { engine, step: "install", running, ok, error, at }
const SETUP_STALE_MS = 8 * 60_000;
async function setupState() {
  const { setupJob } = await chrome.storage.session.get("setupJob").catch(() => ({}));
  // A job the service worker lost (it was stopped mid-way) is no longer running.
  if (setupJob?.running && (!setupRunning || Date.now() - setupJob.at > SETUP_STALE_MS)) return { ...setupJob, running: false, ok: false, error: "" };
  return setupJob || null;
}
let setupRunning = false;
async function runSetup(engine, step) {
  if (setupRunning) return { ok: false, error: "正在安装另一个工具，请稍等。" };
  setupRunning = true;
  const save = job => chrome.storage.session.set({ setupJob: { engine, step, at: Date.now(), ...job } }).catch(() => {});
  await save({ running: true });
  let result;
  try { result = await streamNative({ type: "installEngine", engine }).promise; }
  catch (error) { result = { ok: false, error: publicError(error), code: error?.code }; }
  setupRunning = false;
  await save({ running: false, ok: result?.ok !== false, error: result?.ok === false ? String(result.error || "") : "" });
  return result;
}
function publicError(error) { return String(error?.message || error || "翻译失败。").slice(0, 500); }

// v2: one native port, multiplexed streams, and paragraph-level caches. The
// v1 handler above remains for tabs that were open before an extension update.
let streamPort, sequence = 0, segmentCache, segmentLoading, cacheTimer;
const streamPending = new Map(), tabStreams = new Map();
const cancelEpoch = new Map();
function streamNative(payload, onItem = () => {}) {
  const requestId = `s${++sequence}`;
  let rejectPending;
  const promise = new Promise((resolve, reject) => {
    rejectPending = reject;
    if (!streamPort) {
      streamPort = chrome.runtime.connectNative(HOST);
      const port = streamPort;
      port.onMessage.addListener(message => {
        const pending = streamPending.get(message.requestId);
        if (!pending) return;
        if (message.event === 'translation') pending.onItem(message);
        if (message.event === 'done') { streamPending.delete(message.requestId); pending.resolve(message); }
      });
      port.onDisconnect.addListener(() => {
        if (streamPort !== port) return;
        const detail = chrome.runtime.lastError?.message || '';
        streamPort = null;
        // "not found": the local connector is not installed; "forbidden": it is
        // installed for another extension id. Both mean: install the connector.
        const missing = /not found|forbidden/i.test(detail);
        for (const pending of streamPending.values()) { const error = new Error(missing ? '没有安装本地连接。' : `本地连接中断。${detail.slice(0,200)}`); error.code = missing ? 'host-missing' : 'host-exited'; pending.reject(error); }
        streamPending.clear();
        // The local program stopped after it was ready: start and prepare it
        // again right away. Other cases are retried by the minute alarm.
        if (bridgePrepared) {
          bridgePrepared = false; prepareRetries = 0;
          if (!preparingBridge) prepareBridge(false).catch(() => {});
        }
      });
    }
    streamPending.set(requestId, {resolve,reject,onItem});
    streamPort.postMessage({...payload,requestId});
  });
  return {promise,cancel:()=>{
    if (!streamPending.has(requestId)) return;
    streamPending.delete(requestId);
    try { streamPort?.postMessage({type:'cancel',requestId}); } catch {}
    rejectPending(new Error('翻译已停止。'));
  }};
}
// Update reminder. The newest installer is the latest release on GitHub; the
// answer is kept for 6 hours (GitHub allows 60 unsigned requests an hour).
// fresh (the settings page opening, "重新检查") asks GitHub again unless it
// was asked in the last minute, so a release out since the last check shows at once.
const RELEASES_API = "https://api.github.com/repos/plustar35/translocal-releases/releases/latest";
const RELEASE_CHECK_MS = 6 * 3600_000, RELEASE_RETRY_MS = 30 * 60_000, RELEASE_FRESH_MS = 60_000;
// What changed: the "- " lines of the release notes, as plain text (at most 8).
const releaseNotes = body => String(body || "").split(/\r?\n/).filter(line => /^\s*[-*]\s+/.test(line)).map(line => line.replace(/^\s*[-*]\s+/, "").replace(/\*\*|`/g, "").trim().slice(0, 300)).filter(Boolean).slice(0, 8);
async function latestRelease(fresh = false) {
  const { latestRelease: saved } = await chrome.storage.local.get("latestRelease").catch(() => ({}));
  const keep = fresh ? RELEASE_FRESH_MS : saved?.version ? RELEASE_CHECK_MS : RELEASE_RETRY_MS;
  if (saved && Date.now() - saved.checkedAt < keep) return { version: saved.version || null, notes: saved.notes || [] };
  let found = null;
  try {
    const response = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" }, credentials: "omit", cache: "no-store" });
    if (response.ok) {
      const release = await response.json(), version = /^v?(\d+\.\d+\.\d+)$/.exec(String(release.tag_name || ""))?.[1];
      if (version) found = { version, notes: releaseNotes(release.body) };
    }
  } catch { /* offline: no reminder */ }
  // A failed check keeps the last known version and is retried after 30 minutes.
  const result = found || { version: saved?.version || null, notes: saved?.notes || [] };
  const checkedAt = found ? Date.now() : Date.now() - RELEASE_CHECK_MS + RELEASE_RETRY_MS;
  await chrome.storage.local.set({ latestRelease: { ...result, checkedAt } }).catch(() => {});
  return result;
}
// A new installer replaces the files but not the connector that is already
// running, so ask a freshly started one which release is installed.
function freshEngines() {
  return new Promise(resolve => {
    let port;
    try { port = chrome.runtime.connectNative(HOST); } catch { resolve(null); return; }
    const timer = setTimeout(() => { try { port.disconnect(); } catch {} resolve(null); }, 10_000);
    port.onMessage.addListener(message => { if (message.requestId !== "release" || message.event !== "done") return; clearTimeout(timer); try { port.disconnect(); } catch {} resolve(message); });
    port.onDisconnect.addListener(() => { clearTimeout(timer); resolve(null); });
    port.postMessage({ type: "engines", requestId: "release" });
  });
}
// "0.5.10" is newer than "0.5.9"; a connector that does not report a release is older than any.
const newer = (a, b) => { const parts = value => String(value || "0").split(".").map(Number); const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
// The AI tools and the connector's release. An installer replaces the files,
// not the connector that is already running, so every listing also asks a
// freshly started one (~40 ms) which release is installed; when that one is
// newer, the running one is switched over first, so the popup, the settings
// page and "重新检查" all show the installed version and its tools at once.
async function listEngines(checkLogin) {
  const list = () => streamNative({ type: "engines", checkLogin }).promise.then(result => { saveModelLabels(result?.engines); return result; });
  const [listed, fresh] = await Promise.all([list(), freshEngines()]);
  if (!listed?.ok || !fresh?.ok || !newer(fresh.release, listed.release)) return listed;
  reconnectConnector();
  return list();
}
// Stop the old running connector; the next request starts the new one.
function reconnectConnector() {
  const port = streamPort; if (!port) return;
  streamPort = null; bridgePrepared = false;
  for (const pending of streamPending.values()) { const error = new Error("本地连接已更新，请再试一次。"); error.code = "host-exited"; pending.reject(error); }
  streamPending.clear();
  try { port.disconnect(); } catch {}
}
function cancelStreams(tabId,runId) {
  const key=runId===undefined?String(tabId):`${tabId}:${runId}`;
  cancelEpoch.set(key,(cancelEpoch.get(key)||0)+1);
  const operations=tabStreams.get(tabId);
  for (const operation of operations || []) if(runId===undefined||operation.runId===runId){operation.cancel();operations.delete(operation);}
  if(!operations?.size)tabStreams.delete(tabId);
}
async function loadSegments() {
  if (segmentCache) return segmentCache;
  segmentLoading ||= chrome.storage.local.get('translationSegmentsV2').then(data => segmentCache = data.translationSegmentsV2 || {});
  return segmentLoading;
}
async function segmentKey(item, message) {
  const source = JSON.stringify([POLICY,message.engine,message.model||'',message.targetLanguage,item.kind||message.context?.scope,item.contextTitle||message.context?.title,item.contextBefore||'',item.contextAfter||'',item.text]);
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function scheduleCacheSave() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(()=>{
    const bounded={}; let size=0;
    for(const [key,value] of Object.entries(segmentCache||{}).sort((a,b)=>b[1].at-a[1].at)) {
      size += JSON.stringify(value).length*2;
      if(size>3*1024*1024)break;
      bounded[key]=value;
    }
    segmentCache=bounded;
    chrome.storage.local.set({translationSegmentsV2:bounded}).catch(()=>{});
  },300);
}
// slot "lookup": text the reader selected on the page (content/selection.js).
// It runs on the page's own session (sessionKey "<tab>:<run>:lookup"), so it
// can use an idle channel of that page without clearing or replacing it, but
// it is cancelled and routed apart from the page translation.
// A dictionary entry has several lines. A single line for a looked-up word
// came from an older local connector (a plain translation): not kept, so the
// entry shows up once the connector is updated.
const isEntry=text=>/\n/.test(String(text||''));
// words: the page also wants each article paragraph's less common words. A
// cached paragraph without them is asked again (with them).
const cleanWords=value=>Array.isArray(value)?value.filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string'&&typeof pair[1]==='string').slice(0,8).map(pair=>[pair[0].slice(0,80),pair[1].slice(0,60)]):undefined;
async function translateStream(message,tabId,documentId) {
  const lookup=message.slot==='lookup',streamId=lookup?`${message.runId}:lookup`:message.runId;
  const epoch=cancelEpoch.get(String(tabId))||0,runEpoch=cancelEpoch.get(`${tabId}:${streamId}`)||0;
  if(!Array.isArray(message.items)||!message.items.length||message.items.length>240||JSON.stringify(message).length>90000)throw new Error('翻译请求大小无效。');
  const cache=await loadSegments(), keys=await Promise.all(message.items.map(item=>segmentKey(item,message)));
  if(epoch!==(cancelEpoch.get(String(tabId))||0)||runEpoch!==(cancelEpoch.get(`${tabId}:${streamId}`)||0))throw new Error('翻译已停止。');
  const translations=[],missing=[],keyById=new Map(),wordIds=new Set(message.items.filter(item=>item.kind==='word').map(item=>item.id)),needWords=message.words===true&&!lookup;
  const emit=(item,meta={})=>{
    translations.push(item);
    chrome.tabs.sendMessage(tabId,{type:'translationChunk',runId:message.runId,item,...meta,...(lookup?{lookup:true}:{})},documentId?{documentId}:{}).catch(()=>{});
  };
  for(let i=0;i<message.items.length;i++){
    const item=message.items[i];keyById.set(item.id,keys[i]);
    const saved=cache[keys[i]];
    if(saved&&!(item.kind==='word'&&!isEntry(saved.text))&&!(needWords&&item.kind==='article'&&!Array.isArray(saved.words))){
      const effort=saved.effort,words=cleanWords(saved.words);
      emit({id:item.id,text:saved.text,...(words?{words}:{})},{cached:true,model:saved.model,provider:saved.provider,effort});
    }
    else missing.push(item);
  }
  if(!missing.length)return {ok:true,translations,cached:true};
  const operation=streamNative({type:'translateStream',version:1,items:missing,engine:message.engine,model:message.model,foreground:message.foreground===true,targetLanguage:message.targetLanguage,context:message.context,...(needWords?{words:true}:{}),sessionKey:`${tabId}:${message.runId}:${message.slot||0}`},event=>{
    const words=cleanWords(event.item.words),item={id:event.item.id,text:event.item.text,...(words?{words}:{})};
    if(!(wordIds.has(item.id)&&!isEntry(item.text))){segmentCache[keyById.get(item.id)]={text:item.text,...(words?{words}:{}),model:event.model,provider:event.provider,effort:event.effort,at:Date.now()};scheduleCacheSave();}
    emit(item,{model:event.model,provider:event.provider,effort:event.effort,cached:false});
  });
  operation.runId=streamId;
  const operations=tabStreams.get(tabId)||new Set();operations.add(operation);tabStreams.set(tabId,operations);
  try{
    const result=await operation.promise;
    if(!result?.ok)throw new Error(result?.error||'翻译失败。');
    return {...result,translations,cached:false};
  }finally{operations.delete(operation);if(!operations.size&&tabStreams.get(tabId)===operations)tabStreams.delete(tabId);}
}

// Toolbar badge per tab: "…" while translating, "✓" when done (cleared after a
// few seconds), "!" when something went wrong.
const badgeTimers = new Map();
function showBadge(tabId, state) {
  clearTimeout(badgeTimers.get(tabId));
  const set = (text, color) => { chrome.action.setBadgeText({ tabId, text }).catch(() => {}); if (color) chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {}); };
  if (state.error) set('!', '#D9434B');
  else if (state.phase === 'translating') set('…', '#2845D6');
  else if (state.phase === 'translated') { set('✓', '#1F9D6B'); badgeTimers.set(tabId, setTimeout(() => set(''), 5000)); }
  else set('');
}
