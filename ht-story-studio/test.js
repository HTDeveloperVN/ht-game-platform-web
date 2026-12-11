// Test logic lõi HT Story Studio — chạy bằng: node test.js
// Không phải test framework, chỉ là kiểm tra chạy thật, in PASS/FAIL rõ ràng.
const H = require("./app.js");
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS  " + name); }
  else { fail++; console.log("FAIL  " + name + (extra !== undefined ? " :: " + JSON.stringify(extra) : "")); }
}
const script = "[CẢNH Quán phở buổi sáng]\nBà Tư: Sáng nay phở ngon lắm, con ăn thử một bát đi.\nMinh: Con chỉ ghé mua mang về, mẹ con đang đợi ở nhà.\n[CẢNH Con hẻm sau quán]\nLan: Anh Minh, sao anh đứng đây lâu vậy?\nMinh: Anh đang nghĩ, hay mình mở thêm một quán nhỏ ở đầu hẻm?";
const scenes = H.parseScript(script);
check("tách được 2 cảnh", scenes.length === 2, scenes.length);
check("cảnh 1 có 2 dòng thoại", scenes[0].lines.length === 2, scenes[0].lines);
check("nhận đúng tên thoại Bà Tư", scenes[0].lines[0].who === "Bà Tư", scenes[0].lines[0]);
check("kịch bản trống -> 1 cảnh rỗng, 0 shot", H.buildShots(H.parseScript("")).length === 0);
check("lời dẫn không có tên vẫn thành shot", H.buildShots(H.parseScript("Trời mưa.")).length === 1);
const p = H.makeProject("Quán phở cuối phố", script);
check("dự án có 4 shot", p.shots.length === 4, p.shots.length);
check("tổng thời lượng > 0", p.totalSeconds > 0, p.totalSeconds);
check("fmtTime 65 -> 1:05", H.fmtTime(65) === "1:05", H.fmtTime(65));
check("mọi shot 2-8 giây", p.shots.every(s => s.seconds >= 2 && s.seconds <= 8), p.shots.map(s => s.seconds));
check("mọi shot trong sân khấu 0-100", p.shots.every(s => s.actorX >= 0 && s.actorX <= 100 && s.actorY >= 0 && s.actorY <= 100));
check("camera hợp lệ", p.shots.every(s => H.CAMERAS.includes(s.camera)));
check("validate dự án tốt -> rỗng", H.validateProject(p) === "", H.validateProject(p));
check("validate dự án rỗng -> báo lỗi", H.validateProject({ scenes: [], shots: [] }) !== "");
check("validate null -> báo lỗi", H.validateProject(null) !== "");
check("shotPrompt có 9:16 và tên cảnh", H.shotPrompt(p.shots[0]).includes("9:16") && H.shotPrompt(p.shots[0]).includes(p.shots[0].sceneTitle));
check("export JSON đọc lại được", JSON.parse(JSON.stringify(p)).shots.length === 4);
// ---- Test API (api.js) — dùng mock fetch, KHÔNG cần key thật, KHÔNG gọi mạng ----
const AI = require("./api.js");
function makeRes(status, body) {
  return { ok: status >= 200 && status < 300, status: status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
}
function memStore() {
  var m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
}
const shot4 = p.shots[0]; // Bà Tư, Toàn cảnh? camera gợi ý theo dòng
check("api: ảnh MiniMax đúng model + 9:16", (() => {
  const r = AI.buildImageRequest("minimax", shot4);
  return r.url === "https://api.minimax.io/v1/image_generation" && r.body.model === "image-01" && r.body.aspect_ratio === "9:16" && r.body.prompt.length <= 1500;
})());
check("api: ảnh BytePlus đúng model Seedream", (() => {
  const r = AI.buildImageRequest("byteplus", shot4);
  return r.url === "https://ark.ap-southeast.bytepluses.com/api/v3/images/generations" && r.body.model === "seedream-5-0-flash-260915" && r.body.size === "2K";
})());
check("api: video MiniMax Hailuo 2.3, prompt <= 2000", (() => {
  const r = AI.buildVideoRequest("minimax", shot4, "");
  return r.url === "https://api.minimax.io/v1/video_generation" && r.body.model === "MiniMax-Hailuo-2.3" && r.body.prompt.length <= 2000 && (r.body.duration === 6 || r.body.duration === 10);
})());
check("api: video BytePlus Seedance 2.0, ratio 9:16", (() => {
  const r = AI.buildVideoRequest("byteplus", shot4, "");
  return r.url === "https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks" && r.body.model === "dreamina-seedance-2-0-260128" && r.body.ratio === "9:16" && r.body.content[0].type === "text";
})());
check("api: video BytePlus kèm first_frame", (() => {
  const r = AI.buildVideoRequest("byteplus", shot4, "https://x.test/a.jpg");
  return r.body.content.length === 2 && r.body.content[1].role === "first_frame";
})());
check("api: TTS MiniMax speech-2.8-hd + Vietnamese", (() => {
  const r = AI.buildTtsRequest("Xin chào.", "male-qn-qingse");
  return r.url === "https://api.minimax.io/v1/t2a_v2" && r.body.model === "speech-2.8-hd" && r.body.language_boost === "Vietnamese" && r.body.output_format === "url" && r.body.voice_setting.voice_id === "male-qn-qingse";
})());
check("api: TTS thoại trống -> ném lỗi", (() => { try { AI.buildTtsRequest("   ", ""); return false; } catch (e) { return e.code === "BAD_SHOT"; } })());
check("api: TTS quá 10000 ký tự -> ném lỗi", (() => { try { AI.buildTtsRequest("a".repeat(10001), ""); return false; } catch (e) { return e.code === "TOO_LONG"; } })());
check("api: đọc link ảnh MiniMax dạng images[]", AI.extractImageUrl("minimax", { data: { images: [{ url: "https://x/a.jpg" }] } }) === "https://x/a.jpg");
check("api: đọc link ảnh BytePlus dạng data[]", AI.extractImageUrl("byteplus", { data: [{ url: "https://x/b.jpg" }] }) === "https://x/b.jpg");
check("api: TTS audio URL nhận dạng url", AI.extractAudio({ data: { audio: "https://x/c.mp3" } }).kind === "url");
check("api: TTS audio hex nhận dạng hex", AI.extractAudio({ data: { audio: "fffb90c4" } }).kind === "hex");
check("api: hexToBytes fffb -> [255,251]", (() => { const b = AI.hexToBytes("fffb"); return b[0] === 255 && b[1] === 251; })());
check("api: maskKey không lộ giữa key", (() => { const m = AI.maskKey("sk-abcdefgh12345678"); return m.indexOf("defgh123") === -1 && m.endsWith("5678"); })());
check("api: lưu/đọc/xoá key trong store", (() => {
  const st = memStore();
  AI.saveKeys(st, { minimax: "k1", byteplus: "k2", vieneuUrl: "http://x:8000", vieneuVoice: "Trúc Ly" });
  const k = AI.readKeys(st);
  AI.deleteKey(st, "minimax");
  return k.minimax === "k1" && k.byteplus === "k2" && AI.readKeys(st).minimax === "";
})());
check("api: requireKey trống -> ném NO_KEY", (() => { try { AI.requireKey({ minimax: "", byteplus: "" }, "minimax"); return false; } catch (e) { return e.code === "NO_KEY"; } })());
check("api: lỗi 401 dịch ra BAD_KEY", AI.friendlyError(401, "").code === "BAD_KEY");
check("api: lỗi 429 dịch ra RATE_LIMIT", AI.friendlyError(429, "").code === "RATE_LIMIT");
check("api: VieNeu chưa nhập server -> ném NO_SERVER", (() => { try { AI.buildVieneuRequest("", "Xin chào", "Trúc Ly"); return false; } catch (e) { return e.code === "NO_SERVER"; } })());
check("api: VieNeu request đúng dạng OpenAI", (() => {
  const r = AI.buildVieneuRequest("http://127.0.0.1:8000/", "Xin chào", "Trúc Ly");
  return r.url === "http://127.0.0.1:8000/v1/audio/speech" && r.body.input === "Xin chào" && r.body.voice === "Trúc Ly";
})());

// ---- Test độc lập v0.3.0: không dính repo/thư viện ngoài ----
const fs = require("fs");
const path = require("path");
check("version dự án khớp version trong footer index.html", (() => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const m = html.match(/HT Story Studio v(\d+\.\d+\.\d+)/);
  return !!m && p.version === m[1];
})(), p.version);
check("độc lập: 7 file prototype không chứa từ khóa repo ngoài", (() => {
  const banned = ["toonflow", "hbai", "github", "gitlab", "bitbucket", "truman",
    "unpkg", "jsdelivr", "cdnjs", "googleapis", "gstatic", "cdn.jsdelivr",
    "vue", "react", "three.js", "pinia", "vite", "electrobun", "geckview",
    "alibaba", "wan", "comfyui"];
  for (const f of ["index.html", "app.js", "api.js", "style.css", "free.js", "frames.js", "ht-api.js"]) {
    // Ngoại lệ duy nhất đã ghi trong KIEM-CHUNG-DOC-LAP.md mục 3.1: tên thư mục
    // làm việc trên đĩa là "toonflow-rieng" (giữ nguyên để khỏi lệch đường dẫn).
    // Chỉ miễn đúng chuỗi tên thư mục đó; chữ "toonflow" đứng một mình vẫn bị bắt.
    const txt = fs.readFileSync(path.join(__dirname, f), "utf8").toLowerCase().split("toonflow-rieng").join("");
    for (const w of banned) { if (txt.includes(w)) return false; }
  }
  return true;
})());
// ---- Test miễn phí 0 đồng v0.4.0 (free.js) — không key, không gọi mạng ----
const FR = require("./free.js");
check("free: version khớp version dự án", FR.VERSION === p.version, FR.VERSION);
check("free: mặc định API trả phí TẮT (không prefs)", FR.isPaidEnabled() === false);
check("free: mặc định API trả phí TẮT (prefs rỗng)", FR.isPaidEnabled({}) === false);
check("free: API trả phí TẮT khi paidEnabled=false", FR.isPaidEnabled({ paidEnabled: false }) === false);
check("free: API trả phí chỉ BẬT khi paidEnabled=true", FR.isPaidEnabled({ paidEnabled: true }) === true);
check("free: cổng chặn báo rõ đang miễn phí", FR.paidGateMessage().includes("miễn phí 0 đồng"));
check("free: giọng đọc mặc định vi-VN, tốc độ 1", (() => { const s = FR.speechSettings("Xin chào.", {}); return s.lang === "vi-VN" && s.rate === 1 && s.pitch === 1; })());
check("free: tốc độ kẹp 0.5-2", FR.speechSettings("Xin chào.", { rate: 9 }).rate === 2 && FR.speechSettings("Xin chào.", { rate: 0 }).rate === 0.5);
check("free: thoại trống -> BAD_SHOT", (() => { try { FR.speechSettings("   ", {}); return false; } catch (e) { return e.code === "BAD_SHOT"; } })());
check("free: chọn được giọng tiếng Việt", FR.pickVoice([{ name: "English", lang: "en-US" }, { name: "Tiếng Việt", lang: "vi-VN" }], "vi").name === "Tiếng Việt");
check("free: không có giọng Việt -> null", FR.pickVoice([{ name: "English", lang: "en-US" }], "vi") === null);
check("free: thoại ngắn không chia", FR.splitSpeech("Xin chào.", 180).length === 1);
check("free: thoại dài chia thành đoạn <=180 ký tự và ghép lại đủ", (() => {
  const t = "Bà Tư nói một câu rất dài. Minh trả lời cũng rất dài. Lan lại nói thêm một câu nữa cho đủ dài để phải chia nhỏ ra thành nhiều đoạn.";
  const parts = FR.splitSpeech(t.repeat(3), 180);
  return parts.length > 1 && parts.every(x => x.length <= 180) && parts.join(" ").replace(/\s+/g, " ") === t.repeat(3).replace(/\s+/g, " ");
})());
check("free: bảng màu cảnh 1 và 5 giống nhau (xoay vòng)", FR.scenePalette(1).sky === FR.scenePalette(5).sky);
check("free: cùng tên nhân vật luôn cùng màu áo", FR.chibiColors("Bà Tư").shirt === FR.chibiColors("Bà Tư").shirt);
check("free: tên file xuất video đúng dạng ten-YYYYMMDD.webm", FR.exportFileName("Quán phở cuối phố", new Date("2026-12-12T00:00:00Z")) === "Quán-phở-cuối-phố-20261212.webm");
check("free: tên file trống -> phim-YYYYMMDD.webm", FR.exportFileName("   ", new Date("2026-12-12T00:00:00Z")) === "phim-20261212.webm");
check("free: tổng thời lượng xuất = tổng giây các shot", FR.totalExportSeconds(p.shots) === p.totalSeconds);
check("free: chọn định dạng ghi video đầu tiên được hỗ trợ", FR.pickRecorderMime(m => m.indexOf("vp9") !== -1) === "video/webm;codecs=vp9,opus");
check("free: không hỗ trợ định dạng nào -> chuỗi rỗng", FR.pickRecorderMime(() => false) === "");
check("free: vẽ khung hình bằng mock ctx, có chữ thoại và tên cảnh", (() => {
  const calls = [];
  const ctx = {
    fillStyle: "", font: "", textAlign: "",
    fillRect: (x, y, w, h) => calls.push(["fillRect", w, h]),
    beginPath: () => calls.push(["beginPath"]),
    arc: () => calls.push(["arc"]),
    fill: () => calls.push(["fill"]),
    fillText: (t) => calls.push(["fillText", String(t)]),
    measureText: (t) => ({ width: String(t).length * 10 })
  };
  const r = FR.drawFreeFrame(ctx, p.shots[0], { width: 540, height: 960 });
  const texts = calls.filter(c => c[0] === "fillText").map(c => c[1]).join(" ");
  return r.width === 540 && r.height === 960 && r.lines >= 1 && texts.includes("Bà Tư") && texts.includes(p.shots[0].sceneTitle);
})());
check("free: vị trí diễn viên đổi thì khung vẽ đổi (actorX khác nhau)", (() => {
  function mockCtx() {
    const arcs = [];
    return { ctx: {
      fillStyle: "", font: "", textAlign: "",
      fillRect: () => {}, beginPath: () => {}, arc: (x) => arcs.push(x), fill: () => {},
      fillText: () => {}, measureText: (t) => ({ width: String(t).length * 10 })
    }, arcs };
  }
  const a = mockCtx(), b = mockCtx();
  FR.drawFreeFrame(a.ctx, Object.assign({}, p.shots[0], { actorX: 10 }), { width: 540, height: 960 });
  FR.drawFreeFrame(b.ctx, Object.assign({}, p.shots[0], { actorX: 90 }), { width: 540, height: 960 });
  return JSON.stringify(a.arcs) !== JSON.stringify(b.arcs);
})());
check("free: module miễn phí không gọi fetch/API trả phí", (() => {
  const txt = fs.readFileSync(path.join(__dirname, "free.js"), "utf8");
  return !txt.includes("fetch(") && !txt.includes("minimax") && !txt.includes("byteplus") && !txt.includes("Authorization");
})());
check("free: index.html có công tắc trả phí tắt mặc định + nút xuất video miễn phí", (() => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  return html.includes('id="paidToggle"') && html.includes('id="btnExportFree"') && html.includes('id="btnSpeakAll"') && html.includes("free.js");
})());

