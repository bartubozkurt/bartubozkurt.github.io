/* =========================================================
   Pixel art engine
   Draws dithered skies, clouds, hills and sprites into a
   small canvas that CSS scales up with crisp pixels.
   ========================================================= */
var Pix = (function () {
  // 4x4 Bayer matrix for ordered dithering
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function thr(x, y) { return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16; }

  var cache = {};
  function rgb(hex) {
    if (cache[hex]) return cache[hex];
    var n = parseInt(hex.slice(1), 16);
    return (cache[hex] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }

  function rng(seed) {             // mulberry32
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function P(W, H) {
    this.W = W; this.H = H;
    this.d = new Uint8ClampedArray(W * H * 4);
  }

  P.prototype.set = function (x, y, hex) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    var c = rgb(hex), i = (y * this.W + x) * 4;
    this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255;
  };

  P.prototype.rect = function (x, y, w, h, hex) {
    x = Math.round(x); y = Math.round(y);
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) this.set(x + i, y + j, hex);
  };

  // Vertical gradient through several colours, dithered between neighbours
  P.prototype.grad = function (y0, y1, stops) {
    y0 = Math.round(y0); y1 = Math.round(y1);
    var span = Math.max(1, y1 - y0 - 1), n = stops.length;
    for (var y = y0; y < y1; y++) {
      var seg = ((y - y0) / span) * (n - 1);
      var i = Math.min(Math.floor(seg), n - 2), f = seg - i;
      for (var x = 0; x < this.W; x++) this.set(x, y, f > thr(x, y) ? stops[i + 1] : stops[i]);
    }
  };

  // Filled circle with an optional dithered soft edge
  P.prototype.blob = function (cx, cy, r, hex, soft) {
    soft = soft || 0;
    var R = r + soft;
    for (var y = Math.floor(cy - R); y <= cy + R; y++) {
      for (var x = Math.floor(cx - R); x <= cx + R; x++) {
        var d = Math.hypot(x - cx, y - cy);
        if (d <= r) this.set(x, y, hex);
        else if (soft && d < R && thr(x, y) > (d - r) / soft) this.set(x, y, hex);
      }
    }
  };

  // Puffy cloud: union of circles, light on top and shaded underneath
  P.prototype.cloud = function (cx, cy, R, light, shade) {
    var parts = [[0, 0, 1], [1.05, -0.5, 1.25], [2.2, -0.05, 0.95], [-1.05, 0.25, 0.8], [3.1, 0.3, 0.62]];
    var flat = cy + R * 0.55;
    for (var y = Math.floor(cy - R * 2); y <= flat; y++) {
      for (var x = Math.floor(cx - R * 2.2); x <= cx + R * 4.2; x++) {
        var m = -99;
        for (var k = 0; k < parts.length; k++) {
          var p = parts[k];
          m = Math.max(m, p[2] * R - Math.hypot(x - (cx + p[0] * R), y - (cy + p[1] * R)));
        }
        if (m > 0) {
          var t = Math.min(1, Math.max(0, (y - (cy - R * 0.3)) / (R * 0.9)));
          this.set(x, y, t > thr(x, y) ? shade : light);
        } else if (m > -1.8 && thr(x, y) < ((m + 1.8) / 1.8) * 0.55) {
          this.set(x, y, light);
        }
      }
    }
  };

  // Rolling hills filled to the bottom of the canvas
  P.prototype.hills = function (base, amp, freq, phase, hex, edge) {
    for (var x = 0; x < this.W; x++) {
      var top = Math.round(base - amp * (Math.sin(x * freq + phase) * 0.6 + Math.sin(x * freq * 2.3 + phase * 1.7) * 0.4));
      for (var y = top; y < this.H; y++) {
        this.set(x, y, edge && y < top + 2 && thr(x, y) > 0.5 ? edge : hex);
      }
    }
  };

  P.prototype.stars = function (n, ymax, hex, seed) {
    var r = rng(seed || 3);
    for (var i = 0; i < n; i++) {
      var x = r() * this.W, y = r() * ymax;
      this.set(x, y, hex);
      if (r() > 0.92) { this.set(x + 1, y, hex); this.set(x - 1, y, hex); this.set(x, y + 1, hex); this.set(x, y - 1, hex); }
    }
  };

  // Horizontal light streaks on water
  P.prototype.shimmer = function (y0, y1, hex, seed, density, cx, spread) {
    var r = rng(seed || 9);
    var n = Math.round(this.W * (y1 - y0) * (density || 0.02));
    for (var i = 0; i < n; i++) {
      var x = cx != null ? cx + (r() - 0.5) * spread : r() * this.W;
      var y = y0 + r() * (y1 - y0);
      var len = 1 + Math.floor(r() * 4);
      this.rect(x, y, len, 1, hex);
    }
  };

  // Sprite from a list of strings, one char per pixel
  P.prototype.sprite = function (x, y, rows, pal, scale) {
    var k = scale || 1;
    x = Math.round(x); y = Math.round(y);
    for (var j = 0; j < rows.length; j++) {
      for (var i = 0; i < rows[j].length; i++) {
        var c = pal[rows[j][i]];
        if (c) this.rect(x + i * k, y + j * k, k, k, c);
      }
    }
  };

  P.prototype.paint = function (ctx) {
    ctx.putImageData(new ImageData(this.d, this.W, this.H), 0, 0);
  };

  P.rng = rng;
  P.thr = thr;
  return P;
})();

/* ---------- Scenes ---------- */
var SCENES = {
  // Suppertime: soft periwinkle sky with a paper plane
  lavender: function (p) {
    var W = p.W, H = p.H;
    p.grad(0, H, ['#34318e', '#4542b0', '#5c58cc', '#7b77e0']);
    p.cloud(W * 0.05, H * 0.26, H * 0.07, '#a9a6f0', '#7c78dc');
    p.cloud(W * 0.8, H * 0.62, H * 0.09, '#a9a6f0', '#7c78dc');
    p.cloud(W * 0.62, H * 0.12, H * 0.045, '#a9a6f0', '#7c78dc');
    var plane = ['....d......', 'dd..ddd....', 'wwwwwwwwwwd', 'dd..ddd....', '....d......'];
    p.sprite(W * 0.08, H * 0.7, plane, { w: '#ffffff', d: '#c4cbf2' }, 3);
    for (var t = 0; t < W * 0.08; t += 3) p.rect(W * 0.08 - 4 - t, H * 0.7 + 6, 2, 1, '#ffffff');
  },
  // Currency Converter Rates: pale blue sky with floating gold coins
  sky: function (p) {
    var W = p.W, H = p.H;
    p.grad(0, H, ['#1a47b8', '#2a5fd6', '#4479e6', '#6a98f0']);
    p.cloud(W * 0.04, H * 0.62, H * 0.1, '#a8c4fa', '#6f97ec');
    p.cloud(W * 0.72, H * 0.18, H * 0.06, '#a8c4fa', '#6f97ec');
    p.cloud(W * 0.84, H * 0.72, H * 0.1, '#a8c4fa', '#6f97ec');
    var coin = ['..ooo..', '.oyyyo.', 'oywyyyo', 'oyyyyyo', 'oyyyydo', '.oyddo.', '..ooo..'];
    var pal = { o: '#a8701c', y: '#f4c542', w: '#fff3b0', d: '#d9a12c' };
    p.sprite(W * 0.16, H * 0.2, coin, pal, 2);
    p.sprite(W * 0.27, H * 0.42, coin, pal, 1);
    p.sprite(W * 0.8, H * 0.38, coin, pal, 2);
    p.sprite(W * 0.68, H * 0.56, coin, pal, 1);
    p.sprite(W * 0.9, H * 0.14, coin, pal, 1);
  },
  // Web3 cards: a pixel blockchain on a dark sky, tinted per company
  chain: function (p, cv) {
    var W = p.W, H = p.H;
    var T = {
      pink:   { bg: ['#1a0d1a', '#2a1028', '#40153a', '#58204c'], f: '#e2437a', t: '#ff9cc4', d: '#9a2a5a' },
      orange: { bg: ['#120f14', '#1c1620', '#2a1e26', '#3a2628'], f: '#e8642e', t: '#ffa06e', d: '#9a3e1a' },
      green:  { bg: ['#07130e', '#0c1f17', '#112f23', '#173f2f'], f: '#2fb86a', t: '#7ff0ae', d: '#1a7a44' },
      mono:   { bg: ['#0b0b0f', '#15151b', '#1f1f27', '#2b2b35'], f: '#b8b8c4', t: '#f0f0f6', d: '#6a6a78' }
    }[(cv && cv.dataset.tint) || 'pink'];
    p.grad(0, H, T.bg);
    p.stars(Math.round(W * H / 120), H * 0.9, '#ffffff', 41);
    var S = Math.max(6, Math.round(H / 7)), gap = S * 2.4, n = Math.ceil(W / gap) + 1;
    var pts = [];
    for (var i = 0; i < n; i++) pts.push([Math.round(i * gap - S * 0.4), Math.round(H * 0.5 + Math.sin(i * 1.3) * H * 0.16 - S / 2)]);
    for (var j = 0; j < n - 1; j++) {
      var a = pts[j], b = pts[j + 1], steps = Math.round(gap);
      for (var k = 0; k < steps; k += 2) p.set(a[0] + S + (b[0] - a[0] - S) * k / steps, a[1] + S / 2 + (b[1] - a[1]) * k / steps, T.d);
    }
    pts.forEach(function (q) {
      var x = q[0], y = q[1], depth = Math.max(2, Math.round(S / 3));
      for (var r = 0; r < depth; r++) p.rect(x + depth - r, y - depth + r, S, 1, T.t);
      for (var r2 = 0; r2 < depth; r2++) p.rect(x + S + depth - r2 - 1, y - depth + r2, 1, S, T.d);
      p.rect(x, y, S, S, T.f);
      p.rect(x + 1, y + 1, Math.round(S / 3), 1, T.t);
    });
  },
  // Mirante: magenta, like the app's store screenshots
  magenta: function (p) {
    var W = p.W, H = p.H;
    p.grad(0, H, ['#170c22', '#241032', '#371444', '#4e1a58']);
    p.stars(Math.round(W * H / 160), H * 0.9, '#f08cc0', 31);
    p.cloud(W * 0.06, H * 0.7, H * 0.09, '#6a2a6e', '#4a1c54');
    p.cloud(W * 0.78, H * 0.2, H * 0.07, '#6a2a6e', '#4a1c54');
  },
  sea: function (p) {
    var W = p.W, H = p.H, hz = Math.round(H * 0.62);
    p.grad(0, hz, ['#62b9ae', '#8ccfc3', '#c2e6dc']);
    p.blob(W * 0.2, H * 0.22, H * 0.08, '#f3fbf4', H * 0.08);
    p.cloud(W * 0.62, H * 0.18, H * 0.06, '#ffffff', '#cfe9e2');
    p.cloud(W * 0.86, H * 0.36, H * 0.05, '#ffffff', '#cfe9e2');
    p.grad(hz, H, ['#3b9c92', '#2b8079', '#1f6460']);
    p.shimmer(hz + 1, H, '#9fd9cf', 5, 0.012);
    p.shimmer(hz + 1, H, '#e8fbf5', 6, 0.03, W * 0.2, W * 0.08);
  },
  // mark-it: butter-yellow sky with floating bookmarks
  butter: function (p) {
    var W = p.W, H = p.H;
    p.grad(0, H, ['#d8b92a', '#e3c63c', '#ecd55a', '#f2e07c']);
    p.cloud(W * 0.04, H * 0.7, H * 0.1, '#fffdf0', '#efe39a');
    p.cloud(W * 0.78, H * 0.16, H * 0.07, '#fffdf0', '#efe39a');
    p.cloud(W * 0.86, H * 0.74, H * 0.09, '#fffdf0', '#efe39a');
    var mark = ['kkkkk', 'kyyyk', 'kyyyk', 'kyyyk', 'kykyk', 'kk.kk'];
    var pal = { k: '#1c1c1e', y: '#fffbe0' };
    p.sprite(W * 0.14, H * 0.18, mark, pal, 2);
    p.sprite(W * 0.3, H * 0.5, mark, pal, 1);
    p.sprite(W * 0.7, H * 0.46, mark, pal, 2);
    p.sprite(W * 0.92, H * 0.3, mark, pal, 1);
  }
};

