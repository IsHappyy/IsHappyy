/* documents.js — the document register, the editor and the document preview. */
(function (global) {
  'use strict';

  var S = global.Store, C = global.Calc, U = global.UI;
  var el = U.el, clear = U.clear;

  /* Filter state survives navigation inside the session. */
  var filter = { group: 'all', type: '', status: '', from: '', to: '', partyId: '', costCenterId: '', q: '' };

  function vatRate() { return C.num(S.get().settings.vatRate) || 7; }

  /* --------------------------------------------------------------- querying */
  function allDocs() {
    return (S.get().docs || []).slice().sort(function (a, b) {
      if (a.date === b.date) return String(b.docNo).localeCompare(String(a.docNo));
      return a.date < b.date ? 1 : -1;
    });
  }

  function matches(doc, f) {
    var def = S.DOC_TYPES[doc.type];
    if (!def) return false;
    if (f.group && f.group !== 'all' && def.group !== f.group) return false;
    if (f.type && doc.type !== f.type) return false;
    if (f.status && doc.status !== f.status) return false;
    if (f.from && doc.date < f.from) return false;
    if (f.to && doc.date > f.to) return false;
    if (f.partyId && doc.partyId !== f.partyId) return false;
    if (f.costCenterId && doc.costCenterId !== f.costCenterId) return false;
    if (f.q) {
      var hay = [doc.docNo, doc.description, doc.refNo, S.partyName(doc.partyId),
                 (doc.taxInvoice && doc.taxInvoice.no) || '',
                 (doc.lines || []).map(function (l) { return l.name; }).join(' ')].join(' ').toLowerCase();
      if (hay.indexOf(f.q.toLowerCase()) === -1) return false;
    }
    return true;
  }

  function filtered() {
    return allDocs().filter(function (d) { return matches(d, filter); });
  }

  /* ----------------------------------------------------------------- new doc */
  function blankDoc(type, dateIso) {
    var def = S.DOC_TYPES[type];
    var date = dateIso || C.today();
    return {
      id: '',
      type: type,
      docNo: C.nextDocNo(type, date),
      date: date,
      dueDate: date,
      partyId: '',
      costCenterId: (S.get().costCenters[0] || {}).id || '',
      refNo: '',
      description: '',
      note: '',
      internalNote: '',
      category: def.group === 'expense' || type === 'GRN' ? S.EXPENSE_CATEGORIES[0] : '',
      priceMode: S.get().settings.priceMode || 'exclusive',
      status: 'draft',
      lines: [newLine(def)],
      links: []
    };
  }

  function newLine(def) {
    var taxable = def && (def.vat === 'input' || def.vat === 'output' || def.vat === 'output-neg');
    return { itemId: '', name: '', qty: 1, unit: '', unitPrice: 0, discount: 0, vatType: taxable ? '7' : 'exempt' };
  }

  /* Raise the next document in the chain, carrying lines and the reference. */
  function followOn(source, nextType) {
    var next = blankDoc(nextType, C.today());
    var contact = S.find('contacts', source.partyId);
    next.partyId = source.partyId;
    next.costCenterId = source.costCenterId;
    next.description = source.description;
    next.category = source.category || next.category;
    next.priceMode = source.priceMode;
    next.refNo = source.docNo;
    next.links = [source.docNo];
    next.lines = (source.lines || []).map(function (l) {
      var copy = {};
      Object.keys(l).forEach(function (k) { copy[k] = l[k]; });
      var def = S.DOC_TYPES[nextType];
      if (def.vat === 'none' && copy.vatType === '7' && nextType !== 'BIL' && nextType !== 'REC') copy.vatType = '7';
      return copy;
    });
    if (contact && contact.creditDays) next.dueDate = C.addDays(next.date, contact.creditDays);
    else next.dueDate = next.date;
    return next;
  }

  /* -------------------------------------------------------------- the editor */
  function openEditor(doc, onSaved) {
    var working = JSON.parse(JSON.stringify(doc));
    var def = S.DOC_TYPES[working.type];
    var isNew = !working.id;

    var ov = U.overlay({
      title: (isNew ? 'สร้าง' : 'แก้ไข') + ' ' + def.name,
      subtitle: working.docNo + (isNew ? ' · เลขที่ออกให้อัตโนมัติ แก้ไขได้' : '')
    });

    var totalsSlot = el('div');
    var linesSlot = el('div');

    function recalc() {
      clear(totalsSlot).appendChild(totalsPanel(working));
    }

    /* --- header ---------------------------------------------------------- */
    var elDocNo = el('input', { type: 'text', value: working.docNo, id: 'f-docno' });
    elDocNo.addEventListener('input', function () { working.docNo = elDocNo.value; });

    var elDate = el('input', { type: 'date', value: working.date, id: 'f-date' });
    var elDue = el('input', { type: 'date', value: working.dueDate, id: 'f-due' });

    var partyOptions = [{ value: '', label: '— ไม่ระบุ —' }].concat(
      (S.get().contacts || []).filter(function (c) {
        if (def.party === 'customer') return c.role === 'customer' || c.role === 'both';
        if (def.party === 'vendor') return c.role === 'vendor' || c.role === 'both';
        return true;
      }).map(function (c) { return { value: c.id, label: c.name }; })
    );
    var elParty = U.select(partyOptions, working.partyId, { id: 'f-party' });

    elDate.addEventListener('change', function () {
      working.date = elDate.value;
      var contact = S.find('contacts', working.partyId);
      var days = contact ? C.num(contact.creditDays) : 0;
      working.dueDate = days ? C.addDays(working.date, days) : working.date;
      elDue.value = working.dueDate;
    });
    elDue.addEventListener('change', function () { working.dueDate = elDue.value; });
    elParty.addEventListener('change', function () {
      working.partyId = elParty.value;
      var contact = S.find('contacts', working.partyId);
      if (contact && C.num(contact.creditDays)) {
        working.dueDate = C.addDays(working.date, C.num(contact.creditDays));
        elDue.value = working.dueDate;
      }
      if (working.wht && working.wht.applied && contact) {
        working.wht.form = C.whtForm(contact);
        renderWht();
      }
    });

    var elCc = U.select(
      [{ value: '', label: '— ไม่ระบุ —' }].concat((S.get().costCenters || []).map(function (c) {
        return { value: c.id, label: c.code + ' · ' + c.name };
      })), working.costCenterId, { id: 'f-cc' });
    elCc.addEventListener('change', function () { working.costCenterId = elCc.value; });

    var elRef = el('input', { type: 'text', value: working.refNo || '', id: 'f-ref', placeholder: 'เลขที่ใบสั่งซื้อของลูกค้า ฯลฯ' });
    elRef.addEventListener('input', function () { working.refNo = elRef.value; });

    var elDesc = el('input', { type: 'text', value: working.description || '', id: 'f-desc', placeholder: 'สรุปสั้น ๆ ว่าเอกสารนี้คืออะไร' });
    elDesc.addEventListener('input', function () { working.description = elDesc.value; });

    var elStatus = U.select(Object.keys(S.STATUSES).map(function (k) {
      return { value: k, label: S.statusLabel(k, def.group) };
    }), working.status, { id: 'f-status' });
    elStatus.addEventListener('change', function () { working.status = elStatus.value; renderPayment(); });

    var elPriceMode = U.select([
      { value: 'exclusive', label: 'ราคายังไม่รวมภาษี' },
      { value: 'inclusive', label: 'ราคารวมภาษีแล้ว' }
    ], working.priceMode, { id: 'f-pricemode' });
    elPriceMode.addEventListener('change', function () { working.priceMode = elPriceMode.value; recalc(); });

    var headerFields = [
      U.field('เลขที่เอกสาร', elDocNo),
      U.field('วันที่เอกสาร', elDate),
      U.field(def.group === 'sale' ? 'ครบกำหนดชำระ' : 'กำหนดจ่าย', elDue),
      def.party !== 'none' ? U.field(def.party === 'customer' ? 'ลูกค้า' : 'ผู้จำหน่าย', elParty) : null,
      U.field('ศูนย์ต้นทุน / ไลน์ผลิต', elCc),
      U.field('เลขที่อ้างอิง', elRef),
      U.field('สถานะ', elStatus),
      U.field('รูปแบบราคา', elPriceMode)
    ];

    if (def.group === 'expense' || working.type === 'GRN') {
      var elCat = U.select(S.EXPENSE_CATEGORIES.map(function (c) { return { value: c, label: c }; }), working.category, { id: 'f-cat' });
      elCat.addEventListener('change', function () { working.category = elCat.value; });
      headerFields.push(U.field('หมวดค่าใช้จ่าย', elCat));
    }

    ov.body.appendChild(U.card(null, [
      el('div', { class: 'form-grid' }, headerFields),
      el('div', { style: 'margin-top:12px' }, U.field('รายละเอียดเอกสาร', elDesc))
    ]));

    /* --- lines ----------------------------------------------------------- */
    function renderLines() {
      clear(linesSlot);
      var itemOptions = [{ value: '', label: '— พิมพ์เอง —' }].concat((S.get().items || []).map(function (it) {
        return { value: it.id, label: it.code + ' · ' + it.name };
      }));

      var head = el('tr', null, [
        el('th', { text: 'สินค้า / วัตถุดิบ / รายละเอียด', style: 'min-width:230px' }),
        el('th', { text: 'จำนวน', class: 'r', style: 'width:92px' }),
        el('th', { text: 'หน่วย', style: 'width:84px' }),
        el('th', { text: 'ราคา/หน่วย', class: 'r', style: 'width:106px' }),
        el('th', { text: 'ส่วนลด', class: 'r', style: 'width:92px' }),
        el('th', { text: 'ภาษี', style: 'width:104px' }),
        el('th', { text: 'มูลค่า', class: 'r', style: 'width:112px' }),
        el('th', { text: '', class: 'drop' })
      ]);

      var body = el('tbody');
      working.lines.forEach(function (line, idx) {
        var elItem = U.select(itemOptions, line.itemId, {});
        var elName = el('input', { type: 'text', value: line.name || '', placeholder: 'ชื่อรายการ' });
        var elQty = el('input', { type: 'number', value: line.qty, step: 'any', min: '0' });
        var elUnit = el('input', { type: 'text', value: line.unit || '' });
        var elPrice = el('input', { type: 'number', value: line.unitPrice, step: 'any' });
        var elDisc = el('input', { type: 'number', value: line.discount || 0, step: 'any' });
        var elVat = U.select([
          { value: '7', label: 'VAT ' + vatRate() + '%' },
          { value: '0', label: 'VAT 0%' },
          { value: 'exempt', label: 'ยกเว้น/ไม่มี' }
        ], line.vatType || '7', {});
        var amountCell = el('td', { class: 'r' });

        function paintAmount() {
          var gross = C.round2(C.num(line.qty) * C.num(line.unitPrice) - C.num(line.discount));
          amountCell.textContent = C.money(gross);
        }

        elItem.addEventListener('change', function () {
          line.itemId = elItem.value;
          var it = S.find('items', line.itemId);
          if (it) {
            line.name = it.name;
            line.unit = it.unit;
            var price = def.group === 'sale' ? it.salePrice : it.buyPrice;
            if (C.num(price)) line.unitPrice = C.num(price);
            elName.value = line.name;
            elUnit.value = line.unit;
            elPrice.value = line.unitPrice;
          }
          paintAmount(); recalc();
        });
        elName.addEventListener('input', function () { line.name = elName.value; });
        elQty.addEventListener('input', function () { line.qty = C.num(elQty.value); paintAmount(); recalc(); });
        elUnit.addEventListener('input', function () { line.unit = elUnit.value; });
        elPrice.addEventListener('input', function () { line.unitPrice = C.num(elPrice.value); paintAmount(); recalc(); });
        elDisc.addEventListener('input', function () { line.discount = C.num(elDisc.value); paintAmount(); recalc(); });
        elVat.addEventListener('change', function () { line.vatType = elVat.value; recalc(); });

        paintAmount();

        body.appendChild(el('tr', null, [
          el('td', null, [elItem, el('div', { style: 'margin-top:4px' }, elName)]),
          el('td', { class: 'r' }, elQty),
          el('td', null, elUnit),
          el('td', { class: 'r' }, elPrice),
          el('td', { class: 'r' }, elDisc),
          el('td', null, elVat),
          amountCell,
          el('td', { class: 'drop' }, el('button', {
            class: 'btn ghost sm', type: 'button', 'aria-label': 'ลบบรรทัดที่ ' + (idx + 1),
            onclick: function () {
              working.lines.splice(idx, 1);
              if (!working.lines.length) working.lines.push(newLine(def));
              renderLines(); recalc();
            }
          }, U.icon(U.ICONS.close)))
        ]));
      });

      linesSlot.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'lines' }, [el('thead', null, head), body])));
      linesSlot.appendChild(el('div', { class: 'btn-row', style: 'margin-top:10px' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: function () { working.lines.push(newLine(def)); renderLines(); recalc(); } },
          [U.icon(U.ICONS.plus), 'เพิ่มบรรทัด'])
      ]));
    }

    ov.body.appendChild(U.card('รายการในเอกสาร', [linesSlot, el('div', { style: 'margin-top:14px' }, totalsSlot)]));
    renderLines();
    recalc();

    /* --- withholding tax -------------------------------------------------- */
    var whtSlot = el('div');
    function renderWht() {
      clear(whtSlot);
      var on = !!(working.wht && working.wht.applied);
      var toggle = el('input', { type: 'checkbox', checked: on, id: 'f-wht' });
      toggle.addEventListener('change', function () {
        if (toggle.checked) {
          var contact = S.find('contacts', working.partyId);
          working.wht = { applied: true, typeId: 'service', rate: 3, form: C.whtForm(contact), certNo: (working.wht && working.wht.certNo) || '' };
        } else if (working.wht) {
          working.wht.applied = false;
        }
        renderWht(); recalc();
      });

      whtSlot.appendChild(el('label', { class: 'check' }, [toggle, 'หักภาษี ณ ที่จ่าย']));

      if (!on) {
        whtSlot.appendChild(el('div', { class: 'help', style: 'margin-top:6px;color:var(--ink-3);font-size:11.5px',
          text: 'ติ๊กเมื่อจ่ายค่าบริการ ค่าจ้างทำของ ค่าขนส่ง หรือค่าเช่า แล้วระบบจะออกใบหัก ณ ที่จ่ายให้' }));
        return;
      }

      var elType = U.select(S.WHT_TYPES.map(function (t) { return { value: t.id, label: t.name + ' (' + t.rate + '%)' }; }), working.wht.typeId, {});
      var elRate = el('input', { type: 'number', value: working.wht.rate, step: 'any', min: '0' });
      var contact = S.find('contacts', working.partyId);
      var elForm = U.select([
        { value: 'pnd3', label: 'ภ.ง.ด.3 (ผู้รับเป็นบุคคลธรรมดา)' },
        { value: 'pnd53', label: 'ภ.ง.ด.53 (ผู้รับเป็นนิติบุคคล)' }
      ], working.wht.form || C.whtForm(contact), {});
      var elCert = el('input', { type: 'text', value: working.wht.certNo || '', placeholder: 'ออกให้เมื่อบันทึกการจ่าย' });

      elType.addEventListener('change', function () {
        working.wht.typeId = elType.value;
        var t = C.whtType(elType.value);
        if (t) { working.wht.rate = t.rate; elRate.value = t.rate; }
        recalc();
      });
      elRate.addEventListener('input', function () { working.wht.rate = C.num(elRate.value); recalc(); });
      elForm.addEventListener('change', function () { working.wht.form = elForm.value; });
      elCert.addEventListener('input', function () { working.wht.certNo = elCert.value; });

      whtSlot.appendChild(el('div', { class: 'form-grid', style: 'margin-top:10px' }, [
        U.field('ประเภทเงินได้', elType),
        U.field('อัตราหัก (%)', elRate),
        U.field('แบบยื่น', elForm, contact ? 'ผู้รับเงิน: ' + (contact.entity === 'person' ? 'บุคคลธรรมดา' : 'นิติบุคคล') : ''),
        U.field('เลขที่ใบหัก ณ ที่จ่าย', elCert)
      ]));
    }
    renderWht();

    /* --- tax invoice received --------------------------------------------- */
    var taxSlot = el('div');
    function renderTaxInv() {
      clear(taxSlot);
      if (def.vat !== 'input') return;
      var ti = working.taxInvoice || (working.taxInvoice = { no: '', date: '', claim: 'pending' });
      var elNo = el('input', { type: 'text', value: ti.no || '', placeholder: 'เลขที่ใบกำกับภาษีของผู้จำหน่าย' });
      var elDt = el('input', { type: 'date', value: ti.date || '' });
      var elClaim = U.select([
        { value: 'pending', label: 'รอใบกำกับภาษี' },
        { value: 'received', label: 'ได้รับใบกำกับภาษีแล้ว' },
        { value: 'noclaim', label: 'ไม่ใช้สิทธิ์ขอคืน' }
      ], ti.claim || 'pending', {});
      elNo.addEventListener('input', function () { ti.no = elNo.value; });
      elDt.addEventListener('change', function () { ti.date = elDt.value; });
      elClaim.addEventListener('change', function () { ti.claim = elClaim.value; });

      taxSlot.appendChild(el('div', { class: 'form-grid' }, [
        U.field('เลขที่ใบกำกับภาษีที่ได้รับ', elNo),
        U.field('วันที่ใบกำกับภาษี', elDt),
        U.field('สถานะภาษีซื้อ', elClaim, ti.date ? 'ใช้สิทธิ์ขอคืนได้ถึงงวด ' + C.monthLabelFull(C.claimDeadline(ti.date)) : 'ใช้สิทธิ์ขอคืนได้ภายใน 6 เดือนนับจากงวดภาษี')
      ]));
    }
    renderTaxInv();

    /* --- payment ---------------------------------------------------------- */
    var paySlot = el('div');
    function renderPayment() {
      clear(paySlot);
      var hasPay = !!working.payment;
      if (!hasPay) {
        paySlot.appendChild(el('div', { class: 'btn-row' }, [
          el('button', {
            class: 'btn', type: 'button',
            text: def.group === 'sale' ? 'เพิ่มการรับชำระเงิน' : 'เพิ่มการชำระเงิน',
            onclick: function () {
              working.payment = { date: working.date, method: 'transfer', accountId: (S.get().accounts[0] || {}).id || '', feeAmount: 0 };
              working.status = 'settled';
              elStatus.value = 'settled';
              renderPayment();
            }
          })
        ]));
        paySlot.appendChild(el('div', { style: 'margin-top:6px;font-size:11.5px;color:var(--ink-3)',
          text: 'บันทึกการชำระเมื่อเงินเข้าหรือออกจริง เพื่อให้รายงานลูกหนี้/เจ้าหนี้และสมุดรายวันถูกต้อง' }));
        return;
      }
      var p = working.payment;
      var elPDate = el('input', { type: 'date', value: p.date || working.date });
      var elMethod = U.select(Object.keys(S.PAY_METHODS).map(function (k) { return { value: k, label: S.PAY_METHODS[k] }; }), p.method, {});
      var elAcct = U.select((S.get().accounts || []).map(function (a) { return { value: a.id, label: a.name }; }), p.accountId, {});
      var elFee = el('input', { type: 'number', value: p.feeAmount || 0, step: 'any' });
      elPDate.addEventListener('change', function () { p.date = elPDate.value; });
      elMethod.addEventListener('change', function () { p.method = elMethod.value; });
      elAcct.addEventListener('change', function () { p.accountId = elAcct.value; });
      elFee.addEventListener('input', function () { p.feeAmount = C.num(elFee.value); });

      paySlot.appendChild(el('div', { class: 'form-grid' }, [
        U.field('วันที่' + (def.group === 'sale' ? 'รับเงิน' : 'จ่ายเงิน'), elPDate),
        U.field('วิธีชำระ', elMethod),
        U.field('บัญชี / ช่องทางการเงิน', elAcct),
        U.field('ค่าธรรมเนียม', elFee)
      ]));
      paySlot.appendChild(el('div', { class: 'btn-row', style: 'margin-top:10px' }, [
        el('button', {
          class: 'btn ghost sm danger', type: 'button', text: 'ลบการชำระเงิน',
          onclick: function () { delete working.payment; working.status = 'approved'; elStatus.value = 'approved'; renderPayment(); }
        })
      ]));
    }
    renderPayment();

    /* --- notes ------------------------------------------------------------ */
    var elNote = el('textarea', { placeholder: 'หมายเหตุที่พิมพ์บนเอกสาร' });
    elNote.value = working.note || '';
    elNote.addEventListener('input', function () { working.note = elNote.value; });
    var elInner = el('textarea', { placeholder: 'โน้ตภายใน ไม่พิมพ์บนเอกสาร' });
    elInner.value = working.internalNote || '';
    elInner.addEventListener('input', function () { working.internalNote = elInner.value; });

    var extras = [];
    if (def.vat === 'input') extras.push(U.card('ข้อมูลใบกำกับภาษีที่ได้รับ', taxSlot));
    if (def.group === 'expense' || def.group === 'purchase') extras.push(U.card('ภาษีหัก ณ ที่จ่าย', whtSlot));
    extras.push(U.card(def.group === 'sale' ? 'การรับชำระเงิน' : 'การชำระเงิน', paySlot));
    extras.push(U.card('หมายเหตุ', el('div', { class: 'grid k2' }, [
      U.field('หมายเหตุบนเอกสาร', elNote),
      U.field('โน้ตภายใน', elInner)
    ])));
    extras.forEach(function (c) { ov.body.appendChild(c); });

    /* --- save ------------------------------------------------------------- */
    append(ov.foot, [
      el('span', { style: 'font-size:12px;color:var(--ink-3)', text: def.name }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึกเอกสาร',
        onclick: function () {
          var problems = validate(working, def);
          if (problems.length) { U.toast(problems[0], true); return; }
          working.lines = working.lines.filter(function (l) { return l.name || C.num(l.unitPrice) || C.num(l.qty) > 1; });
          if (!working.lines.length) { U.toast('ต้องมีรายการในเอกสารอย่างน้อย 1 บรรทัด', true); return; }
          if (working.wht && working.wht.applied && !working.wht.certNo && working.payment) {
            working.wht.certNo = nextCertNo(working.payment.date || working.date);
          }
          working.updatedAt = new Date().toISOString();
          if (!working.id) { working.id = S.uid('dc'); working.createdAt = working.updatedAt; }
          S.upsert('docs', working);
          applyStock();
          U.toast('บันทึก ' + working.docNo + ' แล้ว');
          ov.close();
          if (onSaved) onSaved(working);
        }
      })
    ]);

    function append(parent, kids) { return U.append(parent, kids); }
  }

  function validate(doc, def) {
    var out = [];
    if (!doc.docNo) out.push('กรุณากรอกเลขที่เอกสาร');
    if (!doc.date) out.push('กรุณาเลือกวันที่เอกสาร');
    if (def.party !== 'none' && !doc.partyId) out.push('กรุณาเลือก' + (def.party === 'customer' ? 'ลูกค้า' : 'ผู้จำหน่าย'));
    if (doc.dueDate && doc.date && doc.dueDate < doc.date) out.push('วันครบกำหนดต้องไม่ก่อนวันที่เอกสาร');
    var dup = (S.get().docs || []).filter(function (d) { return d.docNo === doc.docNo && d.id !== doc.id; });
    if (dup.length) out.push('เลขที่เอกสาร ' + doc.docNo + ' ถูกใช้แล้ว');
    return out;
  }

  function nextCertNo(dateIso) {
    var p = String(dateIso || C.today());
    var stamp = String((Number(p.slice(0, 4)) + 543) % 100) + p.slice(5, 7);
    var max = 0;
    (S.get().docs || []).forEach(function (d) {
      if (d.wht && d.wht.certNo && d.wht.certNo.indexOf('WH') === 0) {
        var n = Number(d.wht.certNo.slice(-4));
        if (isFinite(n) && n > max) max = n;
      }
    });
    var seq = String(max + 1);
    while (seq.length < 4) seq = '0' + seq;
    return 'WH' + stamp + '-' + seq;
  }

  /* Inventory is derived: recompute every item from the documents on hand. */
  function applyStock() {
    var st = S.get();
    var opening = {};
    (st.items || []).forEach(function (it) {
      if (it.openingQty === undefined) it.openingQty = C.num(it.stockQty);
      opening[it.id] = C.num(it.openingQty);
    });
    var move = {};
    (st.docs || []).forEach(function (doc) {
      var sign = C.stockEffect(doc);
      if (!sign) return;
      (doc.lines || []).forEach(function (l) {
        if (!l.itemId) return;
        move[l.itemId] = (move[l.itemId] || 0) + sign * C.num(l.qty);
      });
    });
    (st.items || []).forEach(function (it) {
      it.stockQty = C.round2((opening[it.id] || 0) + (move[it.id] || 0));
    });
    S.save();
  }

  /* --------------------------------------------------------------- totals UI */
  function totalsPanel(doc) {
    var t = C.totals(doc, vatRate());
    var wht = C.whtAmount(doc, vatRate());
    var rows = [
      row('รวมเป็นเงิน', C.money(t.gross)),
      t.discount ? row('หักส่วนลด', '-' + C.money(t.discount), 'muted') : null,
      row('มูลค่าก่อนภาษี', C.money(t.base)),
      t.base0 ? row('มูลค่าอัตรา 0%', C.money(t.base0), 'muted') : null,
      t.baseExempt ? row('มูลค่ายกเว้นภาษี', C.money(t.baseExempt), 'muted') : null,
      row('ภาษีมูลค่าเพิ่ม ' + vatRate() + '%', C.money(t.vat)),
      row('จำนวนเงินรวมทั้งสิ้น', C.money(t.total), 'total')
    ];
    if (wht) {
      rows.push(row('หักภาษี ณ ที่จ่าย ' + C.num(doc.wht.rate) + '%', '-' + C.money(wht), 'muted'));
      rows.push(row('ยอดชำระสุทธิ', C.money(t.total - wht), 'net'));
    }
    var panel = el('div', { class: 'totals-panel' }, rows);
    panel.appendChild(el('div', { class: 'baht-words', text: '(' + C.bahtText(t.total - wht) + ')' }));
    return panel;

    function row(label, value, cls) {
      return el('div', { class: 'row' + (cls ? ' ' + cls : '') }, [el('span', { text: label }), el('span', { text: value })]);
    }
  }

  /* -------------------------------------------------------------- preview */
  function openPreview(doc) {
    var def = S.DOC_TYPES[doc.type];
    var org = S.get().org;
    var contact = S.find('contacts', doc.partyId);
    var t = C.totals(doc, vatRate());
    var wht = C.whtAmount(doc, vatRate());

    var ov = U.overlay({ title: def.name, subtitle: doc.docNo + ' · ' + C.thaiDate(doc.date) });

    var linesRows = (doc.lines || []).map(function (l, i) {
      var amount = C.round2(C.num(l.qty) * C.num(l.unitPrice) - C.num(l.discount));
      return el('tr', null, [
        el('td', { class: 'r', text: String(i + 1) }),
        el('td', { text: l.name || '' }),
        el('td', { class: 'r', text: C.qty(l.qty) }),
        el('td', { text: l.unit || '' }),
        el('td', { class: 'r', text: C.money(l.unitPrice) }),
        el('td', { class: 'r', text: C.money(amount) })
      ]);
    });

    var paper = el('div', { class: 'paper' }, [
      el('div', { class: 'ph' }, [
        el('div', null, [
          el('div', { class: 'co', text: org.name }),
          el('div', { text: org.address + ' ' + org.postcode }),
          el('div', { text: 'เลขประจำตัวผู้เสียภาษี ' + org.taxId + ' (' + org.branch + ')' }),
          el('div', { text: 'โทร. ' + org.phone + (org.email ? ' · ' + org.email : '') })
        ]),
        el('div', { class: 'meta' }, [
          el('div', { class: 'dt', text: def.name }),
          el('div', { text: 'เลขที่ ' + doc.docNo }),
          el('div', { text: 'วันที่ ' + C.thaiDate(doc.date) }),
          doc.dueDate && doc.dueDate !== doc.date ? el('div', { text: 'ครบกำหนด ' + C.thaiDate(doc.dueDate) }) : null,
          doc.refNo ? el('div', { text: 'อ้างอิง ' + doc.refNo }) : null
        ])
      ]),
      el('div', { class: 'pparty' }, [
        el('div', null, [
          el('div', { class: 'k', text: def.party === 'vendor' ? 'ผู้จำหน่าย' : def.party === 'customer' ? 'ลูกค้า' : 'หน่วยงานภายใน' }),
          el('div', { style: 'font-weight:600', text: contact ? contact.name : (S.costCenterName(doc.costCenterId) || '—') }),
          contact ? el('div', { text: contact.address + ' ' + contact.postcode }) : null,
          contact ? el('div', { text: 'เลขประจำตัวผู้เสียภาษี ' + contact.taxId + (contact.branch ? ' (' + contact.branch + ')' : '') }) : null
        ]),
        el('div', null, [
          el('div', { class: 'k', text: 'ศูนย์ต้นทุน / ไลน์ผลิต' }),
          el('div', { text: S.costCenterName(doc.costCenterId) || '—' }),
          el('div', { class: 'k', style: 'margin-top:8px', text: 'รายละเอียด' }),
          el('div', { text: doc.description || '—' })
        ])
      ]),
      el('table', null, [
        el('thead', null, el('tr', null, [
          el('th', { style: 'width:34px' }, '#'),
          el('th', null, 'รายการ'),
          el('th', { style: 'width:78px' }, 'จำนวน'),
          el('th', { style: 'width:64px' }, 'หน่วย'),
          el('th', { style: 'width:86px' }, 'ราคา/หน่วย'),
          el('th', { style: 'width:96px' }, 'มูลค่า')
        ])),
        el('tbody', null, linesRows)
      ]),
      el('div', { style: 'display:flex;gap:16px;flex-wrap:wrap;margin-top:12px' }, [
        el('div', { style: 'flex:1;min-width:200px;font-size:11.5px;color:var(--ink-2)' }, [
          el('div', { text: '(' + C.bahtText(t.total - wht) + ')' }),
          doc.note ? el('div', { style: 'margin-top:8px' }, [el('strong', { text: 'หมายเหตุ: ' }), doc.note]) : null,
          doc.taxInvoice && doc.taxInvoice.no ? el('div', { style: 'margin-top:8px', text: 'ใบกำกับภาษีผู้จำหน่าย ' + doc.taxInvoice.no + ' ลว. ' + C.thaiDateShort(doc.taxInvoice.date) }) : null
        ]),
        totalsPanel(doc)
      ]),
      el('div', { class: 'psign' }, [
        el('div', { text: 'ผู้จัดทำ' }),
        el('div', { text: 'ผู้ตรวจสอบ' }),
        el('div', { text: 'ผู้อนุมัติ' }),
        el('div', { text: def.group === 'sale' ? 'ผู้รับสินค้า / ผู้รับบริการ' : 'ผู้ส่งมอบ' })
      ])
    ]);

    ov.body.appendChild(paper);

    U.append(ov.foot, [
      el('span', { style: 'font-size:12px;color:var(--ink-3)', text: 'หน้าตัวอย่างสำหรับตรวจทานก่อนนำส่ง' }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'คัดลอกเป็นข้อความ', onclick: function () { U.copyText(docAsText(doc), 'คัดลอกเอกสารแล้ว'); } }),
      el('button', { class: 'btn', type: 'button', text: 'ปิด', onclick: ov.close })
    ]);
  }

  function docAsText(doc) {
    var def = S.DOC_TYPES[doc.type];
    var org = S.get().org;
    var contact = S.find('contacts', doc.partyId);
    var t = C.totals(doc, vatRate());
    var wht = C.whtAmount(doc, vatRate());
    var out = [];
    out.push(org.name + ' — เลขประจำตัวผู้เสียภาษี ' + org.taxId + ' (' + org.branch + ')');
    out.push(org.address + ' ' + org.postcode + ' · โทร. ' + org.phone);
    out.push('');
    out.push(def.name + '  เลขที่ ' + doc.docNo);
    out.push('วันที่ ' + C.thaiDate(doc.date) + (doc.dueDate && doc.dueDate !== doc.date ? '  ครบกำหนด ' + C.thaiDate(doc.dueDate) : ''));
    if (contact) out.push((def.party === 'vendor' ? 'ผู้จำหน่าย: ' : 'ลูกค้า: ') + contact.name + ' (' + contact.taxId + ')');
    if (doc.costCenterId) out.push('ศูนย์ต้นทุน: ' + S.costCenterName(doc.costCenterId));
    if (doc.refNo) out.push('อ้างอิง: ' + doc.refNo);
    if (doc.description) out.push('รายละเอียด: ' + doc.description);
    out.push('');
    (doc.lines || []).forEach(function (l, i) {
      var amount = C.round2(C.num(l.qty) * C.num(l.unitPrice) - C.num(l.discount));
      out.push((i + 1) + '. ' + (l.name || '') + '  ' + C.qty(l.qty) + ' ' + (l.unit || '') +
               ' x ' + C.money(l.unitPrice) + ' = ' + C.money(amount) + ' บาท');
    });
    out.push('');
    out.push('มูลค่าก่อนภาษี  ' + C.money(t.base) + ' บาท');
    out.push('ภาษีมูลค่าเพิ่ม ' + vatRate() + '%  ' + C.money(t.vat) + ' บาท');
    out.push('รวมทั้งสิ้น  ' + C.money(t.total) + ' บาท');
    if (wht) {
      out.push('หักภาษี ณ ที่จ่าย ' + C.num(doc.wht.rate) + '%  -' + C.money(wht) + ' บาท  (' + C.whtFormName(doc.wht.form) + ')');
      out.push('ยอดชำระสุทธิ  ' + C.money(t.total - wht) + ' บาท');
    }
    out.push('(' + C.bahtText(t.total - wht) + ')');
    if (doc.note) { out.push(''); out.push('หมายเหตุ: ' + doc.note); }
    return out.join('\n');
  }

  /* ------------------------------------------------------------- row actions */
  function openActions(doc, refresh) {
    var def = S.DOC_TYPES[doc.type];
    var ov = U.overlay({ title: doc.docNo, subtitle: def.name + ' · ' + C.thaiDate(doc.date), centred: true });

    var t = C.totals(doc, vatRate());
    ov.body.appendChild(el('div', { class: 'tiles' }, [
      U.tile('มูลค่าก่อนภาษี', C.money(t.base, 0), 'บาท'),
      U.tile('ภาษีมูลค่าเพิ่ม', C.money(t.vat, 0), 'บาท'),
      U.tile('รวมทั้งสิ้น', C.money(t.total, 0), 'บาท')
    ]));

    var info = [
      ['คู่ค้า', S.partyName(doc.partyId) || '—'],
      ['ศูนย์ต้นทุน', S.costCenterName(doc.costCenterId) || '—'],
      ['สถานะ', S.statusLabel(doc.status, def.group)],
      ['รายละเอียด', doc.description || '—']
    ];
    if (doc.refNo) info.push(['อ้างอิง', doc.refNo]);
    if (doc.taxInvoice && doc.taxInvoice.no) info.push(['ใบกำกับภาษีที่ได้รับ', doc.taxInvoice.no + ' ลว. ' + C.thaiDateShort(doc.taxInvoice.date)]);
    if (doc.wht && doc.wht.applied) info.push(['หัก ณ ที่จ่าย', C.num(doc.wht.rate) + '% · ' + C.whtFormName(doc.wht.form) + (doc.wht.certNo ? ' · ' + doc.wht.certNo : '')]);
    if (doc.payment) info.push([def.group === 'sale' ? 'รับเงิน' : 'จ่ายเงิน', C.thaiDate(doc.payment.date) + ' · ' + (S.PAY_METHODS[doc.payment.method] || '') + ' · ' + ((S.find('accounts', doc.payment.accountId) || {}).name || '')]);
    if (doc.internalNote) info.push(['โน้ตภายใน', doc.internalNote]);

    ov.body.appendChild(el('div', { class: 'inline-list' }, info.map(function (pair) {
      return el('div', { class: 'inline-row' }, [
        el('div', { style: 'width:132px;flex:0 0 132px;font-size:11.5px;color:var(--ink-3)', text: pair[0] }),
        el('div', { class: 'grow', text: pair[1] })
      ]);
    })));

    var related = (S.get().docs || []).filter(function (d) {
      return d.id !== doc.id && (d.refNo === doc.docNo || doc.refNo === d.docNo);
    });
    if (related.length) {
      ov.body.appendChild(U.card('เอกสารที่เกี่ยวข้อง', el('div', { class: 'inline-list' }, related.map(function (r) {
        return el('div', { class: 'inline-row' }, [
          el('div', { class: 'grow' }, [
            el('div', { class: 't', text: r.docNo + ' · ' + S.DOC_TYPES[r.type].name }),
            el('div', { class: 's', text: C.thaiDate(r.date) + ' · ' + C.money(C.totals(r, vatRate()).total) + ' บาท' })
          ]),
          el('button', { class: 'btn sm', type: 'button', text: 'เปิด', onclick: function () { ov.close(); openActions(r, refresh); } })
        ]);
      }))));
    }

    var nextTypes = S.nextFor(doc.type);
    if (nextTypes.length) {
      ov.body.appendChild(U.card('สร้างเอกสารต่อเนื่อง', el('div', { class: 'btn-row' }, nextTypes.map(function (nt) {
        return el('button', {
          class: 'btn', type: 'button', text: 'สร้าง ' + S.DOC_TYPES[nt].name,
          onclick: function () {
            ov.close();
            openEditor(followOn(doc, nt), function () {
              if (doc.status !== 'settled') { doc.status = 'done'; S.upsert('docs', doc); }
              refresh();
            });
          }
        });
      }))));
    }

    U.append(ov.foot, [
      el('button', {
        class: 'btn danger sm', type: 'button', text: 'ลบ',
        onclick: function () {
          U.confirmBox({
            title: 'ลบเอกสาร ' + doc.docNo + '?',
            message: 'เอกสารจะถูกลบออกจากทะเบียน และยอดภาษี ลูกหนี้/เจ้าหนี้ และสต๊อกจะถูกคำนวณใหม่',
            detail: 'การลบนี้ย้อนกลับไม่ได้',
            confirmLabel: 'ลบเอกสาร', danger: true
          }, function () {
            S.remove('docs', doc.id);
            applyStock();
            U.toast('ลบ ' + doc.docNo + ' แล้ว');
            ov.close();
            refresh();
          });
        }
      }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ดูเอกสาร', onclick: function () { ov.close(); openPreview(doc); } }),
      el('button', { class: 'btn primary', type: 'button', text: 'แก้ไข', onclick: function () { ov.close(); openEditor(doc, refresh); } })
    ]);
  }

  /* --------------------------------------------------------------- new picker */
  function openNewPicker(refresh, presetType) {
    if (presetType) { openEditor(blankDoc(presetType), refresh); return; }
    var ov = U.overlay({ title: 'สร้างเอกสารใหม่', subtitle: 'เลือกประเภทเอกสารที่ต้องการบันทึก', centred: true });
    Object.keys(S.DOC_GROUPS).forEach(function (g) {
      var grp = S.DOC_GROUPS[g];
      ov.body.appendChild(el('div', null, [
        el('div', { class: 'rail-group', style: 'padding:4px 0 6px', text: grp.name }),
        el('div', { class: 'btn-row' }, grp.types.map(function (tp) {
          return el('button', {
            class: 'btn', type: 'button', text: S.DOC_TYPES[tp].name,
            onclick: function () { ov.close(); openEditor(blankDoc(tp), refresh); }
          });
        }))
      ]));
    });
    U.append(ov.foot, [el('div', { class: 'spacer' }), el('button', { class: 'btn', type: 'button', text: 'ปิด', onclick: ov.close })]);
  }

  /* ------------------------------------------------------------------- view */
  function render(host, refresh) {
    clear(host);

    /* filter row — one row above everything it scopes */
    var groupTabs = el('div', { class: 'seg' }, [{ id: 'all', name: 'ทั้งหมด' }].concat(
      Object.keys(S.DOC_GROUPS).map(function (g) { return { id: g, name: S.DOC_GROUPS[g].name }; })
    ).map(function (g) {
      return el('button', {
        type: 'button', text: g.name, 'aria-pressed': filter.group === g.id ? 'true' : 'false',
        onclick: function () { filter.group = g.id; filter.type = ''; refresh(); }
      });
    }));

    var typeOptions = [{ value: '', label: 'ทุกประเภท' }].concat(
      Object.keys(S.DOC_TYPES).filter(function (t) {
        return filter.group === 'all' || S.DOC_TYPES[t].group === filter.group;
      }).map(function (t) { return { value: t, label: S.DOC_TYPES[t].name }; })
    );

    var elType = U.select(typeOptions, filter.type, { id: 'flt-type' });
    elType.addEventListener('change', function () { filter.type = elType.value; refresh(); });

    var elStatus = U.select([{ value: '', label: 'ทุกสถานะ' }].concat(
      Object.keys(S.STATUSES).map(function (k) { return { value: k, label: S.STATUSES[k].name }; })
    ), filter.status, { id: 'flt-status' });
    elStatus.addEventListener('change', function () { filter.status = elStatus.value; refresh(); });

    var elParty = U.select([{ value: '', label: 'ทุกคู่ค้า' }].concat(
      (S.get().contacts || []).map(function (c) { return { value: c.id, label: c.name }; })
    ), filter.partyId, { id: 'flt-party' });
    elParty.addEventListener('change', function () { filter.partyId = elParty.value; refresh(); });

    var elCc = U.select([{ value: '', label: 'ทุกศูนย์ต้นทุน' }].concat(
      (S.get().costCenters || []).map(function (c) { return { value: c.id, label: c.code }; })
    ), filter.costCenterId, { id: 'flt-cc' });
    elCc.addEventListener('change', function () { filter.costCenterId = elCc.value; refresh(); });

    var elFrom = el('input', { type: 'date', value: filter.from, id: 'flt-from' });
    elFrom.addEventListener('change', function () { filter.from = elFrom.value; refresh(); });
    var elTo = el('input', { type: 'date', value: filter.to, id: 'flt-to' });
    elTo.addEventListener('change', function () { filter.to = elTo.value; refresh(); });

    var elQ = el('input', { type: 'search', value: filter.q, id: 'flt-q', placeholder: 'เลขที่เอกสาร ชื่อรายการ คู่ค้า…' });
    var qTimer = null;
    elQ.addEventListener('input', function () {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { filter.q = elQ.value; refresh(); }, 220);
    });

    host.appendChild(el('div', { class: 'filters' }, [
      el('div', { class: 'field', style: 'flex:0 0 auto' }, [el('label', { text: 'กลุ่มเอกสาร' }), groupTabs]),
      U.field('ประเภท', elType),
      U.field('สถานะ', elStatus),
      U.field('คู่ค้า', elParty),
      U.field('ศูนย์ต้นทุน', elCc),
      U.field('ตั้งแต่', elFrom),
      U.field('ถึง', elTo),
      U.field('ค้นหา', elQ)
    ]));

    var rows = filtered();

    /* summary of the current slice, before the detail */
    var sum = { base: 0, vat: 0, total: 0, wht: 0 };
    rows.forEach(function (d) {
      var t = C.totals(d, vatRate());
      var sign = d.type === 'CRN' ? -1 : 1;
      sum.base += sign * t.base; sum.vat += sign * t.vat; sum.total += sign * t.total;
      sum.wht += sign * C.whtAmount(d, vatRate());
    });

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('เอกสารที่ตรงเงื่อนไข', C.money(rows.length, 0), 'ฉบับ'),
      U.tile('มูลค่าก่อนภาษี', C.money(sum.base, 0), 'บาท'),
      U.tile('ภาษีมูลค่าเพิ่ม', C.money(sum.vat, 0), 'บาท'),
      U.tile('รวมทั้งสิ้น', C.money(sum.total, 0), 'บาท', sum.wht ? 'หัก ณ ที่จ่ายรวม ' + C.money(sum.wht, 0) + ' บาท' : null)
    ]));

    var columns = [
      { head: 'เลขที่', cls: 'docno', node: function (d) {
        return [el('button', { class: 'rowlink', type: 'button', text: d.docNo, onclick: function () { openActions(d, refresh); } }),
                el('span', { class: 'sub', text: C.thaiDateShort(d.date) })];
      } },
      { head: 'ประเภท', node: function (d) {
        return [el('span', { text: S.DOC_TYPES[d.type].name }),
                d.refNo ? el('span', { class: 'sub' }, ['อ้างอิง ', d.refNo]) : null];
      } },
      { head: 'คู่ค้า / หน่วยงาน', node: function (d) {
        return [el('span', { text: S.partyName(d.partyId) || S.costCenterName(d.costCenterId) || '—' }),
                el('span', { class: 'sub', text: d.description || '' })];
      } },
      { head: 'ศูนย์ต้นทุน', node: function (d) {
        var cc = S.find('costCenters', d.costCenterId);
        return cc ? el('span', { class: 'tag', text: cc.code }) : el('span', { class: 'muted', text: '—' });
      } },
      { head: 'ก่อนภาษี', cls: 'r', value: function (d) { return C.money(C.signedBase(d, vatRate())); },
        foot: function () { return C.money(sum.base); } },
      { head: 'VAT', cls: 'r', value: function (d) { return C.money(C.signedVat(d, vatRate())); },
        foot: function () { return C.money(sum.vat); } },
      { head: 'รวมทั้งสิ้น', cls: 'r', value: function (d) { return C.money(C.signedTotal(d, vatRate())); },
        foot: function () { return C.money(sum.total); } },
      { head: 'สถานะ', node: function (d) {
        var kids = [U.statusChip(d)];
        if (d.taxInvoice && d.taxInvoice.claim === 'pending') kids.push(el('span', { class: 'sub', text: 'รอใบกำกับภาษี' }));
        if (d.wht && d.wht.applied) kids.push(el('span', { class: 'sub', text: C.whtFormName(d.wht.form) }));
        return kids;
      } },
      { head: '', cls: 'c', node: function (d) {
        return el('button', { class: 'btn sm ghost', type: 'button', text: 'ดู', onclick: function () { openPreview(d); } });
      } }
    ];

    host.appendChild(U.cardFlush(null, U.table(columns, rows, {
      onRow: function (d) { openActions(d, refresh); },
      empty: 'ไม่พบเอกสารตามเงื่อนไขที่เลือก — ลองล้างตัวกรองหรือกด “สร้างเอกสารใหม่”'
    })));

    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', {
        class: 'btn', type: 'button', text: 'ส่งออกรายการนี้เป็น CSV',
        onclick: function () {
          U.exportPanel('ทะเบียนเอกสาร',
            ['เลขที่', 'วันที่', 'ประเภท', 'คู่ค้า', 'เลขผู้เสียภาษี', 'ศูนย์ต้นทุน', 'รายละเอียด', 'อ้างอิง', 'ก่อนภาษี', 'VAT', 'รวมทั้งสิ้น', 'หัก ณ ที่จ่าย', 'สถานะ', 'เลขที่ใบกำกับภาษีที่ได้รับ'],
            rows.map(function (d) {
              var ct = S.find('contacts', d.partyId);
              return [d.docNo, d.date, S.DOC_TYPES[d.type].name, S.partyName(d.partyId), ct ? ct.taxId : '',
                      S.costCenterName(d.costCenterId), d.description || '', d.refNo || '',
                      C.signedBase(d, vatRate()), C.signedVat(d, vatRate()), C.signedTotal(d, vatRate()),
                      C.whtAmount(d, vatRate()), S.statusLabel(d.status, S.DOC_TYPES[d.type].group),
                      (d.taxInvoice && d.taxInvoice.no) || ''];
            }), 'documents.csv');
        }
      }),
      el('button', {
        class: 'btn ghost', type: 'button', text: 'ล้างตัวกรองทั้งหมด',
        onclick: function () {
          filter = { group: 'all', type: '', status: '', from: '', to: '', partyId: '', costCenterId: '', q: '' };
          refresh();
        }
      })
    ]));
  }

  global.Documents = {
    render: render,
    openNewPicker: openNewPicker,
    openEditor: openEditor,
    openActions: openActions,
    openPreview: openPreview,
    blankDoc: blankDoc,
    applyStock: applyStock,
    filter: function () { return filter; },
    setFilter: function (patch) { Object.keys(patch).forEach(function (k) { filter[k] = patch[k]; }); },
    matches: matches,
    totalsPanel: totalsPanel
  };
})(window);