// ---- Mới v0.6.2: TTS native Android (HTAndroidTTS) cho APK ----
// WebView Android không có Web Speech nên app phải gọi cầu native trước.
function mockNativeTts(calls) {
  return { speak: function (text, rate, pitch, add) { calls.push({ text: text, rate: rate, pitch: pitch, add: !!add }); return true; },
    stop: function () { calls.push({ stop: true }); return true; } };
}
check("native: version free khớp version dự án", FR.VERSION === p.version, FR.VERSION);
check("native: có HTAndroidTTS -> route native", FR.speakRoute({ HTAndroidTTS: mockNativeTts([]) }) === "native");
check("native: không có cầu, có speechSynthesis -> route webspeech", FR.speakRoute({ speechSynthesis: {} }) === "webspeech");
check("native: không có cầu lẫn speechSynthesis -> route none", FR.speakRoute({}) === "none");
check("native: không có cầu -> nativeTtsAvailable false", FR.nativeTtsAvailable({}) === false);
check("native: gọi đúng cầu, tốc độ/cao độ kẹp đúng, đoạn sau dùng QUEUE_ADD", (() => {
  const calls = [];
  const ok = FR.nativeTtsCall({ HTAndroidTTS: mockNativeTts(calls) }, "Bà Tư: Sáng nay phở ngon lắm, con ăn thử một bát đi. Minh: Con chỉ ghé mua mang về.", { rate: 9, pitch: 1 });
  return ok === true && calls.length >= 1 && calls[0].rate === 2 && calls[0].add === false && (calls.length === 1 || calls[1].add === true);
})());
check("native: cầu trả false -> nativeTtsCall false để app rơi xuống Web Speech", (() => {
  const bad = { speak: function () { return false; }, stop: function () {} };
  return FR.nativeTtsCall({ HTAndroidTTS: bad }, "Xin chào.", {}) === false;
})());
check("native: stopNativeTts gọi cầu stop", (() => {
  const calls = [];
  return FR.stopNativeTts({ HTAndroidTTS: mockNativeTts(calls) }) === true && calls.some(function (c) { return c.stop; });
})());
check("native: stopNativeTts không có cầu -> false, không ném lỗi", FR.stopNativeTts({}) === false);
check("native: index.html gọi HTAndroidTTS trước Web Speech, alert cũ đã đổi", (() => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const iNative = html.indexOf("nativeTtsAvailable");
  const iAlert = html.indexOf("Trình duyệt này không có giọng đọc miễn phí");
  return iNative !== -1 && iAlert === -1 && html.includes("HTAndroidTTS") && html.includes("Cài đặt Android");
})());

