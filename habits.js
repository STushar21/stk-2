// Habits: your own list, each with its own schedule. Journal and Gym habits tick themselves from what you log.
(function () {
  var L = window.L, h = L.h, DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function dow(d) { return (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; }
  function due(hb, d) { return hb.schedule === 'days' ? (hb.days || []).indexOf(dow(d)) >= 0 : true; }

  // done: {date: 1}. Counts days (daily, chosen days) or weeks (times a week). Today, or this week, only counts once it is met.
  L.streaks = function (done, hb, start, today) {
    var run = 0, best = 0, d;
    if (hb.schedule === 'weekly') {
      var cur = L.weekStart(today);
      for (var w = L.weekStart(start); w <= cur; w = L.addDays(w, 7)) {
        var n = 0; for (var i = 0; i < 7; i++) { d = L.addDays(w, i); if (d >= start && done[d]) n++; }
        if (n >= hb.per_week) { run++; best = Math.max(best, run); } else if (w !== cur && w >= start) run = 0;
      }
      return { now: run, best: best, unit: 'week' };
    }
    for (d = start; d <= today; d = L.addDays(d, 1)) {
      if (!due(hb, d)) continue;
      if (done[d]) { run++; best = Math.max(best, run); } else if (d !== today) run = 0;
    }
    return { now: run, best: best, unit: 'day' };
  };

  window.HabitsPage = function (ctx) {
    var S = ctx.S, sel = null, form = null, ws = null;
    function doneMap(hb) {
      var m = {};
      if (hb.source === 'journal') S.journal.forEach(function (e) { m[e.entry_date] = 1; });
      else if (hb.source === 'gym') S.workouts.forEach(function (w) { m[L.londonDate(w.started_at)] = 1; });
      else S.ticks.forEach(function (x) { if (x.habit_id === hb.id) m[x.tick_date] = 1; });
      return m;
    }
    function active() { return S.habits.filter(function (x) { return !x.archived; }).sort(function (a, b) { return a.sort_order - b.sort_order || a.id - b.id; }); }
    function when(hb) {
      if (hb.schedule === 'weekly') return hb.per_week + (hb.per_week === 1 ? ' time a week' : ' times a week');
      return hb.schedule === 'days' ? hb.days.slice().sort().map(function (i) { return DOW[i]; }).join(', ') : 'Every day';
    }
    var AUTO = { journal: 'Ticks itself when you write in your journal.', gym: 'Ticks itself when you finish a workout.' };
    var pending = {};
    function toggle(hb, d) {
      if (hb.source !== 'manual') return ctx.toast(AUTO[hb.source]);
      var k = hb.id + '|' + d, x = S.ticks.find(function (r) { return r.habit_id === hb.id && r.tick_date === d; });
      if (pending[k]) return; pending[k] = 1;
      function end() { delete pending[k]; ctx.rerender(); }
      // Show it at once, then put it back if the save fails.
      if (x) { S.ticks = S.ticks.filter(function (r) { return r !== x; }); ctx.rerender(); Api.remove('habit_ticks', x.id).then(end, function (e) { S.ticks.push(x); end(); ctx.fail(e); }); }
      else { var tmp = { habit_id: hb.id, tick_date: d }; S.ticks.push(tmp); ctx.rerender(); Api.insert('habit_ticks', [tmp], 'habit_id,tick_date').then(function (r) { S.ticks[S.ticks.indexOf(tmp)] = r[0]; end(); }, function (e) { S.ticks = S.ticks.filter(function (r) { return r !== tmp; }); end(); ctx.fail(e); }); }
    }

    function editor(hb) {
      var v = hb ? { name: hb.name, schedule: hb.schedule, days: (hb.days || []).slice(), per_week: hb.per_week || 3, source: hb.source } : { name: '', schedule: 'daily', days: [0, 1, 2, 3, 4], per_week: 3, source: 'manual' };
      var name = h('input', { class: 'field left', id: 'hb-name', maxlength: '60', placeholder: 'e.g. Duolingo Spanish', value: v.name, oninput: function () { v.name = name.value; } });
      var more = h('div'), err = h('p', { class: 'err', role: 'alert', style: 'margin:0' });
      function group(label, opts, get, set) {
        var bs = opts.map(function (o) { return h('button', { type: 'button', class: 'chip', onclick: function () { set(o[0]); paint(); } }, o[1]); });
        function paint() { bs.forEach(function (b, i) { b.setAttribute('aria-pressed', get(opts[i][0]) ? 'true' : 'false'); }); }
        paint(); return h('div', { class: 'chips', role: 'group', 'aria-label': label }, bs);
      }
      function detail() {
        more.replaceChildren(v.schedule === 'days' ? group('Days', DOW.map(function (x, i) { return [i, x]; }), function (i) { return v.days.indexOf(i) >= 0; }, function (i) { var k = v.days.indexOf(i); if (k >= 0) v.days.splice(k, 1); else v.days.push(i); })
          : v.schedule === 'weekly' ? group('Times a week', [1, 2, 3, 4, 5, 6].map(function (n) { return [n, String(n)]; }), function (n) { return v.per_week === n; }, function (n) { v.per_week = n; }) : '');
      }
      detail();
      function close() { form = null; ctx.rerender(); }
      function saved(r) { ctx.replaceBy(S.habits, 'id', r[0]); sel = r[0].id; form = null; ctx.rerender(); }
      function submit(ev) {
        ev.preventDefault(); err.textContent = '';
        var nm = v.name.trim();
        if (!nm) { err.textContent = 'Give the habit a name.'; return; }
        if (S.habits.some(function (x) { return x !== hb && !x.archived && x.name.toLowerCase() === nm.toLowerCase(); })) { err.textContent = 'You already have a habit with that name.'; return; }
        if (v.schedule === 'days' && !v.days.length) { err.textContent = 'Pick at least one day.'; return; }
        var row = { name: nm, schedule: v.schedule, days: v.schedule === 'days' ? v.days.slice().sort() : null, per_week: v.schedule === 'weekly' ? v.per_week : null, source: v.source };
        if (hb) Api.update('habits', hb.id, row).then(saved, ctx.fail);
        else { row.started_on = L.today(); row.sort_order = S.habits.reduce(function (m, x) { return Math.max(m, x.sort_order + 1); }, 0); Api.insert('habits', [row]).then(saved, ctx.fail); }
      }
      var stop = hb ? h('button', { type: 'button', class: 'btn small', onclick: function () { Api.update('habits', hb.id, { archived: true }).then(function (r) { ctx.replaceBy(S.habits, 'id', r[0]); sel = null; form = null; ctx.toast('Paused. Its history is kept.'); ctx.rerender(); }, ctx.fail); } }, 'Pause') : null;
      var del = hb ? h('button', { type: 'button', class: 'btn small danger', onclick: function () { ctx.armed(del, 'Delete with history?', function () { Api.remove('habits', hb.id).then(function () { S.habits = S.habits.filter(function (x) { return x.id !== hb.id; }); S.ticks = S.ticks.filter(function (x) { return x.habit_id !== hb.id; }); sel = null; form = null; ctx.toast('Habit deleted.'); ctx.rerender(); }, ctx.fail); }); } }, 'Delete') : null;
      var list = active(), at = list.indexOf(hb);
      function move(n) {
        var o = list.slice(); o.splice(at, 1); o.splice(at + n, 0, hb);
        Promise.all(o.map(function (x, i) { return x.sort_order === i ? null : Api.update('habits', x.id, { sort_order: i }).then(function (r) { ctx.replaceBy(S.habits, 'id', r[0]); }); })).then(ctx.rerender, ctx.fail);
      }
      return h('form', { class: 'card hform', onsubmit: submit }, h('h2', null, hb ? 'Edit habit' : 'New habit'),
        h('label', { class: 'stack' }, h('span', { class: 'label' }, 'Name'), name),
        h('div', { class: 'stackg' }, h('span', { class: 'label' }, 'How often'), group('How often', [['daily', 'Every day'], ['days', 'Chosen days'], ['weekly', 'Times a week']], function (x) { return v.schedule === x; }, function (x) { v.schedule = x; detail(); }), more),
        h('div', { class: 'stackg' }, h('span', { class: 'label' }, 'Ticked by'), group('Ticked by', [['manual', 'Me'], ['journal', 'Writing a journal entry'], ['gym', 'Logging a workout']], function (x) { return v.source === x; }, function (x) { v.source = x; })),
        err, h('div', { class: 'inline' }, h('button', { class: 'btn small primary', type: 'submit' }, hb ? 'Save' : 'Add habit'), h('button', { type: 'button', class: 'btn small', onclick: close }, 'Cancel'), stop, del),
        hb && list.length > 1 ? h('div', { class: 'inline' }, h('button', { type: 'button', class: 'btn small', disabled: at <= 0, onclick: function () { move(-1); } }, 'Move up'), h('button', { type: 'button', class: 'btn small', disabled: at >= list.length - 1, onclick: function () { move(1); } }, 'Move down')) : null);
    }

    function panel(hb) {
      var t = L.today(), m = doneMap(hb), s = L.streaks(m, hb, hb.started_on, t), WK = 16, first = L.addDays(L.weekStart(t), -7 * (WK - 1)), cells = [], got = 0, of = 0;
      for (var i = 29; i >= 0; i--) { var d = L.addDays(t, -i); if (d < hb.started_on || !due(hb, d) || (d === t && !m[d])) continue; of++; if (m[d]) got++; }
      for (i = 0; i < WK * 7; i++) { d = L.addDays(first, i); cells.push(h('i', { class: d > t || d < hb.started_on ? 'out' : m[d] ? 'on' : !due(hb, d) || hb.schedule === 'weekly' ? 'off' : 'miss' })); }
      var u = function (n) { return n + ' ' + s.unit + (n === 1 ? '' : 's'); };
      return h('section', { class: 'card hpanel' }, h('div', { class: 'ex-head' }, h('div', null, h('b', { class: 'spname' }, hb.name), h('div', { class: 'muted' }, when(hb) + ', since ' + L.fmtShort(L.dayMs(hb.started_on)))), h('button', { class: 'linkbtn', onclick: function () { form = hb.id; ctx.rerender(); } }, 'Edit')),
        h('div', { class: 'hstats' }, [['Streak', u(s.now)], ['Best', u(s.best)], ['Last 30 days', hb.schedule === 'weekly' ? u(got).replace(/weeks?/, got === 1 ? 'day' : 'days') : of ? Math.round(got / of * 100) + '%' : '-']].map(function (x) { return h('div', null, h('span', { class: 'muted' }, x[0]), h('b', null, x[1])); })),
        h('div', { class: 'heat', role: 'img', 'aria-label': 'Last ' + WK + ' weeks of ' + hb.name }, cells),
        h('div', { class: 'heatlab muted' }, h('span', null, L.fmtShort(L.dayMs(first))), h('span', null, 'Today')),
        hb.source !== 'manual' ? h('p', { class: 'muted', style: 'margin:0;font-size:14px' }, AUTO[hb.source]) : null);
    }

    return function () {
      var t = L.today(), cur = L.weekStart(t); if (!ws || ws > cur) ws = cur;
      var list = active(), days = [], tick = function () { return h('span', { class: 'tickmark', 'aria-hidden': 'true' }, '\u2713'); };
      for (var i = 0; i < 7; i++) days.push(L.addDays(ws, i));
      if (!list.some(function (x) { return x.id === sel; })) sel = list.length ? list[0].id : null;
      var todo = list.filter(function (x) { return x.started_on <= t && (due(x, t) && x.schedule !== 'weekly' || doneMap(x)[t]); }), did = todo.filter(function (x) { return doneMap(x)[t]; }).length;
      var minWs = list.reduce(function (m, x) { var w = L.weekStart(x.started_on); return w < m ? w : m; }, cur);
      var rows = list.map(function (hb) {
        var m = doneMap(hb), s = L.streaks(m, hb, hb.started_on, t), n = days.filter(function (d) { return m[d] && d >= hb.started_on; }).length, auto = hb.source !== 'manual';
        return h('li', { class: hb.id === sel ? 'sel' : '' },
          h('button', { class: 'htick' + (auto ? ' auto' : ''), 'aria-pressed': m[t] ? 'true' : 'false', 'aria-label': hb.name + ' today', onclick: function () { toggle(hb, t); } }, tick()),
          h('button', { class: 'hname', 'aria-label': 'Details for ' + hb.name, onclick: function () { sel = hb.id; form = null; ctx.rerender(); var p = document.querySelector('.hpanel'); if (p && !ctx.wide.matches) p.scrollIntoView({ block: 'center' }); } }, h('strong', null, hb.name), h('span', { class: 'muted' }, hb.schedule === 'weekly' ? n + ' of ' + hb.per_week + (ws === cur ? ' this week' : ' that week') : when(hb))),
          h('div', { class: 'hrun' }, h('b', null, String(s.now)), h('span', { class: 'muted' }, s.unit + (s.now === 1 ? '' : 's'))),
          h('div', { class: 'hdays' }, days.map(function (d, k) {
            var no = d > t || d < hb.started_on;
            return h('button', { class: 'hday' + (m[d] && !no ? ' on' : '') + (no ? ' out' : '') + (!due(hb, d) ? ' off' : '') + (d === t ? ' now' : ''), disabled: no, 'aria-pressed': m[d] ? 'true' : 'false', 'aria-label': hb.name + ', ' + L.fmtDate(d), onclick: function () { toggle(hb, d); } }, h('span', { class: 'dl' }, DOW[k].slice(0, 1)), m[d] && !no ? tick() : null);
          })));
      });
      var ed = form === 'new' ? null : S.habits.find(function (x) { return x.id === form; }), side = form && (form === 'new' || ed) ? editor(ed) : sel != null ? panel(S.habits.find(function (x) { return x.id === sel; })) : null;
      var paused = S.habits.filter(function (x) { return x.archived; });
      var add = h('button', { class: 'btn small primary', onclick: function () { form = 'new'; ctx.rerender(); var n = document.getElementById('hb-name'); if (n) { n.focus(); n.scrollIntoView({ block: 'center' }); } } }, 'Add habit');
      return h('div', { class: 'view v-habits' }, h('div', { class: 'ghead' }, h('h1', null, 'Habits'), h('div', { class: 'eyebrow' }, L.fmtDate(t))),
        h('div', { class: 'hsplit' }, h('section', { class: 'card hlist' },
          h('div', { class: 'htop' }, h('div', { class: 'wkbig' }, h('b', null, did + ' of ' + todo.length), h('span', null, 'done today')), add),
          list.length ? [h('div', { class: 'weeknav' }, h('button', { class: 'btn small', 'aria-label': 'Previous week', disabled: ws <= minWs, onclick: function () { ws = L.addDays(ws, -7); ctx.rerender(); } }, '\u2039'),
            h('div', { class: 'weeklab' }, h('strong', null, L.fmtShort(L.dayMs(ws)) + ' to ' + L.fmtShort(L.dayMs(days[6]))), ws === cur ? h('span', { class: 'muted' }, 'This week') : h('button', { class: 'linkbtn', onclick: function () { ws = cur; ctx.rerender(); } }, 'Back to this week')),
            h('button', { class: 'btn small', 'aria-label': 'Next week', disabled: ws >= cur, onclick: function () { ws = L.addDays(ws, 7); ctx.rerender(); } }, '\u203a')),
            h('ul', { class: 'hrows' }, rows)] : h('p', { class: 'muted' }, 'No habits yet. Add the first one you want to keep.'),
          paused.length ? h('details', { class: 'hpaused' }, h('summary', null, 'Paused (' + paused.length + ')'), paused.map(function (x) { return h('div', null, h('span', null, x.name), h('button', { class: 'linkbtn', onclick: function () { Api.update('habits', x.id, { archived: false }).then(function (r) { ctx.replaceBy(S.habits, 'id', r[0]); ctx.rerender(); }, ctx.fail); } }, 'Resume')); })) : null),
          side));
    };
  };
})();
