// FIREBASE MODE store: Google sign-in + Firestore. Loaded only when firebase-config.js has a config.
// Same small API as store-demo.js: init, signIn, signOut, get, list, set, del, batch.
(function () {
  var V = '10.12.2';
  var app, auth, fs;

  function loadScript(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function toUser(u) { return u ? { uid: u.uid, name: u.displayName || 'Reader', photo: u.photoURL || '' } : null; }
  // Firestore Timestamps -> milliseconds, so the app sees plain numbers.
  function plain(o) {
    if (o == null || typeof o !== 'object') return o;
    if (typeof o.toMillis === 'function') return o.toMillis();
    if (Array.isArray(o)) return o.map(plain);
    var r = {}; Object.keys(o).forEach(function (k) { r[k] = plain(o[k]); }); return r;
  }

  window.LGCStore = {
    mode: 'firebase',
    init: function () {
      var base = 'https://www.gstatic.com/firebasejs/' + V + '/';
      return loadScript(base + 'firebase-app-compat.js')
        .then(function () { return Promise.all([loadScript(base + 'firebase-auth-compat.js'), loadScript(base + 'firebase-firestore-compat.js')]); })
        .then(function () {
          app = firebase.initializeApp(window.LGC_FIREBASE_CONFIG);
          auth = firebase.auth(); fs = firebase.firestore();
          return auth.getRedirectResult().catch(function () { return null; });
        })
        .then(function () {
          return new Promise(function (ok) { var off = auth.onAuthStateChanged(function (u) { off(); ok(toUser(u)); }); });
        });
    },
    signIn: function () {
      var provider = new firebase.auth.GoogleAuthProvider();
      return auth.signInWithPopup(provider).then(function (r) { return toUser(r.user); }, function (e) {
        // Some phone browsers block popups: fall back to a full-page redirect.
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) {
          return auth.signInWithRedirect(provider).then(function () { return null; });
        }
        throw e;
      });
    },
    signOut: function () { return auth.signOut(); },
    get: function (path) { return fs.doc(path).get().then(function (s) { return s.exists ? plain(s.data()) : null; }); },
    list: function (coll) {
      return fs.collection(coll).get().then(function (q) { return q.docs.map(function (d) { var v = plain(d.data()); v.id = d.id; return v; }); });
    },
    set: function (path, data) {
      var d = Object.assign({}, data);
      // Invite expiry must be a real timestamp for the rules.
      if (path.indexOf('invites/') === 0 && d.expiresAt) d.expiresAt = firebase.firestore.Timestamp.fromMillis(+d.expiresAt);
      return fs.doc(path).set(d);
    },
    del: function (path) { return fs.doc(path).delete(); },
    batch: function (writes) {
      var b = fs.batch();
      writes.forEach(function (w) { if (w[1] === null) b.delete(fs.doc(w[0])); else b.set(fs.doc(w[0]), w[1]); });
      return b.commit();
    }
  };
})();