// ---- Test HT API local v0.6.1 (ht-api.js) — mock fetch, KHÔNG cần server thật ----
const HTAPI = require("./ht-api.js");
check("htapi: version 0.7.0", HTAPI.VERSION === "0.7.0", HTAPI.VERSION);
check("htapi: timeout mặc định 10000ms", HTAPI.DEFAULT_TIMEOUT === 10000, HTAPI.DEFAULT_TIMEOUT);
check("htapi: địa chỉ mặc định 127.0.0.1:8765", HTAPI.DEFAULT_URL === "http://127.0.0.1:8765");
check("htapi: mặc định TẮT (không prefs)", HTAPI.isEnabled() === false);
check("htapi: chỉ BẬT khi htApiEnabled=true", HTAPI.isEnabled({ htApiEnabled: true }) === true);
check("htapi: baseUrl dùng địa chỉ anh nhập, bỏ dấu / cuối", HTAPI.baseUrl({ htApiUrl: "http://127.0.0.1:9000/" }) === "http://127.0.0.1:9000");
check("htapi: baseUrl rỗng -> mặc định", HTAPI.baseUrl({}) === "http://127.0.0.1:8765");
check("htapi: module không chứa từ khóa repo ngoài", (() => {
  const banned = ["toonflow", "hbai", "github", "gitlab", "bitbucket", "truman",
    "unpkg", "jsdelivr", "cdnjs", "googleapis", "gstatic", "cdn.jsdelivr",
    "vue", "react", "three.js", "pinia", "vite", "electrobun", "geckview",
    "alibaba", "wan", "comfyui"];
  const txt = fs.readFileSync(path.join(__dirname, "ht-api.js"), "utf8").toLowerCase();
  return banned.every(w => !txt.includes(w));
})());
check("htapi: index.html có ô bật HT API + nút kiểm tra + nạp ht-api.js", (() => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  return html.includes('id="htApiToggle"') && html.includes('id="btnCheckHtApi"') && html.includes('src="ht-api.js"') && html.includes("HT API local");
})());

