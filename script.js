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

/* ---------- A little stick figure who walks along the header line ---------- */
(function walker() {
  var head = document.querySelector('.site-head');
  if (!head) return;
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var el = document.createElement('span');
  el.className = 'walker';
  el.setAttribute('aria-hidden', 'true');
  // Drawn like a pencil sketch: a head that doesn't quite close, bent limbs, a faint second pass
  // on each line, and a filter that wobbles the lines a little ("boiling", like hand-drawn animation)
  el.innerHTML =
    '<svg viewBox="0 0 20 40">' +
      '<defs><filter id="w-sketch" x="-30%" y="-15%" width="160%" height="130%">' +
        '<feTurbulence type="turbulence" baseFrequency="0.22" numOctaves="1" seed="1"/>' +
        '<feDisplacementMap in="SourceGraphic" scale="1.1" xChannelSelector="R" yChannelSelector="G"/>' +
      '</filter></defs>' +
      '<g class="w-flip"><g class="w-body" filter="url(#w-sketch)">' +
        '<path d="M10.8 1.3C7 .9 5.1 4 5.5 6.6c.4 2.9 3.6 4.3 6.1 3.3 2.6-1.1 3.2-4.3 2-6.3-.8-1.4-2.6-2.1-4.3-1.7"/>' +
        '<path class="w-pass" d="M9.6 1.9C6.6 2.2 5.6 5.3 6.4 7.4c.9 2.2 3.8 2.6 5.6 1.6"/>' +
        '<path d="M10.1 10.3c.5 3.9-.6 8.9-.1 13.9"/>' +
        '<path class="w-pass" d="M9.6 11.2c.4 4.1.2 8.4.7 12.6"/>' +
        '<g class="w-arm w-arm--a"><path d="M10 13c-.4 3 .5 6.1.1 9.1"/><path class="w-pass" d="M10.4 13.6c0 2.8.1 5.6-.5 8"/></g>' +
        '<g class="w-arm w-arm--b"><path d="M10 13c.5 3.1-.3 6 .2 9"/><path class="w-pass" d="M9.6 13.8c.2 2.7.5 5.4 0 7.7"/></g>' +
        '<g class="w-leg w-leg--a"><path d="M10 24c.5 4.6-.4 9.2.2 13.9"/><path class="w-pass" d="M10.5 24.8c.1 4.2.3 8.4-.4 12.6"/></g>' +
        '<g class="w-leg w-leg--b"><path d="M10 24c-.4 4.7.5 9.3-.1 13.9"/><path class="w-pass" d="M9.5 24.9c.2 4.1-.4 8.3.3 12.4"/></g>' +
      '</g></g>' +
    '</svg>';
  head.appendChild(el);
  var flip = el.querySelector('.w-flip');
  var noise = el.querySelector('feTurbulence'), seed = 1, lastBoil = 0;

  var W = 19, SPEED = 26;                 // px wide, px per second
  var x, dir = -1, mode = 'walk', until = 0, last = 0, raf = 0;

  function width() { return head.clientWidth - W; }
  function place() {
    el.style.transform = 'translateX(' + x.toFixed(1) + 'px)';
    flip.style.transform = dir < 0 ? 'scaleX(-1)' : '';
  }
  function set(next, ms) {
    mode = next;
    until = performance.now() + ms;
    el.classList.toggle('is-walking', next === 'walk');
    el.classList.toggle('is-waving', next === 'wave');
  }
  // Walk for a while, then stand or wave for a moment, then walk again (sometimes the other way)
  function nextMove() {
    if (mode !== 'walk') { if (Math.random() < 0.35) dir = -dir; set('walk', 4000 + Math.random() * 6000); return; }
    set(Math.random() < 0.35 ? 'wave' : 'stand', 1400 + Math.random() * 1800);
  }

  function tick(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (now > until) nextMove();
    if (now - lastBoil > 125) { lastBoil = now; seed = seed % 4 + 1; noise.setAttribute('seed', seed); }
    if (mode === 'walk') {
      x += dir * SPEED * dt;
      var max = width();
      if (x <= 0) { x = 0; dir = 1; }
      if (x >= max) { x = max; dir = -1; }
    }
    place();
    raf = requestAnimationFrame(tick);
  }
  function run(on) {
    if (still) return;
    if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  x = width() * 0.62;
  place();
  if (still) return;
  set('walk', 3000 + Math.random() * 4000);
  run(true);
  document.addEventListener('visibilitychange', function () { run(!document.hidden); });
  window.addEventListener('resize', function () { x = Math.min(x, width()); place(); });

  // Click him and he hops
  el.addEventListener('click', function () {
    el.classList.remove('is-jumping');
    void el.offsetWidth;                  // restart the animation
    el.classList.add('is-jumping');
  });
  el.addEventListener('animationend', function (e) { if (e.animationName === 'w-jump') el.classList.remove('is-jumping'); });
})();

/* ---------- Home: fold the longer "about" to two lines, with a Read more ---------- */
(function aboutFold() {
  var box = document.querySelector('.about');
  if (!box) return;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'about-more';
  btn.setAttribute('aria-controls', box.id);
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<span>Read more</span><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  box.parentNode.insertBefore(btn, box.nextSibling);
  var label = btn.firstChild;

  function folded() { return parseFloat(getComputedStyle(box).lineHeight) * 2.6; }   // two lines and a peek of the third
  box.classList.add('is-folded');
  box.style.maxHeight = folded() + 'px';

  btn.addEventListener('click', function () {
    var open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    label.textContent = open ? 'Read less' : 'Read more';
    if (open) {
      box.classList.add('is-open');
      box.style.maxHeight = box.scrollHeight + 'px';
    } else {
      box.style.maxHeight = box.scrollHeight + 'px';
      void box.offsetHeight;                       // start from the real height, then fold
      box.classList.remove('is-open');
      box.style.maxHeight = folded() + 'px';
    }
  });
  // once open, let it grow or shrink with the window
  box.addEventListener('transitionend', function () { if (btn.getAttribute('aria-expanded') === 'true') box.style.maxHeight = 'none'; });
})();

/* ---------- Work and Writing: little demo pics in the margin, with pen arrows pointing at them ----------
   Wide screens: the pics sit in the right margin and arrows draw themselves from each row out
   to them. Narrower screens with a mouse: the pics follow the pointer over a row.
   Phones: nothing, the rows stay as they are. */
var PEEK_DIR = 'assets/peek/';
var PEEK_DATA = {
  suppertime: { kind: 'phone', icon: 'assets/logos/suppertime.png', loop: true,
    shots: ['suppertime-02-flags', 'suppertime-01-find-friends', 'suppertime-05-travel-receipt'] },
  mirante: { kind: 'phone', icon: 'assets/logos/mirante.png', loop: true,
    shots: ['mirante-02-zoom-in', 'mirante-01-under-24-hours', 'mirante-03-camera-only'] },
  markit: { kind: 'web', icon: 'assets/logos/markit.png', loop: false,
    shots: ['markit-02-reader-themes', 'markit-01-calm-library'] },
  currency: { kind: 'phone', icon: 'assets/logos/currency.png', loop: false,
    shots: ['currency-06-dark-mode', 'currency-01-every-currency', 'currency-02-calculator'] },
  // blog posts: their banner, one each
  'mobile-cooked': { kind: 'banner', tilt: -3, loop: false, shots: ['blog-mobile-cooked'] },
  'ios-playbook': { kind: 'banner', tilt: 2.5, loop: true, shots: ['blog-ios-playbook'] },
  'ios-revenue': { kind: 'banner', tilt: -2, loop: false, shots: ['blog-ios-revenue'] },
  'europe-ios': { kind: 'banner', tilt: 3, loop: false, shots: ['blog-europe-ios'] }
};
peeks(document.querySelector('[aria-labelledby="work"]'), [-34, -10, -4, 0]);
peeks(document.querySelector('[aria-labelledby="writing"]'), [-14, -6, -2, 0]);

// OFFSET: how far above or below its row each stack wants to sit
function peeks(section, OFFSET) {
  var rows = section ? Array.prototype.slice.call(section.querySelectorAll('[data-peek]')) : [];
  if (!rows.length) return;
  var DATA = PEEK_DATA, P = PEEK_DIR;
  var NS = 'http://www.w3.org/2000/svg';
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

  section.classList.add('has-peeks');
  var layer = document.createElement('div');
  layer.className = 'peeks peeks--off';
  layer.setAttribute('aria-hidden', 'true');
  var svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'peek-lines');
  svg.innerHTML = '<g></g>';
  var lines = svg.querySelector('g');
  layer.appendChild(svg);
  section.appendChild(layer);

  var items = rows.map(function (row, i) {
    var d = DATA[row.dataset.peek];
    if (!d) return null;
    var link = row.querySelector('.r-main a');
    var a = document.createElement('a');
    a.className = 'peek peek--' + d.kind;
    a.href = link ? link.href : '#';
    if (link && link.target === '_blank') { a.target = '_blank'; a.rel = 'noopener'; }
    if (d.tilt) a.style.setProperty('--tilt', d.tilt + 'deg');
    a.tabIndex = -1;
    a.style.setProperty('--i', i);
    var html = '<span class="peek-in">';
    d.shots.forEach(function (s, j) {
      html += '<img class="peek-shot" style="--j:' + j + '" src="' + P + s + '.webp" alt="" loading="lazy" decoding="async" draggable="false">';
    });
    if (d.icon) html += '<img class="peek-icon" src="' + d.icon + '" alt="" loading="lazy" decoding="async" draggable="false">';
    a.innerHTML = html + '</span>';
    layer.appendChild(a);
    var g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'peek-arrow');
    g.style.setProperty('--i', i);
    g.innerHTML = '<path class="pa-body"/><path class="pa-head"/>';
    lines.appendChild(g);
    return { row: row, el: a, arrow: g, body: g.firstChild, head: g.lastChild, d: d, i: i, pts: null, wings: null };
  }).filter(Boolean);

  // A tiny seeded random, so each arrow keeps its shape between layouts
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function f(n) { return n.toFixed(2); }

  // The centre line: a lazy curve from (x0, y0) to (x1, y1), with an optional round loop in it
  function curve(x0, y0, x1, y1, loop, rand) {
    var dx = x1 - x0, dy = y1 - y0;
    var c1x = x0 + dx * 0.42, c1y = y0 - 4 - rand() * 8;
    var c2x = x1 - dx * 0.38, c2y = y1 - dy * 0.25;
    var len = Math.hypot(dx, dy) * 1.1 + 1;
    var span = Math.min(0.4, 34 / len), ta = 0.3 + rand() * 0.08;
    var pts = [], N = 90;
    for (var k = 0; k <= N; k++) {
      var t = k / N, u = 1 - t;
      var x = u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1;
      var y = u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1;
      if (loop && t > ta && t < ta + span) {
        var s = (t - ta) / span, L = span * len;
        var tx = 3 * u * u * (c1x - x0) + 6 * u * t * (c2x - c1x) + 3 * t * t * (x1 - c2x);
        var ty = 3 * u * u * (c1y - y0) + 6 * u * t * (c2y - c1y) + 3 * t * t * (y1 - c2y);
        var m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
        var along = L * 0.5 * Math.sin(2 * Math.PI * s), up = L * 0.42 * (1 - Math.cos(2 * Math.PI * s));
        x += tx * along + ty * up;
        y += ty * along - tx * up;
      }
      pts.push([x, y]);
    }
    return pts;
  }
  // Catmull-Rom through the points, as cubic Béziers (no leading M)
  function spline(p) {
    var d = '';
    for (var k = 0; k < p.length - 1; k++) {
      var a = p[k - 1] || p[k], b = p[k], c = p[k + 1], e = p[k + 2] || c;
      d += 'C' + f(b[0] + (c[0] - a[0]) / 6) + ' ' + f(b[1] + (c[1] - a[1]) / 6) + ' ' +
        f(c[0] - (e[0] - b[0]) / 6) + ' ' + f(c[1] - (e[1] - b[1]) / 6) + ' ' + f(c[0]) + ' ' + f(c[1]);
    }
    return d;
  }
  // A pen stroke: the outline of the centre line at a width that follows the pen's pressure,
  // with round ends. width(t) gives the half width at t (0..1 along the whole line).
  function stroke(p, width, upto) {
    var n = Math.max(2, Math.round((p.length - 1) * upto) + 1), L = [], R = [], hw = 0;
    for (var k = 0; k < n; k++) {
      var a = p[Math.max(0, k - 1)], c = p[Math.min(p.length - 1, k + 1)];
      var tx = c[0] - a[0], ty = c[1] - a[1], m = Math.hypot(tx, ty) || 1;
      hw = width(k / (p.length - 1));
      L.push([p[k][0] - ty / m * hw, p[k][1] + tx / m * hw]);
      R.push([p[k][0] + ty / m * hw, p[k][1] - tx / m * hw]);
    }
    var hw0 = width(0);
    R.reverse();
    return 'M' + f(L[0][0]) + ' ' + f(L[0][1]) + spline(L) +
      'A' + f(hw) + ' ' + f(hw) + ' 0 0 0 ' + f(R[0][0]) + ' ' + f(R[0][1]) + spline(R) +
      'A' + f(hw0) + ' ' + f(hw0) + ' 0 0 0 ' + f(L[0][0]) + ' ' + f(L[0][1]) + 'Z';
  }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  // Pressure: lands light, presses in, eases off a little toward the tip
  function bodyWidth(t) {
    var inn = clamp01(t / 0.14), out = clamp01((1 - t) / 0.2);
    return 0.35 + 0.75 * (inn * inn * (3 - 2 * inn)) * (0.75 + 0.25 * out) + 0.06 * Math.sin(t * 9);
  }
  function wingWidth(t) { return 0.95 - 0.6 * t; }

  function shape(it, x0, y0, x1, y1, seed) {
    var rand = rng(seed * 7919 + 11);
    it.pts = curve(x0, y0, x1, y1, it.d.loop, rand);
    var end = it.pts[it.pts.length - 1], back = it.pts[it.pts.length - 6];
    var ang = Math.atan2(end[1] - back[1], end[0] - back[0]);
    // two short flicks, each a touch curved, like a quick pen arrowhead
    it.wings = [[-0.52, 10], [0.5, 8.5]].map(function (w, j) {
      var a = ang + Math.PI + w[0], bow = j ? -0.12 : 0.12, out = [];
      for (var k = 0; k <= 8; k++) {
        var t = k / 8, aa = a + bow * Math.sin(t * Math.PI);
        out.push([end[0] + Math.cos(aa) * w[1] * t, end[1] + Math.sin(aa) * w[1] * t]);
      }
      return out;
    });
  }
  function render(it, pBody, pHead) {
    if (!it.pts) return;
    it.body.setAttribute('d', pBody > 0 ? stroke(it.pts, bodyWidth, pBody) : '');
    it.head.setAttribute('d', pHead > 0 ? stroke(it.wings[0], wingWidth, pHead) + stroke(it.wings[1], wingWidth, clamp01(pHead * 1.15 - 0.15)) : '');
  }

  var mode = 'off', drawn = false, animating = false;

  function setMode(next) {
    mode = next;
    layer.classList.remove('peeks--side', 'peeks--float', 'peeks--off');
    layer.classList.add('peeks--' + next);
  }

  function layout() {
    var sr = section.getBoundingClientRect();
    var W = section.clientWidth;
    var gutter = document.documentElement.clientWidth - sr.right;
    if (gutter >= 240) setMode('side');
    else setMode(finePointer.matches && window.innerWidth > 720 ? 'float' : 'off');
    if (mode !== 'side') { items.forEach(function (it) { it.pts = null; render(it, 0, 0); it.body.removeAttribute('d'); it.head.removeAttribute('d'); }); return; }

    var arm = Math.max(40, Math.min(110, gutter - 230));
    var hotScale = Math.max(1.15, Math.min(1.45, (gutter - arm - 24) / 150));
    layer.style.setProperty('--hot-scale', hotScale.toFixed(2));
    var prevBottom = -Infinity, maxY = section.offsetHeight;
    items.forEach(function (it, k) {
      var meta = it.row.querySelector('.r-meta') || it.row;
      var mr = meta.getBoundingClientRect();
      var y0 = mr.top + mr.height / 2 - sr.top;
      var w = it.el.offsetWidth, h = it.el.offsetHeight;
      var top = Math.max(y0 - h / 2 + (OFFSET[k] || 0), prevBottom - 6);
      var left = W + arm + (k % 2 ? 30 : 0);              // a zigzag, so overlapping stacks read as a collage down the margin
      prevBottom = top + h;
      maxY = Math.max(maxY, prevBottom);
      it.el.style.left = left + 'px';
      it.el.style.top = top + 'px';
      var ey = top + Math.min(h * 0.5, Math.max(14, y0 - top + 10));
      shape(it, W + 10, y0, left - 12, ey, k + 1);
      if (drawn && !animating) render(it, 1, 1);
    });
    svg.setAttribute('width', W + gutter);
    svg.setAttribute('height', maxY + 20);
  }

  // Hover a row (or its pics): the arrow turns orange and the pics fan out
  var hot = null;
  function setHot(it) {
    if (hot === it) return;
    if (hot) { hot.el.classList.remove('is-hot'); hot.arrow.classList.remove('is-hot'); hot.row.classList.remove('is-peeking'); }
    hot = it;
    if (it) { it.el.classList.add('is-hot'); it.arrow.classList.add('is-hot'); if (mode === 'side') it.row.classList.add('is-peeking'); }
  }
  function follow(it, e) {
    if (mode !== 'float') return;
    var sr = section.getBoundingClientRect();
    var w = it.el.offsetWidth * 1.4, h = it.el.offsetHeight;
    var x = Math.min(e.clientX - sr.left + 22, section.clientWidth - w);
    it.el.style.left = x + 'px';
    it.el.style.top = (e.clientY - sr.top - h - 16) + 'px';
  }
  items.forEach(function (it) {
    it.row.addEventListener('mouseenter', function (e) {
      if (mode === 'float') { it.el.style.transition = 'none'; follow(it, e); void it.el.offsetWidth; it.el.style.transition = ''; }
      setHot(it);
    });
    it.row.addEventListener('mousemove', function (e) { follow(it, e); });
    it.row.addEventListener('mouseleave', function () { if (hot === it) setHot(null); });
    it.row.addEventListener('focusin', function () { if (mode === 'side') setHot(it); });
    it.row.addEventListener('focusout', function () { if (hot === it) setHot(null); });
    it.el.addEventListener('mouseenter', function () { if (mode === 'side') setHot(it); });
    it.el.addEventListener('mouseleave', function () { if (hot === it) setHot(null); });
  });

  // Draw the arrows once the Work list comes into view
  function draw() {
    if (drawn) return;
    drawn = true;
    layer.classList.add('is-drawn');
    if (still) { items.forEach(function (it) { render(it, 1, 1); }); }
    else {
      animating = true;
      var t0 = performance.now(), GAP = 280, BODY = 850, HEAD = 260;
      (function frame() {
        var now = performance.now(), done = true;     // the clock, not the frame time, so it always finishes
        items.forEach(function (it, k) {
          var t = now - t0 - 100 - k * GAP;
          var pb = ease(clamp01(t / BODY)), ph = ease(clamp01((t - BODY + 40) / HEAD));
          if (ph < 1) done = false;
          render(it, pb, ph);
        });
        if (done) animating = false; else requestAnimationFrame(frame);
      })();
    }
    setTimeout(function () { layer.classList.add('is-settled'); }, still ? 0 : items.length * 280 + 1600);
  }

  var queued = false;
  function relayout() { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; layout(); }); } }
  layout();
  window.addEventListener('resize', relayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
  if (finePointer.addEventListener) finePointer.addEventListener('change', relayout);

  if (still || !('IntersectionObserver' in window)) { draw(); return; }
  var io = new IntersectionObserver(function (entries) {
    if (entries[0].isIntersecting) { io.disconnect(); setTimeout(draw, 350); }
  }, { threshold: 0.35 });
  io.observe(section);
}
