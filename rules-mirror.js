// Same access logic as firestore.rules, in plain JS.
// Used by demo mode (every read/write passes through it) and by tests/rules-mirror.test.js.
// If you change firestore.rules, change this file the same way.
(function (root) {
  function onlyKeys(data, keys) {
    return !!data && Object.keys(data).every(function (k) { return keys.indexOf(k) >= 0; });
  }
  function ms(v) { return v instanceof Date ? v.getTime() : (v && v.toMillis ? v.toMillis() : +v); }

  function validInvite(db, code, fromUid, now) {
    if (typeof code !== 'string') return false;
    var inv = db['invites/' + code];
    return !!inv && inv.from === fromUid && now < ms(inv.expiresAt);
  }

  // op: get | list | create | update | delete ; path: "users/u1/books/b1" (doc) or "users/u1/books" (list)
  function allowed(op, path, uid, db, data, now) {
    now = now || Date.now();
    var p = path.split('/');
    var signedIn = !!uid;
    if (p[0] === 'users') {
      var owner = p[1];
      if (p.length === 2) return op !== 'list' && uid === owner;
      if (p[2] === 'books' || p[2] === 'logs') return (p.length === 3 || p.length === 4) && uid === owner;
      if (p[2] === 'friends') {
        if (op === 'list' || op === 'get') return uid === owner;
        if (p.length !== 4) return false;
        var f = p[3];
        if (op === 'delete') return signedIn && (uid === owner || uid === f);
        if (op === 'update') return false;
        if (op === 'create') {
          if (!signedIn || owner === f) return false;
          if (!onlyKeys(data, ['via', 'name', 'since'])) return false;
          return (uid === owner && validInvite(db, data.via, f, now)) ||
                 (uid === f && validInvite(db, data.via, owner, now));
        }
      }
      return false;
    }
    if (p[0] === 'shared') {
      if (p.length !== 2 || op === 'list') return false;
      var o = p[1];
      if (op === 'get') return signedIn && (uid === o || !!db['users/' + o + '/friends/' + uid]);
      if (op === 'create' || op === 'update') return uid === o && onlyKeys(data, ['name', 'photo', 'reading', 'goal', 'updatedAt']);
      if (op === 'delete') return uid === o;
      return false;
    }
    if (p[0] === 'invites') {
      if (p.length !== 2 || op === 'list') return false;
      var code = p[1];
      if (op === 'get') return signedIn;
      if (op === 'create') {
        return signedIn && code.length >= 20 &&
          onlyKeys(data, ['from', 'fromName', 'createdAt', 'expiresAt']) &&
          data.from === uid && ms(data.expiresAt) < now + 31 * 864e5;
      }
      if (op === 'delete') return signedIn && !!db[path] && db[path].from === uid;
      return false;
    }
    return false;
  }

  var api = { allowed: allowed };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LGCRules = api;
})(this);
