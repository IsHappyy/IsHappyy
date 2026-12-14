/* paper.js — the printed face of a document: per-type templates, the A4
   sheet a customer receives, saving it as PDF/PNG, and the
   "ตั้งค่าเอกสาร" screen where all of that is edited.
   Template data lives in state.branding (config/branding in the shared
   store); logo, stamp and signature images in state.images. */
(function (global) {
  'use strict';

  var S = global.Store, C = global.Calc, U = global.UI;
  var el = U.el, clear = U.clear;

  var COLORS = [
    { v: '#1a5fb0', n: 'น้ำเงิน' },
    { v: '#0f766e', n: 'เขียวหัวเป็ด' },
    { v: '#b42318', n: 'แดง' },
    { v: '#8a5300', n: 'น้ำตาล' },
    { v: '#5b21b6', n: 'ม่วง' },
    { v: '#27272a', n: 'ดำ' }
  ];

  var FONTS = [
    { value: 'plex',    label: 'IBM Plex Sans Thai (ทันสมัย)', css: '"IBM Plex Sans Thai", "Noto Sans Thai", sans-serif' },
    { value: 'sarabun', label: 'Sarabun (แบบหนังสือราชการ)', css: '"Sarabun", "TH Sarabun New", "Noto Sans Thai", sans-serif' }
  ];

  /* What each document says about itself on paper. Anything not set here
     falls back to BASE; the person's own edits sit on top of both. */
  var BASE = {
    title: '', titleEn: '', note: '',
    signs: 'ผู้จัดทำ, ผู้ตรวจสอบ, ผู้อนุมัติ', partySign: '',
    showUnit: true, showDesc: true, showCostCenter: false,
    payInfo: false, copy: false, useSign: false
  };
  var TYPE_DEFAULTS = {
    QUO: { title: 'ใบเสนอราคา', titleEn: 'Quotation', note: 'ยืนราคา 30 วัน นับจากวันที่เสนอราคา',
           signs: 'ผู้เสนอราคา, ผู้อนุมัติ', partySign: 'ผู้สั่งซื้อ / ยืนยันราคา', useSign: true },
    DLV: { title: 'ใบส่งสินค้า / ใบแจ้งหนี้ / ใบกำกับภาษี', titleEn: 'Delivery Note / Invoice / Tax Invoice',
           signs: 'ผู้ส่งสินค้า, ผู้มีอำนาจลงนาม', partySign: 'ผู้รับสินค้า', payInfo: true, copy: true, useSign: true },
    BIL: { title: 'ใบวางบิล / ใบแจ้งหนี้', titleEn: 'Billing Note / Invoice',
           signs: 'ผู้วางบิล', partySign: 'ผู้รับวางบิล', payInfo: true, useSign: true },
    TAX: { title: 'ใบกำกับภาษี / ใบเสร็จรับเงิน', titleEn: 'Tax Invoice / Receipt',
           signs: 'ผู้รับเงิน, ผู้มีอำนาจลงนาม', partySign: '', copy: true, useSign: true },
    REC: { title: 'ใบเสร็จรับเงิน', titleEn: 'Receipt', signs: 'ผู้รับเงิน', partySign: 'ผู้จ่ายเงิน', copy: true, useSign: true },
    CSH: { title: 'บิลเงินสด / ใบกำกับภาษี', titleEn: 'Cash Sale / Tax Invoice', signs: 'ผู้รับเงิน', partySign: '', copy: true, useSign: true },
    CRN: { title: 'ใบลดหนี้', titleEn: 'Credit Note', signs: 'ผู้มีอำนาจลงนาม', partySign: 'ผู้รับใบลดหนี้', copy: true, useSign: true },
    PO:  { title: 'ใบสั่งซื้อ', titleEn: 'Purchase Order', signs: 'ผู้สั่งซื้อ, ผู้อนุมัติ', partySign: 'ผู้ขายยืนยันคำสั่งซื้อ', useSign: true },
    PAY: { title: 'ใบสำคัญจ่าย', titleEn: 'Payment Voucher', signs: 'ผู้จัดทำ, ผู้อนุมัติ', partySign: 'ผู้รับเงิน', showCostCenter: true }
  };

  function branding() {
    var st = S.get();
    if (!st.branding) st.branding = {};
    var b = st.branding;
    if (!b.templates) b.templates = {};
    return b;
  }
  function images() { return S.get().images || {}; }
  function color() { return branding().color || COLORS[0].v; }
  /* A pale wash of the header colour, mixed here because the PDF
     rasteriser cannot read CSS color-mix(). */
  function tint(hex, amount) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return '#eef3fa';
    var n = parseInt(m[1], 16), out = '#';
    [16, 8, 0].forEach(function (sh) {
      var c = (n >> sh) & 255;
      var v = Math.round(255 - (255 - c) * amount).toString(16);
      out += v.length < 2 ? '0' + v : v;
    });
    return out;
  }

  function fontCss() {
    var f = branding().font || 'plex';
    for (var i = 0; i < FONTS.length; i++) if (FONTS[i].value === f) return FONTS[i].css;
    return FONTS[0].css;
  }

  function defaultsFor(type) {
    var def = S.DOC_TYPES[type] || {};
    var out = {};
    Object.keys(BASE).forEach(function (k) { out[k] = BASE[k]; });
    out.title = def.name || '';
    out.showCostCenter = def.party !== 'customer' && type !== 'PO';
    var extra = TYPE_DEFAULTS[type] || {};
    Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }

  /* The template in force for a type: defaults with the saved edits on top. */
  function template(type) {
    var out = defaultsFor(type);
    var saved = branding().templates[type] || {};
    Object.keys(saved).forEach(function (k) { if (saved[k] !== undefined && saved[k] !== null) out[k] = saved[k]; });
    return out;
  }

  function splitList(text) {
    return String(text || '').split(/[,\n]/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 4);
  }

  function vatRate() { return C.num(S.get().settings.vatRate) || 7; }

  /* ------------------------------------------------------------- the sheet */
  /* One A4 page (794 × 1123 CSS px). opts.copyLabel: ต้นฉบับ / สำเนา / ''.
     opts.contact overrides the party (used for the settings preview). */
  function sheet(doc, opts) {
    opts = opts || {};
    var def = S.DOC_TYPES[doc.type];
    var tpl = opts.template || template(doc.type);
    var org = S.get().org || {};
    var br = branding();
    var img = images();
    var contact = opts.contact || S.find('contacts', doc.partyId);
    var t = C.totals(doc, vatRate());
    var wht = C.whtAmount(doc, vatRate());
    var lines = doc.lines || [];
    var hasDisc = lines.some(function (l) { return C.num(l.discount) > 0; });
    var partyLabel = def.party === 'vendor' ? 'ผู้จำหน่าย / Vendor' : def.party === 'customer' ? 'ลูกค้า / Customer' : 'หน่วยงาน / Department';

    function kv(k, v) { return v ? el('tr', null, [el('th', { text: k }), el('td', { text: v })]) : null; }

    var dueLabel = doc.type === 'QUO' ? 'ยืนราคาถึง / Valid until' : 'ครบกำหนด / Due date';
    var creditDays = doc.dueDate && doc.date ? C.daysBetween(doc.date, doc.dueDate) : 0;

    var cols = [
      { h: 'ลำดับ', e: 'No.', cls: 'c n' },
      { h: 'รายการ', e: 'Description', cls: 'd' },
      { h: 'จำนวน', e: 'Qty', cls: 'r q' },
      tpl.showUnit ? { h: 'หน่วย', e: 'Unit', cls: 'c u' } : null,
      { h: 'ราคา/หน่วย', e: 'Unit price', cls: 'r p' },
      hasDisc ? { h: 'ส่วนลด', e: 'Discount', cls: 'r p' } : null,
      { h: 'จำนวนเงิน', e: 'Amount', cls: 'r a' }
    ].filter(Boolean);

    var body = lines.map(function (l, i) {
      var amount = C.round2(C.num(l.qty) * C.num(l.unitPrice) - C.num(l.discount));
      return el('tr', null, [
        el('td', { class: 'c', text: String(i + 1) }),
        el('td', { text: l.name || '' }),
        el('td', { class: 'r', text: C.qty(l.qty) }),
        tpl.showUnit ? el('td', { class: 'c', text: l.unit || '' }) : null,
        el('td', { class: 'r', text: C.money(l.unitPrice) }),
        hasDisc ? el('td', { class: 'r', text: C.num(l.discount) ? C.money(l.discount) : '' }) : null,
        el('td', { class: 'r', text: C.money(amount) })
      ]);
    });

    function trow(label, value, cls) {
      return el('div', { class: 'a4-trow' + (cls ? ' ' + cls : '') }, [el('span', { text: label }), el('span', { text: value })]);
    }
    var showVat = org.vatRegistered || t.vat;
    var totalsRows = [
      trow('รวมเป็นเงิน', C.money(t.gross)),
      t.discount ? trow('หักส่วนลด', C.money(t.discount)) : null,
      showVat ? trow('มูลค่าก่อนภาษี', C.money(t.base)) : null,
      showVat && t.baseExempt ? trow('มูลค่ายกเว้นภาษี', C.money(t.baseExempt)) : null,
      showVat ? trow('ภาษีมูลค่าเพิ่ม ' + vatRate() + '%', C.money(t.vat)) : null,
      trow('จำนวนเงินรวมทั้งสิ้น', C.money(t.total), 'grand')
    ];
    if (wht) {
      totalsRows.push(trow('หักภาษี ณ ที่จ่าย ' + C.num(doc.wht.rate) + '%', C.money(wht)));
      totalsRows.push(trow('ยอดชำระสุทธิ', C.money(t.total - wht), 'grand'));
    }

    var ourSigns = splitList(tpl.signs);
    var useSign = tpl.useSign && (img.signature || img.stamp);
    var signBoxes = [];
    if (tpl.partySign) signBoxes.push(signBox(tpl.partySign, false));
    ourSigns.forEach(function (label, i) { signBoxes.push(signBox(label, useSign && i === 0)); });

    function signBox(label, withImages) {
      return el('div', { class: 'a4-sign' }, [
        el('div', { class: 'a4-sign-space' }, withImages ? [
          img.stamp ? el('img', { class: 'a4-stamp', src: img.stamp, alt: '' }) : null,
          img.signature ? el('img', { class: 'a4-signature', src: img.signature, alt: '' }) : null
        ] : null),
        el('div', { class: 'a4-sign-line' }),
        el('div', { class: 'a4-sign-label', text: label }),
        el('div', { class: 'a4-sign-date', text: withImages ? 'วันที่ ' + C.thaiDate(doc.date) : 'วันที่ ......../......../........' })
      ]);
    }

    var payText = tpl.payInfo && br.payInfo ? String(br.payInfo) : '';

    var page = el('div', { class: 'a4', style: '--doc:' + color() + ';font-family:' + fontCss() }, [
      el('div', { class: 'a4-head' }, [
        img.logo ? el('img', { class: 'a4-logo', src: img.logo, alt: '' }) : null,
        el('div', { class: 'a4-co' }, [
          el('div', { class: 'a4-coname', text: org.name || '' }),
          org.nameEn ? el('div', { class: 'a4-coen', text: org.nameEn }) : null,
          el('div', { text: [org.address, org.postcode].filter(Boolean).join(' ') }),
          org.taxId ? el('div', { text: 'เลขประจำตัวผู้เสียภาษี ' + org.taxId + (org.branch ? ' (' + org.branch + ')' : '') }) : null,
          el('div', { text: [org.phone ? 'โทร. ' + org.phone : '', org.email || ''].filter(Boolean).join(' · ') })
        ]),
        el('div', { class: 'a4-title' }, [
          el('div', { class: 'a4-t1', text: tpl.title || def.name }),
          tpl.titleEn ? el('div', { class: 'a4-t2', text: tpl.titleEn }) : null,
          opts.copyLabel ? el('div', { class: 'a4-copy', text: opts.copyLabel }) : null
        ])
      ]),
      el('div', { class: 'a4-info' }, [
        el('div', { class: 'a4-box' }, [
          el('div', { class: 'a4-k', text: partyLabel }),
          el('div', { class: 'a4-party', text: contact ? contact.name : (S.costCenterName(doc.costCenterId) || '—') }),
          contact && (contact.address || contact.postcode) ? el('div', { text: [contact.address, contact.postcode].filter(Boolean).join(' ') }) : null,
          contact && contact.taxId ? el('div', { text: 'เลขประจำตัวผู้เสียภาษี ' + contact.taxId + (contact.branch ? ' (' + contact.branch + ')' : '') }) : null,
          contact && (contact.contact || contact.phone) ? el('div', { text: [contact.contact ? 'ผู้ติดต่อ ' + contact.contact : '', contact.phone ? 'โทร. ' + contact.phone : ''].filter(Boolean).join(' · ') }) : null
        ]),
        el('div', { class: 'a4-box a4-meta' }, el('table', null, el('tbody', null, [
          kv('เลขที่ / No.', doc.docNo),
          kv('วันที่ / Date', C.thaiDate(doc.date)),
          doc.dueDate && doc.dueDate !== doc.date ? kv(dueLabel, C.thaiDate(doc.dueDate)) : null,
          creditDays > 0 && doc.type !== 'QUO' ? kv('เครดิต / Credit', creditDays + ' วัน') : null,
          kv('อ้างอิง / Ref.', doc.refNo),
          tpl.showCostCenter ? kv('ศูนย์ต้นทุน', S.costCenterName(doc.costCenterId)) : null
        ])))
      ]),
      tpl.showDesc && doc.description ? el('div', { class: 'a4-desc' }, [el('strong', { text: 'รายละเอียด / ชื่องาน: ' }), doc.description]) : null,
      el('table', { class: 'a4-lines' }, [
        el('thead', null, el('tr', null, cols.map(function (c) {
          return el('th', { class: c.cls }, [c.h, el('small', { text: c.e })]);
        }))),
        el('tbody', null, body)
      ]),
      el('div', { class: 'a4-foot' }, [
        el('div', { class: 'a4-left' }, [
          el('div', { class: 'a4-words', style: 'background:' + tint(color(), 0.09), text: '(' + C.bahtText(t.total - wht) + ')' }),
          doc.note ? el('div', { class: 'a4-note' }, [el('strong', { text: 'หมายเหตุ' }), el('div', { text: doc.note })]) : null,
          payText ? el('div', { class: 'a4-note' }, [el('strong', { text: 'การชำระเงิน' }), el('div', { text: payText })]) : null
        ]),
        el('div', { class: 'a4-totals' }, totalsRows)
      ]),
      el('div', { class: 'a4-signs' }, signBoxes),
      br.footer ? el('div', { class: 'a4-footer', text: br.footer }) : null
    ]);
    return page;
  }

  /* The pages one document prints as: the original, plus a copy if the
     template asks for one. */
  function pageLabels(doc) {
    return template(doc.type).copy ? ['ต้นฉบับ / Original', 'สำเนา / Copy'] : [''];
  }

  /* Fit fixed-width A4 pages into whatever width the host has. */
  function fitted(pages) {
    var inner = el('div', { class: 'a4-scale' }, pages);
    var wrap = el('div', { class: 'a4-fit' }, inner);
    function fit() {
      var w = wrap.clientWidth;
      if (!w) return;
      var s = Math.min(1, w / 794);
      inner.style.transform = 'scale(' + s + ')';
      wrap.style.height = Math.ceil(inner.offsetHeight * s) + 'px';
    }
    if (global.ResizeObserver) { var ro = new global.ResizeObserver(fit); ro.observe(wrap); }
    setTimeout(fit, 0);
    wrap.refit = fit;
    return wrap;
  }

  /* ---------------------------------------------------------- PDF / PNG out */
  var LIBS = {
    h2c: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    pdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
  };
  var loading = {};
  function loadScript(src) {
    if (!loading[src]) {
      loading[src] = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = function () { delete loading[src]; reject(new Error('โหลดตัวสร้างไฟล์ไม่สำเร็จ ตรวจอินเทอร์เน็ต')); };
        document.head.appendChild(s);
      });
    }
    return loading[src];
  }

  /* Draw each page off-screen at its true size, then rasterise it. */
  function renderCanvases(doc, onlyFirst) {
    var labels = pageLabels(doc);
    if (onlyFirst) labels = labels.slice(0, 1);
    var stage = el('div', { class: 'a4-stage', 'aria-hidden': 'true' });
    document.body.appendChild(stage);
    var pages = labels.map(function (lb) { var p = sheet(doc, { copyLabel: lb }); stage.appendChild(p); return p; });
    var fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    return loadScript(LIBS.h2c).then(function () { return fontsReady; }).then(function () {
      var out = [];
      return pages.reduce(function (chain, p) {
        return chain.then(function () {
          return global.html2canvas(p, { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true })
            .then(function (cv) { out.push(cv); });
        });
      }, Promise.resolve()).then(function () { return out; });
    }).then(function (out) {
      stage.parentNode.removeChild(stage);
      return out;
    }, function (err) {
      if (stage.parentNode) stage.parentNode.removeChild(stage);
      throw err;
    });
  }

  function makePdf(doc) {
    return Promise.all([renderCanvases(doc, false), loadScript(LIBS.pdf)]).then(function (res) {
      var canvases = res[0];
      var JsPDF = global.jspdf && global.jspdf.jsPDF;
      if (!JsPDF) throw new Error('โหลดตัวสร้าง PDF ไม่สำเร็จ');
      var pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      var first = true;
      canvases.forEach(function (cv) {
        /* a page taller than A4 (many lines) is cut into A4 slices */
        var sliceH = Math.floor(cv.width * 297 / 210);
        /* ignore a sliver of a few pixels left over from rounding */
        for (var y = 0; y < cv.height - 16; y += sliceH) {
          var h = Math.min(sliceH, cv.height - y);
          var part = document.createElement('canvas');
          part.width = cv.width; part.height = h;
          var ctx = part.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, part.width, part.height);
          ctx.drawImage(cv, 0, y, cv.width, h, 0, 0, cv.width, h);
          if (!first) pdf.addPage();
          first = false;
          pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, h * 210 / cv.width);
        }
      });
      return pdf.output('blob');
    });
  }

  function makePng(doc) {
    return renderCanvases(doc, true).then(function (canvases) {
      return new Promise(function (resolve, reject) {
        canvases[0].toBlob(function (b) { if (b) resolve(b); else reject(new Error('สร้างรูปไม่สำเร็จ')); }, 'image/png');
      });
    });
  }

  function fileName(doc, ext) {
    var contact = S.find('contacts', doc.partyId);
    var name = (doc.docNo || 'เอกสาร') + (contact ? ' ' + contact.name : '');
    return name.replace(/[\\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) + '.' + ext;
  }

  /* On claude.ai the frame cannot download by itself; the downloads
     capability asks the viewer instead. Opened from a file, a plain link works. */
  function saveFile(name, blob) {
    if (global.claude && typeof global.claude.use === 'function') {
      return global.claude.use('downloads').then(function (d) {
        if (!d) throw { code: 'unavailable' };
        return d.save({ filename: name, data: blob });
      });
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 2000);
    return Promise.resolve({ status: 'saved' });
  }

  function saveError(err) {
    var code = err && err.code;
    if (code === 'declined') return 'ยกเลิกการบันทึกไฟล์';
    if (code === 'rate_limited') return 'มีหน้าต่างบันทึกไฟล์เปิดค้างอยู่ ลองใหม่อีกครั้ง';
    if (code === 'host_unavailable') return 'แอปนี้บันทึกไฟล์ไม่ได้ เปิดหน้านี้ในเบราว์เซอร์บนคอมพิวเตอร์แทน';
    if (code) return 'บันทึกไฟล์ไม่ได้ในหน้านี้';
    return (err && err.message) || 'สร้างไฟล์ไม่สำเร็จ';
  }

  function exportButton(label, primary, make, ext, doc) {
    var btn = el('button', { class: 'btn' + (primary ? ' primary' : ''), type: 'button', text: label });
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      btn.disabled = true;
      var old = btn.textContent;
      btn.textContent = 'กำลังสร้างไฟล์…';
      make(doc).then(function (blob) {
        btn.textContent = 'รอยืนยันการบันทึก…';
        return saveFile(fileName(doc, ext), blob);
      }).then(function (res) {
        if (!res || res.status !== 'delivered') U.toast('บันทึก ' + fileName(doc, ext) + ' แล้ว');
      }, function (err) {
        U.toast(saveError(err), !(err && err.code === 'declined'));
      }).then(function () { btn.disabled = false; btn.textContent = old; });
    });
    return btn;
  }

  /* Opened from a file the browser's own print dialog is available. */
  function canPrint() { return !(global.claude && typeof global.claude.use === 'function') && typeof global.print === 'function'; }

  function printDoc(doc) {
    var root = el('div', { id: 'print-root' }, pageLabels(doc).map(function (lb) { return sheet(doc, { copyLabel: lb }); }));
    document.body.appendChild(root);
    document.body.classList.add('printing');
    function done() {
      document.body.classList.remove('printing');
      if (root.parentNode) root.parentNode.removeChild(root);
      global.removeEventListener('afterprint', done);
    }
    global.addEventListener('afterprint', done);
    setTimeout(function () { try { global.print(); } catch (e) { done(); } }, 50);
  }

  /* ---------------------------------------------------------- preview modal */
  function openPreview(doc, extraButtons) {
    var def = S.DOC_TYPES[doc.type];
    var ov = U.overlay({ title: def.name + ' ' + doc.docNo, subtitle: 'หน้ากระดาษ A4 ตามที่ตั้งไว้ในหน้าตั้งค่าเอกสาร', centred: true });
    ov.panel.classList.add('wide');
    var view = fitted(pageLabels(doc).map(function (lb) { return sheet(doc, { copyLabel: lb }); }));
    ov.body.appendChild(view);
    U.append(ov.foot, [
      el('button', { class: 'btn ghost', type: 'button', text: 'ตั้งค่าเอกสาร', onclick: function () { ov.close(); global.App.go('doc-settings'); } }),
      el('div', { class: 'spacer' }),
      extraButtons || null,
      canPrint() ? el('button', { class: 'btn', type: 'button', text: 'พิมพ์', onclick: function () { printDoc(doc); } }) : null,
      exportButton('บันทึกเป็นรูป (ส่งไลน์)', false, makePng, 'png', doc),
      exportButton('บันทึก PDF', true, makePdf, 'pdf', doc)
    ]);
  }

  /* ------------------------------------------------------- image uploads */
  /* Shrink an uploaded picture to at most maxSide px and return a PNG data
     URL. Stamps and signatures are usually photographed on white paper, so
     near-white pixels can be made transparent. */
  function readImage(file, maxSide, clearWhite) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var im = new Image();
      im.onload = function () {
        URL.revokeObjectURL(url);
        var side = maxSide, data = '';
        for (var attempt = 0; attempt < 4; attempt++) {
          var s = Math.min(1, side / Math.max(im.naturalWidth, im.naturalHeight));
          var w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          var ctx = cv.getContext('2d');
          ctx.drawImage(im, 0, 0, w, h);
          if (clearWhite) {
            var px = ctx.getImageData(0, 0, w, h);
            var d = px.data;
            for (var i = 0; i < d.length; i += 4) {
              var lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              if (lum > 225) d[i + 3] = 0;
              else if (lum > 185) d[i + 3] = Math.round(d[i + 3] * (225 - lum) / 40);
            }
            ctx.putImageData(px, 0, 0);
          }
          data = cv.toDataURL('image/png');
          if (data.length < 240000) break;
          side = Math.round(side * 0.72);
        }
        resolve(data);
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดรูปนี้ไม่ได้ ใช้ไฟล์ JPG หรือ PNG')); };
      im.src = url;
    });
  }

  /* ------------------------------------------------------- settings screen */
  var settingsType = 'QUO';

  function sampleDoc(type) {
    var docs = (S.get().docs || []).filter(function (d) { return d.type === type; });
    docs.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    if (docs.length) return { doc: docs[0], sample: false };
    var today = C.today();
    var tpl = template(type);
    return {
      sample: true,
      contact: { name: 'บริษัท ลูกค้าตัวอย่าง จำกัด', address: '99/9 หมู่ 1 ต.บางปลา อ.บางพลี จ.สมุทรปราการ', postcode: '10540', taxId: '0105500000000', branch: 'สำนักงานใหญ่', contact: 'คุณสมชาย', phone: '02-000-0000' },
      doc: {
        type: type, docNo: C.nextDocNo(type, today), date: today, dueDate: C.addDays(today, 30),
        refNo: 'PR-0001', description: 'งานกลึงชิ้นส่วนตามแบบ DWG-1024 Rev.B', note: tpl.note || '',
        priceMode: 'exclusive', partyId: '', costCenterId: (S.get().costCenters[0] || {}).id || '',
        lines: [
          { name: 'ชิ้นงานกลึง SUS304 ตามแบบ DWG-1024', qty: 50, unit: 'ชิ้น', unitPrice: 185, discount: 0, vatType: '7' },
          { name: 'ค่าทำ Jig จับชิ้นงาน', qty: 1, unit: 'งาน', unitPrice: 3500, discount: 0, vatType: '7' },
          { name: 'ชุบแข็ง + พ่นทราย', qty: 50, unit: 'ชิ้น', unitPrice: 40, discount: 0, vatType: '7' }
        ]
      }
    };
  }

  function renderSettings(host) {
    clear(host);
    var br = branding();
    var settings = S.get().settings;
    if (!settings.numbering) settings.numbering = {};

    var previewSlot = el('div', { class: 'a4-preview-slot' });
    var previewNote = el('div', { class: 'help' });
    var timer = null;
    function drawPreview() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var s = sampleDoc(settingsType);
        previewNote.textContent = s.sample
          ? 'ตัวอย่างสมมติ — ยังไม่มี' + S.DOC_TYPES[settingsType].name + 'ในระบบ'
          : 'แสดงใบล่าสุด ' + s.doc.docNo;
        var lb = pageLabels(s.doc)[0];
        clear(previewSlot).appendChild(fitted([sheet(s.doc, { copyLabel: lb, contact: s.contact })]));
      }, 120);
    }
    function saveAll() { S.save(); drawPreview(); }

    /* --- type picker ----------------------------------------------------- */
    var typeOptions = [];
    Object.keys(S.DOC_GROUPS).forEach(function (g) {
      S.DOC_GROUPS[g].types.forEach(function (tp) {
        typeOptions.push({ value: tp, label: S.DOC_GROUPS[g].name + ' · ' + S.DOC_TYPES[tp].name });
      });
    });
    var elType = U.select(typeOptions, settingsType, { id: 'ds-type' });
    elType.addEventListener('change', function () { settingsType = elType.value; renderSettings(host); });

    /* --- shared header --------------------------------------------------- */
    function imageField(key, label, help, maxSide, clearWhite) {
      var img = images();
      var thumb = el('div', { class: 'img-thumb' + (img[key] ? '' : ' empty') },
        img[key] ? el('img', { src: img[key], alt: label }) : el('span', { text: 'ยังไม่มีรูป' }));
      var input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', id: 'ds-' + key });
      var white = clearWhite ? el('input', { type: 'checkbox', checked: true }) : null;
      input.addEventListener('change', function () {
        var f = input.files && input.files[0];
        if (!f) return;
        readImage(f, maxSide, white ? white.checked : false).then(function (data) {
          if (!S.get().images) S.get().images = {};
          S.get().images[key] = data;
          S.save();
          U.toast('ใส่' + label + 'แล้ว');
          renderSettings(host);
        }, function (e) { U.toast(e.message, true); });
      });
      var remove = img[key] ? el('button', { class: 'btn sm danger', type: 'button', text: 'ลบรูป', onclick: function () {
        S.get().images[key] = '';
        S.save();
        renderSettings(host);
      } }) : null;
      return el('div', { class: 'img-field' }, [
        thumb,
        el('div', { class: 'img-ctrl' }, [
          el('label', { for: 'ds-' + key, text: label, class: 'img-label' }),
          input,
          white ? el('label', { class: 'check' }, [white, 'ทำพื้นสีขาวให้โปร่งใส (ถ่ายบนกระดาษขาว)']) : null,
          el('div', { class: 'help', text: help }),
          remove
        ])
      ]);
    }

    var swatches = el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'สีหัวเอกสาร' }, COLORS.map(function (c) {
      return el('button', {
        type: 'button', class: 'swatch', role: 'radio', title: c.n, 'aria-label': c.n,
        'aria-checked': color() === c.v ? 'true' : 'false', style: 'background:' + c.v,
        onclick: function () {
          br.color = c.v;
          Array.prototype.forEach.call(swatches.children, function (b) { b.setAttribute('aria-checked', b === this ? 'true' : 'false'); }, this);
          saveAll();
        }
      });
    }));

    var elFont = U.select(FONTS, br.font || 'plex', { id: 'ds-font' });
    elFont.addEventListener('change', function () { br.font = elFont.value; saveAll(); });

    var elPay = el('textarea', { id: 'ds-pay', rows: '3', placeholder: 'เช่น โอนเข้าบัญชี ธนาคาร… สาขา… เลขที่… ชื่อบัญชี บริษัท … จำกัด' });
    elPay.value = br.payInfo || '';
    elPay.addEventListener('input', function () { br.payInfo = elPay.value; saveAll(); });

    var elFooter = el('input', { type: 'text', id: 'ds-footer', value: br.footer || '', placeholder: 'เช่น ขอบคุณที่ใช้บริการ' });
    elFooter.addEventListener('input', function () { br.footer = elFooter.value; saveAll(); });

    var headerCard = U.card('หัวกระดาษ (ใช้กับทุกเอกสาร)', [
      imageField('logo', 'โลโก้บริษัท', 'แนะนำไฟล์ PNG พื้นโปร่งใส ระบบย่อรูปให้เอง', 600, false),
      el('div', { class: 'form-grid', style: 'margin-top:12px' }, [
        el('div', { class: 'field grow' }, [el('label', { text: 'สีหัวเอกสาร' }), swatches]),
        U.field('ตัวอักษร', elFont)
      ]),
      el('div', { style: 'margin-top:12px' }, U.field('ข้อมูลการชำระเงิน', elPay, 'แสดงบนเอกสารที่เปิด "แสดงข้อมูลการชำระเงิน" ไว้')),
      el('div', { style: 'margin-top:12px' }, U.field('ข้อความท้ายกระดาษ', elFooter)),
      el('div', { class: 'help', style: 'margin-top:10px' }, [
        'ชื่อบริษัท ที่อยู่ และเลขผู้เสียภาษี แก้ได้ที่ ',
        el('a', { href: '#settings', text: 'หน้าตั้งค่า' })
      ])
    ]);

    var signCard = U.card('ตราประทับและลายเซ็น', [
      imageField('stamp', 'ตราประทับบริษัท', 'ถ่ายตราที่ประทับบนกระดาษขาว', 420, true),
      el('div', { style: 'height:12px' }),
      imageField('signature', 'ลายเซ็นผู้มีอำนาจลงนาม', 'เซ็นด้วยปากกาสีเข้มบนกระดาษขาว แล้วถ่ายรูป', 420, true),
      el('div', { class: 'help', style: 'margin-top:10px', text: 'ลายเซ็นและตราจะวางในช่องลงนามช่องแรกของฝั่งบริษัท เฉพาะเอกสารที่เปิด "ใส่ลายเซ็นและตราประทับ" ไว้' })
    ]);

    /* --- per-type template ----------------------------------------------- */
    var tp = settingsType;
    var def = S.DOC_TYPES[tp];
    var tpl = template(tp);
    function setTpl(key, value) {
      if (!br.templates[tp]) br.templates[tp] = {};
      br.templates[tp][key] = value;
      saveAll();
    }
    function textInput(key, attrs) {
      var input = el('input', Object.assign({ type: 'text', value: tpl[key] || '' }, attrs || {}));
      input.addEventListener('input', function () { setTpl(key, input.value); });
      return input;
    }
    function checkbox(key, label) {
      var cb = el('input', { type: 'checkbox', checked: !!tpl[key] });
      cb.addEventListener('change', function () { setTpl(key, cb.checked); });
      return el('label', { class: 'check' }, [cb, label]);
    }
    var elNote = el('textarea', { rows: '3', id: 'ds-note' });
    elNote.value = tpl.note || '';
    elNote.addEventListener('input', function () { setTpl('note', elNote.value); });

    var tplCard = U.card('รูปแบบ ' + def.name, [
      el('div', { class: 'form-grid' }, [
        U.field('ชื่อหัวเอกสาร (ไทย)', textInput('title', { id: 'ds-title' })),
        U.field('ชื่อหัวเอกสาร (อังกฤษ)', textInput('titleEn', { id: 'ds-title-en' }))
      ]),
      el('div', { style: 'margin-top:12px' }, U.field('หมายเหตุตั้งต้น', elNote, 'เติมให้อัตโนมัติเมื่อสร้างเอกสารใหม่ แก้ในแต่ละใบได้')),
      el('div', { class: 'check-grid' }, [
        checkbox('showUnit', 'แสดงคอลัมน์หน่วย'),
        checkbox('showDesc', 'แสดงรายละเอียด / ชื่องาน'),
        checkbox('showCostCenter', 'แสดงศูนย์ต้นทุน (ใช้ภายใน)'),
        checkbox('payInfo', 'แสดงข้อมูลการชำระเงิน'),
        checkbox('copy', 'ออกสำเนาด้วย (PDF 2 หน้า)'),
        checkbox('useSign', 'ใส่ลายเซ็นและตราประทับ')
      ]),
      el('div', { class: 'form-grid', style: 'margin-top:12px' }, [
        U.field('ช่องลงนามฝั่งบริษัท', textInput('signs', { id: 'ds-signs' }), 'คั่นด้วยจุลภาค สูงสุด 4 ช่อง'),
        U.field('ช่องลงนามฝั่ง' + (def.party === 'vendor' ? 'ผู้จำหน่าย' : 'ลูกค้า'), textInput('partySign', { id: 'ds-psign' }), 'เว้นว่าง = ไม่มีช่องนี้')
      ]),
      el('div', { class: 'btn-row', style: 'margin-top:12px' }, el('button', {
        class: 'btn sm', type: 'button', text: 'คืนค่าเริ่มต้นของเอกสารนี้',
        onclick: function () { delete br.templates[tp]; S.save(); renderSettings(host); }
      }))
    ]);

    /* --- numbering -------------------------------------------------------- */
    var fmt = C.docNoFormat(tp);
    function setNum(key, value) {
      var cur = settings.numbering[tp] || {};
      cur[key] = value;
      settings.numbering[tp] = cur;
      S.save();
      example.textContent = 'ใบถัดไปจะได้เลขที่ ' + C.nextDocNo(tp, C.today());
    }
    var elPrefix = el('input', { type: 'text', id: 'ds-prefix', value: fmt.prefix, maxlength: '8' });
    elPrefix.addEventListener('input', function () { setNum('prefix', elPrefix.value.replace(/\s+/g, '')); });
    var elDate = U.select([
      { value: 'YYMM', label: 'ปี พ.ศ. 2 หลัก + เดือน (6912)' },
      { value: 'YYYYMM', label: 'ปี พ.ศ. 4 หลัก + เดือน (256912)' },
      { value: 'CYYYYMM', label: 'ปี ค.ศ. + เดือน (202612)' },
      { value: 'YY', label: 'ปี พ.ศ. 2 หลัก (69)' },
      { value: 'none', label: 'ไม่ใส่วันที่' }
    ], fmt.date, { id: 'ds-date' });
    elDate.addEventListener('change', function () { setNum('date', elDate.value); });
    var elSep = U.select([{ value: '-', label: 'ขีด (-)' }, { value: '', label: 'ไม่คั่น' }, { value: '/', label: 'ทับ (/)' }], fmt.sep, { id: 'ds-sep' });
    elSep.addEventListener('change', function () { setNum('sep', elSep.value); });
    var elDigits = U.select([3, 4, 5, 6].map(function (n) { return { value: n, label: n + ' หลัก' }; }), fmt.digits, { id: 'ds-digits' });
    elDigits.addEventListener('change', function () { setNum('digits', Number(elDigits.value)); });
    var example = el('div', { class: 'docno-example', role: 'status', text: 'ใบถัดไปจะได้เลขที่ ' + C.nextDocNo(tp, C.today()) });

    var numCard = U.card('เลขที่' + def.name, [
      el('div', { class: 'form-grid' }, [
        U.field('อักษรนำหน้า', elPrefix),
        U.field('ส่วนวันที่', elDate),
        U.field('ตัวคั่น', elSep),
        U.field('ลำดับ', elDigits)
      ]),
      example,
      el('div', { class: 'help', text: 'เลขลำดับเริ่มใหม่ทุกครั้งที่ส่วนวันที่เปลี่ยน (เช่น ทุกเดือน) เปลี่ยนรูปแบบแล้วมีผลกับเอกสารใหม่เท่านั้น' })
    ]);

    host.appendChild(el('div', { class: 'ds-pick' }, [
      el('label', { for: 'ds-type', text: 'ตั้งค่าเอกสาร' }),
      elType
    ]));
    host.appendChild(el('div', { class: 'ds-layout' }, [
      el('div', { class: 'ds-form' }, [tplCard, numCard, headerCard, signCard]),
      el('div', { class: 'ds-preview' }, [
        el('div', { class: 'ds-preview-head' }, [el('strong', { text: 'ตัวอย่างหน้ากระดาษ' }), previewNote]),
        previewSlot
      ])
    ]));
    drawPreview();
  }

  function editType(type) {
    if (S.DOC_TYPES[type]) settingsType = type;
    global.App.go('doc-settings');
  }

  global.Paper = {
    editType: editType,
    template: template,
    sheet: sheet,
    openPreview: openPreview,
    renderSettings: renderSettings,
    makePdf: makePdf,
    makePng: makePng
  };
})(window);
