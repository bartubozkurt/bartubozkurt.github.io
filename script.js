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
