// HT Story Studio v0.3.0 — nối API tạo ảnh/video/lồng tiếng, tự viết từ đầu cho Hiển.
// Không dùng code, thư viện hay tài nguyên của bất kỳ repo nào khác. Không CDN,
// không tải script/font/ảnh từ ngoài. Toàn bộ giao diện + logic là 3 file local.
// Chỉ có 2 ngoại lệ, đều là DỊCH VỤ do chính Hiển chọn và tự nhập key, không phải
// code của ai: (1) nhà cung cấp ảnh/video A — endpoint api.minimax.io,
// (2) nhà cung cấp ảnh/video B — endpoint ark.ap-southeast.bytepluses.com,
// (3) giọng lồng tiếng local — server trên PC của Hiển, chuẩn /v1/audio/speech.
// BẢO MẬT: key CHỈ lưu trong localStorage trên máy người dùng (không file, không
// server trung gian, không console.log key). Mọi gọi API đi thẳng từ trình duyệt
// tới nhà cung cấp. LƯU Ý CORS: API của 2 nhà cung cấp trên là API server, trình
// duyệt có thể chặn (lỗi mạng/CORS) — khi đó app báo rõ và đưa lệnh curl để anh
// chạy trong Termux thay vì im lặng.
(function (root) {
  "use strict";

  var MINIMAX_BASE = "https://api.minimax.io";
  var BYTEPLUS_BASE = "https://ark.ap-southeast.bytepluses.com/api/v3";
  var STORE_KEY = "htStoryApiKeys";
  var VOICE_DEFAULT = "male-qn-qingse";

  // Giọng lồng tiếng: chọn trong thư viện giọng của tài khoản nhà cung cấp A
  // của anh (voice_id thay đổi theo tài khoản) — ô nhập cho phép gõ tay bất kỳ.
  var MINIMAX_VOICES = ["male-qn-qingse", "female-shaonv", "male-qn-jingying"];

  var PROVIDERS = {
    minimax: {
      id: "minimax", label: "MiniMax (Hailuo)",
      imageModel: "image-01", videoModel: "MiniMax-Hailuo-2.3", ttsModel: "speech-2.8-hd",
      imageUrl: MINIMAX_BASE + "/v1/image_generation",
      videoUrl: MINIMAX_BASE + "/v1/video_generation",
      videoQueryUrl: MINIMAX_BASE + "/v1/query/video_generation",
      fileUrl: MINIMAX_BASE + "/v1/files/retrieve",
      ttsUrl: MINIMAX_BASE + "/v1/t2a_v2"
    },
    byteplus: {
      id: "byteplus", label: "BytePlus (Seedream / Seedance)",
      imageModel: "seedream-5-0-flash-260915", videoModel: "dreamina-seedance-2-0-260128",
      imageUrl: BYTEPLUS_BASE + "/images/generations",
      videoUrl: BYTEPLUS_BASE + "/contents/generations/tasks",
      videoQueryUrl: BYTEPLUS_BASE + "/contents/generations/tasks"
    }
  };

  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function maskKey(k) {
    k = String(k || "");
    if (!k) return "(chưa nhập)";
    if (k.length <= 8) return "***";
    return k.slice(0, 3) + "***" + k.slice(-4);
  }
  function authHeaders(key) {
    return { "Authorization": "Bearer " + key, "Content-Type": "application/json" };
  }
  function err(message, code) {
    var e = new Error(message);
    e.code = code || "API_ERROR";
    return e;
  }
  // Dịch lỗi HTTP thành câu tiếng Việt, không lộ key hay body dài.
  function friendlyError(status, bodyText) {
    var b = String(bodyText || "").slice(0, 300);
    if (status === 401 || status === 403) return err("Key sai hoặc key không có quyền dùng model này. Kiểm tra lại key đã nhập.", "BAD_KEY");
    if (status === 402) return err("Tài khoản hết tiền/tín dụng. Nạp tiền vào tài khoản nhà cung cấp rồi thử lại.", "NO_CREDIT");
    if (status === 429) return err("Bị giới hạn số lần gọi (429). Đợi một lúc rồi thử lại.", "RATE_LIMIT");
    if (status === 400) return err("Nhà cung cấp từ chối tham số (400). " + (b ? "Chi tiết: " + b : "Thử rút ngắn prompt."), "BAD_REQUEST");
    if (status >= 500) return err("Máy chủ nhà cung cấp lỗi (" + status + "). Thử lại sau.", "SERVER_ERROR");
    return err("Gọi API lỗi (HTTP " + status + "). " + b, "HTTP_" + status);
  }
  function networkError(e) {
    // fetch ném TypeError khi mất mạng hoặc bị chặn CORS.
    return err("Không gọi được tới nhà cung cấp (mất mạng hoặc trình duyệt chặn CORS). Thử lại, hoặc dùng nút “Copy lệnh curl” để chạy trong Termux.", "NETWORK");
  }

  // ---- Lưu key (chỉ localStorage, không log key) ----
  function readKeys(storage) {
    try {
      var raw = storage.getItem(STORE_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return { minimax: o.minimax || "", byteplus: o.byteplus || "", vieneuUrl: o.vieneuUrl || "", vieneuVoice: o.vieneuVoice || "" };
    } catch (e) { return { minimax: "", byteplus: "", vieneuUrl: "", vieneuVoice: "" }; }
  }
  function saveKeys(storage, keys) {
    var o = { minimax: keys.minimax || "", byteplus: keys.byteplus || "", vieneuUrl: keys.vieneuUrl || "", vieneuVoice: keys.vieneuVoice || "" };
    storage.setItem(STORE_KEY, JSON.stringify(o));
    return o;
  }
  function deleteKey(storage, name) {
    var k = readKeys(storage);
    if (name === "minimax") k.minimax = "";
    if (name === "byteplus") k.byteplus = "";
    if (name === "vieneu") { k.vieneuUrl = ""; k.vieneuVoice = ""; }
    return saveKeys(storage, k);
  }
  function requireKey(keys, providerId) {
    var k = providerId === "byteplus" ? keys.byteplus : keys.minimax;
    if (!k) throw err("Chưa nhập key " + (PROVIDERS[providerId] ? PROVIDERS[providerId].label : providerId) + ". Vào tab “5. API & Lồng tiếng” nhập key trước.", "NO_KEY");
    return k;
  }

  // ---- Build payload (test được mà không cần key thật) ----
  function cameraCommand(camera) {
    // Lệnh máy quay của nhà cung cấp A dùng cú pháp [lệnh].
    if (camera === "Toàn cảnh") return "[Static shot]";
    if (camera === "Trung cảnh") return "[Push in]";
    if (camera === "Cận cảnh") return "[Zoom in]";
    if (camera === "Cận mặt") return "[Push in]";
    return "";
  }
  function videoPrompt(shot, providerId) {
    var base = "[" + shot.camera + "] " + shot.sceneTitle + " — " + shot.who + ": \"" + shot.text +
      "\" | bối cảnh Việt Nam, ánh sáng tự nhiên, phong cách phim ngắn, tỉ lệ 9:16";
    if (providerId === "minimax") return (base + " " + cameraCommand(shot.camera)).slice(0, 2000);
    return base.slice(0, 2000);
  }
  function imagePrompt(shot) {
    return ("[" + shot.camera + "] " + shot.sceneTitle + " — " + shot.who + ": \"" + shot.text +
      "\" | bối cảnh Việt Nam, ánh sáng tự nhiên, phong cách phim ngắn, tỉ lệ 9:16").slice(0, 1500);
  }
  function buildImageRequest(providerId, shot) {
    if (!shot || !shot.text) throw err("Shot trống, không tạo được ảnh.", "BAD_SHOT");
    if (providerId === "minimax") {
      return { url: PROVIDERS.minimax.imageUrl, body: { model: "image-01", prompt: imagePrompt(shot), aspect_ratio: "9:16", response_format: "url", n: 1 } };
    }
    if (providerId === "byteplus") {
      return { url: PROVIDERS.byteplus.imageUrl, body: { model: "seedream-5-0-flash-260915", prompt: imagePrompt(shot), size: "2K", sequential_image_generation: "disabled" } };
    }
    throw err("Nhà cung cấp ảnh không hỗ trợ: " + providerId, "BAD_PROVIDER");
  }
  function buildVideoRequest(providerId, shot, firstFrameUrl) {
    if (!shot || !shot.text) throw err("Shot trống, không tạo được video.", "BAD_SHOT");
    var prompt = videoPrompt(shot, providerId);
    if (providerId === "minimax") {
      var body = { model: "MiniMax-Hailuo-2.3", prompt: prompt, prompt_optimizer: true,
        duration: (shot.seconds || 6) > 6 ? 10 : 6, resolution: "768P" };
      if (firstFrameUrl) body.first_frame_image = firstFrameUrl;
      return { url: PROVIDERS.minimax.videoUrl, body: body };
    }
    if (providerId === "byteplus") {
      var content = [{ type: "text", text: prompt }];
      if (firstFrameUrl) content.push({ type: "image_url", image_url: { url: firstFrameUrl }, role: "first_frame" });
      var dur = Math.max(4, Math.min(15, Math.round(shot.seconds || 5)));
      return { url: PROVIDERS.byteplus.videoUrl, body: { model: "dreamina-seedance-2-0-260128", content: content, resolution: "720p", ratio: "9:16", duration: dur, generate_audio: true, watermark: false } };
    }
    throw err("Nhà cung cấp video không hỗ trợ: " + providerId, "BAD_PROVIDER");
  }
  function buildTtsRequest(text, voiceId) {
    var t = clean(text);
    if (!t) throw err("Thoại trống, không lồng tiếng được.", "BAD_SHOT");
    if (t.length >= 10000) throw err("Thoại dài quá giới hạn 10000 ký tự của MiniMax TTS.", "TOO_LONG");
    return { url: PROVIDERS.minimax.ttsUrl, body: {
      model: "speech-2.8-hd", text: t, stream: false, language_boost: "Vietnamese",
      output_format: "url",
      voice_setting: { voice_id: voiceId || VOICE_DEFAULT, speed: 1, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, bitrate: 128000, format: "mp3", channel: 1 }
    } };
  }
  function buildVieneuRequest(serverUrl, text, voice) {
    // Server giọng local tương thích chuẩn /v1/audio/speech (input/voice).
    var base = String(serverUrl || "").replace(/\/+$/, "");
    if (!base) throw err("Chưa nhập URL server VieNeu. Chạy server VieNeu trên PC rồi nhập URL vào ô cài đặt.", "NO_SERVER");
    if (!clean(text)) throw err("Thoại trống, không lồng tiếng được.", "BAD_SHOT");
    return { url: base + "/v1/audio/speech", body: { model: "vieneu", input: clean(text), voice: voice || "Trúc Ly", response_format: "mp3" } };
  }

  // ---- Đọc kết quả trả về (chịu được vài biến thể tên trường) ----
  function extractImageUrl(providerId, json) {
    if (!json) return "";
    if (providerId === "minimax") {
      var d = json.data || json;
      if (Array.isArray(d.images) && d.images.length) return d.images[0].url || d.images[0] || "";
      if (Array.isArray(d.image_urls) && d.image_urls.length) return d.image_urls[0] || "";
      return d.url || d.image_url || "";
    }
    if (Array.isArray(json.data) && json.data.length) return json.data[0].url || "";
    return (json.data && json.data.url) || json.url || "";
  }
  function extractAudio(json) {
    // MiniMax TTS: output_format=url -> data.audio là URL; hex -> chuỗi hex.
    var a = json && json.data ? json.data.audio : "";
    if (!a) return { kind: "none", value: "" };
    if (/^https?:\/\//i.test(a)) return { kind: "url", value: a };
    if (/^[0-9a-fA-F]+$/.test(a) && a.length % 2 === 0) return { kind: "hex", value: a };
    return { kind: "url", value: a };
  }
  function hexToBytes(hex) {
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }
  function checkBaseResp(json) {
    if (json && json.base_resp && json.base_resp.status_code !== 0) {
      throw err("Nhà cung cấp báo lỗi: " + (json.base_resp.status_msg || ("mã " + json.base_resp.status_code)), "PROVIDER_ERROR");
    }
  }

  // ---- Gọi HTTP (fetch được tiêm vào để test bằng mock) ----
  function defaultFetch() {
    if (typeof fetch !== "undefined") return fetch;
    throw err("Trình duyệt/môi trường này không có fetch.", "NO_FETCH");
  }
  async function callJson(fetchFn, url, options) {
    var res;
    try { res = await fetchFn(url, options); } catch (e) { throw networkError(e); }
    var text = "";
    try { text = await res.text(); } catch (e) { text = ""; }
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    if (!res.ok) throw friendlyError(res.status, text);
    return json || {};
  }

  async function createImage(fetchFn, providerId, key, shot) {
    var req = buildImageRequest(providerId, shot);
    var json = await callJson(fetchFn, req.url, { method: "POST", headers: authHeaders(key), body: JSON.stringify(req.body) });
    checkBaseResp(json);
    var url = extractImageUrl(providerId, json);
    if (!url) throw err("Nhà cung cấp trả về nhưng không có link ảnh. Thử lại hoặc đổi prompt.", "NO_RESULT");
    return { url: url, raw: json };
  }

  async function createVideoTask(fetchFn, providerId, key, shot, firstFrameUrl) {
    var req = buildVideoRequest(providerId, shot, firstFrameUrl);
    var json = await callJson(fetchFn, req.url, { method: "POST", headers: authHeaders(key), body: JSON.stringify(req.body) });
    checkBaseResp(json);
    var id = json.task_id || json.id;
    if (!id) throw err("Nhà cung cấp không trả task_id. Thử lại.", "NO_TASK");
    return { taskId: String(id) };
  }

  // Một lần hỏi trạng thái. Trả {done, failed, statusLabel, resultUrl, error}.
  async function pollVideoOnce(fetchFn, providerId, key, taskId) {
    var json, url;
    if (providerId === "minimax") {
      url = PROVIDERS.minimax.videoQueryUrl + "?task_id=" + encodeURIComponent(taskId);
      json = await callJson(fetchFn, url, { method: "GET", headers: { "Authorization": "Bearer " + key } });
      checkBaseResp(json);
      var st = String(json.status || "");
      if (st === "Success") {
        if (!json.file_id) throw err("Task xong nhưng không có file_id.", "NO_RESULT");
        var f = await callJson(fetchFn, PROVIDERS.minimax.fileUrl + "?file_id=" + encodeURIComponent(json.file_id),
          { method: "GET", headers: { "Authorization": "Bearer " + key } });
        var dl = (f.file && (f.file.download_url || f.file.backup_download_url)) || "";
        if (!dl) throw err("Lấy link video thất bại (file.retrieve không trả download_url).", "NO_RESULT");
        return { done: true, failed: false, statusLabel: "Success", resultUrl: dl };
      }
      if (st === "Fail") return { done: true, failed: true, statusLabel: "Fail", error: "Tạo video thất bại phía MiniMax. Thử đổi prompt hoặc tạo lại." };
      return { done: false, failed: false, statusLabel: st || "Processing" };
    }
    url = PROVIDERS.byteplus.videoQueryUrl + "/" + encodeURIComponent(taskId);
    json = await callJson(fetchFn, url, { method: "GET", headers: { "Authorization": "Bearer " + key } });
    var s2 = String(json.status || "");
    if (s2 === "succeeded") {
      var v = json.content && json.content.video_url;
      if (!v) throw err("Task xong nhưng không có video_url.", "NO_RESULT");
      return { done: true, failed: false, statusLabel: "succeeded", resultUrl: v };
    }
    if (s2 === "failed" || s2 === "expired" || s2 === "cancelled") {
      var msg = json.error ? (json.error.message || JSON.stringify(json.error).slice(0, 200)) : "";
      return { done: true, failed: true, statusLabel: s2, error: "Tạo video thất bại (" + s2 + "). " + msg };
    }
    return { done: false, failed: false, statusLabel: s2 || "running" };
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function pollVideoUntilDone(fetchFn, providerId, key, taskId, opts) {
    opts = opts || {};
    var intervalMs = opts.intervalMs || (providerId === "minimax" ? 10000 : 15000);
    var timeoutMs = opts.timeoutMs || 600000; // 10 phút rồi dừng, tránh polling vô hạn
    var started = Date.now();
    for (;;) {
      if (opts.signal && opts.signal.aborted) throw err("Đã huỷ theo dõi task.", "CANCELLED");
      var one = await pollVideoOnce(fetchFn, providerId, key, taskId);
      if (one.done) return one;
      if (Date.now() - started > timeoutMs) throw err("Hết 10 phút chờ mà video chưa xong. Task vẫn chạy phía nhà cung cấp — thử bấm “Kiểm tra lại task” sau.", "TIMEOUT");
      if (opts.onStatus) opts.onStatus(one.statusLabel);
      await sleep(intervalMs);
    }
  }

  async function createTts(fetchFn, key, text, voiceId) {
    var req = buildTtsRequest(text, voiceId);
    var json = await callJson(fetchFn, req.url, { method: "POST", headers: authHeaders(key), body: JSON.stringify(req.body) });
    checkBaseResp(json);
    var a = extractAudio(json);
    if (a.kind === "none") throw err("MiniMax TTS trả về nhưng không có audio.", "NO_RESULT");
    return a; // {kind:"url",value} hoặc {kind:"hex",value}
  }

  async function createVieneuTts(fetchFn, serverUrl, text, voice) {
    var req = buildVieneuRequest(serverUrl, text, voice);
    var res;
    try {
      res = await fetchFn(req.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body) });
    } catch (e) { throw networkError(e); }
    if (!res.ok) {
      var t = "";
      try { t = await res.text(); } catch (e) {}
      throw friendlyError(res.status, t);
    }
    var buf;
    if (typeof res.arrayBuffer === "function") buf = await res.arrayBuffer();
    else if (typeof res.text === "function") { var tx = await res.text(); buf = tx; }
    return { kind: "binary", value: buf };
  }

  // Kiểm tra key mà KHÔNG tốn phí tạo ảnh/video.
  // - MiniMax: không có endpoint liệt kê rẻ — dùng files/retrieve với file_id giả:
  //   401/403 = key sai; lỗi khác (400/404 hoặc base_resp != 0) = key đã qua xác thực.
  //   Đây là kiểm tra suy luận, ghi rõ trong UI.
  // - BytePlus: GET list tasks (page_size=1), 200 = key đúng.
  // - VieNeu: GET {server}/v1/models, 200 = server đang chạy.
  async function checkKey(fetchFn, providerId, key, extra) {
    if (!key) throw err("Chưa nhập key.", "NO_KEY");
    if (providerId === "minimax") {
      // ĐÃ KIỂM CHỨNG (12/12/2026, key giả): nhà cung cấp A trả HTTP 200 kèm
      // base_resp.status_code 1004 "login fail", KHÔNG trả 401. Vì vậy phải đọc
      // body: msg chứa login/auth/secret/key = key sai; lỗi khác (vd file không
      // tồn tại) = key đã qua xác thực.
      var res;
      try { res = await fetchFn(PROVIDERS.minimax.fileUrl + "?file_id=0", { method: "GET", headers: { "Authorization": "Bearer " + key } }); }
      catch (e) { throw networkError(e); }
      if (res.status === 401 || res.status === 403) throw err("Key MiniMax sai hoặc hết quyền (401/403).", "BAD_KEY");
      var txt = "";
      try { txt = await res.text(); } catch (e) {}
      var low = txt.toLowerCase();
      if (/login fail|auth|secret key|invalid.*key|unauthorized/i.test(low) && !/file.*not (found|exist)/i.test(low)) {
        throw err("Key MiniMax sai (nhà cung cấp báo login fail).", "BAD_KEY");
      }
      return { ok: true, note: "Key đã qua xác thực (kiểm tra bằng files/retrieve, không tốn phí tạo ảnh/video)." };
    }
    if (providerId === "byteplus") {
      var json = await callJson(fetchFn, PROVIDERS.byteplus.videoQueryUrl + "?page_size=1",
        { method: "GET", headers: { "Authorization": "Bearer " + key } });
      void json;
      return { ok: true, note: "Key BytePlus đúng (đọc được danh sách task, không tốn phí)." };
    }
    if (providerId === "vieneu") {
      var base = String((extra && extra.serverUrl) || "").replace(/\/+$/, "");
      if (!base) throw err("Chưa nhập URL server VieNeu.", "NO_SERVER");
      var r2;
      try { r2 = await fetchFn(base + "/v1/models", { method: "GET" }); } catch (e) { throw networkError(e); }
      if (!r2.ok) throw friendlyError(r2.status, "");
      return { ok: true, note: "Server VieNeu đang chạy tại " + base + "." };
    }
    throw err("Không biết kiểm tra provider: " + providerId, "BAD_PROVIDER");
  }

  // Lệnh curl để chạy trong Termux khi trình duyệt chặn CORS (key chỉ nằm trên máy anh).
  function curlForImage(providerId, key, shot) {
    var req = buildImageRequest(providerId, shot);
    return "curl -X POST '" + req.url + "' -H 'Authorization: Bearer " + key + "' -H 'Content-Type: application/json' -d '" + JSON.stringify(req.body).replace(/'/g, "'\\''") + "'";
  }
  function curlForVideo(providerId, key, shot, firstFrameUrl) {
    var req = buildVideoRequest(providerId, shot, firstFrameUrl);
    return "curl -X POST '" + req.url + "' -H 'Authorization: Bearer " + key + "' -H 'Content-Type: application/json' -d '" + JSON.stringify(req.body).replace(/'/g, "'\\''") + "'";
  }

  var api = {
    PROVIDERS: PROVIDERS, MINIMAX_VOICES: MINIMAX_VOICES, VOICE_DEFAULT: VOICE_DEFAULT,
    MINIMAX_BASE: MINIMAX_BASE, BYTEPLUS_BASE: BYTEPLUS_BASE,
    maskKey: maskKey, readKeys: readKeys, saveKeys: saveKeys, deleteKey: deleteKey, requireKey: requireKey,
    friendlyError: friendlyError, cameraCommand: cameraCommand, videoPrompt: videoPrompt, imagePrompt: imagePrompt,
    buildImageRequest: buildImageRequest, buildVideoRequest: buildVideoRequest,
    buildTtsRequest: buildTtsRequest, buildVieneuRequest: buildVieneuRequest,
    extractImageUrl: extractImageUrl, extractAudio: extractAudio, hexToBytes: hexToBytes,
    createImage: createImage, createVideoTask: createVideoTask, pollVideoOnce: pollVideoOnce,
    pollVideoUntilDone: pollVideoUntilDone, createTts: createTts, createVieneuTts: createVieneuTts,
    checkKey: checkKey, curlForImage: curlForImage, curlForVideo: curlForVideo, defaultFetch: defaultFetch
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HTStoryAI = api;
})(typeof window !== "undefined" ? window : globalThis);
