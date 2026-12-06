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
