// HT Story Studio v0.7.0 — logic lõi, tự viết từ đầu cho Hiển.
// v0.7.0 thêm: Tự động làm phim — buildAutoFilmPlan/autoFilmPlanFromProject:
// kế hoạch cắt ghép (shot + mờ 0.5s giữa các shot + khung TikTok dọc mặc định),
// dùng lại parseScript/buildShots, không cần key, không tốn tiền.
// v0.7.0 thêm (nâng cấp chuyên nghiệp): timeline cắt ghép (moveShot,
// adjustShotSeconds, kẹp 2-8s), hiệu ứng chuyển cảnh từng shot
// (TRANSITIONS: cat/mo/truot), kiểm tra chất lượng trước khi xuất
// (qualityCheck: chặn xuất khi có lỗi chặn, cảnh báo khi thiếu ảnh /
// thoại dài). Tất cả là hàm thuần, không gọi mạng, test được bằng node.
// Chạy được cả trong trình duyệt (window) và Node (module.exports) để test.
// Không gọi mạng, không cần API key, không lưu gì ra ngoài máy.
(function (root) {
  "use strict";

  var CAMERAS = ["Toàn cảnh", "Trung cảnh", "Cận cảnh", "Cận mặt"];

  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

  function words(s) { var t = clean(s); return t ? t.split(" ").length : 0; }

  // Tách kịch bản thô thành các cảnh.
  // Dấu cảnh: [CẢNH ...] hoặc "CẢNH 1: ..." ở đầu dòng.
  // Thoại: "Tên: lời thoại". Còn lại là lời dẫn.
  function parseScript(text) {
    var lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    var scenes = [];
    var cur = null;
    function newScene(title) {
      cur = { title: title || ("Cảnh " + (scenes.length + 1)), setting: "", lines: [] };
      scenes.push(cur);
    }
    newScene("Cảnh 1");
    lines.forEach(function (raw) {
      var line = clean(raw);
      if (!line) return;
      var m = line.match(/^\[(?:CẢNH|CANH)\s*([^\]]+)\]$/i) || line.match(/^(?:CẢNH|CANH)\s*\d+\s*[:.\-–]\s*(.+)$/i);
      if (m) { newScene(m[1] || m[0]); return; }
      var d = line.match(/^([^:]{1,24}):\s*(.+)$/);
      if (d && !/^(http|https)$/i.test(d[1])) {
        cur.lines.push({ type: "dialogue", who: clean(d[1]), text: clean(d[2]) });
      } else {
        cur.lines.push({ type: "narration", who: "", text: line });
      }
    });
    // Bỏ cảnh 1 rỗng nếu kịch bản bắt đầu ngay bằng [CẢNH ...]
    if (scenes.length > 1 && scenes[0].lines.length === 0) scenes.shift();
    scenes.forEach(function (sc, i) {
      if (!sc.title || /^Cảnh \d+$/.test(sc.title)) sc.title = "Cảnh " + (i + 1);
      sc.setting = sc.lines.length ? sc.lines[0].text : "";
    });
    return scenes;
  }

  function shotDuration(line) {
    // Đọc thoại tiếng Việt ~3 từ/giây, tối thiểu 2s, tối đa 8s mỗi shot.
    var w = words(line.text);
    if (line.type === "narration") return Math.max(2, Math.min(6, Math.ceil(w / 4)));
    return Math.max(2, Math.min(8, Math.ceil(w / 3)));
  }

  function cameraFor(index, line) {
    if (line.type === "narration") return CAMERAS[0];
    if (words(line.text) <= 6) return CAMERAS[3];
    if (index % 3 === 0) return CAMERAS[0];
    if (index % 3 === 1) return CAMERAS[1];
    return CAMERAS[2];
  }

  // Mỗi dòng thoại/lời dẫn -> 1 shot. Shot giữ vị trí diễn viên mặc định trên sân khấu 2D.
  function buildShots(scenes) {
    var shots = [];
    (scenes || []).forEach(function (sc, si) {
      sc.lines.forEach(function (line, li) {
        shots.push({
          id: "S" + (si + 1) + "-" + (li + 1),
          scene: si + 1, sceneTitle: sc.title,
          who: line.who || "Người dẫn",
          text: line.text, type: line.type,
          camera: cameraFor(li, line),
          seconds: shotDuration(line),
          // Hiệu ứng chuyển cảnh vào shot này (mặc định cắt thẳng).
          transition: "cat",
          // Sân khấu 2D nhìn từ trên xuống, tọa độ 0..100.
          actorX: 20 + ((li * 23) % 60), actorY: 30 + ((si * 17) % 40),
          mood: line.type === "dialogue" ? "nói" : "dẫn"
        });
      });
    });
    return shots;
  }

  function totalSeconds(shots) {
    return (shots || []).reduce(function (a, s) { return a + (s.seconds || 0); }, 0);
  }

  // ---- Tự động làm phim v0.7.0 ----
  // Chuyển cảnh mờ 0.5s giữa các shot, trừ shot đầu. Mờ chỉ phủ trong 0.5s
  // đầu shot sau (không cộng thêm thời lượng) nên tổng = tổng giây các shot.
  var TRANSITION_SECONDS = 0.5;
  var AUTO_FILM_PRESET = "tiktok"; // khung TikTok dọc mặc định

  function transitionFor(index) {
    if (index === 0) return { type: "none", seconds: 0, label: "Không chuyển cảnh (shot đầu)" };
    return { type: "mo", seconds: TRANSITION_SECONDS, label: "Mờ 0.5s" };
  }

  // Preset lạ -> về TikTok dọc khi có frames.js; không có frames.js thì giữ
  // nguyên chuỗi đã nhập (hoặc tiktok khi trống) để logic lõi vẫn chạy được.
  function normalizePreset(presetId) {
    if (root.HTStoryFrames) return root.HTStoryFrames.getPreset(presetId).id;
    return clean(presetId) || AUTO_FILM_PRESET;
  }

  // Gắn kế hoạch cắt ghép vào danh sách shot đã có (giữ nguyên shot gốc).
  function enrichAutoFilmShots(shots, presetId) {
    var preset = presetId || AUTO_FILM_PRESET;
    var total = 0;
    return (shots || []).map(function (s, i) {
      var out = {};
      for (var k in s) out[k] = s[k];
      out.transition = transitionFor(i);
      out.frame = preset;
      out.startSeconds = total;
      total += s.seconds || 0;
      out.endSeconds = total;
      return out;
    });
  }

  // Kế hoạch đầy đủ từ kịch bản thô (fallback khi HT API không có).
  function buildAutoFilmPlan(name, scriptText, presetId) {
    var preset = normalizePreset(presetId);
    var scenes = parseScript(scriptText);
    var shots = enrichAutoFilmShots(buildShots(scenes), preset);
    var total = totalSeconds(shots);
    return {
      name: clean(name) || "Phim chưa đặt tên", preset: preset,
      shots: shots, shotCount: shots.length, totalSeconds: total,
      transition: { type: "mo", seconds: TRANSITION_SECONDS,
        label: "Mờ 0.5s giữa các shot, trừ shot đầu",
        totalSeconds: TRANSITION_SECONDS * Math.max(0, shots.length - 1),
        note: "Mờ phủ trong 0.5s đầu shot sau, không cộng thêm thời lượng." },
      source: "local"
    };
  }

  // Kế hoạch từ dự án đã tách shot sẵn (dùng trong giao diện sau khi bấm Tách cảnh).
  function autoFilmPlanFromProject(project, presetId) {
    if (!project) return buildAutoFilmPlan("", "", presetId);
    var preset = normalizePreset(presetId || (project.frame && project.frame.preset) || AUTO_FILM_PRESET);
    var shots = enrichAutoFilmShots(project.shots, preset);
    return {
      name: project.name || "Phim chưa đặt tên",
      preset: shots.length ? shots[0].frame : preset,
      shots: shots, shotCount: shots.length, totalSeconds: totalSeconds(shots),
      transition: { type: "mo", seconds: TRANSITION_SECONDS,
        label: "Mờ 0.5s giữa các shot, trừ shot đầu",
        totalSeconds: TRANSITION_SECONDS * Math.max(0, shots.length - 1),
        note: "Mờ phủ trong 0.5s đầu shot sau, không cộng thêm thời lượng." },
      source: "local"
    };
  }

  // ---- Timeline cắt ghép + chuyển cảnh + kiểm tra chất lượng (v0.7.0) ----
  // Hiệu ứng chuyển cảnh vào từng shot: cat = cắt thẳng (mặc định),
  // mo = mờ dần, truot = trượt ngang. Lưu trong shot.transition.
  var TRANSITIONS = [
    { id: "cat", label: "Cắt thẳng" },
    { id: "mo", label: "Mờ dần" },
    { id: "truot", label: "Trượt" }
  ];
  function normalizeTransition(v) {
    var t = String(v == null ? "" : v).trim().toLowerCase();
    for (var i = 0; i < TRANSITIONS.length; i++) if (TRANSITIONS[i].id === t) return t;
    return "cat";
  }
  function transitionLabel(v) {
    var t = normalizeTransition(v);
    for (var i = 0; i < TRANSITIONS.length; i++) if (TRANSITIONS[i].id === t) return TRANSITIONS[i].label;
    return "Cắt thẳng";
  }
  function setShotTransition(shot, type) {
    if (!shot || typeof shot !== "object") return "cat";
    shot.transition = normalizeTransition(type);
    return shot.transition;
  }

  // Đổi thứ tự shot trong timeline. Trả mảng mới (không sửa mảng gốc),
  // chỉ số ngoài khoảng thì trả bản sao không đổi.
  function moveShot(shots, from, to) {
    var list = (shots || []).slice();
    var f = Math.floor(Number(from)), t = Math.floor(Number(to));
    if (isNaN(f) || isNaN(t) || f < 0 || f >= list.length || t < 0 || t >= list.length) return list;
    if (f === t) return list;
    var s = list.splice(f, 1)[0];
    list.splice(t, 0, s);
    return list;
  }
  function moveShotUp(shots, i) { return moveShot(shots, i, i - 1); }
  function moveShotDown(shots, i) { return moveShot(shots, i, i + 1); }

  // Thời lượng 1 shot kẹp 2-8 giây (khớp shotDuration).
  function clampShotSeconds(n) {
    var v = Math.floor(Number(n));
    if (isNaN(v)) return 2;
    return Math.max(2, Math.min(8, v));
  }
  // Đổi thời lượng shot theo delta giây (+1/-1 ở giao diện). Trả số giây mới.
  function adjustShotSeconds(shot, delta) {
    if (!shot || typeof shot !== "object") return 2;
    shot.seconds = clampShotSeconds((shot.seconds || 2) + (Number(delta) || 0));
    return shot.seconds;
  }

  // Kiểm tra chất lượng trước khi xuất. Trả {ok, blocking, warnings, issues}.
  // Lỗi CHẶN (ok=false, xuất bị chặn): tên phim trống, shot thiếu thoại,
  // chưa có shot nào. CẢNH BÁO (vẫn xuất được): shot thiếu ảnh, thoại >180 ký tự.
  function qualityCheck(project) {
    var blocking = [], warnings = [];
    function add(list, code, shotId, message) {
      list.push({ level: list === blocking ? "chan" : "canh-bao", code: code, shotId: shotId || "", message: message });
    }
    if (!project || typeof project !== "object") {
      add(blocking, "NO_PROJECT", "", "Chưa có dự án — làm phân cảnh ở tab 1 trước.");
      return { ok: false, blocking: blocking, warnings: warnings, issues: blocking.concat(warnings) };
    }
    var name = clean(project.name || "");
    if (!name || name === "Phim chưa đặt tên") add(blocking, "EMPTY_NAME", "", "Tên phim đang trống — nhập tên phim ở tab 1.");
    if (!Array.isArray(project.shots) || project.shots.length === 0) {
      add(blocking, "NO_SHOTS", "", "Chưa có shot nào — kịch bản trống, chưa tách được phân cảnh.");
      return { ok: false, blocking: blocking, warnings: warnings, issues: blocking.concat(warnings) };
    }
    project.shots.forEach(function (s, i) {
      var id = (s && s.id) || ("Shot " + (i + 1));
      var text = clean(s && s.text);
      if (!text) add(blocking, "MISSING_DIALOGUE", id, id + ": thiếu thoại — shot không có lời thoại hay lời dẫn.");
      else if (text.length > 180) add(warnings, "LONG_DIALOGUE", id, id + ": thoại dài " + text.length + " ký tự (>180) — giọng đọc sẽ chia nhiều đoạn, nên tách ngắn lại.");
      if (!s || (!s.imageUrl && !s.freeImageUrl)) add(warnings, "MISSING_IMAGE", id, id + ": thiếu ảnh — bấm “Vẽ ảnh miễn phí” ở tab 2 để có hình.");
    });
    var issues = blocking.concat(warnings);
    return { ok: blocking.length === 0, blocking: blocking, warnings: warnings, issues: issues };
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  // Prompt gợi ý cho công cụ tạo ảnh/video bên ngoài (người dùng tự dán vào tool họ chọn).
  // Tỉ lệ lấy theo khung hình đang chọn (mặc định 9:16 của mẫu TikTok dọc).
  function ratioLabel(frameOpts) {
    var F = root.HTStoryFrames;
    if (F && frameOpts) {
      var p = F.getPreset(frameOpts.preset);
      if (p.ratio === 9 / 16) return "9:16";
      if (p.ratio === 16 / 9) return "16:9";
      if (p.ratio === 1) return "1:1";
      return "2.39:1";
    }
    return "9:16";
  }

  function shotPrompt(shot, frameOpts) {
    return "[" + shot.camera + "] " + shot.sceneTitle + " — " + shot.who + ": \"" + shot.text +
      "\" | bối cảnh Việt Nam, ánh sáng tự nhiên, phong cách phim ngắn, tỉ lệ " + ratioLabel(frameOpts);
  }

  function defaultFrame() {
    var F = root.HTStoryFrames;
    if (F) return F.defaultFrameOpts();
    return { preset: "tiktok", letterbox: false, borderColor: "#000000", borderPx: 0,
      showSafe: true, watermark: true, channelName: "TTH", rounded: false };
  }

  function makeProject(name, scriptText) {
    var scenes = parseScript(scriptText);
    var shots = buildShots(scenes);
    return {
      app: "HT Story Studio", version: "0.7.0", name: clean(name) || "Phim chưa đặt tên",
      createdAt: new Date().toISOString(), script: String(scriptText || ""),
      scenes: scenes, shots: shots, totalSeconds: totalSeconds(shots),
      frame: defaultFrame()
    };
  }

  function validateProject(p) {
    if (!p || typeof p !== "object") return "Dự án không phải object.";
    if (!Array.isArray(p.shots) || !Array.isArray(p.scenes)) return "Thiếu scenes/shots.";
    if (p.shots.length === 0) return "Chưa có shot nào — kịch bản trống.";
    for (var i = 0; i < p.shots.length; i++) {
      var s = p.shots[i];
      if (!s.id || !s.text || !(s.seconds >= 1 && s.seconds <= 30)) return "Shot lỗi ở vị trí " + (i + 1) + ".";
      if (s.actorX < 0 || s.actorX > 100 || s.actorY < 0 || s.actorY > 100) return "Vị trí diễn viên ngoài sân khấu ở " + s.id + ".";
      if (s.frame && root.HTStoryFrames && root.HTStoryFrames.getPreset(s.frame).id !== String(s.frame).toLowerCase()) return "Khung hình không hợp lệ ở " + s.id + ".";
    }
    if (p.frame) {
      if (typeof p.frame !== "object") return "Khung hình dự án lỗi.";
      if (root.HTStoryFrames && root.HTStoryFrames.getPreset(p.frame.preset).id !== String(p.frame.preset || "").toLowerCase()) return "Khung hình dự án không hợp lệ.";
      if (p.frame.borderPx != null && !(p.frame.borderPx >= 0 && p.frame.borderPx <= 24)) return "Độ dày viền phải 0–24px.";
      if (p.frame.channelName != null && String(p.frame.channelName).length > 30) return "Tên kênh watermark tối đa 30 ký tự.";
    }
    return "";
  }

  var api = { parseScript: parseScript, buildShots: buildShots, shotDuration: shotDuration,
    cameraFor: cameraFor, totalSeconds: totalSeconds, fmtTime: fmtTime,
    shotPrompt: shotPrompt, makeProject: makeProject, validateProject: validateProject, CAMERAS: CAMERAS,
    ratioLabel: ratioLabel, defaultFrame: defaultFrame,
    TRANSITION_SECONDS: TRANSITION_SECONDS, AUTO_FILM_PRESET: AUTO_FILM_PRESET,
    transitionFor: transitionFor, enrichAutoFilmShots: enrichAutoFilmShots,
    buildAutoFilmPlan: buildAutoFilmPlan, autoFilmPlanFromProject: autoFilmPlanFromProject,
    TRANSITIONS: TRANSITIONS, normalizeTransition: normalizeTransition,
    transitionLabel: transitionLabel, setShotTransition: setShotTransition,
    moveShot: moveShot, moveShotUp: moveShotUp, moveShotDown: moveShotDown,
    clampShotSeconds: clampShotSeconds, adjustShotSeconds: adjustShotSeconds,
    qualityCheck: qualityCheck };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HTStory = api;
})(typeof window !== "undefined" ? window : globalThis);
