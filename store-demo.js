// DEMO MODE store: everything lives in this browser's localStorage.
// Same document paths as Firestore, and every read/write is checked by rules-mirror.js,
// so the demo behaves like the real app (including "friends can only see now-reading").
(function () {
  var KEY = 'lgc-demo-v1';
  var ME = 'demo-reader';
  var db = {};
  var uid = null;

  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} }
  function check(op, path, data) {
    if (!LGCRules.allowed(op, path, uid, db, data, Date.now())) {
      var err = new Error('Permission denied: ' + op + ' ' + path);
      err.code = 'permission-denied';
      throw err;
    }
  }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // Sample data: made-up people and public-domain books only.
  function seed() {
    var now = new Date();
    var d = function (back) { var x = new Date(now); x.setDate(x.getDate() - back); return iso(x); };
    db = {};
    db['users/' + ME] = { name: 'Demo Reader', goal: { type: 'books', target: 24, period: 'year' }, createdAt: Date.now() };
    var books = [
      { id: 'b1', title: 'The Count of Monte Cristo', author: 'Alexandre Dumas', pages: 1276, currentPage: 412, status: 'reading', startedAt: d(30) },
      { id: 'b2', title: 'Meditations', author: 'Marcus Aurelius', pages: 254, currentPage: 96, status: 'reading', startedAt: d(9) },
      { id: 'b3', title: 'Walden', author: 'Henry David Thoreau', pages: 352, currentPage: 352, status: 'finished', startedAt: d(70), finishedAt: d(48) },
      { id: 'b4', title: 'Treasure Island', author: 'Robert Louis Stevenson', pages: 311, currentPage: 311, status: 'finished', startedAt: d(46), finishedAt: d(33) },
      { id: 'b5', title: 'The Art of War', author: 'Sun Tzu', pages: 112, currentPage: 112, status: 'finished', startedAt: d(20), finishedAt: d(12) }
    ];
    // Earlier finished books, spread over the past year, so the shelf and sky look lived-in.
    ['Frankenstein|Mary Shelley|280', 'Dracula|Bram Stoker|418', 'Jane Eyre|Charlotte Bronte|532', 'Little Women|Louisa May Alcott|449',
     'The Time Machine|H. G. Wells|118', 'Emma|Jane Austen|474', 'Kidnapped|Robert Louis Stevenson|288', 'The Jungle Book|Rudyard Kipling|277',
     'Great Expectations|Charles Dickens|505', 'Heart of Darkness|Joseph Conrad|96', 'The Call of the Wild|Jack London|172', 'Persuasion|Jane Austen|249',
     'The Picture of Dorian Gray|Oscar Wilde|254', 'A Christmas Carol|Charles Dickens|104', 'Around the World in Eighty Days|Jules Verne|252', 'Silas Marner|George Eliot|208'
    ].forEach(function (row, i) {
      var f = row.split('|'), back = 60 + i * 19;
      books.push({ id: 'p' + i, title: f[0], author: f[1], pages: +f[2], currentPage: +f[2], status: 'finished', startedAt: d(back + 14), finishedAt: d(back) });
    });
    books.forEach(function (b) { b.coverUrl = ''; b.addedAt = Date.now(); db['users/' + ME + '/books/' + b.id] = b; });
    // ~6 weeks of reading logs (skip some days so the calendar looks real)
    var n = 0;
    for (var back = 42; back >= 0; back--) {
      if ((back * 7) % 5 === 1 || back % 9 === 4) continue;
      var bookId = back > 33 ? 'b4' : back > 12 ? (back % 2 ? 'b1' : 'b5') : (back % 3 ? 'b1' : 'b2');
      var pages = 12 + ((back * 13) % 37);
      db['users/' + ME + '/logs/l' + (++n)] = { bookId: bookId, date: d(back), pages: pages, minutes: Math.round(pages * 1.6) };
    }
    // Friend A: already friends (both directions), with a shared "now reading" doc.
    db['users/' + ME + '/friends/friend-a'] = { via: 'seed', name: 'Friend A', since: Date.now() };
    db['users/friend-a/friends/' + ME] = { via: 'seed', name: 'Demo Reader', since: Date.now() };
    db['shared/friend-a'] = {
      name: 'Friend A', photo: '',
      reading: [
        { title: 'Pride and Prejudice', author: 'Jane Austen', coverUrl: '', currentPage: 188, pages: 432 },
        { title: 'The Odyssey', author: 'Homer', coverUrl: '', currentPage: 51, pages: 541 }
      ],
      goal: { type: 'books', target: 12, period: 'year', done: 7 },
      updatedAt: Date.now()
    };
    // Friend B exists but is NOT a friend yet: use "Invite a friend" > "Try it" to connect.
    db['shared/friend-b'] = {
      name: 'Friend B', photo: '',
      reading: [{ title: 'Moby-Dick', author: 'Herman Melville', coverUrl: '', currentPage: 233, pages: 720 }],
      goal: { type: 'pages', target: 600, period: 'month', done: 410 },
      updatedAt: Date.now()
    };
    save();
  }

  window.LGCStore = {
    mode: 'demo',
    init: function () {
      try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
      if (!db || !db['users/' + ME]) seed();
      uid = ME;
      return Promise.resolve({ uid: ME, name: 'Demo Reader', photo: '' });
    },
    signIn: function () { uid = ME; return Promise.resolve({ uid: ME, name: 'Demo Reader', photo: '' }); },
    signOut: function () { return Promise.resolve(); },
    reset: function () { seed(); },
    // Demo-only: act as another user for one step (used to show the invite flow from Friend B's side).
    actAs: function (otherUid, fn) {
      var prev = uid; uid = otherUid;
      return Promise.resolve().then(fn).then(function (r) { uid = prev; return r; }, function (e) { uid = prev; throw e; });
    },
    get: function (path) { check('get', path); return Promise.resolve(clone(db[path]) || null); },
    list: function (coll) {
      check('list', coll);
      var depth = coll.split('/').length + 1, out = [];
      Object.keys(db).forEach(function (k) {
        if (k.indexOf(coll + '/') === 0 && k.split('/').length === depth) {
          var v = clone(db[k]); v.id = k.split('/').pop(); out.push(v);
        }
      });
      return Promise.resolve(out);
    },
    set: function (path, data) {
      check(db[path] ? 'update' : 'create', path, data);
      db[path] = clone(data); save(); return Promise.resolve();
    },
    del: function (path) { check('delete', path); delete db[path]; save(); return Promise.resolve(); },
    // Several writes; each checked in order (Firestore batches check each write against the rules too).
    batch: function (writes) {
      var self = this;
      return writes.reduce(function (p, w) { return p.then(function () { return w[1] === null ? self.del(w[0]) : self.set(w[0], w[1]); }); }, Promise.resolve());
    }
  };
})();
