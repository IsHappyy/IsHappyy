/* tax.js — input-tax housekeeping, the monthly ภ.พ.30 working paper and the
   withholding-tax register (ภ.ง.ด.3 / ภ.ง.ด.53). */
(function (global) {
  'use strict';

  var S = global.Store, C = global.Calc, U = global.UI;
  var el = U.el, clear = U.clear;

  var period = C.monthKey(C.today());

  function vatRate() { return C.num(S.get().settings.vatRate) || 7; }

  /* Documents that carry input tax and are far enough along to claim. */
  function inputDocs() {
    return (S.get().docs || []).filter(function (d) {
      var def = S.DOC_TYPES[d.type];
      return def && def.vat === 'input' && d.status !== 'void' && d.status !== 'draft';
    }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  function outputDocs(monthKey) {
    return (S.get().docs || []).filter(function (d) {
      var def = S.DOC_TYPES[d.type];
      if (!def || (def.vat !== 'output' && def.vat !== 'output-neg')) return false;
      if (d.status === 'void' || d.status === 'draft') return false;
      return !monthKey || C.monthKey(d.date) === monthKey;
    }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  function periodPicker(onChange) {
    var keys = {};
    (S.get().docs || []).forEach(function (d) { keys[C.monthKey(d.date)] = true; });
    keys[C.monthKey(C.today())] = true;
    keys[C.shiftMonth(C.monthKey(C.today()), -1)] = true;
    var list = Object.keys(keys).sort().reverse();
    var sel = U.select(list.map(function (k) { return { value: k, label: C.monthLabelFull(k) }; }), period, { id: 'tax-period' });
    sel.addEventListener('change', function () { period = sel.value; onChange(); });
    return U.field('งวดภาษี', sel, 'ปกติยื่นงวดเดือนก่อน ภายในวันที่ 15 ของเดือนถัดไป');
  }

  /* --------------------------------------------------- input tax housekeeping */
  function renderInputTax(host, refresh) {
    clear(host);
    var rows = inputDocs();
    var pending = rows.filter(function (d) { return !d.taxInvoice || d.taxInvoice.claim === 'pending'; });
    var claimable = rows.filter(function (d) { return d.taxInvoice && d.taxInvoice.claim === 'received'; });
    var noclaim = rows.filter(function (d) { return d.taxInvoice && d.taxInvoice.claim === 'noclaim'; });

    var pendingVat = 0, claimVat = 0;
    pending.forEach(function (d) { pendingVat += C.totals(d, vatRate()).vat; });
    claimable.forEach(function (d) { claimVat += C.totals(d, vatRate()).vat; });

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('รอใบกำกับภาษี', C.money(pending.length, 0), 'ฉบับ', 'ภาษีซื้อที่ยังเคลมไม่ได้ ' + C.money(pendingVat, 0) + ' บาท'),
      U.tile('ได้รับใบกำกับภาษีแล้ว', C.money(claimable.length, 0), 'ฉบับ', 'ภาษีซื้อพร้อมเคลม ' + C.money(claimVat, 0) + ' บาท'),
      U.tile('ไม่ใช้สิทธิ์ขอคืน', C.money(noclaim.length, 0), 'ฉบับ', 'เช่น ใบกำกับภาษีอย่างย่อ'),
      U.tile('รวมเอกสารภาษีซื้อ', C.money(rows.length, 0), 'ฉบับ')
    ]));

    if (pending.length) {
      host.appendChild(el('div', { class: 'callout warning', html:
        '<strong>' + pending.length + ' ฉบับยังไม่ได้ใบกำกับภาษี</strong> — ภาษีซื้อจะนำไปเคลมใน ภ.พ.30 ไม่ได้จนกว่าจะเปลี่ยนสถานะเป็น “ได้รับใบกำกับภาษีแล้ว” และใส่เลขที่ใบกำกับ' }));
    }

    var columns = [
      { head: 'เอกสาร', cls: 'docno', node: function (d) {
        return [el('button', { class: 'rowlink', type: 'button', text: d.docNo, onclick: function () { global.Documents.openActions(d, refresh); } }),
                el('span', { class: 'sub', text: C.thaiDateShort(d.date) + ' · ' + S.DOC_TYPES[d.type].name })];
      } },
      { head: 'ผู้จำหน่าย', node: function (d) {
        var ct = S.find('contacts', d.partyId);
        return [el('span', { text: S.partyName(d.partyId) || '—' }), ct ? el('span', { class: 'sub', text: ct.taxId + (ct.branch ? ' · ' + ct.branch : '') }) : null];
      } },
      { head: 'หมวด', value: function (d) { return d.category || '—'; } },
      { head: 'ใบกำกับภาษีที่ได้รับ', node: function (d) {
        var ti = d.taxInvoice || {};
        if (!ti.no) return el('span', { class: 'muted', text: '— ยังไม่ได้รับ —' });
        return [el('span', { text: ti.no }), el('span', { class: 'sub', text: 'ลว. ' + C.thaiDateShort(ti.date) + ' · ขอคืนได้ถึงงวด ' + C.monthLabel(C.claimDeadline(ti.date)) })];
      } },
      { head: 'ฐานภาษี', cls: 'r', value: function (d) { return C.money(C.totals(d, vatRate()).base); } },
      { head: 'ภาษีซื้อ', cls: 'r', value: function (d) { return C.money(C.totals(d, vatRate()).vat); },
        foot: function (rs) { return C.money(rs.reduce(function (a, d) { return a + C.totals(d, vatRate()).vat; }, 0)); } },
      { head: 'สถานะ', node: function (d) {
        var claim = (d.taxInvoice && d.taxInvoice.claim) || 'pending';
        var tone = claim === 'received' ? 'good' : claim === 'noclaim' ? 'neutral' : 'warning';
        var label = claim === 'received' ? 'ได้รับใบกำกับภาษีแล้ว' : claim === 'noclaim' ? 'ไม่ใช้สิทธิ์ขอคืน' : 'รอใบกำกับภาษี';
        return el('span', { class: 'chip ' + tone }, [el('span', { class: 'dot' }), label]);
      } },
      { head: '', cls: 'c', node: function (d) {
        return el('button', { class: 'btn sm', type: 'button', text: 'จัดการ', onclick: function () { claimDialog(d, refresh); } });
      } }
    ];

    host.appendChild(U.cardFlush('ทะเบียนเอกสารภาษีซื้อ', U.table(columns, rows, {
      onRow: function (d) { claimDialog(d, refresh); },
      empty: 'ยังไม่มีใบรับสินค้าหรือเอกสารค่าใช้จ่ายที่มีภาษีซื้อ'
    })));

    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn', type: 'button', text: 'ส่งออกทะเบียนภาษีซื้อ', onclick: function () {
        U.exportPanel('ทะเบียนภาษีซื้อ',
          ['เอกสาร', 'วันที่', 'ผู้จำหน่าย', 'เลขผู้เสียภาษี', 'สาขา', 'หมวด', 'เลขที่ใบกำกับภาษี', 'วันที่ใบกำกับภาษี', 'ฐานภาษี', 'ภาษีซื้อ', 'สถานะ'],
          rows.map(function (d) {
            var ct = S.find('contacts', d.partyId) || {};
            var ti = d.taxInvoice || {};
            var t = C.totals(d, vatRate());
            return [d.docNo, d.date, S.partyName(d.partyId), ct.taxId || '', ct.branch || '', d.category || '',
                    ti.no || '', ti.date || '', t.base, t.vat, ti.claim || 'pending'];
          }), 'input-tax.csv');
      } })
    ]));
  }

  function claimDialog(doc, refresh) {
    var ti = doc.taxInvoice || (doc.taxInvoice = { no: '', date: '', claim: 'pending' });
    var ov = U.overlay({ title: 'ใบกำกับภาษีซื้อ — ' + doc.docNo, subtitle: S.partyName(doc.partyId) + ' · ' + C.thaiDate(doc.date), centred: true });

    var elClaim = U.select([
      { value: 'pending', label: 'รอใบกำกับภาษี' },
      { value: 'received', label: 'ได้รับใบกำกับภาษีแล้ว' },
      { value: 'noclaim', label: 'ไม่ใช้สิทธิ์ขอคืน (เช่น ใบกำกับภาษีอย่างย่อ)' }
    ], ti.claim || 'pending', {});
    var elNo = el('input', { type: 'text', value: ti.no || '' });
    var elDate = el('input', { type: 'date', value: ti.date || doc.date });
    var hint = el('div', { class: 'help' });

    function paintHint() {
      hint.textContent = elDate.value
        ? 'ใช้สิทธิ์ขอคืนภาษีซื้อได้ถึงงวด ' + C.monthLabelFull(C.claimDeadline(elDate.value)) + ' (6 เดือนนับจากงวดภาษี)'
        : 'เลือกวันที่ใบกำกับภาษีเพื่อคำนวณกำหนดใช้สิทธิ์';
    }
    elDate.addEventListener('change', paintHint);
    paintHint();

    var t = C.totals(doc, vatRate());
    ov.body.appendChild(el('div', { class: 'tiles' }, [
      U.tile('ฐานภาษี', C.money(t.base, 0), 'บาท'),
      U.tile('ภาษีซื้อ', C.money(t.vat, 0), 'บาท'),
      U.tile('รวมทั้งสิ้น', C.money(t.total, 0), 'บาท')
    ]));
    ov.body.appendChild(el('div', { class: 'form-grid' }, [
      U.field('สถานะภาษีซื้อ', elClaim),
      U.field('เลขที่ใบกำกับภาษี', elNo),
      U.field('วันที่ใบกำกับภาษี', elDate)
    ]));
    ov.body.appendChild(hint);

    U.append(ov.foot, [
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึก',
        onclick: function () {
          if (elClaim.value === 'received' && !elNo.value) { U.toast('กรุณากรอกเลขที่ใบกำกับภาษี', true); return; }
          ti.claim = elClaim.value;
          ti.no = elNo.value;
          ti.date = elDate.value;
          S.upsert('docs', doc);
          ov.close(); U.toast('อัปเดตสถานะภาษีซื้อแล้ว'); refresh();
        }
      })
    ]);
  }

  /* ------------------------------------------------------------- ภ.พ.30 ---- */
  function filingFor(key) {
    var list = S.get().vatFilings || (S.get().vatFilings = []);
    for (var i = 0; i < list.length; i++) if (list[i].period === key) return list[i];
    return null;
  }

  function renderPp30(host, refresh) {
    clear(host);

    var saved = filingFor(period);
    var outs = outputDocs(period);
    var outputTax = 0, outputBase = 0;
    outs.forEach(function (d) { outputTax += C.signedVat(d, vatRate()); outputBase += C.signedBase(d, vatRate()); });

    /* An invoice already used in another period's saved filing is spent —
       the same input tax must never be claimed twice. */
    var claimedElsewhere = {};
    (S.get().vatFilings || []).forEach(function (f) {
      if (f.period === period) return;
      (f.docIds || []).forEach(function (id) { claimedElsewhere[id] = f.period; });
    });

    /* Input invoices claimable in this period: received, dated on or before the
       period end, still inside the six-month window, and not already filed. */
    var spent = 0;
    var candidates = inputDocs().filter(function (d) {
      var ti = d.taxInvoice;
      if (!ti || ti.claim !== 'received' || !ti.date) return false;
      var m = C.monthKey(ti.date);
      if (m > period) return false;
      if (C.claimDeadline(ti.date) < period) return false;
      if (claimedElsewhere[d.id]) { spent++; return false; }
      return true;
    });

    var selected = {};
    if (saved && saved.docIds && saved.docIds.length) {
      saved.docIds.forEach(function (id) { selected[id] = true; });
    } else {
      candidates.forEach(function (d) { selected[d.id] = true; });
    }

    var carriedInput = saved ? C.num(saved.carried) : 0;
    var summarySlot = el('div');

    function selectedInputTax() {
      var sum = 0;
      candidates.forEach(function (d) { if (selected[d.id]) sum += C.totals(d, vatRate()).vat; });
      return C.round2(sum);
    }

    function paintSummary() {
      clear(summarySlot);
      var inputTax = selectedInputTax();
      var net = C.round2(outputTax - inputTax - carriedInput);
      summarySlot.appendChild(el('div', { class: 'totals-panel', style: 'max-width:380px' }, [
        row('ยอดขายที่ต้องเสียภาษี', C.money(outputBase)),
        row('ภาษีขาย', C.money(outputTax)),
        row('ภาษีซื้อที่เลือกใช้สิทธิ์', '-' + C.money(inputTax)),
        carriedInput ? row('ภาษีซื้อยกมาจากงวดก่อน', '-' + C.money(carriedInput), 'muted') : null,
        row(net >= 0 ? 'ภาษีที่ต้องชำระเพิ่ม' : 'ภาษีที่ชำระไว้เกิน (ขอคืน/ยกไปงวดหน้า)', C.money(Math.abs(net)), 'total')
      ]));
      summarySlot.appendChild(el('div', { class: 'baht-words', text: '(' + C.bahtText(Math.abs(net)) + ')' }));
      return net;

      function row(label, value, cls) {
        return el('div', { class: 'row' + (cls ? ' ' + cls : '') }, [el('span', { text: label }), el('span', { text: value })]);
      }
    }

    var elCarried = el('input', { type: 'number', value: carriedInput, step: 'any' });
    elCarried.addEventListener('input', function () { carriedInput = C.num(elCarried.value); paintSummary(); });

    host.appendChild(el('div', { class: 'filters' }, [
      periodPicker(refresh),
      U.field('ภาษีซื้อยกมาจากงวดก่อน', elCarried, 'ใส่เมื่อเริ่มใช้ระบบกลางปี หรือมียอดขอคืนยกมา'),
      el('div', { class: 'field', style: 'flex:0 0 auto' }, [
        el('label', { text: 'สถานะงวดนี้' }),
        saved
          ? el('span', { class: 'chip ' + (saved.status === 'filed' ? 'good' : 'warning') }, [el('span', { class: 'dot' }), saved.status === 'filed' ? 'ยื่นและชำระภาษีแล้ว' : 'เตรียมแบบแล้ว รอชำระภาษี'])
          : el('span', { class: 'chip neutral' }, [el('span', { class: 'dot' }), 'ยังไม่ได้เตรียมแบบ'])
      ])
    ]));

    /* output side */
    host.appendChild(U.cardFlush('ภาษีขาย — งวด ' + C.monthLabelFull(period), U.table([
      { head: 'เอกสาร', cls: 'docno', node: function (d) {
        return [el('button', { class: 'rowlink', type: 'button', text: d.docNo, onclick: function () { global.Documents.openPreview(d); } }),
                el('span', { class: 'sub', text: C.thaiDateShort(d.date) + ' · ' + S.DOC_TYPES[d.type].name })];
      } },
      { head: 'ลูกค้า', node: function (d) {
        var ct = S.find('contacts', d.partyId) || {};
        return [el('span', { text: S.partyName(d.partyId) || '—' }), el('span', { class: 'sub', text: ct.taxId || '' })];
      } },
      { head: 'มูลค่าสินค้า/บริการ', cls: 'r', value: function (d) { return C.money(C.signedBase(d, vatRate())); },
        foot: function () { return C.money(outputBase); } },
      { head: 'ภาษีขาย', cls: 'r', value: function (d) { return C.money(C.signedVat(d, vatRate())); },
        foot: function () { return C.money(outputTax); } }
    ], outs, { empty: 'งวดนี้ไม่มีเอกสารภาษีขาย' })));

    /* input side with per-document selection */
    var inputSlot = el('div');
    function renderInputTable() {
      clear(inputSlot);
      var all = candidates.every(function (d) { return selected[d.id]; });
      var toggleAll = el('input', { type: 'checkbox', checked: all && candidates.length > 0 });
      toggleAll.addEventListener('change', function () {
        candidates.forEach(function (d) { selected[d.id] = toggleAll.checked; });
        renderInputTable(); paintSummary();
      });

      inputSlot.appendChild(el('div', { class: 'card-head' }, [
        el('h2', { text: 'ภาษีซื้อที่ใช้สิทธิ์ได้ในงวดนี้' }),
        el('span', { class: 'hint', text: candidates.length + ' ฉบับ' + (spent ? ' · ใช้สิทธิ์ไปแล้วในงวดก่อน ' + spent + ' ฉบับ' : '') }),
        el('div', { class: 'spacer' }),
        el('label', { class: 'check' }, [toggleAll, 'เลือกทั้งหมด'])
      ]));

      inputSlot.appendChild(U.table([
        { head: 'ใช้สิทธิ์', cls: 'c', node: function (d) {
          var cb = el('input', { type: 'checkbox', checked: !!selected[d.id], 'aria-label': 'ใช้สิทธิ์ภาษีซื้อ ' + d.docNo });
          cb.addEventListener('change', function () { selected[d.id] = cb.checked; paintSummary(); });
          return cb;
        } },
        { head: 'ใบกำกับภาษี', cls: 'docno', node: function (d) {
          var ti = d.taxInvoice || {};
          return [el('span', { text: ti.no || '—' }), el('span', { class: 'sub', text: 'ลว. ' + C.thaiDateShort(ti.date) + ' · ' + d.docNo })];
        } },
        { head: 'ผู้จำหน่าย', node: function (d) {
          var ct = S.find('contacts', d.partyId) || {};
          return [el('span', { text: S.partyName(d.partyId) || '—' }), el('span', { class: 'sub', text: ct.taxId || '' })];
        } },
        { head: 'หมวด', value: function (d) { return d.category || '—'; } },
        { head: 'ฐานภาษี', cls: 'r', value: function (d) { return C.money(C.totals(d, vatRate()).base); } },
        { head: 'ภาษีซื้อ', cls: 'r', value: function (d) { return C.money(C.totals(d, vatRate()).vat); },
          foot: function (rs) { return C.money(rs.reduce(function (a, d) { return a + C.totals(d, vatRate()).vat; }, 0)); } },
        { head: 'ใช้สิทธิ์ได้ถึง', node: function (d) {
          var ti = d.taxInvoice || {};
          var dl = C.claimDeadline(ti.date);
          var last = C.shiftMonth(dl, 0);
          var tight = C.shiftMonth(period, 1) > last;
          return el('span', { class: 'chip ' + (tight ? 'warning' : 'neutral') }, [el('span', { class: 'dot' }), C.monthLabel(dl)]);
        } }
      ], candidates, { empty: 'ไม่มีใบกำกับภาษีซื้อที่ใช้สิทธิ์ได้ในงวดนี้ — ตรวจที่หน้า “ภาษีซื้อ” ว่าได้รับใบกำกับภาษีแล้วหรือยัง' }));
    }
    renderInputTable();
    host.appendChild(el('div', { class: 'card' }, [inputSlot]));

    /* working paper + actions */
    var net = paintSummary();

    host.appendChild(U.card('สรุปแบบ ภ.พ.30 — งวด ' + C.monthLabelFull(period), [
      el('div', { class: 'callout', html:
        'ตัวเลขชุดนี้คือข้อมูลที่กรอกลงแบบ <strong>ภ.พ.30</strong> บนเว็บไซต์กรมสรรพากร ยื่นภายใน <strong>วันที่ 15 ของเดือนถัดจากงวดภาษี</strong> (ยื่นออนไลน์ได้ถึงวันที่ 23)' }),
      summarySlot,
      el('div', { class: 'btn-row', style: 'margin-top:14px' }, [
        el('button', {
          class: 'btn primary', type: 'button', text: 'บันทึกแบบยื่นงวดนี้',
          onclick: function () {
            var inputTax = selectedInputTax();
            var rec = saved || { id: S.uid('vf'), period: period };
            rec.outputTax = C.round2(outputTax);
            rec.outputBase = C.round2(outputBase);
            rec.inputTax = inputTax;
            rec.carried = carriedInput;
            rec.net = C.round2(outputTax - inputTax - carriedInput);
            rec.docIds = candidates.filter(function (d) { return selected[d.id]; }).map(function (d) { return d.id; });
            rec.status = rec.status === 'filed' ? 'filed' : 'prepared';
            S.upsert('vatFilings', rec);
            U.toast('บันทึกแบบยื่นงวด ' + C.monthLabelFull(period) + ' แล้ว');
            refresh();
          }
        }),
        saved ? el('button', {
          class: 'btn', type: 'button', text: saved.status === 'filed' ? 'แก้ไขการชำระภาษี' : 'บันทึกการยื่นและชำระภาษี',
          onclick: function () { payDialog(saved, refresh); }
        }) : null,
        el('button', {
          class: 'btn', type: 'button', text: 'ส่งออกรายงานภาษีขาย',
          onclick: function () {
            U.exportPanel('รายงานภาษีขาย ' + C.monthLabelFull(period),
              ['ลำดับ', 'วันที่', 'เลขที่เอกสาร', 'ชื่อผู้ซื้อ', 'เลขผู้เสียภาษี', 'สาขา', 'มูลค่าสินค้า/บริการ', 'ภาษีขาย'],
              outs.map(function (d, i) {
                var ct = S.find('contacts', d.partyId) || {};
                return [i + 1, d.date, d.docNo, S.partyName(d.partyId), ct.taxId || '', ct.branch || '',
                        C.signedBase(d, vatRate()), C.signedVat(d, vatRate())];
              }), 'output-tax-' + period + '.csv');
          }
        }),
        el('button', {
          class: 'btn', type: 'button', text: 'ส่งออกรายงานภาษีซื้อ',
          onclick: function () {
            var chosen = candidates.filter(function (d) { return selected[d.id]; });
            U.exportPanel('รายงานภาษีซื้อ ' + C.monthLabelFull(period),
              ['ลำดับ', 'วันที่ใบกำกับภาษี', 'เลขที่ใบกำกับภาษี', 'ชื่อผู้ขาย', 'เลขผู้เสียภาษี', 'สาขา', 'มูลค่าสินค้า/บริการ', 'ภาษีซื้อ', 'เอกสารอ้างอิง'],
              chosen.map(function (d, i) {
                var ct = S.find('contacts', d.partyId) || {};
                var ti = d.taxInvoice || {};
                var t = C.totals(d, vatRate());
                return [i + 1, ti.date || '', ti.no || '', S.partyName(d.partyId), ct.taxId || '', ct.branch || '', t.base, t.vat, d.docNo];
              }), 'input-tax-' + period + '.csv');
          }
        })
      ])
    ]));

    /* filing history */
    var history = (S.get().vatFilings || []).slice().sort(function (a, b) { return a.period < b.period ? 1 : -1; });
    if (history.length) {
      host.appendChild(U.cardFlush('ประวัติการยื่น ภ.พ.30', U.table([
        { head: 'งวดภาษี', cls: 'docno', value: function (f) { return C.monthLabelFull(f.period); } },
        { head: 'ภาษีขาย', cls: 'r', value: function (f) { return C.money(f.outputTax); } },
        { head: 'ภาษีซื้อ', cls: 'r', value: function (f) { return C.money(f.inputTax); } },
        { head: 'ยกมา', cls: 'r', value: function (f) { return C.money(f.carried || 0); } },
        { head: 'ชำระเพิ่ม / (ขอคืน)', cls: 'r', value: function (f) {
          var n = C.num(f.net !== undefined ? f.net : (f.outputTax - f.inputTax - (f.carried || 0)));
          return n >= 0 ? C.money(n) : '(' + C.money(Math.abs(n)) + ')';
        } },
        { head: 'สถานะ', node: function (f) {
          return el('span', { class: 'chip ' + (f.status === 'filed' ? 'good' : 'warning') }, [
            el('span', { class: 'dot' }), f.status === 'filed' ? 'ยื่นแล้ว ' + (f.filedDate ? C.thaiDateShort(f.filedDate) : '') : 'รอยื่น/ชำระ'
          ]);
        } },
        { head: '', cls: 'c', node: function (f) {
          return el('button', { class: 'btn sm', type: 'button', text: 'เปิดงวดนี้', onclick: function () { period = f.period; refresh(); } });
        } }
      ], history)));
    }
  }

  function payDialog(filing, refresh) {
    var ov = U.overlay({ title: 'ยื่นและชำระภาษี — งวด ' + C.monthLabelFull(filing.period), centred: true });
    var net = C.num(filing.net !== undefined ? filing.net : (filing.outputTax - filing.inputTax - (filing.carried || 0)));
    var elDate = el('input', { type: 'date', value: filing.filedDate || C.today() });
    var elMethod = U.select(Object.keys(S.PAY_METHODS).map(function (k) { return { value: k, label: S.PAY_METHODS[k] }; }), filing.payMethod || 'transfer', {});
    var elAcct = U.select((S.get().accounts || []).map(function (a) { return { value: a.id, label: a.name }; }), filing.accountId, {});
    var mkPv = el('input', { type: 'checkbox', checked: net > 0 });

    ov.body.appendChild(el('div', { class: 'tiles' }, [
      U.tile(net >= 0 ? 'ภาษีที่ต้องชำระ' : 'ภาษีที่ขอคืน', C.money(Math.abs(net), 0), 'บาท')
    ]));
    ov.body.appendChild(el('div', { class: 'form-grid' }, [
      U.field('วันที่ยื่นแบบ/ชำระภาษี', elDate),
      U.field('วิธีชำระ', elMethod),
      U.field('บัญชีที่จ่าย', elAcct)
    ]));
    if (net > 0) {
      ov.body.appendChild(el('label', { class: 'check', style: 'margin-top:10px' },
        [mkPv, 'สร้างใบสำคัญจ่ายในทะเบียนเอกสารให้ด้วย']));
    }

    U.append(ov.foot, [
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึก',
        onclick: function () {
          filing.status = 'filed';
          filing.filedDate = elDate.value;
          filing.payMethod = elMethod.value;
          filing.accountId = elAcct.value;
          S.upsert('vatFilings', filing);

          if (net > 0 && mkPv.checked) {
            var pv = global.Documents.blankDoc('PAY', elDate.value);
            pv.id = S.uid('dc');
            pv.description = 'นำส่งภาษีมูลค่าเพิ่ม ภ.พ.30 งวด ' + C.monthLabelFull(filing.period);
            pv.refNo = 'ภ.พ.30 งวด ' + filing.period;
            pv.status = 'settled';
            pv.category = 'อื่น ๆ';
            pv.lines = [{ itemId: '', name: 'ภาษีมูลค่าเพิ่มนำส่ง งวด ' + C.monthLabelFull(filing.period), qty: 1, unit: 'งวด', unitPrice: C.round2(net), discount: 0, vatType: 'exempt' }];
            pv.payment = { date: elDate.value, method: elMethod.value, accountId: elAcct.value, feeAmount: 0 };
            S.upsert('docs', pv);
            U.toast('บันทึกการยื่นภาษี และสร้าง ' + pv.docNo + ' แล้ว');
          } else {
            U.toast('บันทึกการยื่นภาษีแล้ว');
          }
          ov.close(); refresh();
        }
      })
    ]);
  }

  /* -------------------------------------------------------------- WHT register */
  function renderWht(host, refresh) {
    clear(host);

    var rows = (S.get().docs || []).filter(function (d) {
      return d.wht && d.wht.applied && d.status !== 'void' && d.status !== 'draft';
    }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    var monthRows = rows.filter(function (d) {
      var key = C.monthKey((d.payment && d.payment.date) || d.date);
      return key === period;
    });

    function sumBy(list, form) {
      var base = 0, tax = 0, n = 0;
      list.forEach(function (d) {
        if (form && d.wht.form !== form) return;
        base += C.totals(d, vatRate()).base;
        tax += C.whtAmount(d, vatRate());
        n++;
      });
      return { base: base, tax: tax, count: n };
    }

    var p3 = sumBy(monthRows, 'pnd3');
    var p53 = sumBy(monthRows, 'pnd53');

    host.appendChild(el('div', { class: 'filters' }, [periodPicker(refresh)]));

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('ภ.ง.ด.3 (บุคคลธรรมดา)', C.money(p3.tax, 0), 'บาท', p3.count + ' รายการ · ฐาน ' + C.money(p3.base, 0) + ' บาท'),
      U.tile('ภ.ง.ด.53 (นิติบุคคล)', C.money(p53.tax, 0), 'บาท', p53.count + ' รายการ · ฐาน ' + C.money(p53.base, 0) + ' บาท'),
      U.tile('รวมนำส่งงวดนี้', C.money(p3.tax + p53.tax, 0), 'บาท', 'ยื่นภายในวันที่ 7 ของเดือนถัดไป'),
      U.tile('ใบหัก ณ ที่จ่ายทั้งหมด', C.money(rows.length, 0), 'ฉบับ')
    ]));

    if (!monthRows.length) {
      host.appendChild(el('div', { class: 'callout', html:
        'งวด ' + C.monthLabelFull(period) + ' ไม่มีรายการหักภาษี ณ ที่จ่าย — <strong>เดือนที่ไม่มีการหักไม่ต้องยื่นแบบ</strong>' }));
    }

    var columns = [
      { head: 'เลขที่ใบหัก', cls: 'docno', node: function (d) {
        return [el('span', { text: (d.wht.certNo || '— ยังไม่ออกเลขที่ —') }),
                el('span', { class: 'sub', text: 'อ้างอิง ' + d.docNo })];
      } },
      { head: 'วันที่จ่าย', value: function (d) { return C.thaiDateShort((d.payment && d.payment.date) || d.date); } },
      { head: 'ผู้ถูกหักภาษี', node: function (d) {
        var ct = S.find('contacts', d.partyId) || {};
        return [el('span', { text: S.partyName(d.partyId) || '—' }),
                el('span', { class: 'sub', text: (ct.taxId || '') + ' · ' + (ct.entity === 'person' ? 'บุคคลธรรมดา' : 'นิติบุคคล') })];
      } },
      { head: 'ประเภทเงินได้', value: function (d) {
        var t = C.whtType(d.wht.typeId);
        return t ? t.name : '—';
      } },
      { head: 'แบบยื่น', node: function (d) {
        return el('span', { class: 'chip info' }, [el('span', { class: 'dot' }), C.whtFormName(d.wht.form)]);
      } },
      { head: 'ฐานภาษี', cls: 'r', value: function (d) { return C.money(C.totals(d, vatRate()).base); },
        foot: function (rs) { return C.money(rs.reduce(function (a, d) { return a + C.totals(d, vatRate()).base; }, 0)); } },
      { head: 'อัตรา', cls: 'r', value: function (d) { return C.num(d.wht.rate) + '%'; } },
      { head: 'ภาษีที่หัก', cls: 'r', value: function (d) { return C.money(C.whtAmount(d, vatRate())); },
        foot: function (rs) { return C.money(rs.reduce(function (a, d) { return a + C.whtAmount(d, vatRate()); }, 0)); } },
      { head: '', cls: 'c', node: function (d) {
        return el('button', { class: 'btn sm', type: 'button', text: 'ใบหัก ณ ที่จ่าย', onclick: function () { certPreview(d); } });
      } }
    ];

    host.appendChild(U.cardFlush('รายการหักภาษี ณ ที่จ่าย — งวด ' + C.monthLabelFull(period),
      U.table(columns, monthRows, { empty: 'งวดนี้ไม่มีรายการหักภาษี ณ ที่จ่าย' })));

    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn', type: 'button', text: 'ส่งออก ภ.ง.ด.3', onclick: function () { exportWht('pnd3'); } }),
      el('button', { class: 'btn', type: 'button', text: 'ส่งออก ภ.ง.ด.53', onclick: function () { exportWht('pnd53'); } })
    ]));

    host.appendChild(el('div', { class: 'callout', html:
      'นำไฟล์ที่ส่งออกไปแปลงด้วยโปรแกรม <strong>RD Prep</strong> ของกรมสรรพากร แล้วอัปโหลดยื่นแบบออนไลน์ — พิมพ์ใบหัก ณ ที่จ่าย 3 ฉบับ: ฉบับที่ 1 ให้ผู้รับเงิน ฉบับที่ 2 เก็บคู่กับใบกำกับภาษีและหลักฐานการจ่าย ฉบับที่ 3 เก็บแยกไว้สำหรับงานภาษี' }));

    function exportWht(form) {
      var list = monthRows.filter(function (d) { return d.wht.form === form; });
      if (!list.length) { U.toast('งวดนี้ไม่มีรายการ ' + C.whtFormName(form), true); return; }
      U.exportPanel(C.whtFormName(form) + ' งวด ' + C.monthLabelFull(period),
        ['ลำดับ', 'เลขผู้เสียภาษีผู้ถูกหัก', 'สาขา', 'ชื่อผู้ถูกหัก', 'ที่อยู่', 'วันที่จ่าย', 'ประเภทเงินได้', 'จำนวนเงินที่จ่าย', 'อัตราภาษี', 'ภาษีที่หัก', 'เลขที่ใบหัก', 'เอกสารอ้างอิง'],
        list.map(function (d, i) {
          var ct = S.find('contacts', d.partyId) || {};
          var ty = C.whtType(d.wht.typeId) || {};
          return [i + 1, ct.taxId || '', ct.branch || '', S.partyName(d.partyId), (ct.address || '') + ' ' + (ct.postcode || ''),
                  (d.payment && d.payment.date) || d.date, ty.name || '', C.totals(d, vatRate()).base,
                  C.num(d.wht.rate), C.whtAmount(d, vatRate()), d.wht.certNo || '', d.docNo];
        }), form + '-' + period + '.csv');
    }
  }

  function certPreview(doc) {
    var org = S.get().org;
    var ct = S.find('contacts', doc.partyId) || {};
    var t = C.totals(doc, vatRate());
    var tax = C.whtAmount(doc, vatRate());
    var ty = C.whtType(doc.wht.typeId) || {};
    var payDate = (doc.payment && doc.payment.date) || doc.date;

    var ov = U.overlay({ title: 'หนังสือรับรองการหักภาษี ณ ที่จ่าย', subtitle: C.whtFormName(doc.wht.form) + ' · ' + (doc.wht.certNo || 'ยังไม่ออกเลขที่') });

    ov.body.appendChild(el('div', { class: 'paper' }, [
      el('div', { class: 'ph' }, [
        el('div', null, [
          el('div', { class: 'co', text: 'ผู้มีหน้าที่หักภาษี ณ ที่จ่าย' }),
          el('div', { style: 'font-weight:600', text: org.name }),
          el('div', { text: org.address + ' ' + org.postcode }),
          el('div', { text: 'เลขประจำตัวผู้เสียภาษี ' + org.taxId + ' (' + org.branch + ')' })
        ]),
        el('div', { class: 'meta' }, [
          el('div', { class: 'dt', text: 'หนังสือรับรองการหักภาษี ณ ที่จ่าย' }),
          el('div', { text: 'ตามมาตรา 50 ทวิ แห่งประมวลรัษฎากร' }),
          el('div', { text: 'เลขที่ ' + (doc.wht.certNo || '—') }),
          el('div', { text: 'แบบยื่น ' + C.whtFormName(doc.wht.form) })
        ])
      ]),
      el('div', { class: 'pparty' }, [
        el('div', null, [
          el('div', { class: 'k', text: 'ผู้ถูกหักภาษี ณ ที่จ่าย' }),
          el('div', { style: 'font-weight:600', text: ct.name || '—' }),
          el('div', { text: (ct.address || '') + ' ' + (ct.postcode || '') }),
          el('div', { text: 'เลขประจำตัวผู้เสียภาษี ' + (ct.taxId || '—') + (ct.branch ? ' (' + ct.branch + ')' : '') })
        ]),
        el('div', null, [
          el('div', { class: 'k', text: 'วันที่จ่ายเงิน' }),
          el('div', { text: C.thaiDate(payDate) }),
          el('div', { class: 'k', style: 'margin-top:8px', text: 'เอกสารอ้างอิง' }),
          el('div', { text: doc.docNo + (doc.description ? ' · ' + doc.description : '') })
        ])
      ]),
      el('table', null, [
        el('thead', null, el('tr', null, [
          el('th', null, 'ประเภทเงินได้พึงประเมินที่จ่าย'),
          el('th', { style: 'width:110px' }, 'วันเดือนปีที่จ่าย'),
          el('th', { style: 'width:118px' }, 'จำนวนเงินที่จ่าย'),
          el('th', { style: 'width:118px' }, 'ภาษีที่หักและนำส่ง')
        ])),
        el('tbody', null, [
          el('tr', null, [
            el('td', null, ty.name + ' (' + C.num(doc.wht.rate) + '%)'),
            el('td', null, C.thaiDateShort(payDate)),
            el('td', { class: 'r' }, C.money(t.base)),
            el('td', { class: 'r' }, C.money(tax))
          ]),
          el('tr', null, [
            el('td', { colspan: '2', style: 'text-align:right;font-weight:600' }, 'รวมเงินที่จ่ายและภาษีที่หักนำส่ง'),
            el('td', { class: 'r', style: 'font-weight:600' }, C.money(t.base)),
            el('td', { class: 'r', style: 'font-weight:600' }, C.money(tax))
          ])
        ])
      ]),
      el('div', { style: 'margin-top:10px;font-size:11.5px;color:var(--ink-2)', text: 'รวมเงินภาษีที่หักและนำส่ง (ตัวอักษร) ' + C.bahtText(tax) }),
      el('div', { class: 'psign' }, [
        el('div', { text: 'ผู้จ่ายเงิน' }),
        el('div', { text: 'วันที่ออกหนังสือรับรอง' })
      ])
    ]));

    U.append(ov.foot, [
      el('span', { style: 'font-size:12px;color:var(--ink-3)', text: 'พิมพ์ 3 ฉบับ: ให้ผู้รับเงิน / เก็บคู่หลักฐานการจ่าย / เก็บงานภาษี' }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'คัดลอกเป็นข้อความ', onclick: function () {
        U.copyText([
          'หนังสือรับรองการหักภาษี ณ ที่จ่าย (' + C.whtFormName(doc.wht.form) + ')',
          'เลขที่ ' + (doc.wht.certNo || '—'),
          'ผู้หัก: ' + org.name + ' (' + org.taxId + ')',
          'ผู้ถูกหัก: ' + (ct.name || '—') + ' (' + (ct.taxId || '—') + ')',
          'วันที่จ่าย: ' + C.thaiDate(payDate),
          'ประเภทเงินได้: ' + ty.name + ' อัตรา ' + C.num(doc.wht.rate) + '%',
          'จำนวนเงินที่จ่าย: ' + C.money(t.base) + ' บาท',
          'ภาษีที่หักและนำส่ง: ' + C.money(tax) + ' บาท (' + C.bahtText(tax) + ')',
          'เอกสารอ้างอิง: ' + doc.docNo
        ].join('\n'), 'คัดลอกใบหัก ณ ที่จ่ายแล้ว');
      } }),
      el('button', { class: 'btn', type: 'button', text: 'ปิด', onclick: ov.close })
    ]);
  }

  global.Tax = {
    renderInputTax: renderInputTax,
    renderPp30: renderPp30,
    renderWht: renderWht,
    setPeriod: function (p) { period = p; },
    getPeriod: function () { return period; }
  };
})(window);
