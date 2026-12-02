// Settings page: 激活. Activated, in the trial, or the trial is over; unless
// activated, a box for the activation code. Outside the plugin (options.html
// opened as a plain page) it keeps its state in localStorage, so the section
// can be tried in any browser.
(() => {
  const $ = selector => document.querySelector(selector);
  const { access, activate } = globalThis.TranslocalLicense;
  const store = globalThis.chrome?.runtime?.id ? chrome.storage.local : {
    get: async keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem("translocal." + key) ?? undefined])),
    set: async items => Object.entries(items).forEach(([key, value]) => localStorage.setItem("translocal." + key, value))
  };
  const escape = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  function render(now, wrong = false) {
    const box = $("#license-box");
    if (now.state === "paid") { box.innerHTML = `<div class="line"><div class="lbl"><b>已激活</b><span class="mono">${escape(now.id)}</span></div></div>`; return; }
    const status = now.state === "trial" ? `<b>试用中</b><span>还剩 ${now.daysLeft} 天</span>` : "<b>试用已结束</b>";
    box.innerHTML = `<div class="line"><div class="lbl">${status}</div></div>
      <form class="line" id="license-form"><input id="license-code" class="field" autocomplete="off" spellcheck="false" placeholder="激活码" aria-label="激活码">
        <button type="submit" class="btn pri">激活</button>${wrong ? `<p class="license-msg" role="alert">激活码不对</p>` : ""}</form>`;
  }

  document.addEventListener("submit", async event => {
    if (event.target.id !== "license-form") return;
    event.preventDefault();
    const code = $("#license-code").value;
    if (!code.trim()) { $("#license-code").focus(); return; }
    const ok = await activate(store, code);
    render(await access(store), !ok);
    if (!ok) { $("#license-code").value = code; $("#license-code").focus(); }
  });

  access(store).then(now => render(now));
})();
