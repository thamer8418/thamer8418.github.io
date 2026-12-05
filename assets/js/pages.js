/* ==========================================================================
   pages.js — بناء محتوى كل صفحة من data/site.json
   الرئيسية (page-home) · القسم (page-section) · التواصل (page-contact)
   ========================================================================== */
(function () {
  "use strict";

  var body = document.body;
  var LOCK_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1"><rect x="2" y="5.5" width="8" height="5.5"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5"/></svg>';
  var M = window.Motion || { lift: function () {}, scan: function () {}, split: function () {}, observe: function (e) { e.classList.add("is-in"); }, marquee: function () {}, onStart: function (f) { f(); } };

  function $(sel) { return document.querySelector(sel); }
  function text(el, v) { if (el) el.textContent = v || ""; }
  function byId(data, id) { return data.photos.filter(function (p) { return p.id === id; })[0]; }

  // صورة الواجهة: تُحمَّل ثم تُرفع شاشة الافتتاح (أو بعد ٣ ثوانٍ كحد أقصى)
  function heroImage(photo, alt) {
    var img = $("[data-hero-img]"), hero = $("[data-hero]");
    return new Promise(function (resolve) {
      if (!img || !photo) { resolve(); return; }
      var s = Site.sources(photo);
      img.alt = alt || photo.alt || "";
      img.decoding = "async";
      var done = function () { img.classList.add("is-loaded"); resolve(); };
      img.onload = done; img.onerror = function () { resolve(); };
      if (s.srcset) { img.srcset = s.srcset; img.sizes = "100vw"; }
      img.src = s.src;
      if (img.complete && img.naturalWidth) done();
      setTimeout(resolve, 3000);
      M.onStart(function () { if (hero) hero.classList.add("is-in"); });
    });
  }

  // شاشة الافتتاح تُرفع بمجرد وصول البيانات وصورة الواجهة (قبل أي كلمة مرور)
  Site.loaded.then(function (data) {
    var hp = null;
    if (body.classList.contains("page-home")) {
      hp = null;   // الرئيسية بلا صور: مشاهد ضوئية فقط
    } else if (body.classList.contains("page-section")) {
      var s = currentSection(data);
      hp = s && (byId(data, s.cover) || data.photos.filter(function (p) { return p.section === s.id; })[0]);
    }
    return heroImage(hp);
  }).then(function () { M.lift(); }, function () { M.lift(); });

  Site.ready.then(function (data) {
    try {
      if (body.classList.contains("page-home")) home(data);
      else if (body.classList.contains("page-section")) section(data);
      else if (body.classList.contains("page-contact")) contact(data);
    } catch (e) {
      // أمان: لو تعطّل جزء من الصفحة، لا تبقى الصفحة سوداء
      if (window.console) console.error(e);
      Site.show(); M.lift();
      document.querySelectorAll("[data-reveal]").forEach(function (el) { el.classList.add("is-in"); });
    }
  });

  /* ── الرئيسية ─────────────────────────────────────────────────────────── */
  function home(data) {
    // حلقة النص حول الشعار
    // ميلان الشعار مع حركة المؤشر (الكمبيوتر فقط)
    var tilt = $(".seal-tilt");
    if (tilt && matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      addEventListener("mousemove", function (e) {
        var x = e.clientX / innerWidth - 0.5, y = e.clientY / innerHeight - 0.5;
        tilt.style.transform = "rotateY(" + (x * 18).toFixed(2) + "deg) rotateX(" + (-y * 14).toFixed(2) + "deg)";
      }, { passive: true });
      document.addEventListener("mouseleave", function () { tilt.style.transform = ""; });
    }
    // الخيارات الثلاثة (من الأقسام)
    var list = $("[data-choices]");
    data.sections.forEach(function (s, i) {
      var li = document.createElement("li");
      li.setAttribute("data-in", ""); li.style.setProperty("--in", (0.55 + i * 0.12) + "s");
      li.innerHTML = '<a class="choice"><span class="choice-num"></span><span class="choice-title"></span><span class="choice-line"></span><span class="choice-go"><span></span> <span aria-hidden="true">←</span></span></a>';
      var a = li.querySelector("a");
      a.href = encodeURIComponent(s.id) + "/";
      a.setAttribute("data-cursor", Site.t("portalGo", "ادخل"));
      text(a.querySelector(".choice-num"), Site.pad(i + 1));
      var t = a.querySelector(".choice-title"); t.textContent = Site.kashida(s.title); t.setAttribute("aria-label", s.title);
      text(a.querySelector(".choice-line"), s.description);
      text(a.querySelector(".choice-go span"), Site.t("portalGo", "ادخل"));
      list.appendChild(li);
    });
    Site.show();
    var home = $("[data-home]");
    M.onStart(function () { home.classList.add("is-in"); });
  }

  /* ── صفحة القسم ───────────────────────────────────────────────────────── */
  function currentSection(data) {
    // الرابط المختصر: موقعك/weddings  ←  أو الرابط الكامل: section.html?id=weddings
    var id = new URLSearchParams(location.search).get("id") ||
      decodeURIComponent(location.pathname.replace(/\/index\.html$/, "").replace(/\/+$/, "").split("/").pop());
    return data.sections.filter(function (x) { return x.id === id; })[0];
  }

  function section(data) {
    var s = currentSection(data);
    if (!s) {
      document.documentElement.classList.remove("has-hero");
      $("main").innerHTML = '<p class="empty-note" style="padding-top:30vh">هذا القسم غير موجود. <a href="index.html" style="text-decoration:underline">العودة للرئيسية</a></p>';
      Site.show(); return;
    }
    var sfx = Site.t("shareSuffix", "المصور ثامر الحربي"); document.title = sfx ? s.title + " - " + sfx : s.title;
    var gate = s.locked
      ? Site.requirePassword({
          key: "ta-unlock-sec-" + s.id, hash: s.passwordHash, remember: data.settings.rememberUnlock,
          eyebrow: Site.t("gateEyebrow", "قسم خاص"), title: s.title, homeLink: true,
          text: Site.t("gateText", "هذا القسم خاص بأصحابه. أدخل كلمة المرور التي وصلتك للدخول.")
        })
      : Promise.resolve();

    gate.then(function () {
      var photos = data.photos.filter(function (p) { return p.section === s.id; });
      text($("[data-section-title]"), s.title);
      Site.applyKashida($("[data-section-title]"));
      text($("[data-section-desc]"), s.description);
      text($("[data-section-count]"), Site.photoWord(photos.length));
      M.split($("[data-section-title]"), 150);
      Site.show();
      Gallery.mount($("[data-gallery]"), photos);
      M.scan();
    });
  }

  /* ── التواصل ─────────────────────────────────────────────────────────── */
  var ICON = {
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z"/></svg>',
    email: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="m3.5 6 8.5 7 8.5-7"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r=".9" fill="currentColor" stroke="none"/></svg>'
  };
  function contact(data) {
    var C = data.contact, T = data.texts;
    var wa = C.whatsapp ? "https://wa.me/" + String(C.whatsapp).replace(/\D/g, "") + (C.whatsappMessage ? "?text=" + encodeURIComponent(C.whatsappMessage) : "") : "";
    var waShow = C.whatsappDisplay || (C.whatsapp ? "+" + String(C.whatsapp).replace(/\D/g, "") : "");

    function list(v, def) { return String(v || def).split(/[،,\n]/).map(function (x) { return x.trim(); }).filter(Boolean); }
    function fill(sel, items, ph) {
      sel.innerHTML = '<option value="" disabled selected></option>';
      text(sel.options[0], ph);
      items.forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v; sel.appendChild(o); });
    }

    // سطر المعلومات
    var meta = $("[data-meta]");
    [C.city, T.responseNote].forEach(function (v) { if (v) { var sp = document.createElement("span"); sp.textContent = v; meta.appendChild(sp); } });

    // نموذج الحجز بالقوائم المنسدلة
    var form = $("[data-book]");
    fill(form.type, data.sections.map(function (x) { return x.title; }).concat(Site.t("otherType", "أخرى") ? [Site.t("otherType", "أخرى")] : []), Site.t("phType", "اختر نوع التصوير"));
    fill(form.city, list(Site.t("bookCities", "الرياض، جدة، الدمام، مكة المكرمة، المدينة المنورة، أخرى"), ""), Site.t("phCity", "اختر المدينة"));
    fill(form.duration, list(Site.t("bookDurations", "ساعة، ساعتان، نصف يوم، يوم كامل، غير متأكد"), ""), Site.t("phDuration", "اختر المدة"));
    // اختيار نوع التصوير تلقائيًا إن جاء الزائر من قسم (?type=events)
    var pre = new URLSearchParams(location.search).get("type");
    var preSec = data.sections.filter(function (x) { return x.id === pre; })[0];
    if (preSec) form.type.value = preSec.title;
    form.date.min = new Date().toISOString().slice(0, 10);
    text($("[data-book-wa]"), "");
    $("[data-book-wa]").innerHTML = ICON.whatsapp + "<span></span>";
    text($("[data-book-wa] span"), Site.t("bookSubmit", "أرسل طلب الحجز عبر واتساب"));
    if (!wa) $("[data-book-wa]").hidden = true;

    function message() {
      var f = form, L = function (k, d) { return Site.t(k, d); };
      var lines = [L("waGreeting", "السلام عليكم ثامر، أرغب بحجز تصوير:"), "",
        "• " + L("lblType", "نوع التصوير") + ": " + f.type.value,
        "• " + L("lblCity", "المدينة") + ": " + f.city.value,
        "• " + L("lblDuration", "المدة") + ": " + f.duration.value];
      if (f.date.value) lines.push("• " + L("lblDate", "التاريخ") + ": " + f.date.value);
      lines.push("• " + L("lblName", "الاسم") + ": " + f.name.value.trim());
      if (f.notes.value.trim()) lines.push("", f.notes.value.trim());
      return lines.join("\n");
    }
    function valid() {
      var err = $("[data-book-error]"), miss = [];
      if (!form.type.value) miss.push(Site.t("lblType", "نوع التصوير"));
      if (!form.city.value) miss.push(Site.t("lblCity", "المدينة"));
      if (!form.duration.value) miss.push(Site.t("lblDuration", "المدة"));
      if (!form.name.value.trim()) miss.push(Site.t("lblName", "الاسم"));
      form.querySelectorAll(".cx-field").forEach(function (l) { l.classList.remove("is-missing"); });
      miss.forEach(function (m) {
        form.querySelectorAll(".cx-field > span").forEach(function (sp) { if (sp.textContent.indexOf(m) === 0) sp.parentNode.classList.add("is-missing"); });
      });
      err.textContent = miss.length ? Site.t("bookMissing", "فضلًا اختر:") + " " + miss.join("، ") : "";
      return !miss.length;
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!valid()) return;
      window.open("https://wa.me/" + String(C.whatsapp).replace(/\D/g, "") + "?text=" + encodeURIComponent(message()), "_blank", "noopener");
    });
    var mail = $("[data-book-mail]");
    if (!C.email) mail.hidden = true;
    mail.addEventListener("click", function (e) {
      e.preventDefault();
      if (!valid()) return;
      location.href = "mailto:" + C.email + "?subject=" + encodeURIComponent(Site.t("mailSubject", "طلب حجز تصوير") + " — " + form.type.value) + "&body=" + encodeURIComponent(message());
    });
    form.addEventListener("change", function () { if ($("[data-book-error]").textContent) valid(); });

    // تواصل مباشر: واتساب والبريد فقط
    var cards = $("[data-cards]");
    [
      { k: "whatsapp", lbl: Site.t("whatsappCta", "واتساب"), href: wa, val: waShow, ext: true },
      { k: "email", lbl: Site.t("emailCta", "البريد الإلكتروني"), href: C.email ? "mailto:" + C.email : "", val: C.email }
    ].forEach(function (c) {
      if (!c.href) return;
      var el = document.createElement("a");
      el.className = "cx-card"; el.href = c.href;
      if (c.ext) { el.target = "_blank"; el.rel = "noopener"; }
      el.innerHTML = '<span class="ic">' + ICON[c.k] + '</span><div><span class="lbl"></span><span class="val"><bdi dir="ltr"></bdi></span></div><span class="go" aria-hidden="true">↖</span>';
      text(el.querySelector(".lbl"), c.lbl);
      el.querySelector(".val bdi").textContent = c.val;
      cards.appendChild(el);
    });

    Site.show();
    M.scan();
    M.lift();
  }
})();
