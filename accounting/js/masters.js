/* masters.js — contacts, items and stock, cost centres, settings and backup. */
(function (global) {
  'use strict';

  var S = global.Store, C = global.Calc, U = global.UI;
  var el = U.el, clear = U.clear;

  /* ---------------------------------------------------------------- contacts */
  function renderContacts(host, refresh) {
    clear(host);
    var list = (S.get().contacts || []).slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'th'); });

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('ลูกค้า', C.money(list.filter(function (c) { return c.role !== 'vendor'; }).length, 0), 'ราย'),
      U.tile('ผู้จำหน่าย', C.money(list.filter(function (c) { return c.role !== 'customer'; }).length, 0), 'ราย'),
      U.tile('นิติบุคคล', C.money(list.filter(function (c) { return c.entity === 'juristic'; }).length, 0), 'ราย', 'หัก ณ ที่จ่ายยื่นแบบ ภ.ง.ด.53'),
      U.tile('บุคคลธรรมดา', C.money(list.filter(function (c) { return c.entity === 'person'; }).length, 0), 'ราย', 'หัก ณ ที่จ่ายยื่นแบบ ภ.ง.ด.3')
    ]));

    var columns = [
      { head: 'ชื่อ', node: function (r) {
        return [el('button', { class: 'rowlink', type: 'button', text: r.name, onclick: function () { editContact(r, refresh); } }),
                el('span', { class: 'sub', text: (r.contact ? 'ติดต่อ ' + r.contact : '') + (r.phone ? ' · ' + r.phone : '') })];
      } },
      { head: 'ประเภท', node: function (r) {
        return el('span', { class: 'chip neutral', text: r.entity === 'person' ? 'บุคคลธรรมดา' : 'นิติบุคคล' });
      } },
      { head: 'บทบาท', value: function (r) {
        return r.role === 'customer' ? 'ลูกค้า' : r.role === 'vendor' ? 'ผู้จำหน่าย' : 'ลูกค้าและผู้จำหน่าย';
      } },
      { head: 'เลขผู้เสียภาษี', cls: 'num', node: function (r) {
        return [el('span', { text: r.taxId || '—' }), r.branch ? el('span', { class: 'sub', text: r.branch }) : null];
      } },
      { head: 'ที่อยู่', value: function (r) { return (r.address || '') + ' ' + (r.postcode || ''); } },
      { head: 'เครดิต', cls: 'r', value: function (r) { return C.num(r.creditDays) ? C.num(r.creditDays) + ' วัน' : 'เงินสด'; } },
      { head: 'เอกสาร', cls: 'r', value: function (r) {
        return C.money((S.get().docs || []).filter(function (d) { return d.partyId === r.id; }).length, 0);
      } }
    ];

    host.appendChild(U.cardFlush(null, U.table(columns, list, { onRow: function (r) { editContact(r, refresh); } })));
    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn primary', type: 'button', onclick: function () { editContact(null, refresh); } },
        [U.icon(U.ICONS.plus), 'เพิ่มผู้ติดต่อ']),
      el('button', { class: 'btn', type: 'button', text: 'ส่งออก CSV', onclick: function () {
        U.exportPanel('สมุดรายชื่อ', ['ชื่อ', 'ประเภท', 'บทบาท', 'เลขผู้เสียภาษี', 'สาขา', 'ที่อยู่', 'รหัสไปรษณีย์', 'ผู้ติดต่อ', 'โทรศัพท์', 'อีเมล', 'เครดิต (วัน)'],
          list.map(function (r) {
            return [r.name, r.entity === 'person' ? 'บุคคลธรรมดา' : 'นิติบุคคล',
                    r.role, r.taxId, r.branch, r.address, r.postcode, r.contact, r.phone, r.email, r.creditDays];
          }), 'contacts.csv');
      } })
    ]));
  }

  function editContact(row, refresh) {
    var isNew = !row;
    var w = row ? JSON.parse(JSON.stringify(row)) : {
      id: '', role: 'customer', entity: 'juristic', name: '', taxId: '', branch: 'สำนักงานใหญ่',
      address: '', postcode: '', contact: '', phone: '', email: '', creditDays: S.get().settings.creditDays === undefined ? 30 : S.get().settings.creditDays
    };
    var ov = U.overlay({ title: isNew ? 'เพิ่มผู้ติดต่อ' : w.name, subtitle: 'ข้อมูลนี้ถูกดึงไปใช้บนหัวเอกสารและรายงานภาษี', centred: true });

    function bind(key, control, asNumber) {
      control.addEventListener('input', function () { w[key] = asNumber ? C.num(control.value) : control.value; });
      control.addEventListener('change', function () { w[key] = asNumber ? C.num(control.value) : control.value; });
      return control;
    }

    ov.body.appendChild(el('div', { class: 'form-grid' }, [
      U.field('ชื่อธุรกิจ / ชื่อ-นามสกุล', bind('name', el('input', { type: 'text', value: w.name }))),
      U.field('ประเภทผู้ติดต่อ', bind('entity', U.select([
        { value: 'juristic', label: 'นิติบุคคล' }, { value: 'person', label: 'บุคคลธรรมดา' }
      ], w.entity, {})), 'กำหนดแบบยื่นหัก ณ ที่จ่ายโดยอัตโนมัติ'),
      U.field('บทบาท', bind('role', U.select([
        { value: 'customer', label: 'ลูกค้า' }, { value: 'vendor', label: 'ผู้จำหน่าย' }, { value: 'both', label: 'ลูกค้าและผู้จำหน่าย' }
      ], w.role, {}))),
      U.field('เลขประจำตัวผู้เสียภาษี', bind('taxId', el('input', { type: 'text', value: w.taxId, maxlength: '13', placeholder: '13 หลัก' }))),
      U.field('สำนักงานใหญ่ / สาขา', bind('branch', el('input', { type: 'text', value: w.branch, placeholder: 'สำนักงานใหญ่ หรือ สาขา 00001' }))),
      U.field('รหัสไปรษณีย์', bind('postcode', el('input', { type: 'text', value: w.postcode, maxlength: '5' }))),
      U.field('ผู้ประสานงาน', bind('contact', el('input', { type: 'text', value: w.contact }))),
      U.field('โทรศัพท์', bind('phone', el('input', { type: 'text', value: w.phone }))),
      U.field('อีเมล', bind('email', el('input', { type: 'email', value: w.email }))),
      U.field('เครดิต (วัน)', bind('creditDays', el('input', { type: 'number', value: w.creditDays, min: '0' }), true), 'ใช้คำนวณวันครบกำหนดชำระ')
    ]));
    ov.body.appendChild(el('div', { style: 'margin-top:12px' },
      U.field('ที่อยู่', bind('address', el('textarea', null)))));
    ov.body.querySelector('textarea').value = w.address || '';

    U.append(ov.foot, [
      !isNew ? el('button', {
        class: 'btn danger sm', type: 'button', text: 'ลบ',
        onclick: function () {
          var used = (S.get().docs || []).filter(function (d) { return d.partyId === w.id; }).length;
          if (used) { U.toast('ลบไม่ได้: มีเอกสารอ้างถึงผู้ติดต่อนี้ ' + used + ' ฉบับ', true); return; }
          U.confirmBox({ title: 'ลบ ' + w.name + '?', message: 'ผู้ติดต่อจะหายไปจากสมุดรายชื่อ', confirmLabel: 'ลบ', danger: true }, function () {
            S.remove('contacts', w.id); ov.close(); U.toast('ลบแล้ว'); refresh();
          });
        }
      }) : null,
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึก',
        onclick: function () {
          if (!w.name) { U.toast('กรุณากรอกชื่อ', true); return; }
          if (w.taxId && !/^\d{13}$/.test(String(w.taxId))) { U.toast('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก', true); return; }
          S.upsert('contacts', w); ov.close(); U.toast('บันทึกผู้ติดต่อแล้ว'); refresh();
        }
      })
    ]);
  }

  /* ------------------------------------------------------------------- items */
  var KINDS = { raw: 'วัตถุดิบ (นับสต๊อก)', stock: 'สินค้า (นับสต๊อก)', nonstock: 'สินค้า (ไม่นับสต๊อก)', service: 'บริการ' };

  function renderItems(host, refresh) {
    clear(host);
    global.Documents.applyStock();
    var list = (S.get().items || []).slice();

    var stockValue = 0;
    list.forEach(function (it) {
      if (it.kind === 'raw' || it.kind === 'stock') stockValue += C.num(it.stockQty) * C.num(it.buyPrice);
    });

    host.appendChild(el('div', { class: 'tiles' }, [
      U.tile('รายการสินค้า/วัตถุดิบ', C.money(list.length, 0), 'รายการ'),
      U.tile('มูลค่าสต๊อกตามต้นทุน', C.money(stockValue, 0), 'บาท', 'คำนวณจากเอกสารรับ–จ่ายทั้งหมด'),
      U.tile('วัตถุดิบ', C.money(list.filter(function (i) { return i.kind === 'raw'; }).length, 0), 'รายการ'),
      U.tile('สินค้าสำเร็จรูป', C.money(list.filter(function (i) { return i.kind === 'stock'; }).length, 0), 'รายการ')
    ]));

    host.appendChild(el('div', { class: 'callout', html:
      'ยอดคงเหลือเป็น <strong>ยอดคำนวณ</strong>: ยอดยกมา บวกใบรับสินค้า/วัตถุดิบและใบรับสินค้าสำเร็จรูป หักใบส่งสินค้า ใบกำกับภาษี ขายเงินสด ใบเบิกวัตถุดิบ และใบบันทึกของเสีย เอกสารสถานะ “ร่าง” และ “ยกเลิก” ไม่นับ' }));

    var columns = [
      { head: 'รหัส', cls: 'docno', node: function (r) {
        return el('button', { class: 'rowlink', type: 'button', text: r.code, onclick: function () { editItem(r, refresh); } });
      } },
      { head: 'ชื่อรายการ', node: function (r) {
        return [el('span', { text: r.name }), el('span', { class: 'sub', text: r.category || '' })];
      } },
      { head: 'ประเภท', node: function (r) { return el('span', { class: 'chip neutral', text: KINDS[r.kind] || r.kind }); } },
      { head: 'หน่วย', value: function (r) { return r.unit || ''; } },
      { head: 'ราคาซื้อ', cls: 'r', value: function (r) { return C.num(r.buyPrice) ? C.money(r.buyPrice) : '—'; } },
      { head: 'ราคาขาย', cls: 'r', value: function (r) { return C.num(r.salePrice) ? C.money(r.salePrice) : '—'; } },
      { head: 'ยอดยกมา', cls: 'r', value: function (r) {
        return (r.kind === 'raw' || r.kind === 'stock') ? C.qty(r.openingQty === undefined ? r.stockQty : r.openingQty) : '—';
      } },
      { head: 'คงเหลือ', cls: 'r', node: function (r) {
        if (r.kind !== 'raw' && r.kind !== 'stock') return el('span', { class: 'muted', text: '—' });
        var q = C.num(r.stockQty);
        return [el('span', { text: C.qty(q) + ' ' + (r.unit || '') }),
                q < 0 ? el('span', { class: 'chip critical', style: 'margin-left:6px' }, [el('span', { class: 'dot' }), 'ติดลบ']) : null];
      } },
      { head: 'มูลค่าคงเหลือ', cls: 'r', value: function (r) {
        return (r.kind === 'raw' || r.kind === 'stock') ? C.money(C.num(r.stockQty) * C.num(r.buyPrice), 0) : '—';
      }, foot: function () { return C.money(stockValue, 0); } }
    ];

    host.appendChild(U.cardFlush(null, U.table(columns, list, { onRow: function (r) { editItem(r, refresh); } })));
    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn primary', type: 'button', onclick: function () { editItem(null, refresh); } },
        [U.icon(U.ICONS.plus), 'เพิ่มสินค้า/วัตถุดิบ']),
      el('button', { class: 'btn', type: 'button', text: 'ส่งออกรายงานสินค้าคงเหลือ', onclick: function () {
        U.exportPanel('สินค้าคงเหลือ', ['รหัส', 'ชื่อรายการ', 'ประเภท', 'หมวด', 'หน่วย', 'ราคาซื้อ', 'ราคาขาย', 'ยอดยกมา', 'คงเหลือ', 'มูลค่าคงเหลือ'],
          list.map(function (r) {
            return [r.code, r.name, KINDS[r.kind] || r.kind, r.category, r.unit, r.buyPrice, r.salePrice,
                    r.openingQty === undefined ? r.stockQty : r.openingQty, r.stockQty,
                    C.round2(C.num(r.stockQty) * C.num(r.buyPrice))];
          }), 'inventory.csv');
      } })
    ]));
  }

  function editItem(row, refresh) {
    var isNew = !row;
    var w = row ? JSON.parse(JSON.stringify(row)) : {
      id: '', code: '', name: '', kind: 'raw', unit: '', category: '', buyPrice: 0, salePrice: 0, openingQty: 0, stockQty: 0
    };
    if (w.openingQty === undefined) w.openingQty = C.num(w.stockQty);

    var ov = U.overlay({ title: isNew ? 'เพิ่มสินค้า/วัตถุดิบ' : w.name, subtitle: 'ใช้หน่วยที่เล็กที่สุดเป็นหน่วยหลัก เพื่อให้แปลงหน่วยได้ภายหลัง', centred: true });

    function bind(key, control, asNumber) {
      control.addEventListener('input', function () { w[key] = asNumber ? C.num(control.value) : control.value; });
      control.addEventListener('change', function () { w[key] = asNumber ? C.num(control.value) : control.value; });
      return control;
    }

    ov.body.appendChild(el('div', { class: 'form-grid' }, [
      U.field('รหัสสินค้า', bind('code', el('input', { type: 'text', value: w.code, placeholder: 'เช่น RM-PP01' }))),
      U.field('ชื่อรายการ', bind('name', el('input', { type: 'text', value: w.name }))),
      U.field('ประเภท', bind('kind', U.select(Object.keys(KINDS).map(function (k) { return { value: k, label: KINDS[k] }; }), w.kind, {})),
        'เลือก “นับสต๊อก” สำหรับวัตถุดิบและสินค้าสำเร็จรูป'),
      U.field('หมวดหมู่', bind('category', el('input', { type: 'text', value: w.category }))),
      U.field('หน่วยหลัก', bind('unit', el('input', { type: 'text', value: w.unit, placeholder: 'กก. / ใบ / ชิ้น' }))),
      U.field('ราคาซื้อ/ต้นทุนต่อหน่วย', bind('buyPrice', el('input', { type: 'number', value: w.buyPrice, step: 'any' }), true)),
      U.field('ราคาขายต่อหน่วย', bind('salePrice', el('input', { type: 'number', value: w.salePrice, step: 'any' }), true)),
      U.field('ยอดยกมา', bind('openingQty', el('input', { type: 'number', value: w.openingQty, step: 'any' }), true),
        'ยอดตั้งต้นก่อนเริ่มบันทึกเอกสารในระบบ')
    ]));

    U.append(ov.foot, [
      !isNew ? el('button', {
        class: 'btn danger sm', type: 'button', text: 'ลบ',
        onclick: function () {
          var used = 0;
          (S.get().docs || []).forEach(function (d) {
            (d.lines || []).forEach(function (l) { if (l.itemId === w.id) used++; });
          });
          if (used) { U.toast('ลบไม่ได้: ถูกอ้างถึงในเอกสาร ' + used + ' บรรทัด', true); return; }
          U.confirmBox({ title: 'ลบ ' + w.name + '?', message: 'รายการนี้จะหายไปจากทะเบียนสินค้า', confirmLabel: 'ลบ', danger: true }, function () {
            S.remove('items', w.id); ov.close(); U.toast('ลบแล้ว'); refresh();
          });
        }
      }) : null,
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึก',
        onclick: function () {
          if (!w.name) { U.toast('กรุณากรอกชื่อรายการ', true); return; }
          if (!w.code) { U.toast('กรุณากรอกรหัสสินค้า', true); return; }
          var dup = (S.get().items || []).filter(function (i) { return i.code === w.code && i.id !== w.id; });
          if (dup.length) { U.toast('รหัส ' + w.code + ' ถูกใช้แล้ว', true); return; }
          S.upsert('items', w);
          global.Documents.applyStock();
          ov.close(); U.toast('บันทึกรายการแล้ว'); refresh();
        }
      })
    ]);
  }

  /* ------------------------------------------------------------- cost centres */
  function renderCostCenters(host, refresh) {
    clear(host);
    var vr = C.num(S.get().settings.vatRate) || 7;
    var list = (S.get().costCenters || []).slice();
    var docs = S.get().docs || [];

    function stats(ccId) {
      var inc = 0, cost = 0, n = 0;
      docs.forEach(function (d) {
        if (d.costCenterId !== ccId) return;
        n++;
        if (C.isRevenue(d)) inc += C.signedBase(d, vr);
        else if (C.isCost(d)) cost += C.signedBase(d, vr);
      });
      return { income: inc, cost: cost, docs: n, margin: inc - cost };
    }

    var rows = list.map(function (cc) {
      var s = stats(cc.id);
      return { cc: cc, s: s };
    });

    host.appendChild(el('div', { class: 'callout', html:
      'ศูนย์ต้นทุนใช้แท็กเอกสารตามไลน์ผลิตหรือแผนก ทำให้ดู <strong>รายได้ ต้นทุน และกำไรขั้นต้นแยกตามไลน์</strong> ได้ โดยไม่ต้องแยกสมุดบัญชี' }));

    host.appendChild(U.cardFlush(null, U.table([
      { head: 'รหัส', cls: 'docno', node: function (r) {
        return el('button', { class: 'rowlink', type: 'button', text: r.cc.code, onclick: function () { editCostCenter(r.cc, refresh); } });
      } },
      { head: 'ชื่อศูนย์ต้นทุน', value: function (r) { return r.cc.name; } },
      { head: 'เอกสาร', cls: 'r', value: function (r) { return C.money(r.s.docs, 0); } },
      { head: 'รายได้ (ก่อนภาษี)', cls: 'r', value: function (r) { return C.money(r.s.income, 0); },
        foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.s.income; }, 0), 0); } },
      { head: 'ต้นทุน/ค่าใช้จ่าย', cls: 'r', value: function (r) { return C.money(r.s.cost, 0); },
        foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.s.cost; }, 0), 0); } },
      { head: 'ส่วนต่าง', cls: 'r', node: function (r) {
        return el('span', { style: 'color:' + (r.s.margin >= 0 ? 'var(--good-ink)' : 'var(--crit-ink)'), text: C.money(r.s.margin, 0) });
      }, foot: function (rs) { return C.money(rs.reduce(function (a, r) { return a + r.s.margin; }, 0), 0); } }
    ], rows, { onRow: function (r) { editCostCenter(r.cc, refresh); } })));

    host.appendChild(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn primary', type: 'button', onclick: function () { editCostCenter(null, refresh); } },
        [U.icon(U.ICONS.plus), 'เพิ่มศูนย์ต้นทุน'])
    ]));

    /* financial channels live beside cost centres: both are setup tables */
    var accounts = S.get().accounts || [];
    host.appendChild(U.cardFlush('ช่องทางการเงิน', U.table([
      { head: 'ชื่อบัญชี', cls: 'docno', node: function (a) {
        return el('button', { class: 'rowlink', type: 'button', text: a.name, onclick: function () { editAccount(a, refresh); } });
      } },
      { head: 'ประเภท', value: function (a) {
        return a.type === 'bank' ? 'บัญชีธนาคาร' : a.type === 'card' ? 'บัตรเครดิต' : a.type === 'petty' ? 'เงินสดย่อย' : 'อื่น ๆ';
      } },
      { head: 'ธนาคาร', value: function (a) { return a.bank || '—'; } },
      { head: 'เลขที่', value: function (a) { return a.number || '—'; } },
      { head: 'รับ–จ่ายผ่านบัญชีนี้', cls: 'r', value: function (a) {
        return C.money((S.get().docs || []).filter(function (d) { return d.payment && d.payment.accountId === a.id; }).length, 0) + ' ฉบับ';
      } }
    ], accounts, { onRow: function (a) { editAccount(a, refresh); } }),
      el('button', { class: 'btn sm', type: 'button', text: 'เพิ่มบัญชี', onclick: function () { editAccount(null, refresh); } })));
  }

  function editCostCenter(row, refresh) {
    var isNew = !row;
    var w = row ? JSON.parse(JSON.stringify(row)) : { id: '', code: '', name: '' };
    var ov = U.overlay({ title: isNew ? 'เพิ่มศูนย์ต้นทุน' : w.name, centred: true });
    var elCode = el('input', { type: 'text', value: w.code, placeholder: 'เช่น LN-A' });
    var elName = el('input', { type: 'text', value: w.name, placeholder: 'เช่น ไลน์ผลิต A — ฉีดพลาสติก' });
    ov.body.appendChild(el('div', { class: 'form-grid' }, [U.field('รหัส', elCode), U.field('ชื่อ', elName)]));
    U.append(ov.foot, [
      !isNew ? el('button', {
        class: 'btn danger sm', type: 'button', text: 'ลบ',
        onclick: function () {
          var used = (S.get().docs || []).filter(function (d) { return d.costCenterId === w.id; }).length;
          if (used) { U.toast('ลบไม่ได้: มีเอกสารอ้างถึง ' + used + ' ฉบับ', true); return; }
          S.remove('costCenters', w.id); ov.close(); U.toast('ลบแล้ว'); refresh();
        }
      }) : null,
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึก',
        onclick: function () {
          w.code = elCode.value; w.name = elName.value;
          if (!w.code || !w.name) { U.toast('กรุณากรอกรหัสและชื่อ', true); return; }
          S.upsert('costCenters', w); ov.close(); U.toast('บันทึกแล้ว'); refresh();
        }
      })
    ]);
  }

  function editAccount(row, refresh) {
    var isNew = !row;
    var w = row ? JSON.parse(JSON.stringify(row)) : { id: '', name: '', type: 'bank', bank: '', number: '', branch: '' };
    var ov = U.overlay({ title: isNew ? 'เพิ่มช่องทางการเงิน' : w.name, subtitle: 'บันทึกเฉพาะบัญชีของกิจการ ไม่ใช่บัญชีลูกค้าหรือผู้จำหน่าย', centred: true });
    var elName = el('input', { type: 'text', value: w.name });
    var elType = U.select([
      { value: 'bank', label: 'บัญชีธนาคาร' }, { value: 'petty', label: 'เงินสดย่อย' },
      { value: 'card', label: 'บัตรเครดิต' }, { value: 'other', label: 'อื่น ๆ' }
    ], w.type, {});
    var elBank = el('input', { type: 'text', value: w.bank });
    var elNumber = el('input', { type: 'text', value: w.number });
    var elBranch = el('input', { type: 'text', value: w.branch });
    ov.body.appendChild(el('div', { class: 'form-grid' }, [
      U.field('ชื่อที่แสดง', elName), U.field('ประเภท', elType),
      U.field('ธนาคาร/ผู้ออกบัตร', elBank), U.field('เลขที่บัญชี/4 หลักท้าย', elNumber), U.field('สาขา', elBranch)
    ]));
    U.append(ov.foot, [
      !isNew ? el('button', {
        class: 'btn danger sm', type: 'button', text: 'ลบ',
        onclick: function () {
          var used = (S.get().docs || []).filter(function (d) { return d.payment && d.payment.accountId === w.id; }).length;
          if (used) { U.toast('ลบไม่ได้: มีการชำระเงินผ่านบัญชีนี้ ' + used + ' รายการ', true); return; }
          S.remove('accounts', w.id); ov.close(); U.toast('ลบแล้ว'); refresh();
        }
      }) : null,
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'บันทึก',
        onclick: function () {
          w.name = elName.value; w.type = elType.value; w.bank = elBank.value; w.number = elNumber.value; w.branch = elBranch.value;
          if (!w.name) { U.toast('กรุณากรอกชื่อบัญชี', true); return; }
          S.upsert('accounts', w); ov.close(); U.toast('บันทึกแล้ว'); refresh();
        }
      })
    ]);
  }

  /* ---------------------------------------------------------------- settings */
  function renderSettings(host, refresh) {
    clear(host);
    var org = S.get().org;
    var settings = S.get().settings;

    function bindOrg(key, control, asBool) {
      function set() { org[key] = asBool ? control.checked : control.value; S.save(); }
      control.addEventListener('input', set);
      control.addEventListener('change', set);
      return control;
    }

    var elVat = el('input', { type: 'number', value: settings.vatRate, step: 'any', min: '0' });
    elVat.addEventListener('change', function () { settings.vatRate = C.num(elVat.value) || 7; S.save(); refresh(); });

    var elPriceMode = U.select([
      { value: 'exclusive', label: 'ราคายังไม่รวมภาษี' }, { value: 'inclusive', label: 'ราคารวมภาษีแล้ว' }
    ], settings.priceMode, {});
    elPriceMode.addEventListener('change', function () { settings.priceMode = elPriceMode.value; S.save(); });

    var elVatReg = el('input', { type: 'checkbox', checked: !!org.vatRegistered });

    var elTaxPoint = U.select([
      { value: 'payment',  label: 'ตอนได้รับเงิน (รับจ้างทำของ / บริการ)' },
      { value: 'delivery', label: 'ตอนส่งมอบสินค้า (ซื้อมาขายไป)' }
    ], settings.taxPoint || 'payment', {});
    elTaxPoint.addEventListener('change', function () { settings.taxPoint = elTaxPoint.value; S.save(); refresh(); });

    var elCredit = el('input', { type: 'number', value: settings.creditDays === undefined ? 30 : settings.creditDays, min: '0', step: '1' });
    elCredit.addEventListener('change', function () { settings.creditDays = Math.max(0, Math.round(C.num(elCredit.value))); S.save(); });

    host.appendChild(U.card('ข้อมูลกิจการ', [
      el('div', { class: 'form-grid' }, [
        U.field('ชื่อกิจการ (ไทย)', bindOrg('name', el('input', { type: 'text', value: org.name }))),
        U.field('ชื่อกิจการ (อังกฤษ)', bindOrg('nameEn', el('input', { type: 'text', value: org.nameEn || '' }))),
        U.field('เลขประจำตัวผู้เสียภาษี', bindOrg('taxId', el('input', { type: 'text', value: org.taxId, maxlength: '13' }))),
        U.field('สำนักงานใหญ่ / สาขา', bindOrg('branch', el('input', { type: 'text', value: org.branch }))),
        U.field('ประเภทธุรกิจ', bindOrg('businessType', el('input', { type: 'text', value: org.businessType || '' }))),
        U.field('รหัสไปรษณีย์', bindOrg('postcode', el('input', { type: 'text', value: org.postcode, maxlength: '5' }))),
        U.field('โทรศัพท์', bindOrg('phone', el('input', { type: 'text', value: org.phone }))),
        U.field('อีเมลฝ่ายบัญชี', bindOrg('email', el('input', { type: 'email', value: org.email || '' }))),
        U.field('วันสิ้นงวดบัญชี', bindOrg('fiscalYearEnd', el('input', { type: 'text', value: org.fiscalYearEnd || '12-31', placeholder: 'MM-DD' })), 'ใช้กำหนดรอบรายงานประจำปี')
      ]),
      el('div', { style: 'margin-top:12px' }, U.field('ที่อยู่โรงงาน', bindOrg('address', el('textarea', null))))
    ]));
    var orgArea = host.querySelector('textarea');
    if (orgArea) orgArea.value = org.address || '';

    host.appendChild(U.card('ภาษีและรูปแบบราคา', [
      el('div', { class: 'form-grid' }, [
        U.field('อัตราภาษีมูลค่าเพิ่ม (%)', elVat),
        U.field('รูปแบบราคาเริ่มต้น', elPriceMode),
        U.field('ภาษีขายเกิดขึ้น', elTaxPoint, 'ตอนได้รับเงิน: ใบเสนอราคา → ใบวางบิล → ใบกำกับภาษี/ใบเสร็จ'),
        U.field('เครดิตลูกค้าเริ่มต้น (วัน)', elCredit, 'ใช้เป็นค่าตั้งต้นเมื่อเพิ่มลูกค้าใหม่'),
        el('div', { class: 'field grow' }, [
          el('label', { text: 'สถานะ VAT' }),
          el('label', { class: 'check' }, [elVatReg, 'จดทะเบียนภาษีมูลค่าเพิ่มแล้ว'])
        ])
      ]),
      el('div', { class: 'callout', style: 'margin-top:12px', html:
        'จุดความรับผิดทางภาษี (tax point) ต่างกันตามลักษณะกิจการ: กิจการ <strong>ซื้อมาขายไป</strong> เกิดเมื่อ <strong>ส่งมอบสินค้า</strong> จึงออกใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษีพร้อมกัน ส่วนกิจการ <strong>ให้บริการ</strong> เกิดเมื่อ <strong>ได้รับชำระเงิน</strong> จึงวางบิลก่อนแล้วออกใบกำกับภาษี/ใบเสร็จรับเงินตอนรับเงิน' })
    ]));
    elVatReg.addEventListener('change', function () { org.vatRegistered = elVatReg.checked; S.save(); });

    /* backup — the frame refuses script-started downloads, so the JSON text
       itself is the backup, with a file input for restore */
    host.appendChild(U.card('สำรองและกู้คืนข้อมูล', [
      el('p', { style: 'font-size:12.5px;color:var(--ink-2)', text: S.mode() === 'shared'
        ? 'ข้อมูลเก็บในที่เก็บกลางของ claude.ai — ทุกเครื่องที่เปิดหน้านี้ด้วยบัญชีเดียวกันเห็นชุดเดียวกัน การล้างหรือกู้คืนข้อมูลจึงมีผลกับทุกเครื่อง ควรคัดลอกไฟล์สำรองเก็บไว้เป็นระยะ'
        : 'ข้อมูลทั้งหมดเก็บไว้ในเบราว์เซอร์เครื่องนี้เท่านั้น ไม่ถูกส่งออกไปที่ใด จึงควรคัดลอกไฟล์สำรองเก็บไว้เป็นระยะ' }),
      el('div', { class: 'btn-row' }, [
        el('button', { class: 'btn', type: 'button', text: 'คัดลอกไฟล์สำรอง (JSON)', onclick: function () {
          var json = JSON.stringify(S.get(), null, 2);
          var ov = U.overlay({ title: 'ไฟล์สำรองข้อมูล', subtitle: 'คัดลอกข้อความทั้งหมดไปเก็บไว้เป็นไฟล์ .json', centred: true });
          var area = el('textarea', { class: 'code-out', readonly: true, spellcheck: 'false' });
          area.value = json;
          ov.body.appendChild(area);
          U.append(ov.foot, [
            el('span', { style: 'font-size:12px;color:var(--ink-3)', text: (S.get().docs || []).length + ' เอกสาร' }),
            el('div', { class: 'spacer' }),
            el('button', { class: 'btn', type: 'button', text: 'ปิด', onclick: ov.close }),
            el('button', { class: 'btn primary', type: 'button', text: 'คัดลอก', onclick: function () { U.copyText(json, 'คัดลอกไฟล์สำรองแล้ว'); } })
          ]);
          area.select();
        } }),
        el('button', { class: 'btn', type: 'button', text: 'กู้คืนจากไฟล์ JSON', onclick: function () { restoreFlow(refresh); } }),
        el('button', { class: 'btn danger', type: 'button', text: 'ล้างเป็นข้อมูลว่าง', onclick: function () {
          U.confirmBox({
            title: 'ล้างข้อมูลทั้งหมด?',
            message: 'เอกสาร ผู้ติดต่อ สินค้า และประวัติยื่นภาษีจะถูกลบ เหลือเฉพาะข้อมูลกิจการด้านบน',
            detail: (S.mode() === 'shared' ? 'มีผลกับทุกเครื่องที่ใช้ร่วมกัน ' : '') + 'ควรคัดลอกไฟล์สำรองไว้ก่อน เพราะย้อนกลับไม่ได้',
            confirmLabel: 'ล้างข้อมูล', danger: true
          }, function () { S.resetBlank(); U.toast('ล้างเป็นข้อมูลว่างแล้ว'); global.App.repaint(); });
        } }),
        el('button', { class: 'btn danger', type: 'button', text: 'แทนที่ด้วยข้อมูลทดลอง', onclick: function () {
          U.confirmBox({
            title: 'แทนที่ด้วยข้อมูลทดลอง?',
            message: 'ข้อมูลทั้งหมดรวมถึงชื่อกิจการจะถูกแทนด้วยบริษัทสมมติสำหรับฝึกใช้',
            detail: (S.mode() === 'shared' ? 'มีผลกับทุกเครื่องที่ใช้ร่วมกัน ' : '') + 'ควรคัดลอกไฟล์สำรองไว้ก่อน เพราะย้อนกลับไม่ได้',
            confirmLabel: 'แทนที่ข้อมูล', danger: true
          }, function () { S.reset(); U.toast('โหลดข้อมูลทดลองแล้ว'); global.App.repaint(); });
        } })
      ])
    ]));

    host.appendChild(docTypesCard(refresh));
  }

  /* ------------------------------------------------------- document types */
  /* What the person may change per type: on/off, the on-screen name, the
     number prefix and which documents follow on. The VAT and stock effects
     are accounting rules, so they are shown but not editable. */
  function docTypesCard(refresh) {
    var settings = S.get().settings;
    function setting(tp) {
      if (!settings.docTypes) settings.docTypes = {};
      if (!settings.docTypes[tp]) settings.docTypes[tp] = {};
      return settings.docTypes[tp];
    }
    function vatText(v) { return v === 'output' ? 'ภาษีขาย' : v === 'output-neg' ? 'ภาษีขาย (ลดหนี้)' : v === 'input' ? 'ภาษีซื้อ' : 'ไม่กระทบภาษี'; }
    function stockText(n) { return n > 0 ? 'เพิ่มสต๊อก' : n < 0 ? 'ตัดสต๊อก' : '—'; }

    var rows = Object.keys(S.DOC_GROUPS).map(function (g) {
      return S.DOC_GROUPS[g].types.map(function (tp) {
        var def = S.DOC_TYPES[tp];
        var on = el('input', { type: 'checkbox', checked: S.typeEnabled(tp), 'aria-label': 'ใช้งาน ' + def.name });
        on.addEventListener('change', function () {
          setting(tp).hidden = !on.checked;
          tr.classList.toggle('row-off', !on.checked);
          S.save();
        });
        var name = el('input', { type: 'text', value: def.name, placeholder: S.baseName(tp), 'aria-label': 'ชื่อเรียก ' + S.baseName(tp) });
        name.addEventListener('input', function () {
          var v = name.value.trim();
          setting(tp).name = v === S.baseName(tp) ? '' : v;
          S.applyTypeSettings(); S.save();
        });
        var prefix = el('input', { type: 'text', value: C.docNoFormat(tp).prefix, maxlength: '8', class: 'mono-in', 'aria-label': 'อักษรนำหน้า ' + def.name });
        var warn = el('div', { class: 'help warn-text' });
        function checkPrefix() {
          var mine = C.docNoFormat(tp).prefix;
          var clash = Object.keys(S.DOC_TYPES).filter(function (o) { return o !== tp && C.docNoFormat(o).prefix === mine; });
          warn.textContent = clash.length ? 'ซ้ำกับ ' + clash.map(function (o) { return S.DOC_TYPES[o].name; }).join(', ') : '';
        }
        prefix.addEventListener('input', function () {
          if (!settings.numbering) settings.numbering = {};
          var cur = settings.numbering[tp] || {};
          cur.prefix = prefix.value.replace(/\s+/g, '');
          settings.numbering[tp] = cur;
          checkPrefix();
          S.save();
        });
        checkPrefix();
        var nextCell = el('div', { class: 'next-cell' });
        function drawNext() {
          clear(nextCell);
          var list = S.nextFor(tp);
          U.append(nextCell, [
            el('span', { text: list.map(function (n) { return S.DOC_TYPES[n].name; }).join(', ') || '—' }),
            el('button', { class: 'btn sm', type: 'button', text: 'เลือก', onclick: function () { pickNext(tp, setting, drawNext); } })
          ]);
        }
        drawNext();
        var tr = el('tr', { class: S.typeEnabled(tp) ? '' : 'row-off' }, [
          el('td', { class: 'c' }, on),
          el('td', null, [name, el('div', { class: 'help', text: S.DOC_GROUPS[g].name })]),
          el('td', null, [prefix, warn]),
          el('td', { text: vatText(def.vat) }),
          el('td', { text: stockText(def.stock) }),
          el('td', null, nextCell),
          el('td', null, el('button', { class: 'btn sm', type: 'button', text: 'หน้ากระดาษ', onclick: function () { global.Paper.editType(tp); } }))
        ]);
        return tr;
      });
    });

    return U.card('ประเภทเอกสารในระบบ', [
      el('p', { class: 'help', style: 'margin:0 0 10px', text: 'ปิดเอกสารที่ไม่ได้ใช้ให้หายจากปุ่ม "สร้างเอกสารใหม่" (เอกสารเก่ายังอยู่ครบ) · ตั้งชื่อเรียกเองได้ · ผลต่อภาษีและสต๊อกเป็นกฎบัญชี จึงแก้ไม่ได้' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'grid-table doc-types' }, [
        el('thead', null, el('tr', null, ['ใช้งาน', 'ชื่อเรียกในระบบ', 'อักษรนำหน้าเลขที่', 'ผลต่อภาษี', 'ผลต่อสต๊อก', 'สร้างต่อเป็น', 'รูปแบบ'].map(function (h) { return el('th', { text: h }); }))),
        el('tbody', null, [].concat.apply([], rows))
      ])),
      el('div', { class: 'btn-row', style: 'margin-top:10px' }, el('button', {
        class: 'btn sm', type: 'button', text: 'คืนค่าเริ่มต้นทั้งหมด',
        onclick: function () {
          U.confirmBox({ title: 'คืนค่าประเภทเอกสารทั้งหมด?', message: 'ชื่อเรียก การเปิด/ปิด และเอกสารต่อเนื่องจะกลับเป็นค่าเริ่มต้น (อักษรนำหน้าเลขที่ไม่เปลี่ยน)', confirmLabel: 'คืนค่า' },
            function () { settings.docTypes = {}; S.applyTypeSettings(); S.save(); refresh(); });
        }
      }))
    ]);
  }

  function pickNext(tp, setting, done) {
    var def = S.DOC_TYPES[tp];
    var current = S.nextFor(tp);
    var candidates = Object.keys(S.DOC_TYPES).filter(function (o) {
      return o !== tp && S.DOC_TYPES[o].party === def.party && S.typeEnabled(o);
    });
    var ov = U.overlay({ title: 'สร้างต่อจาก' + def.name, subtitle: 'เลือกเอกสารที่ออกต่อได้ ปุ่มจะขึ้นในหน้าเอกสารใบนี้', centred: true });
    var boxes = candidates.map(function (o) {
      var cb = el('input', { type: 'checkbox', checked: current.indexOf(o) >= 0, value: o });
      return { o: o, cb: cb, row: el('label', { class: 'check' }, [cb, S.DOC_TYPES[o].name]) };
    });
    ov.body.appendChild(boxes.length
      ? el('div', { class: 'check-grid', style: 'margin-top:0' }, boxes.map(function (b) { return b.row; }))
      : el('p', { class: 'help', text: 'ไม่มีเอกสารที่ออกต่อได้' }));
    U.append(ov.foot, [
      el('button', { class: 'btn ghost', type: 'button', text: 'ใช้ค่าเริ่มต้น', onclick: function () {
        delete setting(tp).next; S.save(); ov.close(); done();
      } }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', { class: 'btn primary', type: 'button', text: 'บันทึก', onclick: function () {
        setting(tp).next = boxes.filter(function (b) { return b.cb.checked; }).map(function (b) { return b.o; });
        S.save(); ov.close(); done();
      } })
    ]);
  }

  function restoreFlow(refresh) {
    var ov = U.overlay({ title: 'กู้คืนข้อมูล', subtitle: 'เลือกไฟล์ .json ที่สำรองไว้ หรือวางข้อความลงในช่อง', centred: true });
    var file = el('input', { type: 'file', accept: '.json,application/json' });
    var area = el('textarea', { class: 'code-out', placeholder: 'วางข้อความ JSON ที่นี่', spellcheck: 'false' });

    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { area.value = String(reader.result || ''); U.toast('อ่านไฟล์ ' + f.name + ' แล้ว — กดกู้คืนเพื่อยืนยัน'); };
      reader.onerror = function () { U.toast('อ่านไฟล์ไม่สำเร็จ', true); };
      reader.readAsText(f);
    });

    ov.body.appendChild(U.field('ไฟล์สำรอง', file));
    ov.body.appendChild(area);
    U.append(ov.foot, [
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn', type: 'button', text: 'ยกเลิก', onclick: ov.close }),
      el('button', {
        class: 'btn primary', type: 'button', text: 'กู้คืนข้อมูล',
        onclick: function () {
          var parsed;
          try { parsed = JSON.parse(area.value); }
          catch (e) { U.toast('ข้อความไม่ใช่ JSON ที่ถูกต้อง', true); return; }
          try { S.replace(parsed); }
          catch (e) { U.toast(e.message, true); return; }
          global.Documents.applyStock();
          ov.close(); U.toast('กู้คืนข้อมูลแล้ว'); global.App.repaint();
        }
      })
    ]);
  }

  global.Masters = {
    renderContacts: renderContacts,
    renderItems: renderItems,
    renderCostCenters: renderCostCenters,
    renderSettings: renderSettings,
    KINDS: KINDS
  };
})(window);
