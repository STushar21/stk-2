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

  // dots: [{t,y}], line: [{t,y}]
  function lineChart(opts) {
    var dots = opts.dots || [], line = opts.line || [];
    var all = dots.concat(line);
    if (!all.length) return h('p', { class: 'muted' }, 'No data yet.');
    var W = 640, H = 250, L = 62, R = 14, T = 14, B = 36;
    var tmin = Math.min.apply(null, all.map(function (p) { return p.t; }));
    var tmax = Math.max.apply(null, all.map(function (p) { return p.t; }));
    if (tmin === tmax) { tmin -= 86400000; tmax += 86400000; }
    var ymin = Math.min.apply(null, all.map(function (p) { return p.y; }));
    var ymax = Math.max.apply(null, all.map(function (p) { return p.y; }));
    if (ymin === ymax) { ymin -= 1; ymax += 1; }
    var pad = (ymax - ymin) * 0.15; ymin -= pad; ymax += pad;
    var step = niceStep((ymax - ymin) / 4);
    var lo = Math.floor(ymin / step) * step, hi = Math.ceil(ymax / step) * step;
    function X(t) { return L + (t - tmin) / (tmax - tmin) * (W - L - R); }
    function Y(y) { return T + (hi - y) / (hi - lo) * (H - T - B); }
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': opts.label || 'Chart', class: 'chart' });
    for (var v = lo; v <= hi + step / 2; v += step) {
      svg.appendChild(s('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: '#E3E3DC', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', 'font-size': 18, fill: '#555A55' }, String(Math.round(v * 100) / 100)));
    }
    svg.appendChild(s('text', { x: L, y: H - 6, 'font-size': 18, fill: '#555A55' }, fmtShort(tmin)));
    svg.appendChild(s('text', { x: W - R, y: H - 6, 'text-anchor': 'end', 'font-size': 18, fill: '#555A55' }, fmtShort(tmax)));
    if (line.length > 1) {
      svg.appendChild(s('polyline', { points: line.map(function (p) { return X(p.t) + ',' + Y(p.y); }).join(' '), fill: 'none', stroke: '#111', 'stroke-width': 2 }));
    }
    dots.forEach(function (p, i) {
      var last = i === dots.length - 1;
      svg.appendChild(s('circle', { cx: X(p.t), cy: Y(p.y), r: last ? 5.5 : 3.5, fill: '#004225' }));
    });
    return svg;
  }

  // bars: [{label,v}]
  function barChart(bars, target, label) {
    if (!bars.length) return h('p', { class: 'muted' }, 'No data yet.');
    var W = 640, H = 220, L = 62, R = 8, T = 12, B = 36;
    var max = Math.max.apply(null, bars.map(function (b) { return b.v; }).concat([target || 0, 1]));
    var step = niceStep(max / 4), hi = Math.ceil(max / step) * step;
    var bw = (W - L - R) / bars.length;
    function Y(v) { return T + (hi - v) / hi * (H - T - B); }
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': label || 'Bar chart', class: 'chart' });
    for (var v = 0; v <= hi + 1; v += step) {
      svg.appendChild(s('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: '#E3E3DC', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', 'font-size': 18, fill: '#555A55' }, v >= 1000 ? (v / 1000) + 'k' : String(v)));
    }
    bars.forEach(function (b, i) {
      var y = Y(b.v);
      svg.appendChild(s('rect', { x: L + i * bw + bw * 0.15, y: y, width: bw * 0.7, height: Math.max(0, H - B - y), fill: '#004225' }));
    });
    if (target) svg.appendChild(s('line', { x1: L, x2: W - R, y1: Y(target), y2: Y(target), stroke: '#111', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
    svg.appendChild(s('text', { x: L, y: H - 6, 'font-size': 18, fill: '#555A55' }, bars[0].label));
    svg.appendChild(s('text', { x: W - R, y: H - 6, 'text-anchor': 'end', 'font-size': 18, fill: '#555A55' }, bars[bars.length - 1].label));
    return svg;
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

  window.L = { h: h, today: today, londonDate: londonDate, addDays: addDays, weekStart: weekStart, fmtDate: fmtDate, fmtShort: fmtShort, isDate: isDate, dayMs: dayMs, num: num, e1rm: e1rm, avg: avg, fmt1: fmt1, fmtInt: fmtInt, uuid: uuid, lineChart: lineChart, barChart: barChart, validatePlan: validatePlan };
})();
