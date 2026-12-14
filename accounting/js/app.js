/* app.js — the shell: navigation, the overview screen and boot. */
(function (global) {
  'use strict';

  var S = global.Store, C = global.Calc, U = global.UI;
  var el = U.el, clear = U.clear;

  var VIEWS = [
    { id: 'overview',  name: 'ภาพรวม',          icon: 'gauge',   group: 'งานประจำวัน', title: 'ภาพรวมกิจการ' },
    { id: 'documents', name: 'ทะเบียนเอกสาร',    icon: 'docs',    group: 'งานประจำวัน', title: 'ทะเบียนเอกสารบัญชี' },
    { id: 'input-tax', name: 'ภาษีซื้อ',         icon: 'receipt', group: 'งานภาษี',     title: 'ทะเบียนและสถานะใบกำกับภาษีซื้อ' },
    { id: 'pp30',      name: 'เตรียมแบบ ภ.พ.30', icon: 'receipt', group: 'งานภาษี',     title: 'เตรียมแบบยื่นภาษีมูลค่าเพิ่มรายเดือน' },
    { id: 'wht',       name: 'หัก ณ ที่จ่าย',     icon: 'receipt', group: 'งานภาษี',     title: 'ภาษีหัก ณ ที่จ่าย (ภ.ง.ด.3 / ภ.ง.ด.53)' },
    { id: 'reports',   name: 'รายงาน',           icon: 'chart',   group: 'งานภาษี',     title: 'รายงานสำหรับผู้บริหารและผู้ทำบัญชี' },
    { id: 'contacts',  name: 'สมุดรายชื่อ',       icon: 'users',   group: 'ข้อมูลหลัก',  title: 'ลูกค้าและผู้จำหน่าย' },
    { id: 'items',     name: 'สินค้าและวัตถุดิบ',  icon: 'boxes',   group: 'ข้อมูลหลัก',  title: 'สินค้า วัตถุดิบ และยอดคงเหลือ' },
    { id: 'centers',   name: 'ศูนย์ต้นทุน',       icon: 'factory', group: 'ข้อมูลหลัก',  title: 'ศูนย์ต้นทุนและช่องทางการเงิน' },
    { id: 'doc-settings', name: 'ตั้งค่าเอกสาร',   icon: 'docs',    group: 'ข้อมูลหลัก',  title: 'ตั้งค่ารูปแบบเอกสาร' },
    { id: 'settings',  name: 'ตั้งค่า',           icon: 'cog',     group: 'ข้อมูลหลัก',  title: 'ตั้งค่ากิจการและข้อมูลระบบ' }
  ];

  var current = 'overview';
  var railNav, sheet, topTitle, topSub;

  function vatRate() { return C.num(S.get().settings.vatRate) || 7; }

  function view(id) {
    for (var i = 0; i < VIEWS.length; i++) if (VIEWS[i].id === id) return VIEWS[i];
    return VIEWS[0];
  }

  /* -------------------------------------------------------------- overview */
  function renderOverview(host) {
    clear(host);
    var docs = (S.get().docs || []).filter(function (d) { return d.status !== 'void'; });
    var thisMonth = C.monthKey(C.today());
    var lastMonth = C.shiftMonth(thisMonth, -1);

    function monthFigures(key) {
      var income = 0, cost = 0, outputTax = 0, inputTax = 0;
      docs.forEach(function (d) {
        if (C.monthKey(d.date) !== key) return;
        if (C.isRevenue(d)) { income += C.signedBase(d, vatRate()); outputTax += C.signedVat(d, vatRate()); }
        if (C.isCost(d)) { cost += C.signedBase(d, vatRate()); inputTax += C.signedVat(d, vatRate()); }
      });
      return { income: income, cost: cost, outputTax: outputTax, inputTax: inputTax, margin: income - cost };
    }

    var now = monthFigures(thisMonth);
    var prev = monthFigures(lastMonth);

    var outstandingAr = 0, outstandingAp = 0, overdueAr = 0;
    docs.forEach(function (d) {
      if (!C.isOutstanding(d)) return;
      var amount = C.signedTotal(d, vatRate());
      if (S.DOC_TYPES[d.type].group === 'sale') {
        outstandingAr += amount;
        if (C.daysBetween(d.dueDate || d.date, C.today()) > 0) overdueAr += amount;
      } else {
        outstandingAp += amount - C.whtAmount(d, vatRate());
      }
    });

    function delta(a, b) {
      if (!b) return null;
      var pct = (a - b) / Math.abs(b) * 100;
      return { text: (pct >= 0 ? '▲ ' : '▼ ') + Math.abs(pct).toFixed(1) + '% เทียบ ' + C.monthLabel(lastMonth), dir: pct >= 0 ? 'up' : 'down' };
    }
    var dIncome = delta(now.income, prev.income);
    var dCost = delta(now.cost, prev.cost);

    /* December 12 is not a whole December — say so, so a part-month figure
       is never read as the month's result. */
    var lastDay = new Date(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)), 0).getDate();
    var dayNow = Number(C.today().slice(8, 10));
    var partial = dayNow < lastDay;
    var periodNote = partial
      ? C.monthLabelFull(thisMonth) + ' (ถึง ' + C.thaiDateShort(C.today()) + ')'
      : C.monthLabelFull(thisMonth);

    /* KPI row — the figures the owner checks first */
    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('รายได้เดือนนี้', C.money(now.income, 0), 'บาท',
        'ก่อนภาษี · ' + periodNote, dIncome && dIncome.text, dIncome && dIncome.dir),
      U.tile('ต้นทุนและค่าใช้จ่าย', C.money(now.cost, 0), 'บาท',
        'ก่อนภาษี · ' + periodNote, dCost && dCost.text, dCost && (dCost.dir === 'up' ? 'down' : 'up')),
      U.tile('ส่วนต่างเดือนนี้', C.money(now.margin, 0), 'บาท',
        (now.income ? 'อัตราส่วนต่าง ' + (now.margin / now.income * 100).toFixed(1) + '%' : 'ยังไม่มีรายได้ในเดือนนี้')
          + (partial ? ' · ยังไม่ครบเดือน' : '')),
      U.tile('ยอดค้างรับจากลูกค้า', C.money(outstandingAr, 0), 'บาท',
        overdueAr > 0 ? 'เลยกำหนดแล้ว ' + C.money(overdueAr, 0) + ' บาท' : 'ยังไม่มีรายการเลยกำหนด'),
      U.tile('ยอดค้างจ่ายผู้จำหน่าย', C.money(outstandingAp, 0), 'บาท', 'รวมใบรับสินค้าและค่าใช้จ่ายที่ยังไม่จ่าย')
    ]));

    /* six-month income vs cost */
    var months = [];
    for (var i = 5; i >= 0; i--) months.push(C.shiftMonth(thisMonth, -i));
    var series = months.map(function (k) {
      var f = monthFigures(k);
      return { label: C.monthLabel(k), full: C.monthLabelFull(k), a: f.income, b: f.cost, key: k };
    });

    /* expenses this month, ranked — compared beside their figures, not a donut */
    var catAgg = {};
    docs.forEach(function (d) {
      if (!C.isCost(d) || C.monthKey(d.date) !== thisMonth) return;
      var key = d.category || 'ไม่ระบุหมวด';
      catAgg[key] = (catAgg[key] || 0) + C.signedBase(d, vatRate());
    });
    var catRows = Object.keys(catAgg).map(function (k) { return { name: k, value: catAgg[k] }; })
      .sort(function (a, b) { return b.value - a.value; });

    host.appendChild(el('div', { class: 'grid wide-left' }, [
      U.chartCard({
        title: 'รายได้เทียบต้นทุน 6 เดือน',
        hint: 'มูลค่าก่อนภาษี ตามวันที่เอกสาร',
        chart: function () {
          return U.groupedColumns({
            data: series, nameA: 'รายได้', nameB: 'ต้นทุน/ค่าใช้จ่าย',
            colorA: 'var(--series-1)', colorB: 'var(--series-2)',
            aria: 'กราฟแท่งเปรียบเทียบรายได้และต้นทุนรายเดือน 6 เดือนล่าสุด'
          });
        },
        table: function () {
          return U.table([
            { head: 'เดือน', value: function (r) { return r.full; } },
            { head: 'รายได้', cls: 'r', value: function (r) { return C.money(r.a, 0); },
              foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.a; }, 0), 0); } },
            { head: 'ต้นทุน/ค่าใช้จ่าย', cls: 'r', value: function (r) { return C.money(r.b, 0); },
              foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.b; }, 0), 0); } },
            { head: 'ส่วนต่าง', cls: 'r', value: function (r) { return C.money(r.a - r.b, 0); },
              foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.a - r.b; }, 0), 0); } }
          ], series);
        },
        onExport: function () {
          U.exportPanel('รายได้เทียบต้นทุน 6 เดือน', ['งวด', 'รายได้ก่อนภาษี', 'ต้นทุน/ค่าใช้จ่าย', 'ส่วนต่าง'],
            series.map(function (r) { return [r.key, C.round2(r.a), C.round2(r.b), C.round2(r.a - r.b)]; }), 'income-vs-cost.csv');
        }
      }),
      U.chartCard({
        title: 'ค่าใช้จ่ายตามหมวด',
        hint: C.monthLabelFull(thisMonth),
        chart: function () { return U.rankedMeters(catRows, { empty: 'เดือนนี้ยังไม่มีค่าใช้จ่ายที่บันทึก' }); },
        table: function () {
          var total = catRows.reduce(function (a, r) { return a + r.value; }, 0);
          return U.table([
            { head: 'หมวด', value: function (r) { return r.name; } },
            { head: 'ก่อนภาษี', cls: 'r', value: function (r) { return C.money(r.value, 0); }, foot: function () { return C.money(total, 0); } },
            { head: 'สัดส่วน', cls: 'r', value: function (r) { return total ? (r.value / total * 100).toFixed(1) + '%' : '—'; } }
          ], catRows, { empty: 'เดือนนี้ยังไม่มีค่าใช้จ่ายที่บันทึก' });
        }
      })
    ]));

    /* VAT position for the month about to be filed */
    var filePeriod = lastMonth;
    var f = monthFigures(filePeriod);
    var pendingInvoices = docs.filter(function (d) {
      var def = S.DOC_TYPES[d.type];
      return def.vat === 'input' && d.status !== 'draft' && (!d.taxInvoice || d.taxInvoice.claim === 'pending');
    });
    var netVat = C.round2(f.outputTax - f.inputTax);

    host.appendChild(el('div', { class: 'grid k2' }, [
      U.card('สถานะภาษีมูลค่าเพิ่ม — งวด ' + C.monthLabelFull(filePeriod), [
        el('div', { class: 'totals-panel', style: 'max-width:100%' }, [
          trow('ภาษีขาย', C.money(f.outputTax)),
          trow('ภาษีซื้อ', '-' + C.money(f.inputTax)),
          trow(netVat >= 0 ? 'ต้องชำระเพิ่ม' : 'ชำระไว้เกิน (ขอคืน)', C.money(Math.abs(netVat)), 'total')
        ]),
        pendingInvoices.length
          ? el('div', { class: 'callout warning', style: 'margin-top:12px', html:
              '<strong>' + pendingInvoices.length + ' ฉบับยังไม่ได้ใบกำกับภาษีซื้อ</strong> — ภาษีซื้อส่วนนี้ยังเคลมไม่ได้' })
          : el('div', { class: 'callout', style: 'margin-top:12px', html: 'ใบกำกับภาษีซื้อครบทุกฉบับแล้ว' }),
        el('div', { class: 'btn-row', style: 'margin-top:12px' }, [
          el('button', { class: 'btn primary', type: 'button', text: 'ไปเตรียมแบบ ภ.พ.30', onclick: function () {
            global.Tax.setPeriod(filePeriod); go('pp30');
          } }),
          pendingInvoices.length ? el('button', { class: 'btn', type: 'button', text: 'จัดการใบกำกับภาษีซื้อ', onclick: function () { go('input-tax'); } }) : null
        ])
      ]),
      U.card('งานที่ต้องสะสาง', [
        el('div', { class: 'inline-list' }, todoList())
      ])
    ]));

    /* latest documents */
    var recent = (S.get().docs || []).slice().sort(function (a, b) {
      return a.date === b.date ? String(b.docNo).localeCompare(String(a.docNo)) : (a.date < b.date ? 1 : -1);
    }).slice(0, 10);

    host.appendChild(U.cardFlush('เอกสารล่าสุด', U.table([
      { head: 'เลขที่', cls: 'docno', node: function (d) {
        return [el('button', { class: 'rowlink', type: 'button', text: d.docNo, onclick: function () { global.Documents.openActions(d, function () { go(current); }); } }),
                el('span', { class: 'sub', text: C.thaiDateShort(d.date) })];
      } },
      { head: 'ประเภท', value: function (d) { return S.DOC_TYPES[d.type].name; } },
      { head: 'คู่ค้า / หน่วยงาน', node: function (d) {
        return [el('span', { text: S.partyName(d.partyId) || S.costCenterName(d.costCenterId) || '—' }),
                el('span', { class: 'sub', text: d.description || '' })];
      } },
      { head: 'รวมทั้งสิ้น', cls: 'r', value: function (d) { return C.money(C.signedTotal(d, vatRate())); } },
      { head: 'สถานะ', node: function (d) { return U.statusChip(d); } }
    ], recent, { onRow: function (d) { global.Documents.openActions(d, function () { go(current); }); } }),
      el('button', { class: 'btn sm', type: 'button', text: 'ดูทะเบียนทั้งหมด', onclick: function () { go('documents'); } })));

    function trow(label, value, cls) {
      return el('div', { class: 'row' + (cls ? ' ' + cls : '') }, [el('span', { text: label }), el('span', { text: value })]);
    }

    function todoList() {
      var items = [];
      var drafts = docs.filter(function (d) { return d.status === 'draft'; });
      var awaiting = docs.filter(function (d) { return d.status === 'awaiting'; });
      var noCert = docs.filter(function (d) { return d.wht && d.wht.applied && !d.wht.certNo; });
      var negStock = (S.get().items || []).filter(function (it) { return C.num(it.stockQty) < 0; });

      function todo(label, count, unit, action, target) {
        if (!count) return null;
        return el('div', { class: 'inline-row' }, [
          el('div', { class: 'grow' }, [
            el('div', { class: 't', text: label }),
            el('div', { class: 's', text: count + ' ' + unit })
          ]),
          el('button', { class: 'btn sm', type: 'button', text: action, onclick: target })
        ]);
      }

      items.push(todo('เอกสารร่างที่ยังไม่ได้ยืนยัน', drafts.length, 'ฉบับ', 'เปิดดู', function () {
        global.Documents.setFilter({ group: 'all', type: '', status: 'draft', q: '' }); go('documents');
      }));
      items.push(todo('เอกสารรออนุมัติ', awaiting.length, 'ฉบับ', 'เปิดดู', function () {
        global.Documents.setFilter({ group: 'all', type: '', status: 'awaiting', q: '' }); go('documents');
      }));
      items.push(todo('รอใบกำกับภาษีซื้อ', pendingInvoices.length, 'ฉบับ', 'จัดการ', function () { go('input-tax'); }));
      items.push(todo('ใบหัก ณ ที่จ่ายยังไม่ออกเลขที่', noCert.length, 'รายการ', 'เปิดดู', function () { go('wht'); }));
      items.push(todo('สินค้าคงเหลือติดลบ', negStock.length, 'รายการ', 'ตรวจสอบ', function () { go('items'); }));

      items = items.filter(Boolean);
      if (!items.length) {
        items.push(el('div', { class: 'callout', html: 'ไม่มีงานค้าง — เอกสารได้รับการยืนยันและใบกำกับภาษีครบถ้วนแล้ว' }));
      }
      return items;
    }
  }

  /* ----------------------------------------------------------------- router */
  function go(id) {
    var v = view(id);
    current = v.id;
    if (global.location.hash !== '#' + v.id) {
      try { global.location.hash = v.id; } catch (e) { /* hash is optional */ }
    }
    paint();
  }

  function paint(keepScroll) {
    var v = view(current);
    topTitle.textContent = v.title;
    topSub.textContent = subtitleFor(v.id);

    Array.prototype.forEach.call(railNav.querySelectorAll('.rail-link'), function (b) {
      if (b.dataset.view === v.id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });

    clear(sheet);
    var refresh = function () { paint(); };

    if (v.id === 'overview') renderOverview(sheet);
    else if (v.id === 'documents') global.Documents.render(sheet, refresh);
    else if (v.id === 'input-tax') global.Tax.renderInputTax(sheet, refresh);
    else if (v.id === 'pp30') global.Tax.renderPp30(sheet, refresh);
    else if (v.id === 'wht') global.Tax.renderWht(sheet, refresh);
    else if (v.id === 'reports') global.Reports.render(sheet, refresh);
    else if (v.id === 'contacts') global.Masters.renderContacts(sheet, refresh);
    else if (v.id === 'items') global.Masters.renderItems(sheet, refresh);
    else if (v.id === 'centers') global.Masters.renderCostCenters(sheet, refresh);
    else if (v.id === 'settings') global.Masters.renderSettings(sheet, refresh);
    else if (v.id === 'doc-settings') global.Paper.renderSettings(sheet, refresh);

    updateTallies();
    if (keepScroll !== true) { try { global.scrollTo(0, 0); } catch (e) { /* ignore */ } }
  }

  function subtitleFor(id) {
    var docs = S.get().docs || [];
    var org = S.get().org;
    if (id === 'overview') return org.name + ' · ' + C.monthLabelFull(C.monthKey(C.today())) + ' · ' + docs.length + ' เอกสารในทะเบียน';
    if (id === 'documents') return 'บันทึก ค้นหา และสร้างเอกสารต่อเนื่องตามสายงานเอกสารของโรงงาน';
    if (id === 'input-tax') return 'ติดตามว่าได้รับใบกำกับภาษีจากผู้จำหน่ายครบหรือยัง ก่อนนำไปเคลมใน ภ.พ.30';
    if (id === 'pp30') return 'เลือกใบกำกับภาษีซื้อที่จะใช้สิทธิ์ แล้วสรุปยอดที่ต้องกรอกในแบบ ภ.พ.30';
    if (id === 'wht') return 'ออกใบหัก ณ ที่จ่าย และสรุปยอดนำส่งรายเดือนแยกตามแบบยื่น';
    if (id === 'reports') return 'ยอดขาย ค่าใช้จ่าย ลูกหนี้ เจ้าหนี้ และกำไรขั้นต้นตามไลน์ผลิต';
    if (id === 'contacts') return 'ข้อมูลที่ถูกดึงไปขึ้นหัวเอกสารและรายงานภาษี';
    if (id === 'items') return 'ยอดคงเหลือคำนวณจากเอกสารรับ–จ่ายและใบเบิกวัตถุดิบทั้งหมด';
    if (id === 'centers') return 'แท็กเอกสารตามไลน์ผลิตหรือแผนก เพื่อดูกำไรขั้นต้นแยกตามไลน์';
    if (id === 'settings') return 'ข้อมูลกิจการ อัตราภาษี และการสำรองข้อมูล';
    if (id === 'doc-settings') return 'หัวกระดาษ โลโก้ ตราประทับ ลายเซ็น ข้อความ และเลขที่ของเอกสารแต่ละชนิด';
    return '';
  }

  function updateTallies() {
    var docs = (S.get().docs || []);
    var counts = {
      documents: docs.length,
      'input-tax': docs.filter(function (d) {
        var def = S.DOC_TYPES[d.type];
        return def && def.vat === 'input' && d.status !== 'draft' && (!d.taxInvoice || d.taxInvoice.claim === 'pending');
      }).length,
      wht: docs.filter(function (d) { return d.wht && d.wht.applied; }).length,
      contacts: (S.get().contacts || []).length,
      items: (S.get().items || []).length,
      centers: (S.get().costCenters || []).length
    };
    Array.prototype.forEach.call(railNav.querySelectorAll('.rail-link'), function (b) {
      var tally = b.querySelector('.tally');
      if (!tally) return;
      var n = counts[b.dataset.view];
      tally.textContent = n ? C.money(n, 0) : '';
    });
  }

  /* ------------------------------------------------------------------- boot */
  function startApp() {
    clearGate();
    if (sheet) { renderOrg(); paint(); return; }
    S.load();
    global.Documents.applyStock();

    railNav = el('nav', { class: 'rail-nav', 'aria-label': 'เมนูหลัก' });
    var lastGroup = null;
    VIEWS.forEach(function (v) {
      if (v.group !== lastGroup) {
        railNav.appendChild(el('div', { class: 'rail-group', text: v.group }));
        lastGroup = v.group;
      }
      railNav.appendChild(el('button', {
        class: 'rail-link', type: 'button', dataset: { view: v.id },
        onclick: function () { go(v.id); }
      }, [U.icon(U.ICONS[v.icon]), el('span', { text: v.name }), el('span', { class: 'tally' })]));
    });

    var themeBtn = el('button', { class: 'btn ghost sm', type: 'button', 'aria-label': 'สลับธีมสว่าง/มืด' }, U.icon(U.ICONS.sun));
    themeBtn.addEventListener('click', function () {
      var root = document.documentElement;
      var nowDark = root.getAttribute('data-theme') === 'dark'
        || (!root.getAttribute('data-theme') && global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches);
      root.setAttribute('data-theme', nowDark ? 'light' : 'dark');
      try { global.localStorage.setItem('fadr.theme', nowDark ? 'light' : 'dark'); } catch (e) { /* optional */ }
    });

    railOrg = el('div', { class: 'rail-org' });
    syncChip = el('span', { class: 'chip neutral sync-chip', role: 'status' });
    renderOrg();
    renderSync(S.status());
    S.on('status', renderSync);
    S.on('change', onRemoteChange);

    var rail = el('aside', { class: 'rail' }, [
      el('div', { class: 'rail-head' }, [
        el('div', { class: 'rail-mark' }, [
          el('span', { class: 'glyph', text: 'บช' }),
          el('span', null, ['ทะเบียนเอกสาร', el('br'), 'บัญชีโรงงาน'])
        ]),
        railOrg
      ]),
      railNav,
      el('div', { class: 'rail-foot' }, [
        themeBtn,
        syncChip
      ])
    ]);

    topTitle = el('h1', { text: '' });
    topSub = el('div', { class: 'sub', text: '' });
    sheet = el('main', { class: 'sheet', id: 'work' });

    var newBtn = el('button', { class: 'btn primary', type: 'button' },
      [U.icon(U.ICONS.plus), 'สร้างเอกสารใหม่']);
    newBtn.addEventListener('click', function () {
      global.Documents.openNewPicker(function () { paint(); });
    });

    var work = el('div', { class: 'work' }, [
      el('header', { class: 'topbar' }, [
        el('div', { class: 'titles' }, [topTitle, topSub]),
        newBtn
      ]),
      sheet
    ]);

    document.body.appendChild(el('a', { class: 'skip', href: '#work', text: 'ข้ามไปเนื้อหาหลัก' }));
    document.body.appendChild(el('div', { class: 'app' }, [rail, work]));

    var hash = String(global.location.hash || '').replace('#', '');
    current = view(hash).id;
    paint();

    global.addEventListener('hashchange', function () {
      var id = String(global.location.hash || '').replace('#', '');
      if (id && id !== current) { current = view(id).id; paint(); }
    });
    sheet.addEventListener('focusout', function () { setTimeout(flushPendingRepaint, 0); });
  }

  /* --------------------------------------------------- shared-store chrome */
  var railOrg = null, syncChip = null, pendingRepaint = false, gate = null;

  function renderOrg() {
    if (!railOrg) return;
    var org = S.get().org || {};
    clear(railOrg);
    U.append(railOrg, [
      el('strong', { text: org.name || 'ยังไม่ได้ตั้งชื่อกิจการ' }),
      'เลขผู้เสียภาษี ' + (org.taxId || '—'),
      el('br'),
      org.vatRegistered ? 'จด VAT · อัตรา ' + vatRate() + '%' : 'ไม่ได้จด VAT'
    ]);
  }

  var SYNC_TEXT = {
    local:      ['neutral',  'เก็บในเครื่องนี้เท่านั้น'],
    connecting: ['neutral',  'กำลังเชื่อมต่อ…'],
    synced:     ['good',     'ที่เก็บกลาง · บันทึกแล้ว'],
    saving:     ['info',     'กำลังบันทึก…'],
    error:      ['critical', 'บันทึกไม่สำเร็จ · จะลองใหม่'],
    offline:    ['warning',  'การเชื่อมต่อหลุด']
  };
  function renderSync(st) {
    if (!syncChip) return;
    var t = SYNC_TEXT[st] || SYNC_TEXT.local;
    syncChip.className = 'chip sync-chip ' + t[0];
    clear(syncChip);
    U.append(syncChip, [el('span', { class: 'dot' }), t[1]]);
    syncChip.title = st === 'local'
      ? 'เปิดจากไฟล์ในเครื่อง ข้อมูลไม่ถูกแชร์กับเครื่องอื่น'
      : 'ข้อมูลเก็บในที่เก็บกลางของ claude.ai ทุกเครื่องที่เปิดด้วยบัญชีเดียวกันเห็นชุดเดียวกัน';
  }

  /* Another machine saved something. Repaint unless the person is in the
     middle of typing or has a form open; then wait until they are done. */
  function busy() {
    if (document.querySelector('.scrim')) return true;
    var a = document.activeElement;
    return !!(a && sheet && sheet.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function onRemoteChange() {
    global.Documents.applyStock();
    pendingRepaint = true;
    flushPendingRepaint();
  }
  function flushPendingRepaint() {
    if (!pendingRepaint || !sheet || busy()) return;
    pendingRepaint = false;
    renderOrg();
    paint(true);
  }

  /* ------------------------------------------------- gate / first-run setup */
  function clearGate() { if (gate && gate.parentNode) gate.parentNode.removeChild(gate); gate = null; }

  function showGate(children) {
    clearGate();
    gate = el('div', { class: 'gate' }, el('div', { class: 'gate-card' }, [
      el('div', { class: 'rail-mark' }, [
        el('span', { class: 'glyph', text: 'บช' }),
        el('span', null, ['ทะเบียนเอกสาร', el('br'), 'บัญชีโรงงาน'])
      ])
    ].concat(children)));
    document.body.appendChild(gate);
    return gate;
  }

  function gateMessage(text, extra) {
    showGate([el('p', { class: 'gate-msg', role: 'status', text: text })].concat(extra || []));
  }

  function localFallbackButton() {
    return el('button', { class: 'btn', type: 'button', text: 'เปิดแบบเก็บข้อมูลในเครื่องนี้แทน', onclick: startApp });
  }

  function showSetup() {
    var f = {
      name: el('input', { type: 'text', id: 'su-name', autocomplete: 'organization', placeholder: 'เช่น บริษัท … จำกัด' }),
      taxId: el('input', { type: 'text', id: 'su-tax', inputmode: 'numeric', maxlength: '17', placeholder: '13 หลัก' }),
      branch: el('input', { type: 'text', id: 'su-branch', value: 'สำนักงานใหญ่' }),
      phone: el('input', { type: 'text', id: 'su-phone' }),
      address: el('textarea', { id: 'su-addr', rows: '2' }),
      vat: el('input', { type: 'checkbox', checked: true })
    };
    var note = el('div', { class: 'gate-note', role: 'status' });
    function checkTax() {
      var v = f.taxId.value.replace(/[^0-9]/g, '');
      note.textContent = v && !C.taxIdValid(v) ? 'เลขผู้เสียภาษีดูไม่ถูกต้อง (ตรวจหลักสุดท้ายไม่ผ่าน) ตรวจอีกครั้ง หรือแก้ภายหลังในหน้าตั้งค่า' : '';
    }
    f.taxId.addEventListener('input', checkTax);

    var startBtn = el('button', { class: 'btn primary', type: 'button', text: 'เริ่มใช้งานจริง (ข้อมูลว่าง)' });
    startBtn.addEventListener('click', function () {
      var name = f.name.value.trim();
      if (!name) { note.textContent = 'ใส่ชื่อกิจการก่อน — ชื่อนี้จะขึ้นหัวเอกสารทุกใบ'; f.name.focus(); return; }
      S.start(S.blank({
        name: name, taxId: f.taxId.value.replace(/[^0-9]/g, ''), branch: f.branch.value.trim(),
        phone: f.phone.value.trim(), address: f.address.value.trim(), vatRegistered: f.vat.checked
      }));
      startApp();
      U.toast('สร้างสมุดเอกสารของ ' + name + ' แล้ว');
    });
    var demoBtn = el('button', { class: 'btn', type: 'button', text: 'โหลดข้อมูลทดลองไว้ฝึกใช้' });
    demoBtn.addEventListener('click', function () {
      S.reset(); startApp();
      U.toast('โหลดข้อมูลทดลองแล้ว — ล้างเป็นข้อมูลว่างได้ที่หน้าตั้งค่า');
    });

    showGate([
      el('h1', { class: 'gate-title', text: 'เริ่มใช้งาน' }),
      el('p', { class: 'gate-msg', text: 'ข้อมูลจะเก็บในที่เก็บกลาง ทุกเครื่องที่เปิดหน้านี้ด้วยบัญชี Claude เดียวกันจะเห็นเอกสารชุดเดียวกัน' }),
      el('div', { class: 'form-grid' }, [
        U.field('ชื่อกิจการ (ขึ้นหัวเอกสาร)', f.name),
        U.field('เลขประจำตัวผู้เสียภาษี', f.taxId),
        U.field('สำนักงานใหญ่ / สาขา', f.branch),
        U.field('โทรศัพท์', f.phone)
      ]),
      el('div', { style: 'margin-top:10px' }, U.field('ที่อยู่', f.address)),
      el('label', { class: 'check', style: 'margin-top:10px' }, [f.vat, 'จดทะเบียนภาษีมูลค่าเพิ่มแล้ว']),
      el('p', { class: 'gate-hint', text: 'ค่าเริ่มต้น: ภาษีขายเกิดตอนรับเงิน (ใบเสนอราคา → ใบวางบิล → ใบกำกับภาษี/ใบเสร็จ) · เครดิตลูกค้า 30 วัน · แก้ได้ที่หน้าตั้งค่า' }),
      note,
      el('div', { class: 'btn-row', style: 'margin-top:14px' }, [startBtn, demoBtn])
    ]);
    f.name.focus();
  }

  function boot() {
    try {
      var savedTheme = global.localStorage.getItem('fadr.theme');
      if (savedTheme === 'dark' || savedTheme === 'light') document.documentElement.setAttribute('data-theme', savedTheme);
    } catch (e) { /* optional */ }

    /* Opened from a file: no shared store, keep the localStorage behaviour. */
    if (!global.claude || typeof global.claude.use !== 'function') { startApp(); return; }

    gateMessage('กำลังเชื่อมต่อที่เก็บกลาง…');
    var settled = false;
    var slow = setTimeout(function () {
      if (settled) return;
      gateMessage('ยังเชื่อมต่อที่เก็บกลางไม่ได้ ตรวจอินเทอร์เน็ตและการลงชื่อเข้าใช้ claude.ai ระบบจะลองต่อเอง');
    }, 12000);

    global.claude.use('db').then(function (db) { return db; }, function () { return null; }).then(function (db) {
      if (!db) {
        settled = true; clearTimeout(slow);
        gateMessage('ใช้ที่เก็บกลางไม่ได้ในหน้านี้ (ต้องลงชื่อเข้าใช้ claude.ai) — ถ้าเปิดแบบเก็บในเครื่อง ข้อมูลจะไม่ถูกแชร์กับเครื่องอื่น',
          [el('div', { class: 'btn-row' }, localFallbackButton())]);
        return;
      }
      S.connect(db, function (info) {
        settled = true; clearTimeout(slow);
        if (info.empty) showSetup(); else startApp();
      });
    });
  }


  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  global.App = {
    go: go,
    repaint: function () { renderOrg(); paint(); },
    afterOverlay: function () { setTimeout(flushPendingRepaint, 0); }
  };
})(window);
