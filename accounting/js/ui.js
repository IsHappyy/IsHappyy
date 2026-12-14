/* ui.js — DOM helpers, overlays, tables and the two chart forms.
   Charts follow the house rules: one scale, thin marks, hairline grid,
   a legend plus a table twin so no value is reachable only by hover. */
(function (global) {
  'use strict';

  var C = global.Calc;

  /* -------------------------------------------------------------- elements */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { node.dataset[d] = v[d]; });
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (v === true) node.setAttribute(k, '');
        else node.setAttribute(k, v);
      });
    }
    append(node, children);
    return node;
  }

  function append(parent, children) {
    if (children === null || children === undefined || children === false) return parent;
    if (Array.isArray(children)) { children.forEach(function (c) { append(parent, c); }); return parent; }
    parent.appendChild(children.nodeType ? children : document.createTextNode(String(children)));
    return parent;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

  function svgEl(tag, attrs) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    return node;
  }

  function icon(path) {
    var s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    s.appendChild(svgEl('path', { d: path, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return s;
  }

  var ICONS = {
    gauge:   'M3 13a9 9 0 0 1 18 0M12 13l4-4',
    docs:    'M7 3h7l4 4v14H7zM14 3v4h4',
    users:   'M4 20a5 5 0 0 1 10 0M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M16 20a5 5 0 0 1 4-5',
    boxes:   'M4 8l8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8',
    factory: 'M3 20V10l5 3V10l5 3V7l8 5v8zM7 20v-3M12 20v-3M17 20v-3',
    receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
    chart:   'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8',
    cog:     'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 2H9.8l-.4 2.5a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.5h4.4l.4-2.5a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5A7 7 0 0 0 19 12',
    plus:    'M12 5v14M5 12h14',
    close:   'M6 6l12 12M18 6L6 18',
    copy:    'M9 9h10v12H9zM5 15V3h10v2',
    sun:     'M12 4V2M12 22v-2M4 12H2M22 12h-2M6 6L4.5 4.5M19.5 19.5L18 18M18 6l1.5-1.5M4.5 19.5L6 18M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    link:    'M9 15l6-6M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1'
  };

  /* ----------------------------------------------------------------- toasts */
  var toastStack = null;
  function toast(message, bad) {
    if (!toastStack) {
      toastStack = el('div', { class: 'toast-stack', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(toastStack);
    }
    var t = el('div', { class: 'toast' + (bad ? ' bad' : ''), text: message });
    toastStack.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3600);
  }

  /* --------------------------------------------------------------- overlays
     Built in-page because the artifact frame refuses alert/confirm. */
  function overlay(opts) {
    var centred = opts.centred;
    var panel = el('div', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || '' });
    var scrim = el('div', { class: 'scrim' + (centred ? ' modal-center' : '') }, panel);

    function close() {
      if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
      document.removeEventListener('keydown', onKey);
      if (opts.onClose) opts.onClose();
      if (global.App && global.App.afterOverlay) global.App.afterOverlay();
    }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }

    var head = el('div', { class: 'drawer-head' }, [
      el('div', { class: 'titles', style: 'flex:1;min-width:0' }, [
        el('h2', { text: opts.title || '' }),
        opts.subtitle ? el('div', { class: 'sub', style: 'font-size:12.5px;color:var(--ink-2)', text: opts.subtitle }) : null
      ]),
      el('button', { class: 'btn ghost', type: 'button', 'aria-label': 'ปิด', onclick: close }, icon(ICONS.close))
    ]);
    var body = el('div', { class: 'drawer-body' });
    var foot = el('div', { class: 'drawer-foot' });

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(foot);

    scrim.addEventListener('mousedown', function (e) { if (e.target === scrim) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(scrim);

    var first = panel.querySelector('input, select, textarea, button');
    if (first) try { first.focus(); } catch (e) { /* focus is best-effort */ }

    return { scrim: scrim, panel: panel, body: body, foot: foot, head: head, close: close };
  }

  function confirmBox(opts, onYes) {
    var ov = overlay({ title: opts.title, centred: true });
    ov.body.appendChild(el('p', { text: opts.message }));
    if (opts.detail) ov.body.appendChild(el('div', { class: 'callout warning', html: opts.detail }));
    append(ov.foot, [
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn ' + (opts.danger ? 'danger' : 'primary'), type: 'button',
        text: opts.confirmLabel || 'ยืนยัน',
        onclick: function () { ov.close(); onYes(); }
      })
    ]);
    return ov;
  }

  /* --------------------------------------------------------------- clipboard */
  function copyText(text, okMessage) {
    function fallback() {
      var ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0' });
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      var done = false;
      try { done = document.execCommand('copy'); } catch (e) { done = false; }
      document.body.removeChild(ta);
      toast(done ? (okMessage || 'คัดลอกแล้ว') : 'คัดลอกไม่สำเร็จ — เลือกข้อความในช่องแล้วกด Ctrl+C', !done);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(okMessage || 'คัดลอกแล้ว');
      }, fallback);
    } else {
      fallback();
    }
  }

  /* -------------------------------------------------------------------- CSV
     Opened in a panel with a Copy button: the viewer frame refuses downloads
     that a script starts, so the text itself is the export. */
  function toCsv(headers, rows) {
    function cell(v) {
      var s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var out = [headers.map(cell).join(',')];
    rows.forEach(function (r) { out.push(r.map(cell).join(',')); });
    return out.join('\r\n');
  }

  function exportPanel(title, headers, rows, filename) {
    var csv = toCsv(headers, rows);
    var ov = overlay({ title: 'ส่งออก: ' + title, subtitle: rows.length + ' แถว · คัดลอกไปวางใน Excel หรือ Google Sheets ได้ทันที', centred: true });
    var area = el('textarea', { class: 'code-out', readonly: true, spellcheck: 'false' });
    area.value = csv;
    ov.body.appendChild(el('div', { class: 'callout', html: 'ไฟล์ CSV ใช้ตัวคั่น <strong>คอมมา</strong> และเข้ารหัส UTF-8 — เมื่อเปิดใน Excel ให้เลือกชุดอักขระ UTF-8 เพื่อให้ภาษาไทยไม่เพี้ยน' }));
    ov.body.appendChild(area);
    append(ov.foot, [
      el('span', { class: 'sub', style: 'font-size:12px;color:var(--ink-3)', text: filename || '' }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ปิด', onclick: ov.close }),
      el('button', { class: 'btn primary', type: 'button', text: 'คัดลอก CSV', onclick: function () { copyText(csv, 'คัดลอก CSV แล้ว'); } })
    ]);
    area.select();
  }

  /* ------------------------------------------------------------------ tables */
  /* columns: [{ head, cls, value(row), node(row), foot }] */
  function table(columns, rows, opts) {
    opts = opts || {};
    var thead = el('thead', null, el('tr', null, columns.map(function (c) {
      return el('th', { class: c.cls || '', text: c.head });
    })));

    var tbody = el('tbody');
    rows.forEach(function (row) {
      var tr = el('tr', opts.onRow ? { class: 'clickable', tabindex: '0' } : null, columns.map(function (c) {
        var td = el('td', { class: c.cls || '' });
        if (c.node) append(td, c.node(row));
        else td.textContent = c.value ? c.value(row) : '';
        return td;
      }));
      if (opts.onRow) {
        tr.addEventListener('click', function (e) {
          if (e.target.closest('button, a, input, select')) return;
          opts.onRow(row);
        });
        tr.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opts.onRow(row); }
        });
      }
      tbody.appendChild(tr);
    });

    var t = el('table', { class: 'grid-table' }, [thead, tbody]);

    var hasFoot = columns.some(function (c) { return c.foot !== undefined; });
    if (hasFoot && rows.length) {
      t.appendChild(el('tfoot', null, el('tr', null, columns.map(function (c) {
        return el('td', { class: c.cls || '', text: typeof c.foot === 'function' ? c.foot(rows) : (c.foot || '') });
      }))));
    }

    var wrap = el('div', { class: 'table-wrap' }, t);
    if (!rows.length) return el('div', { class: 'table-empty', text: opts.empty || 'ยังไม่มีข้อมูลในช่วงที่เลือก' });
    return wrap;
  }

  /* ------------------------------------------------------------------ charts */

  /* Grouped columns: two named series on one shared scale (never two axes). */
  function groupedColumns(opts) {
    var data = opts.data || [];               /* [{label, a, b}] */
    var nameA = opts.nameA, nameB = opts.nameB;
    var W = 720, H = 236;
    var pad = { l: 62, r: 10, t: 12, b: 34 };
    var plotW = W - pad.l - pad.r;
    var plotH = H - pad.t - pad.b;

    var max = 0;
    data.forEach(function (d) { max = Math.max(max, d.a || 0, d.b || 0); });
    var step = niceStep(max);
    var top = Math.max(step * 4, step);
    var ticks = [0, top / 4, top / 2, (top * 3) / 4, top];

    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': opts.aria || '' });

    ticks.forEach(function (v) {
      var y = pad.t + plotH - (v / top) * plotH;
      svg.appendChild(svgEl('line', { class: v === 0 ? 'axis' : 'gridline', x1: pad.l, x2: W - pad.r, y1: y, y2: y }));
      var tx = svgEl('text', { x: pad.l - 8, y: y + 3.5, 'text-anchor': 'end' });
      tx.textContent = compact(v);
      svg.appendChild(tx);
    });

    var slot = plotW / Math.max(data.length, 1);
    var barW = Math.min(20, (slot - 10) / 2);

    data.forEach(function (d, i) {
      var cx = pad.l + slot * i + slot / 2;
      var g = svgEl('g', { class: 'barset' });
      [['a', nameA, opts.colorA, -1], ['b', nameB, opts.colorB, 1]].forEach(function (s) {
        var v = Math.max(0, d[s[0]] || 0);
        var h = top > 0 ? (v / top) * plotH : 0;
        /* 2px surface gap between the paired bars, no stroke around marks */
        var x = s[3] < 0 ? cx - barW - 1 : cx + 1;
        g.appendChild(svgEl('rect', {
          x: x, y: pad.t + plotH - h, width: barW, height: Math.max(h, v > 0 ? 2 : 0),
          rx: 3, fill: s[2]
        }));
      });
      svg.appendChild(g);

      var lab = svgEl('text', { x: cx, y: H - 12, 'text-anchor': 'middle' });
      lab.textContent = d.label;
      svg.appendChild(lab);
    });

    var plot = el('div', { class: 'plot' }, svg);
    var tip = el('div', { class: 'tip', hidden: true });
    plot.appendChild(tip);

    /* Hit bands are a whole slot wide, so the target is never pinpoint. */
    data.forEach(function (d, i) {
      var band = svgEl('rect', {
        class: 'hit', x: pad.l + slot * i, y: pad.t, width: slot, height: plotH, tabindex: '0',
        'aria-label': d.label + ': ' + nameA + ' ' + C.money(d.a, 0) + ' บาท, ' + nameB + ' ' + C.money(d.b, 0) + ' บาท'
      });
      function show() {
        clear(tip);
        append(tip, [
          el('div', { class: 'tip-title', text: d.full || d.label }),
          el('div', { class: 'tip-row' }, [
            el('span', { class: 'tip-key' }, [el('span', { class: 'swatch', style: 'background:' + opts.colorA }), nameA]),
            el('span', { text: C.money(d.a, 0) })
          ]),
          el('div', { class: 'tip-row' }, [
            el('span', { class: 'tip-key' }, [el('span', { class: 'swatch', style: 'background:' + opts.colorB }), nameB]),
            el('span', { text: C.money(d.b, 0) })
          ]),
          el('div', { class: 'tip-row', style: 'margin-top:4px;border-top:1px solid var(--line);padding-top:4px' }, [
            el('span', { class: 'tip-key', text: 'ส่วนต่าง' }),
            el('span', { text: C.money((d.a || 0) - (d.b || 0), 0) })
          ])
        ]);
        tip.hidden = false;
        tip.style.left = ((pad.l + slot * i + slot / 2) / W * 100) + '%';
        tip.style.top = (pad.t + plotH * 0.08) + 'px';
      }
      function hide() { tip.hidden = true; }
      band.addEventListener('mouseenter', show);
      band.addEventListener('mousemove', show);
      band.addEventListener('mouseleave', hide);
      band.addEventListener('focus', show);
      band.addEventListener('blur', hide);
      svg.appendChild(band);
    });

    var legend = el('div', { class: 'legend' }, [
      el('span', { class: 'key' }, [el('span', { class: 'swatch', style: 'background:' + opts.colorA }), nameA]),
      el('span', { class: 'key' }, [el('span', { class: 'swatch', style: 'background:' + opts.colorB }), nameB])
    ]);

    return el('div', { class: 'chart' }, [legend, plot]);
  }

  /* Ranked meters: part-to-whole read beside its figures — never a donut. */
  function rankedMeters(rows, opts) {
    opts = opts || {};
    var max = 0;
    rows.forEach(function (r) { max = Math.max(max, r.value); });
    var list = el('div', { class: 'meters' });
    if (!rows.length) return el('div', { class: 'table-empty', text: opts.empty || 'ยังไม่มีค่าใช้จ่ายในช่วงที่เลือก' });
    rows.forEach(function (r) {
      var pct = max > 0 ? Math.max(1.5, (r.value / max) * 100) : 0;
      list.appendChild(el('div', { class: 'meter' }, [
        el('div', { class: 'name', text: r.name }),
        el('div', { class: 'amount', text: C.money(r.value, 0) + (opts.suffix || ' บาท') }),
        el('div', { class: 'track' }, el('div', {
          class: 'fill', style: 'width:' + pct + '%' + (r.color ? ';background:' + r.color : ''),
          title: r.name + ' ' + C.money(r.value, 2) + ' บาท'
        }))
      ]));
    });
    return list;
  }

  function niceStep(max) {
    if (!max || max <= 0) return 1;
    var raw = max / 4;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / mag;
    var mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return mult * mag;
  }

  function compact(v) {
    var n = Number(v) || 0;
    if (Math.abs(n) >= 1000000) return (n / 1000000).toLocaleString('th-TH', { maximumFractionDigits: 1 }) + ' ล.';
    if (Math.abs(n) >= 1000) return (n / 1000).toLocaleString('th-TH', { maximumFractionDigits: 0 }) + ' พ.';
    return n.toLocaleString('th-TH', { maximumFractionDigits: 0 });
  }

  /* A chart and its table twin, toggled in one card. */
  function chartCard(opts) {
    var mode = 'chart';
    var slot = el('div');
    var btnChart = el('button', { type: 'button', text: 'กราฟ', 'aria-pressed': 'true' });
    var btnTable = el('button', { type: 'button', text: 'ตาราง', 'aria-pressed': 'false' });

    function paint() {
      clear(slot);
      slot.appendChild(mode === 'chart' ? opts.chart() : opts.table());
      btnChart.setAttribute('aria-pressed', mode === 'chart' ? 'true' : 'false');
      btnTable.setAttribute('aria-pressed', mode === 'table' ? 'true' : 'false');
    }
    btnChart.addEventListener('click', function () { mode = 'chart'; paint(); });
    btnTable.addEventListener('click', function () { mode = 'table'; paint(); });
    paint();

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-head' }, [
        el('h2', { text: opts.title }),
        opts.hint ? el('span', { class: 'hint', text: opts.hint }) : null,
        el('div', { class: 'spacer' }),
        el('div', { class: 'seg' }, [btnChart, btnTable]),
        opts.onExport ? el('button', { class: 'btn sm', type: 'button', text: 'ส่งออก', onclick: opts.onExport }) : null
      ]),
      el('div', { class: 'card-body' }, slot)
    ]);
  }

  /* ------------------------------------------------------------------ bits */
  function statusChip(doc) {
    var S = global.Store;
    var def = S.DOC_TYPES[doc.type] || {};
    var st = S.STATUSES[doc.status] || { tone: 'neutral' };
    return el('span', { class: 'chip ' + st.tone }, [
      el('span', { class: 'dot' }),
      S.statusLabel(doc.status, def.group)
    ]);
  }

  function field(label, control, help) {
    return el('div', { class: 'field grow' }, [
      el('label', { for: control.id || null, text: label }),
      control,
      help ? el('div', { class: 'help', text: help }) : null
    ]);
  }

  function select(options, value, attrs) {
    var s = el('select', attrs || {});
    options.forEach(function (o) {
      s.appendChild(el('option', { value: o.value, text: o.label, selected: String(o.value) === String(value) }));
    });
    s.value = value === null || value === undefined ? '' : String(value);
    return s;
  }

  function card(title, bodyChildren, headExtras) {
    return el('div', { class: 'card' }, [
      title ? el('div', { class: 'card-head' }, [el('h2', { text: title }), el('div', { class: 'spacer' }), headExtras || null]) : null,
      el('div', { class: 'card-body' }, bodyChildren)
    ]);
  }

  function cardFlush(title, bodyChildren, headExtras) {
    return el('div', { class: 'card' }, [
      title ? el('div', { class: 'card-head' }, [el('h2', { text: title }), el('div', { class: 'spacer' }), headExtras || null]) : null,
      el('div', { class: 'card-body flush' }, bodyChildren)
    ]);
  }

  function tile(label, value, unit, foot, deltaText, deltaDir) {
    return el('div', { class: 'tile' }, [
      el('div', { class: 'label', text: label }),
      el('div', { class: 'value' }, [value, unit ? el('span', { class: 'unit', text: unit }) : null]),
      deltaText ? el('div', { class: 'delta ' + (deltaDir || ''), text: deltaText }) : null,
      foot ? el('div', { class: 'foot', text: foot }) : null
    ]);
  }

  global.UI = {
    el: el, append: append, clear: clear, svgEl: svgEl, icon: icon, ICONS: ICONS,
    toast: toast, overlay: overlay, confirmBox: confirmBox, copyText: copyText,
    toCsv: toCsv, exportPanel: exportPanel,
    table: table, groupedColumns: groupedColumns, rankedMeters: rankedMeters,
    chartCard: chartCard, compact: compact,
    statusChip: statusChip, field: field, select: select,
    card: card, cardFlush: cardFlush, tile: tile
  };
})(window);
