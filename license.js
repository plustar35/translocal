// 7-day trial, then an activation code. The trial starts the first time the
// plugin looks. An activation code is made on the seller's own computer by
// scripts/license-code.mjs and signed with a private key that never leaves it;
// the plugin checks the signature with the public key below, so a code works
// offline and cannot be made up. No server, no accounts.
// Loaded by the popup, the settings page and the background.
(() => {
  const TRIAL_DAYS = 7, DAY = 86_400_000;
  const PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEEL+jtuQCA2+fiXx4f8/9mOzfgnbNIOmJnNI/REHi3c28zah4gznyVqzq2Qws3zrexRpMyE4i5MHSYjj5J92RHw==";
  const bytes = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  // People paste codes with spaces or line breaks in them.
  const clean = code => String(code || "").replace(/\s+/g, "");

  // A code is "<id>.<signature of 'translocal:<id>'>". The id when it is ours, else null.
  async function verify(code, publicKey = PUBLIC_KEY) {
    try {
      const [id, signature, extra] = clean(code).split(".");
      if (!/^[A-Z0-9]{6,20}$/.test(id || "") || !signature || extra !== undefined) return null;
      const key = await crypto.subtle.importKey("spki", bytes(publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const good = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, bytes(signature), new TextEncoder().encode("translocal:" + id));
      return good ? id : null;
    } catch { return null; }
  }

  // { state: "paid", id } | { state: "trial", daysLeft } | { state: "over" }.
  // storage: chrome.storage.local, or anything with the same get/set.
  async function access(storage, now = Date.now()) {
    const { licenseCode, trialStart } = await storage.get(["licenseCode", "trialStart"]);
    const id = licenseCode ? await verify(licenseCode) : null;
    if (id) return { state: "paid", id };
    let start = Number(trialStart);
    if (!start) { start = now; await storage.set({ trialStart: start }); }
    const daysLeft = Math.ceil((start + TRIAL_DAYS * DAY - now) / DAY);
    return daysLeft > 0 ? { state: "trial", daysLeft: Math.min(daysLeft, TRIAL_DAYS) } : { state: "over" };
  }

  // Keep a good code; false (and nothing kept) for a wrong one.
  async function activate(storage, code) {
    if (!await verify(code)) return false;
    await storage.set({ licenseCode: clean(code) });
    return true;
  }

  globalThis.TranslocalLicense = { TRIAL_DAYS, PUBLIC_KEY, verify, access, activate };
})();
