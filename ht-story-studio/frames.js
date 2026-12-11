// HT Story Studio v0.7.0 — khung viền chuyên nghiệp, tự viết từ đầu cho Hiển.
// v0.7.0 chỉ đồng bộ số version dự án (chế độ Tự động làm phim dùng khung
// TikTok dọc mặc định đã có sẵn ở đây); logic khung không đổi.
// Không gọi mạng, không cần API key, không tải tài nguyên ngoài.
// Căn cứ:
// - SMPTE RP 218 (cổ điển): action-safe 90% khung (lề 5% mỗi cạnh),
//   title-safe 80% khung (lề 10% mỗi cạnh).
// - SMPTE ST 2046-1 (hiện đại, màn hình phẳng): action-safe 93% (lề 3,5%),
//   title-safe 90% (lề 5%).
// - Video dọc TikTok / Reels / Shorts: lề bất đối xứng do nút bấm và caption
//   của app che (theo mẫu quảng cáo do chính các nền tảng công bố):
//   TikTok trên 12,5% / dưới 34,4% / trái-phải 11,1% + cột nút phải;
//   Reels trên 14% / dưới 35% / trái-phải 6%; Shorts trên 15% / dưới 35% /
//   trái 4,4% / phải 17,8%. Đăng chéo mọi nền tảng thì lấy lề lớn nhất mỗi cạnh.
// Chạy được cả trong trình duyệt (window) và Node (module.exports) để test.
(function (root) {
  "use strict";

  var VERSION = "0.7.0";

  // 6 mẫu khung. ratio = rộng / cao. baseW/baseH là kích thước gốc để xuất.
  var PRESETS = [
    { id: "dien-anh", name: "Điện ảnh", ratio: 2.39, baseW: 1920, baseH: 804,
      platform: "YouTube ngang / xem như phim rạp",
      use: "Phim ngắn muốn trông như phim điện ảnh, đăng YouTube ngang.",
      safe: "modern", letterboxDefault: true, borderDefault: 0, rounded: false,
      note: "Tỉ lệ CinemaScope 2,39:1. Bật letterbox thì khung 2,39:1 nằm trong khung 16:9, có vạch đen trên-dưới." },
    { id: "tiktok", name: "TikTok dọc", ratio: 9 / 16, baseW: 1080, baseH: 1920,
      platform: "TikTok",
      use: "Đăng TikTok dọc — mẫu mặc định của app.",
      safe: "modern", letterboxDefault: false, borderDefault: 0, rounded: false,
      platformSafe: { top: 12.5, bottom: 34.4, left: 11.1, right: 11.1 },
      buttonColumn: { x: 72.2, y: 43.7, w: 27.8, h: 56.3 },
      note: "Lề an toàn theo mẫu TikTok: trên 12,5%, dưới 34,4% (chỗ caption), hai bên 11,1%, cột nút like/bình luận/chia sẻ bên phải." },
    { id: "youtube", name: "YouTube ngang", ratio: 16 / 9, baseW: 1920, baseH: 1080,
      platform: "YouTube",
      use: "Đăng YouTube video dài, xem trên TV/máy tính.",
      safe: "modern", letterboxDefault: false, borderDefault: 0, rounded: false,
      note: "16:9 Full HD. Chữ và logo giữ trong title-safe 90%, hành động giữ trong action-safe 93%." },
    { id: "vuong", name: "Vuông", ratio: 1, baseW: 1080, baseH: 1080,
      platform: "Facebook / Instagram (bảng tin)",
      use: "Đăng bảng tin Facebook, Instagram — vuông hiện to trên điện thoại.",
      safe: "modern", letterboxDefault: false, borderDefault: 0, rounded: false,
      note: "1:1. Chữ giữ trong title-safe 90% vì bảng tin crop hai bên trên một số màn hình." },
    { id: "reels", name: "Reels", ratio: 9 / 16, baseW: 1080, baseH: 1920,
      platform: "Instagram / Facebook Reels",
      use: "Đăng Reels — dọc như TikTok nhưng lề của Meta.",
      safe: "modern", letterboxDefault: false, borderDefault: 0, rounded: false,
      platformSafe: { top: 14, bottom: 35, left: 6, right: 6 },
      buttonColumn: { x: 79, y: 60, w: 21, h: 40 },
      note: "Lề an toàn theo Meta: trên 14%, dưới 35%, hai bên 6%, cột nút phải rộng 21% ở 40% dưới cùng." },
    { id: "thumbnail", name: "Thumbnail", ratio: 16 / 9, baseW: 1280, baseH: 720,
      platform: "Ảnh bìa YouTube",
      use: "Làm ảnh bìa video YouTube — chữ to, viền vàng, bo góc.",
      safe: "legacy", letterboxDefault: false, borderDefault: 6, borderColorDefault: "#ffb703", rounded: true,
      note: "16:9, 1280x720. Dùng title-safe cổ điển 80% (lề 10%) vì ảnh bìa hay bị crop khi hiện nhỏ; viền vàng 6px + bo góc mặc định." }
  ];

  // Lề % mỗi cạnh theo chuẩn an toàn: {action, title} là % khung còn lại.
  var SAFE_STANDARDS = {
    modern: { action: 93, title: 90 },
    legacy: { action: 90, title: 80 }
  };

  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function clamp(n, lo, hi) { n = Number(n); if (isNaN(n)) return lo; return Math.max(lo, Math.min(hi, n)); }

  function getPreset(id) {
    var pickedId = clean(id).toLowerCase();
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === pickedId) return PRESETS[i];
    return PRESETS[1]; // mặc định: TikTok dọc
  }

  function defaultFrameOpts() {
    return { preset: "tiktok", letterbox: false, borderColor: "#000000", borderPx: 0,
      showSafe: true, watermark: true, channelName: "TTH" };
    // Lưu ý: KHÔNG ghi rounded:false ở đây — validateFrameOpts chỉ áp mặc định
    // bo góc của mẫu khung khi khóa rounded KHÔNG có trong opts; ghi false sẽ
    // đè mất rounded:true của mẫu Thumbnail.
  }

  // Mặc định viền/bo góc/letterbox riêng của từng mẫu khung.
  // Dùng khi người dùng đổi mẫu khung trong giao diện (xem index.html).
  function presetDefaults(presetId) {
    var p = getPreset(presetId);
    return { letterbox: p.letterboxDefault === true,
      borderColor: p.borderColorDefault || "#000000",
      borderPx: p.borderDefault || 0, rounded: p.rounded === true };
  }

  // Chuẩn hoá cài đặt khung do người dùng nhập: kẹp số, sửa màu sai, preset lạ -> mặc định.
  // Chỉ áp mặc định của mẫu khung khi khoá đó KHÔNG có trong opts — khoá đã có
  // (kể cả 0/false) là lựa chọn rõ của người dùng/dự án đã lưu, phải giữ nguyên.
  function validateFrameOpts(opts) {
    var d = defaultFrameOpts();
    if (!opts || typeof opts !== "object") return d;
    var p = getPreset(opts.preset);
    var pd = presetDefaults(p.id);
    var out = {
      preset: p.id,
      letterbox: ("letterbox" in opts) ? opts.letterbox === true : pd.letterbox,
      borderColor: ("borderColor" in opts) && /^#[0-9a-fA-F]{6}$/.test(String(opts.borderColor || "")) ? String(opts.borderColor) : pd.borderColor,
      borderPx: ("borderPx" in opts) ? clamp(opts.borderPx, 0, 24) : pd.borderPx,
      showSafe: opts.showSafe !== false,
      watermark: opts.watermark !== false,
      channelName: clean(opts.channelName || d.channelName).slice(0, 30) || d.channelName,
      rounded: ("rounded" in opts) ? opts.rounded === true : pd.rounded
    };
    return out;
  }

  // Khung nào áp cho 1 shot: shot.frame (id preset) thắng, còn lại dùng khung dự án.
  function effectiveFrame(project, shot) {
    var base = validateFrameOpts(project && project.frame);
    if (shot && shot.frame) {
      var over = validateFrameOpts({ preset: shot.frame });
      over.letterbox = base.letterbox; over.borderColor = base.borderColor;
      over.borderPx = base.borderPx; over.showSafe = base.showSafe;
      over.watermark = base.watermark; over.channelName = base.channelName;
      over.rounded = base.rounded;
      return over;
    }
    return base;
  }

  // Kích thước canvas xem thử/xuất theo mẫu khung, cạnh dài nhất = maxDim.
  function frameCanvasSize(presetId, opts, maxDim) {
    var p = getPreset(presetId);
    var o = validateFrameOpts(opts);
    var max = Math.max(120, Math.floor(maxDim || 960));
    if (o.letterbox && p.ratio > 16 / 9) return { width: max, height: Math.round(max * 9 / 16), container: true };
    if (p.ratio >= 1) return { width: max, height: Math.max(120, Math.round(max / p.ratio)), container: false };
    return { width: Math.max(120, Math.round(max * p.ratio)), height: max, container: false };
  }

  // Vùng hình thật bên trong canvas (khi letterbox thì trừ 2 vạch đen).
  function contentRect(presetId, W, H, opts) {
    var p = getPreset(presetId);
    var o = validateFrameOpts(opts);
    if (o.letterbox && p.ratio > 16 / 9) {
      var ch = W / p.ratio;
      return { x: 0, y: (H - ch) / 2, w: W, h: ch, bars: { top: (H - ch) / 2, bottom: (H - ch) / 2 } };
    }
    return { x: 0, y: 0, w: W, h: H, bars: { top: 0, bottom: 0 } };
  }

  function letterboxBars(presetId, W, H, opts) {
    return contentRect(presetId, W, H, opts).bars;
  }

  // Hình chữ nhật an toàn, tính trong vùng hình thật. kind: "action" | "title" | "platform".
  // platform: null khi mẫu khung không có lề nền tảng (chỉ dùng action/title).
  function safeRect(presetId, W, H, opts, kind) {
    var p = getPreset(presetId);
    var c = contentRect(presetId, W, H, opts);
    if (kind === "platform") {
      if (!p.platformSafe) return null;
      var m = p.platformSafe;
      return { x: c.x + c.w * m.left / 100, y: c.y + c.h * m.top / 100,
        w: c.w * (100 - m.left - m.right) / 100, h: c.h * (100 - m.top - m.bottom) / 100 };
    }
    var std = SAFE_STANDARDS[p.safe] || SAFE_STANDARDS.modern;
    var pct = kind === "title" ? std.title : std.action;
    var inset = (100 - pct) / 2 / 100;
    return { x: c.x + c.w * inset, y: c.y + c.h * inset, w: c.w * pct / 100, h: c.h * pct / 100 };
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  // Vẽ khung lên trên hình đã vẽ: vạch letterbox, viền, khung an toàn, watermark.
  // Trả về hình học đã vẽ để test kiểm chứng được bằng mock ctx.
  function drawFrameOverlay(ctx, frameOpts, W, H) {
    var o = validateFrameOpts(frameOpts);
    var p = getPreset(o.preset);
    var c = contentRect(o.preset, W, H, o);
    var drawn = { preset: p.id, content: c, bars: c.bars, borderPx: o.borderPx, watermark: null, action: null, title: null, platform: null };
    // 1. Vạch đen letterbox (chỉ mẫu Điện ảnh khi bật).
    if (c.bars.top > 0) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, W, c.bars.top);
      ctx.fillRect(0, H - c.bars.bottom, W, c.bars.bottom);
    }
    // 2. Viền ngoài.
    if (o.borderPx > 0) {
      ctx.strokeStyle = o.borderColor; ctx.lineWidth = o.borderPx;
      if (o.rounded) { roundedRectPath(ctx, o.borderPx / 2, o.borderPx / 2, W - o.borderPx, H - o.borderPx, 18); ctx.stroke(); }
      else ctx.strokeRect(o.borderPx / 2, o.borderPx / 2, W - o.borderPx, H - o.borderPx);
    }
    // 3. Khung an toàn (chỉ hiện khi xem thử — khi xuất thật thì app tắt showSafe).
    if (o.showSafe) {
      var action = safeRect(o.preset, W, H, o, "action");
      var title = safeRect(o.preset, W, H, o, "title");
      var platform = safeRect(o.preset, W, H, o, "platform");
      drawn.action = action; drawn.title = title; drawn.platform = platform;
      ctx.save();
      if (typeof ctx.setLineDash === "function") ctx.setLineDash([10, 8]);
      ctx.lineWidth = 2; ctx.strokeStyle = "#2ec4b6";
      ctx.strokeRect(action.x, action.y, action.w, action.h);
      ctx.strokeStyle = "#ffb703";
      ctx.strokeRect(title.x, title.y, title.w, title.h);
      if (platform) {
        ctx.strokeStyle = "#e4572e";
        ctx.strokeRect(platform.x, platform.y, platform.w, platform.h);
        // Cột nút bấm của app (TikTok/Reels): tô mờ để thấy chữ nào sẽ bị che.
        if (p.buttonColumn) {
          var b = p.buttonColumn;
          ctx.fillStyle = "rgba(228,87,46,0.25)";
          ctx.fillRect(c.x + c.w * b.x / 100, c.y + c.h * b.y / 100, c.w * b.w / 100, c.h * b.h / 100);
        }
      }
      ctx.restore();
      if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
    }
    // 4. Watermark tên kênh, góc dưới-phải bên trong title-safe.
    if (o.watermark) {
      var t = safeRect(o.preset, W, H, o, "title");
      var fs = Math.max(14, Math.round(W * 0.032));
      ctx.font = "bold " + fs + "px sans-serif";
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      var wx = t.x + t.w - 8, wy = t.y + t.h - 10;
      ctx.fillText(o.channelName, wx, wy);
      ctx.textAlign = "left";
      drawn.watermark = { text: o.channelName, x: wx, y: wy, fontPx: fs };
    }
    return drawn;
  }

  var api = {
    VERSION: VERSION, PRESETS: PRESETS, SAFE_STANDARDS: SAFE_STANDARDS,
    getPreset: getPreset, defaultFrameOpts: defaultFrameOpts, presetDefaults: presetDefaults,
    validateFrameOpts: validateFrameOpts, effectiveFrame: effectiveFrame,
    frameCanvasSize: frameCanvasSize, contentRect: contentRect,
    letterboxBars: letterboxBars, safeRect: safeRect,
    drawFrameOverlay: drawFrameOverlay
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HTStoryFrames = api;
})(typeof window !== "undefined" ? window : globalThis);