/* ---------- Studio: my room as a low-poly, PS2-era 3D scene ----------
   A tiny flat-shaded renderer with no libraries. The room is built from
   boxes, beams, low-poly balls and cylinders, lit by the window, a lamp
   and string lights, drawn back to front (painter's algorithm) at low
   resolution, then dithered down to 15-bit colour like an old console.
   It is always 2 AM in here; the camera drifts while on screen. */
var Studio = (function () {
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var SKY = {   // top to horizon
    night: ['#080b22', '#0e1434', '#151c44', '#1e2554', '#2a2f62'],
    dawn:  ['#3e4c94', '#6e6aa8', '#b083a6', '#e9a39a', '#ffcf9c'],
    day:   ['#3f7ccc', '#5f98dc', '#86b6ea', '#b2d2f3', '#dcebf9'],
    dusk:  ['#251f48', '#46306a', '#7c3f72', '#c0566c', '#ee8a5a', '#ffc070']
  };
  var MOOD = {
    night: { sun: [0.35, 0.42, 0.8], k: 0.28, amb: [0.1, 0.09, 0.13], fill: 0.32, city: ['#0b0f2c', '#10163a', '#151b44'], lit: 0.42 },
    dawn:  { sun: [1, 0.8, 0.74], k: 0.7, amb: [0.2, 0.17, 0.2], fill: 0.42, city: ['#352b52', '#3e335c', '#473a64'], lit: 0.1 },
    day:   { sun: [1, 0.97, 0.9], k: 0.85, amb: [0.34, 0.32, 0.33], fill: 0.5, city: ['#6879a0', '#7485aa', '#8090b4'], lit: 0.02 },
    dusk:  { sun: [1, 0.62, 0.4], k: 0.85, amb: [0.17, 0.12, 0.15], fill: 0.42, city: ['#26152e', '#2f1a37', '#381f40'], lit: 0.26 }
  };

  // ---- tiny vector kit ----
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function addv(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function rgb(h) { return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]; }
  function mix(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
  function rng(s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  var TO_WIN = norm([0.2, 0.55, 1]);       // towards the window
  var FILL = norm([0.45, 0.8, -0.7]);      // soft warm fill from the room

  // ---- the room, rebuilt every frame (it is only a few hundred faces) ----
  function build(T, ph) {
    var M = [], G = [], L2 = [], mood = MOOD[ph], R = rng(11);

    function add(v, f, col, L, o) {
      o = o || {};
      M.push({ v: v, f: f, c: typeof col === 'string' ? rgb(col) : col, L: L, e: o.e, two: o.two, a: o.a, o: o.o || 0 });
    }
    var BOX_F = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    function box(c, s, col, L, o) {
      var ry = (o && o.ry) || 0, cs = Math.cos(ry), sn = Math.sin(ry), v = [];
      for (var i = 0; i < 8; i++) {
        var x = (i & 4 ? 0.5 : -0.5) * s[0], y = (i & 2 ? 0.5 : -0.5) * s[1], z = (i & 1 ? 0.5 : -0.5) * s[2];
        v.push([c[0] + x * cs - z * sn, c[1] + y, c[2] + x * sn + z * cs]);
      }
      add(v, BOX_F, col, L, o);
    }
    function beam(a, b, t, d, col, L, o) {       // a box from point a to point b
      var u = norm(sub(b, a)), s = [0, 0, 1];
      if (Math.abs(dot(u, s)) > 0.9) s = [1, 0, 0];
      var w = norm(sub(s, mul(u, dot(u, s)))), vv = cross(u, w), v = [];
      for (var i = 0; i < 8; i++) {
        var p = i & 4 ? b : a;
        v.push(addv(p, addv(mul(vv, i & 2 ? t : -t), mul(w, i & 1 ? d : -d))));
      }
      add(v, BOX_F, col, L, o);
    }
    function ball(c, r, col, L, o) {
      o = o || {};
      var rx = r[0], ry = r[1], rz = r[2], seg = o.seg || 6, rings = o.rings || 4, v = [], f = [];
      v.push([c[0], c[1] + ry, c[2]]);
      for (var i = 1; i < rings; i++) {
        var ph2 = Math.PI * i / rings, y = Math.cos(ph2), s = Math.sin(ph2);
        for (var j = 0; j < seg; j++) {
          var th = 2 * Math.PI * j / seg + (i % 2) * Math.PI / seg;
          v.push([c[0] + rx * s * Math.cos(th), c[1] + ry * y, c[2] + rz * s * Math.sin(th)]);
        }
      }
      v.push([c[0], c[1] - ry, c[2]]);
      var bot = v.length - 1, j2;
      for (j2 = 0; j2 < seg; j2++) f.push([0, 1 + j2, 1 + (j2 + 1) % seg]);
      for (i = 0; i < rings - 2; i++) for (j2 = 0; j2 < seg; j2++) {
        var a0 = 1 + i * seg + j2, a1 = 1 + i * seg + (j2 + 1) % seg;
        f.push([a0, a1, a1 + seg]); f.push([a0, a1 + seg, a0 + seg]);
      }
      var st = 1 + (rings - 2) * seg;
      for (j2 = 0; j2 < seg; j2++) f.push([st + j2, bot, st + (j2 + 1) % seg]);
      add(v, f, col, L, o);
    }
    function cyl(c, r0, r1, h, n, col, L, o) {   // upright frustum, c = base centre
      var v = [], f = [], top = [], bottom = [];
      for (var i = 0; i < n; i++) {
        var th = 2 * Math.PI * i / n;
        v.push([c[0] + r0 * Math.cos(th), c[1], c[2] + r0 * Math.sin(th)]);
      }
      for (i = 0; i < n; i++) {
        var th2 = 2 * Math.PI * i / n;
        v.push([c[0] + r1 * Math.cos(th2), c[1] + h, c[2] + r1 * Math.sin(th2)]);
      }
      for (i = 0; i < n; i++) { f.push([i, (i + 1) % n, n + (i + 1) % n, n + i]); bottom.push(i); top.push(n + i); }
      f.push(bottom, top);
      add(v, f, col, L, o);
    }
    function poly(c, rx, ry, n, col, L, o, flat) {   // a flat n-gon facing the camera (or the floor)
      var v = [], f = [];
      for (var i = 0; i < n; i++) {
        var th = 2 * Math.PI * i / n + Math.PI / n;
        v.push(flat ? [c[0] + rx * Math.cos(th), c[1], c[2] + ry * Math.sin(th)]
                    : [c[0] + rx * Math.cos(th), c[1] + ry * Math.sin(th), c[2]]);
        f.push(i);
      }
      o = o || {}; o.two = true;
      add(v, [f], col, L, o);
    }
    function quad(c, w, h, col, L, o) { poly([c[0], c[1], c[2]], w / Math.SQRT2, h / Math.SQRT2, 4, col, L, o); }
    function glow(p, r, col, a) { G.push({ p: p, r: r, col: col, a: a }); }
    function light(p, col, k, f) { L2.push({ p: p, c: col, k: k, f: f }); }

    // ---- outside: sky bands, sun or moon, clouds, the city ----
    var sky = SKY[ph], top = 6, bot = -0.8, n = sky.length;
    for (var i = 0; i < n; i++) {
      var y1 = top - (top - bot) * i / n, y2 = top - (top - bot) * (i + 1) / n;
      box([0, (y1 + y2) / 2, 15], [44, y1 - y2 + 0.02, 0.1], sky[i], 0, { e: true });
    }
    if (ph === 'night') {
      for (i = 0; i < 46; i++) quad([(R() - 0.5) * 26, 1.4 + R() * 4.5, 14.5], 0.06, 0.06, R() > 0.8 ? '#ffe9b8' : '#dfe6ff', 0, { e: true });
      poly([-3.4, 4.85, 14.2], 0.36, 0.36, 8, '#f3eedb', 0, { e: true });
      glow([-3.4, 4.85, 14.2], 2.2, '210,220,255', 0.35);
    } else {
      var sun = ph === 'dusk' ? [2.2, 0.7, 14.2, 1.15, '#ffd986'] : ph === 'dawn' ? [-2.8, 0.5, 14.2, 0.9, '#ffe2b4'] : [3.4, 4.9, 14.2, 0.45, '#fff7dc'];
      poly([sun[0], sun[1], sun[2]], sun[3], sun[3], 10, sun[4], 0, { e: true });
      glow([sun[0], sun[1], sun[2]], sun[3] * 4.5, ph === 'day' ? '255,250,225' : '255,190,110', ph === 'day' ? 0.35 : 0.6);
      var cl = ph === 'dusk' ? ['#f39a6a', '#c86474'] : ph === 'dawn' ? ['#ffd3b6', '#e6a6b0'] : ['#f6f9fd', '#dfeaf6'];
      for (i = 0; i < 6; i++) {
        var cx = -11 + i * 4.3 + R() * 2 + Math.sin(T * 0.03 + i) * 0.6, cy = 2 + R() * 3;
        box([cx, cy, 14.6], [1.6 + R() * 2.4, 0.14, 0.05], cl[i % 2], 0, { e: true });
        box([cx + 0.6, cy + 0.14, 14.6], [0.9 + R(), 0.12, 0.05], cl[(i + 1) % 2], 0, { e: true });
      }
    }
    var lit = ph === 'day' ? '#cdd6e6' : '#ffd27a';
    for (var x = -15; x < 15;) {
      var bw = 0.7 + R() * 1.3, bh = 0.8 + R() * 2.2, bz = 9.5 + R() * 2.5;
      var bc = mood.city[Math.floor(R() * 3)];
      box([x + bw / 2, -0.9 + bh / 2, bz], [bw, bh, 0.8], bc, 0, { e: true });
      if (R() > 0.7) box([x + bw / 2, -0.9 + bh + 0.25, bz], [0.05, 0.5, 0.05], bc, 0, { e: true });
      for (var wy = -0.7; wy < -1.0 + bh; wy += 0.28) for (var wx = x + 0.15; wx < x + bw - 0.15; wx += 0.24) {
        if (R() < mood.lit) quad([wx + 0.05, wy, bz - 0.41], 0.09, 0.12, lit, 0, { e: true });
      }
      x += bw + 0.05;
    }

    // ---- the shell: floor planks, back wall with a wall of windows ----
    for (i = 0; i < 14; i++) box([0, -0.05, -3.5 + i * 0.5 + 0.25], [15, 0.1, 0.47], i % 2 ? '#6c4632' : '#62402e', 1);
    var wall = '#4c3532';
    box([-6.4, 3.1, 3.15], [2.4, 6.2, 0.2], wall, 1);
    box([6.4, 3.1, 3.15], [2.4, 6.2, 0.2], wall, 1);
    box([0, 0.33, 3.15], [10.4, 0.66, 0.2], wall, 1);
    box([0, 4.83, 3.15], [10.4, 2.74, 0.2], wall, 1);
    box([-7.5, 3.1, 0], [0.2, 6.2, 6.4], wall, 1);
    box([7.5, 3.1, 0], [0.2, 6.2, 6.4], wall, 1);
    var frame = '#1e1517';
    [-5.2, -2.6, 0, 2.6, 5.2].forEach(function (mx) { box([mx, 2.05, 3.02], [0.12, 2.86, 0.14], frame, 1); });
    box([0, 3.46, 3.02], [10.52, 0.12, 0.14], frame, 1);
    box([0, 2.78, 3.02], [10.52, 0.06, 0.1], frame, 1);
    box([0, 0.66, 2.92], [10.9, 0.07, 0.36], '#7b5236', 1);

    // ---- rug and soft shadows on the floor ----
    box([1.0, 0.012, 0.3], [4.6, 0.02, 2.6], '#7a3a30', 2);
    box([1.0, 0.024, 0.3], [4.1, 0.02, 2.1], '#934a3a', 2, { o: 0.01 });
    box([1.0, 0.036, 0.3], [3.4, 0.02, 1.4], '#7a3a30', 2, { o: 0.02 });
    function shadow(x2, z2, rx, rz) { poly([x2, 0.05, z2], rx, rz, 10, '#120a08', 2.5, { a: 0.42 }, true); }
    shadow(-3.6, 2.0, 1.45, 0.5); shadow(-5.7, 2.35, 0.3, 0.25); shadow(0.85, 0.9, 0.7, 0.42);
    shadow(2.45, 0.9, 0.75, 0.42); shadow(4.6, 2.2, 0.4, 0.3); shadow(-1.3, -0.3, 0.36, 0.26); shadow(2.6, -0.4, 0.6, 0.28);

    // ---- desk: a curved ultrawide, a vertical monitor, keyboard ----
    var wood = '#8a5a3a', ink = '#221a1c';
    box([-3.6, 0.93, 2.0], [2.5, 0.06, 0.85], wood, 3);
    [[-4.78, 1.64], [-2.42, 1.64], [-4.78, 2.36], [-2.42, 2.36]].forEach(function (l) { box([l[0], 0.45, l[1]], [0.06, 0.9, 0.06], ink, 3); });
    // a flat panel turned by ry about its centre, facing the room (-z)
    function panel(c, w, h, ry, col, o) {
      var cs = Math.cos(ry), sn = Math.sin(ry), v = [];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (k) {
        var x = k[0] * w / 2; v.push([c[0] + x * cs, c[1] + k[1] * h / 2, c[2] + x * sn]);
      });
      add(v, [[0, 1, 2, 3]], col, 4, o);
    }
    // curved ultrawide: a row of slim panels on an arc that wraps towards the chair
    var UC = [-3.85, 1.47, 2.2], UR = 1.7, UW = 1.62, US = 9, ua = UW / UR / 2;
    for (var ui = 0; ui < US; ui++) {
      var t0 = -ua + 2 * ua * ui / US, t1 = -ua + 2 * ua * (ui + 1) / US;
      var p0 = [UC[0] + UR * Math.sin(t0), UC[2] - UR + UR * Math.cos(t0)], p1 = [UC[0] + UR * Math.sin(t1), UC[2] - UR + UR * Math.cos(t1)];
      add([[p0[0], UC[1] - 0.33, p0[1] + 0.03], [p1[0], UC[1] - 0.33, p1[1] + 0.03], [p1[0], UC[1] + 0.33, p1[1] + 0.03], [p0[0], UC[1] + 0.33, p0[1] + 0.03]],
        [[0, 1, 2, 3]], '#3a3a44', 4, { two: true });                                                   // shell
      add([[p0[0], UC[1] - 0.3, p0[1]], [p1[0], UC[1] - 0.3, p1[1]], [p1[0], UC[1] + 0.3, p1[1]], [p0[0], UC[1] + 0.3, p0[1]]],
        [[0, 1, 2, 3]], mix(rgb('#0c1430'), rgb('#2b3f86'), 1 - Math.abs((ui + 0.5) / US * 2 - 1)), 4, { two: true, e: true, o: 0.05 });   // glass: brightest mid-curve
    }
    box([UC[0], 1.04, UC[2] + 0.08], [0.07, 0.18, 0.06], '#18181c', 4);                                  // stand
    box([UC[0], 0.975, UC[2] + 0.06], [0.5, 0.03, 0.22], '#18181c', 4);
    quad([UC[0], 1.155, UC[2] - 0.02], 0.02, 0.02, '#ffb020', 4, { e: true, o: 0.12 });                  // standby light
    // vertical monitor beside it, turned towards the chair
    var VC = [-2.72, 1.6, 2.1], vry = -0.55;
    panel([VC[0], VC[1], VC[2] + 0.02], 0.46, 0.8, vry, '#3a3a44', { two: true });
    panel(VC, 0.42, 0.76, vry, '#1d2b62', { two: true, e: true, o: 0.06 });
    box([VC[0] + 0.05, 1.08, VC[2] + 0.12], [0.06, 0.26, 0.06], '#18181c', 4);
    box([VC[0] + 0.05, 0.975, VC[2] + 0.12], [0.3, 0.03, 0.2], '#18181c', 4);
    quad([VC[0] + 0.12, 1.23, VC[2] - 0.08], 0.02, 0.02, '#ffb020', 4, { e: true, o: 0.12 });
    glow([-3.85, 1.47, 2.05], 1.5, '80,110,230', 0.2);
    glow([-2.72, 1.6, 2.0], 0.8, '80,110,230', 0.16);
    light([-3.5, 1.5, 1.5], [0.45, 0.55, 1], 0.5, 2.2);
    box([-3.55, 0.975, 1.78], [0.72, 0.025, 0.2], '#d6d1c8', 4);
    box([-3.0, 0.975, 1.8], [0.08, 0.03, 0.12], '#d6d1c8', 4);
    // ---- tall floor lamp ----
    box([-5.7, 0.018, 2.35], [0.36, 0.035, 0.36], ink, 3);
    box([-5.7, 0.83, 2.35], [0.026, 1.6, 0.026], '#3b2d22', 3);
    cyl([-5.7, 1.53, 2.35], 0.25, 0.17, 0.38, 8, '#ffd79a', 4, { e: true });
    glow([-5.7, 1.7, 2.35], 1.9, '255,185,105', 0.55);
    glow([-5.7, 1.45, 2.35], 0.9, '255,185,105', 0.25);
    light([-5.7, 1.62, 2.2], [1, 0.7, 0.42], 1.8, 0.7);

    // ---- string lights along the top of the windows ----
    var prev = null, on = 0;
    for (i = 0; i <= 24; i++) {
      var bx = -5.1 + i * (10.2 / 24), seg = ((bx + 5.2) % 2.6) / 2.6;
      var by = 3.36 - 0.18 * Math.sin(Math.PI * seg), p = [bx, by, 2.86];
      if (prev) beam(prev, p, 0.006, 0.006, '#1a1214', 4);
      var tw = 0.6 + 0.4 * Math.sin(T * 2.6 + i * 1.9);
      on += tw;
      ball([bx, by - 0.05, 2.86], [0.045, 0.055, 0.045], mix(rgb('#7a5626'), rgb('#ffe3a2'), tw), 4, { e: true, seg: 4, rings: 2 });
      glow([bx, by - 0.05, 2.86], 0.38, '255,200,120', 0.32 * tw);
      prev = p;
    }
    light([0, 3.0, 2.4], [1, 0.76, 0.5], 0.035 * on, 0.06);

    // ---- rocking chair, with me in it ----
    // Built in the chair's own frame (fx forward, y up, sz across, +sz nearer you) and
    // turned three-quarters towards you. The chair and I rock together about the rockers.
    var RR = 1.25, RC = [0.72, 0, 0.95], rk = Math.sin(T * 1.1) * 0.04, rc = Math.cos(rk), rs = Math.sin(rk);
    var FW = [0.878, 0, -0.479], SW = [-0.479, 0, -0.878];
    function Lp(fx, y, sz) {
      var dy = y - RR, X = fx * rc - dy * rs, Y = RR + fx * rs + dy * rc;
      sz = sz || 0;
      return [RC[0] + FW[0] * X + SW[0] * sz, Y, RC[2] + FW[2] * X + SW[2] * sz];
    }
    function bent(pts, th, col, o) { for (var q = 1; q < pts.length; q++) beam(Lp.apply(null, pts[q - 1]), Lp.apply(null, pts[q]), th, th, col, 4, o); }
    var birch = '#d7b588', cush = '#3c3d42', cushD = '#2c2d31';
    [-1, 1].forEach(function (sd) {
      var z = sd * 0.29, o = { o: sd > 0 ? 0.02 : -0.02 }, arc = [];
      for (var q = 0; q <= 10; q++) { var fa = -0.5 + q * 0.09; arc.push([RR * Math.sin(fa), RR * (1 - Math.cos(fa)) + 0.022, z]); }
      arc.push([0.6, 0.16, z]);
      bent(arc, 0.02, birch, o);                                                              // rocker
      bent([[0.32, 0.1, z], [0.27, 0.26, z], [0.31, 0.46, z], [0.33, 0.64, z]], 0.02, birch, o);     // front leg
      bent([[-0.42, 0.14, z], [-0.3, 0.34, z], [-0.34, 0.64, z], [-0.5, 1.14, z]], 0.02, birch, o);  // back leg
      bent([[0.33, 0.42, z], [0.05, 0.36, z], [-0.3, 0.33, z]], 0.017, birch, o);                   // seat rail
      beam(Lp(0.4, 0.655, z), Lp(-0.33, 0.68, z), 0.016, 0.036, birch, 4, { o: sd > 0 ? 0.04 : -0.02 });   // armrest
    });
    [[0.32, 0.42], [-0.3, 0.33], [-0.5, 1.13], [0.04, 0.03]].forEach(function (c) { beam(Lp(c[0], c[1], -0.29), Lp(c[0], c[1], 0.29), 0.016, 0.016, birch, 4); });
    beam(Lp(-0.25, 0.43), Lp(0.33, 0.49), 0.065, 0.27, cush, 4);                              // seat cushion
    for (var bq = 0; bq < 3; bq++) {                                                          // back cushion, three pillows
      var b0 = -0.22 - 0.25 * (bq / 3 + 0.01), b1 = -0.22 - 0.25 * ((bq + 1) / 3 - 0.01);
      beam(Lp(b0, 0.5 + 0.74 * (bq / 3 + 0.01)), Lp(b1, 0.5 + 0.74 * ((bq + 1) / 3 - 0.01)), bq === 2 ? 0.075 : 0.065, 0.26, bq === 2 ? cush : cushD, 4, { o: -0.04 });
    }
    beam(Lp(0.13, 0.62, 0.335), Lp(-0.1, 0.62, 0.335), 0.12, 0.012, cushD, 4, { o: 0.06 });  // side pocket
    beam(Lp(0.05, 0.69, 0.34), Lp(-0.03, 0.69, 0.34), 0.05, 0.01, '#a9573f', 4, { o: 0.07 });  // a book in it

    // me: hoodie and joggers, elbows on the armrests, laptop on my lap, sneakers on the floor
    var hood = '#7d8aa3', hoodD = '#68748c', jog = '#2a2b31', skin = '#dda67f', skinD = '#c08966', beard = '#34261d', hairC = '#17110d';
    var breathe = Math.sin(T * 1.4) * 0.008;
    ball(Lp(-0.09, 0.6), [0.15, 0.11, 0.16], jog, 4, { o: 0.05 });                             // hips
    beam(Lp(-0.08, 0.62), Lp(-0.21, 1.03 + breathe), 0.13, 0.17, hood, 4, { o: 0.06 });         // body
    ball(Lp(-0.16, 0.9), [0.13, 0.16, 0.15], hood, 4, { o: 0.07 });                              // chest
    ball(Lp(-0.21, 1.02 + breathe), [0.12, 0.08, 0.17], hood, 4, { o: 0.07 });                  // shoulders
    ball(Lp(-0.3, 1.1), [0.07, 0.07, 0.11], hoodD, 4, { o: 0.05 });                              // the hood behind my neck
    beam(Lp(-0.21, 1.06), Lp(-0.19, 1.18), 0.045, 0.045, skinD, 4, { o: 0.06 });               // neck
    [-1, 1].forEach(function (sd) {
      var z = sd * 0.095, o = { o: sd > 0 ? 0.12 : 0.04 }, ft = sd < 0 ? 0.03 : -0.02;
      beam(Lp(-0.04, 0.6, z), Lp(0.37, 0.635, z), 0.075, 0.075, jog, 4, o);                    // thigh
      beam(Lp(0.38, 0.61, z), Lp(0.47 + ft, 0.12, z * 1.1), 0.058, 0.058, jog, 4, o);         // shin
      beam(Lp(0.4 + ft, 0.065, z * 1.1), Lp(0.65 + ft, 0.06, z * 1.1), 0.042, 0.05, '#e9e4da', 4, o);   // sneaker
      beam(Lp(0.39 + ft, 0.018, z * 1.1), Lp(0.66 + ft, 0.018, z * 1.1), 0.012, 0.052, '#b9b2a6', 4, o);
    });
    // head, looking down at the screen, turned a little towards you
    var Hc = Lp(-0.17, 1.29), Dr = norm(addv(mul(FW, 0.9), mul(SW, 0.44))), up = [0, 1, 0];
    function hp(d, y, s) { return addv(addv(addv(Hc, mul(Dr, d)), mul(up, y)), mul(SW, s || 0)); }
    ball(Hc, [0.11, 0.13, 0.11], skin, 4, { seg: 8, rings: 5, o: 0.1 });                         // head
    ball(hp(0.045, -0.085), [0.07, 0.042, 0.075], beard, 4, { seg: 8, rings: 3, o: 0.11 });     // short beard along the jaw
    ball(hp(-0.01, 0.065), [0.118, 0.075, 0.118], hairC, 4, { seg: 8, rings: 4, o: 0.115 });    // hair, over the top
    ball(hp(0.105, -0.005), [0.022, 0.026, 0.022], skinD, 4, { seg: 5, rings: 3, o: 0.12 });    // nose
    [-1, 1].forEach(function (s) { box(hp(0.09, 0.02, s * 0.035), [0.018, 0.016, 0.018], '#141010', 4, { o: 0.12 }); });   // eyes
    ball(hp(-0.01, 0, 0.09), [0.02, 0.032, 0.02], skinD, 4, { seg: 5, rings: 3, o: 0.115 });   // ear
    // arms: elbows on the armrests, hands on the keys
    [-1, 1].forEach(function (sd) {
      var o = { o: sd > 0 ? 0.16 : 0.03 };
      var sh = Lp(-0.2, 1.0, sd * 0.19), el = Lp(-0.04, 0.73, sd * 0.25), wr = Lp(0.17, 0.73, sd * 0.12);
      ball(sh, [0.07, 0.075, 0.07], hood, 4, o);
      beam(sh, el, 0.055, 0.055, hood, 4, o);
      beam(el, wr, 0.048, 0.048, hood, 4, o);
      ball(Lp(0.225, 0.73, sd * 0.11), [0.045, 0.025, 0.04], skin, 4, { o: o.o + 0.01, seg: 5, rings: 3 });
    });
    beam(Lp(0.1, 0.705), Lp(0.4, 0.72), 0.008, 0.155, '#c7cad1', 4, { o: 0.13 });              // laptop
    beam(Lp(0.4, 0.72), Lp(0.45, 0.93), 0.006, 0.155, '#b8bcc4', 4, { o: 0.13 });
    glow(Lp(0.35, 0.85), 0.5, '170,190,255', 0.18);
    light(Lp(0.25, 1.0, 0.2), [0.65, 0.75, 1], 0.9, 2.5);

    // ---- low table: books and a coffee ----
    box([2.45, 0.46, 0.9], [1.3, 0.07, 0.76], wood, 3);
    [[1.88, 0.6], [3.02, 0.6], [1.88, 1.2], [3.02, 1.2]].forEach(function (l) { box([l[0], 0.21, l[1]], [0.05, 0.43, 0.05], '#5a3b28', 3); });
    box([2.93, 0.525, 1.13], [0.34, 0.06, 0.25], '#b8453a', 4, { ry: 0.15 });
    box([2.93, 0.585, 1.13], [0.31, 0.06, 0.23], '#3f6f8f', 4, { ry: -0.1 });
    box([2.93, 0.64, 1.13], [0.28, 0.05, 0.21], '#e0c58a', 4, { ry: 0.3 });
    // a game of chess in progress
    var CB = [2.62, 0.513, 0.73], sq = 0.05;
    box(CB, [0.44, 0.035, 0.44], '#3b2416', 4);
    for (var cr = 0; cr < 8; cr++) for (var cc = 0; cc < 8; cc++) {
      poly([CB[0] - 0.175 + cc * sq, 0.532, CB[2] - 0.175 + cr * sq], sq / Math.SQRT2, sq / Math.SQRT2, 4,
        (cr + cc) % 2 ? '#5b3a27' : '#ead9b2', 4, { o: 0.05 }, true);
    }
    [[1, 1, 'K'], [2, 2, 'p'], [5, 1, 'p'], [6, 2, 'p'], [3, 3, 'Q'], [4, 2, 'N'],
     [2, 6, 'k'], [5, 6, 'p'], [6, 5, 'p'], [1, 6, 'p'], [4, 5, 'q'], [3, 6, 'n']].forEach(function (pc, k) {
      var white = pc[2] === pc[2].toUpperCase(), kind = pc[2].toLowerCase(), col = white ? '#f2ece0' : '#231d1f';
      var px = CB[0] - 0.175 + pc[0] * sq, pz = CB[2] - 0.175 + pc[1] * sq, tall = kind === 'p' ? 0.035 : 0.06;
      cyl([px, 0.533, pz], 0.017, 0.011, tall, 6, col, 4, { o: 0.1 + k * 0.001 });
      if (kind === 'n') box([px + 0.006, 0.533 + tall + 0.012, pz], [0.024, 0.028, 0.014], col, 4, { o: 0.11 + k * 0.001 });
      else ball([px, 0.533 + tall + 0.01, pz], [0.013, 0.013, 0.013], col, 4, { o: 0.11 + k * 0.001, seg: 5, rings: 3 });
    });
    cyl([2.12, 0.495, 1.12], 0.065, 0.065, 0.13, 8, '#efe9df', 4);
    poly([2.12, 0.628, 1.12], 0.055, 0.055, 8, '#3a2418', 4, { o: 0.05 }, true);
    box([2.2, 0.56, 1.12], [0.04, 0.06, 0.02], '#efe9df', 4);

    // ---- a simple floor speaker, playing something ----
    var beat = Math.pow(Math.max(0, Math.sin(T * Math.PI * 2 * 1.1)), 6), SP = [3.76, 0, 2.02];
    box([SP[0], 0.04, SP[2]], [0.34, 0.08, 0.28], ink, 3);
    box([SP[0], 0.56, SP[2]], [0.42, 0.96, 0.34], '#d9d2c4', 3);
    poly([SP[0], 0.4, SP[2] - 0.172], 0.13 * (1 + 0.1 * beat), 0.13 * (1 + 0.1 * beat), 10, '#2b2830', 4, { o: 0.05 });
    poly([SP[0], 0.4, SP[2] - 0.174], 0.045, 0.045, 8, '#4c4855', 4, { o: 0.06 });
    poly([SP[0], 0.8, SP[2] - 0.172], 0.045, 0.045, 8, '#2b2830', 4, { o: 0.05 });
    shadow(SP[0], SP[2], 0.34, 0.24);

    // ---- plant ----
    cyl([4.6, 0, 2.2], 0.22, 0.3, 0.6, 8, '#a2543a', 3);
    poly([4.6, 0.59, 2.2], 0.27, 0.27, 8, '#2b1b14', 3, { o: 0.05 }, true);
    var greens = ['#2e6a3b', '#3d8a4a', '#4f9a55', '#2a5e36'];
    for (i = 0; i < 15; i++) {
      var a = i * 2.39996, len = 0.6 + R() * 0.7, B = [4.6, 0.6, 2.2];
      var Tp = [4.6 + Math.cos(a) * len * 0.75 + Math.sin(T * 0.9 + i) * 0.03, 0.6 + len * (0.7 + R() * 0.6), 2.2 + Math.sin(a) * len * 0.45];
      var Md = addv(mul(addv(B, Tp), 0.5), [0, 0.18, 0]);
      var sd = norm(cross(sub(Tp, B), [0, 1, 0])); sd = mul(sd, 0.08);
      add([B, addv(Md, sd), Tp, sub(Md, sd)], [[0, 1, 2], [0, 2, 3]], greens[i % 4], 4, { two: true, o: i * 0.001 });
    }

    // ---- golden dog, sitting ----
    var P = [-1.3, 0, -0.3], gold = '#c8913f', cream = '#e7c48a';
    function at(o) { return addv(P, o); }
    var wag = Math.sin(T * 9) * 0.6;
    beam(at([-0.2, 0.06, 0.18]), at([-0.2 - 0.3 * Math.cos(wag), 0.12, 0.18 + 0.3 * Math.sin(wag)]), 0.03, 0.03, gold, 5);
    ball(at([-0.04, 0.2, 0.08]), [0.22, 0.2, 0.2], gold, 5);
    beam(at([0, 0.22, 0]), at([0.06, 0.58, -0.07]), 0.13, 0.13, gold, 5, { o: 0.02 });
    ball(at([0.08, 0.44, -0.14]), [0.09, 0.12, 0.06], cream, 5, { o: 0.04 });
    [-0.02, 0.14].forEach(function (lx) {
      beam(at([lx, 0.4, -0.13]), at([lx, 0.03, -0.17]), 0.035, 0.035, gold, 5, { o: 0.05 });
      box(at([lx, 0.025, -0.2]), [0.08, 0.05, 0.1], cream, 5, { o: 0.06 });
    });
    ball(at([0.07, 0.75, -0.1]), [0.14, 0.13, 0.13], gold, 5, { o: 0.07 });
    beam(at([0.07, 0.72, -0.2]), at([0.08, 0.69, -0.33]), 0.045, 0.05, cream, 5, { o: 0.08 });
    ball(at([0.08, 0.7, -0.345]), [0.025, 0.022, 0.02], '#1b1310', 5, { o: 0.09, seg: 4, rings: 2 });
    box(at([0.02, 0.79, -0.215]), [0.025, 0.025, 0.01], '#1b1310', 5, { o: 0.09 });
    box(at([0.13, 0.79, -0.215]), [0.025, 0.025, 0.01], '#1b1310', 5, { o: 0.09 });
    beam(at([-0.04, 0.85, -0.07]), at([-0.09, 0.67, -0.1]), 0.03, 0.05, '#a06f2c', 5, { o: 0.08 });
    beam(at([0.18, 0.85, -0.07]), at([0.23, 0.67, -0.1]), 0.03, 0.05, '#a06f2c', 5, { o: 0.08 });

    // ---- white dog, asleep on the rug ----
    var Q = [2.6, 0, -0.4], white = '#e9e4da', grey = '#b6aea2';
    function aq(o) { return addv(Q, o); }
    var br = Math.sin(T * 1.6) * 0.01;
    beam(aq([0.42, 0.08, 0.05]), aq([0.62, 0.04, 0.2]), 0.035, 0.035, white, 5);
    ball(aq([0.1, 0.15 + br, 0]), [0.36, 0.15 + br, 0.19], white, 5, { seg: 8, rings: 4 });
    ball(aq([0.3, 0.11, -0.12]), [0.13, 0.09, 0.07], white, 5, { o: 0.02 });
    beam(aq([-0.15, 0.04, -0.12]), aq([-0.5, 0.04, -0.17]), 0.035, 0.04, white, 5, { o: 0.03 });
    ball(aq([-0.3, 0.13, -0.05]), [0.12, 0.1, 0.11], white, 5, { o: 0.04 });
    beam(aq([-0.38, 0.1, -0.08]), aq([-0.5, 0.085, -0.11]), 0.04, 0.045, '#f3efe6', 5, { o: 0.05 });
    ball(aq([-0.515, 0.09, -0.11]), [0.02, 0.02, 0.02], '#1b1310', 5, { o: 0.06, seg: 4, rings: 2 });
    beam(aq([-0.26, 0.2, -0.12]), aq([-0.2, 0.11, -0.2]), 0.025, 0.045, grey, 5, { o: 0.06 });
    beam(aq([-0.3, 0.16, -0.16]), aq([-0.24, 0.16, -0.16]), 0.008, 0.006, '#3a3430', 5, { o: 0.07 });

    return { M: M, G: G, L: L2, mug: [2.12, 0.66, 1.12], dog: aq([-0.3, 0.28, -0.1]), spk: [SP[0], 1.1, SP[2] - 0.1], mood: mood };
  }

  function shade(m, nrm, c, sc) {
    if (m.e) return m.c;
    var mood = sc.mood, k = mood.k * Math.max(0, dot(nrm, TO_WIN)), fl = mood.fill * Math.max(0, dot(nrm, FILL));
    var r = mood.amb[0] + mood.sun[0] * k + fl, g = mood.amb[1] + mood.sun[1] * k + fl * 0.78, b = mood.amb[2] + mood.sun[2] * k + fl * 0.6;
    for (var i = 0; i < sc.L.length; i++) {
      var l = sc.L[i], d = sub(l.p, c), d2 = dot(d, d), nd = Math.max(0, dot(nrm, norm(d)));
      var at = l.k * nd / (1 + l.f * d2);
      r += l.c[0] * at; g += l.c[1] * at; b += l.c[2] * at;
    }
    return [Math.min(1, m.c[0] * r), Math.min(1, m.c[1] * g), Math.min(1, m.c[2] * b)];
  }
  function css(c) { return 'rgb(' + (c[0] * 255 | 0) + ',' + (c[1] * 255 | 0) + ',' + (c[2] * 255 | 0) + ')'; }

  var st = null, t = 0, timer = null;

  function draw() {
    if (!st) return;
    var W = st.W, H = st.H, ctx = st.ctx;
    var sway = still ? 0 : Math.sin(t * 0.16);
    var cam = [sway * 0.45, 1.75 + Math.sin(t * 0.23) * 0.04, -6];
    var tgt = [sway * 0.15, 1.15, 3];
    var f = norm(sub(tgt, cam)), r = norm([f[2], 0, -f[0]]), u = cross(f, r);
    var F = (W / 2) / 0.8, hx = W / 2, hy = H / 2, list = [];
    function proj(p) { var d = sub(p, cam), z = dot(d, f); return [hx + dot(d, r) / z * F, hy - dot(d, u) / z * F, z]; }
    var sc = build(t, st.phase);

    sc.M.forEach(function (m, mi) {
      var pv = m.v.map(function (p) { var d = sub(p, cam); return [dot(d, r), dot(d, u), dot(d, f)]; });
      var ctr = [0, 0, 0], depth = 0;
      m.v.forEach(function (p) { ctr = addv(ctr, p); });
      ctr = mul(ctr, 1 / m.v.length);
      pv.forEach(function (p) { depth += p[2]; });
      depth /= pv.length;
      m.f.forEach(function (face) {
        var nrm = [0, 0, 0], c = [0, 0, 0], k = face.length;
        for (var i = 0; i < k; i++) {
          var a = m.v[face[i]], b = m.v[face[(i + 1) % k]];
          nrm[0] += (a[1] - b[1]) * (a[2] + b[2]);
          nrm[1] += (a[2] - b[2]) * (a[0] + b[0]);
          nrm[2] += (a[0] - b[0]) * (a[1] + b[1]);
          c = addv(c, a);
        }
        c = mul(c, 1 / k); nrm = norm(nrm);
        if (!m.two && dot(nrm, sub(c, ctr)) < 0) nrm = mul(nrm, -1);
        if (dot(nrm, sub(cam, c)) <= 0) { if (!m.two) return; nrm = mul(nrm, -1); }
        var pts = [];
        for (i = 0; i < k; i++) {
          var q = pv[face[i]];
          if (q[2] < 0.1) return;
          pts.push(Math.round((hx + q[0] / q[2] * F) * 2) / 2, Math.round((hy - q[1] / q[2] * F) * 2) / 2);
        }
        list.push({ key: m.L * 1e6 - (depth - m.o) * 1e3 + mi * 1e-4, pts: pts, col: css(shade(m, nrm, c, sc)), a: m.a });
      });
    });
    list.sort(function (a, b) { return a.key - b.key; });

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#2a1b16';
    ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 0.6;
    ctx.lineJoin = 'round';
    list.forEach(function (p) {
      ctx.beginPath();
      ctx.moveTo(p.pts[0], p.pts[1]);
      for (var i = 2; i < p.pts.length; i += 2) ctx.lineTo(p.pts[i], p.pts[i + 1]);
      ctx.closePath();
      ctx.globalAlpha = p.a || 1;
      ctx.fillStyle = p.col;
      ctx.fill();
      if (!p.a) { ctx.strokeStyle = p.col; ctx.stroke(); }
    });
    ctx.globalAlpha = 1;

    // bloom around anything that glows
    ctx.globalCompositeOperation = 'lighter';
    sc.G.forEach(function (g) {
      var s = proj(g.p), rad = g.r / s[2] * F;
      if (rad < 1) return;
      var gr = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], rad);
      gr.addColorStop(0, 'rgba(' + g.col + ',' + g.a + ')');
      gr.addColorStop(1, 'rgba(' + g.col + ',0)');
      ctx.fillStyle = gr;
      ctx.fillRect(s[0] - rad, s[1] - rad, rad * 2, rad * 2);
    });
    ctx.globalCompositeOperation = 'source-over';

    // coffee steam and a sleepy z
    if (!still) {
      for (var i = 0; i < 3; i++) {
        var ph2 = (t * 0.35 + i / 3) % 1, s = proj(addv(sc.mug, [Math.sin(t * 2 + i * 2) * 0.03, ph2 * 0.4, 0]));
        ctx.fillStyle = 'rgba(255,255,255,' + (0.45 * (1 - ph2)).toFixed(2) + ')';
        ctx.fillRect(Math.round(s[0]), Math.round(s[1]), 2, 2);
      }
      for (i = 0; i < 2; i++) {             // music notes from the speaker
        var np = (t * 0.25 + i / 2) % 1, ns = proj(addv(sc.spk, [Math.sin(t * 1.5 + i * 3) * 0.12 - np * 0.2, np * 0.9, 0]));
        var nx = Math.round(ns[0]), ny = Math.round(ns[1]);
        ctx.fillStyle = 'rgba(255,214,140,' + (0.9 * (1 - np)).toFixed(2) + ')';
        ctx.fillRect(nx + 2, ny, 1, 4); ctx.fillRect(nx + 3, ny, 1, 1); ctx.fillRect(nx + 4, ny + 1, 1, 1); ctx.fillRect(nx, ny + 3, 2, 2);
      }
      var zp = (t * 0.3) % 1, zs = proj(addv(sc.dog, [-0.15 - zp * 0.2, zp * 0.35, -0.1]));
      ctx.fillStyle = 'rgba(255,255,255,' + (0.85 * (1 - zp)).toFixed(2) + ')';
      var zx = Math.round(zs[0]), zy = Math.round(zs[1]);
      ctx.fillRect(zx, zy, 4, 1); ctx.fillRect(zx + 2, zy + 1, 1, 1); ctx.fillRect(zx + 1, zy + 2, 1, 1); ctx.fillRect(zx, zy + 3, 4, 1);
    }

    // 15-bit colour with ordered dithering, like the old consoles
    var img = ctx.getImageData(0, 0, W, H), d = img.data;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var o = (y * W + x) * 4, th = (Pix.thr(x, y) - 0.5) * 8;
      d[o] = Math.max(0, Math.min(255, Math.round((d[o] + th) / 8) * 8));
      d[o + 1] = Math.max(0, Math.min(255, Math.round((d[o + 1] + th) / 8) * 8));
      d[o + 2] = Math.max(0, Math.min(255, Math.round((d[o + 2] + th) / 8) * 8));
    }
    ctx.putImageData(img, 0, 0);
  }

  function size(cv) {
    var box = cv.getBoundingClientRect();
    if (!box.width || !box.height) return;
    var H = Math.round(Math.max(90, Math.min(170, box.height / 2.6))), W = Math.round(H * box.width / box.height);
    var phase = 'night';               // it is always 2 AM in here
    if (st && st.W === W && st.H === H && st.phase === phase) return;
    cv.width = W; cv.height = H;
    st = { W: W, H: H, phase: phase, ctx: cv.getContext('2d') };
    draw();
  }
  function play(on) {
    if (still) return;
    if (on && !timer) timer = setInterval(function () { t += 1 / 15; draw(); }, 1000 / 15);
    if (!on && timer) { clearInterval(timer); timer = null; }
  }
  function start(cv) {
    size(cv);
    if ('ResizeObserver' in window) new ResizeObserver(function () { size(cv); }).observe(cv);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { play(es[0].isIntersecting); }).observe(cv);
    } else play(true);
    document.addEventListener('visibilitychange', function () { if (document.hidden) play(false); });
  }
  return { start: start };
})();

