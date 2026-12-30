// Helpers: DOM builder (text only, never innerHTML), dates, maths, charts, plan validation.
(function () {
  var SVGNS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    var kids = Array.prototype.slice.call(arguments, 2);
    (function add(list) {
      list.forEach(function (kid) {
        if (kid == null || kid === false) return;
        if (Array.isArray(kid)) return add(kid);
        el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
      });
    })(kids);
    return el;
  }

  function s(tag, attrs, text) {
    var el = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    if (text != null) el.textContent = text;
    return el;
  }

  var londonFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
  function today() { return londonFmt.format(new Date()); }
  function londonDate(ts) { return londonFmt.format(new Date(ts)); }
  function addDays(iso, n) { var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function weekStart(iso) { var d = new Date(iso + 'T00:00:00Z'); return addDays(iso, -((d.getUTCDay() + 6) % 7)); }
  function fmtDate(iso) { return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); }
  function fmtShort(ms) { return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function isDate(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00:00Z')); }
  function dayMs(iso) { return new Date(iso + 'T00:00:00Z').getTime(); }

  function num(v) { if (v === '' || v == null) return null; var n = Number(v); return isFinite(n) ? n : null; }
  function e1rm(w, r) { return w * (1 + r / 30); }
  function avg(list) { return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null; }
  function fmt1(n) { return n == null ? '-' : (Math.round(n * 10) / 10).toFixed(1); }
  function fmtInt(n) { return n == null ? '-' : Math.round(n).toLocaleString('en-GB'); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function niceStep(raw) { var p = Math.pow(10, Math.floor(Math.log10(raw))); var f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; }

  // ---------- interactive charts ----------
  // Days are whole numbers (days since 1970), so every chart shares one simple scale.
  function dayNum(iso) { return Math.round(dayMs(iso) / 86400000); }
  function dayLabel(n, long) { return new Date(n * 86400000).toLocaleDateString('en-GB', long ? { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function onResize(el, fn) { if (window.ResizeObserver) new ResizeObserver(fn).observe(el); else setTimeout(fn, 0); }

  // o: { kind: 'line' | 'bar', data: [{d,v}], line: [{d,v}] or none, dom: [first,last], target, h, label, say(d), on(d) }
  // Drag, hover or arrow keys pick the nearest point and call on(d). Vertical drags still scroll the page.
  function chart(o) {
    var el = h('div', { class: 'plot', tabindex: '0', role: 'slider', 'aria-label': o.label, style: '--h:' + o.h + 'px' }), GL = 42, GR = 8, GT = 8, GB = 24;
    var c = { el: el, sel: null, dom: o.dom, data: o.data, set: function (d) { c.sel = d; draw(); } };
    function vis(a) { return a.filter(function (p) { return p.d >= c.dom[0] && p.d <= c.dom[1]; }); }
    c.visible = function () { return vis(c.data); };
    function draw() {
      var w = el.clientWidth, fill = getComputedStyle(el).getPropertyValue('--fill').trim() === '1', H = fill ? el.clientHeight : o.h; if (!w || H < 60) return;
      var svg = s('svg', { viewBox: '0 0 ' + w + ' ' + H, height: H, class: 'chart', 'aria-hidden': 'true' });
      var pts = vis(c.data), ln = o.line ? vis(o.line) : pts, all = pts.concat(ln).map(function (p) { return p.v; }), bot = H - GB, days = c.dom[1] - c.dom[0] + 1, bw = (w - GL - GR) / days;
      function X(d) { return GL + (d - c.dom[0] + 0.5) * bw; }
      function text(x, y, t, a) { svg.appendChild(s('text', { x: x, y: y, 'text-anchor': a, 'font-size': 12, fill: '#555A55' }, t)); }
      if (!all.length) text(w / 2, H / 2, 'Nothing logged in this period', 'middle');
      else {
        var lo = o.kind === 'bar' ? 0 : Math.min.apply(null, all), hi = Math.max.apply(null, all.concat(o.target ? [o.target] : []));
        if (o.kind !== 'bar') { var g = Math.max((hi - lo) * 0.12, 0.4); lo -= g; hi += g; }
        var st = niceStep((hi - lo) / (H < 170 ? 2 : 4)); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
        var Y = function (v) { return GT + (hi - v) / (hi - lo) * (bot - GT); };
        for (var v = lo; v <= hi + st / 2; v += st) {
          svg.appendChild(s('line', { x1: GL, x2: w - GR, y1: Y(v), y2: Y(v), stroke: '#E3E3DC' }));
          text(GL - 8, Y(v) + 4, o.kind === 'bar' && v >= 1000 ? +(v / 1000).toFixed(1) + 'k' : String(+v.toFixed(2)), 'end');
        }
        var n = Math.min(w > 560 ? 5 : 3, days);
        for (var i = 0; i < n; i++) {
          var d = n === 1 ? c.dom[0] : Math.round(c.dom[0] + (days - 1) * i / (n - 1));
          text(i === 0 ? GL : i === n - 1 ? w - GR : X(d), H - 6, dayLabel(d), i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle');
        }
        if (c.sel != null) svg.appendChild(s('line', { x1: X(c.sel), x2: X(c.sel), y1: GT, y2: bot, stroke: '#111', class: 'cursor' }));
        if (o.kind === 'bar') pts.forEach(function (p) {
          var bwid = Math.max(1, Math.min(28, bw - (bw > 6 ? 2 : 1))), r = Math.min(4, bwid / 2, bot - Y(p.v)), x = X(p.d) - bwid / 2, y = Y(p.v);
          svg.appendChild(s('path', { d: 'M' + x + ' ' + bot + 'V' + (y + r) + 'Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + 'H' + (x + bwid - r) + 'Q' + (x + bwid) + ' ' + y + ' ' + (x + bwid) + ' ' + (y + r) + 'V' + bot + 'Z', fill: c.sel == null || c.sel === p.d ? '#004225' : '#A9C4B6' }));
        });
        else {
          if (o.line) pts.forEach(function (p) { svg.appendChild(s('circle', { cx: X(p.d), cy: Y(p.v), r: 3, fill: '#A9C4B6' })); });
          svg.appendChild(s('polyline', { points: ln.map(function (p) { return X(p.d) + ',' + Y(p.v); }).join(' '), fill: 'none', stroke: '#004225', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
          if (!o.line) pts.forEach(function (p) { svg.appendChild(s('circle', { cx: X(p.d), cy: Y(p.v), r: 4, fill: '#004225', stroke: '#fff', 'stroke-width': 2 })); });
          var hit = pts.find(function (p) { return p.d === c.sel; });
          if (hit) svg.appendChild(s('circle', { cx: X(hit.d), cy: Y(hit.v), r: 7, fill: '#004225', stroke: '#fff', 'stroke-width': 3 }));
        }
        if (o.target) svg.appendChild(s('line', { x1: GL, x2: w - GR, y1: Y(o.target), y2: Y(o.target), stroke: '#111', 'stroke-dasharray': '5 4' }));
      }
      el.replaceChildren(svg);
      el.setAttribute('aria-valuemin', c.dom[0]); el.setAttribute('aria-valuemax', c.dom[1]);
      el.setAttribute('aria-valuenow', c.sel == null ? c.dom[1] : c.sel);
      el.setAttribute('aria-valuetext', c.sel == null ? 'No day selected' : dayLabel(c.sel, true) + ', ' + o.say(c.sel));
    }
    function pick(e) {
      var r = el.getBoundingClientRect(), ds = c.visible(); if (!ds.length) return;
      var d = c.dom[0] + (e.clientX - r.left - GL) / (r.width - GL - GR) * (c.dom[1] - c.dom[0] + 1) - 0.5;
      var best = ds.reduce(function (m, p) { return Math.abs(p.d - d) < Math.abs(m.d - d) ? p : m; }).d;
      if (best !== c.sel) o.on(best);
    }
    el.addEventListener('pointerdown', pick);
    el.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons || e.pressure) pick(e); });
    el.addEventListener('keydown', function (e) {
      var ds = c.visible().map(function (p) { return p.d; }), i = ds.indexOf(c.sel), last = ds.length - 1;
      var to = { ArrowLeft: i < 0 ? last : i - 1, ArrowRight: i < 0 ? last : i + 1, Home: 0, End: last }[e.key];
      if (to == null || !ds.length) return;
      e.preventDefault(); o.on(ds[clamp(to, 0, last)]);
    });
    onResize(el, draw);
    return c;
  }

  // The strip under a chart. span: [first,last] of all data; change(a,b) fires as the window is dragged or resized.
  function zoomStrip(line, span, change) {
    var total = span[1] - span[0] + 1, MIN = Math.min(7, total), dom = span.slice(), drag = null, acc = 0;
    var win = h('div', { class: 'win' }, h('i'), h('i')), svg = s('svg', { 'aria-hidden': 'true', preserveAspectRatio: 'none' }), el = h('div', { class: 'over' });
    el.append(svg, win);
    onResize(el, function () {
      var w = el.clientWidth; if (!w || !line.length) return;
      var vs = line.map(function (p) { return p.v; }), a = Math.min.apply(null, vs), b = Math.max.apply(null, vs) + 0.01;
      svg.setAttribute('viewBox', '0 0 ' + w + ' 62'); svg.setAttribute('height', 62);
      svg.replaceChildren(s('polyline', { points: line.map(function (p) { return (p.d - span[0] + 0.5) / total * w + ',' + (8 + (b - p.v) / (b - a) * 46); }).join(' '), fill: 'none', stroke: '#5E8C74', 'stroke-width': 2 }));
    });
    function set(a, b) {
      dom = [a, b]; win.style.left = (a - span[0]) / total * 100 + '%'; win.style.width = (b - a + 1) / total * 100 + '%'; change(a, b);
    }
    function pan(from, k) { k = clamp(k, span[0] - from[0], span[1] - from[1]); set(from[0] + k, from[1] + k); }
    function at(e) { var r = el.getBoundingClientRect(); return { d: span[0] + (e.clientX - r.left) / r.width * total, grip: 24 / r.width * total }; }
    el.addEventListener('pointerdown', function (e) {
      var p = at(e), len = dom[1] - dom[0], m = Math.abs(p.d - dom[0]) < p.grip ? 'l' : Math.abs(p.d - dom[1] - 1) < p.grip ? 'r' : 'm';
      if (m === 'm' && (p.d < dom[0] || p.d > dom[1] + 1)) { var a = clamp(Math.round(p.d - len / 2), span[0], span[1] - len); set(a, a + len); }
      drag = { m: m, d: p.d, dom: dom.slice() }; el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', function (e) {
      if (!drag) return; var k = Math.round(at(e).d - drag.d), f = drag.dom;
      if (drag.m === 'l') set(clamp(f[0] + k, span[0], f[1] - MIN + 1), f[1]);
      else if (drag.m === 'r') set(f[0], clamp(f[1] + k, f[0] + MIN - 1, span[1]));
      else pan(f, k);
    });
    ['pointerup', 'pointercancel'].forEach(function (t) { el.addEventListener(t, function () { drag = null; }); });
    // Trackpad: swipe sideways to move, pinch to zoom.
    function wheel(e) {
      if (!e.ctrlKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); acc += e.ctrlKey ? e.deltaY / 4 : e.deltaX / 12;
      var k = Math.trunc(acc); if (!k) return; acc -= k;
      if (!e.ctrlKey) return pan(dom, k);
      var a = clamp(dom[0] - k, span[0], dom[1] - MIN + 1); set(a, clamp(dom[1] + k, a + MIN - 1, span[1]));
    }
    return { el: el, set: set, wheelOn: function (node) { node.addEventListener('wheel', wheel, { passive: false }); } };
  }

  // Weekly plan import format, version 1.
  function validatePlan(obj) {
    var errors = [];
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, errors: ['The plan must be a JSON object.'] };
    if (obj.version !== 1) errors.push('"version" must be 1.');
    if (!isDate(obj.week_start)) errors.push('"week_start" must be a date like 2027-01-04.');
    if (obj.focus != null && typeof obj.focus !== 'string') errors.push('"focus" must be text.');
    if (!Array.isArray(obj.days) || !obj.days.length) errors.push('"days" must be a non-empty list.');
    else obj.days.forEach(function (d, i) {
      var p = 'days[' + i + ']: ';
      if (!d || typeof d !== 'object') return errors.push(p + 'must be an object.');
      if (!isDate(d.date)) errors.push(p + '"date" must be a date.');
      if (typeof d.name !== 'string' || !d.name.trim()) errors.push(p + '"name" is required.');
      if (d.where != null && typeof d.where !== 'string') errors.push(p + '"where" must be text.');
      if (d.minutes != null && typeof d.minutes !== 'number') errors.push(p + '"minutes" must be a number.');
      if (!Array.isArray(d.exercises)) return errors.push(p + '"exercises" must be a list.');
      d.exercises.forEach(function (e, j) {
        var q = p + 'exercises[' + j + ']: ';
        if (!e || typeof e.name !== 'string' || !e.name.trim()) return errors.push(q + '"name" is required.');
        var strength = e.sets != null || e.reps != null;
        if (strength) {
          if (!Number.isInteger(e.sets) || e.sets < 1) errors.push(q + '"sets" must be a whole number.');
          if (!Number.isInteger(e.reps) || e.reps < 1) errors.push(q + '"reps" must be a whole number.');
          if (e.weight_kg != null && typeof e.weight_kg !== 'number') errors.push(q + '"weight_kg" must be a number.');
        } else if (typeof e.minutes !== 'number') {
          errors.push(q + 'needs sets and reps, or minutes.');
        }
        ['speed_kmh', 'incline_pct'].forEach(function (k) { if (e[k] != null && typeof e[k] !== 'number') errors.push(q + '"' + k + '" must be a number.'); });
        if (e.note != null && typeof e.note !== 'string') errors.push(q + '"note" must be text.');
      });
    });
    return { ok: errors.length === 0, errors: errors };
  }

  window.L = { h: h, today: today, londonDate: londonDate, addDays: addDays, weekStart: weekStart, fmtDate: fmtDate, fmtShort: fmtShort, isDate: isDate, dayMs: dayMs, num: num, e1rm: e1rm, avg: avg, fmt1: fmt1, fmtInt: fmtInt, uuid: uuid, dayNum: dayNum, dayLabel: dayLabel, chart: chart, zoomStrip: zoomStrip, validatePlan: validatePlan };
})();
