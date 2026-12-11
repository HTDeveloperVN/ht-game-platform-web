// HT Story Studio v0.7.0 — chế độ miễn phí 0 đồng, tự viết từ đầu cho Hiển.
// v0.7.0 thêm: Tự động làm phim — fadeAlpha() cho chuyển cảnh mờ 0.5s và
// nhạc nền đơn giản tự tạo bằng Web Audio (backgroundMusicPlan /
// startBackgroundMusic): chỉ nốt nhạc tự sinh, không nhạc bản quyền, không
// tải file ngoài. Trình duyệt không có AudioContext thì trả null để app ghi
// rõ "chưa có nhạc nền trong file xuất" thay vì lỗi.
// Không cần key, không tài khoản, không gọi API trả phí ở chế độ mặc định.
// - Lồng tiếng: giọng đọc có sẵn trong trình duyệt (Web Speech), tiếng Việt.
// - Hình/video: vẽ trực tiếp bằng Canvas 2D trong trình duyệt, không tải ảnh ngoài.
// - Xuất video: ghi lại phần trình chiếu bằng MediaRecorder thành file .webm
//   ngay trong máy, không server, không tốn tiền.
// Chạy được cả trong trình duyệt (window) và Node (module.exports) để test.
(function (root) {
  "use strict";

  var VERSION = "0.7.0";

  // Bảng màu nền theo cảnh — cố định, không tải ảnh ngoài.
  var PALETTES = [
    { sky: "#274156", ground: "#2d4a2b", sun: "#ffb703", accent: "#2ec4b6" },
    { sky: "#5b2a3a", ground: "#4a3b1e", sun: "#ffd166", accent: "#ffb703" },
    { sky: "#2d4a2b", ground: "#274156", sun: "#f4f1de", accent: "#2ec4b6" },
    { sky: "#4a3b1e", ground: "#5b2a3a", sun: "#ffb703", accent: "#f4f1de" }
  ];
  var SHIRTS = ["#e4572e", "#2ec4b6", "#ffb703", "#5b8def", "#e07a9a", "#7ac74f"];

  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function clamp(n, lo, hi) { n = Number(n); if (isNaN(n)) return lo; return Math.max(lo, Math.min(hi, n)); }

  // Chế độ trả phí TẮT mặc định. Chỉ bật khi prefs.paidEnabled === true.
  function isPaidEnabled(prefs) {
    return !!(prefs && prefs.paidEnabled === true);
  }
  function paidGateMessage() {
    return "Đang ở chế độ miễn phí 0 đồng — API trả phí đang tắt. Muốn dùng ảnh/video/lồng tiếng bằng API trả phí thì vào tab 5 bật “Bật API trả phí” rồi nhập key.";
  }

  function scenePalette(sceneIndex) {
    var i = Math.abs(Math.floor(Number(sceneIndex) || 1) - 1) % PALETTES.length;
    return PALETTES[i];
  }

  // Màu áo theo tên nhân vật — cùng tên luôn cùng màu, không cần ảnh ngoài.
  function chibiColors(who) {
    var name = clean(who) || "?";
    var sum = 0;
    for (var i = 0; i < name.length; i++) sum += name.charCodeAt(i);
    return { skin: "#f2c89b", hair: "#3a2a1a", shirt: SHIRTS[sum % SHIRTS.length], name: name };
  }

  // Cài đặt giọng đọc miễn phí. Giọng tiếng Việt lấy từ máy người dùng.
  function speechSettings(text, opts) {
    var t = clean(text);
    if (!t) { var e = new Error("Thoại trống, không đọc được."); e.code = "BAD_SHOT"; throw e; }
    opts = opts || {};
    return {
      text: t, lang: "vi-VN",
      rate: clamp(opts.rate == null ? 1 : opts.rate, 0.5, 2),
      pitch: clamp(opts.pitch == null ? 1 : opts.pitch, 0, 2),
      voiceName: clean(opts.voiceName || "")
    };
  }

  // ---- TTS native Android (APK) ----
  // Cầu nối do MainActivity chèn vào WebView: window.HTAndroidTTS, dùng
  // android.speech.tts.TextToSpeech giọng vi-VN. WebView Android không có
  // Web Speech nên đây là đường đọc chính trong APK; trình duyệt thường
  // không có cầu này thì dùng Web Speech như cũ.
  function nativeTtsAvailable(win) {
    var w = win || (typeof window !== "undefined" ? window : null);
    return !!(w && w.HTAndroidTTS && typeof w.HTAndroidTTS.speak === "function");
  }
  // Thứ tự đọc: "native" (APK) -> "webspeech" (Chrome) -> "none".
  function speakRoute(win) {
    var w = win || (typeof window !== "undefined" ? window : null);
    if (nativeTtsAvailable(w)) return "native";
    if (w && ("speechSynthesis" in w)) return "webspeech";
    return "none";
  }
  // Đọc bằng cầu native. Trả true nếu ít nhất 1 đoạn được nhận đọc.
  // Native speak(text, rate, pitch, add): add=true thì nối vào hàng đợi
  // (QUEUE_ADD), đoạn đầu dùng QUEUE_FLUSH. Nếu cầu trả false (TTS chưa
  // sẵn sàng / thiếu giọng Việt) thì trả false để app rơi xuống Web Speech.
  function nativeTtsCall(win, text, opts) {
    var w = win || (typeof window !== "undefined" ? window : null);
    if (!nativeTtsAvailable(w)) return false;
    var st;
    try { st = speechSettings(text, opts || {}); } catch (e) { return false; }
    var parts = splitSpeech(st.text, 180);
    if (!parts.length) return false;
    var ok = false;
    for (var i = 0; i < parts.length; i++) {
      try {
        var r = w.HTAndroidTTS.speak(parts[i], st.rate, st.pitch, i > 0);
        if (r !== false) ok = true;
      } catch (e) { /* đoạn này rớt, thử đoạn sau */ }
    }
    return ok;
  }
  function stopNativeTts(win) {
    var w = win || (typeof window !== "undefined" ? window : null);
    if (w && w.HTAndroidTTS && typeof w.HTAndroidTTS.stop === "function") {
      try { w.HTAndroidTTS.stop(); return true; } catch (e) { return false; }
    }
    return false;
  }

  // Chọn giọng tiếng Việt trong danh sách giọng của máy. Không có giọng Việt -> null.
  function pickVoice(voices, langPrefix) {
    var list = voices || [];
    var prefix = (langPrefix || "vi").toLowerCase();
    for (var i = 0; i < list.length; i++) {
      var lang = String(list[i] && list[i].lang || "").toLowerCase();
      if (lang.indexOf(prefix) === 0) return list[i];
    }
    return null;
  }

  // Chia thoại dài thành đoạn nhỏ để giọng đọc không bị ngắt giữa chừng.
  function splitSpeech(text, maxChars) {
    var t = clean(text);
    var max = Math.max(40, Math.floor(maxChars || 180));
    if (!t) return [];
    if (t.length <= max) return [t];
    var parts = t.split(/(?<=[.!?…])\s+/);
    var out = [], cur = "";
    parts.forEach(function (p) {
      if (!p) return;
      if ((cur + " " + p).trim().length <= max) { cur = (cur + " " + p).trim(); return; }
      if (cur) out.push(cur);
      // Câu đơn vẫn quá dài thì cắt theo từ.
      while (p.length > max) {
        var cut = p.slice(0, max);
        var sp = cut.lastIndexOf(" ");
        if (sp > 40) cut = cut.slice(0, sp);
        out.push(cut.trim()); p = p.slice(cut.length).trim();
      }
      cur = p;
    });
    if (cur) out.push(cur);
    return out;
  }

  // Ngắt dòng theo chiều rộng đo bằng ctx.measureText.
  function wrapTextLines(ctx, text, maxWidth) {
    var words = clean(text).split(" ").filter(function (w) { return w; });
    var lines = [], line = "";
    words.forEach(function (w) {
      var t = line ? line + " " + w : w;
      if (ctx.measureText(t).width > maxWidth && line) { lines.push(line); line = w; }
      else line = t;
    });
    if (line) lines.push(line);
    return lines;
  }

  // Vẽ 1 khung hình miễn phí lên canvas: nền + nhân vật chibi + thoại + khung viền.
  // opts.width/opts.height là kích thước theo mẫu khung đang chọn (mặc định 540x960).
  // Mọi kích thước nhân vật/chữ co theo tỉ lệ k để khung 16:9, 1:1, 2.39:1 đều đúng.
  // opts.frame: cài đặt khung (frames.js) — vẽ viền/khung an toàn/watermark lên trên.
  // Khi xuất video thật thì app tắt showSafe trước khi gọi hàm này.
  function drawFreeFrame(ctx, shot, opts) {
    opts = opts || {};
    var W = opts.width || 540, H = opts.height || 960;
    var k = Math.min(W / 540, H / 960);
    var pal = scenePalette(shot.scene || 1);
    var col = chibiColors(shot.who);
    // Nền trời + mặt trời + mặt đất.
    ctx.fillStyle = pal.sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.sun;
    ctx.beginPath(); ctx.arc(W - 90 * k, 110 * k, 52 * k, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.ground; ctx.fillRect(0, H - 260 * k, W, 260 * k);
    // Vị trí nhân vật theo sân khấu (actorX 0..100 -> x 90..450 ở khung 540).
    var ax = clamp(shot.actorX == null ? 50 : shot.actorX, 0, 100);
    var cx = 90 + (ax / 100) * (W - 180);
    var cy = H - 260 * k;
    // Bóng + thân + đầu chibi.
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath(); ctx.arc(cx, cy + 8 * k, 62 * k, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.shirt; ctx.fillRect(cx - 52 * k, cy - 150 * k, 104 * k, 150 * k);
    ctx.fillStyle = col.skin;
    ctx.beginPath(); ctx.arc(cx, cy - 210 * k, 58 * k, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.hair;
    ctx.beginPath(); ctx.arc(cx, cy - 232 * k, 58 * k, Math.PI, 0); ctx.fill();
    ctx.fillRect(cx - 58 * k, cy - 232 * k, 116 * k, 22 * k);
    // Mắt + miệng.
    ctx.fillStyle = "#111";
    ctx.beginPath(); ctx.arc(cx - 20 * k, cy - 208 * k, 6 * k, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 20 * k, cy - 208 * k, 6 * k, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy - 182 * k, 14 * k, 0, Math.PI); ctx.fill();
    // Tiêu đề cảnh + góc máy.
    ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
    ctx.font = "bold " + Math.round(30 * k) + "px sans-serif";
    ctx.fillText(String(shot.sceneTitle || ""), W / 2, 56 * k);
    ctx.font = Math.round(24 * k) + "px sans-serif"; ctx.fillStyle = pal.accent;
    ctx.fillText(String(shot.camera || "") + "  ·  " + String(shot.id || ""), W / 2, 92 * k);
    // Bong bóng thoại.
    var lines = wrapTextLines(ctx, (shot.who || "") + ": " + (shot.text || ""), W - 80);
    var boxH = (60 + lines.length * 36) * k;
    var boxY = 150 * k;
    ctx.fillStyle = "rgba(255,255,255,0.95)"; ctx.fillRect(30, boxY, W - 60, boxH);
    ctx.fillStyle = "#111"; ctx.font = Math.round(26 * k) + "px sans-serif"; ctx.textAlign = "left";
    lines.forEach(function (ln, i) { ctx.fillText(ln, 48, boxY + 42 * k + i * 36 * k); });
    ctx.textAlign = "left";
    // Khung viền chuyên nghiệp lên trên cùng (viền, watermark; khung an toàn nếu bật).
    var drawn = null;
    if (opts.frame && root.HTStoryFrames) drawn = root.HTStoryFrames.drawFrameOverlay(ctx, opts.frame, W, H);
    return { width: W, height: H, lines: lines.length, palette: pal.sky, shirt: col.shirt, frame: drawn };
  }

  // ---- Sân khấu 3D nhẹ xem trước (v0.7.0) ----
  // Vẽ phối cảnh đơn giản bằng Canvas 2D, không thư viện ngoài, không CDN:
  // trời + đường chân trời + sàn có lưới phối cảnh hội tụ về điểm giữa,
  // nhân vật chibi đứng ở vị trí actorX/actorY — actorY càng lớn (càng gần
  // máy quay) thì nhân vật càng to; góc máy đổi tỉ lệ nhân vật
  // (Toàn cảnh nhỏ, Cận mặt to). opts.bgImage: ảnh nền (vd ảnh render
  // Blender) đã tải sẵn — có thì vẽ phủ nền, không có / lỗi thì vẽ nền
  // Canvas như cũ, không ném lỗi. Trả hình học đã vẽ để test kiểm chứng.
  var STAGE_CAMERA_SCALE = { "Toàn cảnh": 0.7, "Trung cảnh": 1, "Cận cảnh": 1.5, "Cận mặt": 2.2 };
  function drawStage3D(ctx, shot, opts) {
    opts = opts || {};
    var W = opts.width || 720, H = opts.height || 300;
    var s = shot || {};
    var pal = scenePalette(s.scene || 1);
    var col = chibiColors(s.who);
    var ax = clamp(s.actorX == null ? 50 : s.actorX, 0, 100);
    var ay = clamp(s.actorY == null ? 50 : s.actorY, 0, 100);
    var horizonY = Math.round(H * 0.42);
    var vx = Math.round(W / 2), vy = horizonY;
    var bg = "canvas";
    var bgImg = opts.bgImage;
    if (bgImg && bgImg.width > 0 && bgImg.height > 0 && typeof ctx.drawImage === "function") {
      try { ctx.drawImage(bgImg, 0, 0, W, H); bg = "image"; } catch (e) { bg = "canvas"; }
    }
    if (bg === "canvas") {
      // Trời + mặt trời + sàn.
      ctx.fillStyle = pal.sky; ctx.fillRect(0, 0, W, horizonY);
      ctx.fillStyle = pal.sun;
      ctx.beginPath(); ctx.arc(W - 90, 56, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.ground; ctx.fillRect(0, horizonY, W, H - horizonY);
      // Lưới sàn phối cảnh: đường dọc hội tụ về điểm giữa chân trời,
      // đường ngang thưa dần về xa.
      ctx.strokeStyle = "rgba(255,255,255,0.28)"; ctx.lineWidth = 1;
      if (typeof ctx.beginPath === "function") {
        for (var gx = 0; gx <= 6; gx++) {
          var bx = Math.round((gx / 6) * W);
          ctx.beginPath(); ctx.moveTo(bx, H); ctx.lineTo(vx, vy); ctx.stroke();
        }
        var prev = horizonY;
        for (var gy = 1; gy <= 4; gy++) {
          var hy = Math.round(horizonY + (H - horizonY) * (gy * gy / 16));
          if (hy <= prev) continue;
          ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(W, hy); ctx.stroke();
          prev = hy;
        }
      }
      // Đường chân trời.
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      if (typeof ctx.beginPath === "function") { ctx.beginPath(); ctx.moveTo(0, horizonY); ctx.lineTo(W, horizonY); ctx.stroke(); }
    }
    // Nhân vật: x theo actorX, y theo actorY (0 = xa/chân trời, 100 = gần).
    // Độ sâu 0..1 -> tỉ lệ 0.45 (xa, nhỏ) tới 1.35 (gần, to), nhân hệ số góc máy.
    var depth = ay / 100;
    var camScale = STAGE_CAMERA_SCALE[s.camera] || 1;
    var k = (0.45 + depth * 0.9) * camScale;
    var cx = Math.round((ax / 100) * W);
    var feetY = Math.round(horizonY + depth * (H - horizonY - 14) + 8);
    var hgt = Math.round(120 * k);
    // Bóng + thân + đầu chibi (cùng màu áo theo tên như drawFreeFrame).
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath(); ctx.arc(cx, feetY, Math.round(34 * k), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.shirt; ctx.fillRect(cx - Math.round(26 * k), feetY - Math.round(hgt * 0.62), Math.round(52 * k), Math.round(hgt * 0.62));
    ctx.fillStyle = col.skin;
    ctx.beginPath(); ctx.arc(cx, feetY - Math.round(hgt * 0.82), Math.round(28 * k), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.hair;
    ctx.beginPath(); ctx.arc(cx, feetY - Math.round(hgt * 0.9), Math.round(28 * k), Math.PI, 0); ctx.fill();
    // Tên + góc máy.
    ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(String(s.who || "?") + " — " + String(s.camera || ""), W / 2, 26);
    ctx.textAlign = "left";
    return { width: W, height: H, scale: Math.round(k * 100) / 100, actorX: ax, actorY: ay,
      camera: s.camera || "", bg: bg, feetY: feetY, heightPx: hgt };
  }

  // Chọn định dạng ghi video mà trình duyệt hỗ trợ. Không hỗ trợ -> "".
  function pickRecorderMime(isTypeSupported) {
    var candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
    if (typeof isTypeSupported !== "function") return "";
    for (var i = 0; i < candidates.length; i++) {
      try { if (isTypeSupported(candidates[i])) return candidates[i]; } catch (e) {}
    }
    return "";
  }

  function exportFileName(name, d) {
    var base = clean(name).replace(/\s+/g, "-").replace(/[^\w\-àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴĐ]/g, "");
    if (!base) base = "phim";
    var when = d instanceof Date ? d : new Date();
    var stamp = when.getFullYear() + String(when.getMonth() + 1).padStart(2, "0") + String(when.getDate()).padStart(2, "0");
    return base + "-" + stamp + ".webm";
  }

  function totalExportSeconds(shots) {
    return (shots || []).reduce(function (a, s) { return a + (s.seconds || 0); }, 0);
  }

  // ---- Tự động làm phim v0.7.0: chuyển cảnh mờ + nhạc nền tự tạo ----
  // fadeAlpha: độ sáng khung hình (0 = đen hoàn toàn, 1 = sáng hẳn) tại thời
  // điểm elapsed giây trong shot. Shot đầu không mờ; shot sau mờ dần trong
  // 0.5s đầu. Ngoài 0.5s đầu luôn = 1. Giá trị kẹp 0..1, không ném lỗi.
  function fadeAlpha(shotIndex, elapsedSeconds, transitionSeconds) {
    var t = Number(transitionSeconds == null ? 0.5 : transitionSeconds);
    if (!(t > 0) || shotIndex <= 0) return 1;
    var e = Number(elapsedSeconds) || 0;
    if (e <= 0) return 0;
    if (e >= t) return 1;
    return Math.max(0, Math.min(1, e / t));
  }

  // Nhạc nền: dãy nốt pentatonic Đô trưởng tự sinh, lặp lại, mỗi nốt 0.5s,
  // âm lượng nhỏ. Chỉ là số tần số — không nhạc bản quyền, không file ngoài.
  // Trả danh sách {note (Hz), start, duration} đủ phủ totalSeconds.
  var MUSIC_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33];
  function backgroundMusicPlan(totalSeconds) {
    var total = Math.max(0, Number(totalSeconds) || 0);
    var out = [], t = 0, i = 0;
    while (t < total) {
      out.push({ note: MUSIC_NOTES[i % MUSIC_NOTES.length], start: t, duration: 0.5 });
      t += 0.5; i++;
    }
    return out;
  }

  function musicAvailable(win) {
    var w = win || (typeof window !== "undefined" ? window : null);
    return !!(w && (w.AudioContext || w.webkitAudioContext));
  }

  // Bật nhạc nền thật trong trình duyệt: tạo AudioContext, phát nốt sine
  // nhỏ (gain 0.05) theo backgroundMusicPlan, nối ra cả loa và
  // MediaStreamDestination để app ghép track audio vào file .webm xuất ra.
  // Không có AudioContext (môi trường test/Node, trình duyệt cũ) -> null.
  // Lỗi khi tạo context (trình duyệt chặn) -> null, không ném lỗi.
  function startBackgroundMusic(win, totalSeconds) {
    var w = win || (typeof window !== "undefined" ? window : null);
    if (!musicAvailable(w)) return null;
    try {
      var AC = w.AudioContext || w.webkitAudioContext;
      var ctx = new AC();
      if (ctx.resume) { try { ctx.resume(); } catch (e) {} }
      var dest = ctx.createMediaStreamDestination();
      var master = ctx.createGain(); master.gain.value = 0.05;
      master.connect(dest); master.connect(ctx.destination);
      var plan = backgroundMusicPlan(totalSeconds);
      var timer = null, idx = 0;
      var playNote = function (freq) {
        try {
          var osc = ctx.createOscillator(), g = ctx.createGain();
          osc.type = "sine"; osc.frequency.value = freq;
          g.gain.setValueAtTime(0.9, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.48);
          osc.connect(g); g.connect(master);
          osc.start(); osc.stop(ctx.currentTime + 0.5);
        } catch (e) {}
      };
      if (plan.length) {
        playNote(plan[0].note); idx = 1;
        timer = setInterval(function () {
          if (idx >= plan.length) { stop(); return; }
          playNote(plan[idx].note); idx++;
        }, 500);
      }
      var stopped = false;
      var stop = function () {
        if (stopped) return; stopped = true;
        if (timer) clearInterval(timer);
        try { ctx.close(); } catch (e) {}
      };
      return { ctx: ctx, stream: dest.stream, plan: plan, stop: stop };
    } catch (e) { return null; }
  }

  var api = {
    VERSION: VERSION, PALETTES: PALETTES, SHIRTS: SHIRTS,
    isPaidEnabled: isPaidEnabled, paidGateMessage: paidGateMessage,
    scenePalette: scenePalette, chibiColors: chibiColors,
    speechSettings: speechSettings, pickVoice: pickVoice, splitSpeech: splitSpeech,
    nativeTtsAvailable: nativeTtsAvailable, speakRoute: speakRoute,
    nativeTtsCall: nativeTtsCall, stopNativeTts: stopNativeTts,
    wrapTextLines: wrapTextLines, drawFreeFrame: drawFreeFrame,
    pickRecorderMime: pickRecorderMime, exportFileName: exportFileName,
    totalExportSeconds: totalExportSeconds,
    fadeAlpha: fadeAlpha, MUSIC_NOTES: MUSIC_NOTES,
    backgroundMusicPlan: backgroundMusicPlan, musicAvailable: musicAvailable,
    startBackgroundMusic: startBackgroundMusic,
    STAGE_CAMERA_SCALE: STAGE_CAMERA_SCALE, drawStage3D: drawStage3D
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HTStoryFree = api;
})(typeof window !== "undefined" ? window : globalThis);
