/* ==========================================================================
   admin.js — لوحة التحكم
   تقرأ data/site.json من GitHub وتعدّله، وتجهّز الصور الجديدة بأحجام الويب
   داخل المتصفح، ثم تنشر كل التعديلات في دفعة واحدة (commit) عبر GitHub API.
   ========================================================================== */
(function () {
  "use strict";

  var CFG_KEY = "ta-admin";
  var DATA_PATH = "data/site.json";
  var WIDTHS = [800, 1600, 2400];

  var cfg = null;              // { owner, repo, branch, token, local }
  var data = null;             // محتوى site.json
  var original = "";           // للمقارنة ومعرفة وجود تعديلات
  var uploads = {};            // photoId → [{ path, blob }]
  var deletes = {};            // path → true
  var localThumbs = {};        // photoId → objectURL
  var tab = "photos";
  var filter = "all";
  var busy = false;
  var shareUploads = {};       // صور مشاركة مصممة للأقسام بانتظار الرفع
  var loadedData = null;       // نص site.json كما فُتح، لكشف التعديل من مكان آخر
  var shortLinkOwners = {};    // الأقسام التي لها صفحة رابط مختصر منشورة
  var SITE_ONLY = "_site";        // صور الواجهة/التواصل التي لا تظهر في أي قسم
  var RESERVED = ["assets", "data", "admin", "index", "section", "contact", "share"];

  /* ── المشاركة في وسائل التواصل: وسوم og لكل صفحة ─────────────────────── */
  var SHARE_A = "<!--share-->", SHARE_B = "<!--/share-->";
  function shareBlock(o) {
    var m = function (k, v, name) { return '  <meta ' + (name ? 'name="' : 'property="') + k + '" content="' + esc(v) + '">\n'; };
    return SHARE_A + "\n" +
      m("og:type", "website") + m("og:locale", "ar_SA") + m("og:site_name", o.site) +
      m("og:title", o.title) + m("og:description", o.desc) + m("og:url", o.url) +
      m("og:image", o.image) + m("og:image:width", String(o.iw || 1200)) + m("og:image:height", String(o.ih || 630)) +
      m("twitter:card", "summary_large_image", 1) + m("twitter:title", o.title, 1) +
      m("twitter:description", o.desc, 1) + m("twitter:image", o.image, 1) +
      "  " + SHARE_B;
  }
  function withShare(html, o) {
    var a = html.indexOf(SHARE_A), b = html.indexOf(SHARE_B);
    if (a < 0 || b < 0) return html;
    html = html.slice(0, a) + shareBlock(o) + html.slice(b + SHARE_B.length);
    if (o.pageTitle) html = html.replace(/<title>[^<]*<\/title>/, "<title>" + esc(o.pageTitle) + "</title>");
    if (o.desc) html = html.replace(/<meta name="description" content="[^"]*">/, '<meta name="description" content="' + esc(o.desc) + '">');
    return html;
  }
  function shortLinkPage(html, sec) {
    html = html.replace("<head>", '<head>\n  <base href="../">').replace(/  <a class="skip-link"[^\n]*\n/, "");
    return sec ? withShare(html, sec) : html;
  }
  // صورة مشاركة 1200×630 مقصوصة من الصورة المختارة
  function photoUrl(p) {
    var up = uploads[p.id];
    if (up && up.length) return URL.createObjectURL(up[up.length - 1].blob);
    if (p.src) return "../" + p.src;
    var ws = p.widths || WIDTHS, jw = ws.indexOf(1600) > -1 ? 1600 : ws[ws.length - 1];
    return "../assets/images/" + p.file + "-" + jw + ".jpg";
  }
  function makeShareImage(p) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement("canvas"); c.width = 1200; c.height = 630;
        var sc = Math.max(1200 / img.naturalWidth, 630 / img.naturalHeight);
        var w = img.naturalWidth * sc, h = img.naturalHeight * sc;
        var g = c.getContext("2d"); g.imageSmoothingQuality = "high";
        g.drawImage(img, (1200 - w) / 2, (630 - h) * 0.35, w, h);
        c.toBlob(res, "image/jpeg", 0.86);
      };
      img.onerror = rej;
      img.src = photoUrl(p);
    });
  }
  function siteBase() { return new URL("../", location.href).href; }

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ar(n) { return String(n).replace(/\d/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[d]; }); }

  /* ── تنبيهات ───────────────────────────────────────────────────────────── */
  var toastTimer;
  function toast(msg, isError) {
    var t = $("[data-toast]");
    t.textContent = msg;
    t.classList.toggle("error", !!isError);
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, isError ? 7000 : 3200);
  }

  /* ── GitHub API ────────────────────────────────────────────────────────── */
  function gh(path, opts) {
    opts = opts || {};
    var headers = {
      Authorization: "Bearer " + cfg.token,
      Accept: opts.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (opts.body) headers["Content-Type"] = "application/json";
    return fetch("https://api.github.com/repos/" + cfg.owner + "/" + cfg.repo + path, {
      method: opts.method || "GET", headers: headers, cache: "no-store",
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      if (!r.ok) {
        return r.text().then(function (t) {
          var msg = "خطأ من GitHub (" + r.status + ")";
          if (r.status === 401) msg = "رمز الوصول غير صحيح أو منتهي الصلاحية.";
          else if (r.status === 403) msg = "رمز الوصول لا يملك صلاحية الكتابة. عدّل الرمز في GitHub واجعل Contents على Read and write، ثم اضغط «حفظ ونشر» مرة أخرى.";
          else if (r.status === 404) msg = "لم يُعثر على المستودع أو الملف. تأكد من الاسم والفرع وصلاحيات الرمز.";
          else if (r.status === 409 || r.status === 422) msg = "تعارض في المستودع — حدّث الصفحة وحاول مرة أخرى.";
          var e = new Error(msg); e.status = r.status; e.detail = t; throw e;
        });
      }
      return opts.raw ? r.text() : r.json();
    });
  }

  function loadFromGitHub() {
    return gh("").then(function (repo) {
      if (repo.permissions && !repo.permissions.push) throw new Error("رمز الوصول لا يملك صلاحية الكتابة على هذا المستودع.");
      return gh("/contents/" + DATA_PATH + "?ref=" + encodeURIComponent(cfg.branch), { raw: true });
    }).then(function (txt) { loadedData = txt; return JSON.parse(txt); });
  }

  function loadLocal() {
    return fetch("../" + DATA_PATH, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("تعذّر قراءة data/site.json");
      return r.json();
    });
  }

  /* ── الحفظ والنشر (commit واحد) ─────────────────────────────────────────── */
  function blobToBase64(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result).split(",")[1]); };
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });
  }

  function save() {
    if (busy || !isDirty()) return;
    if (cfg.local) { downloadJSON(); return; }
    busy = true; paintStatus("جارٍ النشر…");
    $("[data-save]").disabled = true;

    var refSha, baseTree, entries = [];
    var files = [];
    Object.keys(uploads).forEach(function (id) { files = files.concat(uploads[id]); });
    Object.keys(shareUploads).forEach(function (sid) {
      var sec = sectionById(sid);
      if (sec && sec.shareImage) files.push({ path: sec.shareImage.split("?")[0], blob: shareUploads[sid].blob });
    });
    var delPaths = Object.keys(deletes);

    gh("/git/ref/heads/" + encodeURIComponent(cfg.branch))
      .then(function (ref) {
        refSha = ref.object.sha;
        // حماية: لا نحفظ فوق تعديلات نُشرت من مكان آخر بعد فتح اللوحة
        return gh("/contents/" + DATA_PATH + "?ref=" + encodeURIComponent(cfg.branch), { raw: true }).then(function (now) {
          if (loadedData != null && now !== loadedData) {
            var e = new Error("الموقع تغيّر من مكان آخر بعد ما فتحت اللوحة. انسخ تعديلاتك، ثم حدّث الصفحة (⌘R) وأعد التعديل حتى لا تُمسح التغييرات الجديدة.");
            e.conflict = true; throw e;
          }
          return gh("/git/commits/" + refSha);
        });
      })
      .then(function (commit) {
        baseTree = commit.tree.sha;
        var raw = function (p) { return gh("/contents/" + p + "?ref=" + encodeURIComponent(cfg.branch), { raw: true }); };
        return Promise.all([gh("/git/trees/" + baseTree + "?recursive=1"), raw("section.html"), raw("index.html"), raw("contact.html")]);
      })
      .then(function (res) {
        var tree = res[0], sectionHtml = res[1], indexHtml = res[2], contactHtml = res[3];
        var existing = {};
        (tree.tree || []).forEach(function (t) { existing[t.path] = true; });

        // صور المشاركة: تُصنع فقط عند تغيّر الصورة المختارة
        var T = data.texts, base = siteBase(), name = T.homeTitle || "ثامر الحربي";
        var suffix = Object.prototype.hasOwnProperty.call(T, "shareSuffix") ? T.shareSuffix : "المصور ثامر الحربي";
        var shareTitle = function (t) { return suffix ? t + " - " + suffix : t; };
        data._shareTitle = shareTitle;
        data.share = data.share || {};
        var targets = [{ key: "home", photo: photoById(data.settings.heroPhoto) }, { key: "contact", photo: photoById(data.settings.contactPhoto) }];
        var imgOf = {}, dimOf = {};
        data.sections.forEach(function (s) {
          if (s.shareImage) { imgOf[s.id] = base + s.shareImage; dimOf[s.id] = [s.shareW || 1200, s.shareH || 630]; return; }
          targets.push({ key: s.id, photo: photoById(s.cover) || photosIn(s.id)[0] });
        });
        var shareChain = Promise.resolve();
        targets.forEach(function (tg) {
          if (!tg.photo) return;
          var path = "assets/share/" + tg.key + ".jpg";
          imgOf[tg.key] = base + path + "?v=" + encodeURIComponent(tg.photo.id);
          if (data.share[tg.key] === tg.photo.id && existing[path]) return;
          shareChain = shareChain.then(function () {
            paintStatus("تجهيز صور المشاركة…");
            return makeShareImage(tg.photo).then(function (blob) {
              files.push({ path: path, blob: blob });
              data.share[tg.key] = tg.photo.id;
            }, function () {});
          });
        });
        return shareChain.then(function () {
          files.push({ path: "index.html", text: withShare(indexHtml, { site: name, title: T.siteTitle || name, desc: T.siteDescription || "", url: base, image: imgOf.home || "", pageTitle: T.siteTitle || name }) });
          var ct = shareTitle(Object.prototype.hasOwnProperty.call(T, "contactShareTitle") && T.contactShareTitle ? T.contactShareTitle : "للحجز والتواصل");
          files.push({ path: "contact.html", text: withShare(contactHtml, { site: name, title: ct, desc: T.contactIntro || T.siteDescription || "", url: base + "contact.html", image: imgOf.contact || imgOf.home || "", pageTitle: ct }) });
          return [tree, sectionHtml, existing, imgOf, name, dimOf];
        });
      })
      .then(function (res) {
        var sectionHtml = res[1], existing = res[2], imgOf = res[3], name = res[4], dimOf = res[5] || {}, base = siteBase();
        // صفحات الروابط المختصرة: موقعك/<اسم-القسم>/
        var ids = data.sections.map(function (s) { return s.id; });
        Object.keys(shortLinkOwners).forEach(function (id) {
          var p = id + "/index.html";
          if (ids.indexOf(id) < 0 && existing[p]) delPaths.push(p);
        });
        delPaths.forEach(function (p) { if (existing[p]) entries.push({ path: p, mode: "100644", type: "blob", sha: null }); });
        data.sections.forEach(function (sec) {
          files.push({ path: sec.id + "/index.html", text: shortLinkPage(sectionHtml, {
            site: name, title: data._shareTitle(sec.title), pageTitle: data._shareTitle(sec.title),
            desc: sec.shareDescription || sec.description || data.texts.siteDescription || "", url: base + sec.id + "/",
            image: imgOf[sec.id] || imgOf.home || "",
            iw: (dimOf[sec.id] || [])[0], ih: (dimOf[sec.id] || [])[1]
          }) });
        });
        // رفع الصور واحدة تلو الأخرى
        var chain = Promise.resolve(), done = 0;
        files.forEach(function (f) {
          chain = chain.then(function () {
            paintStatus("رفع الملفات " + ar(++done) + " / " + ar(files.length) + "…");
            return (f.text != null
              ? gh("/git/blobs", { method: "POST", body: { content: f.text, encoding: "utf-8" } })
              : blobToBase64(f.blob).then(function (b64) {
                  return gh("/git/blobs", { method: "POST", body: { content: b64, encoding: "base64" } });
                })).then(function (b) { entries.push({ path: f.path, mode: "100644", type: "blob", sha: b.sha }); });
          });
        });
        return chain;
      })
      .then(function () {
        paintStatus("حفظ البيانات…");
        return gh("/git/blobs", { method: "POST", body: { content: serialize(), encoding: "utf-8" } });
      })
      .then(function (b) {
        entries.push({ path: DATA_PATH, mode: "100644", type: "blob", sha: b.sha });
        return gh("/git/trees", { method: "POST", body: { base_tree: baseTree, tree: entries } });
      })
      .then(function (tree) {
        return gh("/git/commits", { method: "POST", body: { message: "تحديث الموقع من لوحة التحكم", tree: tree.sha, parents: [refSha] } });
      })
      .then(function (commit) {
        return gh("/git/refs/heads/" + encodeURIComponent(cfg.branch), { method: "PATCH", body: { sha: commit.sha } });
      })
      .then(function () {
        original = serialize(); uploads = {}; deletes = {}; shareUploads = {}; loadedData = original;
        shortLinkOwners = {}; data.sections.forEach(function (s) { shortLinkOwners[s.id] = true; });
        busy = false; paintStatus();
        toast("تم النشر ✓ — يظهر التحديث على الموقع خلال دقيقة تقريبًا.");
      })
      .catch(function (e) {
        busy = false; paintStatus();
        toast("لم يكتمل النشر: " + e.message, true);
        console.error(e);
      });
  }

  // الحقول التي تبدأ بـ _ مؤقتة داخل اللوحة ولا تُحفظ
  function serialize() { return JSON.stringify(data, function (k, v) { return k.charAt(0) === "_" ? undefined : v; }, 1) + "\n"; }

  function downloadJSON() {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([serialize()], { type: "application/json" }));
    a.download = "site.json";
    a.click();
    toast("تم تنزيل site.json — ضعه في مجلد data بدل الملف القديم.");
  }

  /* ── حالة التعديل ──────────────────────────────────────────────────────── */
  function isDirty() { return serialize() !== original || Object.keys(uploads).length > 0 || Object.keys(deletes).length > 0; }
  function paintStatus(msg) {
    var s = $("[data-status]"), dirty = isDirty();
    s.textContent = msg || (dirty ? "توجد تعديلات غير منشورة" : "كل التعديلات منشورة");
    s.classList.toggle("dirty", !msg && dirty);
    var btn = $("[data-save]");
    btn.disabled = busy || !dirty;
    btn.textContent = cfg && cfg.local ? "تنزيل site.json" : "حفظ ونشر";
  }
  function changed() { paintStatus(); }
  addEventListener("beforeunload", function (e) { if (data && isDirty()) { e.preventDefault(); e.returnValue = ""; } });

  /* ── تجهيز الصور في المتصفح ────────────────────────────────────────────── */
  function decode(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return decodeViaImg(file); });
    }
    return decodeViaImg(file);
  }
  function decodeViaImg(file) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { rej(new Error("صيغة غير مدعومة")); };
      img.src = URL.createObjectURL(file);
    });
  }
  function resize(src, sw, sh, w) {
    var cur = src, cw = sw, ch = sh;
    while (cw / 2 >= w) {                      // تصغير تدريجي لجودة أعلى
      var c1 = document.createElement("canvas");
      c1.width = Math.round(cw / 2); c1.height = Math.round(ch / 2);
      var x1 = c1.getContext("2d"); x1.imageSmoothingQuality = "high";
      x1.drawImage(cur, 0, 0, c1.width, c1.height);
      cur = c1; cw = c1.width; ch = c1.height;
    }
    var c = document.createElement("canvas");
    c.width = w; c.height = Math.round(sh * w / sw);
    var x = c.getContext("2d"); x.imageSmoothingQuality = "high";
    x.drawImage(cur, 0, 0, c.width, c.height);
    return c;
  }
  function toBlob(canvas) {
    return new Promise(function (res) { canvas.toBlob(res, "image/jpeg", 0.86); });
  }
  function processFile(file, sectionId) {
    return decode(file).then(function (bmp) {
      var W = bmp.width, H = bmp.height;
      var widths = WIDTHS.filter(function (w) { return w < W; });
      if (W < WIDTHS[WIDTHS.length - 1]) widths.push(W);
      widths = widths.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
      var id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var folder = "assets/images/" + (sectionId === SITE_ONLY ? "site" : sectionId) + "/";
      var out = [], chain = Promise.resolve();
      widths.forEach(function (w) {
        chain = chain.then(function () {
          return toBlob(resize(bmp, W, H, w)).then(function (b) { out.push({ path: folder + id + "-" + w + ".jpg", blob: b, w: w }); });
        });
      });
      return chain.then(function () {
        var px = resize(bmp, W, H, Math.min(W, 64)).getContext("2d");
        var c1 = document.createElement("canvas"); c1.width = c1.height = 1;
        c1.getContext("2d").drawImage(px.canvas, 0, 0, 1, 1);
        var d = c1.getContext("2d").getImageData(0, 0, 1, 1).data;
        var color = "#" + [d[0], d[1], d[2]].map(function (v) { return ("0" + v.toString(16)).slice(-2); }).join("");
        var small = out.filter(function (o) { return o.w === widths[0]; })[0];
        localThumbs[id] = URL.createObjectURL(small.blob);
        uploads[id] = out.map(function (o) { return { path: o.path, blob: o.blob }; });
        var title = file.name.replace(/\.[^.]+$/, "");
        return {
          id: id, section: sectionId, file: (sectionId === SITE_ONLY ? "site" : sectionId) + "/" + id, w: W, h: H,
          widths: widths, fmt: "jpg", title: "", alt: "", home: false, feature: false, color: color, _name: title
        };
      });
    });
  }

  function photoPaths(p) {
    if (p.src) return [p.src];
    var ws = p.widths || WIDTHS, fmt = p.fmt || "webp", base = "assets/images/" + p.file + "-";
    var paths = ws.map(function (w) { return base + w + "." + fmt; });
    var jpgW = ws.indexOf(1600) > -1 ? 1600 : ws[ws.length - 1];
    paths.push(base + jpgW + ".jpg");
    return paths.filter(function (v, i, a) { return a.indexOf(v) === i; });
  }
  function thumbFor(p) {
    if (localThumbs[p.id]) return localThumbs[p.id];
    if (p.src) return "../" + p.src;
    var ws = p.widths || WIDTHS;
    return "../assets/images/" + p.file + "-" + ws[0] + "." + (p.fmt || "webp");
  }

  /* ── أدوات البيانات ────────────────────────────────────────────────────── */
  function sectionById(id) { return data.sections.filter(function (s) { return s.id === id; })[0]; }
  function photosIn(id) { return data.photos.filter(function (p) { return p.section === id; }); }
  function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }
  function visiblePhotos() {
    if (filter === "all") return data.photos;
    if (filter === "home") return data.photos.filter(function (p) { return p.home; });
    return photosIn(filter);
  }
  function movePhoto(id, targetId) {          // ينقل الصورة لمكان صورة أخرى
    var from = data.photos.findIndex(function (p) { return p.id === id; });
    var to = data.photos.findIndex(function (p) { return p.id === targetId; });
    if (from < 0 || to < 0 || from === to) return;
    var item = data.photos.splice(from, 1)[0];
    data.photos.splice(to, 0, item);
    changed(); render();
  }

  /* ── العرض ─────────────────────────────────────────────────────────────── */
  function render() {
    $$("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === tab)); });
    var panel = $("[data-panel]");
    if (tab === "photos") panel.innerHTML = viewPhotos();
    else if (tab === "sections") panel.innerHTML = viewSections();
    else if (tab === "texts") panel.innerHTML = viewTexts();
    else panel.innerHTML = viewSettings();
    paintStatus();
  }

  function sectionOptions(selected, withAll) {
    var o = withAll ? '<option value="all"' + (selected === "all" ? " selected" : "") + '>كل الصور</option>' +
      "" : "";
    return o + data.sections.map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (s.id === selected ? " selected" : "") + ">" + esc(s.title) + "</option>";
    }).join("") + '<option value="' + SITE_ONLY + '"' + (selected === SITE_ONLY ? " selected" : "") + ">صور الموقع فقط (الواجهة والتواصل — لا تظهر في المعرض)</option>";
  }

  function viewPhotos() {
    var list = visiblePhotos();
    var upSec = data.sections.some(function (s) { return s.id === filter; }) ? filter : (data.sections[0] || {}).id;
    var html =
      '<div class="toolbar">' +
      '<label class="field">عرض<select data-filter>' + sectionOptions(filter, true) + "</select></label>" +
      '<span class="muted small">' + ar(list.length) + " صورة · اسحب الصور لترتيبها، أو استخدم الأسهم</span></div>";
    if (data.sections.length) {
      html += '<div class="upload-box" data-dropzone>' +
        "<strong>إضافة صور جديدة</strong>" +
        '<div class="toolbar" style="margin:0">' +
        '<label class="field">إلى قسم<select data-upload-section>' + sectionOptions(upSec) + "</select></label>" +
        '<label class="btn" style="cursor:pointer">إضافة صورة واحدة<input type="file" accept="image/*" hidden data-upload-input></label>' +
        '<label class="btn ghost" style="cursor:pointer">إضافة عدة صور<input type="file" accept="image/*" multiple hidden data-upload-input></label>' +
        "</div>" +
        '<p class="hint">' + (cfg.local ? "رفع الصور يحتاج الاتصال بـ GitHub." : "يمكنك أيضًا سحب الصور وإفلاتها هنا. تُصغَّر الصور تلقائيًا لأحجام الويب، والأصل على جهازك لا يتغيّر. صدّر من Lightroom بأعلى جودة (JPEG).") + "</p>" +
        '<p class="progress" data-upload-progress></p></div>';
    } else {
      html += '<p class="notice">أضف قسمًا أولًا من تبويب «الأقسام» قبل إضافة الصور.</p>';
    }
    html += '<div class="photo-grid" style="margin-top:22px">';
    list.forEach(function (p, i) {
      html +=
        '<article class="pcard" draggable="true" data-id="' + esc(p.id) + '">' +
        '<div class="thumb"><img loading="lazy" alt="" src="' + esc(thumbFor(p)) + '"><span class="num">' + ar(i + 1) + "</span>" +
        (uploads[p.id] ? '<span class="flag">جديدة</span>' : "") + "</div>" +
        '<div class="body">' +
        '<label class="field">العنوان<input data-f="title" value="' + esc(p.title) + '" placeholder="' + esc(p._name ? "مثال: لحظة الوصول" : "") + '"></label>' +
        '<label class="field">القسم<select data-f="section">' + sectionOptions(p.section) + "</select></label>" +
        '<div class="row">' +
        '<label class="check"><input type="checkbox" data-f="feature"' + (p.feature ? " checked" : "") + "> عرض كبير</label>" +
        "</div>" +
        '<div class="actions"><div class="move">' +
        '<button class="icon-btn" type="button" data-move="-1" aria-label="تقديم">↑ تقديم</button>' +
        '<button class="icon-btn" type="button" data-move="1" aria-label="تأخير">↓ تأخير</button></div>' +
        '<button class="icon-btn del" type="button" data-delete>حذف</button></div>' +
        "</div></article>";
    });
    html += "</div>";
    if (!list.length) html += '<p class="empty-note">لا توجد صور في هذا العرض.</p>';
    return html;
  }

  function viewSections() {
    var html = '<p class="notice">لكل قسم صفحة مستقلة وكلمة مرور خاصة. من يدخل قسمًا لا يرى روابط للأقسام الأخرى، ' +
      "وكلمة مرور قسم لا تفتح غيره. كلمة المرور لا تُحفظ نصًا ولا يمكن عرضها لاحقًا — احتفظ بها عندك.</p>" +
      '<div class="cards">';
    data.sections.forEach(function (s, i) {
      var n = photosIn(s.id).length;
      var link = siteBase() + encodeURIComponent(s.id);
      html +=
        '<div class="card" data-sid="' + esc(s.id) + '">' +
        '<div class="head"><h3>' + esc(s.title || "قسم بدون اسم") + '</h3><span class="muted small">' + ar(n) + " صورة</span></div>" +
        '<div class="linkbox">رابط القسم: <code>' + esc(link) + '</code><button class="icon-btn" type="button" data-copy="' + esc(link) + '">نسخ</button></div>' +
        '<div class="two">' +
        '<label class="field">اسم القسم<input data-s="title" value="' + esc(s.title) + '"></label>' +
        '<label class="field">صورة الغلاف في الرئيسية<select data-s="cover"><option value="">بدون صورة</option>' +
        photosIn(s.id).map(function (p, k) { return '<option value="' + esc(p.id) + '"' + (p.id === s.cover ? " selected" : "") + ">" + ar(k + 1) + " — " + esc(p.title || "بدون عنوان") + "</option>"; }).join("") +
        "</select></label></div>" +
        '<label class="field">السطر (يظهر تحت اسم القسم في الرئيسية وعلى غلاف القسم)<textarea data-s="description" rows="2">' + esc(s.description) + "</textarea></label>" +
        '<label class="field">وصف المشاركة (يظهر تحت اسم القسم عند إرسال الرابط في واتساب)<textarea data-s="shareDescription" rows="2" placeholder="' + esc(s.description || "") + '">' + esc(s.shareDescription || "") + "</textarea></label>" +
        '<div class="field photo-pick">صورة المشاركة في واتساب (تصميمك الجاهز، اختياري)' +
        '<div class="pick-row">' + (s.shareImage ? '<img alt="" src="' + esc(shareUploads[s.id] ? shareUploads[s.id].url : "../" + s.shareImage) + '">' : '<span class="muted small">بدون: تُصنع تلقائيًا من صورة الغلاف</span>') +
        '<label class="btn small" style="cursor:pointer;flex:none">' + (s.shareImage ? "تغيير" : "رفع تصميم") + '<input type="file" accept="image/*" hidden data-share-upload></label>' +
        (s.shareImage ? '<button class="icon-btn del" type="button" data-share-remove>إزالة</button>' : "") + "</div></div>" +
        '<div class="two">' +
        '<label class="check" style="align-self:end"><input type="checkbox" data-s="locked"' + (s.locked ? " checked" : "") + "> محمي بكلمة مرور</label>" +
        '<label class="field">كلمة مرور جديدة' + (s.passwordHash ? " (اتركها فارغة للإبقاء على الحالية)" : "") +
        '<input data-s="password" type="text" dir="ltr" autocomplete="off" placeholder="••••••"></label></div>' +
        '<p class="ok-note" data-pw-note></p>' +
        '<div class="head"><div class="move" style="display:flex;gap:6px">' +
        '<button class="icon-btn" type="button" data-smove="-1">↑ تقديم</button><button class="icon-btn" type="button" data-smove="1">↓ تأخير</button></div>' +
        '<button class="icon-btn del" type="button" data-sdelete>حذف القسم</button></div>' +
        "</div>";
      void i;
    });
    html += "</div>" +
      '<div class="card" style="max-width:860px;margin-top:26px"><h3>إضافة قسم جديد</h3>' +
      '<div class="two"><label class="field">اسم القسم<input data-new="title" placeholder="مثال: التصوير الجوي"></label>' +
      '<label class="field">اسم الرابط (حروف إنجليزية)<input data-new="id" dir="ltr" placeholder="drone"></label></div>' +
      '<label class="field">كلمة المرور<input data-new="password" dir="ltr" autocomplete="off"></label>' +
      '<div><button class="btn" type="button" data-add-section>إضافة القسم</button></div></div>';
    return html;
  }

  // كل ما يظهر في الموقع من نصوص وصور، مجمّعًا حسب الصفحة
  var CONTENT = [
    { title: "الرئيسية", items: [
      ["text", "homeTitle", "الاسم", "ثامر الحربي"],
      ["text", "portalsEyebrow", "المسمّى تحت الاسم", "مصوّر فوتوغرافي"],
      ["text", "portalGo", "كلمة الدخول تحت كل خيار", "ادخل"],
      ["text", "homeFootBook", "رابط أسفل الرئيسية", "للحجز والتواصل"],
      ["photo", "heroPhoto", "صورة المشاركة عند إرسال رابط الموقع (لا تظهر في الصفحة)"]
    ], hint: "أسماء الخيارات الثلاثة وسطورها وترتيبها من تبويب «الأقسام»." },
    { title: "القائمة العلوية والتذييل (كل الصفحات)", items: [
      ["text", "navWorks", "رابط «الأعمال»", "الأعمال"],
      ["text", "navBook", "رابط «للحجز»", "للحجز"],
      ["text", "themeLight", "زر الوضع الفاتح", "فاتح"],
      ["text", "themeDark", "زر الوضع الداكن", "داكن"],
      ["text", "loaderName", "الاسم في شاشة الافتتاح", "ثامر الحربي"],
      ["text", "footerCtaLead", "السطر الصغير قبل الدعوة الكبيرة", "لديك مناسبة قادمة؟"],
      ["text", "footerCtaTitle", "الدعوة الكبيرة (رابط للحجز)", "لنحكِ قصّتك"],
      ["text", "footerName", "الاسم بجانب ©", "ثامر الحربي"],
      ["text", "footerTagline", "عبارة التذييل", "يوم الفرح يستاهل توثيقه بكل احترافية"]
    ] },
    { title: "صفحات الأقسام", items: [
      ["text", "sectionIndexLabel", "كلمة «قسم» أعلى الغلاف", "قسم"],
      ["text", "scrollHint", "عبارة «مرّر للاستكشاف» على الغلاف", "مرّر للاستكشاف"]
    ] },
    { title: "شاشة كلمة المرور", items: [
      ["text", "gateEyebrow", "السطر الصغير أعلى الشاشة", "قسم خاص"],
      ["area", "gateText", "النص للزائر", "هذا القسم خاص بأصحابه. أدخل كلمة المرور التي وصلتك للدخول."],
      ["text", "gatePlaceholder", "داخل خانة كلمة المرور", "كلمة المرور"],
      ["text", "gateButton", "زر الدخول", "دخول"],
      ["text", "gateHome", "رابط الرجوع للرئيسية", "→ الرئيسية"],
      ["text", "gateEmpty", "رسالة عند ترك الخانة فارغة", "الرجاء إدخال كلمة المرور."],
      ["text", "gateWrong", "رسالة كلمة المرور الخاطئة", "كلمة المرور غير صحيحة، حاول مرة أخرى."],
      ["text", "siteGateEyebrow", "قفل الموقع كاملًا: السطر الصغير", "معرض خاص"],
      ["area", "siteGateText", "قفل الموقع كاملًا: النص", "هذا المعرض خاص. أدخل كلمة المرور التي وصلتك."]
    ] },
    { title: "صفحة للحجز والتواصل", items: [
      ["text", "contactEyebrow", "سطر صغير أعلى الصفحة", "للحجز والتواصل"],
      ["text", "contactTitle", "العنوان الكبير", "لنصنع صورًا تبقى"],
      ["area", "contactIntro", "النبذة", ""],
      ["text", "responseNote", "ملاحظة قصيرة تحت النبذة (مثل: أرد خلال يوم)", ""],
      ["text", "whatsappCta", "عنوان بطاقة واتساب", "واتساب"],
      ["text", "emailCta", "عنوان بطاقة البريد", "البريد الإلكتروني"],
      ["photo", "contactPhoto", "صورة المشاركة عند إرسال رابط صفحة التواصل (لا تظهر في الصفحة)"]
    ] },
    { title: "نموذج الحجز", items: [
      ["text", "bookTitle", "عنوان النموذج", "احجز موعدك"],
      ["area", "bookIntro", "سطر تحت العنوان", "اختر التفاصيل، ويصلني طلبك جاهزًا على واتساب."],
      ["text", "lblType", "عنوان خانة نوع التصوير", "نوع التصوير"],
      ["text", "phType", "داخل قائمة نوع التصوير", "اختر نوع التصوير"],
      ["text", "otherType", "الخيار الأخير في نوع التصوير (امسحه لإخفائه)", "أخرى"],
      ["text", "lblCity", "عنوان خانة المدينة", "المدينة"],
      ["text", "phCity", "داخل قائمة المدينة", "اختر المدينة"],
      ["area", "bookCities", "خيارات «المدينة» (افصل بينها بفاصلة ،)", "الرياض، جدة، الدمام، مكة المكرمة، المدينة المنورة، أخرى"],
      ["text", "lblDuration", "عنوان خانة المدة", "المدة"],
      ["text", "phDuration", "داخل قائمة المدة", "اختر المدة"],
      ["area", "bookDurations", "خيارات «المدة» (افصل بينها بفاصلة ،)", "ساعة، ساعتان، نصف يوم، يوم كامل، غير متأكد"],
      ["text", "lblDate", "عنوان خانة التاريخ", "التاريخ"],
      ["text", "lblName", "عنوان خانة الاسم", "الاسم"],
      ["text", "phName", "داخل خانة الاسم", "الاسم"],
      ["text", "lblNotes", "عنوان خانة التفاصيل", "تفاصيل إضافية"],
      ["text", "lblOptional", "كلمة «(اختياري)»", "(اختياري)"],
      ["text", "phNotes", "داخل خانة التفاصيل", "مثل: المكان، عدد الأشخاص، الوقت المفضّل"],
      ["text", "bookSubmit", "زر الإرسال", "أرسل طلب الحجز عبر واتساب"],
      ["text", "bookMailLink", "رابط الإرسال بالبريد", "أو أرسله بالبريد"],
      ["text", "bookMissing", "رسالة الحقول الناقصة", "فضلًا اختر:"],
      ["area", "waGreeting", "أول سطر في رسالة واتساب", "السلام عليكم ثامر، أرغب بحجز تصوير:"],
      ["text", "mailSubject", "عنوان رسالة البريد", "طلب حجز تصوير"]
    ] },
    { title: "عند المشاركة ومحركات البحث", items: [
      ["text", "siteTitle", "عنوان رابط الموقع", "ثامر الحربي — مصوّر فوتوغرافي"],
      ["area", "siteDescription", "وصف رابط الموقع (تحت العنوان في واتساب)", ""],
      ["text", "shareSuffix", "يُضاف بعد اسم القسم عند المشاركة (المناسبات - …)", "المصور ثامر الحربي"],
      ["text", "contactShareTitle", "عنوان رابط صفحة التواصل (قبل الإضافة)", "للحجز والتواصل"]
    ], hint: "وصف المشاركة لكل قسم وصورته من تبويب «الأقسام». يظهر التغيير عند المشاركة بعد «حفظ ونشر»." }
  ];
  var CONTACT_FIELDS = [
    ["email", "البريد الإلكتروني", "ltr"],
    ["whatsapp", "رقم واتساب (أرقام فقط مع رمز الدولة، مثل 966555387138)", "ltr"],
    ["whatsappDisplay", "طريقة عرض الرقم (مثل ‎+966 55 538 7138)", "ltr"],
    ["whatsappMessage", "الرسالة الجاهزة في واتساب"],
    ["city", "المدينة"]
  ];
  function photoById(id) { return data.photos.filter(function (p) { return p.id === id; })[0]; }
  function photoPicker(key, label) {
    var cur = data.settings[key], p = photoById(cur);
    return '<div class="field photo-pick">' + label +
      '<div class="pick-row"><img data-preview="' + key + '" alt="" src="' + esc(p ? thumbFor(p) : "") + '"' + (p ? "" : " hidden") + ">" +
      '<label class="btn small" style="cursor:pointer;flex:none">رفع صورة جديدة<input type="file" accept="image/*" hidden data-pick-upload="' + key + '"></label>' +
      '<select data-st="' + key + '">' +
      data.photos.map(function (q) {
        return '<option value="' + esc(q.id) + '"' + (q.id === cur ? " selected" : "") + ">" +
          esc((sectionById(q.section) || {}).title || "") + " — " + esc(q.title || "بدون عنوان") + "</option>";
      }).join("") + "</select></div></div>";
  }
  function viewTexts() {
    var html = '<p class="notice"><b>امسح أي نص لإخفائه من الموقع.</b> كل نص وكل صورة في الموقع من هنا. صور المعرض نفسها وعناوينها في تبويب «الصور»، وأسماء الأقسام وأغلفتها في «الأقسام».</p><div class="cards">';
    CONTENT.forEach(function (g) {
      html += '<div class="card"><h3>' + g.title + "</h3>";
      if (g.hint) html += '<p class="hint">' + g.hint + "</p>";
      g.items.forEach(function (f) {
        if (f[0] === "photo") { html += photoPicker(f[1], f[2]); return; }
        var v = Object.prototype.hasOwnProperty.call(data.texts, f[1]) ? (data.texts[f[1]] || "") : (f[3] || "");
        html += '<label class="field">' + f[2] + (f[0] === "area"
          ? '<textarea data-t="' + f[1] + '" rows="3">' + esc(v) + "</textarea>"
          : '<input data-t="' + f[1] + '" value="' + esc(v) + '">') + "</label>";
      });
      html += "</div>";
    });
    html += '<div class="card"><h3>بيانات التواصل</h3><p class="hint">اترك الحقل فارغًا لإخفائه من صفحة التواصل.</p>';
    CONTACT_FIELDS.forEach(function (f) {
      html += '<label class="field">' + f[1] + '<input data-c="' + f[0] + '" value="' + esc(data.contact[f[0]] || "") + '"' + (f[2] ? ' dir="ltr"' : "") + "></label>";
    });
    html += "</div></div>";
    return html;
  }

  var SIZES = [
    ["sizeCta", "الدعوة الكبيرة أسفل الصفحات (مناسبتك تستاهل…)"],
    ["sizeHero", "عنوان غلاف القسم (البورتريه…)"],
    ["sizeContact", "عنوان صفحة التواصل"],
    ["sizeHome", "الاسم في الرئيسية"],
    ["sizeChoices", "الخيارات الثلاثة في الرئيسية"]
  ];
  function viewSettings() {
    var st = data.settings;
    return '<div class="cards">' +
      '<div class="card"><h3>قفل الموقع كاملًا</h3>' +
      '<p class="hint">عند التفعيل يطلب الموقع كلمة مرور قبل عرض أي صفحة (بما فيها الرئيسية)، إضافة لكلمات مرور الأقسام.</p>' +
      '<label class="check"><input type="checkbox" data-st="passwordProtection"' + (st.passwordProtection ? " checked" : "") + "> تفعيل كلمة مرور للموقع كاملًا</label>" +
      '<label class="field">كلمة مرور جديدة للموقع (اتركها فارغة للإبقاء على الحالية)<input data-st="password" dir="ltr" autocomplete="off"></label>' +
      '<p class="ok-note" data-pw-note></p>' +
      '<label class="field">تذكّر الدخول<select data-st="rememberUnlock">' +
      '<option value="session"' + (st.rememberUnlock !== "device" ? " selected" : "") + ">حتى إغلاق المتصفح</option>" +
      '<option value="device"' + (st.rememberUnlock === "device" ? " selected" : "") + ">دائمًا على نفس الجهاز</option></select></label></div>" +
      '<div class="card"><h3>الشعار</h3>' +
      '<div class="logo-row"><span class="logo-mark logo-preview" aria-hidden="true"></span>' +
      '<label class="btn" style="cursor:pointer">رفع شعار جديد<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden data-logo-input></label></div>' +
      '<p class="hint">PNG بخلفية شفافة هو الأفضل. إن كانت الخلفية بيضاء تُزال تلقائيًا. يتلوّن الشعار تلقائيًا مع الوضع الفاتح والداكن، وتُحدَّث أيقونة المتصفح معه.</p>' +
      '<p class="ok-note" data-logo-note></p></div>' +
      '<div class="card"><h3>المظهر</h3>' +
      '<label class="field">خط الاسم الكبير (أعلى الموقع وصفحة التواصل)<select data-st="nameFont">' +
      [["sans", "ثمانية — Sans عريض"], ["sans-black", "ثمانية — Sans أسود ثقيل"], ["serif-text", "ثمانية — Serif Text"], ["serif-display", "ثمانية — Serif Display (خط الموقع)"]].map(function (o) {
        return '<option value="' + o[0] + '"' + ((st.nameFont || "sans") === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select></label>" +
      '<label class="check"><input type="checkbox" data-st="kashida"' + (st.kashida !== false ? " checked" : "") + "> الكشيدة في العناوين (ثامــر الحربــي)</label>" +
      '<label class="field">طول الكشيدة<select data-st="kashidaLength">' +
      [1, 2, 3, 4, 5].map(function (n) {
        return '<option value="' + n + '"' + ((+st.kashidaLength || 2) === n ? " selected" : "") + ">" + ar(n) + "</option>";
      }).join("") + "</select></label>" +
      '<label class="field">الوضع عند أول زيارة<select data-st="defaultTheme">' +
      [["dark", "داكن"], ["light", "فاتح"], ["system", "حسب جهاز الزائر"]].map(function (o) {
        return '<option value="' + o[0] + '"' + ((st.defaultTheme || "dark") === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select></label></div>" +
      '<div class="card"><h3>أحجام العناوين</h3><p class="hint">حرّك المؤشر للتصغير أو التكبير. ١٠٠٪ هو الحجم الأصلي.</p>' +
      SIZES.map(function (z) {
        var v = +st[z[0]] || 100;
        return '<label class="field size-field"><span>' + z[1] + ' <b data-size-val="' + z[0] + '">' + ar(v) + '٪</b></span>' +
          '<input type="range" min="40" max="150" step="5" value="' + v + '" data-st="' + z[0] + '"></label>';
      }).join("") + "</div>" +
      '<div class="card"><h3>تنبيه مهم عن الحماية</h3><p class="muted" style="margin:0">' +
      "كلمات المرور هنا «ردع» يمنع الزائر العادي، وليست حماية أمنية حقيقية: GitHub Pages يعرض كل الملفات علنًا، " +
      "ومن يعرف رابط صورة مباشر يستطيع فتحها. للخصوصية الحقيقية (مثل معارض العملاء) استخدم Cloudflare Access — الشرح في دليل الاستخدام.</p></div>" +
      "</div>";
  }

  /* ── الأحداث ───────────────────────────────────────────────────────────── */
  document.addEventListener("click", function (e) {
    var t = e.target;
    var tabBtn = t.closest("[data-tab]");
    if (tabBtn) { tab = tabBtn.getAttribute("data-tab"); render(); return; }
    if (t.closest("[data-save]")) { save(); return; }
    if (t.closest("[data-share-remove]")) {
      var rs = sectionById(t.closest("[data-sid]").getAttribute("data-sid"));
      delete rs.shareImage; delete rs.shareW; delete rs.shareH; delete shareUploads[rs.id];
      if (data.share) delete data.share[rs.id];   // تُصنع من الغلاف عند الحفظ
      changed(); render(); return;
    }
    if (t.closest("[data-logout]")) { logout(); return; }

    var card = t.closest(".pcard");
    if (card) {
      var id = card.getAttribute("data-id");
      var mv = t.closest("[data-move]");
      if (mv) {
        var list = visiblePhotos(), i = list.findIndex(function (p) { return p.id === id; });
        var other = list[i + Number(mv.getAttribute("data-move"))];
        if (other) movePhoto(id, other.id);
        return;
      }
      if (t.closest("[data-delete]")) {
        var p = data.photos.filter(function (x) { return x.id === id; })[0];
        if (!confirm("حذف الصورة «" + (p.title || "بدون عنوان") + "» من الموقع؟")) return;
        if (uploads[id]) delete uploads[id];
        else photoPaths(p).forEach(function (path) { deletes[path] = true; });
        data.photos = data.photos.filter(function (x) { return x.id !== id; });
        data.sections.forEach(function (s) { if (s.cover === id) s.cover = ""; });
        changed(); render(); toast("حُذفت الصورة — اضغط «حفظ ونشر» لتطبيق الحذف.");
        return;
      }
    }

    var sc = t.closest("[data-sid]");
    if (sc) {
      var sid = sc.getAttribute("data-sid"), idx = data.sections.findIndex(function (s) { return s.id === sid; });
      var sm = t.closest("[data-smove]");
      if (sm) {
        var j = idx + Number(sm.getAttribute("data-smove"));
        if (j < 0 || j >= data.sections.length) return;
        var it = data.sections.splice(idx, 1)[0]; data.sections.splice(j, 0, it);
        changed(); render(); return;
      }
      if (t.closest("[data-sdelete]")) {
        if (photosIn(sid).length) { toast("انقل صور هذا القسم أو احذفها أولًا.", true); return; }
        if (!confirm("حذف قسم «" + data.sections[idx].title + "»؟")) return;
        data.sections.splice(idx, 1); changed(); render(); return;
      }
    }
    var pc = t.closest("[data-portal-clear]");
    if (pc) { var sx = sectionById(pc.closest("[data-sid]").getAttribute("data-sid")); sx.portalImage = ""; changed(); render(); return; }
    var cp = t.closest("[data-copy]");
    if (cp) {
      (navigator.clipboard ? navigator.clipboard.writeText(cp.getAttribute("data-copy")) : Promise.reject())
        .then(function () { toast("نُسخ الرابط"); }, function () { toast("انسخ الرابط يدويًا", true); });
      return;
    }
    if (t.closest("[data-add-section]")) addSection();
  });

  document.addEventListener("input", function (e) {
    var t = e.target, card = t.closest(".pcard");
    if (card && t.matches("[data-f=title], [data-f=alt]")) {
      var p = data.photos.filter(function (x) { return x.id === card.getAttribute("data-id"); })[0];
      p[t.getAttribute("data-f")] = t.value; changed(); return;
    }
    var sc = t.closest("[data-sid]");
    if (sc && t.matches("[data-s=title], [data-s=description], [data-s=shareDescription]")) {
      sectionById(sc.getAttribute("data-sid"))[t.getAttribute("data-s")] = t.value;
      if (t.getAttribute("data-s") === "title") $("h3", sc).textContent = t.value || "قسم بدون اسم";
      changed(); return;
    }
    if (t.matches("[data-t]")) { data.texts[t.getAttribute("data-t")] = t.value; changed(); return; }
    if (t.matches("input[type=range][data-st]")) { var k = t.getAttribute("data-st"), lb = $('[data-size-val="' + k + '"]'); if (lb) lb.textContent = ar(+t.value) + "٪"; data.settings[k] = +t.value; changed(); return; }
    if (t.matches("[data-c]")) { data.contact[t.getAttribute("data-c")] = t.value.trim(); changed(); return; }
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.matches("[data-share-upload]") && t.files && t.files[0]) {
      var sid = t.closest("[data-sid]").getAttribute("data-sid"), f = t.files[0], im = new Image();
      im.onload = function () {
        var sc = Math.min(1, 1200 / im.naturalWidth, 1200 / im.naturalHeight);
        var w = Math.round(im.naturalWidth * sc), h = Math.round(im.naturalHeight * sc);
        var c = document.createElement("canvas"); c.width = w; c.height = h;
        var g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, w, h);
        c.toBlob(function (blob) {
          var sec = sectionById(sid);
          shareUploads[sid] = { blob: blob, url: URL.createObjectURL(blob) };
          sec.shareImage = "assets/share/" + sid + "-custom.jpg?v=" + Date.now().toString(36);
          sec.shareW = w; sec.shareH = h;
          changed(); render(); toast("أُضيفت صورة المشاركة. اضغط «حفظ ونشر».");
        }, "image/jpeg", 0.88);
      };
      im.src = URL.createObjectURL(f);
      return;
    }
    if (t.matches("[data-filter]")) { filter = t.value; render(); return; }
    if (t.matches("[data-upload-input]")) { handleFiles(t.files); t.value = ""; return; }
    if (t.matches("[data-pick-upload]")) {
      var pkey = t.getAttribute("data-pick-upload"), pf = t.files[0]; t.value = "";
      if (!pf) return;
      if (cfg.local) { toast("رفع الصور يحتاج الاتصال بـ GitHub.", true); return; }
      toast("جارٍ تجهيز الصورة…");
      processFile(pf, SITE_ONLY).then(function (np) {
        np.title = pkey === "heroPhoto" ? "صورة الواجهة" : "صورة صفحة التواصل";
        data.photos.push(np);
        data.settings[pkey] = np.id;
        changed(); render();
        toast("جاهزة ✓ — اضغط «حفظ ونشر» لتظهر على الموقع.");
      }, function () { toast("تعذّر قراءة الصورة. جرّب JPEG.", true); });
      return;
    }
    if (t.matches("[data-logo-input]")) { if (t.files[0]) handleLogo(t.files[0]); t.value = ""; return; }

    var card = t.closest(".pcard");
    if (card) {
      var p = data.photos.filter(function (x) { return x.id === card.getAttribute("data-id"); })[0], f = t.getAttribute("data-f");
      if (f === "home" || f === "feature") { p[f] = t.checked; changed(); return; }
      if (f === "section") {
        data.sections.forEach(function (s) { if (s.cover === p.id) s.cover = ""; });
        p.section = t.value; changed(); if (filter !== "all" && filter !== "home") render(); return;
      }
    }
    var sc = t.closest("[data-sid]");
    if (sc) {
      var s = sectionById(sc.getAttribute("data-sid")), k = t.getAttribute("data-s");
      if (k === "cover") { s.cover = t.value; changed(); return; }
      if (k === "effect") { s.effect = t.value; changed(); return; }
      if (t.matches("[data-portal-upload]")) {
        var f0 = t.files[0]; t.value = ""; if (!f0) return;
        if (cfg.local) { toast("رفع الصور يحتاج الاتصال بـ GitHub.", true); return; }
        toast("جارٍ تجهيز الصورة…");
        processFile(f0, SITE_ONLY).then(function (np) {
          np.title = "بوابة " + s.title; data.photos.push(np); s.portalImage = np.id;
          changed(); render(); toast("جاهزة ✓ — اضغط «حفظ ونشر».");
        }, function () { toast("تعذّر قراءة الصورة. جرّب JPEG.", true); });
        return;
      }
      if (k === "locked") {
        s.locked = t.checked;
        if (t.checked && !s.passwordHash) toast("اكتب كلمة مرور لهذا القسم.", true);
        changed(); return;
      }
      if (k === "password" && t.value) {
        var v = t.value;
        sha256(v).then(function (h) {
          s.passwordHash = h; s.locked = true; t.value = "";
          $("[data-s=locked]", sc).checked = true;
          $("[data-pw-note]", sc).textContent = "تم تعيين كلمة المرور الجديدة: " + v + " — احفظها عندك.";
          changed();
        });
      }
      return;
    }
    if (t.matches("[data-st]")) {
      var key = t.getAttribute("data-st");
      if (key === "passwordProtection") {
        if (t.checked && !data.settings.passwordHash) { toast("اكتب كلمة مرور للموقع أولًا.", true); t.checked = false; return; }
        data.settings.passwordProtection = t.checked;
      } else if (key === "password" && t.value) {
        var pv = t.value;
        sha256(pv).then(function (h) {
          data.settings.passwordHash = h; t.value = "";
          $("[data-pw-note]").textContent = "تم تعيين كلمة مرور الموقع الجديدة: " + pv + " — احفظها عندك.";
          changed();
        });
        return;
      } else if (t.type === "checkbox") data.settings[key] = t.checked;
      else if (key === "kashidaLength" || t.type === "range") data.settings[key] = +t.value;
      else {
        data.settings[key] = t.value;
        var pv = $('[data-preview="' + key + '"]');
        if (pv) { var ph = photoById(t.value); if (ph) { pv.src = thumbFor(ph); pv.hidden = false; } }
      }
      changed();
    }
  });

  // السحب والإفلات لترتيب الصور
  var dragId = null;
  document.addEventListener("dragstart", function (e) {
    var c = e.target.closest && e.target.closest(".pcard");
    if (!c) return;
    dragId = c.getAttribute("data-id"); c.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", dragId); } catch (err) {}
  });
  document.addEventListener("dragend", function () { dragId = null; $$(".pcard").forEach(function (c) { c.classList.remove("dragging", "drop-target"); }); });
  document.addEventListener("dragover", function (e) {
    var c = e.target.closest && e.target.closest(".pcard");
    var dz = e.target.closest && e.target.closest("[data-dropzone]");
    if (c && dragId) { e.preventDefault(); $$(".pcard.drop-target").forEach(function (x) { x.classList.remove("drop-target"); }); c.classList.add("drop-target"); }
    else if (dz && !dragId) { e.preventDefault(); dz.classList.add("drag"); }
  });
  document.addEventListener("dragleave", function (e) { var dz = e.target.closest && e.target.closest("[data-dropzone]"); if (dz) dz.classList.remove("drag"); });
  document.addEventListener("drop", function (e) {
    var c = e.target.closest && e.target.closest(".pcard");
    var dz = e.target.closest && e.target.closest("[data-dropzone]");
    if (c && dragId) { e.preventDefault(); movePhoto(dragId, c.getAttribute("data-id")); return; }
    if (dz && e.dataTransfer.files.length) { e.preventDefault(); dz.classList.remove("drag"); handleFiles(e.dataTransfer.files); }
  });

  function handleFiles(fileList) {
    if (cfg.local) { toast("رفع الصور يحتاج الاتصال بـ GitHub.", true); return; }
    var files = Array.prototype.filter.call(fileList, function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|tiff?)$/i.test(f.name); });
    if (!files.length) return;
    var sec = $("[data-upload-section]").value, prog = $("[data-upload-progress]");
    var added = [], failed = [], chain = Promise.resolve();
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        prog.textContent = "تجهيز الصورة " + ar(i + 1) + " من " + ar(files.length) + "…";
        return processFile(f, sec).then(function (p) { added.push(p); }, function () { failed.push(f.name); });
      });
    });
    chain.then(function () {
      // الصور الجديدة تُضاف في بداية القسم
      var firstIdx = data.photos.findIndex(function (p) { return p.section === sec; });
      if (firstIdx < 0) firstIdx = data.photos.length;
      Array.prototype.splice.apply(data.photos, [firstIdx, 0].concat(added));
      if (filter !== "all" && filter !== sec) filter = sec;
      changed(); render();
      var msg = "أُضيفت " + ar(added.length) + " صورة — اكتب عناوينها ثم اضغط «حفظ ونشر».";
      if (failed.length) msg += " تعذّر قراءة: " + failed.join("، ") + " (جرّب تصديرها JPEG).";
      toast(msg, failed.length > 0);
    });
  }

  /* ── الشعار: يُحوَّل لقالب شفاف + أيقونات المتصفح ───────────────────────── */
  function handleLogo(file) {
    if (cfg.local) { toast("رفع الشعار يحتاج الاتصال بـ GitHub.", true); return; }
    decode(file).then(function (bmp) {
      var W = bmp.width, H = bmp.height, k = Math.min(1, 1200 / Math.max(W, H));
      var c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(H * k);
      var x = c.getContext("2d"); x.drawImage(bmp, 0, 0, c.width, c.height);
      var img = x.getImageData(0, 0, c.width, c.height), d = img.data, transparent = false;
      for (var i = 3; i < d.length; i += 16) { if (d[i] < 240) { transparent = true; break; } }
      // بدون شفافية: الأجزاء الداكنة تصبح الشعار، والفاتحة تختفي
      var minX = c.width, minY = c.height, maxX = 0, maxY = 0;
      for (var y = 0; y < c.height; y++) for (var xx = 0; xx < c.width; xx++) {
        var o = (y * c.width + xx) * 4, a;
        if (transparent) a = d[o + 3];
        else { var lum = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; a = Math.max(0, Math.min(255, Math.round((235 - lum) * 255 / 200))); }
        d[o] = d[o + 1] = d[o + 2] = 0; d[o + 3] = a;
        if (a > 20) { if (xx < minX) minX = xx; if (xx > maxX) maxX = xx; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
      x.putImageData(img, 0, 0);
      if (maxX <= minX || maxY <= minY) throw new Error("empty");
      var cw = maxX - minX + 1, chh = maxY - minY + 1, s600 = Math.min(1, 600 / chh);
      var out = document.createElement("canvas"); out.width = Math.round(cw * s600); out.height = Math.round(chh * s600);
      var ox = out.getContext("2d"); ox.imageSmoothingQuality = "high";
      ox.drawImage(c, minX, minY, cw, chh, 0, 0, out.width, out.height);
      function icon(size) {
        var ic = document.createElement("canvas"); ic.width = ic.height = size;
        var g = ic.getContext("2d"); g.fillStyle = "#141413"; g.fillRect(0, 0, size, size);
        var sc = Math.min(size * 0.78 / out.width, size * 0.78 / out.height), w = out.width * sc, h = out.height * sc;
        var tmp = document.createElement("canvas"); tmp.width = out.width; tmp.height = out.height;
        var tg = tmp.getContext("2d"); tg.drawImage(out, 0, 0); tg.globalCompositeOperation = "source-in";
        tg.fillStyle = "#ece8e1"; tg.fillRect(0, 0, tmp.width, tmp.height);
        g.drawImage(tmp, (size - w) / 2, (size - h) / 2, w, h);
        return ic;
      }
      var png = function (cv) { return new Promise(function (r) { cv.toBlob(r, "image/png"); }); };
      return Promise.all([png(out), png(icon(48)), png(icon(180)), png(icon(512))]).then(function (b) {
        uploads.__logo = [
          { path: "assets/logo/logo-600.png", blob: b[0] },
          { path: "assets/logo/favicon-48.png", blob: b[1] },
          { path: "assets/logo/apple-touch-icon.png", blob: b[2] },
          { path: "assets/logo/icon-512.png", blob: b[3] }
        ];
        data.settings.logoRatio = out.width + " / " + out.height;
        data.settings.logoVersion = String(Date.now());
        var url = URL.createObjectURL(b[0]);
        document.documentElement.style.setProperty("--logo-url", 'url("' + url + '")');
        document.documentElement.style.setProperty("--logo-ratio", data.settings.logoRatio);
        var n = $("[data-logo-note]"); if (n) n.textContent = "جاهز ✓ — اضغط «حفظ ونشر» لتطبيقه على الموقع.";
        changed();
      });
    }).catch(function () { toast("تعذّر قراءة الشعار. جرّب ملف PNG أو JPG.", true); });
  }

  function addSection() {
    var title = $("[data-new=title]").value.trim();
    var id = $("[data-new=id]").value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    var pw = $("[data-new=password]").value;
    if (!title) { toast("اكتب اسم القسم.", true); return; }
    if (!id) { toast("اكتب اسم الرابط بحروف إنجليزية، مثل drone.", true); return; }
    if (sectionById(id)) { toast("يوجد قسم بنفس اسم الرابط.", true); return; }
    if (RESERVED.indexOf(id) > -1) { toast("هذا الاسم محجوز، اختر اسمًا آخر للرابط.", true); return; }
    (pw ? sha256(pw) : Promise.resolve("")).then(function (h) {
      data.sections.push({ id: id, title: title, description: "", cover: "", locked: !!h, passwordHash: h, effect: ["spotlight", "bokeh", "lines"][data.sections.length % 3], portalImage: "" });
      changed(); render();
      toast(pw ? "أُضيف القسم. كلمة مروره: " + pw + " — احفظها عندك." : "أُضيف القسم (بدون كلمة مرور).");
    });
  }

  /* ── الدخول والخروج ────────────────────────────────────────────────────── */
  function start(c, onOk, onFail) {
    cfg = c;
    var err = $("[data-connect-error]");
    err.textContent = "";
    var btn = $("[data-connect-form] button[type=submit]");
    btn.disabled = true; btn.textContent = "جارٍ الاتصال…";
    (cfg.local ? loadLocal() : loadFromGitHub()).then(function (d) {
      d.settings = d.settings || {}; d.texts = d.texts || {}; d.contact = d.contact || {};
      d.sections = d.sections || []; d.photos = d.photos || [];
      data = d; original = serialize();
      shortLinkOwners = {}; d.sections.forEach(function (s) { shortLinkOwners[s.id] = true; });
      $("[data-view-connect]").hidden = true;
      $("[data-view-app]").hidden = false;
      $("[data-repo-label]").textContent = cfg.local ? "وضع التجربة — لا يُحفظ شيء على الموقع" : cfg.owner + "/" + cfg.repo + " · " + cfg.branch;
      render();
      if (onOk) onOk();
    }).catch(function (e) {
      var msg = e.message || "تعذّر الاتصال.";
      try { sessionStorage.removeItem(CFG_KEY); } catch (x) {}
      $("[data-view-connect]").hidden = false; $("[data-view-app]").hidden = true;
      if (onFail) onFail(msg); else err.textContent = msg;
      cfg = null;
    }).then(function () { btn.disabled = false; btn.textContent = "اتصال"; });
  }

  /* ── قفل الرقم السري ──────────────────────────────────────────────────
     الرمز يُشفّر بـ AES-GCM بمفتاح مشتق من الرقم السري (PBKDF2) ويُحفظ في
     متصفح هذا الجهاز فقط. بعد فتح القفل تبقى الجلسة مفتوحة حتى إغلاق التبويب. */
  var LOCK_KEY = "ta-admin-lock";
  function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))); }
  function unb64(s) { return Uint8Array.from(atob(s), function (ch) { return ch.charCodeAt(0); }); }
  function pinKey(pin, salt) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function lockSave(c, pin) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    return pinKey(pin, salt).then(function (k) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(c.token));
    }).then(function (ct) {
      localStorage.setItem(LOCK_KEY, JSON.stringify({ owner: c.owner, repo: c.repo, branch: c.branch, salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
    });
  }
  function lockGet() { try { return JSON.parse(localStorage.getItem(LOCK_KEY) || "null"); } catch (e) { return null; } }
  function lockOpen(pin) {
    var L = lockGet();
    if (!L) return Promise.reject(new Error("لا يوجد قفل محفوظ."));
    return pinKey(pin, unb64(L.salt)).then(function (k) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(L.iv) }, k, unb64(L.ct));
    }).then(function (pt) {
      return { owner: L.owner, repo: L.repo, branch: L.branch, token: new TextDecoder().decode(pt) };
    }, function () { throw new Error("الرقم السري غير صحيح."); });
  }
  function showSetup() { $("[data-unlock]").hidden = true; $("[data-setup]").hidden = false; }
  function showUnlock() { $("[data-setup]").hidden = true; $("[data-unlock]").hidden = false; setTimeout(function () { $("[data-unlock-form]").pin.focus(); }, 50); }

  function logout() {
    if (isDirty() && !confirm("توجد تعديلات غير منشورة. الخروج بدون حفظ؟")) return;
    // الخروج يقفل اللوحة فقط؛ الدخول القادم بالرقم السري
    try { sessionStorage.removeItem(CFG_KEY); localStorage.removeItem(CFG_KEY); } catch (e) {}
    data = null; location.reload();
  }

  $("[data-connect-form]").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, err = $("[data-connect-error]");
    var c = { owner: f.owner.value.trim(), repo: f.repo.value.trim(), branch: f.branch.value.trim() || "main", token: f.token.value.trim() };
    var pin = f.pin.value.trim();
    if (pin.length < 4) { err.textContent = "الرقم السري لازم يكون ٤ أرقام أو أكثر."; return; }
    if (pin !== f.pin2.value.trim()) { err.textContent = "الرقمان غير متطابقين."; return; }
    try { sessionStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (x) {}
    start(c, function () {
      // يُحفظ القفل فقط بعد التأكد أن الرمز يعمل
      lockSave(c, pin).then(function () { toast("تم. من الآن تدخل من هذا الجهاز بالرقم السري فقط."); }, function () {});
    });
  });

  var fails = 0;
  $("[data-unlock-form]").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, err = $("[data-unlock-error]"), btn = f.querySelector("button");
    err.textContent = ""; btn.disabled = true; btn.textContent = "جارٍ الفتح…";
    var wait = fails >= 3 ? Math.min(30, (fails - 2) * 5) * 1000 : 0;
    setTimeout(function () {
      lockOpen(f.pin.value.trim()).then(function (c) {
        fails = 0;
        try { sessionStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (x) {}
        start(c, null, function (msg) { showUnlock(); err.textContent = msg; });
      }, function (x) {
        fails++; err.textContent = x.message; f.pin.value = ""; f.pin.focus();
      }).then(function () { btn.disabled = false; btn.textContent = "دخول"; });
    }, wait);
  });
  $("[data-forget]").addEventListener("click", function () {
    if (!confirm("سيُحذف الدخول المحفوظ من هذا الجهاز، وتحتاج رمز وصول جديدًا. متابعة؟")) return;
    try { localStorage.removeItem(LOCK_KEY); localStorage.removeItem(CFG_KEY); sessionStorage.removeItem(CFG_KEY); } catch (e) {}
    showSetup();
  });
  $("[data-local-mode]").addEventListener("click", function () { start({ local: true }); });

  // الدخول التلقائي: جلسة مفتوحة في هذا التبويب، أو دخول قديم محفوظ، وإلا الرقم السري
  try {
    var saved = JSON.parse(sessionStorage.getItem(CFG_KEY) || localStorage.getItem(CFG_KEY) || "null");
    if (saved && saved.token) start(saved, null, function (msg) {
      if (lockGet()) { showUnlock(); $("[data-unlock-error]").textContent = msg; }
      else { showSetup(); $("[data-connect-error]").textContent = msg; }
    });
    else if (lockGet()) showUnlock();
    else showSetup();
  } catch (e) { showSetup(); }
})();