/* ---------- Render canvases at their on-screen size ---------- */
function drawScene(cv) {
  var box = cv.getBoundingClientRect();
  if (!box.width || !box.height) return;
  var size = box.width < 600 ? 3 : 4;     // CSS px per art pixel
  var W = Math.max(40, Math.round(box.width / size));
  var H = Math.max(30, Math.round(box.height / size));
  if (cv.width === W && cv.height === H && !cv.dataset.force) return;
  delete cv.dataset.force;
  cv.width = W; cv.height = H;
  var p = new Pix(W, H);
  (SCENES[cv.dataset.scene] || SCENES.sky)(p, cv);
  p.paint(cv.getContext('2d'));
}

(function pixels() {
  var scenes = Array.prototype.slice.call(document.querySelectorAll('canvas[data-scene]:not([data-scene="studio"])'));
  scenes.forEach(drawScene);
  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(function (entries) {
      entries.forEach(function (e) { drawScene(e.target); });
    });
    scenes.forEach(function (cv) { ro.observe(cv); });
  }

  var studio = document.querySelector('canvas[data-scene="studio"]');
  if (studio) Studio.start(studio);   // the room, drawn as pixel art

})();

/* ---------- Job durations, LinkedIn style ---------- */
(function durations() {
  var now = new Date();
  function months(ym) { var p = ym.split('-'); return +p[0] * 12 + (+p[1] - 1); }
  document.querySelectorAll('.job-dur').forEach(function (el) {
    var start = months(el.dataset.start);
    // Ongoing roles count up to this month; finished roles include their last month
    var end = el.dataset.end === 'now' ? now.getFullYear() * 12 + now.getMonth() : months(el.dataset.end) + 1;
    var total = Math.max(1, end - start), y = Math.floor(total / 12), m = total % 12, out = [];
    if (y) out.push(y + (y === 1 ? ' yr' : ' yrs'));
    if (m) out.push(m + (m === 1 ? ' mo' : ' mos'));
    el.textContent = out.join(' ');
  });
})();

