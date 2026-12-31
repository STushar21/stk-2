// Minimal Supabase client: password sign-in, refresh, and PostgREST calls. No keys beyond the public anon key.
(function () {
  var cfg = window.STK2_CONFIG;
  var KEY = 'stk2.session';
  var session = null, refreshing = null;
  try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { session = null; }

  function save(s) {
    session = s;
    try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ }
  }

  function AuthError() { this.name = 'AuthError'; this.message = 'Please sign in again.'; }
  AuthError.prototype = Object.create(Error.prototype);

  function authCall(path, body) {
    return fetch(cfg.url + '/auth/v1/' + path, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error_description || j.msg || 'Sign-in failed.'); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  function store(j) {
    save({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600) });
  }

  function token() {
    if (!session) return Promise.reject(new AuthError());
    if (session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(session.access_token);
    // One refresh at a time; only a real rejection (4xx) signs you out, not a lost connection.
    if (!refreshing) {
      refreshing = authCall('token?grant_type=refresh_token', { refresh_token: session.refresh_token }).then(function (j) {
        refreshing = null; store(j); return j.access_token;
      }, function (e) {
        refreshing = null;
        if (e.status >= 400 && e.status < 500 && e.status !== 429) { save(null); throw new AuthError(); }
        throw new Error('No connection. Nothing was lost; try again in a moment.');
      });
    }
    return refreshing;
  }

  function rest(method, path, body, headers) {
    return token().then(function (t) {
      return fetch(cfg.url + '/rest/v1/' + path, {
        method: method,
        headers: Object.assign({ apikey: cfg.anonKey, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, headers || {}),
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    }).then(function (res) {
      if (res.status === 401) { save(null); throw new AuthError(); }
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          var er = new Error(j.message || ('Request failed (' + res.status + ').')); er.status = res.status; throw er;
        });
      }
      if (res.status === 204) return null;
      return res.text().then(function (txt) { return txt ? JSON.parse(txt) : null; });
    });
  }

  function fetchAll(query) {
    var out = [];
    function page(offset) {
      return rest('GET', query + '&limit=1000&offset=' + offset).then(function (rows) {
        out = out.concat(rows || []);
        return rows && rows.length === 1000 ? page(offset + 1000) : out;
      });
    }
    return page(0);
  }

  // rows: array. conflict: comma-separated columns for upsert (merge), else plain insert.
  function insert(table, rows, conflict) {
    var path = table + (conflict ? '?on_conflict=' + conflict : '');
    var prefer = 'return=representation' + (conflict ? ',resolution=merge-duplicates' : '');
    return rest('POST', path, rows, { Prefer: prefer });
  }

  function update(table, id, fields, only) { return rest('PATCH', table + '?id=eq.' + encodeURIComponent(id) + (only || ''), fields, { Prefer: 'return=representation' }); }
  function remove(table, id) { return rest('DELETE', table + '?id=eq.' + encodeURIComponent(id)); }

  window.Api = {
    AuthError: AuthError,
    signedIn: function () { return !!session; },
    signIn: function (email, password) { return authCall('token?grant_type=password', { email: email, password: password }).then(store); },
    signOut: function () { save(null); },
    fetchAll: fetchAll,
    insert: insert,
    update: update,
    remove: remove
  };
})();
