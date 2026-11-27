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
    if (body.classList.contains("page-home")) home(data);
    else if (body.classList.contains("page-section")) section(data);
    else if (body.classList.contains("page-contact")) contact(data);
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
      a.setAttribute("data-cursor", data.texts.portalGo || "ادخل");
      text(a.querySelector(".choice-num"), Site.pad(i + 1));
      var t = a.querySelector(".choice-title"); t.textContent = Site.kashida(s.title); t.setAttribute("aria-label", s.title);
      text(a.querySelector(".choice-line"), s.description);
      text(a.querySelector(".choice-go span"), data.texts.portalGo || "ادخل");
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
    document.title = s.title + " — " + (data.texts.homeTitle || "ثامر الحربي");
    var gate = s.locked
      ? Site.requirePassword({
          key: "ta-unlock-sec-" + s.id, hash: s.passwordHash, remember: data.settings.rememberUnlock,
          eyebrow: "قسم خاص", title: s.title, homeLink: true,
          text: data.texts.gateText || "هذا القسم خاص بأصحابه. أدخل كلمة المرور التي وصلتك للدخول."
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
    var ig = C.instagram ? String(C.instagram).replace(/^@/, "") : "";

    // الأزرار الرئيسية
    var acts = $("[data-actions]");
    if (wa) acts.insertAdjacentHTML("beforeend", '<a class="cx-btn" target="_blank" rel="noopener">' + ICON.whatsapp + "<span></span></a>");
    if (C.email) acts.insertAdjacentHTML("beforeend", '<a class="cx-btn ghost">' + ICON.email + "<span></span></a>");
    var btns = acts.querySelectorAll("a"), bi = 0;
    if (wa) { btns[bi].href = wa; text(btns[bi].querySelector("span"), T.whatsappCta || "راسلني على واتساب"); bi++; }
    if (C.email) { btns[bi].href = "mailto:" + C.email; text(btns[bi].querySelector("span"), T.emailCta || "أرسل بريدًا"); }

    // سطر المعلومات
    var meta = $("[data-meta]");
    [C.city, T.responseNote].forEach(function (v) { if (v) { var sp = document.createElement("span"); sp.textContent = v; meta.appendChild(sp); } });

    // البطاقات
    var cards = $("[data-cards]");
    [
      { k: "whatsapp", lbl: "واتساب", href: wa, val: waShow, ext: true },
      { k: "email", lbl: "البريد الإلكتروني", href: C.email ? "mailto:" + C.email : "", val: C.email },
      { k: "instagram", lbl: "إنستقرام", href: ig ? "https://www.instagram.com/" + ig + "/" : "", val: ig ? "@" + ig : "", ext: true }
    ].forEach(function (c) {
      var el = document.createElement(c.href ? "a" : "div");
      el.className = "cx-card" + (c.href ? "" : " is-empty");
      if (c.href) { el.href = c.href; if (c.ext) { el.target = "_blank"; el.rel = "noopener"; } }
      el.innerHTML = '<span class="ic">' + ICON[c.k] + '</span><div><span class="lbl"></span><span class="val"><bdi dir="ltr"></bdi></span></div>' + (c.href ? '<span class="go" aria-hidden="true">↖</span>' : "");
      text(el.querySelector(".lbl"), c.lbl);
      el.querySelector(".val bdi").textContent = c.val || "يُضاف قريبًا";
      cards.appendChild(el);
    });

    // خطوات الحجز
    var steps = $("[data-steps]");
    [1, 2, 3, 4].forEach(function (n) {
      if (!T["step" + n]) return;
      var li = document.createElement("li");
      li.setAttribute("data-reveal", ""); li.style.setProperty("--rd", (n - 1) * 120 + "ms");
      li.innerHTML = '<span class="n"></span><h3></h3><p></p>';
      text(li.querySelector(".n"), Site.pad(n));
      text(li.querySelector("h3"), T["step" + n]);
      text(li.querySelector("p"), T["step" + n + "Text"]);
      steps.appendChild(li);
    });

    // مجالات التصوير (روابط للأقسام)
    var worlds = $("[data-worlds]");
    data.sections.forEach(function (s, i) {
      var li = document.createElement("li");
      li.setAttribute("data-reveal", ""); li.style.setProperty("--rd", i * 110 + "ms");
      li.innerHTML = '<a><span class="n"></span><span class="t"></span><span class="d"></span><span class="a" aria-hidden="true">←</span></a>';
      var a = li.querySelector("a"); a.href = encodeURIComponent(s.id) + "/";
      text(a.querySelector(".n"), Site.pad(i + 1));
      text(a.querySelector(".t"), Site.kashida(s.title)); a.querySelector(".t").setAttribute("aria-label", s.title);
      text(a.querySelector(".d"), s.description);
      worlds.appendChild(li);
    });

    Site.show();
    M.scan();
    M.lift();
  }
})();