/* ---------- Dark mode ---------- */
var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function syncThemeToggle() {
  var btn = document.querySelector('.theme-toggle');
  if (btn) btn.setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'dark'));
}

// Switch theme, revealing the new one as a circle growing from (x, y)
function setTheme(next, x, y) {
  var root = document.documentElement;
  function apply() {
    root.dataset.theme = next;
    localStorage.setItem('theme', next);
    syncThemeToggle();
  }
  if (REDUCED) { apply(); return; }
  if (!document.startViewTransition) {
    root.classList.add('theme-fade');
    apply();
    setTimeout(function () { root.classList.remove('theme-fade'); }, 500);
    return;
  }
  var r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  var done = false;
  function once() { if (!done) { done = true; apply(); } }
  var t = document.startViewTransition(once);
  // Safety net: if the browser never gets to the transition, switch anyway
  setTimeout(function () { if (!done) { if (t.skipTransition) t.skipTransition(); once(); } }, 400);
  t.ready.then(function () {
    root.animate(
      { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + r + 'px at ' + x + 'px ' + y + 'px)'] },
      { duration: 700, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' }
    );
  });
}
function toggleTheme(x, y) {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', x, y);
}

(function themeButton() {
  var btn = document.querySelector('.theme-toggle');
  if (!btn) return;
  syncThemeToggle();
  btn.addEventListener('click', function () {
    var b = btn.getBoundingClientRect();
    toggleTheme(b.left + b.width / 2, b.top + b.height / 2);
  });
})();