// ---- Test khung viền chuyên nghiệp v0.5.0 (frames.js) ----
const FM = require("./frames.js");
check("khung: version frames khớp version dự án", FM.VERSION === p.version, FM.VERSION);
check("khung: đủ 6 mẫu, id không trùng", FM.PRESETS.length === 6 && new Set(FM.PRESETS.map(x => x.id)).size === 6);
check("khung: preset lạ -> về TikTok dọc mặc định", FM.getPreset("khong-co").id === "tiktok");
check("khung: TikTok 9:16 -> canvas 540x960", (() => { const s = FM.frameCanvasSize("tiktok", FM.defaultFrameOpts(), 960); return s.width === 540 && s.height === 960; })());
check("khung: YouTube 16:9 -> canvas 960x540", (() => { const s = FM.frameCanvasSize("youtube", FM.defaultFrameOpts(), 960); return s.width === 960 && s.height === 540; })());
check("khung: Điện ảnh 2.39:1 -> canvas 960x402", (() => { const s = FM.frameCanvasSize("dien-anh", FM.defaultFrameOpts(), 960); return s.width === 960 && s.height === 402; })());
check("khung: Vuông 1:1 -> canvas 960x960", (() => { const s = FM.frameCanvasSize("vuong", FM.defaultFrameOpts(), 960); return s.width === 960 && s.height === 960; })());
check("khung: Điện ảnh + letterbox -> khung chứa 960x540, vạch đen ~69px", (() => {
  const o = Object.assign(FM.defaultFrameOpts(), { preset: "dien-anh", letterbox: true });
  const s = FM.frameCanvasSize("dien-anh", o, 960);
  const b = FM.letterboxBars("dien-anh", 960, 540, o);
  return s.width === 960 && s.height === 540 && s.container === true && Math.abs(b.top - 69.2) < 1 && Math.abs(b.bottom - 69.2) < 1;
})());
check("khung: TikTok không có vạch letterbox", FM.letterboxBars("tiktok", 540, 960, FM.defaultFrameOpts()).top === 0);
check("khung: title-safe hiện đại 90% trên 1920x1080 -> 1728x972, lề 96/54", (() => {
  const r = FM.safeRect("youtube", 1920, 1080, FM.defaultFrameOpts(), "title");
  return r.x === 96 && r.y === 54 && r.w === 1728 && r.h === 972;
})());
check("khung: action-safe hiện đại 93% trên 1920x1080 -> rộng 1785.6", (() => {
  const r = FM.safeRect("youtube", 1920, 1080, FM.defaultFrameOpts(), "action");
  return Math.abs(r.w - 1785.6) < 0.01 && Math.abs(r.x - 67.2) < 0.01;
})());
check("khung: title-safe cổ điển 80% của Thumbnail trên 1280x720 -> 1024x576", (() => {
  const r = FM.safeRect("thumbnail", 1280, 720, FM.defaultFrameOpts(), "title");
  return r.x === 128 && r.y === 72 && r.w === 1024 && r.h === 576;
})());
check("khung: lề nền tảng TikTok trên 1080x1920 -> x~120 y=240 w=840 h~1020", (() => {
  const r = FM.safeRect("tiktok", 1080, 1920, FM.defaultFrameOpts(), "platform");
  return !!r && Math.abs(r.x - 120) < 1 && r.y === 240 && Math.abs(r.w - 840) < 1 && Math.abs(r.h - 1020) < 1;
})());
check("khung: lề nền tảng Reels trên 1080x1920 -> trên 14% dưới 35%", (() => {
  const r = FM.safeRect("reels", 1080, 1920, FM.defaultFrameOpts(), "platform");
  return !!r && Math.abs(r.y - 268.8) < 1 && Math.abs(r.h - 979.2) < 1;
})());
check("khung: YouTube ngang không có lề nền tảng riêng -> null", FM.safeRect("youtube", 1920, 1080, FM.defaultFrameOpts(), "platform") === null);
check("khung: validate kẹp dày viền 99 -> 24", FM.validateFrameOpts({ borderPx: 99 }).borderPx === 24);
check("khung: validate màu sai -> về mặc định", FM.validateFrameOpts({ borderColor: "red" }).borderColor === "#000000");
check("khung: validate preset lạ -> TikTok", FM.validateFrameOpts({ preset: "xxx" }).preset === "tiktok");
check("khung: validate tên kênh quá 30 ký tự -> cắt còn 30", FM.validateFrameOpts({ channelName: "A".repeat(40) }).channelName.length === 30);
check("khung: mặc định mẫu Thumbnail là viền vàng 6px + bo góc, Điện ảnh bật letterbox", (() => {
  const t = FM.presetDefaults("thumbnail"), d = FM.presetDefaults("dien-anh");
  return t.borderPx === 6 && t.borderColor === "#ffb703" && t.rounded === true && d.letterbox === true;
})());
check("khung: validate chỉ ghi preset Thumbnail -> nhận đủ mặc định mẫu", (() => {
  const o = FM.validateFrameOpts({ preset: "thumbnail" });
  return o.borderPx === 6 && o.borderColor === "#ffb703" && o.rounded === true;
})());
check("khung: validate giữ nguyên lựa chọn rõ của người dùng (viền 0 dù mẫu có viền)", FM.validateFrameOpts({ preset: "thumbnail", borderPx: 0 }).borderPx === 0);
check("khung: shot có khung riêng thì thắng khung dự án, nhưng giữ viền/watermark dự án", (() => {
  const proj = { frame: Object.assign(FM.defaultFrameOpts(), { preset: "youtube", borderPx: 5, channelName: "KenhA" }) };
  const eff = FM.effectiveFrame(proj, { frame: "tiktok" });
  return eff.preset === "tiktok" && eff.borderPx === 5 && eff.channelName === "KenhA";
})());
check("khung: shot không có khung riêng -> dùng khung dự án", FM.effectiveFrame({ frame: { preset: "vuong" } }, {}).preset === "vuong");
check("khung: dự án mới có khung mặc định TikTok", p.frame && p.frame.preset === "tiktok");
check("khung: prompt theo khung YouTube ghi 16:9, mặc định ghi 9:16", H.shotPrompt(p.shots[0], { preset: "youtube" }).includes("16:9") && H.shotPrompt(p.shots[0]).includes("9:16"));
check("khung: validate dự án báo lỗi khi preset lạ", H.validateProject(Object.assign({}, p, { frame: { preset: "xxx" } })) !== "");
check("khung: validate dự án báo lỗi khi viền 99px", H.validateProject(Object.assign({}, p, { frame: Object.assign(FM.defaultFrameOpts(), { borderPx: 99 }) })) !== "");
check("khung: validate dự án tốt (khung TikTok) -> rỗng", H.validateProject(p) === "");
check("khung: vẽ overlay bằng mock ctx có vạch an toàn + watermark TTH", (() => {
  const calls = [];
  const ctx = {
    fillStyle: "", font: "", textAlign: "", strokeStyle: "", lineWidth: 0,
    fillRect: (x, y, w, h) => calls.push(["fillRect", x, y, w, h]),
    strokeRect: (x, y, w, h) => calls.push(["strokeRect", Math.round(x), Math.round(y), Math.round(w), Math.round(h)]),
    beginPath: () => calls.push(["beginPath"]), moveTo: () => {}, lineTo: () => {},
    arcTo: () => calls.push(["arcTo"]), closePath: () => {}, stroke: () => calls.push(["stroke"]),
    fillText: (t) => calls.push(["fillText", String(t)]),
    save: () => {}, restore: () => {}, setLineDash: () => {}
  };
  const o = Object.assign(FM.defaultFrameOpts(), { preset: "tiktok", borderPx: 4, borderColor: "#ffb703" });
  const d = FM.drawFrameOverlay(ctx, o, 540, 960);
  const texts = calls.filter(c => c[0] === "fillText").map(c => c[1]);
  const rects = calls.filter(c => c[0] === "strokeRect");
  return d.preset === "tiktok" && d.borderPx === 4 && !!d.action && !!d.title && !!d.platform
    && texts.includes("TTH") && rects.length >= 3; // viền + action + title + platform
})());
check("khung: overlay Điện ảnh + letterbox vẽ 2 vạch đen", (() => {
  const calls = [];
  const ctx = {
    fillStyle: "", font: "", textAlign: "", strokeStyle: "", lineWidth: 0,
    fillRect: (x, y, w, h) => calls.push(["fillRect", Math.round(y), Math.round(h)]),
    strokeRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
    arcTo: () => {}, closePath: () => {}, stroke: () => {}, fillText: () => {},
    save: () => {}, restore: () => {}, setLineDash: () => {}
  };
  const o = Object.assign(FM.defaultFrameOpts(), { preset: "dien-anh", letterbox: true });
  const d = FM.drawFrameOverlay(ctx, o, 960, 540);
  const bars = calls.filter(c => c[0] === "fillRect" && c[2] === 69);
  return d.bars.top > 0 && bars.length === 2;
})());
check("khung: overlay Thumbnail bo góc dùng đường cong, không strokeRect thẳng", (() => {
  const calls = [];
  const ctx = {
    fillStyle: "", font: "", textAlign: "", strokeStyle: "", lineWidth: 0,
    fillRect: () => {}, strokeRect: () => calls.push(["strokeRect"]),
    beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
    arcTo: () => calls.push(["arcTo"]), closePath: () => {}, stroke: () => calls.push(["stroke"]),
    fillText: () => {}, save: () => {}, restore: () => {}, setLineDash: () => {}
  };
  const o = FM.validateFrameOpts({ preset: "thumbnail" });
  FM.drawFrameOverlay(ctx, o, 960, 540);
  return calls.some(c => c[0] === "arcTo") && calls.some(c => c[0] === "stroke"); // viền bo góc vẽ bằng đường cong + stroke, không phải strokeRect thẳng
})());
check("khung: drawFreeFrame với khung YouTube 960x540 vẫn vẽ đủ thoại", (() => {
  const calls = [];
  const ctx = {
    fillStyle: "", font: "", textAlign: "", strokeStyle: "", lineWidth: 0,
    fillRect: () => {}, beginPath: () => {}, arc: () => {}, fill: () => {},
    fillText: (t) => calls.push(["fillText", String(t)]),
    measureText: (t) => ({ width: String(t).length * 10 }),
    save: () => {}, restore: () => {}, setLineDash: () => {}, strokeRect: () => {}, stroke: () => {},
    moveTo: () => {}, lineTo: () => {}, arcTo: () => {}, closePath: () => {}
  };
  const eff = Object.assign(FM.defaultFrameOpts(), { preset: "youtube" });
  const r = FR.drawFreeFrame(ctx, p.shots[0], { width: 960, height: 540, frame: eff });
  const texts = calls.filter(c => c[0] === "fillText").map(c => c[1]).join(" ");
  return r.width === 960 && r.height === 540 && r.frame && r.frame.preset === "youtube" && texts.includes("Bà Tư");
})());
check("khung: index.html có đủ điều khiển khung + nạp frames.js", (() => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  return html.includes('src="frames.js"') && html.includes('id="framePreset"') && html.includes('id="frameLetterbox"')
    && html.includes('id="frameShowSafe"') && html.includes('id="frameWatermark"') && html.includes('id="frameChannel"')
    && html.includes('id="frameBorderColor"') && html.includes('id="frameBorderPx"') && html.includes('data-frame=');
})());

