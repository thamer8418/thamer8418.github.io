/* ==========================================================================
   portals.js — الرئيسية: ثلاث بوابات من الضوء
   كل بوابة مشهد ضوئي حيّ مرسوم بالكود (بدون صور):
     spotlight  ضوء استوديو ناعم يتبع المؤشر وغبار يسبح فيه   (البورتريه)
     bokeh      دوائر ضوء ذهبية كثريات القاعات                (المناسبات)
     lines      خطوط معمارية بمنظور وعمق مع ضوء يعبرها         (التجاري)
   ويمكن وضع صورة خلف أي بوابة من لوحة التحكم (الأقسام ← صورة البوابة).
   ========================================================================== */
(function () {
  "use strict";

  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* ── المشاهد الضوئية ──────────────────────────────────────────────────── */
  function Scene(canvas, kind) {
    this.c = canvas; this.x = canvas.getContext("2d"); this.kind = kind;
    this.I = 0.45; this.target = 0.45;                // شدة الضوء (تزيد عند المرور)
    this.p = { x: 0.5, y: 0.4, on: false }; this.lp = { x: 0.5, y: 0.4 };
    this.resize();
  }
  Scene.prototype.resize = function () {
    var r = this.c.getBoundingClientRect();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.c.width = Math.round(this.w * DPR); this.c.height = Math.round(this.h * DPR);
    this.x.setTransform(DPR, 0, 0, DPR, 0, 0);
    this.seed();
  };
  Scene.prototype.seed = function () {
    var w = this.w, h = this.h, i;
    this.parts = [];
    if (this.kind === "spotlight") {
      for (i = 0; i < 90; i++) this.parts.push({ x: rnd(0, w), y: rnd(0, h), r: rnd(.5, 1.8), vx: rnd(-.08, .08), vy: rnd(-.15, -.02), a: rnd(.2, 1) });
    } else if (this.kind === "bokeh") {
      for (i = 0; i < 42; i++) this.parts.push(this.bubble(true));
    } else if (this.kind === "lines") {
      for (i = 0; i < 14; i++) this.parts.push({ z: rnd(0, 1), side: Math.random() < .5 ? -1 : 1, yy: rnd(-.6, .6), ww: rnd(.04, .12), hh: rnd(.05, .16), a: rnd(.3, 1) });
    }
  };
  Scene.prototype.bubble = function (anyY) {
    var s = Math.min(this.w, this.h);
    var hue = Math.random() < .78 ? rnd(32, 46) : rnd(8, 20);
    return { x: rnd(0, this.w), y: anyY ? rnd(0, this.h) : this.h + 80, r: rnd(.012, .085) * s + 4,
      vy: rnd(.08, .32), sway: rnd(.2, 1.2), ph: rnd(0, 6.28), hue: hue, l: rnd(55, 72), a: rnd(.12, .5) };
  };
  Scene.prototype.frame = function (t) {
    this.I += (this.target - this.I) * 0.05;
    var tx = this.p.on ? this.p.x : 0.5 + 0.16 * Math.sin(t * 0.00021), ty = this.p.on ? this.p.y : 0.4 + 0.1 * Math.cos(t * 0.00029);
    this.lp.x += (tx - this.lp.x) * 0.045; this.lp.y += (ty - this.lp.y) * 0.045;
    this[this.kind](t);
  };

  Scene.prototype.spotlight = function (t) {
    var x = this.x, w = this.w, h = this.h, I = this.I;
    x.globalCompositeOperation = "source-over";
    x.fillStyle = "#0c0b0a"; x.fillRect(0, 0, w, h);
    var lx = this.lp.x * w, ly = this.lp.y * h, R = Math.max(w, h) * (0.55 + 0.25 * I);
    // الضوء الرئيسي (Key light)
    var g = x.createRadialGradient(lx, ly, 0, lx, ly, R);
    g.addColorStop(0, "rgba(255,238,214," + (0.16 + 0.24 * I) + ")");
    g.addColorStop(0.35, "rgba(214,180,140," + (0.07 + 0.1 * I) + ")");
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    // ضوء حافة خافت من الجهة المقابلة
    var g2 = x.createRadialGradient(w - lx * .6, h * .9, 0, w - lx * .6, h * .9, R * .7);
    g2.addColorStop(0, "rgba(120,140,170," + (0.04 + 0.05 * I) + ")"); g2.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g2; x.fillRect(0, 0, w, h);
    // غبار يسبح في الضوء
    x.globalCompositeOperation = "lighter";
    for (var i = 0; i < this.parts.length; i++) {
      var p = this.parts[i];
      p.x += p.vx + Math.sin(t * 0.0006 + i) * 0.05; p.y += p.vy;
      if (p.y < -5) { p.y = h + 5; p.x = rnd(0, w); }
      if (p.x < -5) p.x = w + 5; if (p.x > w + 5) p.x = -5;
      var d = Math.hypot(p.x - lx, p.y - ly) / R, lit = Math.max(0, 1 - d);
      var al = p.a * lit * (0.35 + 0.65 * I);
      if (al < 0.02) continue;
      x.fillStyle = "rgba(255,240,220," + al.toFixed(3) + ")";
      x.beginPath(); x.arc(p.x, p.y, p.r, 0, 6.283); x.fill();
    }
  };

  Scene.prototype.bokeh = function (t) {
    var x = this.x, w = this.w, h = this.h, I = this.I;
    x.globalCompositeOperation = "source-over";
    var bg = x.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#0b0806"); bg.addColorStop(1, "#1a110a");
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    var glow = x.createRadialGradient(this.lp.x * w, h * 1.05, 0, this.lp.x * w, h * 1.05, h * .9);
    glow.addColorStop(0, "rgba(196,140,70," + (0.12 + 0.12 * I) + ")"); glow.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = glow; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = "lighter";
    var speed = 0.5 + I;
    for (var i = 0; i < this.parts.length; i++) {
      var b = this.parts[i];
      b.y -= b.vy * speed; b.ph += 0.006;
      var bx = b.x + Math.sin(b.ph) * 14 * b.sway + (this.lp.x - .5) * b.r * 0.6;
      if (b.y < -b.r * 2) { this.parts[i] = this.bubble(false); continue; }
      var tw = 0.75 + 0.25 * Math.sin(t * 0.002 + i * 1.7);
      var al = b.a * tw * (0.45 + 0.55 * I);
      var g = x.createRadialGradient(bx, b.y, 0, bx, b.y, b.r);
      g.addColorStop(0, "hsla(" + b.hue + ",80%," + b.l + "%," + (al * 0.55).toFixed(3) + ")");
      g.addColorStop(0.72, "hsla(" + b.hue + ",85%," + b.l + "%," + (al * 0.4).toFixed(3) + ")");
      g.addColorStop(0.9, "hsla(" + b.hue + ",90%," + (b.l + 10) + "%," + (al * 0.65).toFixed(3) + ")");
      g.addColorStop(1, "hsla(" + b.hue + ",90%," + b.l + "%,0)");
      x.fillStyle = g; x.beginPath(); x.arc(bx, b.y, b.r, 0, 6.283); x.fill();
    }
  };

  Scene.prototype.lines = function (t) {
    var x = this.x, w = this.w, h = this.h, I = this.I;
    x.globalCompositeOperation = "source-over";
    x.fillStyle = "#090b0d"; x.fillRect(0, 0, w, h);
    var vx = w * (0.5 + (this.lp.x - .5) * 0.25), vy = h * (0.44 + (this.lp.y - .4) * 0.2);
    var a = 0.07 + 0.1 * I, i;
    x.lineWidth = 1;
    x.strokeStyle = "rgba(190,205,222," + a + ")";
    // خطوط تتجه لنقطة التلاشي (أرضية وسقف وجدران)
    x.beginPath();
    for (i = -10; i <= 10; i++) {
      var ex = w / 2 + i * w * 0.16;
      x.moveTo(vx, vy); x.lineTo(ex, h); x.moveTo(vx, vy); x.lineTo(ex, 0);
    }
    for (i = -4; i <= 4; i++) { var ey = h / 2 + i * h * 0.18; x.moveTo(vx, vy); x.lineTo(0, ey); x.moveTo(vx, vy); x.lineTo(w, ey); }
    x.stroke();
    // إطارات تقترب ببطء (إحساس بالتقدّم داخل مبنى)
    var flow = (t * 0.00004 * (0.6 + I)) % 1;
    for (i = 0; i < 9; i++) {
      var z = (i / 9 + flow) % 1, s = Math.pow(z, 2.2);
      var fw = w * 1.4 * s, fh = h * 1.4 * s, fx = vx - fw / 2 * (vx / (w / 2)), fy = vy - fh / 2 * (vy / (h / 2));
      x.strokeStyle = "rgba(200,214,230," + (a * 1.6 * Math.sin(z * Math.PI)).toFixed(3) + ")";
      x.strokeRect(fx, fy, fw, fh);
    }
    // نوافذ مضيئة على الجدران
    x.globalCompositeOperation = "lighter";
    for (i = 0; i < this.parts.length; i++) {
      var p = this.parts[i];
      p.z += 0.0009 * (0.6 + I); if (p.z > 1) { p.z = 0; p.yy = rnd(-.6, .6); }
      var ss = Math.pow(p.z, 2), px = vx + p.side * w * 0.9 * ss, py = vy + p.yy * h * ss;
      var pw = p.ww * w * ss * 1.4, ph = p.hh * h * ss * 1.4;
      var al = p.a * Math.sin(p.z * Math.PI) * (0.2 + 0.5 * I);
      x.fillStyle = "rgba(255,226,180," + (al * 0.35).toFixed(3) + ")";
      x.fillRect(px - pw / 2, py - ph / 2, pw, ph);
    }
    // ضوء يمسح المشهد
    var sx = ((t * 0.00012) % 1.6 - 0.3) * w;
    var sw = x.createLinearGradient(sx - w * .25, 0, sx + w * .25, 0);
    sw.addColorStop(0, "rgba(255,255,255,0)"); sw.addColorStop(.5, "rgba(210,225,240," + (0.05 + 0.06 * I) + ")"); sw.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = sw; x.fillRect(0, 0, w, h);
  };

  /* ── فتحة العدسة (SVG) ─────────────────────────────────────────────────── */
  function apertureSVG() {
    var blades = "", n = 8;
    for (var i = 0; i < n; i++) {
      var ang = i * 360 / n;
      blades += '<path transform="rotate(' + ang + ' 500 500)" d="M 500 500 L 1300 380 L 1300 1300 L 380 1300 Z" />';
    }
    return '<svg viewBox="0 0 1000 1000" aria-hidden="true">' + blades + "</svg>";
  }

  /* ── بناء البوابات ─────────────────────────────────────────────────────── */
  function build(data, opts) {
    var world = document.querySelector("[data-world]");
    var wrap = world && world.querySelector("[data-portals]");
    if (!wrap) return;
    var scenes = [];
    var ap = world.querySelector(".aperture"); if (ap) ap.innerHTML = apertureSVG();

    data.sections.forEach(function (s, i) {
      var a = document.createElement("a");
      a.className = "portal";
      a.href = encodeURIComponent(s.id) + "/";
      a.setAttribute("data-cursor", data.texts.portalGo || "ادخل");
      a.style.setProperty("--pd", (0.9 + i * 0.14) + "s");
      a.innerHTML =
        '<div class="portal-img"></div><canvas aria-hidden="true"></canvas><div class="portal-shade"></div>' +
        '<div class="portal-body"><span class="portal-num"></span><h2 class="portal-title"></h2>' +
        '<p class="portal-line"></p><span class="portal-go"><span></span> <span aria-hidden="true">←</span></span></div>';
      a.querySelector(".portal-num").textContent = Site.pad(i + 1);
      var h2 = a.querySelector(".portal-title");
      h2.textContent = Site.kashida(s.title); h2.setAttribute("aria-label", s.title);
      a.querySelector(".portal-line").textContent = s.description || "";
      a.querySelector(".portal-go span").textContent = data.texts.portalGo || "ادخل";

      var img = s.portalImage && data.photos.filter(function (p) { return p.id === s.portalImage; })[0];
      if (img) {
        var src = Site.sources(img), el = document.createElement("img");
        el.alt = ""; el.decoding = "async";
        if (src.srcset) { el.srcset = src.srcset; el.sizes = "60vw"; }
        el.src = src.src; el.onload = function () { el.classList.add("is-loaded"); };
        a.querySelector(".portal-img").appendChild(el);
        a.classList.add("has-img");
      }
      wrap.appendChild(a);

      var effect = s.effect || ["spotlight", "bokeh", "lines"][i % 3];
      var canvas = a.querySelector("canvas");
      if (effect === "none") { canvas.remove(); return; }
      var sc = new Scene(canvas, effect);
      scenes.push(sc);

      a.addEventListener("pointerenter", function () { sc.target = 1; });
      a.addEventListener("pointerleave", function () { sc.target = 0.45; sc.p.on = false; });
      a.addEventListener("focus", function () { sc.target = 1; });
      a.addEventListener("blur", function () { sc.target = 0.45; });
      a.addEventListener("pointermove", function (e) {
        var r = a.getBoundingClientRect();
        sc.p.x = (e.clientX - r.left) / r.width; sc.p.y = (e.clientY - r.top) / r.height; sc.p.on = e.pointerType === "mouse";
      });
    });

    // الدخول: البوابة المختارة تملأ الشاشة ثم تنتقل الصفحة
    wrap.addEventListener("click", function (e) {
      var a = e.target.closest(".portal");
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      wrap.classList.add("is-entering"); a.classList.add("is-chosen");
      scenes.forEach(function (s) { s.target = 1; });
      world.classList.add("is-leaving");
      try { sessionStorage.setItem("ta-seen", "1"); } catch (err) {}
      setTimeout(function () { location.href = a.href; }, reduce ? 0 : 1150);
    });
    addEventListener("pageshow", function (e) {
      if (e.persisted) { wrap.classList.remove("is-entering"); world.classList.remove("is-leaving"); wrap.querySelectorAll(".is-chosen").forEach(function (x) { x.classList.remove("is-chosen"); }); }
    });

    // حلقة الرسم
    var resizeT;
    addEventListener("resize", function () { clearTimeout(resizeT); resizeT = setTimeout(function () { scenes.forEach(function (s) { s.resize(); }); }, 150); });
    // تغيّر عرض البوابات عند المرور يغيّر حجم اللوحة — نعيد ضبطها بهدوء
    if ("ResizeObserver" in window) {
      var ro = new ResizeObserver(function (entries) {
        entries.forEach(function (en) { scenes.forEach(function (s) { if (s.c === en.target) { s.w = en.contentRect.width; s.h = en.contentRect.height; s.c.width = Math.round(s.w * DPR); s.c.height = Math.round(s.h * DPR); s.x.setTransform(DPR, 0, 0, DPR, 0, 0); } }); });
      });
      scenes.forEach(function (s) { ro.observe(s.c); });
    }
    function loop(t) {
      if (!document.hidden) scenes.forEach(function (s) { s.frame(t); });
      if (!reduce) requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    var open = function () { world.classList.add("is-open"); };
    if (window.Motion) Motion.onStart(open); else open();
  }

  window.Portals = { build: build };
})();
