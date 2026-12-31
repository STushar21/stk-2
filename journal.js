// Journal: one blank page per day, saved as you type.
(function () {
  var L = window.L, h = L.h, KEY = 'stk2.journal.unsaved';
  function loadUnsaved() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
  function keepUnsaved(date, body, base) {
    var all = loadUnsaved(); if (body == null) delete all[date]; else all[date] = { body: body, base: base || null };
    try { if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all)); else localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ }
  }

  window.JournalPage = function (ctx) {
    var S = ctx.S, day = null, month = null, shown = null, find = '', busy = {}, waiting = {}, timers = {}, view = null;
    function entry(d) { return S.journal.find(function (e) { return e.entry_date === d; }) || null; }
    function firstLine(b) { return b.trim().split('\n')[0]; }

    // base[d] is the saved version this device last saw. A save only goes through if that is still the latest one,
    // so a page left open on one device can never wipe out something written on another.
    var base = {};
    function baseOf(e) { return e ? { id: e.id, at: e.updated_at } : null; }
    function send(d, body) {
      var b = base[d], now = new Date().toISOString();
      return (b ? Api.update('journal_entries', b.id, { body: body, updated_at: now }, '&updated_at=eq.' + encodeURIComponent(b.at))
        : Api.insert('journal_entries', [{ entry_date: d, body: body, updated_at: now }]).catch(function (e) { if (e.status === 409) return []; throw e; }))
        .then(function (r) {
          if (r && r.length) return r[0];
          return Api.fetchAll('journal_entries?select=*&entry_date=eq.' + d + '&order=id.asc').then(function (x) {
            base[d] = baseOf(x[0]);
            if (!x.length || body.indexOf(x[0].body.trim()) >= 0) return send(d, body);
            var both = x[0].body.trim() + '\n\n' + body;
            keepUnsaved(d, both, base[d]);
            if (view && view.day === d) view.set(both);
            ctx.toast('You also wrote on another device, so both versions are here.');
            return send(d, both);
          });
        });
    }
    // One save at a time per day, so an older save can never land after a newer one.
    function save(d, body) {
      if (!body.trim()) return;
      if (busy[d]) { waiting[d] = 1; return; }
      busy[d] = true; status(d, 'Saving...');
      send(d, body).then(function (row) {
        busy[d] = false; base[d] = baseOf(row); ctx.replaceBy(S.journal, 'entry_date', row);
        var u = loadUnsaved()[d], more = waiting[d]; delete waiting[d];
        if (u && u.body !== row.body) { keepUnsaved(d, u.body, base[d]); if (more) return save(d, u.body); }
        else { keepUnsaved(d, null); status(d, 'Saved'); }
        if (view) view.side();
      }, function (e) {
        busy[d] = false; delete waiting[d]; status(d, 'Not saved yet. Kept on this device.');
        if (e && e.name === 'AuthError') ctx.fail(e);
      });
    }
    function status(d, t) { if (view && view.day === d) view.status.textContent = t; }
    function flush() { Object.keys(timers).forEach(function (d) { clearTimeout(timers[d]); delete timers[d]; }); var u = loadUnsaved(); Object.keys(u).forEach(function (d) { if (!(d in base)) base[d] = u[d].base; save(d, u[d].body); }); }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && Api.signedIn()) flush(); });
    window.addEventListener('online', function () { if (Api.signedIn()) flush(); });

    function streak() {
      var done = {}; S.journal.forEach(function (e) { done[e.entry_date] = 1; });
      return L.streaks(done, { schedule: 'daily' }, S.journal.reduce(function (m, e) { return e.entry_date < m ? e.entry_date : m; }, L.today()), L.today());
    }

    function calendar(open) {
      var t = L.today(), first = month + '-01', start = L.weekStart(first), cells = [], has = {};
      S.journal.forEach(function (e) { has[e.entry_date] = 1; });
      for (var i = 0; i < 42; i++) { var d = L.addDays(start, i); if (i >= 35 && d.slice(0, 7) !== month) break; cells.push(d); }
      function shift(n) { var p = month.split('-').map(Number), x = new Date(Date.UTC(p[0], p[1] - 1 + n, 1)); month = x.toISOString().slice(0, 7); view.side(); }
      return h('div', { class: 'cal' },
        h('div', { class: 'calhead' }, h('button', { class: 'calbtn', 'aria-label': 'Previous month', onclick: function () { shift(-1); } }, '\u2039'),
          h('strong', null, new Date(first + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })),
          h('button', { class: 'calbtn', 'aria-label': 'Next month', disabled: month >= t.slice(0, 7), onclick: function () { shift(1); } }, '\u203a')),
        h('div', { class: 'calgrid' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (x) { return h('span', { class: 'caldow', 'aria-hidden': 'true' }, x); }),
          cells.map(function (d) {
            if (d.slice(0, 7) !== month) return h('span');
            return h('button', { class: 'calday' + (has[d] ? ' has' : '') + (d === t ? ' now' : '') + (d === day ? ' sel' : ''), disabled: d > t, 'aria-label': L.fmtDate(d) + (has[d] ? ', written' : ''), onclick: function () { open(d); } }, String(Number(d.slice(8))));
          })));
    }

    return function () {
      var t = L.today(); if (!day || day > t || (day === shown && t !== shown)) { day = t; month = null; } shown = t; if (!month) month = day.slice(0, 7);
      var e = entry(day), un = loadUnsaved()[day], text = un ? un.body : e ? e.body : '', here = day;
      if (!busy[here]) base[here] = un ? un.base : baseOf(e);
      if (un && !busy[here] && !timers[here]) setTimeout(flush, 0);
      var st = h('span', { class: 'muted', role: 'status' }, un ? 'Not saved yet. Kept on this device.' : e ? 'Saved' : ''), words = h('span', { class: 'muted' });
      function count() { var n = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0; words.textContent = n + (n === 1 ? ' word' : ' words'); }
      function grow() { if (ctx.wide.matches) return; ta.style.height = 'auto'; ta.style.height = Math.max(300, ta.scrollHeight) + 'px'; }
      var ta = h('textarea', { class: 'page', 'aria-label': 'Journal for ' + L.fmtDate(day), placeholder: day === t ? 'What\u2019s on your mind?' : 'Nothing written this day.', maxlength: '50000', oninput: function () {
        count(); grow();
        if (!ta.value.trim()) { clearTimeout(timers[here]); delete timers[here]; keepUnsaved(here, null); st.textContent = entry(here) ? 'Empty pages aren\u2019t saved. Use Delete to remove this entry.' : ''; return; }
        keepUnsaved(here, ta.value, base[here]); st.textContent = 'Writing...'; clearTimeout(timers[here]);
        timers[here] = setTimeout(function () { delete timers[here]; save(here, ta.value); }, 1200);
      } });
      ta.value = text; count();
      function open(d) { flush(); day = d; month = d.slice(0, 7); ctx.go(); }
      var del = h('button', { class: 'linkbtn', hidden: !e, onclick: function () {
        ctx.armed(del, 'Tap again to delete', function () {
          var x = entry(here); if (!x) return;
          clearTimeout(timers[here]); delete timers[here]; keepUnsaved(here, null); base[here] = null;
          Api.remove('journal_entries', x.id).then(function () { S.journal = S.journal.filter(function (y) { return y.id !== x.id; }); ctx.toast('Entry deleted.'); ctx.rerender(); }, ctx.fail);
        });
      } }, 'Delete');
      var streakBox = h('div', { class: 'hstreak' }), calBox = h('div'), listBox = h('div', { class: 'scroll' });
      function list() {
        var q = find.trim().toLowerCase(), es = S.journal.slice().sort(function (a, b) { return a.entry_date < b.entry_date ? 1 : -1; }).filter(function (x) { return !q || x.body.toLowerCase().indexOf(q) >= 0; });
        listBox.replaceChildren.apply(listBox, es.length ? es.map(function (x) {
          return h('button', { class: 'pick', 'aria-pressed': x.entry_date === here ? 'true' : 'false', onclick: function () { open(x.entry_date); } }, h('strong', null, L.dayLabel(L.dayNum(x.entry_date), true)), h('span', { class: 'clip' }, firstLine(x.body)));
        }) : [h('p', { class: 'muted', style: 'padding:0 12px' }, q ? 'No entries mention that.' : 'Your entries will be listed here.')]);
      }
      view = { day: here, status: st, set: function (v) { ta.value = v; count(); grow(); }, side: function () {
        var s = streak(); streakBox.replaceChildren(h('b', null, String(s.now)), h('span', null, s.now === 1 ? 'day streak' : 'day streak'), h('span', { class: 'muted' }, 'Best ' + s.best));
        calBox.replaceChildren(calendar(open)); list(); del.hidden = !entry(here);
      } };
      view.side();
      var search = h('input', { class: 'field left', type: 'search', placeholder: 'Search your entries', 'aria-label': 'Search your entries', value: find, oninput: function () { find = search.value; list(); } });
      setTimeout(function () { grow(); if (ctx.wide.matches && here === t) ta.focus({ preventScroll: true }); }, 0);
      return h('div', { class: 'view v-journal' },
        h('div', { class: 'ghead jhead' }, h('h1', null, 'Journal'), streakBox),
        h('div', { class: 'jsplit' },
          h('section', { class: 'card jpage' }, h('div', { class: 'jtop' }, h('div', null, h('b', { class: 'spname' }, L.fmtDate(here)), here !== t ? h('button', { class: 'linkbtn', onclick: function () { open(t); } }, 'Go to today') : null), st), ta, h('div', { class: 'jfoot' }, words, del)),
          h('section', { class: 'card list jside' }, calBox, search, listBox)));
    };
  };
  window.JournalPage.clear = function () { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } };
  window.JournalPage.unsaved = loadUnsaved;
})();