/* ---------- Pull cord (verlet rope) ---------- */
(function cord() {
  var svg = document.getElementById('cord');
  if (!svg) return;
  var line = svg.querySelector('.cord-line');
  var knob = svg.querySelector('.cord-knob');
  var label = svg.querySelector('.cord-label');

  var N = 16, REST = 230, L = REST / N, AX = 70, AY = -8;
  var PULL = 64;                       // how far past rest counts as a pull
  var pts = [];
  for (var i = 0; i <= N; i++) pts.push({ x: AX, y: AY + i * L, px: AX, py: AY + i * L });

  var drag = null, armed = false, running = false, calm = 0;

  function simulate() {
    for (var i = 1; i <= N; i++) {
      var p = pts[i];
      if (i === N && drag) { p.px = p.x; p.py = p.y; p.x = drag.x; p.y = drag.y; continue; }
      var vx = (p.x - p.px) * 0.985, vy = (p.y - p.py) * 0.985;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + 0.45;     // gravity
    }
    for (var k = 0; k < 14; k++) {
      for (var j = 0; j < N; j++) {
        var a = pts[j], b = pts[j + 1];
        var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.001;
        if (d <= L) continue;          // a cord only resists stretching
        var wa = j === 0 ? 0 : 1, wb = (j + 1 === N && drag) ? 0 : 1, w = wa + wb;
        if (!w) continue;
        var c = ((d - L) / d) * 0.9;
        a.x += dx * c * wa / w; a.y += dy * c * wa / w;
        b.x -= dx * c * wb / w; b.y -= dy * c * wb / w;
      }
    }
  }

  function render() {
    var d = 'M' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
    for (var i = 1; i < N; i++) {
      var mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
      d += ' Q' + pts[i].x.toFixed(1) + ' ' + pts[i].y.toFixed(1) + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1);
    }
    var end = pts[N], prev = pts[N - 2];
    d += ' L' + end.x.toFixed(1) + ' ' + end.y.toFixed(1);
    line.setAttribute('d', d);
    var ang = Math.atan2(end.y - prev.y, end.x - prev.x) * 180 / Math.PI - 90;
    knob.setAttribute('transform', 'translate(' + end.x.toFixed(1) + ' ' + end.y.toFixed(1) + ') rotate(' + ang.toFixed(1) + ')');
  }

  function loop() {
    simulate();
    render();
    var motion = 0;
    pts.forEach(function (p) { motion += Math.abs(p.x - p.px) + Math.abs(p.y - p.py); });
    calm = (!drag && motion < 0.05) ? calm + 1 : 0;
    if (calm > 30) { running = false; return; }
    requestAnimationFrame(loop);
  }
  function wake() { calm = 0; if (!running) { running = true; requestAnimationFrame(loop); } }

  function local(e) {
    var r = svg.getBoundingClientRect();
    var x = e.clientX - r.left, y = e.clientY - r.top;
    // Don't let it stretch forever
    var dx = x - AX, dy = y - AY, d = Math.hypot(dx, dy), max = REST + PULL * 2.2;
    if (d > max) { x = AX + dx / d * max; y = AY + dy / d * max; }
    return { x: x, y: y };
  }

  function setArmed(on) {
    if (on === armed) return;
    armed = on;
    svg.classList.toggle('is-armed', on);
  }

  function pull() {
    var r = svg.getBoundingClientRect(), end = pts[N];
    toggleTheme(r.left + end.x, r.top + end.y);
    if (label) label.style.display = 'none';
  }

  knob.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { knob.setPointerCapture(e.pointerId); } catch (err) {}
    drag = local(e);
    document.documentElement.classList.add('is-pulling');
    wake();
  });
  knob.addEventListener('pointermove', function (e) {
    if (!drag) return;
    drag = local(e);
    setArmed(drag.y > AY + REST + PULL);
  });
  function release() {
    if (!drag) return;
    drag = null;
    document.documentElement.classList.remove('is-pulling');
    if (armed) pull();
    setArmed(false);
    wake();
  }
  knob.addEventListener('pointerup', release);
  knob.addEventListener('pointercancel', release);

  // Keyboard: Enter or Space gives the cord a tug
  knob.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    pts[N].py -= 28;
    wake();
    setTimeout(pull, 160);
  });

  // Hang in the left margin, only when there's room for it
  function place() {
    var gutter = (innerWidth - Math.min(1240, innerWidth - 40)) / 2;
    var show = gutter >= 64;
    svg.style.display = show ? 'block' : 'none';
    document.documentElement.classList.toggle('has-cord', show);   // the nav switch only shows when the cord doesn't
    svg.style.left = (gutter / 2 - AX) + 'px';
    if (show) render();
  }
  addEventListener('resize', place);
  place();

  // A small sway on load so people notice it
  if (!REDUCED) { pts[N].px -= 7; wake(); } else { render(); }
})();

