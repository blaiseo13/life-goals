// Life Goals Calendar - reading goal (v1). One codebase for phone and computer.
// Data access goes through window.LGCStore (store-demo.js or store-firebase.js).
(function () {
  'use strict';
  var S = window.LGCStore;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var state = { user: null, profile: null, books: [], logs: [], friends: [], tab: 'today', calMonth: null, selDay: null, shelfYear: null };

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseIso(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function mdy(s) { if (!s) return ''; var d = typeof s === 'string' ? parseIso(s) : new Date(s); return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + '/' + String(d.getFullYear()).slice(2); }
  function today() { return iso(new Date()); }
  function rid(n) { var a = new Uint8Array(n || 16), c = 'abcdefghijkmnpqrstuvwxyz23456789', o = ''; crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) o += c[a[i] % c.length]; return o; }
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  function initials(name) { return (name || '?').split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }
  function hash(s) { var h = 0; s = s || ''; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, 2600); }
  function fail(e) { console.error(e); toast(e && e.code === 'permission-denied' ? 'Not allowed: ' + e.message : 'Something went wrong: ' + (e && e.message || e)); }

  var COVER_COLORS = [['#7C2D12', '#C2410C'], ['#1E3A8A', '#3B82F6'], ['#14532D', '#16A34A'], ['#581C87', '#9333EA'], ['#7F1D1D', '#DC2626'], ['#134E4A', '#0D9488'], ['#713F12', '#CA8A04'], ['#312E81', '#6366F1']];
  function coverHtml(b, size) {
    var cls = 'cover' + (size ? ' ' + size : '');
    var c = COVER_COLORS[hash(b.title) % COVER_COLORS.length];
    var gen = '<div class="' + cls + ' gen" style="background:linear-gradient(160deg,' + c[1] + ',' + c[0] + ')"><div class="ct">' + esc(b.title) + '</div><div class="ca">' + esc(b.author || '') + '</div></div>';
    if (!b.coverUrl) return gen;
    return '<div class="' + cls + '"><img src="' + esc(b.coverUrl) + '" alt="" loading="lazy" data-gen="' + esc(gen) + '" onerror="this.parentNode.outerHTML=this.dataset.gen"></div>';
  }
  function avatar(name, photo) { return '<span class="avatar">' + (photo ? '<img src="' + esc(photo) + '" alt="">' : esc(initials(name))) + '</span>'; }

  // ---------- goal math ----------
  function periodStart(goal) { var n = new Date(); return goal.period === 'month' ? new Date(n.getFullYear(), n.getMonth(), 1) : new Date(n.getFullYear(), 0, 1); }
  function periodEnd(goal) { var n = new Date(); return goal.period === 'month' ? new Date(n.getFullYear(), n.getMonth() + 1, 1) : new Date(n.getFullYear() + 1, 0, 1); }
  function progress() {
    var g = state.profile.goal, s = iso(periodStart(g)), e = iso(periodEnd(g));
    var finished = state.books.filter(function (b) { return b.status === 'finished' && b.finishedAt >= s && b.finishedAt < e; })
      .sort(function (a, b) { return a.finishedAt < b.finishedAt ? -1 : 1; });
    var pages = state.logs.filter(function (l) { return l.date >= s && l.date < e; }).reduce(function (t, l) { return t + (+l.pages || 0); }, 0);
    var done = g.type === 'books' ? finished.length : pages;
    return { goal: g, done: done, finished: finished, pages: pages, pct: g.target ? Math.min(1, done / g.target) : 0 };
  }
  // Pace lives ONLY in the collapsed "Progress details" panel; never on the banner, ring, toasts or friend cards.
  // It counts from the later of the period start and the day the user joined / last set the goal, so nobody starts "behind".
  function paceInfo() {
    var p = progress(), g = p.goal, pe = periodEnd(g), now = Date.now();
    var start = Math.max(+periodStart(g), +(state.profile.createdAt || 0), +(g.setAt || 0));
    var startDay = new Date(start); startDay.setHours(0, 0, 0, 0);
    var days = Math.max(0, (now - startDay) / 864e5), total = Math.max(1, (pe - startDay) / 864e5);
    var left = Math.max(0, g.target - p.done), daysLeft = Math.max(1, (pe - now) / 864e5);
    var endLabel = mdy(new Date(+pe - 864e5));
    return { p: p, startLabel: mdy(startDay), endLabel: endLabel, early: days < 7,
      projected: days > 0 ? p.done * total / days : 0, left: left,
      perWeek: left / (daysLeft / 7), perMonth: left / (daysLeft / 30.44) };
  }
  function unitWord(g, n) { return g.type === 'books' ? (n === 1 ? 'book' : 'books') : 'pages'; }
  function periodWord(g) { return g.period === 'month' ? 'this month' : 'in ' + new Date().getFullYear(); }

  // ---------- shared doc (what friends see) ----------
  function publishShared() {
    var p = progress();
    var doc = {
      name: state.profile.name || state.user.name, photo: state.user.photo || '',
      reading: state.books.filter(function (b) { return b.status === 'reading'; }).slice(0, 4).map(function (b) {
        return { title: b.title, author: b.author || '', coverUrl: b.coverUrl || '', currentPage: +b.currentPage || 0, pages: +b.pages || 0 };
      }),
      goal: { type: p.goal.type, target: p.goal.target, period: p.goal.period, done: p.done },
      updatedAt: Date.now()
    };
    return S.set('shared/' + state.user.uid, doc).catch(fail);
  }

  // ---------- load ----------
  function load() {
    var u = state.user.uid;
    return Promise.all([S.get('users/' + u), S.list('users/' + u + '/books'), S.list('users/' + u + '/logs')]).then(function (r) {
      state.profile = r[0] || { name: state.user.name, goal: { type: 'books', target: 12, period: 'year' }, createdAt: Date.now() };
      if (!r[0]) S.set('users/' + u, state.profile).catch(fail);
      state.books = r[1]; state.logs = r[2];
      return loadFriends();
    });
  }
  function loadFriends() {
    var u = state.user.uid;
    return S.list('users/' + u + '/friends').then(function (list) {
      return Promise.all(list.map(function (f) {
        return S.get('shared/' + f.id).then(function (sh) { return { uid: f.id, name: (sh && sh.name) || f.name, shared: sh }; }, function () { return { uid: f.id, name: f.name, shared: null }; });
      }));
    }).then(function (fr) { state.friends = fr; });
  }

  // ---------- hero: constellations (look C) ----------
  // Shapes traced from real constellations (approximate, for decoration).
  var CONST = [
    { name: 'Big Dipper', pts: [[0, .35], [.17, .22], [.31, .2], [.46, .3], [.5, .6], [.82, .66], [.88, .32]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
    { name: 'Cassiopeia', pts: [[0, .3], [.25, .78], [.5, .45], [.75, .82], [1, .2]], lines: [[0, 1], [1, 2], [2, 3], [3, 4]] },
    { name: 'Orion', pts: [[.2, .08], [.75, .16], [.38, .5], [.5, .47], [.62, .44], [.28, .92], [.82, .86]], lines: [[0, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6]] },
    { name: 'Lyra', pts: [[.5, .05], [.32, .38], [.62, .42], [.28, .88], [.58, .92]], lines: [[0, 1], [0, 2], [1, 2], [1, 3], [2, 4], [3, 4]] },
    { name: 'Crux', pts: [[.5, 0], [.5, 1], [.12, .45], [.86, .38]], lines: [[0, 1], [2, 3]] },
    { name: 'Leo', pts: [[.2, .8], [.22, .55], [.3, .38], [.25, .18], [.4, .08], [.7, .45], [.96, .66], [.72, .74]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [6, 7], [7, 0]] }
  ];
  function drawSky() {
    var p = progress(), g = p.goal;
    var total = g.type === 'books' ? Math.max(1, Math.min(g.target, 120)) : 20;
    var lit = g.type === 'books' ? Math.min(p.done, total) : Math.floor(p.pct * total);
    var titles = p.finished.map(function (b) { return b.title; });
    // Pick constellations until we have enough stars; extra stars beyond the 36 become a scattered field.
    var boxes = [], count = 0, ci = 0;
    while (count < total && ci < CONST.length) { boxes.push(CONST[ci]); count += CONST[ci].pts.length; ci++; }
    var W = 165, H = 190, width = Math.max(560, boxes.length * W + 20), out = [];
    // background twinkles
    var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < 70; i++) {
      var x = rnd() * width, y = rnd() * H, r = rnd() + .3;
      out.push('<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="#fff" opacity="' + (.15 + (i % 5) / 12).toFixed(2) + '"/>');
    }
    var n = 0, starsSvg = [], linesSvg = [], labels = [];
    boxes.forEach(function (c, bi) {
      var ox = 20 + bi * W, oy = 22, bw = W - 40, bh = H - 60;
      var idx0 = n, pos = c.pts.map(function (pt) { return [ox + pt[0] * bw, oy + pt[1] * bh]; });
      var inGoal = c.pts.map(function (_, k) { return idx0 + k < total; });
      var isLit = c.pts.map(function (_, k) { return idx0 + k < lit; });
      c.lines.forEach(function (l) {
        if (!inGoal[l[0]] || !inGoal[l[1]]) return;
        var on = isLit[l[0]] && isLit[l[1]];
        linesSvg.push('<line x1="' + pos[l[0]][0].toFixed(1) + '" y1="' + pos[l[0]][1].toFixed(1) + '" x2="' + pos[l[1]][0].toFixed(1) + '" y2="' + pos[l[1]][1].toFixed(1) + '" stroke="' + (on ? '#FDE68A' : '#A5B4FC') + '" stroke-width="' + (on ? 1.6 : 1) + '" opacity="' + (on ? .9 : .3) + '"' + (on ? '' : ' stroke-dasharray="3 4"') + '/>');
      });
      pos.forEach(function (pt, k) {
        if (!inGoal[k]) return;
        var t = g.type === 'books' && isLit[k] ? titles[idx0 + k] : '';
        starsSvg.push(isLit[k]
          ? '<circle class="star lit" cx="' + pt[0].toFixed(1) + '" cy="' + pt[1].toFixed(1) + '" r="5" fill="#FDE68A"><title>' + esc(t || 'Done') + '</title></circle>'
          : '<circle class="star" cx="' + pt[0].toFixed(1) + '" cy="' + pt[1].toFixed(1) + '" r="3.5" fill="none" stroke="#C7D2FE" stroke-width="1.2" opacity=".8"/>');
      });
      var full = isLit.filter(Boolean).length === c.pts.length;
      labels.push('<text class="cname" x="' + (ox + bw / 2) + '" y="' + (H - 14) + '" text-anchor="middle"' + (full ? ' style="fill:#FDE68A"' : '') + '>' + c.name + (full ? ' ✓' : '') + '</text>');
      n += c.pts.length;
    });
    // Extra goal stars (goals over 36 books)
    for (var k = n; k < total; k++) {
      var ex = 20 + rnd() * (width - 40), ey = 12 + rnd() * (H - 50), on = k < lit;
      starsSvg.push('<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="' + (on ? 4 : 2.5) + '" fill="' + (on ? '#FDE68A' : 'none') + '" stroke="#C7D2FE" stroke-width="' + (on ? 0 : 1) + '"/>');
    }
    var sky = $('#sky');
    sky.setAttribute('viewBox', '0 0 ' + width + ' ' + H);
    sky.style.minWidth = Math.min(width, 900) + 'px';
    sky.innerHTML = out.join('') + linesSvg.join('') + starsSvg.join('') + labels.join('');
    // ring
    var R = 46, C = 2 * Math.PI * R, pct = p.pct;
    $('#ring').innerHTML = '<svg width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="' + R + '" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="10"/>' +
      '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="#FDE68A" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - pct)).toFixed(1) + '" transform="rotate(-90 60 60)" style="transition:stroke-dashoffset .8s"/>' +
      '<text x="60" y="58" text-anchor="middle" fill="#fff" font-size="24" font-weight="800">' + Math.round(pct * 100) + '%</text>' +
      '<text x="60" y="76" text-anchor="middle" fill="#C7D2FE" font-size="11">of goal</text></svg>';
    $('#heroText').innerHTML = '<b>' + fmt(p.done) + ' of ' + fmt(g.target) + '</b> ' + unitWord(g, g.target) + ' ' + periodWord(g) + (p.done >= g.target ? '<br><span class="pace done">Goal reached 🎉</span>' : '');
  }

  // ---------- views ----------
  function demoBar() {
    return S.mode === 'demo' ? '<div class="demo-bar"><span><b>Demo mode.</b> Sample data, saved only in this browser. Friend A is a made-up friend.</span><button class="btn ghost sm" data-act="reset-demo">Reset demo</button></div>' : '';
  }
  function renderToday() {
    var reading = state.books.filter(function (b) { return b.status === 'reading'; });
    var g = state.profile.goal, p = progress();
    var thisWeek = (function () { var d = new Date(); d.setDate(d.getDate() - 6); var s = iso(d); return state.logs.filter(function (l) { return l.date >= s; }).reduce(function (t, l) { return t + (+l.pages || 0); }, 0); })();
    var h = demoBar();
    h += '<div class="chips"><div class="stat"><b>' + fmt(thisWeek) + '</b><span>pages, 7 days</span></div><div class="stat"><b>' + streak() + '</b><span>day streak</span></div><div class="stat"><b>' + p.finished.length + '</b><span>finished ' + periodWord(g) + '</span></div></div>';
    h += '<div class="sec-head"><h2>Now reading</h2><button class="btn primary" data-act="add-book">+ Add a book</button></div>';
    if (!reading.length) h += '<div class="card empty"><div class="big">📖</div><p>No book on the go. Add one to start your streak.</p></div>';
    h += '<div class="grid2">' + reading.map(function (b) {
      var pct = b.pages ? Math.min(100, Math.round(100 * (b.currentPage || 0) / b.pages)) : 0;
      return '<div class="paper book">' + coverHtml(b) + '<div class="info"><h3>' + esc(b.title) + '</h3><div class="by">' + esc(b.author || 'Unknown author') + '</div>' +
        '<div class="bar"><i style="width:' + pct + '%"></i></div><div class="bar-label"><span>Page ' + fmt(b.currentPage || 0) + (b.pages ? ' of ' + fmt(b.pages) : '') + '</span><span>' + (b.pages ? pct + '%' : '') + '</span></div>' +
        '<div class="actions"><button class="btn primary sm" data-act="log" data-id="' + b.id + '">Log reading</button><button class="btn green sm" data-act="finish" data-id="' + b.id + '">Finished</button><button class="btn ghost sm" data-act="edit-book" data-id="' + b.id + '">Edit</button></div></div></div>';
    }).join('') + '</div>';
    h += '<div class="card" style="margin-top:16px"><div class="goal-row"><div class="txt"><h3>Your goal: ' + fmt(g.target) + ' ' + unitWord(g, g.target) + ' ' + (g.period === 'month' ? 'a month' : 'a year') + '</h3><div class="muted">' + fmt(p.done) + ' done so far.</div></div><button class="btn ghost" data-act="edit-goal">Change goal</button></div>' + paceDetails() + '</div>';
    $('#view-today').innerHTML = h;
  }
  function paceDetails() {
    var q = paceInfo(), g = q.p.goal, u = function (n) { return unitWord(g, Math.round(n)); }, rows = [];
    if (q.p.done >= g.target) rows.push('Goal reached. Everything from here is a bonus.');
    else {
      rows.push(q.early ? 'Too early to project. Check back after your first week.' : 'On pace for about ' + fmt(q.projected) + ' ' + u(q.projected) + ' by ' + q.endLabel + '.');
      rows.push('To reach ' + fmt(g.target) + ': about ' + (g.type === 'books' ? q.perMonth.toFixed(1) + ' books a month' : fmt(q.perWeek) + ' pages a week') + ' from here.');
    }
    rows.push('Counting from ' + q.startLabel + '.');
    return '<details class="pace-details"><summary>Progress details</summary><ul>' + rows.map(function (r) { return '<li>' + r + '</li>'; }).join('') + '</ul></details>';
  }
  function streak() {
    var days = {}; state.logs.forEach(function (l) { if (+l.pages > 0 || +l.minutes > 0) days[l.date] = 1; });
    var d = new Date(), n = 0; if (!days[iso(d)]) d.setDate(d.getDate() - 1);
    while (days[iso(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function renderCalendar() {
    var m = state.calMonth, y = m.getFullYear(), mo = m.getMonth();
    var first = new Date(y, mo, 1), start = new Date(first); start.setDate(1 - first.getDay());
    var byDay = {}; state.logs.forEach(function (l) { (byDay[l.date] = byDay[l.date] || []).push(l); });
    var monthLogs = state.logs.filter(function (l) { return l.date.slice(0, 7) === y + '-' + pad(mo + 1); });
    var mp = monthLogs.reduce(function (t, l) { return t + (+l.pages || 0); }, 0), mm = monthLogs.reduce(function (t, l) { return t + (+l.minutes || 0); }, 0);
    var daysRead = Object.keys(byDay).filter(function (k) { return k.slice(0, 7) === y + '-' + pad(mo + 1); }).length;
    var h = '<div class="sec-head"><div class="cal-head"><button class="btn ghost sm" data-act="mon" data-d="-1" aria-label="Previous month">‹</button><h2>' + first.toLocaleString('en-US', { month: 'long' }) + ' ' + y + '</h2><button class="btn ghost sm" data-act="mon" data-d="1" aria-label="Next month">›</button></div>' +
      '<div class="legend">Pages: <i style="background:#fff"></i>0 <i style="background:#E0E7FF"></i>1+ <i style="background:#C7D2FE"></i>20+ <i style="background:#A5B4FC"></i>35+ <i style="background:#818CF8"></i>50+</div></div>';
    h += '<div class="chips"><div class="stat"><b>' + fmt(mp) + '</b><span>pages this month</span></div><div class="stat"><b>' + daysRead + '</b><span>days read</span></div><div class="stat"><b>' + (mm / 60).toFixed(1) + ' h</b><span>' + fmt(mm) + ' minutes</span></div></div>';
    h += '<div class="paper cal">' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(function (d) { return '<div class="dow">' + d + '</div>'; }).join('');
    var t = today();
    for (var i = 0; i < 42; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      if (i === 35 && d.getMonth() !== mo) break;
      var k = iso(d), logs = byDay[k] || [], pg = logs.reduce(function (s, l) { return s + (+l.pages || 0); }, 0);
      var heat = pg >= 50 ? 4 : pg >= 35 ? 3 : pg >= 20 ? 2 : pg > 0 ? 1 : 0;
      var fin = state.books.some(function (b) { return b.finishedAt === k; });
      h += '<button class="day' + (d.getMonth() !== mo ? ' other' : '') + (k === t ? ' today' : '') + (k === state.selDay ? ' sel' : '') + (heat ? ' h' + heat : '') + '" data-act="day" data-d="' + k + '" aria-label="' + mdy(k) + ', ' + pg + ' pages"><span class="n">' + d.getDate() + (fin ? ' ⭐' : '') + '</span><span class="pg">' + (pg ? pg : '') + '</span></button>';
    }
    h += '</div>';
    var sel = state.selDay || t, sl = (byDay[sel] || []);
    h += '<div class="card day-panel" style="margin-top:16px"><div class="sec-head"><h2>' + mdy(sel) + '</h2><button class="btn primary sm" data-act="log" data-date="' + sel + '">+ Log reading</button></div>' +
      (sl.length ? '<ul>' + sl.map(function (l) {
        var b = state.books.find(function (x) { return x.id === l.bookId; }) || { title: 'Removed book' };
        return '<li>' + coverHtml(b, 'sm') + '<div class="grow"><b>' + esc(b.title) + '</b><div class="muted">' + fmt(l.pages || 0) + ' pages' + (l.minutes ? ' · ' + fmt(l.minutes) + ' min' : '') + '</div></div><button class="linkbtn" data-act="del-log" data-id="' + l.id + '">Remove</button></li>';
      }).join('') + '</ul>' : '<p class="muted">Nothing logged this day.</p>') + '</div>';
    $('#view-calendar').innerHTML = h;
  }
  function renderShelf() {
    var fin = state.books.filter(function (b) { return b.status === 'finished'; }).sort(function (a, b) { return (b.finishedAt || '') < (a.finishedAt || '') ? -1 : 1; });
    var years = Array.from(new Set(fin.map(function (b) { return (b.finishedAt || '').slice(0, 4); }))).filter(Boolean).sort().reverse();
    var yr = state.shelfYear || 'all';
    var list = yr === 'all' ? fin : fin.filter(function (b) { return (b.finishedAt || '').slice(0, 4) === yr; });
    var h = '<div class="sec-head"><h2>Finished shelf · ' + list.length + ' ' + (list.length === 1 ? 'book' : 'books') + '</h2><div class="seg" style="min-width:200px">' +
      ['all'].concat(years).map(function (y) { return '<button data-act="shelf-year" data-y="' + y + '" class="' + (y === yr ? 'on' : '') + '">' + (y === 'all' ? 'All' : y) + '</button>'; }).join('') + '</div></div>';
    if (!list.length) h += '<div class="card empty"><div class="big">📚</div><p>Books you finish land here, and light a star in your sky.</p></div>';
    else h += '<div class="card" style="padding:0"><div class="shelf">' + list.map(function (b) {
      return '<div class="item">' + coverHtml(b) + '<div class="t">' + esc(b.title) + '</div><div class="d">' + esc(b.author || '') + '</div><div class="d">Finished ' + mdy(b.finishedAt) + '</div></div>';
    }).join('') + '</div><div class="plank"></div></div>';
    $('#view-shelf').innerHTML = h;
  }
  function renderFriends() {
    var h = '<div class="grid2"><div class="stack">';
    h += '<div class="sec-head"><h2>Friends · ' + state.friends.length + '</h2></div>';
    if (!state.friends.length) h += '<div class="card empty"><div class="big">👥</div><p>No friends yet. Send an invite link.</p></div>';
    h += state.friends.map(function (f) {
      var sh = f.shared, g = sh && sh.goal;
      var reading = sh && sh.reading && sh.reading.length ? sh.reading.map(function (b) {
        var pct = b.pages ? Math.round(100 * b.currentPage / b.pages) : 0;
        return '<div class="rb">' + coverHtml(b, 'sm') + '<div style="flex:1;min-width:0"><div class="t">' + esc(b.title) + '</div><div class="a">' + esc(b.author) + '</div><div class="bar" style="margin-top:6px"><i style="width:' + pct + '%"></i></div><div class="a">Page ' + fmt(b.currentPage) + (b.pages ? ' of ' + fmt(b.pages) : '') + '</div></div></div>';
      }).join('') : '<div class="muted">Not reading anything right now.</div>';
      var gp = g && g.target ? Math.min(1, g.done / g.target) : 0, R = 20, C = 2 * Math.PI * R;
      var ring = g ? '<div style="text-align:center;flex:none"><svg width="56" height="56" viewBox="0 0 56 56"><circle cx="28" cy="28" r="' + R + '" fill="none" stroke="#E0E7FF" stroke-width="6"/><circle cx="28" cy="28" r="' + R + '" fill="none" stroke="#4F46E5" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - gp)).toFixed(1) + '" transform="rotate(-90 28 28)"/><text x="28" y="32" text-anchor="middle" font-size="11" font-weight="700" fill="#111827">' + Math.round(gp * 100) + '%</text></svg><div class="a muted" style="font-size:11px">' + fmt(g.done) + '/' + fmt(g.target) + ' ' + (g.type === 'books' ? 'books' : 'pages') + '<br>' + (g.period === 'month' ? 'this month' : 'this year') + '</div></div>' : '';
      return '<div class="card"><div class="who">' + avatar(f.name, sh && sh.photo) + esc(f.name) + '<span style="flex:1"></span><button class="linkbtn" data-act="unfriend" data-id="' + esc(f.uid) + '">Remove</button></div><div class="friend"><div class="reading">' + reading + '</div>' + ring + '</div>' +
        (sh && sh.updatedAt ? '<div class="note">As of ' + mdy(sh.updatedAt) + '</div>' : '') + '</div>';
    }).join('');
    h += '</div><div class="stack"><div class="sec-head"><h2>Invite a friend</h2></div><div class="card"><p style="margin:0">Make a link and text it to a friend. When they sign in and accept, you each see the other\'s <b>current books</b> and <b>goal progress</b>. Nothing else is shared.</p>' +
      '<button class="btn primary" data-act="make-invite" style="margin-top:12px">Make invite link</button><div id="inviteOut"></div>' +
      '<p class="note">Links work for 7 days. Anyone with the link can connect with you, so send it only to people you know.</p></div></div></div>';
    $('#view-friends').innerHTML = demoBar() + h;
  }
  function renderAll() { drawSky(); renderToday(); renderCalendar(); renderShelf(); renderFriends(); }

  // ---------- modals ----------
  function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; var f = $('#modalBody input'); if (f && window.innerWidth > 760) f.focus(); }
  function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }

  function addBookModal(existing) {
    var b = existing || {};
    openModal('<h2>' + (existing ? 'Edit book' : 'Add a book') + '</h2>' +
      (existing ? '' : '<label for="q">Search by title or author</label><input id="q" placeholder="e.g. The Hobbit" autocomplete="off"><div id="results" class="results"></div><p class="note">Search by Open Library (free). Or type the details below.</p>') +
      '<label for="bt">Title</label><input id="bt" value="' + esc(b.title || '') + '">' +
      '<div class="row"><div><label for="ba">Author</label><input id="ba" value="' + esc(b.author || '') + '"></div><div><label for="bp">Pages</label><input id="bp" type="number" min="1" inputmode="numeric" value="' + esc(b.pages || '') + '"></div></div>' +
      (existing ? '<label for="bc">Current page</label><input id="bc" type="number" min="0" inputmode="numeric" value="' + esc(b.currentPage || 0) + '">' : '') +
      '<input id="bcov" type="hidden" value="' + esc(b.coverUrl || '') + '">' +
      '<div class="form-actions">' + (existing ? '<button class="btn ghost" data-act="del-book" data-id="' + b.id + '" style="margin-right:auto;color:#DC2626">Delete</button>' : '') + '<button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-act="save-book" data-id="' + (b.id || '') + '">' + (existing ? 'Save' : 'Add to Now reading') + '</button></div>');
    var q = $('#q');
    if (q) {
      var timer, seq = 0;
      q.addEventListener('input', function () {
        clearTimeout(timer);
        var v = q.value.trim(); if (v.length < 3) { $('#results').innerHTML = ''; return; }
        timer = setTimeout(function () {
          var my = ++seq; $('#results').innerHTML = '<p class="muted">Searching…</p>';
          fetch('https://openlibrary.org/search.json?limit=8&fields=key,title,author_name,cover_i,number_of_pages_median&q=' + encodeURIComponent(v))
            .then(function (r) { return r.json(); })
            .then(function (j) {
              if (my !== seq) return;
              var docs = (j.docs || []);
              $('#results').innerHTML = docs.length ? docs.map(function (d, i) {
                var bk = { title: d.title, author: (d.author_name || [])[0] || '', coverUrl: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg' : '', pages: d.number_of_pages_median || '' };
                return '<button class="result" data-act="pick" data-b="' + esc(JSON.stringify(bk)) + '">' + coverHtml(bk, 'sm') + '<div><div class="t">' + esc(bk.title) + '</div><div class="a">' + esc(bk.author) + (bk.pages ? ' · ' + bk.pages + ' pages' : '') + '</div></div></button>';
              }).join('') : '<p class="muted">No matches. Type the details below.</p>';
            })
            .catch(function () { if (my === seq) $('#results').innerHTML = '<p class="muted">Search is offline. Type the details below.</p>'; });
        }, 350);
      });
    }
  }
  function logModal(bookId, date) {
    var reading = state.books.filter(function (b) { return b.status === 'reading'; });
    if (!reading.length) { toast('Add a book first'); return; }
    bookId = bookId || reading[0].id;
    var b = state.books.find(function (x) { return x.id === bookId; });
    openModal('<h2>Log reading</h2><label for="lb">Book</label><select id="lb">' + reading.map(function (x) { return '<option value="' + x.id + '"' + (x.id === bookId ? ' selected' : '') + '>' + esc(x.title) + '</option>'; }).join('') + '</select>' +
      '<label for="ld">Date</label><input id="ld" type="date" value="' + (date || today()) + '" max="' + today() + '">' +
      '<label>How to count</label><div class="seg" id="lmode"><button class="on" data-m="read">Pages read</button><button data-m="now">Now on page</button></div>' +
      '<div class="row"><div><label for="lp" id="lpl">Pages read</label><input id="lp" type="number" min="0" inputmode="numeric" placeholder="25"></div><div><label for="lm">Minutes (optional)</label><input id="lm" type="number" min="0" inputmode="numeric" placeholder="30"></div></div>' +
      '<p class="note" id="lnote">Currently on page ' + fmt(b.currentPage || 0) + (b.pages ? ' of ' + fmt(b.pages) : '') + '.</p>' +
      '<div class="form-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-act="save-log">Save</button></div>');
    $('#lmode').addEventListener('click', function (e) {
      var m = e.target.dataset.m; if (!m) return;
      [].forEach.call(this.children, function (c) { c.classList.toggle('on', c.dataset.m === m); });
      $('#lpl').textContent = m === 'now' ? 'Now on page' : 'Pages read';
    });
    $('#lb').addEventListener('change', function () { var x = state.books.find(function (y) { return y.id === $('#lb').value; }); $('#lnote').textContent = 'Currently on page ' + fmt(x.currentPage || 0) + (x.pages ? ' of ' + fmt(x.pages) : '') + '.'; });
  }
  function goalModal() {
    var g = state.profile.goal;
    openModal('<h2>Reading goal</h2><label>Count</label><div class="seg" id="gt"><button data-v="books" class="' + (g.type === 'books' ? 'on' : '') + '">Books</button><button data-v="pages" class="' + (g.type === 'pages' ? 'on' : '') + '">Pages</button></div>' +
      '<label>Per</label><div class="seg" id="gp"><button data-v="year" class="' + (g.period === 'year' ? 'on' : '') + '">Year</button><button data-v="month" class="' + (g.period === 'month' ? 'on' : '') + '">Month</button></div>' +
      '<label for="gn">Target</label><input id="gn" type="number" min="1" inputmode="numeric" value="' + g.target + '">' +
      '<p class="note">Each finished book lights a star. Books goals fill real constellation shapes: Big Dipper, Cassiopeia, Orion and more.</p>' +
      '<div class="form-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-act="save-goal">Save goal</button></div>');
    ['#gt', '#gp'].forEach(function (s) { $(s).addEventListener('click', function (e) { if (!e.target.dataset.v) return; [].forEach.call(this.children, function (c) { c.classList.toggle('on', c === e.target); }); }); });
  }

  // ---------- actions ----------
  function uPath(rest) { return 'users/' + state.user.uid + '/' + rest; }
  function saveBook(id) {
    var title = $('#bt').value.trim(); if (!title) { toast('Add a title'); return; }
    var b = id ? state.books.find(function (x) { return x.id === id; }) : { id: rid(12), status: 'reading', currentPage: 0, startedAt: today(), addedAt: Date.now() };
    b.title = title; b.author = $('#ba').value.trim(); b.pages = +$('#bp').value || 0; b.coverUrl = $('#bcov').value;
    if ($('#bc')) b.currentPage = Math.max(0, +$('#bc').value || 0);
    var data = Object.assign({}, b); delete data.id;
    S.set(uPath('books/' + b.id), data).then(function () {
      if (!id) state.books.push(b);
      closeModal(); renderAll(); publishShared(); toast(id ? 'Saved' : 'Added "' + title + '"');
    }).catch(fail);
  }
  function saveLog() {
    var b = state.books.find(function (x) { return x.id === $('#lb').value; });
    var mode = $('#lmode .on').dataset.m, v = +$('#lp').value || 0, mins = +$('#lm').value || 0, date = $('#ld').value || today();
    var pages = mode === 'now' ? Math.max(0, v - (b.currentPage || 0)) : v;
    if (!pages && !mins) { toast('Enter pages or minutes'); return; }
    var log = { bookId: b.id, date: date, pages: pages, minutes: mins }, id = rid(12);
    var newPage = mode === 'now' ? v : (b.currentPage || 0) + pages;
    if (b.pages) newPage = Math.min(newPage, b.pages);
    var bdata = Object.assign({}, b, { currentPage: newPage }); delete bdata.id;
    S.batch([[uPath('logs/' + id), log], [uPath('books/' + b.id), bdata]]).then(function () {
      log.id = id; state.logs.push(log); b.currentPage = newPage;
      closeModal(); state.selDay = date; renderAll(); publishShared();
      toast('+' + pages + ' pages logged');
      if (b.pages && newPage >= b.pages) setTimeout(function () { if (confirm('You reached the last page. Mark "' + b.title + '" finished?')) finishBook(b.id); }, 300);
    }).catch(fail);
  }
  function finishBook(id) {
    var b = state.books.find(function (x) { return x.id === id; });
    var before = progress().done;
    var data = Object.assign({}, b, { status: 'finished', finishedAt: today(), currentPage: b.pages || b.currentPage || 0 }); delete data.id;
    S.set(uPath('books/' + id), data).then(function () {
      Object.assign(b, data); renderAll(); publishShared();
      var p = progress(); confetti(p.done >= p.goal.target && before < p.goal.target ? 260 : 120);
      toast(p.done >= p.goal.target && before < p.goal.target ? 'Goal reached! 🎉' : 'Finished! A new star is lit ✦');
    }).catch(fail);
  }
  function makeInvite() {
    var code = rid(24), now = Date.now();
    S.set('invites/' + code, { from: state.user.uid, fromName: state.profile.name || state.user.name, createdAt: now, expiresAt: now + 7 * 864e5 }).then(function () {
      var link = location.origin + location.pathname + '#invite-' + code;
      $('#inviteOut').innerHTML = '<div class="invite-box"><input id="invLink" readonly value="' + esc(link) + '"><button class="btn ghost" data-act="copy-invite">Copy</button></div>' +
        (navigator.share ? '<button class="btn ghost sm" data-act="share-invite" style="margin-top:8px">Share…</button>' : '') +
        (S.mode === 'demo' ? '<p class="note"><b>Demo:</b> see what your friend sees. <button class="btn ghost sm" data-act="demo-accept" data-code="' + code + '">Try it as Friend B</button></p>' : '');
    }).catch(fail);
  }
  // Accepting writes BOTH friend entries in one batch; the rules check the invite for each.
  function acceptInvite(code, inv, asUid, asName) {
    var since = Date.now();
    return S.batch([
      ['users/' + asUid + '/friends/' + inv.from, { via: code, name: inv.fromName, since: since }],
      ['users/' + inv.from + '/friends/' + asUid, { via: code, name: asName, since: since }]
    ]);
  }
  function inviteFlow(code) {
    history.replaceState(null, '', location.pathname + location.search);
    S.get('invites/' + code).then(function (inv) {
      if (!inv) { toast('That invite link is not valid'); return; }
      if (inv.from === state.user.uid) { toast('That is your own invite link'); return; }
      if (Date.now() > inv.expiresAt) { toast('That invite expired. Ask for a new one.'); return; }
      if (state.friends.some(function (f) { return f.uid === inv.from; })) { toast('You are already friends with ' + inv.fromName); return; }
      openModal('<h2>' + esc(inv.fromName) + ' invited you</h2><p>Accept to see each other\'s current books and goal progress. Nothing else is shared, and either of you can remove the other at any time.</p>' +
        '<div class="form-actions"><button class="btn ghost" data-close>Not now</button><button class="btn primary" data-act="accept" data-code="' + esc(code) + '">Accept</button></div>');
      state.pendingInvite = { code: code, inv: inv };
    }).catch(fail);
  }

  // ---------- confetti ----------
  function confetti(n) {
    if (reduced) return;
    var c = $('#confetti'), ctx = c.getContext('2d'); c.width = innerWidth; c.height = innerHeight;
    var cols = ['#4F46E5', '#FDE68A', '#059669', '#F472B6', '#60A5FA', '#F59E0B'];
    var ps = []; for (var i = 0; i < n; i++) ps.push({ x: innerWidth / 2, y: innerHeight * 0.35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 13 - 3, s: 4 + Math.random() * 5, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - .5) * .3 });
    var t = 0;
    (function frame() {
      ctx.clearRect(0, 0, c.width, c.height);
      ps.forEach(function (p) { p.vy += .35; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * .6); ctx.restore(); });
      if (++t < 110) requestAnimationFrame(frame); else ctx.clearRect(0, 0, c.width, c.height);
    })();
  }

  // ---------- events ----------
  document.addEventListener('click', function (e) {
    if (e.target.matches('[data-close]') || e.target === $('#modal')) { closeModal(); return; }
    var tab = e.target.closest('.tabs button');
    if (tab) { setTab(tab.dataset.tab); return; }
    var el = e.target.closest('[data-act]'); if (!el) return;
    var a = el.dataset.act, id = el.dataset.id;
    if (a === 'add-book') addBookModal();
    else if (a === 'edit-book') addBookModal(state.books.find(function (b) { return b.id === id; }));
    else if (a === 'pick') { var bk = JSON.parse(el.dataset.b); $('#bt').value = bk.title; $('#ba').value = bk.author; $('#bp').value = bk.pages; $('#bcov').value = bk.coverUrl; [].forEach.call(document.querySelectorAll('.result'), function (r) { r.style.opacity = r === el ? 1 : .45; }); }
    else if (a === 'save-book') saveBook(id);
    else if (a === 'del-book') { if (confirm('Delete this book? Its reading log stays on the calendar.')) S.del(uPath('books/' + id)).then(function () { state.books = state.books.filter(function (b) { return b.id !== id; }); closeModal(); renderAll(); publishShared(); }).catch(fail); }
    else if (a === 'log') logModal(id, el.dataset.date);
    else if (a === 'save-log') saveLog();
    else if (a === 'finish') finishBook(id);
    else if (a === 'del-log') S.del(uPath('logs/' + id)).then(function () { state.logs = state.logs.filter(function (l) { return l.id !== id; }); renderAll(); publishShared(); }).catch(fail);
    else if (a === 'edit-goal') goalModal();
    else if (a === 'save-goal') {
      var g = { type: $('#gt .on').dataset.v, period: $('#gp .on').dataset.v, target: Math.max(1, +$('#gn').value || 1) }, og = state.profile.goal || {};
      g.setAt = og.type === g.type && og.period === g.period && og.target === g.target ? (og.setAt || 0) : Date.now();
      state.profile.goal = g;
      S.set('users/' + state.user.uid, state.profile).then(function () { closeModal(); renderAll(); publishShared(); toast('Goal saved'); }).catch(fail);
    }
    else if (a === 'mon') { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + (+el.dataset.d), 1); renderCalendar(); }
    else if (a === 'day') { state.selDay = el.dataset.d; renderCalendar(); }
    else if (a === 'shelf-year') { state.shelfYear = el.dataset.y; renderShelf(); }
    else if (a === 'make-invite') makeInvite();
    else if (a === 'copy-invite') { var inp = $('#invLink'); inp.select(); (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject()).then(function () { toast('Link copied'); }, function () { document.execCommand('copy'); toast('Link copied'); }); }
    else if (a === 'share-invite') navigator.share({ title: 'Read with me', text: 'Follow my reading on Life Goals', url: $('#invLink').value }).catch(function () {});
    else if (a === 'demo-accept') {
      var code = el.dataset.code;
      S.actAs('friend-b', function () { return S.get('invites/' + code).then(function (inv) { return acceptInvite(code, inv, 'friend-b', 'Friend B'); }); })
        .then(loadFriends).then(function () { renderFriends(); toast('Friend B accepted your invite'); confetti(80); }).catch(fail);
    }
    else if (a === 'accept') {
      var pi = state.pendingInvite;
      acceptInvite(pi.code, pi.inv, state.user.uid, state.profile.name || state.user.name).then(loadFriends).then(function () { closeModal(); setTab('friends'); renderFriends(); toast('You and ' + pi.inv.fromName + ' are now friends'); confetti(80); }).catch(fail);
    }
    else if (a === 'unfriend') {
      var f = state.friends.find(function (x) { return x.uid === id; });
      if (!confirm('Remove ' + f.name + '? You will stop seeing each other\'s reading.')) return;
      S.batch([['users/' + state.user.uid + '/friends/' + id, null], ['users/' + id + '/friends/' + state.user.uid, null]]).then(loadFriends).then(renderFriends).catch(fail);
    }
    else if (a === 'reset-demo') { if (confirm('Reset the demo data?')) { S.reset(); location.reload(); } }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
  function setTab(t) {
    state.tab = t;
    [].forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.classList.toggle('on', b.dataset.tab === t); });
    ['today', 'calendar', 'shelf', 'friends'].forEach(function (v) { $('#view-' + v).hidden = v !== t; });
    if (location.hash !== '#' + t && !/^#invite-/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#' + t);
  }

  // ---------- start ----------
  function showSignedIn() {
    $('#signin').hidden = true; $('#app').hidden = false;
    $('#userChip').hidden = false; $('#userChip').innerHTML = avatar(state.user.name, state.user.photo) + '<span class="nm">' + esc(state.user.name) + '</span>';
    $('#signOutBtn').hidden = S.mode === 'demo';
    $('#modeChip').hidden = S.mode !== 'demo'; $('#modeChip').className = 'chip amber'; $('#modeChip').textContent = 'Demo mode';
    state.calMonth = new Date(); state.calMonth.setDate(1);
    return load().then(function () {
      renderAll();
      var h = location.hash.slice(1), held = sessionStorage.getItem('lgcInvite');
      if (held) { sessionStorage.removeItem('lgcInvite'); setTab('friends'); inviteFlow(held); }
      else if (/^invite-/.test(h)) { setTab('friends'); inviteFlow(h.slice(7)); }
      else setTab(['today', 'calendar', 'shelf', 'friends'].indexOf(h) >= 0 ? h : 'today');
      publishShared();
    });
  }
  function start() {
    // Keep an invite code through sign-in (the Google redirect can drop the #hash on some phones).
    if (/^#invite-/.test(location.hash)) sessionStorage.setItem('lgcInvite', location.hash.slice(8));
    S.init().then(function (u) {
      if (u) { state.user = u; return showSignedIn(); }
      $('#signin').hidden = false;
    }).catch(fail);
    $('#signInBtn').addEventListener('click', function () {
      S.signIn().then(function (u) { if (u) { state.user = u; showSignedIn().catch(fail); } }).catch(fail);
    });
    $('#signOutBtn').addEventListener('click', function () { S.signOut().then(function () { location.hash = ''; location.reload(); }); });
  }
  start();
})();