// ---- Mới v0.7.0: Tự động làm phim (app.js + free.js + ht-api.js + server.py) ----
const script5 = "[CẢNH Quán phở buổi sáng]\nBà Tư: Sáng nay phở ngon lắm, con ăn thử một bát đi.\nMinh: Con chỉ ghé mua mang về, mẹ con đang đợi ở nhà.\nBà Tư: Mang về thì nhớ dặn mẹ ăn lúc còn nóng.\n[CẢNH Con hẻm sau quán]\nLan: Anh Minh, sao anh đứng đây lâu vậy?\nMinh: Anh đang nghĩ, hay mình mở thêm một quán nhỏ ở đầu hẻm?";
const plan5 = H.buildAutoFilmPlan("Quán phở cuối phố", script5, "tiktok");
check("autofilm: 5 shot Quán phở", plan5.shotCount === 5 && plan5.shots.length === 5, plan5.shotCount);
check("autofilm: tổng 20 giây (4+4+4+3+5)", plan5.totalSeconds === 20, plan5.totalSeconds);
check("autofilm: từng shot 4,4,4,3,5 giây", JSON.stringify(plan5.shots.map(s => s.seconds)) === "[4,4,4,3,5]", plan5.shots.map(s => s.seconds));
check("autofilm: shot đầu không chuyển cảnh, shot sau mờ 0.5s", plan5.shots[0].transition.type === "none" && plan5.shots[0].transition.seconds === 0 && plan5.shots.slice(1).every(s => s.transition.type === "mo" && s.transition.seconds === 0.5), plan5.shots.map(s => s.transition));
check("autofilm: start/end nối tiếp nhau, shot cuối kết thúc ở 20s", plan5.shots[0].startSeconds === 0 && plan5.shots[4].endSeconds === 20 && plan5.shots.every((s, i) => i === 0 || s.startSeconds === plan5.shots[i - 1].endSeconds), plan5.shots.map(s => [s.startSeconds, s.endSeconds]));
check("autofilm: khung mặc định TikTok dọc, preset lạ về tiktok", plan5.preset === "tiktok" && plan5.shots.every(s => s.frame === "tiktok") && H.buildAutoFilmPlan("X", "Trời mưa.", "khong-co").preset === "tiktok");
check("autofilm: transitionFor(0)=none, transitionFor(1)=mo 0.5s", H.transitionFor(0).type === "none" && H.transitionFor(1).type === "mo" && H.TRANSITION_SECONDS === 0.5 && H.AUTO_FILM_PRESET === "tiktok");
check("autofilm: kế hoạch từ dự án mẫu 4 shot, tổng khớp project", (() => { const q = H.autoFilmPlanFromProject(p, "tiktok"); return q.shotCount === 4 && q.totalSeconds === p.totalSeconds && q.shots[1].transition.type === "mo"; })());
check("autofilm: kịch bản trống -> 0 shot, tổng 0 giây", (() => { const q = H.buildAutoFilmPlan("Trống", "", "tiktok"); return q.shotCount === 0 && q.totalSeconds === 0; })());
check("autofilm: mờ — shot đầu luôn sáng (alpha 1), shot sau 0s=0, 0.25s=0.5, 0.5s=1, 1s=1", FR.fadeAlpha(0, 0) === 1 && FR.fadeAlpha(1, 0) === 0 && FR.fadeAlpha(1, 0.25) === 0.5 && FR.fadeAlpha(1, 0.5) === 1 && FR.fadeAlpha(1, 1) === 1);
check("autofilm: nhạc nền 20 giây -> 40 nốt, mỗi nốt 0.5s, nốt đầu 523.25Hz", (() => { const m = FR.backgroundMusicPlan(20); return m.length === 40 && m[0].note === 523.25 && m[0].duration === 0.5 && m.every(n => n.duration === 0.5) && Math.abs(m[39].start + 0.5 - 20) < 1e-9; })());
check("autofilm: nhạc nền 0 giây -> rỗng, không có AudioContext -> null (ghi rõ chưa có nhạc)", FR.backgroundMusicPlan(0).length === 0 && FR.musicAvailable({}) === false && FR.startBackgroundMusic({}, 20) === null);
check("autofilm: server.py có /auto-film + build_auto_film + mờ 0.5s", (() => {
  const s = fs.readFileSync(path.join(__dirname, "..", "ht-api", "server.py"), "utf8");
  return s.includes("/auto-film") && s.includes("def build_auto_film") && s.includes("TRANSITION_SECONDS = 0.5") && s.includes('VERSION = "0.7.0"');
})());
check("autofilm: index.html có nút 1 chạm tab 1 + nút xuất tự động tab 4 + ghi rõ giới hạn", (() => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  return html.includes('id="btnAutoFilm"') && html.includes('id="btnExportAuto"') && html.includes('id="autoFilmStatus"')
    && html.includes("Tự động làm phim") && html.includes("chưa có tiếng lồng trong file") && html.includes("chưa có nhạc nền");
})());