/* ---------- Work carousel ---------- */
(function carousel() {
  var track = document.querySelector('.track');
  if (!track) return;
  var slides = Array.prototype.slice.call(track.querySelectorAll('.slide'));
  var dots = document.querySelector('.dots');
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  slides.forEach(function (s, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', 'Show ' + s.getAttribute('aria-label'));
    b.addEventListener('click', function () { go(i); });
    dots.appendChild(b);
  });
  var dotBtns = dots.querySelectorAll('button');

  function go(i) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    var s = slides[i];
    track.scrollTo({
      left: s.offsetLeft - (track.clientWidth - s.offsetWidth) / 2,
      behavior: still ? 'auto' : 'smooth'
    });
  }

  var current = 0;
  function update() {
    var mid = track.scrollLeft + track.clientWidth / 2, best = 0, bestD = Infinity;
    slides.forEach(function (s, i) {
      var d = (s.offsetLeft + s.offsetWidth / 2 - mid) / s.offsetWidth;
      if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = i; }
      var c = Math.abs(d) < 0.04 ? 0 : Math.max(-1.4, Math.min(1.4, d));
      // Bend the neighbours so the row reads like the inside of a curve
      s.style.transform = (still || c === 0) ? '' :
        'perspective(1600px) rotateY(' + (-c * 10).toFixed(2) + 'deg) scale(' + (1 - Math.min(Math.abs(c), 1) * 0.06).toFixed(3) + ')';
      s.style.setProperty('--fade', Math.min(Math.abs(d), 1).toFixed(2));
    });
    current = best;
    dotBtns.forEach(function (b, i) { b.setAttribute('aria-current', String(i === best)); });
  }

  var ticking = false;
  track.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { update(); ticking = false; });
  }, { passive: true });
  window.addEventListener('resize', update);
  window.addEventListener('load', update);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(update);

  document.querySelectorAll('.round-btn').forEach(function (b) {
    b.addEventListener('click', function () { go(current + Number(b.dataset.dir)); });
  });
  track.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(current + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(current - 1); }
  });

  update();
})();


