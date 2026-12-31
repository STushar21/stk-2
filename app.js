(function () {
  var L = window.L, h = L.h;
  var S = { habits: [], ticks: [], journal: [], ex: [], workouts: [], sets: [], weights: [], steps: [], plans: [] };
  var timer = null, liftId = null, draft = null;
  var DKEY = 'stk2.draft';
  var STEP_TARGET = (window.STK2_CONFIG && window.STK2_CONFIG.stepTarget) || 10000;
  var main = document.getElementById('main');

  // ---------- small utilities ----------
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(DKEY) || 'null'); } catch (e) { return null; } }
  function saveDraft() { try { if (draft) localStorage.setItem(DKEY, JSON.stringify(draft)); else localStorage.removeItem(DKEY); } catch (e) { /* ignore */ } }
  function fail(err) {
    if (err && err.name === 'AuthError') { showLogin(); return; }
    toast((err && err.message) || 'Something went wrong.');
  }
  function replaceBy(list, key, row) {
    var i = list.findIndex(function (r) { return r[key] === row[key]; });
    if (i >= 0) list[i] = row; else list.push(row);
  }
  function findEx(name) {
    var n = String(name || '').trim().toLowerCase();
    return S.ex.find(function (e) { return e.name.trim().toLowerCase() === n; }) || null;
  }
  function planDayFor(date) {
    for (var i = 0; i < S.plans.length; i++) {
      var days = (S.plans[i].plan && S.plans[i].plan.days) || [];
      for (var j = 0; j < days.length; j++) if (days[j].date === date) return days[j];
    }
    return null;
  }
  function sameEx(row, it) {
    if (it.exercise_id != null && row.exercise_id === it.exercise_id) return true;
    return String(row.exercise_name || '').toLowerCase() === String(it.name || '').toLowerCase();
  }
  function newestFirst() {
    return S.workouts.slice().sort(function (a, b) { return new Date(b.started_at) - new Date(a.started_at); });
  }
  // Rows of the most recent workout that contains this exercise, in set order.
  function lastRows(it) {
    var ws = newestFirst();
    for (var i = 0; i < ws.length; i++) {
      var ss = S.sets.filter(function (x) { return x.workout_id === ws[i].id && sameEx(x, it); });
      if (ss.length) return ss.sort(bySet);
    }
    return [];
  }
  function bySet(a, b) { return a.position - b.position || a.set_number - b.set_number; }
  function setText(x) {
    if (x.reps != null) return (x.weight_kg != null && Number(x.weight_kg) > 0 ? Number(x.weight_kg) + ' x ' + x.reps : x.reps + ' reps') + (x.is_warmup ? ' (warm-up)' : '');
    return [[x.minutes, ' min'], [x.speed_kmh, ' km/h'], [x.incline_pct, '% incline'], [x.level, null], [x.distance_m, ' m']]
      .filter(function (p) { return p[0] != null; }).map(function (p) { return p[1] ? Number(p[0]) + p[1] : 'level ' + Number(p[0]); }).join(', ') || '-';
  }
  function lastTime(it) {
    var rows = lastRows(it).filter(function (x) { return !x.is_warmup; });
    return rows.length ? rows.map(setText).join(', ') : null;
  }
  function str(v) { return v == null ? '' : String(Number(v)); }
  // Copies last time's numbers in, never ticked as done.
  function fillFrom(it, rows) {
    if (it.kind === 'cardio') { Object.keys(it.cardio).forEach(function (k) { it.cardio[k] = str(rows[0][k]); }); return; }
    it.sets = rows.map(function (x) { return { warmup: !!x.is_warmup, kg: str(x.weight_kg), reps: str(x.reps), done: false }; });
  }
  function hasValues(it) {
    return it.kind === 'cardio' ? Object.keys(it.cardio).some(function (k) { return it.cardio[k] !== ''; })
      : it.sets.some(function (st) { return st.done || st.kg !== '' || st.reps !== ''; });
  }
  // Destructive buttons need a second tap within 4 seconds.
  function armed(btn, prompt, go) {
    if (btn.getAttribute('data-armed') === '1') return go();
    var old = Array.prototype.slice.call(btn.childNodes), label = btn.getAttribute('aria-label');
    btn.setAttribute('data-armed', '1'); btn.replaceChildren(prompt); if (label) btn.setAttribute('aria-label', label + ', tap again to confirm');
    setTimeout(function () { btn.removeAttribute('data-armed'); btn.replaceChildren.apply(btn, old); if (label) btn.setAttribute('aria-label', label); }, 4000);
  }
  function lastCity() {
    var w = newestFirst().find(function (x) { return x.city && x.city.trim(); });
    return w ? w.city.trim() : '';
  }
  function cities() {
    var out = [];
    newestFirst().forEach(function (w) {
      var c = (w.city || '').trim();
      if (c && out.length < 5 && !out.some(function (o) { return o.toLowerCase() === c.toLowerCase(); })) out.push(c);
    });
    return out;
  }
  function workingSets(rows) { return rows.filter(function (x) { return !x.is_warmup && x.weight_kg != null && x.reps != null && x.reps > 0 && Number(x.weight_kg) > 0; }); }
  function weekAvg(from, to) {
    var v = S.weights.filter(function (w) { return w.measured_on >= from && w.measured_on <= to; }).map(function (w) { return Number(w.weight_kg); });
    return L.avg(v);
  }

  // ---------- auth / boot ----------
  function showLogin() {
    if (timer) { clearInterval(timer); timer = null; }
    document.getElementById('app').hidden = true;
    var box = document.getElementById('login'); box.hidden = false; box.replaceChildren();
    var err = h('p', { class: 'err', role: 'alert' });
    var email = h('input', { class: 'field left', type: 'email', autocomplete: 'username', required: true, id: 'li-email' });
    var pw = h('input', { class: 'field left', type: 'password', autocomplete: 'current-password', required: true, id: 'li-pw' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
    var form = h('form', { onsubmit: function (e) {
      e.preventDefault(); err.textContent = ''; btn.disabled = true;
      Api.signIn(email.value.trim(), pw.value).then(boot, function (er) { err.textContent = er.message; btn.disabled = false; });
    } },
      h('div', null, h('h1', null, 'STK 2')),
      h('label', { class: 'stack' }, h('span', { class: 'label' }, 'Email'), email),
      h('label', { class: 'stack' }, h('span', { class: 'label' }, 'Password'), pw),
      err, btn);
    box.append(form);
  }

  // Journal and habits load on their own, so a problem there can never stop the gym page opening.
  function extra(q) { return Api.fetchAll(q).catch(function (e) { if (e && e.name === 'AuthError') throw e; S.missing = (e && e.message) || 'unknown error'; return []; }); }
  function loadAll() {
    S.missing = null;
    return Promise.all([
      Api.fetchAll('exercises?select=*&order=sort_order.asc,id.asc'),
      Api.fetchAll('workouts?select=*&order=started_at.asc,id.asc'),
      Api.fetchAll('workout_sets?select=*&order=id.asc'),
      Api.fetchAll('body_weights?select=*&order=measured_on.asc'),
      Api.fetchAll('daily_steps?select=*&order=step_date.asc'),
      Api.fetchAll('plans?select=*&order=week_start.asc'),
      extra('journal_entries?select=*&order=entry_date.asc'),
      extra('habits?select=*&order=sort_order.asc,id.asc'),
      extra('habit_ticks?select=*&order=tick_date.asc,id.asc')
    ]).then(function (r) { S.ex = r[0]; S.workouts = r[1]; S.sets = r[2]; S.weights = r[3]; S.steps = r[4]; S.plans = r[5]; loadedAt = Date.now(); S.journal = r[6]; S.habits = r[7]; S.ticks = r[8]; });
  }

  function boot() {
    if (!Api.signedIn()) return showLogin();
    document.getElementById('login').hidden = true;
    var app = document.getElementById('app'); app.hidden = false;
    main.replaceChildren(h('p', { class: 'muted' }, 'Loading...'));
    loadAll().then(route, function (e) {
      if (e && e.name === 'AuthError') return showLogin();
      main.replaceChildren(h('p', { class: 'err', role: 'alert' }, 'Could not load your data: ' + (e && e.message || 'unknown error')),
        h('button', { class: 'btn', onclick: boot }, 'Try again'));
    });
  }

  // iPhones can leave the page nudged upwards after the keyboard closes; put it back.
  document.addEventListener('focusout', function () {
    setTimeout(function () {
      var a = document.activeElement;
      if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) window.scrollTo(0, 0);
    }, 60);
  });

  // Coming back to the app picks up anything logged on another device, and moves on to a new day after midnight.
  var loadedAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !Api.signedIn() || !loadedAt || Date.now() - loadedAt < 60000) return;
    var a = document.activeElement;
    if (location.hash === '#workout' || document.querySelector('.hform') || Object.keys(JournalPage.unsaved()).length) return;
    if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value && !a.classList.contains('page')) return;
    loadedAt = Date.now();
    loadAll().then(function () { if (!Object.keys(JournalPage.unsaved()).length && location.hash !== '#workout') rerender(); }, function () { /* offline: keep what is shown */ });
  });

  // ---------- router ----------
  var lastTab = null, gymY = 0;
  function route(keepScroll) {
    var y = main.scrollTop;
    if (timer) { clearInterval(timer); timer = null; }
    var tab = { '#workout': 'workout', '#journal': 'journal', '#habits': 'habits' }[location.hash] || 'gym';
    paintSwitch(tab === 'workout', tab);
    // Flipping out of a workout to check something returns you to the same spot on the Gym page.
    if (tab === 'workout' && lastTab === 'gym') gymY = y;
    var top = keepScroll === true ? y : tab === 'gym' && loadDraft() ? gymY : 0;
    lastTab = tab;
    if (keepScroll !== true) weekSel = null;
    var view = tab === 'workout' ? viewWorkout() : (tab === 'journal' || tab === 'habits') && S.missing ? h('div', { class: 'view' }, h('h1', null, 'Not available'), h('p', { class: 'err' }, 'Could not load this page: ' + S.missing), h('button', { class: 'btn', onclick: boot }, 'Try again')) : tab === 'journal' ? pages.journal() : tab === 'habits' ? pages.habits() : viewGym();
    main.replaceChildren(view);
    main.scrollTop = top;
  }
  function rerender() { route(true); }
  window.addEventListener('hashchange', function () { if (Api.signedIn() && !document.getElementById('app').hidden) route(); });

  // ---------- layout ----------
  var wide = window.matchMedia('(min-width:900px)'), histSel = null;
  // The one switch between the Gym page and workout mode.
  function paintSwitch(on, tab) {
    var b = document.getElementById('modebtn'); if (!b) return;
    document.getElementById('app').classList.toggle('mode', on);
    document.getElementById('app').classList.toggle('noswitch', tab !== 'gym' && !on && !loadDraft());
    Array.prototype.forEach.call(document.querySelectorAll('#nav a'), function (a) { if (a.getAttribute('href') === '#' + (on ? 'gym' : tab)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.querySelector('span').textContent = !on && loadDraft() ? 'Back to workout' : 'Workout mode';
    b.onclick = function () { location.hash = on ? '#gym' : '#workout'; };
  }
  var clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  function modeHead(right) {
    var clock = h('div', { class: 'clock' }, clockFmt.format(new Date()));
    return { clock: clock, el: h('header', { class: 'mhead' }, h('div', null, h('div', { class: 'mdate' }, wide.matches ? L.fmtDate(L.today()) : L.dayLabel(L.dayNum(L.today()), true)), clock), right) };
  }
  function viewGym() {
    var T = L.dayNum(L.today()), p = todayParts(), k = weekParts(), gw = weightCard(T), gs = stepsCard(T), hist = wide.matches ? histDetail() : historyList();
    gw.append(p.w); gs.append(p.s);
    var head = h('div', { class: 'ghead' }, h('h1', null, 'Gym'), h('div', { class: 'eyebrow' }, L.fmtDate(L.today())));
    if (!wide.matches) return h('div', { class: 'view v-gym' }, head, p.plan, gw, gs, liftCard(), k.week, hist, k.imp, k.out);
    return h('div', { class: 'view v-gym' }, head, p.plan,
      h('div', { class: 'g1' }, gw, gs, liftCard(), h('div', { class: 'gwk' }, k.week)),
      hist, h('div', { class: 'row' }, k.imp, k.out));
  }
  wide.addEventListener('change', function () { if (Api.signedIn() && !document.getElementById('app').hidden) rerender(); });


  // ---------- Today's plan and the two logging boxes ----------
  function todayParts() {
    var t = L.today(), day = planDayFor(t), d = loadDraft();
    var planCard = null;
    if (d) {
      planCard = h('section', { class: 'card green' },
        h('div', { class: 'label' }, 'Workout in progress'),
        h('div', { class: 'big' }, d.name),
        h('a', { class: 'btn onGreen', href: '#workout' }, 'Resume workout'));
    } else if (day) {
      planCard = h('section', { class: 'card green' },
        h('div', { style: 'display:flex;justify-content:space-between;align-items:baseline' },
          h('div', { class: 'label' }, 'Planned session'), h('div', { class: 'sub' }, [day.where, day.minutes ? day.minutes + ' min' : null].filter(Boolean).join(', '))),
        h('div', { class: 'big' }, day.name),
        h('div', { class: 'lines' }, day.exercises.map(function (e) { return h('div', null, h('span', null, e.name), h('span', null, targetText(e))); })),
        h('button', { class: 'btn onGreen', onclick: function () { draft = newDraft(day); saveDraft(); location.hash = '#workout'; if (location.hash === '#workout') route(); } }, 'Start workout'));
    }

    var stepsIn = h('input', { class: 'field', type: 'number', inputmode: 'numeric', min: '0', step: '1', placeholder: 'Type steps', 'aria-label': 'Steps today' });
    var stepsBox = (
      h('div', { class: 'inline' }, stepsIn, h('button', { class: 'btn small', onclick: function () {
        var n = L.num(stepsIn.value);
        if (n == null || !Number.isInteger(n) || n < 0 || n > 100000) return toast('Enter a whole number of steps.');
        Api.insert('daily_steps', [{ step_date: t, steps: n, source: 'manual', updated_at: new Date().toISOString() }], 'user_id,step_date')
          .then(function (res) { replaceBy(S.steps, 'step_date', res[0]); S.steps.sort(function (a, b) { return a.step_date < b.step_date ? -1 : 1; }); toast('Steps saved.'); rerender(); }, fail);
      } }, 'Save')));

    var wIn = h('input', { class: 'field', type: 'number', inputmode: 'decimal', min: '30', max: '300', step: '0.1', placeholder: 'kg', 'aria-label': 'Weight today in kilograms' });
    var weightBox = (
      h('div', { class: 'inline' }, wIn, h('button', { class: 'btn small', onclick: function () {
        var n = L.num(wIn.value);
        if (n == null || n < 30 || n > 300) return toast('Enter a weight between 30 and 300 kg.');
        Api.insert('body_weights', [{ measured_on: t, weight_kg: n }], 'user_id,measured_on')
          .then(function (res) { replaceBy(S.weights, 'measured_on', res[0]); S.weights.sort(function (a, b) { return a.measured_on < b.measured_on ? -1 : 1; }); toast('Weight saved.'); rerender(); }, fail);
      } }, 'Save')));

    return { plan: planCard, s: stepsBox, w: weightBox };
  }

  function targetText(e) {
    if (e.sets != null) return e.sets + ' x ' + e.reps + (e.weight_kg != null ? ' @ ' + e.weight_kg + ' kg' : '');
    return (e.minutes != null ? e.minutes + ' min' : '') + (e.speed_kmh != null ? ', ' + e.speed_kmh + ' km/h' : '') + (e.incline_pct != null ? ', ' + e.incline_pct + '%' : '');
  }

  // ---------- Workout ----------
  function mkItem(ex, name, kind, target) {
    var it = { exercise_id: ex ? ex.id : null, name: ex ? ex.name : name, kind: kind, muscle: ex ? ex.muscle_group : null, target: target || null, sets: [], cardio: { minutes: '', level: '', distance_m: '', speed_kmh: '', incline_pct: '' } };
    if (kind === 'strength') {
      var n = target && target.sets ? target.sets : 3;
      for (var i = 0; i < n; i++) it.sets.push({ warmup: false, kg: '', reps: '', done: false });
    }
    return it;
  }
  function newDraft(day) {
    var items = day ? day.exercises.map(function (pe) {
      var ex = findEx(pe.name);
      var kind = ex ? ex.kind : (pe.sets == null ? 'cardio' : 'strength');
      return mkItem(ex, pe.name, kind, pe);
    }) : [];
    return { client_id: L.uuid(), name: day ? day.name : 'Workout', city: lastCity(), started_at: new Date().toISOString(), items: items };
  }
  function repeatDraft(w) {
    var d = newDraft(null), groups = {}, order = [];
    d.name = w.name;
    S.sets.filter(function (x) { return x.workout_id === w.id; }).sort(bySet).forEach(function (x) {
      if (!groups[x.position]) { groups[x.position] = []; order.push(x.position); }
      groups[x.position].push(x);
    });
    d.items = order.map(function (p) {
      var rows = groups[p], ex = S.ex.find(function (e) { return e.id === rows[0].exercise_id; }) || findEx(rows[0].exercise_name);
      var it = mkItem(ex, rows[0].exercise_name, ex ? ex.kind : (rows[0].reps != null ? 'strength' : 'cardio'), null);
      fillFrom(it, rows); return it;
    });
    return d;
  }

  var histCount = 10;
  function sessionPanel(w) {
    var src = historyList(w).querySelector('.inline'), by = {}, order = [];
    var rows = S.sets.filter(function (x) { return x.workout_id === w.id; }).sort(bySet);
    rows.forEach(function (x) { var k = x.position + '|' + x.exercise_name; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x); });
    var work = workingSets(rows), mins = Math.round((new Date(w.ended_at) - new Date(w.started_at)) / 60000);
    var facts = [['Time', mins >= 60 ? Math.floor(mins / 60) + 'h ' + mins % 60 + 'm' : mins + ' min'], ['Working sets', String(work.length)], ['Volume', L.fmtInt(work.reduce(function (a, x) { return a + Number(x.weight_kg) * x.reps; }, 0)) + ' kg']];
    return h('section', { class: 'card sesspanel' },
      h('div', { class: 'sphead' }, h('div', null, h('b', { class: 'spname' }, w.name), h('div', { class: 'muted' }, [L.fmtDate(L.londonDate(w.started_at)), w.city].filter(Boolean).join(', '))),
        h('div', { class: 'spfacts' }, facts.map(function (f) { return h('div', null, h('span', { class: 'muted' }, f[0]), h('b', null, f[1])); }))),
      h('div', { class: 'splist' }, order.map(function (k) { return h('div', null, h('strong', null, by[k][0].exercise_name), h('div', { class: 'pills' }, by[k].map(function (x) { return h('span', null, setText(x)); }))); })),
      src);
  }
  function histDetail() {
    var ws = newestFirst(); if (!ws.length) return null;
    var w = ws.find(function (x) { return x.id === histSel; }) || ws[0], one = sessionPanel(w);
    return h('div', { class: 'split' },
      h('section', { class: 'card list' }, h('h2', null, 'Past workouts'), h('div', { class: 'scroll' }, ws.map(function (x) {
        return h('button', { class: 'pick', 'aria-pressed': x.id === w.id ? 'true' : 'false', onclick: function () { var y = document.querySelector('.list .scroll').scrollTop; histSel = x.id; rerender(); document.querySelector('.list .scroll').scrollTop = y; } },
          h('strong', null, x.name), h('span', null, [L.dayLabel(L.dayNum(L.londonDate(x.started_at)), true), x.city].filter(Boolean).join(', ')));
      }))),
      one);
  }
  function historyList(only) {
    var ws = newestFirst();
    if (!ws.length) return null;
    return h('section', { class: 'card', id: 'history' }, only ? null : h('h2', null, 'Past workouts'),
      (only ? [only] : ws.slice(0, histCount)).map(function (w) {
        var rows = S.sets.filter(function (x) { return x.workout_id === w.id; }).sort(bySet), names = [], by = {};
        rows.forEach(function (x) { var k = x.position + '|' + x.exercise_name; if (!by[k]) { by[k] = []; names.push(k); } by[k].push(x); });
        var del = h('button', { class: 'btn small danger', onclick: function () {
          armed(del, 'Tap again to delete', function () {
            del.disabled = true;
            Api.remove('workouts', w.id).then(function () {
              S.workouts = S.workouts.filter(function (x) { return x.id !== w.id; });
              S.sets = S.sets.filter(function (x) { return x.workout_id !== w.id; });
              toast('Workout deleted.'); rerender();
            }, function (e) { del.disabled = false; fail(e); });
          });
        } }, 'Delete');
        return h('details', { class: 'hist', open: !!only },
          h('summary', null, h('span', null, h('strong', null, w.name), h('span', { class: 'muted hist-sub' }, [L.fmtDate(L.londonDate(w.started_at)), w.city].filter(Boolean).join(' - '))),
            h('span', { class: 'muted hist-n' }, names.length + (names.length === 1 ? ' exercise' : ' exercises'))),
          h('div', { class: 'hist-body' }, names.map(function (k) { return h('div', null, h('strong', null, by[k][0].exercise_name), h('div', { class: 'muted' }, by[k].map(setText).join(', '))); }),
            h('div', { class: 'inline' }, h('button', { class: 'btn small primary', onclick: function () { if (loadDraft()) return toast('Finish or discard your current workout first.'); draft = repeatDraft(w); saveDraft(); location.hash = '#workout'; } }, 'Repeat this workout'), del)));
      }),
      !only && ws.length > histCount ? h('button', { class: 'btn small', onclick: function () { histCount += 20; rerender(); } }, 'Show more') : null);
  }

  function locationPicker() {
    var opts = cities(), cur = (draft.city || '').trim();
    var known = opts.some(function (c) { return c.toLowerCase() === cur.toLowerCase(); });
    var other = h('input', { class: 'field left', 'aria-label': 'Other location', placeholder: 'Type a location', maxlength: '60', value: known ? '' : cur, oninput: function () { draft.city = other.value; saveDraft(); } });
    var wrap = h('div', { hidden: known || !cur }, other);
    var btns = opts.map(function (c) { return h('button', { type: 'button', class: 'chip', 'aria-pressed': c.toLowerCase() === cur.toLowerCase() ? 'true' : 'false', onclick: function () { draft.city = c; saveDraft(); wrap.hidden = true; mark(this); } }, c); });
    var ob = h('button', { type: 'button', class: 'chip', 'aria-pressed': cur && !known ? 'true' : 'false', onclick: function () { draft.city = other.value; saveDraft(); wrap.hidden = false; mark(ob); other.focus(); } }, 'Other');
    btns.push(ob);
    function mark(b) { btns.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); }
    return h('div', { class: 'loc' }, h('div', { class: 'label' }, 'Location'), h('div', { class: 'chips', role: 'group', 'aria-label': 'Location' }, btns), wrap);
  }

  function viewWorkout() {
    draft = loadDraft() || draft;
    if (!draft) {
      var day = planDayFor(L.today());
      {
        var mh = modeHead(null), begin = function (d) { return function () { draft = d(); saveDraft(); rerender(); }; };
        timer = setInterval(function () { mh.clock.textContent = clockFmt.format(new Date()); }, 1000);
        var seen = {}, reps = newestFirst().filter(function (w) { if (seen[w.name]) return false; seen[w.name] = 1; return true; }).slice(0, 3);
        return h('div', { class: 'view v-mode' }, mh.el, h('h1', null, 'What are you training?'),
          h('div', { class: 'starts' },
            day ? h('button', { class: 'card start', onclick: begin(function () { return newDraft(day); }) }, h('span', { class: 'label' }, 'Today\'s plan'), h('b', null, day.name), h('span', { class: 'muted' }, day.exercises.map(function (e) { return e.name; }).join(', '))) : null,
            reps.map(function (w) {
              var names = []; S.sets.filter(function (x) { return x.workout_id === w.id; }).sort(bySet).forEach(function (x) { if (names.indexOf(x.exercise_name) < 0) names.push(x.exercise_name); });
              return h('button', { class: 'card start', onclick: begin(function () { return repeatDraft(w); }) }, h('span', { class: 'label' }, 'Repeat ' + L.dayLabel(L.dayNum(L.londonDate(w.started_at)), true)), h('b', null, w.name), h('span', { class: 'muted' }, names.join(', ')));
            }),
            h('button', { class: 'card start blank', onclick: begin(function () { return newDraft(null); }) }, h('b', null, 'Empty workout'), h('span', null, 'Add exercises as you go'))));
      }
    }
    var timerEl = h('span', { class: 't' }, '00:00:00');
    function tick() {
      var s = Math.max(0, Math.floor((Date.now() - new Date(draft.started_at).getTime()) / 1000));
      timerEl.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
    }
    tick(); timer = setInterval(tick, 1000);

    var finishBtn = h('button', { class: 'btn primary', id: 'finish-btn', style: 'min-height:52px;font-size:17px', onclick: function () { finish(finishBtn); } }, 'Finish workout');
    var cards = draft.items.map(function (it) { return it.kind === 'cardio' ? cardioCard(it) : strengthCard(it); });

    var sel = h('select', { class: 'field left', 'aria-label': 'Exercise to add' },
      h('option', { value: '' }, 'Add exercise...'),
      S.ex.filter(function (e) { return !e.archived; }).slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
        .map(function (e) { return h('option', { value: String(e.id) }, e.name); }));
    var addRow = h('div', { class: 'inline' }, sel, h('button', { class: 'btn small', onclick: function () {
      if (!sel.value) return;
      var ex = S.ex.find(function (e) { return String(e.id) === sel.value; });
      draft.items.push(mkItem(ex, ex.name, ex.kind, null)); saveDraft(); rerender();
    } }, 'Add'));

    var discard = h('button', { class: 'btn danger small', onclick: function () {
      if (discard.getAttribute('data-armed') !== '1') { discard.setAttribute('data-armed', '1'); discard.textContent = 'Tap again to discard this workout'; return; }
      draft = null; saveDraft(); location.hash = '#gym'; if (location.hash === '#gym') route();
    } }, 'Discard workout');

    {
      var go = h('button', { class: 'mfin', type: 'button', onclick: function () { finishBtn.scrollIntoView({ behavior: 'auto', block: 'center' }); } }, 'Finish');
      var mh2 = modeHead(h('div', { class: 'mright' }, h('div', null, h('div', { class: 'mdate' }, draft.name), timerEl), go));
      clearInterval(timer); timer = setInterval(function () { tick(); mh2.clock.textContent = clockFmt.format(new Date()); }, 1000);
      return h('div', { class: 'view v-mode v-log' }, mh2.el, locationPicker(), h('div', { class: 'logcards' }, cards),
        h('div', { class: 'logend' }, addRow, h('div', { id: 'finish', style: 'display:flex;flex-direction:column;gap:12px' }, finishBtn, discard)));
    }
  }

  function tickSvg() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '3'); s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M5 12l5 5 9-10'); s.appendChild(p); return s;
  }

  function strengthCard(it) {
    var last = lastTime(it);
    var labels = [];
    function relabel() {
      var n = 0;
      it.sets.forEach(function (st, i) {
        if (st.warmup) labels[i].textContent = 'W'; else { n++; labels[i].textContent = String(n); }
      });
    }
    var rows = it.sets.map(function (st, i) {
      var tgt = it.target;
      var lab = h('button', { type: 'button', class: 'setno', 'aria-pressed': st.warmup ? 'true' : 'false', 'aria-label': 'Set ' + (i + 1) + ', tap to toggle warm-up', onclick: function () {
        st.warmup = !st.warmup; lab.setAttribute('aria-pressed', st.warmup ? 'true' : 'false'); relabel(); saveDraft();
      } }, '');
      labels.push(lab);
      var kg = h('input', { class: 'field', type: 'number', inputmode: 'decimal', step: '0.5', min: '0', value: st.kg, placeholder: tgt && tgt.weight_kg != null ? String(tgt.weight_kg) : '', 'aria-label': it.name + ' set ' + (i + 1) + ' kg', oninput: function () { st.kg = kg.value; saveDraft(); } });
      var reps = h('input', { class: 'field', type: 'number', inputmode: 'numeric', step: '1', min: '0', value: st.reps, placeholder: tgt && tgt.reps != null ? String(tgt.reps) : '', 'aria-label': it.name + ' set ' + (i + 1) + ' reps', oninput: function () { st.reps = reps.value; saveDraft(); } });
      var done = h('button', { type: 'button', class: 'done', 'aria-pressed': st.done ? 'true' : 'false', 'aria-label': 'Mark set ' + (i + 1) + ' done', onclick: function () {
        st.done = !st.done; done.setAttribute('aria-pressed', st.done ? 'true' : 'false'); saveDraft();
      } }, tickSvg());
      var del = h('button', { type: 'button', class: 'delset', 'aria-label': 'Delete set ' + (i + 1), onclick: function () {
        function go() { it.sets.splice(it.sets.indexOf(st), 1); saveDraft(); rerender(); }
        if (st.done || st.kg !== '' || st.reps !== '') armed(del, 'Sure?', go); else go();
      } }, '\u00d7');
      return h('div', { class: 'setgrid' }, lab, h('span', { class: 'tgt' }, tgt && tgt.sets != null ? tgt.reps + (tgt.weight_kg != null ? ' @ ' + tgt.weight_kg : '') : ''), kg, reps, done, del);
    });
    var card = h('section', { class: 'card' + (it.target && it.target.sets != null ? '' : ' notgt') },
      h('div', { class: 'ex-head' }, h('h2', null, it.name), h('span', { class: 'muted', style: 'font-size:12px' }, it.muscle || '')),
      last ? h('div', { class: 'muted', style: 'font-size:13px' }, 'Last time: ' + last) : (it.target && it.target.note ? h('div', { class: 'muted', style: 'font-size:13px' }, it.target.note) : null),
      h('div', { class: 'setgrid head' }, h('span', null, 'Set'), h('span', null, 'Target'), h('span', null, 'kg'), h('span', null, 'Reps'), h('span', null, ''), h('span', null, '')),
      rows,
      h('div', { class: 'inline' },
        h('button', { class: 'btn small', onclick: function () {
          var p = it.sets[it.sets.length - 1];
          it.sets.push({ warmup: false, kg: p ? p.kg : '', reps: p ? p.reps : '', done: false }); saveDraft(); rerender();
        } }, 'Add set'),
        useLast(it), removeEx(it)));
    relabel();
    return card;
  }

  function cardioCard(it) {
    var fields = [['minutes', 'Minutes'], ['speed_kmh', 'Speed km/h'], ['incline_pct', 'Incline %'], ['level', 'Level'], ['distance_m', 'Distance m']];
    var tg = it.target;
    return h('section', { class: 'card' },
      h('div', { class: 'ex-head' }, h('h2', null, it.name), h('span', { class: 'muted', style: 'font-size:12px' }, 'Cardio')),
      tg ? h('div', { class: 'muted', style: 'font-size:13px' }, 'Target: ' + targetText(tg)) : null,
      h('div', { class: 'cardio' }, fields.map(function (f) {
        var inp = h('input', { class: 'field', type: 'number', inputmode: 'decimal', step: 'any', min: '0', value: it.cardio[f[0]], placeholder: tg && tg[f[0]] != null ? String(tg[f[0]]) : '', oninput: function () { it.cardio[f[0]] = inp.value; saveDraft(); } });
        return h('label', null, h('span', { class: 'label' }, f[1]), inp);
      })),
      h('div', { class: 'inline' }, useLast(it), removeEx(it)));
  }

  function useLast(it) {
    var rows = lastRows(it);
    if (!rows.length) return null;
    var b = h('button', { class: 'btn small', onclick: function () {
      function go() { fillFrom(it, rows); saveDraft(); rerender(); }
      if (hasValues(it)) armed(b, 'Replace?', go); else go();
    } }, 'Use last time');
    return b;
  }
  function removeEx(it) {
    var b = h('button', { class: 'btn small', onclick: function () {
      function go() { draft.items.splice(draft.items.indexOf(it), 1); saveDraft(); rerender(); }
      if (hasValues(it)) armed(b, 'Sure?', go); else go();
    } }, 'Remove');
    return b;
  }

  function finish(btn) {
    var rows = [], problem = null;
    draft.items.forEach(function (it, i) {
      if (it.kind === 'cardio') {
        var c = it.cardio;
        var vals = {}; var any = false;
        ['minutes', 'level', 'distance_m', 'speed_kmh', 'incline_pct'].forEach(function (k) { vals[k] = L.num(c[k]); if (vals[k] != null) any = true; });
        if (any) rows.push({ position: i + 1, set_number: 1, exercise_id: it.exercise_id, exercise_name: it.name, minutes: vals.minutes, level: vals.level, distance_m: vals.distance_m, speed_kmh: vals.speed_kmh, incline_pct: vals.incline_pct });
        return;
      }
      var n = 0;
      it.sets.forEach(function (st) {
        if (!st.done) return;
        if (L.num(st.reps) == null) { problem = problem || ('Add reps for ' + it.name + ' before finishing.'); return; }
        n++;
        rows.push({ position: i + 1, set_number: n, exercise_id: it.exercise_id, exercise_name: it.name, is_warmup: !!st.warmup, reps: L.num(st.reps), weight_kg: L.num(st.kg) });
      });
    });
    if (problem) return toast(problem);
    if (!rows.length) return toast('Mark at least one set done (or fill in cardio) first.');
    btn.disabled = true; btn.textContent = 'Saving...';
    var w = { client_id: draft.client_id, name: draft.name, city: (draft.city || '').trim() || null, started_at: draft.started_at, ended_at: new Date().toISOString() };
    Api.insert('workouts', [w]).then(function (res) {
      var wk = res[0];
      rows.forEach(function (r) { r.workout_id = wk.id; });
      // PostgREST needs every row in a batch to have the same keys.
      var cols = ['workout_id', 'position', 'set_number', 'exercise_id', 'exercise_name', 'is_warmup', 'reps', 'weight_kg', 'minutes', 'level', 'distance_m', 'speed_kmh', 'incline_pct'];
      rows = rows.map(function (r) { var o = {}; cols.forEach(function (k) { o[k] = r[k] === undefined ? (k === 'is_warmup' ? false : null) : r[k]; }); return o; });
      return Api.insert('workout_sets', rows).then(function (sets) { return { wk: wk, sets: sets }; }, function (err) {
        return Api.remove('workouts', wk.id).catch(function () { /* best effort */ }).then(function () { throw err; });
      });
    }).then(function (r) {
      S.workouts.push(r.wk); S.sets = S.sets.concat(r.sets);
      draft = null; saveDraft(); toast('Workout saved.');
      location.hash = '#gym'; if (location.hash === '#gym') route();
    }, function (err) { btn.disabled = false; btn.textContent = 'Finish workout'; fail(err); });
  }

  // ---------- Progress ----------
  var wDom = null; // weight window being viewed; null = last 30 days

  function signed(v) { return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + L.fmt1(Math.abs(v)); }
  // Differences use the rounded figures, so they always match what is on screen.
  function diff(a, b) { return signed(Number(L.fmt1(a)) - Number(L.fmt1(b))); }
  function readout(day, big, unit, right, sub) {
    return h('div', { class: 'read' },
      h('div', null, h('span', { class: 'muted' }, day), h('b', null, big, unit ? h('small', null, ' ' + unit) : null)),
      h('div', { class: 'r' }, h('div', null, right), h('div', { class: 'muted' }, sub)));
  }
  function rangeChips(label, list, pick) {
    var bs = list.map(function (r) { return h('button', { class: 'chip', 'aria-pressed': 'false', onclick: function () { pick(r[0]); mark(r[0]); } }, r[1]); });
    function mark(v) { bs.forEach(function (b, i) { b.setAttribute('aria-pressed', list[i][0] === v ? 'true' : 'false'); }); }
    return { el: h('div', { class: 'chips', role: 'group', 'aria-label': label }, bs), mark: mark };
  }

  function weightCard(T) {
    if (!S.weights.length) return h('section', { class: 'card' }, h('h2', null, 'Weight'), h('p', { class: 'muted' }, 'No weigh-ins yet.'));
    var data = S.weights.map(function (w) { return { d: L.dayNum(w.measured_on), v: Number(w.weight_kg) }; });
    var line = S.weights.map(function (w) { return { d: L.dayNum(w.measured_on), v: weekAvg(L.addDays(w.measured_on, -6), w.measured_on) }; });
    var avgOn = {}; line.forEach(function (p) { avgOn[p.d] = p.v; });
    var valOn = {}; data.forEach(function (p) { valOn[p.d] = p.v; });
    var span = [Math.min(data[0].d, T - 6), Math.max(T, data[data.length - 1].d)];
    var top = h('div'), stats = h('div', { class: 'stats' }), period = h('span', { class: 'muted', style: 'font-size:14px' });
    var c = L.chart({ kind: 'line', data: data, line: line, dom: span, h: 240, label: 'Weight', say: function (d) { return L.fmt1(valOn[d]) + ' kg'; }, on: show });
    function show(d) {
      var v = c.visible(); c.set(d);
      if (!v.length) return top.replaceChildren(readout('This period', '-', '', 'No weigh-ins', ''));
      var p = d == null ? v[v.length - 1] : { d: d, v: valOn[d] };
      top.replaceChildren(readout(L.dayLabel(p.d, true), L.fmt1(p.v), 'kg', '7-day avg ' + L.fmt1(avgOn[p.d]) + ' kg', p.d === v[0].d ? '' : diff(p.v, v[0].v) + ' kg since ' + L.dayLabel(v[0].d)));
    }
    var chips = rangeChips('Weight period', [[14, '2 weeks'], [30, '30 days'], [90, '90 days'], [0, 'All']], function (n) { strip.set(n ? Math.max(span[0], span[1] - n + 1) : span[0], span[1]); });
    var strip = L.zoomStrip(line, span, function (a, b) {
      wDom = [a, b]; c.dom = wDom; chips.mark(b !== span[1] ? null : a === span[0] ? 0 : b - a + 1);
      period.textContent = L.dayLabel(a) + ' to ' + L.dayLabel(b);
      var v = c.visible(), x = v.map(function (p) { return p.v; });
      stats.replaceChildren.apply(stats, (v.length ? [['Average', L.fmt1(L.avg(x))], ['Change in average', diff(avgOn[v[v.length - 1].d], avgOn[v[0].d])], ['Lowest', L.fmt1(Math.min.apply(null, x))], ['Highest', L.fmt1(Math.max.apply(null, x))]] : [])
        .map(function (r) { return h('div', null, h('span', { class: 'muted' }, r[0]), h('b', null, r[1] + ' kg')); }));
      show(c.sel != null && c.sel >= a && c.sel <= b ? c.sel : null);
    });
    strip.wheelOn(c.el);
    if (wDom && wDom[0] >= span[0] && wDom[1] <= span[1]) strip.set(wDom[0], wDom[1]);
    else { strip.set(Math.max(span[0], span[1] - 29), span[1]); chips.mark(30); }
    return h('section', { class: 'card', id: 'p-weight' }, h('div', { class: 'ex-head' }, h('h2', null, 'Weight'), period), top, c.el, strip.el, chips.el, stats);
  }

  function liftCard() {
    var wById = {}; S.workouts.forEach(function (w) { wById[w.id] = w; });
    var good = workingSets(S.sets).filter(function (x) { return x.exercise_id != null && wById[x.workout_id]; });
    var ids = {}; good.forEach(function (x) { ids[x.exercise_id] = true; });
    var lifts = S.ex.filter(function (e) { return e.kind === 'strength' && ids[e.id]; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    if (!lifts.length) return h('section', { class: 'card' }, h('h2', null, 'Estimated 1RM'), h('p', { class: 'muted' }, 'Log a weighted set to see this.'));
    if (!lifts.some(function (e) { return e.id === liftId; })) liftId = lifts[0].id;
    var top = h('div'), sets = h('div', { class: 'sess' }), pts = [];
    var sel = h('select', { class: 'field left', 'aria-label': 'Exercise', onchange: function () { liftId = Number(sel.value); load(); } },
      lifts.map(function (e) { return h('option', { value: String(e.id), selected: e.id === liftId }, e.name); }));
    var c = L.chart({ kind: 'line', data: [], dom: [0, 1], h: 220, label: 'Estimated one-rep max', say: function (d) { return L.fmt1(at(d).v) + ' kg'; }, on: show });
    function at(d) { return pts.find(function (p) { return p.d === d; }); }
    function show(d) {
      c.set(d); var p = at(d), before = pts.filter(function (q) { return q.d < d; }).map(function (q) { return q.v; }), best = before.length ? Math.max.apply(null, before) : null, w = wById[p.set.workout_id];
      var note = best == null ? 'First session' : L.fmt1(p.v) === L.fmt1(best) ? 'Matched your best' : p.v > best ? 'New best that day' : L.fmt1(Number(L.fmt1(best)) - Number(L.fmt1(p.v))) + ' kg below best';
      top.replaceChildren(readout(L.dayLabel(d, true), L.fmt1(p.v), 'kg', note, 'Best set ' + Number(p.set.weight_kg) + ' kg x ' + p.set.reps));
      var rows = S.sets.filter(function (x) { return x.workout_id === w.id && x.exercise_id === liftId; }).sort(bySet), n = 0;
      sets.replaceChildren(h('strong', null, w.name + (w.city ? ', ' + w.city : '')), h('ul', null, rows.map(function (x) {
        return h('li', null, h('span', null, x.is_warmup ? 'Warm-up' : 'Set ' + (++n)), h('strong', null, (Number(x.weight_kg) > 0 ? Number(x.weight_kg) + ' kg x ' : '') + (x.reps == null ? '-' : x.reps)));
      })));
    }
    function load() {
      var by = {};
      good.filter(function (x) { return x.exercise_id === liftId; }).forEach(function (x) {
        var d = L.dayNum(L.londonDate(wById[x.workout_id].started_at)), v = L.e1rm(Number(x.weight_kg), x.reps);
        if (!by[d] || v > by[d].v) by[d] = { d: d, v: v, set: x };
      });
      pts = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.d - b.d; });
      c.data = pts; var a = pts[0].d, b = pts[pts.length - 1].d; c.dom = b - a < 6 ? [b - 6, b] : [a, b];
      show(b);
    }
    load();
    return h('section', { class: 'card', id: 'p-lift' }, h('h2', null, 'Estimated 1RM'), sel, top, c.el, sets);
  }

  function stepsCard(T) {
    if (!S.steps.length) return h('section', { class: 'card' }, h('h2', null, 'Steps'), h('p', { class: 'muted' }, 'No steps yet.'));
    var data = S.steps.map(function (r) { return { d: L.dayNum(r.step_date), v: r.steps }; }), on = {}; data.forEach(function (p) { on[p.d] = p.v; });
    var top = h('div'), end = Math.max(T, data[data.length - 1].d);
    var c = L.chart({ kind: 'bar', data: data, dom: [end - 29, end], target: STEP_TARGET, h: 220, label: 'Steps', say: function (d) { return L.fmtInt(on[d]); }, on: show });
    function show(d) {
      var v = c.visible(), full = v.filter(function (p) { return p.d < T; }).map(function (p) { return p.v; }); c.set(d);
      if (!v.length) return top.replaceChildren(readout('This period', '-', '', 'No steps', ''));
      var k = d == null ? v[v.length - 1].d : d, n = on[k];
      top.replaceChildren(readout(k === T ? 'Today so far' : L.dayLabel(k, true), L.fmtInt(n), '', n >= STEP_TARGET ? 'Target hit' : L.fmtInt(STEP_TARGET - n) + (k === T ? ' to go' : ' under target'), full.length ? 'Average ' + L.fmtInt(L.avg(full)) : ''));
    }
    var chips = rangeChips('Steps period', [[7, '7 days'], [30, '30 days'], [0, 'All']], function (n) { c.dom = [n ? end - n + 1 : Math.min(data[0].d, end - 6), end]; show(null); });
    chips.mark(30); show(null);
    return h('section', { class: 'card', id: 'p-steps' }, h('h2', null, 'Steps'), top, c.el, chips.el);
  }

  // ---------- Week ----------
  var SAMPLE_PLAN = '{\n  "version": 1,\n  "week_start": "2027-01-04",\n  "focus": "Strength",\n  "days": [\n    {\n      "date": "2027-01-04",\n      "name": "Push A",\n      "where": "Gym",\n      "minutes": 65,\n      "exercises": [\n        { "name": "Barbell bench press", "sets": 4, "reps": 6, "weight_kg": 80, "note": "Pause the last rep" },\n        { "name": "Treadmill", "minutes": 10, "speed_kmh": 6.5, "incline_pct": 2 }\n      ]\n    }\n  ]\n}';

  var weekSel = null; // Monday of the week being viewed; null = this week

  function weekBounds(cur) {
    var first = cur, last = cur;
    function see(d) { if (!d) return; var w = L.weekStart(d); if (w < first) first = w; }
    S.workouts.forEach(function (w) { see(L.londonDate(w.started_at)); });
    if (S.weights.length) see(S.weights[0].measured_on);
    if (S.steps.length) see(S.steps[0].step_date);
    S.plans.forEach(function (p) { see(p.week_start); if (p.week_start > last) last = p.week_start; });
    return { first: first, last: last };
  }
  function shortRange(ws) {
    var we = L.addDays(ws, 6), f = L.fmtShort(L.dayMs(ws)) + ' to ' + L.fmtShort(L.dayMs(we));
    return we.slice(0, 4) !== L.today().slice(0, 4) && ws.slice(0, 4) !== L.today().slice(0, 4) ? f + ' ' + we.slice(0, 4) : f;
  }

  function weekRows(ws) {
    var t = L.today(), cur = L.weekStart(t), we = L.addDays(ws, 6);
    var wk = S.workouts.filter(function (w) { var d = L.londonDate(w.started_at); return d >= ws && d <= we; });
    var ids = {}; wk.forEach(function (w) { ids[w.id] = true; });
    var wsets = S.sets.filter(function (x) { return ids[x.workout_id]; });
    var nSets = wsets.filter(function (x) { return !x.is_warmup && x.reps > 0; }).length;
    var vol = workingSets(wsets).reduce(function (a, x) { return a + Number(x.weight_kg) * x.reps; }, 0);
    // Today is still being counted, so it stays out of the average.
    var stepVals = S.steps.filter(function (r) { return r.step_date >= ws && r.step_date <= we && r.step_date < t; }).map(function (r) { return r.steps; });
    var wNow = weekAvg(ws, we), wPrev = weekAvg(L.addDays(ws, -7), L.addDays(ws, -1));
    // Subtract the rounded figures so the change always matches the averages on screen.
    var change = wNow != null && wPrev != null ? Number(L.fmt1(wNow)) - Number(L.fmt1(wPrev)) : null;

    return [
        ['Workouts', String(wk.length)],
        ['Working sets', String(nSets)],
        ['Volume', L.fmtInt(vol) + ' kg'],
        [ws === cur ? 'Average steps (to yesterday)' : 'Average steps', stepVals.length ? L.fmtInt(L.avg(stepVals)) : '-'],
        ['Average weight', wNow != null ? L.fmt1(wNow) + ' kg' : '-'],
        ['Change vs week before', change != null ? (change > 0 ? '+' : '') + L.fmt1(change) + ' kg' : (wNow != null ? 'No data' : '-')]
      ];
  }
  // One row per day: a filled badge means you trained, the bar is steps against the target.
  function weekCard(ws, picker, planned, focus) {
    var t = L.today(), x = weekRows(ws), out = [];
    for (var i = 0; i < 7; i++) out.push(L.addDays(ws, i));
    var stat = function (a, b) { return h('div', null, h('span', { class: 'muted' }, a), h('b', null, b)); };
    return h('section', { class: 'card wkc' }, picker,
      h('div', { class: 'wktop' }, h('div', { class: 'wkbig' }, h('b', null, x[0][1]), h('span', null, x[0][1] === '1' ? 'workout' : 'workouts')),
        h('div', { class: 'wksub' }, h('div', null, x[1][1] + ' working sets'), h('div', { class: 'muted' }, x[2][1] + ' lifted'), focus ? h('div', { class: 'muted' }, 'Plan: ' + focus) : null)),
      h('ol', { class: 'wkdays' }, out.map(function (d) {
        var wt = S.weights.find(function (r) { return r.measured_on === d; }), st = S.steps.find(function (r) { return r.step_date === d; });
        var ss = S.workouts.filter(function (w) { return L.londonDate(w.started_at) === d; }), pl = planned.find(function (p) { return p.date === d; });
        var dt = new Date(L.dayMs(d)), future = d > t, pct = st ? Math.min(100, st.steps / STEP_TARGET * 100) : 0;
        return h('li', { class: (ss.length ? 'did ' : '') + (d === t ? 'now ' : '') + (future ? 'later' : '') },
          h('div', { class: 'badge' }, h('span', null, dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })), h('b', null, String(dt.getUTCDate()))),
          h('div', { class: 'wkmid' }, h('div', { class: 'wkname' }, ss.length ? [ss.map(function (w) { return w.name; }).join(', '), ss[0].city ? h('span', { class: 'muted' }, ' ' + ss[0].city) : null] : h('span', { class: 'muted' }, pl ? pl.name + ' planned' : future ? '' : d === t ? 'Today' : 'Rest')),
            future ? null : h('div', { class: 'wkbar' + (pct >= 100 ? ' full' : '') }, h('i', { style: 'width:' + pct + '%' }))),
          h('div', { class: 'wknum' }, future ? null : [h('div', null, st ? L.fmtInt(st.steps) : '-', h('span', { class: 'muted' }, ' steps')), h('div', { class: 'muted' }, wt ? L.fmt1(Number(wt.weight_kg)) + ' kg' : 'No weigh-in')]));
      })),
      h('div', { class: 'wkfoot' }, stat('Avg steps', x[3][1]), stat('Avg weight', x[4][1]), stat('Vs last week', x[5][1])));
  }
  function weekParts() {
    var t = L.today(), cur = L.weekStart(t), ws = weekSel || cur, we = L.addDays(ws, 6), b = weekBounds(cur);
    function go(d) { weekSel = d === cur ? null : d; rerender(); }
    var picker = h('div', { class: 'weeknav' },
      h('button', { class: 'btn small', 'aria-label': 'Previous week', disabled: ws <= b.first, onclick: function () { go(L.addDays(ws, -7)); } }, '\u2039'),
      h('div', { class: 'weeklab', 'aria-live': 'polite' }, h('strong', null, shortRange(ws)),
        ws === cur ? h('span', { class: 'muted' }, 'This week') : h('button', { class: 'linkbtn', onclick: function () { go(cur); } }, 'Back to this week')),
      h('button', { class: 'btn small', 'aria-label': 'Next week', disabled: ws >= b.last, onclick: function () { go(L.addDays(ws, 7)); } }, '\u203a'));

    var plan = S.plans.find(function (p) { return p.week_start === ws; });
    var planDays = plan && plan.plan && plan.plan.days ? plan.plan.days : [];
    var ta = h('textarea', { class: 'field', 'aria-label': 'Weekly plan JSON', placeholder: SAMPLE_PLAN, spellcheck: 'false' });
    var errs = h('ul', { class: 'err', role: 'alert' });
    var importCard = h('details', { class: 'card imp' }, h('summary', null, 'Import a weekly plan'),
      h('p', { class: 'muted', style: 'margin:0;font-size:14px' }, 'Paste the plan in the fixed JSON format. Importing the same week again replaces it.'),
      ta, errs,
      h('button', { class: 'btn primary', onclick: function () {
        errs.replaceChildren();
        var obj;
        try { obj = JSON.parse(ta.value); } catch (e) { errs.append(h('li', null, 'That is not valid JSON: ' + e.message)); return; }
        var v = L.validatePlan(obj);
        if (!v.ok) { v.errors.forEach(function (m) { errs.append(h('li', null, m)); }); return; }
        var unknown = [];
        obj.days.forEach(function (d) { d.exercises.forEach(function (e) { if (!findEx(e.name) && unknown.indexOf(e.name) < 0) unknown.push(e.name); }); });
        Api.insert('plans', [{ week_start: obj.week_start, focus: obj.focus || null, plan: obj, imported_at: new Date().toISOString() }], 'user_id,week_start')
          .then(function (res) {
            replaceBy(S.plans, 'week_start', res[0]);
            toast('Plan imported for the week of ' + obj.week_start + '.' + (unknown.length ? ' Not in your exercise list: ' + unknown.join(', ') + '.' : ''));
            ta.value = ''; rerender();
          }, fail);
      } }, 'Import plan'));

    var out = h('button', { class: 'btn small', onclick: function () { Api.signOut(); JournalPage.clear(); draft = null; showLogin(); } }, 'Sign out');
    return { week: weekCard(ws, picker, planDays, plan && plan.focus), imp: importCard, out: out };
  }

  var ctx = { S: S, toast: toast, fail: fail, rerender: rerender, go: function () { route(); }, wide: wide, replaceBy: replaceBy, armed: armed };
  var pages = { journal: JournalPage(ctx), habits: HabitsPage(ctx) };

  boot();
})();
