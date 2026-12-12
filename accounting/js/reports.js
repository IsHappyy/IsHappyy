/* reports.js — sales, purchases, receivables/payables with ageing, cost-centre
   profitability and a condensed day book. Every report exports to CSV. */
(function (global) {
  'use strict';

  var S = global.Store, C = global.Calc, U = global.UI;
  var el = U.el, clear = U.clear;

  var range = { from: '', to: '' };
  var which = 'sales';

  var REPORTS = [
    { id: 'sales',    name: 'ยอดขายตามสินค้า' },
    { id: 'customer', name: 'ยอดขายตามลูกค้า' },
    { id: 'purchase', name: 'ซื้อและค่าใช้จ่ายตามหมวด' },
    { id: 'ar',       name: 'ลูกหนี้คงค้าง + อายุหนี้' },
    { id: 'ap',       name: 'เจ้าหนี้คงค้าง + อายุหนี้' },
    { id: 'costcenter', name: 'กำไรขั้นต้นตามศูนย์ต้นทุน' },
    { id: 'daybook', name: 'สมุดรายวัน (ย่อ)' }
  ];

  function vatRate() { return C.num(S.get().settings.vatRate) || 7; }

  function defaults() {
    if (!range.from || !range.to) {
      var key = C.monthKey(C.today());
      range.from = key + '-01';
      var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7));
      var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      range.to = key + '-' + (last < 10 ? '0' : '') + last;
    }
  }

  function inRange(iso) {
    return (!range.from || iso >= range.from) && (!range.to || iso <= range.to);
  }

  function docsInRange() {
    return (S.get().docs || []).filter(function (d) { return inRange(d.date) && d.status !== 'void'; });
  }

  /* ----------------------------------------------------------------- render */
  function render(host, refresh) {
    defaults();
    clear(host);

    var elWhich = U.select(REPORTS.map(function (r) { return { value: r.id, label: r.name }; }), which, { id: 'rep-which' });
    elWhich.addEventListener('change', function () { which = elWhich.value; refresh(); });

    var elFrom = el('input', { type: 'date', value: range.from, id: 'rep-from' });
    elFrom.addEventListener('change', function () { range.from = elFrom.value; refresh(); });
    var elTo = el('input', { type: 'date', value: range.to, id: 'rep-to' });
    elTo.addEventListener('change', function () { range.to = elTo.value; refresh(); });

    function preset(label, from, to) {
      return el('button', { class: 'btn sm', type: 'button', text: label, onclick: function () { range.from = from; range.to = to; refresh(); } });
    }
    var thisMonth = C.monthKey(C.today());
    var lastMonth = C.shiftMonth(thisMonth, -1);

    host.appendChild(el('div', { class: 'filters' }, [
      U.field('รายงาน', elWhich),
      U.field('ตั้งแต่', elFrom),
      U.field('ถึง', elTo),
      el('div', { class: 'field', style: 'flex:0 0 auto' }, [
        el('label', { text: 'ช่วงที่ใช้บ่อย' }),
        el('div', { class: 'btn-row' }, [
          preset('เดือนนี้', thisMonth + '-01', monthEnd(thisMonth)),
          preset('เดือนก่อน', lastMonth + '-01', monthEnd(lastMonth)),
          preset('ปีนี้', thisMonth.slice(0, 4) + '-01-01', thisMonth.slice(0, 4) + '-12-31')
        ])
      ])
    ]));

    var map = {
      sales: salesByItem, customer: salesByCustomer, purchase: purchaseByCategory,
      ar: receivables, ap: payables, costcenter: byCostCenter, daybook: dayBook
    };
    (map[which] || salesByItem)(host, refresh);
  }

  function monthEnd(key) {
    var y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7));
    var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return key + '-' + (last < 10 ? '0' : '') + last;
  }

  function rangeLabel() {
    return C.thaiDateShort(range.from) + ' – ' + C.thaiDateShort(range.to);
  }

  /* ------------------------------------------------------- sales by product */
  function salesByItem(host) {
    var agg = {};
    docsInRange().forEach(function (d) {
      if (!C.isRevenue(d)) return;
      var sign = d.type === 'CRN' ? -1 : 1;
      var t = C.totals(d, vatRate());
      var share = t.base === 0 ? 0 : 1;
      (d.lines || []).forEach(function (l) {
        var key = l.itemId || ('free:' + (l.name || '—'));
        var it = S.find('items', l.itemId);
        var gross = C.round2(C.num(l.qty) * C.num(l.unitPrice) - C.num(l.discount));
        var base = d.priceMode === 'inclusive' && (l.vatType || '7') === '7'
          ? C.round2(gross * 100 / (100 + vatRate())) : gross;
        if (!agg[key]) agg[key] = { name: (it ? it.code + ' · ' + it.name : (l.name || '—')), unit: l.unit || (it ? it.unit : ''), qty: 0, base: 0, docs: 0 };
        agg[key].qty += sign * C.num(l.qty);
        agg[key].base += sign * base;
        agg[key].docs += share;
      });
    });

    var rows = Object.keys(agg).map(function (k) { return agg[k]; })
      .sort(function (a, b) { return b.base - a.base; });
    var total = rows.reduce(function (a, r) { return a + r.base; }, 0);

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('ยอดขายก่อนภาษี', C.money(total, 0), 'บาท', rangeLabel()),
      U.tile('จำนวนรายการสินค้า', C.money(rows.length, 0), 'รายการ'),
      U.tile('รายการขายดีที่สุด', rows.length ? U.el('span', { style: 'font-size:16px;line-height:1.3', text: rows[0].name }) : '—', null,
        rows.length ? C.money(rows[0].base, 0) + ' บาท' : null)
    ]));

    host.appendChild(U.chartCard({
      title: 'สัดส่วนยอดขายตามสินค้า',
      hint: rangeLabel(),
      chart: function () {
        return U.rankedMeters(rows.slice(0, 8).map(function (r) { return { name: r.name, value: r.base }; }));
      },
      table: function () { return tbl(); },
      onExport: function () {
        U.exportPanel('ยอดขายตามสินค้า ' + rangeLabel(), ['สินค้า', 'หน่วย', 'จำนวน', 'ยอดขายก่อนภาษี'],
          rows.map(function (r) { return [r.name, r.unit, r.qty, C.round2(r.base)]; }), 'sales-by-item.csv');
      }
    }));

    function tbl() {
      return U.table([
        { head: 'สินค้า / บริการ', value: function (r) { return r.name; } },
        { head: 'หน่วย', value: function (r) { return r.unit || ''; } },
        { head: 'จำนวน', cls: 'r', value: function (r) { return C.qty(r.qty); } },
        { head: 'ยอดขายก่อนภาษี', cls: 'r', value: function (r) { return C.money(r.base); },
          foot: function () { return C.money(total); } },
        { head: 'สัดส่วน', cls: 'r', value: function (r) { return total ? (r.base / total * 100).toFixed(1) + '%' : '—'; } }
      ], rows, { empty: 'ช่วงนี้ไม่มียอดขาย' });
    }
  }

  /* ------------------------------------------------------ sales by customer */
  function salesByCustomer(host) {
    var agg = {};
    docsInRange().forEach(function (d) {
      if (!C.isRevenue(d)) return;
      var key = d.partyId || 'none';
      if (!agg[key]) agg[key] = { name: S.partyName(d.partyId) || 'ขายเงินสด/ไม่ระบุ', base: 0, vat: 0, docs: 0 };
      agg[key].base += C.signedBase(d, vatRate());
      agg[key].vat += C.signedVat(d, vatRate());
      agg[key].docs++;
    });
    var rows = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) { return b.base - a.base; });
    var total = rows.reduce(function (a, r) { return a + r.base; }, 0);

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('ยอดขายก่อนภาษี', C.money(total, 0), 'บาท', rangeLabel()),
      U.tile('ลูกค้าที่มียอด', C.money(rows.length, 0), 'ราย'),
      U.tile('ยอดเฉลี่ยต่อราย', C.money(rows.length ? total / rows.length : 0, 0), 'บาท')
    ]));

    host.appendChild(U.chartCard({
      title: 'ยอดขายตามลูกค้า',
      hint: rangeLabel(),
      chart: function () { return U.rankedMeters(rows.map(function (r) { return { name: r.name, value: r.base }; })); },
      table: function () {
        return U.table([
          { head: 'ลูกค้า', value: function (r) { return r.name; } },
          { head: 'เอกสาร', cls: 'r', value: function (r) { return C.money(r.docs, 0); } },
          { head: 'ก่อนภาษี', cls: 'r', value: function (r) { return C.money(r.base); }, foot: function () { return C.money(total); } },
          { head: 'ภาษีขาย', cls: 'r', value: function (r) { return C.money(r.vat); } },
          { head: 'สัดส่วน', cls: 'r', value: function (r) { return total ? (r.base / total * 100).toFixed(1) + '%' : '—'; } }
        ], rows, { empty: 'ช่วงนี้ไม่มียอดขาย' });
      },
      onExport: function () {
        U.exportPanel('ยอดขายตามลูกค้า ' + rangeLabel(), ['ลูกค้า', 'จำนวนเอกสาร', 'ก่อนภาษี', 'ภาษีขาย'],
          rows.map(function (r) { return [r.name, r.docs, C.round2(r.base), C.round2(r.vat)]; }), 'sales-by-customer.csv');
      }
    }));
  }

  /* -------------------------------------------- purchases & expense by category */
  function purchaseByCategory(host) {
    var agg = {};
    var total = 0;
    docsInRange().forEach(function (d) {
      if (!C.isCost(d)) return;
      var key = d.category || 'ไม่ระบุหมวด';
      if (!agg[key]) agg[key] = { name: key, base: 0, vat: 0, docs: 0 };
      var base = C.signedBase(d, vatRate());
      agg[key].base += base;
      agg[key].vat += C.signedVat(d, vatRate());
      agg[key].docs++;
      total += base;
    });
    var rows = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) { return b.base - a.base; });

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('ซื้อและค่าใช้จ่าย', C.money(total, 0), 'บาท', rangeLabel()),
      U.tile('หมวดที่ใช้จ่าย', C.money(rows.length, 0), 'หมวด'),
      U.tile('หมวดที่สูงสุด', rows.length ? U.el('span', { style: 'font-size:16px;line-height:1.3', text: rows[0].name }) : '—', null,
        rows.length ? C.money(rows[0].base, 0) + ' บาท' : null)
    ]));

    host.appendChild(U.chartCard({
      title: 'ค่าใช้จ่ายตามหมวด',
      hint: rangeLabel(),
      chart: function () { return U.rankedMeters(rows.map(function (r) { return { name: r.name, value: r.base }; })); },
      table: function () {
        return U.table([
          { head: 'หมวด', value: function (r) { return r.name; } },
          { head: 'เอกสาร', cls: 'r', value: function (r) { return C.money(r.docs, 0); } },
          { head: 'ก่อนภาษี', cls: 'r', value: function (r) { return C.money(r.base); }, foot: function () { return C.money(total); } },
          { head: 'ภาษีซื้อ', cls: 'r', value: function (r) { return C.money(r.vat); } },
          { head: 'สัดส่วน', cls: 'r', value: function (r) { return total ? (r.base / total * 100).toFixed(1) + '%' : '—'; } }
        ], rows, { empty: 'ช่วงนี้ไม่มีค่าใช้จ่าย' });
      },
      onExport: function () {
        U.exportPanel('ค่าใช้จ่ายตามหมวด ' + rangeLabel(), ['หมวด', 'จำนวนเอกสาร', 'ก่อนภาษี', 'ภาษีซื้อ'],
          rows.map(function (r) { return [r.name, r.docs, C.round2(r.base), C.round2(r.vat)]; }), 'expense-by-category.csv');
      }
    }));
  }

  /* -------------------------------------------------------- ageing reports */
  function ageingReport(host, side) {
    var asOf = range.to || C.today();
    var rows = (S.get().docs || []).filter(function (d) {
      if (!C.isOutstanding(d)) return false;
      if (d.date > asOf) return false;
      var def = S.DOC_TYPES[d.type];
      return side === 'ar' ? def.group === 'sale' : def.group !== 'sale';
    }).map(function (d) {
      return {
        doc: d,
        amount: C.signedTotal(d, vatRate()) - C.whtAmount(d, vatRate()) * (side === 'ap' ? 1 : 0),
        bucket: C.agingBucket(d.dueDate || d.date, asOf),
        overdue: C.daysBetween(d.dueDate || d.date, asOf)
      };
    }).sort(function (a, b) { return b.overdue - a.overdue; });

    var buckets = {};
    C.AGING_BUCKETS.forEach(function (b) { buckets[b] = 0; });
    var total = 0;
    rows.forEach(function (r) { buckets[r.bucket] += r.amount; total += r.amount; });

    var title = side === 'ar' ? 'ลูกหนี้คงค้าง' : 'เจ้าหนี้คงค้าง';
    var overdueTotal = C.AGING_BUCKETS.slice(1).reduce(function (a, b) { return a + buckets[b]; }, 0);

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile(title + 'รวม', C.money(total, 0), 'บาท', 'ณ วันที่ ' + C.thaiDate(asOf)),
      U.tile('เลยกำหนดชำระ', C.money(overdueTotal, 0), 'บาท',
        total ? (overdueTotal / total * 100).toFixed(0) + '% ของยอดคงค้าง' : null,
        overdueTotal > 0 ? 'ต้องติดตาม' : null, overdueTotal > 0 ? 'down' : ''),
      U.tile('จำนวนเอกสาร', C.money(rows.length, 0), 'ฉบับ'),
      U.tile('ค้างนานที่สุด', rows.length && rows[0].overdue > 0 ? C.money(rows[0].overdue, 0) : '0', 'วัน',
        rows.length ? rows[0].doc.docNo : null)
    ]));

    host.appendChild(U.card('สรุปตามอายุหนี้', el('div', { class: 'meters' },
      C.AGING_BUCKETS.map(function (b) {
        var max = Math.max.apply(null, C.AGING_BUCKETS.map(function (x) { return buckets[x]; }).concat([1]));
        var pct = max > 0 ? Math.max(buckets[b] > 0 ? 1.5 : 0, buckets[b] / max * 100) : 0;
        return el('div', { class: 'meter' }, [
          el('div', { class: 'name', text: b }),
          el('div', { class: 'amount', text: C.money(buckets[b], 0) + ' บาท' }),
          el('div', { class: 'track' }, el('div', { class: 'fill', style: 'width:' + pct + '%' + (b !== C.AGING_BUCKETS[0] && buckets[b] > 0 ? ';background:var(--series-2)' : '') }))
        ]);
      })
    ), el('div', { class: 'legend' }, [
      el('span', { class: 'key' }, [el('span', { class: 'swatch', style: 'background:var(--series-1)' }), 'ยังไม่ครบกำหนด']),
      el('span', { class: 'key' }, [el('span', { class: 'swatch', style: 'background:var(--series-2)' }), 'เลยกำหนด'])
    ])));

    host.appendChild(U.cardFlush(title + ' — รายเอกสาร', U.table([
      { head: 'เอกสาร', cls: 'docno', node: function (r) {
        return [el('button', { class: 'rowlink', type: 'button', text: r.doc.docNo, onclick: function () { global.Documents.openPreview(r.doc); } }),
                el('span', { class: 'sub', text: C.thaiDateShort(r.doc.date) + ' · ' + S.DOC_TYPES[r.doc.type].name })];
      } },
      { head: side === 'ar' ? 'ลูกค้า' : 'ผู้จำหน่าย', value: function (r) { return S.partyName(r.doc.partyId) || '—'; } },
      { head: 'ครบกำหนด', value: function (r) { return C.thaiDateShort(r.doc.dueDate || r.doc.date); } },
      { head: 'เลยกำหนด', cls: 'r', node: function (r) {
        if (r.overdue <= 0) return el('span', { class: 'muted', text: '—' });
        return el('span', { style: 'color:var(--crit-ink)', text: C.money(r.overdue, 0) + ' วัน' });
      } },
      { head: 'อายุหนี้', node: function (r) {
        var tone = r.bucket === C.AGING_BUCKETS[0] ? 'neutral' : r.overdue > 60 ? 'critical' : 'warning';
        return el('span', { class: 'chip ' + tone }, [el('span', { class: 'dot' }), r.bucket]);
      } },
      { head: 'ยอดคงค้าง', cls: 'r', value: function (r) { return C.money(r.amount); }, foot: function () { return C.money(total); } }
    ], rows, { empty: 'ไม่มียอดคงค้าง ณ วันที่เลือก' })));

    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn', type: 'button', text: 'ส่งออก CSV', onclick: function () {
        U.exportPanel(title, ['เอกสาร', 'วันที่', 'ประเภท', 'คู่ค้า', 'ครบกำหนด', 'เลยกำหนด (วัน)', 'อายุหนี้', 'ยอดคงค้าง'],
          rows.map(function (r) {
            return [r.doc.docNo, r.doc.date, S.DOC_TYPES[r.doc.type].name, S.partyName(r.doc.partyId),
                    r.doc.dueDate || r.doc.date, Math.max(0, r.overdue), r.bucket, C.round2(r.amount)];
          }), side + '-ageing.csv');
      } })
    ]));
  }

  function receivables(host) { ageingReport(host, 'ar'); }
  function payables(host) { ageingReport(host, 'ap'); }

  /* -------------------------------------------------- cost-centre gross margin */
  function byCostCenter(host) {
    var rows = (S.get().costCenters || []).map(function (cc) {
      var income = 0, cost = 0, n = 0;
      docsInRange().forEach(function (d) {
        if (d.costCenterId !== cc.id) return;
        n++;
        if (C.isRevenue(d)) income += C.signedBase(d, vatRate());
        else if (C.isCost(d)) cost += C.signedBase(d, vatRate());
      });
      return { cc: cc, income: income, cost: cost, margin: income - cost, docs: n };
    });
    var totals = rows.reduce(function (a, r) {
      a.income += r.income; a.cost += r.cost; a.margin += r.margin; return a;
    }, { income: 0, cost: 0, margin: 0 });

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('รายได้รวม', C.money(totals.income, 0), 'บาท', rangeLabel()),
      U.tile('ต้นทุนและค่าใช้จ่าย', C.money(totals.cost, 0), 'บาท'),
      U.tile('ส่วนต่างรวม', C.money(totals.margin, 0), 'บาท',
        totals.income ? 'อัตรา ' + (totals.margin / totals.income * 100).toFixed(1) + '%' : null)
    ]));

    host.appendChild(U.chartCard({
      title: 'รายได้เทียบต้นทุนตามศูนย์ต้นทุน',
      hint: rangeLabel(),
      chart: function () {
        return U.groupedColumns({
          data: rows.map(function (r) { return { label: r.cc.code, full: r.cc.code + ' · ' + r.cc.name, a: r.income, b: r.cost }; }),
          nameA: 'รายได้', nameB: 'ต้นทุน/ค่าใช้จ่าย',
          colorA: 'var(--series-1)', colorB: 'var(--series-2)',
          aria: 'กราฟแท่งเปรียบเทียบรายได้และต้นทุนของแต่ละศูนย์ต้นทุน'
        });
      },
      table: function () {
        return U.table([
          { head: 'ศูนย์ต้นทุน', value: function (r) { return r.cc.code + ' · ' + r.cc.name; } },
          { head: 'เอกสาร', cls: 'r', value: function (r) { return C.money(r.docs, 0); } },
          { head: 'รายได้', cls: 'r', value: function (r) { return C.money(r.income); }, foot: function () { return C.money(totals.income); } },
          { head: 'ต้นทุน/ค่าใช้จ่าย', cls: 'r', value: function (r) { return C.money(r.cost); }, foot: function () { return C.money(totals.cost); } },
          { head: 'ส่วนต่าง', cls: 'r', value: function (r) { return C.money(r.margin); }, foot: function () { return C.money(totals.margin); } }
        ], rows, { empty: 'ยังไม่มีศูนย์ต้นทุน' });
      },
      onExport: function () {
        U.exportPanel('กำไรขั้นต้นตามศูนย์ต้นทุน ' + rangeLabel(), ['รหัส', 'ศูนย์ต้นทุน', 'เอกสาร', 'รายได้', 'ต้นทุน/ค่าใช้จ่าย', 'ส่วนต่าง'],
          rows.map(function (r) { return [r.cc.code, r.cc.name, r.docs, C.round2(r.income), C.round2(r.cost), C.round2(r.margin)]; }),
          'cost-centres.csv');
      }
    }));

    host.appendChild(el('div', { class: 'callout', html:
      'ส่วนต่างนี้เป็น <strong>กำไรขั้นต้นตามเอกสาร</strong> ยังไม่ได้ปันค่าโสหุ้ยโรงงาน ค่าเสื่อมราคาเครื่องจักร และเงินเดือนฝ่ายผลิตที่ไม่ได้แท็กศูนย์ต้นทุน' }));
  }

  /* --------------------------------------------------------------- day book */
  var BOOKS = {
    sales:    { name: 'สมุดรายวันขาย',    test: function (d) { return S.DOC_TYPES[d.type].vat === 'output' || S.DOC_TYPES[d.type].vat === 'output-neg'; } },
    purchase: { name: 'สมุดรายวันซื้อ',    test: function (d) { return S.DOC_TYPES[d.type].vat === 'input'; } },
    receipt:  { name: 'สมุดรายวันรับ',    test: function (d) { return !!d.payment && S.DOC_TYPES[d.type].group === 'sale'; } },
    payment:  { name: 'สมุดรายวันจ่าย',    test: function (d) { return !!d.payment && S.DOC_TYPES[d.type].group !== 'sale'; } },
    general:  { name: 'สมุดรายวันทั่วไป',  test: function (d) { return S.DOC_TYPES[d.type].group === 'production'; } }
  };

  function dayBook(host) {
    var rows = [];
    docsInRange().forEach(function (d) {
      Object.keys(BOOKS).forEach(function (b) {
        if (!BOOKS[b].test(d)) return;
        var t = C.totals(d, vatRate());
        var wht = C.whtAmount(d, vatRate());
        var isReceiptOrPay = b === 'receipt' || b === 'payment';
        rows.push({
          book: BOOKS[b].name,
          date: isReceiptOrPay ? (d.payment.date || d.date) : d.date,
          doc: d,
          debit: isReceiptOrPay ? C.round2(t.total - wht) : C.round2(t.base),
          vat: isReceiptOrPay ? 0 : C.round2(t.vat),
          credit: isReceiptOrPay ? C.round2(t.total - wht) : C.round2(t.total),
          wht: wht
        });
      });
    });
    rows.sort(function (a, b) { return a.date === b.date ? a.book.localeCompare(b.book, 'th') : (a.date < b.date ? -1 : 1); });

    var byBook = {};
    rows.forEach(function (r) { byBook[r.book] = (byBook[r.book] || 0) + r.credit; });

    host.appendChild(el('div', { class: 'tiles' }, Object.keys(BOOKS).map(function (b) {
      return U.tile(BOOKS[b].name, C.money(byBook[BOOKS[b].name] || 0, 0), 'บาท',
        rows.filter(function (r) { return r.book === BOOKS[b].name; }).length + ' รายการ');
    })));

    host.appendChild(el('div', { class: 'callout', html:
      'สมุดรายวันย่อนี้สร้างจากเอกสารที่บันทึกไว้ เพื่อให้ <strong>ส่งต่อให้ผู้ทำบัญชีกระทบยอดได้</strong> — ไม่ใช่การลงบัญชีคู่เต็มรูปแบบและไม่แทนงบการเงินที่ผู้สอบบัญชีรับรอง' }));

    host.appendChild(U.cardFlush('สมุดรายวัน — ' + rangeLabel(), U.table([
      { head: 'สมุด', node: function (r) { return el('span', { class: 'tag', text: r.book }); } },
      { head: 'วันที่', value: function (r) { return C.thaiDateShort(r.date); } },
      { head: 'เอกสาร', cls: 'docno', node: function (r) {
        return [el('button', { class: 'rowlink', type: 'button', text: r.doc.docNo, onclick: function () { global.Documents.openPreview(r.doc); } }),
                el('span', { class: 'sub', text: S.DOC_TYPES[r.doc.type].name })];
      } },
      { head: 'คู่ค้า / หน่วยงาน', value: function (r) { return S.partyName(r.doc.partyId) || S.costCenterName(r.doc.costCenterId) || '—'; } },
      { head: 'มูลค่าก่อนภาษี', cls: 'r', value: function (r) { return r.vat ? C.money(r.debit) : '—'; } },
      { head: 'ภาษี', cls: 'r', value: function (r) { return r.vat ? C.money(r.vat) : '—'; } },
      { head: 'หัก ณ ที่จ่าย', cls: 'r', value: function (r) { return r.wht ? C.money(r.wht) : '—'; } },
      { head: 'จำนวนเงิน', cls: 'r', value: function (r) { return C.money(r.credit); },
        foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.credit; }, 0)); } }
    ], rows, { empty: 'ช่วงนี้ไม่มีรายการ' })));

    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn', type: 'button', text: 'ส่งออกสมุดรายวัน', onclick: function () {
        U.exportPanel('สมุดรายวัน ' + rangeLabel(), ['สมุด', 'วันที่', 'เลขที่เอกสาร', 'ประเภท', 'คู่ค้า', 'ศูนย์ต้นทุน', 'รายละเอียด', 'ก่อนภาษี', 'ภาษี', 'หัก ณ ที่จ่าย', 'จำนวนเงิน'],
          rows.map(function (r) {
            return [r.book, r.date, r.doc.docNo, S.DOC_TYPES[r.doc.type].name, S.partyName(r.doc.partyId),
                    S.costCenterName(r.doc.costCenterId), r.doc.description || '',
                    r.vat ? r.debit : '', r.vat || '', r.wht || '', r.credit];
          }), 'daybook.csv');
      } })
    ]));
  }

  global.Reports = {
    render: render,
    setRange: function (from, to) { range.from = from; range.to = to; },
    setReport: function (id) { which = id; }
  };
})(window);