/* ---------- GitHub contributions ----------
   GitHub's own graph can't be embedded, so this reads the public counts
   from an open-source API and draws the grid in the site's style. */
(function contributions() {
  var graph = document.getElementById('gh-graph');
  if (!graph) return;
  var USER = 'bartubozkurt', thisYear = new Date().getFullYear(), year = thisYear;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var yearsEl = document.getElementById('gh-years'), totalEl = document.getElementById('gh-total');
  var byDate = null, totals = {};
  document.getElementById('gh-year').textContent = year;

  function iso(y, m, d) { return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }

  // One small grid per month: weeks run left to right, Sunday on top, like GitHub
  function draw(animate) {
    var today = new Date(), wk = 0;   // wk: weeks drawn so far, for the left-to-right sweep
    var html = '<div class="gh-days" aria-hidden="true"><span></span><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div>';
    for (var m = 0; m < 12; m++) {
      var lead = new Date(year, m, 1).getDay(), days = new Date(year, m + 1, 0).getDate();
      var cols = Math.ceil((lead + days) / 7), cells = '';
      for (var d = 1; d <= days; d++) {
        var k = lead + d - 1, col = Math.floor(k / 7);
        var pos = 'grid-column:' + (col + 1) + ';grid-row:' + (k % 7 + 1);
        if (new Date(year, m, d) > today) { cells += '<i class="gh-future" style="' + pos + '"></i>'; continue; }
        var c = byDate && byDate[iso(year, m, d)], n = c ? c.count : 0;
        var label = (n ? n : 'No') + ' contribution' + (n === 1 ? '' : 's') + ' on ' + MONTHS[m] + ' ' + d + ', ' + year;
        cells += '<i data-l="' + (c ? c.level : 0) + '" style="' + pos + ';--t:' + ((wk + col) * 14 + (k % 7) * 18) + 'ms" title="' + label + '"></i>';
      }
      wk += cols;
      html += '<div class="gh-mon" style="--cols:' + cols + '"><span class="gh-mon-name">' + MONTHS[m] + '</span><div class="gh-cells">' + cells + '</div></div>';
    }
    graph.classList.remove('is-in');
    graph.innerHTML = html;
    if (animate) { void graph.offsetWidth; graph.classList.add('is-in'); }   // restart the flash
    var sc = graph.parentElement;
    sc.scrollLeft = year === thisYear ? sc.scrollWidth : 0;   // newest months first on small screens
  }

  function show(y) {
    year = y;
    document.getElementById('gh-year').textContent = y;
    totalEl.textContent = (totals[y] || 0).toLocaleString('en-US');
    yearsEl.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.y === y)); });
    draw(true);
  }

  draw(false);
  // y=all returns every year at once, so switching years needs no more requests
  fetch('https://github-contributions-api.jogruber.de/v4/' + USER + '?y=all')
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      byDate = {};
      (data.contributions || []).forEach(function (c) { byDate[c.date] = c; });
      totals = data.total || {};
      var years = Object.keys(totals).map(Number).filter(function (y) { return y >= thisYear - 1; });   // this year and last
      years.sort(function (a, b) { return b - a; });
      yearsEl.innerHTML = years.map(function (y) { return '<button type="button" data-y="' + y + '">' + y + '</button>'; }).join('');
      yearsEl.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (b && +b.dataset.y !== year) show(+b.dataset.y);
      });
      // Flash the graph in the first time it scrolls into view
      if ('IntersectionObserver' in window) {
        totalEl.textContent = (totals[year] || 0).toLocaleString('en-US');
        yearsEl.querySelector('[data-y="' + year + '"]').setAttribute('aria-pressed', 'true');
        var io = new IntersectionObserver(function (entries) {
          if (entries[0].isIntersecting) { io.disconnect(); show(year); }
        }, { threshold: 0.35 });
        io.observe(graph);
      } else {
        show(year);
      }
    })
    .catch(function () {
      document.getElementById('gh-title').innerHTML = 'Contributions in ' + year;
      document.getElementById('gh-note').innerHTML = 'The graph didn’t load. <a href="https://github.com/' + USER + '">See it on GitHub</a>.';
    });
})();

