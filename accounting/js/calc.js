/* calc.js — money, VAT, withholding tax, Thai dates and document numbering.
   Pure functions only: no DOM, no storage. */
(function (global) {
  'use strict';

  var S = global.Store;

  /* ------------------------------------------------------------------ money */
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  function money(n, dp) {
    var d = dp === undefined ? 2 : dp;
    var v = Number(n) || 0;
    return v.toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function qty(n) {
    var v = Number(n) || 0;
    return v.toLocaleString('th-TH', { maximumFractionDigits: 3 });
  }

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var n = parseFloat(String(v === null || v === undefined ? '' : v).replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  }

  /* -------------------------------------------------------------------- VAT
     A line price is either VAT-exclusive or VAT-inclusive (the price mode the
     document was raised with). vatType is '7' | '0' | 'exempt'. */
  function totals(doc, vatRate) {
    var rate = vatRate === undefined ? 7 : num(vatRate);
    var inclusive = doc && doc.priceMode === 'inclusive';
    var out = { gross: 0, discount: 0, base: 0, base7: 0, base0: 0, baseExempt: 0, vat: 0, total: 0 };
    var lines = (doc && doc.lines) || [];

    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var gross = round2(num(ln.qty) * num(ln.unitPrice));
      var disc = round2(num(ln.discount));
      var amount = round2(gross - disc);
      var vt = ln.vatType || '7';
      var netBase = amount;
      if (inclusive && vt === '7') netBase = round2(amount * 100 / (100 + rate));

      out.gross = round2(out.gross + gross);
      out.discount = round2(out.discount + disc);
      out.base = round2(out.base + netBase);
      if (vt === '7') { out.base7 = round2(out.base7 + netBase); }
      else if (vt === '0') { out.base0 = round2(out.base0 + netBase); }
      else { out.baseExempt = round2(out.baseExempt + netBase); }
    }

    out.vat = round2(out.base7 * rate / 100);
    out.total = round2(out.base + out.vat);
    return out;
  }

  /* --------------------------------------------------------- withholding tax
     Withheld on the VAT-exclusive base, never on the VAT itself. */
  function whtAmount(doc, vatRate) {
    if (!doc || !doc.wht || !doc.wht.applied) return 0;
    var t = totals(doc, vatRate);
    return round2(t.base * num(doc.wht.rate) / 100);
  }

  function netPayable(doc, vatRate) {
    return round2(totals(doc, vatRate).total - whtAmount(doc, vatRate));
  }

  function whtType(id) {
    for (var i = 0; i < S.WHT_TYPES.length; i++) if (S.WHT_TYPES[i].id === id) return S.WHT_TYPES[i];
    return null;
  }

  /* ภ.ง.ด.3 for an individual payee, ภ.ง.ด.53 for a juristic person. */
  function whtForm(contact) {
    return contact && contact.entity === 'person' ? 'pnd3' : 'pnd53';
  }

  function whtFormName(form) {
    return form === 'pnd3' ? 'ภ.ง.ด.3' : 'ภ.ง.ด.53';
  }

  /* ------------------------------------------------------------- baht in words */
  var TH_DIGIT = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  var TH_PLACE = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];

  function intToThai(n) {
    n = Math.floor(Math.abs(n));
    if (n === 0) return TH_DIGIT[0];
    if (n > 999999) {
      var high = Math.floor(n / 1000000);
      var low = n % 1000000;
      return intToThai(high) + 'ล้าน' + (low ? intToThai(low) : '');
    }
    var s = String(n);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var d = Number(s.charAt(i));
      var place = s.length - i - 1;
      if (d === 0) continue;
      if (place === 1 && d === 1) { out += 'สิบ'; continue; }
      if (place === 1 && d === 2) { out += 'ยี่สิบ'; continue; }
      if (place === 0 && d === 1 && s.length > 1) { out += 'เอ็ด'; continue; }
      out += TH_DIGIT[d] + TH_PLACE[place];
    }
    return out;
  }

  function bahtText(amount) {
    var v = round2(amount);
    var sign = v < 0 ? 'ลบ' : '';
    v = Math.abs(v);
    var baht = Math.floor(v);
    var satang = Math.round((v - baht) * 100);
    if (satang === 100) { baht += 1; satang = 0; }
    if (baht === 0 && satang === 0) return 'ศูนย์บาทถ้วน';
    var words = sign;
    if (baht > 0) words += intToThai(baht) + 'บาท';
    if (satang > 0) {
      if (baht === 0) words += 'ศูนย์บาท';
      words += intToThai(satang) + 'สตางค์';
    } else {
      words += 'ถ้วน';
    }
    return words;
  }

  /* ------------------------------------------------------------------ dates */
  var TH_MONTH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
                  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var TH_MONTH_ABBR = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
                       'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  function parts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  }

  /* Thai documents are dated in the Buddhist era (CE + 543). */
  function thaiDate(iso) {
    var p = parts(iso);
    if (!p) return '—';
    return p.d + ' ' + TH_MONTH[p.m - 1] + ' ' + (p.y + 543);
  }

  function thaiDateShort(iso) {
    var p = parts(iso);
    if (!p) return '—';
    return p.d + ' ' + TH_MONTH_ABBR[p.m - 1] + ' ' + String(p.y + 543).slice(2);
  }

  function monthKey(iso) { return String(iso || '').slice(0, 7); }

  function monthLabel(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!m) return key || '';
    return TH_MONTH_ABBR[Number(m[2]) - 1] + ' ' + String(Number(m[1]) + 543).slice(2);
  }

  function monthLabelFull(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!m) return key || '';
    return TH_MONTH[Number(m[2]) - 1] + ' ' + (Number(m[1]) + 543);
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function addDays(iso, days) {
    var p = parts(iso);
    if (!p) return iso;
    var d = new Date(Date.UTC(p.y, p.m - 1, p.d));
    d.setUTCDate(d.getUTCDate() + Number(days || 0));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  function daysBetween(fromIso, toIso) {
    var a = parts(fromIso), b = parts(toIso);
    if (!a || !b) return 0;
    var ms = Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d);
    return Math.round(ms / 86400000);
  }

  function shiftMonth(key, delta) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!m) return key;
    var y = Number(m[1]), mo = Number(m[2]) - 1 + Number(delta);
    y += Math.floor(mo / 12);
    mo = ((mo % 12) + 12) % 12;
    return y + '-' + pad(mo + 1);
  }

  /* An input tax invoice may be claimed for six months after its tax month. */
  function claimDeadline(iso) {
    return shiftMonth(monthKey(iso), 6);
  }

  /* ----------------------------------------------------------- receivable age */
  var AGING_BUCKETS = ['ยังไม่ครบกำหนด', '1–30 วัน', '31–60 วัน', '61–90 วัน', 'เกิน 90 วัน'];

  function agingBucket(dueIso, asOfIso) {
    var over = daysBetween(dueIso, asOfIso || today());
    if (over <= 0) return AGING_BUCKETS[0];
    if (over <= 30) return AGING_BUCKETS[1];
    if (over <= 60) return AGING_BUCKETS[2];
    if (over <= 90) return AGING_BUCKETS[3];
    return AGING_BUCKETS[4];
  }

  /* --------------------------------------------------------- doc numbering
     PREFIX + YYMM + '-' + four-digit sequence, continuing from whatever the
     register already holds so imported data keeps its own run. */
  /* Thai 13-digit taxpayer ID: weighted sum of the first 12 digits (13..2),
     check digit = (11 - sum mod 11) mod 10. */
  function taxIdValid(id) {
    var d = String(id || '').replace(/[^0-9]/g, '');
    if (d.length !== 13) return false;
    var sum = 0;
    for (var i = 0; i < 12; i++) sum += Number(d.charAt(i)) * (13 - i);
    return (11 - sum % 11) % 10 === Number(d.charAt(12));
  }

  /* Document numbering, per type, from settings.numbering[type]:
       prefix  — defaults to DOC_TYPES prefix
       date    — YYMM (พ.ศ. 2 หลัก + เดือน, default) | YYYYMM (พ.ศ.) | CYYYYMM (ค.ศ.) | YY (พ.ศ.) | none
       sep     — text between the date part and the running number (default '-')
       digits  — running-number width, 3..6 (default 4)
     The running number restarts whenever the prefix+date head changes, so a
     monthly format restarts every month. */
  var DOCNO_DATES = ['YYMM', 'YYYYMM', 'CYYYYMM', 'YY', 'none'];

  function docNoFormat(type) {
    var def = S.DOC_TYPES[type] || { prefix: '' };
    var st = (S.get() && S.get().settings) || {};
    var f = (st.numbering && st.numbering[type]) || {};
    var prefix = f.prefix === undefined || f.prefix === null || String(f.prefix).trim() === '' ? def.prefix : String(f.prefix).trim();
    var date = DOCNO_DATES.indexOf(f.date) >= 0 ? f.date : 'YYMM';
    var digits = Math.min(6, Math.max(3, Math.round(Number(f.digits) || 4)));
    var sep = f.sep === undefined || f.sep === null ? '-' : String(f.sep);
    return { prefix: prefix, date: date, digits: digits, sep: sep };
  }

  function docNoHead(fmt, dateIso) {
    var p = parts(dateIso) || parts(today());
    var be = p.y + 543;
    var stamp = fmt.date === 'YYYYMM' ? be + pad(p.m)
      : fmt.date === 'CYYYYMM' ? p.y + pad(p.m)
      : fmt.date === 'YY' ? String(be).slice(-2)
      : fmt.date === 'none' ? ''
      : String(be).slice(-2) + pad(p.m);
    return fmt.prefix + stamp + (stamp ? fmt.sep : '');
  }

  function padSeq(n, width) {
    var s = String(n);
    while (s.length < width) s = '0' + s;
    return s;
  }

  function nextDocNo(type, dateIso, fmtOverride) {
    if (!S.DOC_TYPES[type]) return '';
    var fmt = fmtOverride || docNoFormat(type);
    var head = docNoHead(fmt, dateIso);
    var max = 0;
    var docs = (S.get() && S.get().docs) || [];
    for (var i = 0; i < docs.length; i++) {
      var no = String(docs[i].docNo || '');
      if (no.indexOf(head) !== 0) continue;
      var rest = no.slice(head.length);
      if (!/^\d+$/.test(rest)) continue;
      var n = Number(rest);
      if (n > max) max = n;
    }
    return head + padSeq(max + 1, fmt.digits);
  }

  /* ------------------------------------------------------------ doc queries */
  function docDirection(type) {
    var def = S.DOC_TYPES[type];
    if (!def) return 'none';
    if (def.group === 'sale') return def.vat === 'output-neg' ? 'sale-neg' : 'sale';
    if (def.group === 'purchase' || def.group === 'expense') return 'spend';
    return 'none';
  }

  /* Recognised revenue and cost: only documents that book a value, never a
     quotation, a PO or a billing note (which would double-count). */
  function isRevenue(doc) {
    var def = S.DOC_TYPES[doc.type];
    return !!def && def.group === 'sale' && (def.vat === 'output' || def.vat === 'output-neg') && doc.status !== 'void';
  }

  function isCost(doc) {
    var def = S.DOC_TYPES[doc.type];
    if (!def || doc.status === 'void') return false;
    return def.group === 'expense' ? doc.type !== 'PAY' : def.group === 'purchase' && doc.type === 'GRN';
  }

  function signedTotal(doc, vatRate) {
    var t = totals(doc, vatRate).total;
    return doc.type === 'CRN' ? -t : t;
  }

  function signedBase(doc, vatRate) {
    var b = totals(doc, vatRate).base;
    return doc.type === 'CRN' ? -b : b;
  }

  function signedVat(doc, vatRate) {
    var v = totals(doc, vatRate).vat;
    return doc.type === 'CRN' ? -v : v;
  }

  /* Outstanding: booked but not yet settled. */
  function isOutstanding(doc) {
    if (doc.status === 'void' || doc.status === 'draft' || doc.status === 'settled' || doc.status === 'done') return false;
    var def = S.DOC_TYPES[doc.type];
    if (!def) return false;
    if (def.group === 'sale') return def.vat === 'output' || def.vat === 'output-neg';
    return def.group === 'purchase' ? doc.type === 'GRN' : def.group === 'expense';
  }

  function stockEffect(doc) {
    var def = S.DOC_TYPES[doc.type];
    if (!def || !def.stock || doc.status === 'void' || doc.status === 'draft') return 0;
    return def.stock;
  }

  global.Calc = {
    round2: round2, money: money, qty: qty, num: num,
    totals: totals, whtAmount: whtAmount, netPayable: netPayable,
    whtType: whtType, whtForm: whtForm, whtFormName: whtFormName,
    bahtText: bahtText,
    thaiDate: thaiDate, thaiDateShort: thaiDateShort, today: today,
    monthKey: monthKey, monthLabel: monthLabel, monthLabelFull: monthLabelFull,
    addDays: addDays, daysBetween: daysBetween, shiftMonth: shiftMonth,
    claimDeadline: claimDeadline,
    taxIdValid: taxIdValid,
    AGING_BUCKETS: AGING_BUCKETS, agingBucket: agingBucket,
    nextDocNo: nextDocNo, docNoFormat: docNoFormat, DOCNO_DATES: DOCNO_DATES, docDirection: docDirection,
    isRevenue: isRevenue, isCost: isCost, isOutstanding: isOutstanding,
    signedTotal: signedTotal, signedBase: signedBase, signedVat: signedVat,
    stockEffect: stockEffect,
    TH_MONTH: TH_MONTH
  };
})(window);
