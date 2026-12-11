// HT API client v0.7.0 — nối HT Story Studio với HT API local của riêng Hiển.
// v0.7.0 thêm: autoFilm() gọi POST /auto-film (kế hoạch cắt ghép tự động);
// server tắt thì app fallback logic trong trình duyệt, không lỗi.
// Không cần key, không tốn tiền. Có server thì gọi API local, không có thì
// app dùng logic trong trình duyệt như cũ (fallback), không lỗi.
// Chạy được cả trong trình duyệt (window) và Node (module.exports) để test.
(function (root) {
  "use strict";

  var VERSION = "0.7.0";
  var DEFAULT_TIMEOUT = 10000;
  var DEFAULT_URL = "http://127.0.0.1:8765";

  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

  function baseUrl(prefs) {
    var u = clean(prefs && prefs.htApiUrl);
    return (u || DEFAULT_URL).replace(/\/+$/, "");
  }

  function isEnabled(prefs) {
    return !!(prefs && prefs.htApiEnabled === true);
  }

  function getFetch() {
    if (typeof fetch !== "undefined") return fetch;
    return null;
  }

  function timeoutMs(ms) {
    // Mặc định 10 giây: Android cần thời gian đánh thức Termux khi chuyển app.
    return Math.max(1000, Math.min(15000, Number(ms) || DEFAULT_TIMEOUT));
  }

  function sleep(ms) {
    return new Promise(function (res) { setTimeout(res, ms); });
  }

  async function callOnce(fetchFn, url, path, body, ms) {
    var ctl = null;
    var opts = { method: body == null ? "GET" : "POST",
      headers: { "Content-Type": "application/json" } };
    if (body != null) opts.body = JSON.stringify(body);
    if (typeof AbortController !== "undefined") {
      ctl = new AbortController();
      opts.signal = ctl.signal;
      setTimeout(function () { try { ctl.abort(); } catch (e) {} }, timeoutMs(ms));
    }
    var res;
    try {
      res = await fetchFn(url + path, opts);
    } catch (e) {
      var err = new Error("Không gọi được HT API ở " + url + " — server có thể đã ngủ khi anh chuyển app (Android cho Termux ngủ) hoặc chưa bật. Bật lại bằng: cd ~/ht-api && sh run.sh (chạy nền, giữ máy thức), rồi bấm Kiểm tra lại.");
      err.code = "HT_API_OFFLINE";
      throw err;
    }
    var text = "";
    try { text = await res.text(); } catch (e) {}
    var data = null;
    try { data = JSON.parse(text); } catch (e) {}
    if (!res.ok || !data || data.ok !== true) {
      var err2 = new Error((data && data.error && data.error.message) ||
        ("HT API trả lỗi HTTP " + res.status + "."));
      err2.code = (data && data.error && data.error.code) || "HT_API_ERROR";
      throw err2;
    }
    return data;
  }

  async function call(fetchFn, url, path, body, ms) {
    // Thử lại 1 lần sau 1 giây: lần đầu thường rớt vì Termux vừa bị đánh thức.
    try {
      return await callOnce(fetchFn, url, path, body, ms);
    } catch (e) {
      if (e && e.code === "HT_API_OFFLINE") {
        await sleep(1000);
        return await callOnce(fetchFn, url, path, body, ms);
      }
      throw e;
    }
  }

  async function checkHealth(fetchFn, prefs, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    var data = await call(f, baseUrl(prefs), "/health", null, ms);
    return { ok: true, service: data.service, version: data.version, mode: data.mode };
  }

  async function parseScript(fetchFn, prefs, script, name, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    return call(f, baseUrl(prefs), "/parse-script",
      { script: script, name: name }, ms);
  }

  async function getPrompt(fetchFn, prefs, shot, preset, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    return call(f, baseUrl(prefs), "/prompt",
      { shot: shot, preset: preset }, ms);
  }

  async function getVoices(fetchFn, prefs, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    return call(f, baseUrl(prefs), "/voices", null, ms);
  }

  async function getTtsInfo(fetchFn, prefs, text, opts, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    opts = opts || {};
    return call(f, baseUrl(prefs), "/tts-info",
      { text: text, voice: opts.voice || "", rate: opts.rate || 1, pitch: opts.pitch || 1 }, ms);
  }

  async function getFrame(fetchFn, prefs, preset, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    return call(f, baseUrl(prefs), "/frame", { preset: preset }, ms);
  }

  async function autoFilm(fetchFn, prefs, script, name, preset, ms) {
    var f = fetchFn || getFetch();
    if (!f) throw new Error("Trình duyệt này không có fetch.");
    return call(f, baseUrl(prefs), "/auto-film",
      { script: script, name: name, preset: preset || "tiktok" }, ms);
  }

  var api = {
    VERSION: VERSION, DEFAULT_URL: DEFAULT_URL, DEFAULT_TIMEOUT: DEFAULT_TIMEOUT,
    baseUrl: baseUrl, isEnabled: isEnabled,
    checkHealth: checkHealth, parseScript: parseScript,
    getPrompt: getPrompt, getVoices: getVoices,
    getTtsInfo: getTtsInfo, getFrame: getFrame, autoFilm: autoFilm
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HTStoryHTAPI = api;
})(typeof window !== "undefined" ? window : globalThis);