/* ---------- Accordion sections ----------
   Apps, Web3 and Guide start closed. They are open in the HTML, so the page
   still reads fine without JavaScript. Nav links open the section they point at. */
(function folds() {
  var btns = Array.prototype.slice.call(document.querySelectorAll('.fold-btn'));
  if (!btns.length) return;
  function set(btn, open, animate) {
    var body = document.getElementById(btn.getAttribute('aria-controls'));
    btn.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    if (!open) return;
    if (animate) { body.classList.remove('is-in'); void body.offsetWidth; body.classList.add('is-in'); }
    window.dispatchEvent(new Event('resize'));   // the carousel and pixel art measure themselves
  }
  btns.forEach(function (b) {
    set(b, false);
    b.addEventListener('click', function () { set(b, b.getAttribute('aria-expanded') !== 'true', true); });
  });
  function openFromHash() {
    var sec = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    var b = sec && sec.querySelector('.fold-btn');
    if (b && b.getAttribute('aria-expanded') !== 'true') set(b, true, false);
  }
  window.addEventListener('hashchange', openFromHash);
  // Clicking a link to the hash you are already on doesn't fire hashchange
  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function () { setTimeout(openFromHash, 0); });
  });
  openFromHash();
})();

/* ---------- Travel: hovering a flag lights up its pin on the map ---------- */
(function travel() {
  var map = document.querySelector('.travel-map');
  if (!map) return;
  // Pins further south sit in front, so the crowd over Europe overlaps like real pins
  Array.prototype.forEach.call(map.querySelectorAll('.pin'), function (p) { p.style.zIndex = Math.round(parseFloat(p.style.top)); });
  document.querySelectorAll('.flag-grid li').forEach(function (li) {
    var pin = map.querySelector('.pin[data-c="' + li.dataset.c + '"]');
    if (!pin) return;
    li.addEventListener('mouseenter', function () { pin.classList.add('is-hot'); });
    li.addEventListener('mouseleave', function () { pin.classList.remove('is-hot'); });
  });
})();

/* ---------- Posts: "On this page" rail that tracks where you are ---------- */
(function postToc() {
  var article = document.querySelector('.post article');
  var prose = article && article.querySelector('.prose');
  if (!prose) return;
  var heads = Array.prototype.slice.call(prose.querySelectorAll('h2'));
  if (heads.length < 3) return;

  var aside = document.createElement('aside');
  aside.className = 'toc-rail';
  aside.setAttribute('aria-label', 'On this page');
  aside.innerHTML = '<div class="toc-top"><span>On this page</span><span class="toc-pct">0%</span></div>' +
    '<div class="toc-scroll"><ol class="toc-list"><span class="toc-fill" aria-hidden="true"></span></ol></div>';
  var list = aside.querySelector('.toc-list');
  var fill = aside.querySelector('.toc-fill');
  var pct = aside.querySelector('.toc-pct');
  var scroller = aside.querySelector('.toc-scroll');

  var items = heads.map(function (h, i) {
    if (!h.id) {
      h.id = h.textContent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section-' + (i + 1);
    }
    var num = h.querySelector('.phase');
    var label = Array.prototype.filter.call(h.childNodes, function (n) { return n !== num; })
      .map(function (n) { return n.textContent; }).join('').trim();
    var li = document.createElement('li');
    li.innerHTML = '<a href="#' + h.id + '"></a>';
    var a = li.firstChild;
    if (num) { var s = document.createElement('span'); s.className = 'toc-num'; var n = num.textContent.replace(/phase\s*/i, '').trim(); s.textContent = /^\d$/.test(n) ? '0' + n : n; a.appendChild(s); }
    a.appendChild(document.createTextNode(label));
    list.appendChild(li);
    return li;
  });

  article.parentNode.insertBefore(aside, article.nextSibling);
  document.querySelector('.post').classList.add('has-rail');

  var bar = document.createElement('div');          // thin bar for small screens
  bar.className = 'read-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);

  var current = -1, ticking = false;
  function update() {
    ticking = false;
    var vh = window.innerHeight;
    var r = prose.getBoundingClientRect();
    var p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - vh * 0.6)));
    pct.textContent = Math.round(p * 100) + '%';
    bar.style.transform = 'scaleX(' + p + ')';

    var line = vh * 0.3, idx = -1;
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].getBoundingClientRect().top <= line) idx = i; else break;
    }
    if (p >= 0.999) idx = heads.length - 1;
    if (idx !== current) {
      if (current >= 0) items[current].classList.remove('is-active');
      current = idx;
      if (idx >= 0) {
        var li = items[idx];
        li.classList.add('is-active');
        fill.style.height = (li.offsetTop + li.offsetHeight) + 'px';
        // keep the active item in view when the list is taller than the screen
        var top = li.offsetTop - scroller.scrollTop;
        if (top < 40 || top > scroller.clientHeight - 60) scroller.scrollTop = li.offsetTop - scroller.clientHeight / 2;
      } else {
        fill.style.height = '0px';
      }
    }
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
})();