(async () => {
  // createImage MiniMax thành công bằng mock
  const imgFetch = async () => makeRes(200, { data: { images: [{ url: "https://x/a.jpg" }] }, base_resp: { status_code: 0 } });
  const img = await AI.createImage(imgFetch, "minimax", "fake-key", shot4);
  check("api: createImage MiniMax mock -> link ảnh", img.url === "https://x/a.jpg");
  // createImage key sai (401) -> BAD_KEY
  const badFetch = async () => makeRes(401, { base_resp: { status_code: 1004, status_msg: "auth failed" } });
  let badCode = "";
  try { await AI.createImage(badFetch, "minimax", "sai", shot4); } catch (e) { badCode = e.code; }
  check("api: createImage key sai -> BAD_KEY", badCode === "BAD_KEY");
  // poll MiniMax: Processing -> Success -> files/retrieve
  let q = 0;
  const mmFetch = async (url) => {
    if (url.includes("/files/retrieve")) return makeRes(200, { file: { download_url: "https://x/v.mp4" } });
    q++;
    if (q === 1) return makeRes(200, { task_id: "t1", status: "Processing", base_resp: { status_code: 0 } });
    return makeRes(200, { task_id: "t1", status: "Success", file_id: "f1", base_resp: { status_code: 0 } });
  };
  const done = await AI.pollVideoUntilDone(mmFetch, "minimax", "fake-key", "t1", { intervalMs: 1, timeoutMs: 5000 });
  check("api: poll MiniMax Processing->Success -> link video", done.done && !done.failed && done.resultUrl === "https://x/v.mp4");
  // poll BytePlus: succeeded
  const bpFetch = async () => makeRes(200, { id: "cgt-1", status: "succeeded", content: { video_url: "https://x/b.mp4" } });
  const bp = await AI.pollVideoOnce(bpFetch, "byteplus", "fake-key", "cgt-1");
  check("api: poll BytePlus succeeded -> link video", bp.done && bp.resultUrl === "https://x/b.mp4");
  // poll BytePlus: failed
  const bpFail = async () => makeRes(200, { id: "cgt-2", status: "failed", error: { message: "bad prompt" } });
  const bpf = await AI.pollVideoOnce(bpFail, "byteplus", "fake-key", "cgt-2");
  check("api: poll BytePlus failed -> báo failed", bpf.done && bpf.failed === true);
  // poll timeout
  const slowFetch = async () => makeRes(200, { task_id: "t9", status: "Processing", base_resp: { status_code: 0 } });
  let toCode = "";
  try { await AI.pollVideoUntilDone(slowFetch, "minimax", "k", "t9", { intervalMs: 5, timeoutMs: 30 }); } catch (e) { toCode = e.code; }
  check("api: poll quá 10 phút (mock 30ms) -> TIMEOUT", toCode === "TIMEOUT");
  // huỷ polling bằng AbortController
  const ctl = new AbortController(); ctl.abort();
  let cxCode = "";
  try { await AI.pollVideoUntilDone(slowFetch, "minimax", "k", "t9", { intervalMs: 5, timeoutMs: 5000, signal: ctl.signal }); } catch (e) { cxCode = e.code; }
  check("api: huỷ polling -> CANCELLED", cxCode === "CANCELLED");
  // checkKey BytePlus 200 -> ok; MiniMax 401 -> BAD_KEY; MiniMax 404 -> ok (suy luận)
  const ckBp = await AI.checkKey(async () => makeRes(200, { tasks: [] }), "byteplus", "k");
  check("api: checkKey BytePlus 200 -> ok", ckBp.ok === true);
  let ckMmBad = "";
  try { await AI.checkKey(async () => makeRes(401, {}), "minimax", "sai"); } catch (e) { ckMmBad = e.code; }
  check("api: checkKey MiniMax 401 -> BAD_KEY", ckMmBad === "BAD_KEY");
  const ckMmOk = await AI.checkKey(async () => makeRes(404, {}), "minimax", "k");
  check("api: checkKey MiniMax 404 -> ok (qua xác thực)", ckMmOk.ok === true);
  let ckMmLoginFail = "";
  try { await AI.checkKey(async () => makeRes(200, { base_resp: { status_code: 1004, status_msg: "login fail: Please carry the API secret key" } }), "minimax", "sai"); } catch (e) { ckMmLoginFail = e.code; }
  check("api: checkKey MiniMax 200+login fail -> BAD_KEY (đã gặp live)", ckMmLoginFail === "BAD_KEY");
  const ckMmNoFile = await AI.checkKey(async () => makeRes(200, { base_resp: { status_code: 2013, status_msg: "file not found" } }), "minimax", "k");
  check("api: checkKey MiniMax 200+file not found -> ok", ckMmNoFile.ok === true);
  // createTts mock: url + hex
  const ttsUrl = await AI.createTts(async () => makeRes(200, { data: { audio: "https://x/c.mp3" }, base_resp: { status_code: 0 } }), "k", "Xin chào", "male-qn-qingse");
  check("api: createTts mock url -> kind url", ttsUrl.kind === "url" && ttsUrl.value === "https://x/c.mp3");
  const ttsHex = await AI.createTts(async () => makeRes(200, { data: { audio: "fffb" }, base_resp: { status_code: 0 } }), "k", "Xin chào", "male-qn-qingse");
  check("api: createTts mock hex -> kind hex", ttsHex.kind === "hex" && ttsHex.value === "fffb");
  // VieNeu mock binary
  const vn = await AI.createVieneuTts(async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }), "http://127.0.0.1:8000", "Xin chào", "Trúc Ly");
  check("api: VieNeu mock binary -> kind binary", vn.kind === "binary");
  // curl chứa endpoint + auth, không chứa prompt lỗi
  const curl = AI.curlForVideo("minimax", "k-test", shot4, "");
  check("api: curl tạo video chứa endpoint MiniMax", curl.includes("https://api.minimax.io/v1/video_generation") && curl.includes("Authorization: Bearer k-test"));

  // HT API client bằng mock fetch (không cần server thật)
  const htFetch = async (url, opts) => {
    if (url.endsWith("/health")) return makeRes(200, { ok: true, service: "HT API", version: "0.7.0", mode: "local-mien-phi" });
    if (url.endsWith("/parse-script")) return makeRes(200, { ok: true, name: "Test", scenes: p.scenes, shots: p.shots, totalSeconds: p.totalSeconds });
    if (url.endsWith("/prompt")) return makeRes(200, { ok: true, shotId: "S1-1", prompt: "PROMPT-MOCK", ratio: "9:16" });
    if (url.endsWith("/frame")) return makeRes(200, { ok: true, preset: "tiktok", ratioLabel: "9:16" });
    if (url.endsWith("/tts-info")) return makeRes(200, { ok: true, lang: "vi-VN", rate: 1, pitch: 1, chunks: ["Xin chào."], chunkCount: 1, real: "huong-dan" });
    if (url.endsWith("/auto-film")) return makeRes(200, { ok: true, name: "Quán phở cuối phố", preset: "tiktok", shots: plan5.shots, shotCount: 5, totalSeconds: 20, transition: { type: "mo", seconds: 0.5 } });
    return makeRes(404, { ok: false, error: { code: "NOT_FOUND", message: "Không có." } });
  };
  const hh = await HTAPI.checkHealth(htFetch, { htApiUrl: "http://127.0.0.1:8765" });
  check("htapi: checkHealth mock -> ok + version 0.7.0", hh.ok === true && hh.version === "0.7.0");
  const hp = await HTAPI.parseScript(htFetch, { htApiUrl: "http://127.0.0.1:8765" }, script, "Test");
  check("htapi: parseScript mock -> 4 shot, tổng giây khớp logic local", hp.shots.length === 4 && hp.totalSeconds === p.totalSeconds);
  const hpr = await HTAPI.getPrompt(htFetch, { htApiUrl: "http://127.0.0.1:8765" }, p.shots[0], "tiktok");
  check("htapi: getPrompt mock -> prompt + 9:16", hpr.prompt === "PROMPT-MOCK" && hpr.ratio === "9:16");
  const hf = await HTAPI.getFrame(htFetch, { htApiUrl: "http://127.0.0.1:8765" }, "tiktok");
  check("htapi: getFrame mock -> tiktok 9:16", hf.preset === "tiktok" && hf.ratioLabel === "9:16");
  const ht2 = await HTAPI.getTtsInfo(htFetch, { htApiUrl: "http://127.0.0.1:8765" }, "Xin chào.", {});
  check("htapi: getTtsInfo mock -> vi-VN + huong-dan (không đọc hộ)", ht2.lang === "vi-VN" && ht2.real === "huong-dan");
  const ha = await HTAPI.autoFilm(htFetch, { htApiUrl: "http://127.0.0.1:8765" }, script5, "Quán phở cuối phố", "tiktok");
  check("htapi v0.7.0: autoFilm mock -> 5 shot, tổng 20 giây, mờ 0.5s, preset tiktok", ha.shotCount === 5 && ha.totalSeconds === 20 && ha.preset === "tiktok" && ha.transition.seconds === 0.5 && ha.shots[0].transition.type === "none" && ha.shots[1].transition.type === "mo");
  let offCode = "";
  try { await HTAPI.checkHealth(async () => { throw new Error("down"); }, { htApiUrl: "http://127.0.0.1:9999" }, 500); } catch (e) { offCode = e.code; }
  check("htapi: server tắt -> HT_API_OFFLINE (để app fallback local)", offCode === "HT_API_OFFLINE");
  // ---- Mới v0.6.1: thử lại 1 lần + báo lỗi rõ server ngủ ----
  let retryCalls = 0;
  const flakyFetch = async (url, opts) => {
    retryCalls++;
    if (retryCalls === 1) throw new Error("wake-up");
    return makeRes(200, { ok: true, service: "HT API", version: "0.7.0", mode: "local-mien-phi" });
  };
  const hh2 = await HTAPI.checkHealth(flakyFetch, { htApiUrl: "http://127.0.0.1:8765" }, 5000);
  check("htapi v0.6.1: rớt lần 1 rồi đậu lần 2 (thử lại 1 lần)", hh2.ok === true && retryCalls === 2, retryCalls);
  let deadCalls = 0, deadMsg = "";
  try {
    await HTAPI.checkHealth(async () => { deadCalls++; throw new Error("down"); }, { htApiUrl: "http://127.0.0.1:9999" }, 500);
  } catch (e) { deadMsg = e.message; }
  check("htapi v0.6.1: rớt cả 2 lần mới báo offline (gọi đúng 2 lần)", deadCalls === 2, deadCalls);
  check("htapi v0.6.1: lỗi nhắc server ngủ + lệnh cd ~/ht-api", deadMsg.includes("ngủ") && deadMsg.includes("cd ~/ht-api && sh run.sh"), deadMsg);
  // ---- Mới v0.6.1: đường dẫn đúng + server chịu được HEAD/BrokenPipe ----
  check("htapi v0.6.1: index.html không còn đường dẫn sai, có cd ~/ht-api + stop.sh", (() => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    return !html.includes("workspace/toonflow-rieng/ht-api") && html.includes("cd ~/ht-api") && html.includes("stop.sh");
  })());
  check("htapi v0.6.1: server.py có do_HEAD + nuốt BrokenPipeError", (() => {
    const s = fs.readFileSync(path.join(__dirname, "..", "ht-api", "server.py"), "utf8");
    return s.includes("def do_HEAD") && s.includes("BrokenPipeError") && s.includes('VERSION = "0.7.0"');
  })());
  check("htapi v0.6.1: run.sh chạy nền nohup + termux-wake-lock + ghi ht-api.pid, có stop.sh", (() => {
    const r = fs.readFileSync(path.join(__dirname, "..", "ht-api", "run.sh"), "utf8");
    const st = fs.readFileSync(path.join(__dirname, "..", "ht-api", "stop.sh"), "utf8");
    return r.includes("nohup") && r.includes("termux-wake-lock") && r.includes("ht-api.pid") && st.includes("ht-api.pid");
  })());

  console.log("---");
  console.log("PASS " + pass + " / FAIL " + fail + " / TỔNG " + (pass + fail));
  process.exit(fail ? 1 : 0);
})();
