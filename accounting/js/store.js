/* store.js — schema, seed data and persistence for the factory document register.
   All state lives in one plain object. On claude.ai it is mirrored to the
   artifact's shared database so both machines work on the same books; opened
   from a file it falls back to localStorage (or memory if that throws). */
(function (global) {
  'use strict';

  var STORE_KEY = 'fadr.v1';

  /* ---------------------------------------------------------------- doc types
     Mirrors the Thai document chain: quotation -> delivery/tax invoice ->
     receipt on the sales side, PO -> goods receipt on the purchase side, plus
     the factory-floor documents (material issue, finished-goods receipt, scrap).
       vat:   output | input | output-neg | none   (which VAT report it feeds)
       stock: -1 | 0 | +1                          (effect on inventory)
       next:  which documents can be raised from it
  */
  var DOC_TYPES = {
    QUO: { prefix: 'QO', name: 'ใบเสนอราคา',                        group: 'sale',       vat: 'none',       stock: 0,  next: ['DLV', 'BIL', 'TAX'], party: 'customer' },
    DLV: { prefix: 'IV', name: 'ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี',   group: 'sale',       vat: 'output',     stock: -1, next: ['REC'],               party: 'customer' },
    BIL: { prefix: 'BL', name: 'ใบวางบิล/ใบแจ้งหนี้',                 group: 'sale',       vat: 'none',       stock: 0,  next: ['TAX'],               party: 'customer' },
    TAX: { prefix: 'TX', name: 'ใบกำกับภาษี/ใบเสร็จรับเงิน',          group: 'sale',       vat: 'output',     stock: -1, next: [],                    party: 'customer' },
    REC: { prefix: 'RE', name: 'ใบเสร็จรับเงิน',                     group: 'sale',       vat: 'none',       stock: 0,  next: [],                    party: 'customer' },
    CSH: { prefix: 'CS', name: 'ขายเงินสด',                         group: 'sale',       vat: 'output',     stock: -1, next: [],                    party: 'customer' },
    CRN: { prefix: 'CN', name: 'ใบลดหนี้',                          group: 'sale',       vat: 'output-neg', stock: 1,  next: [],                    party: 'customer' },
    PO:  { prefix: 'PO', name: 'ใบสั่งซื้อ',                         group: 'purchase',   vat: 'none',       stock: 0,  next: ['GRN'],               party: 'vendor' },
    GRN: { prefix: 'GR', name: 'ใบรับสินค้า/วัตถุดิบ',                group: 'purchase',   vat: 'input',      stock: 1,  next: [],                    party: 'vendor' },
    EXP: { prefix: 'EX', name: 'เอกสารค่าใช้จ่าย',                   group: 'expense',    vat: 'input',      stock: 0,  next: [],                    party: 'vendor' },
    AST: { prefix: 'AS', name: 'ซื้อสินทรัพย์/เครื่องจักร',            group: 'expense',    vat: 'input',      stock: 0,  next: [],                    party: 'vendor' },
    PAY: { prefix: 'PV', name: 'ใบสำคัญจ่าย/ชำระหนี้',                group: 'expense',    vat: 'none',       stock: 0,  next: [],                    party: 'vendor' },
    MRQ: { prefix: 'MR', name: 'ใบเบิกวัตถุดิบเข้าผลิต',              group: 'production', vat: 'none',       stock: -1, next: ['FGR'],               party: 'none' },
    FGR: { prefix: 'FG', name: 'ใบรับสินค้าสำเร็จรูป',                group: 'production', vat: 'none',       stock: 1,  next: [],                    party: 'none' },
    SCR: { prefix: 'SC', name: 'ใบบันทึกของเสีย/เศษซาก',             group: 'production', vat: 'none',       stock: -1, next: [],                    party: 'none' }
  };

  var DOC_GROUPS = {
    sale:       { name: 'เอกสารขาย',       types: ['QUO', 'DLV', 'BIL', 'TAX', 'REC', 'CSH', 'CRN'] },
    purchase:   { name: 'เอกสารซื้อ',       types: ['PO', 'GRN'] },
    expense:    { name: 'ค่าใช้จ่าย',        types: ['EXP', 'AST', 'PAY'] },
    production: { name: 'เอกสารฝ่ายผลิต',   types: ['MRQ', 'FGR', 'SCR'] }
  };

  var STATUSES = {
    draft:    { name: 'ร่าง',           tone: 'neutral' },
    awaiting: { name: 'รออนุมัติ',       tone: 'warning' },
    approved: { name: 'อนุมัติแล้ว',      tone: 'info' },
    settled:  { name: 'ชำระแล้ว',        tone: 'good' },
    done:     { name: 'ดำเนินการแล้ว',   tone: 'info' },
    void:     { name: 'ยกเลิก',          tone: 'critical' }
  };

  /* A sales document is "received", a purchase document is "paid". */
  function statusLabel(status, group) {
    if (status === 'settled') return group === 'sale' ? 'รับเงินแล้ว' : 'จ่ายแล้ว';
    return (STATUSES[status] || { name: status }).name;
  }

  var PAY_METHODS = {
    cash:    'เงินสด',
    petty:   'เงินสดย่อย',
    transfer:'เงินโอน',
    cheque:  'เช็ค',
    card:    'บัตรเครดิต',
    other:   'ช่องทางอื่น'
  };

  /* Withholding-tax income types and their statutory rates. */
  var WHT_TYPES = [
    { id: 'service',      name: 'ค่าจ้างทำของ / ค่าบริการ', rate: 3 },
    { id: 'transport',    name: 'ค่าขนส่ง',                 rate: 1 },
    { id: 'ads',          name: 'ค่าโฆษณา',                 rate: 2 },
    { id: 'rent',         name: 'ค่าเช่า',                   rate: 5 },
    { id: 'professional', name: 'ค่าวิชาชีพอิสระ',           rate: 3 },
    { id: 'commission',   name: 'ค่านายหน้า / คอมมิชชั่น',   rate: 3 },
    { id: 'interest',     name: 'ดอกเบี้ย',                  rate: 1 },
    { id: 'prize',        name: 'รางวัล / ส่วนลดส่งเสริมการขาย', rate: 5 }
  ];

  var EXPENSE_CATEGORIES = [
    'ค่าวัตถุดิบ',
    'ค่าไฟฟ้าโรงงาน',
    'ค่าน้ำประปา',
    'ค่าซ่อมบำรุงเครื่องจักร',
    'วัสดุสิ้นเปลืองโรงงาน',
    'ค่าจ้างเหมาแรงงาน',
    'ค่าขนส่งและโลจิสติกส์',
    'ค่าเช่าโรงงาน / คลัง',
    'เครื่องจักรและอุปกรณ์',
    'ค่าใช้จ่ายสำนักงาน',
    'อื่น ๆ'
  ];

  /* ------------------------------------------------------------------- seed */
  function seed() {
    var cc = [
      { id: 'cc1', code: 'LN-A', name: 'ไลน์ผลิต A — ฉีดพลาสติก' },
      { id: 'cc2', code: 'LN-B', name: 'ไลน์ผลิต B — ประกอบ' },
      { id: 'cc3', code: 'MNT',  name: 'ฝ่ายซ่อมบำรุง' },
      { id: 'cc4', code: 'WH',   name: 'คลังวัตถุดิบและสินค้า' },
      { id: 'cc5', code: 'OFF',  name: 'สำนักงานโรงงาน' }
    ];

    var items = [
      { id: 'it1', code: 'RM-PP01', name: 'เม็ดพลาสติก PP เกรดฉีด',        kind: 'raw',     unit: 'กก.',  category: 'วัตถุดิบ',      buyPrice: 42,    salePrice: 0,     stockQty: 12400 },
      { id: 'it2', code: 'RM-MB02', name: 'มาสเตอร์แบตช์สีน้ำเงิน',          kind: 'raw',     unit: 'กก.',  category: 'วัตถุดิบ',      buyPrice: 185,   salePrice: 0,     stockQty: 640 },
      { id: 'it3', code: 'RM-CT03', name: 'กล่องลูกฟูก 3 ชั้น 40x30x30',    kind: 'raw',     unit: 'ใบ',   category: 'บรรจุภัณฑ์',    buyPrice: 14.5,  salePrice: 0,     stockQty: 5800 },
      { id: 'it4', code: 'FG-TK20', name: 'ถังพลาสติก PP 20 ลิตร',         kind: 'stock',   unit: 'ใบ',   category: 'สินค้าสำเร็จรูป', buyPrice: 118,   salePrice: 189,   stockQty: 3250 },
      { id: 'it5', code: 'FG-CR45', name: 'ลังพลาสติกทึบ 45 ลิตร',          kind: 'stock',   unit: 'ใบ',   category: 'สินค้าสำเร็จรูป', buyPrice: 232,   salePrice: 365,   stockQty: 1180 },
      { id: 'it6', code: 'FG-PL01', name: 'พาเลทพลาสติก 110x110',           kind: 'stock',   unit: 'ใบ',   category: 'สินค้าสำเร็จรูป', buyPrice: 690,   salePrice: 1050,  stockQty: 420 },
      { id: 'it7', code: 'SV-MLD',  name: 'ค่าบริการขึ้นรูปแม่พิมพ์',         kind: 'service', unit: 'งาน',  category: 'งานบริการ',     buyPrice: 0,     salePrice: 48000, stockQty: 0 },
      { id: 'it8', code: 'SV-OEM',  name: 'ค่ารับจ้างผลิต (OEM) ต่อชิ้น',     kind: 'service', unit: 'ชิ้น', category: 'งานบริการ',     buyPrice: 0,     salePrice: 26,    stockQty: 0 },
      { id: 'it9', code: 'SC-REG',  name: 'เศษพลาสติกบดรีไซเคิล',           kind: 'stock',   unit: 'กก.',  category: 'เศษซาก',       buyPrice: 0,     salePrice: 11,    stockQty: 1950 }
    ];

    var contacts = [
      { id: 'ct1', role: 'customer', entity: 'juristic', name: 'บริษัท สยามแพ็คเกจจิ้ง จำกัด',       taxId: '0105540081234', branch: 'สำนักงานใหญ่', address: '88 ถนนพระราม 3 แขวงบางโพงพาง เขตยานนาวา กรุงเทพฯ', postcode: '10120', contact: 'คุณวราภรณ์', phone: '02-294-5510', email: 'purchase@siampack.co.th', creditDays: 30 },
      { id: 'ct2', role: 'customer', entity: 'juristic', name: 'บริษัท อีสเทิร์น ฟู้ดส์ อินดัสทรี จำกัด', taxId: '0205545002211', branch: 'สาขา 00001', address: '19/5 หมู่ 4 ต.มาบยางพร อ.ปลวกแดง จ.ระยอง',   postcode: '21140', contact: 'คุณธนกฤต', phone: '038-955-120', email: 'proc@easternfoods.co.th', creditDays: 45 },
      { id: 'ct3', role: 'customer', entity: 'person',   name: 'นายสมชาย ปัญญาวัฒน์ (ร้านค้าปลีก)',  taxId: '1103700456789', branch: '',           address: '245 ซอยอ่อนนุช 17 แขวงสวนหลวง กรุงเทพฯ',           postcode: '10250', contact: 'คุณสมชาย', phone: '081-234-5678', email: '', creditDays: 0 },
      { id: 'ct4', role: 'vendor',   entity: 'juristic', name: 'บริษัท ไทยโพลีเมอร์ เทรดดิ้ง จำกัด',   taxId: '0105536009876', branch: 'สำนักงานใหญ่', address: '320 ถนนบางนา-ตราด กม.19 อ.บางเสาธง จ.สมุทรปราการ', postcode: '10570', contact: 'คุณพิมพ์ใจ', phone: '02-315-7788', email: 'sales@thaipolymer.co.th', creditDays: 30 },
      { id: 'ct5', role: 'vendor',   entity: 'juristic', name: 'บริษัท เอ็น.พี. เอ็นจิเนียริ่ง เซอร์วิส จำกัด', taxId: '0115551003344', branch: 'สำนักงานใหญ่', address: '77/12 หมู่ 6 ต.บางปลา อ.บางพลี จ.สมุทรปราการ',  postcode: '10540', contact: 'คุณอนุชา', phone: '02-750-4412', email: 'service@npeng.co.th', creditDays: 15 },
      { id: 'ct6', role: 'vendor',   entity: 'person',   name: 'นางสาวกนกวรรณ ศรีสุข (รับเหมาแรงงาน)', taxId: '3102000112233', branch: '',           address: '12/3 ซอยเทพารักษ์ 25 อ.เมืองสมุทรปราการ',          postcode: '10270', contact: 'คุณกนกวรรณ', phone: '089-770-1122', email: '', creditDays: 0 },
      { id: 'ct7', role: 'vendor',   entity: 'juristic', name: 'การไฟฟ้าส่วนภูมิภาค',                 taxId: '0994000165676', branch: 'สาขาบางพลี',  address: '200 ถนนงามวงศ์วาน เขตจตุจักร กรุงเทพฯ',             postcode: '10900', contact: '', phone: '1129', email: '', creditDays: 0 },
      { id: 'ct8', role: 'vendor',   entity: 'juristic', name: 'บริษัท ทรานส์โลจิสติกส์ เอเชีย จำกัด',  taxId: '0125558007711', branch: 'สำนักงานใหญ่', address: '45 ถนนกิ่งแก้ว อ.บางพลี จ.สมุทรปราการ',             postcode: '10540', contact: 'คุณรัฐพล', phone: '02-186-3344', email: 'ops@translogistics.co.th', creditDays: 30 }
    ];

    var accounts = [
      { id: 'ac1', name: 'ธนาคารกสิกรไทย 043-8-11234-5', type: 'bank',  bank: 'ธนาคารกสิกรไทย',  number: '043-8-11234-5', branch: 'บางพลี' },
      { id: 'ac2', name: 'ธนาคารกรุงเทพ 215-0-55678-9',  type: 'bank',  bank: 'ธนาคารกรุงเทพ',   number: '215-0-55678-9', branch: 'เทพารักษ์' },
      { id: 'ac3', name: 'เงินสดย่อยโรงงาน',             type: 'petty', bank: '',                number: '',              branch: '' },
      { id: 'ac4', name: 'บัตรเครดิตบริษัท KTC •••• 4417', type: 'card', bank: 'KTC',             number: '4417',          branch: '' }
    ];

    return {
      version: 1,
      org: {
        name: 'บริษัท ไทยพรีซิชั่น โมลด์ดิ้ง จำกัด',
        nameEn: 'Thai Precision Moulding Co., Ltd.',
        taxId: '0115549002468',
        branch: 'สำนักงานใหญ่',
        address: '129 หมู่ 9 ซอยกิ่งแก้ว 25 ต.ราชาเทวะ อ.บางพลี จ.สมุทรปราการ',
        postcode: '10540',
        phone: '02-175-8800',
        email: 'account@tpmoulding.co.th',
        vatRegistered: true,
        businessType: 'ผลิตและจำหน่ายบรรจุภัณฑ์พลาสติก',
        fiscalYearEnd: '12-31'
      },
      settings: defaultSettings(),
      counters: {},
      branding: {},
      images: {},
      costCenters: cc,
      items: items,
      contacts: contacts,
      accounts: accounts,
      docs: seedDocs(),
      vatFilings: [
        { id: 'vf1', period: '2026-10', outputTax: 0, inputTax: 0, carried: 0, status: 'filed', filedDate: '2026-11-13', payMethod: 'transfer', accountId: 'ac1', docIds: [] }
      ]
    };
  }

  /* Twenty-six documents across the second half of 2026, so every screen opens
     on a realistic working month instead of an empty shell. */
  function seedDocs() {
    var d = [];
    function doc(o) { d.push(o); return o; }
    function L(itemId, name, qty, unit, price) {
      return { itemId: itemId || '', name: name, qty: qty, unit: unit, unitPrice: price, discount: 0, vatType: '7' };
    }

    /* --- sales ------------------------------------------------------------ */
    doc({ id: 'd01', type: 'DLV', docNo: 'IV2607-0014', date: '2026-07-21', dueDate: '2026-08-20', partyId: 'ct1', costCenterId: 'cc1', refNo: 'PO-SPK-6607', description: 'ถังพลาสติก PP 20 ลิตร ล็อตเดือนกรกฎาคม', status: 'settled', priceMode: 'exclusive',
      lines: [L('it4', 'ถังพลาสติก PP 20 ลิตร', 1800, 'ใบ', 189)], payment: { date: '2026-08-18', method: 'transfer', accountId: 'ac1' } });
    doc({ id: 'd02', type: 'TAX', docNo: 'TX2608-0021', date: '2026-08-14', dueDate: '2026-09-28', partyId: 'ct2', costCenterId: 'cc2', refNo: 'EF-PO-11204', description: 'ลังพลาสติกทึบ 45 ลิตร สำหรับสายการผลิตอาหาร', status: 'settled', priceMode: 'exclusive',
      lines: [L('it5', 'ลังพลาสติกทึบ 45 ลิตร', 620, 'ใบ', 365)], payment: { date: '2026-09-25', method: 'transfer', accountId: 'ac1' } });
    doc({ id: 'd03', type: 'DLV', docNo: 'IV2609-0026', date: '2026-09-09', dueDate: '2026-10-09', partyId: 'ct1', costCenterId: 'cc1', refNo: 'PO-SPK-6703', description: 'พาเลทพลาสติก 110x110 และถังพลาสติก', status: 'settled', priceMode: 'exclusive',
      lines: [L('it6', 'พาเลทพลาสติก 110x110', 180, 'ใบ', 1050), L('it4', 'ถังพลาสติก PP 20 ลิตร', 500, 'ใบ', 189)], payment: { date: '2026-10-07', method: 'transfer', accountId: 'ac2' } });
    doc({ id: 'd04', type: 'CSH', docNo: 'CS2609-0004', date: '2026-09-22', dueDate: '2026-09-22', partyId: 'ct3', costCenterId: 'cc4', refNo: '', description: 'ขายเศษพลาสติกบดหน้าโรงงาน', status: 'settled', priceMode: 'inclusive',
      lines: [L('it9', 'เศษพลาสติกบดรีไซเคิล', 1200, 'กก.', 11)], payment: { date: '2026-09-22', method: 'cash', accountId: 'ac3' } });
    doc({ id: 'd05', type: 'TAX', docNo: 'TX2610-0030', date: '2026-10-08', dueDate: '2026-11-22', partyId: 'ct2', costCenterId: 'cc2', refNo: 'EF-PO-11388', description: 'ลังพลาสติก 45 ลิตร งวดไตรมาส 4', status: 'settled', priceMode: 'exclusive',
      lines: [L('it5', 'ลังพลาสติกทึบ 45 ลิตร', 840, 'ใบ', 365)], payment: { date: '2026-11-20', method: 'transfer', accountId: 'ac1' } });
    doc({ id: 'd06', type: 'DLV', docNo: 'IV2610-0033', date: '2026-10-27', dueDate: '2026-11-26', partyId: 'ct1', costCenterId: 'cc1', refNo: 'PO-SPK-6811', description: 'ถังพลาสติก PP 20 ลิตร และลังพลาสติก', status: 'settled', priceMode: 'exclusive',
      lines: [L('it4', 'ถังพลาสติก PP 20 ลิตร', 2100, 'ใบ', 189), L('it5', 'ลังพลาสติกทึบ 45 ลิตร', 160, 'ใบ', 365)], payment: { date: '2026-11-24', method: 'transfer', accountId: 'ac1' } });
    doc({ id: 'd07', type: 'TAX', docNo: 'TX2611-0036', date: '2026-11-11', dueDate: '2026-12-26', partyId: 'ct2', costCenterId: 'cc2', refNo: 'EF-PO-11502', description: 'งานรับจ้างผลิต OEM ฝาถังรุ่น EF-2', status: 'approved', priceMode: 'exclusive',
      lines: [L('it8', 'ค่ารับจ้างผลิต (OEM) ฝาถังรุ่น EF-2', 32000, 'ชิ้น', 26)] });
    doc({ id: 'd08', type: 'DLV', docNo: 'IV2611-0038', date: '2026-11-24', dueDate: '2026-12-24', partyId: 'ct1', costCenterId: 'cc1', refNo: 'PO-SPK-6902', description: 'พาเลทพลาสติก 110x110 ล็อตพิเศษ', status: 'approved', priceMode: 'exclusive',
      lines: [L('it6', 'พาเลทพลาสติก 110x110', 240, 'ใบ', 1050)] });
    doc({ id: 'd09', type: 'QUO', docNo: 'QO2612-0009', date: '2026-12-02', dueDate: '2026-12-31', partyId: 'ct2', costCenterId: 'cc2', refNo: '', description: 'เสนอราคาแม่พิมพ์ฝาถังรุ่นใหม่ EF-3', status: 'awaiting', priceMode: 'exclusive',
      lines: [L('it7', 'ค่าบริการขึ้นรูปแม่พิมพ์ EF-3', 1, 'งาน', 48000)] });
    doc({ id: 'd10', type: 'DLV', docNo: 'IV2612-0041', date: '2026-12-05', dueDate: '2027-01-04', partyId: 'ct1', costCenterId: 'cc1', refNo: 'PO-SPK-6914', description: 'ถังพลาสติก PP 20 ลิตร ส่งงวดที่ 1/ธันวาคม', status: 'approved', priceMode: 'exclusive',
      lines: [L('it4', 'ถังพลาสติก PP 20 ลิตร', 1650, 'ใบ', 189)] });
    doc({ id: 'd11', type: 'CSH', docNo: 'CS2612-0007', date: '2026-12-09', dueDate: '2026-12-09', partyId: 'ct3', costCenterId: 'cc4', refNo: '', description: 'ขายเศษพลาสติกบดหน้าโรงงาน', status: 'settled', priceMode: 'inclusive',
      lines: [L('it9', 'เศษพลาสติกบดรีไซเคิล', 780, 'กก.', 11)], payment: { date: '2026-12-09', method: 'cash', accountId: 'ac3' } });
    doc({ id: 'd12', type: 'CRN', docNo: 'CN2612-0002', date: '2026-12-10', dueDate: '2026-12-10', partyId: 'ct1', costCenterId: 'cc1', refNo: 'IV2611-0038', description: 'ลดหนี้พาเลทชำรุดจากการขนส่ง 6 ใบ', status: 'approved', priceMode: 'exclusive',
      lines: [L('it6', 'พาเลทพลาสติก 110x110 (คืนสินค้าชำรุด)', 6, 'ใบ', 1050)] });

    /* --- purchases -------------------------------------------------------- */
    doc({ id: 'd13', type: 'PO',  docNo: 'PO2609-0018', date: '2026-09-15', dueDate: '2026-09-29', partyId: 'ct4', costCenterId: 'cc4', refNo: '', description: 'สั่งซื้อเม็ดพลาสติก PP ไตรมาส 4', status: 'done', priceMode: 'exclusive',
      lines: [L('it1', 'เม็ดพลาสติก PP เกรดฉีด', 8000, 'กก.', 42)] });
    doc({ id: 'd14', type: 'GRN', docNo: 'GR2609-0019', date: '2026-09-29', dueDate: '2026-10-29', partyId: 'ct4', costCenterId: 'cc4', refNo: 'PO2609-0018', description: 'รับเม็ดพลาสติก PP เข้าคลังวัตถุดิบ', status: 'settled', priceMode: 'exclusive', category: 'ค่าวัตถุดิบ',
      lines: [L('it1', 'เม็ดพลาสติก PP เกรดฉีด', 8000, 'กก.', 42)], payment: { date: '2026-10-28', method: 'transfer', accountId: 'ac1' },
      taxInvoice: { no: 'TPT-6909-0442', date: '2026-09-29', claim: 'received' } });
    doc({ id: 'd15', type: 'GRN', docNo: 'GR2610-0022', date: '2026-10-19', dueDate: '2026-11-18', partyId: 'ct4', costCenterId: 'cc4', refNo: '', description: 'รับมาสเตอร์แบตช์สีน้ำเงินและกล่องลูกฟูก', status: 'settled', priceMode: 'exclusive', category: 'ค่าวัตถุดิบ',
      lines: [L('it2', 'มาสเตอร์แบตช์สีน้ำเงิน', 400, 'กก.', 185), L('it3', 'กล่องลูกฟูก 3 ชั้น 40x30x30', 4000, 'ใบ', 14.5)], payment: { date: '2026-11-17', method: 'transfer', accountId: 'ac1' },
      taxInvoice: { no: 'TPT-6910-0518', date: '2026-10-19', claim: 'received' } });
    doc({ id: 'd16', type: 'PO',  docNo: 'PO2611-0024', date: '2026-11-18', dueDate: '2026-12-02', partyId: 'ct4', costCenterId: 'cc4', refNo: '', description: 'สั่งซื้อเม็ดพลาสติก PP รอบธันวาคม', status: 'done', priceMode: 'exclusive',
      lines: [L('it1', 'เม็ดพลาสติก PP เกรดฉีด', 9000, 'กก.', 42)] });
    doc({ id: 'd17', type: 'GRN', docNo: 'GR2612-0027', date: '2026-12-03', dueDate: '2027-01-02', partyId: 'ct4', costCenterId: 'cc4', refNo: 'PO2611-0024', description: 'รับเม็ดพลาสติก PP เข้าคลังวัตถุดิบ', status: 'approved', priceMode: 'exclusive', category: 'ค่าวัตถุดิบ',
      lines: [L('it1', 'เม็ดพลาสติก PP เกรดฉีด', 9000, 'กก.', 42)],
      taxInvoice: { no: 'TPT-6912-0603', date: '2026-12-03', claim: 'received' } });
    doc({ id: 'd18', type: 'GRN', docNo: 'GR2612-0029', date: '2026-12-08', dueDate: '2027-01-07', partyId: 'ct4', costCenterId: 'cc4', refNo: '', description: 'รับกล่องลูกฟูกสำหรับบรรจุถังพลาสติก', status: 'awaiting', priceMode: 'exclusive', category: 'ค่าวัตถุดิบ',
      lines: [L('it3', 'กล่องลูกฟูก 3 ชั้น 40x30x30', 3000, 'ใบ', 14.5)],
      taxInvoice: { no: '', date: '', claim: 'pending' } });

    /* --- expenses --------------------------------------------------------- */
    doc({ id: 'd19', type: 'EXP', docNo: 'EX2610-0031', date: '2026-10-05', dueDate: '2026-10-20', partyId: 'ct7', costCenterId: 'cc1', refNo: '', description: 'ค่าไฟฟ้าโรงงาน งวดเดือนกันยายน 2569', status: 'settled', priceMode: 'exclusive', category: 'ค่าไฟฟ้าโรงงาน',
      lines: [L('', 'ค่าไฟฟ้าโรงงาน งวด 09/2569', 1, 'งวด', 318500)], payment: { date: '2026-10-18', method: 'transfer', accountId: 'ac1' },
      taxInvoice: { no: 'PEA-6909-88321', date: '2026-10-05', claim: 'received' } });
    doc({ id: 'd20', type: 'EXP', docNo: 'EX2611-0034', date: '2026-11-04', dueDate: '2026-11-19', partyId: 'ct7', costCenterId: 'cc1', refNo: '', description: 'ค่าไฟฟ้าโรงงาน งวดเดือนตุลาคม 2569', status: 'settled', priceMode: 'exclusive', category: 'ค่าไฟฟ้าโรงงาน',
      lines: [L('', 'ค่าไฟฟ้าโรงงาน งวด 10/2569', 1, 'งวด', 342100)], payment: { date: '2026-11-18', method: 'transfer', accountId: 'ac1' },
      taxInvoice: { no: 'PEA-6910-91044', date: '2026-11-04', claim: 'received' } });
    doc({ id: 'd21', type: 'EXP', docNo: 'EX2611-0035', date: '2026-11-16', dueDate: '2026-12-01', partyId: 'ct5', costCenterId: 'cc3', refNo: 'NP-QT-6911', description: 'ค่าซ่อมบำรุงเครื่องฉีด 250 ตัน เปลี่ยนชุดฮีตเตอร์', status: 'settled', priceMode: 'exclusive', category: 'ค่าซ่อมบำรุงเครื่องจักร',
      lines: [L('', 'ค่าแรงและอุปกรณ์ซ่อมเครื่องฉีด 250 ตัน', 1, 'งาน', 86000)], payment: { date: '2026-11-28', method: 'transfer', accountId: 'ac1' },
      wht: { applied: true, typeId: 'service', rate: 3, form: 'pnd53', certNo: 'WH2611-0012' },
      taxInvoice: { no: 'NPE-6911-0233', date: '2026-11-16', claim: 'received' } });
    doc({ id: 'd22', type: 'EXP', docNo: 'EX2611-0037', date: '2026-11-28', dueDate: '2026-12-13', partyId: 'ct6', costCenterId: 'cc2', refNo: '', description: 'ค่าจ้างเหมาแรงงานประกอบ งวด 11/2569', status: 'settled', priceMode: 'exclusive', category: 'ค่าจ้างเหมาแรงงาน',
      lines: [L('', 'ค่าจ้างเหมาแรงงานประกอบ 11/2569', 1, 'งวด', 124000)], payment: { date: '2026-12-02', method: 'transfer', accountId: 'ac2' },
      wht: { applied: true, typeId: 'service', rate: 3, form: 'pnd3', certNo: 'WH2612-0013' } });
    doc({ id: 'd23', type: 'EXP', docNo: 'EX2612-0039', date: '2026-12-04', dueDate: '2026-12-19', partyId: 'ct8', costCenterId: 'cc4', refNo: '', description: 'ค่าขนส่งสินค้าไปลูกค้า งวดครึ่งเดือนแรก', status: 'approved', priceMode: 'exclusive', category: 'ค่าขนส่งและโลจิสติกส์',
      lines: [L('', 'ค่าขนส่งเที่ยวรถ 6 ล้อ 14 เที่ยว', 14, 'เที่ยว', 3200)],
      wht: { applied: true, typeId: 'transport', rate: 1, form: 'pnd53', certNo: '' },
      taxInvoice: { no: 'TLA-6912-1180', date: '2026-12-04', claim: 'received' } });
    doc({ id: 'd24', type: 'EXP', docNo: 'EX2612-0040', date: '2026-12-07', dueDate: '2026-12-22', partyId: 'ct7', costCenterId: 'cc1', refNo: '', description: 'ค่าไฟฟ้าโรงงาน งวดเดือนพฤศจิกายน 2569', status: 'awaiting', priceMode: 'exclusive', category: 'ค่าไฟฟ้าโรงงาน',
      lines: [L('', 'ค่าไฟฟ้าโรงงาน งวด 11/2569', 1, 'งวด', 356900)],
      taxInvoice: { no: '', date: '', claim: 'pending' } });
    doc({ id: 'd25', type: 'AST', docNo: 'AS2612-0003', date: '2026-12-06', dueDate: '2027-01-05', partyId: 'ct5', costCenterId: 'cc1', refNo: 'NP-QT-6912', description: 'ซื้อเครื่องบดพลาสติก 30 แรงม้า (1 เครื่อง)', status: 'approved', priceMode: 'exclusive', category: 'เครื่องจักรและอุปกรณ์',
      lines: [L('', 'เครื่องบดพลาสติก 30 HP รุ่น NP-G30', 1, 'เครื่อง', 285000)],
      asset: { code: 'MC-G30-01', location: 'ไลน์ผลิต A', usefulLife: 5 },
      taxInvoice: { no: 'NPE-6912-0287', date: '2026-12-06', claim: 'received' } });
    doc({ id: 'd26', type: 'PAY', docNo: 'PV2612-0011', date: '2026-12-08', dueDate: '2026-12-08', partyId: 'ct7', costCenterId: 'cc5', refNo: 'ภ.พ.30 งวด 11/2569', description: 'นำส่งภาษีมูลค่าเพิ่ม ภ.พ.30 งวดพฤศจิกายน 2569', status: 'settled', priceMode: 'exclusive', category: 'อื่น ๆ',
      lines: [{ itemId: '', name: 'ภาษีมูลค่าเพิ่มนำส่ง งวด 11/2569', qty: 1, unit: 'งวด', unitPrice: 41370, discount: 0, vatType: 'exempt' }],
      payment: { date: '2026-12-08', method: 'transfer', accountId: 'ac1' } });

    /* --- production floor -------------------------------------------------- */
    doc({ id: 'd27', type: 'MRQ', docNo: 'MR2612-0052', date: '2026-12-01', dueDate: '2026-12-01', partyId: '', costCenterId: 'cc1', refNo: 'WO-2612-014', description: 'เบิกวัตถุดิบเข้าไลน์ A ผลิตถังพลาสติก 20 ลิตร', status: 'approved', priceMode: 'exclusive',
      lines: [{ itemId: 'it1', name: 'เม็ดพลาสติก PP เกรดฉีด', qty: 3400, unit: 'กก.', unitPrice: 42, discount: 0, vatType: 'exempt' },
              { itemId: 'it2', name: 'มาสเตอร์แบตช์สีน้ำเงิน', qty: 68, unit: 'กก.', unitPrice: 185, discount: 0, vatType: 'exempt' }] });
    doc({ id: 'd28', type: 'FGR', docNo: 'FG2612-0049', date: '2026-12-04', dueDate: '2026-12-04', partyId: '', costCenterId: 'cc1', refNo: 'WO-2612-014', description: 'รับถังพลาสติก 20 ลิตร เข้าคลังสินค้าสำเร็จรูป', status: 'approved', priceMode: 'exclusive',
      lines: [{ itemId: 'it4', name: 'ถังพลาสติก PP 20 ลิตร', qty: 2850, unit: 'ใบ', unitPrice: 118, discount: 0, vatType: 'exempt' }] });
    doc({ id: 'd29', type: 'SCR', docNo: 'SC2612-0016', date: '2026-12-04', dueDate: '2026-12-04', partyId: '', costCenterId: 'cc1', refNo: 'WO-2612-014', description: 'บันทึกของเสียจากงานฉีด ล็อต WO-2612-014', status: 'approved', priceMode: 'exclusive',
      lines: [{ itemId: 'it1', name: 'เม็ดพลาสติก PP (ของเสียจากงานฉีด)', qty: 96, unit: 'กก.', unitPrice: 42, discount: 0, vatType: 'exempt' }] });
    doc({ id: 'd30', type: 'MRQ', docNo: 'MR2612-0054', date: '2026-12-09', dueDate: '2026-12-09', partyId: '', costCenterId: 'cc2', refNo: 'WO-2612-019', description: 'เบิกวัตถุดิบเข้าไลน์ B ผลิตลังพลาสติก 45 ลิตร', status: 'draft', priceMode: 'exclusive',
      lines: [{ itemId: 'it1', name: 'เม็ดพลาสติก PP เกรดฉีด', qty: 2600, unit: 'กก.', unitPrice: 42, discount: 0, vatType: 'exempt' }] });

    return d;
  }

  /* Settings every new book starts from. The factory works to customer
     drawings (hire of work), so output VAT arises when payment is received:
     quotation -> billing note -> tax invoice/receipt on payment. */
  function defaultSettings() {
    return { vatRate: 7, priceMode: 'exclusive', numberFormat: 'prefix-yymm-seq', taxPoint: 'payment', creditDays: 30 };
  }

  /* An empty book for real use: only the company header and two starter
     cost centres and one cash account, everything else is entered by hand. */
  function blank(org) {
    org = org || {};
    return {
      version: 1,
      org: {
        name: String(org.name || ''),
        nameEn: String(org.nameEn || ''),
        taxId: String(org.taxId || ''),
        branch: String(org.branch || 'สำนักงานใหญ่'),
        address: String(org.address || ''),
        postcode: String(org.postcode || ''),
        phone: String(org.phone || ''),
        email: String(org.email || ''),
        vatRegistered: org.vatRegistered !== false,
        businessType: String(org.businessType || 'รับจ้างผลิตชิ้นงานตามแบบ'),
        fiscalYearEnd: '12-31'
      },
      settings: defaultSettings(),
      counters: {},
      costCenters: [
        { id: 'cc1', code: 'PRD', name: 'ฝ่ายผลิต' },
        { id: 'cc2', code: 'OFF', name: 'สำนักงาน' }
      ],
      items: [],
      contacts: [],
      accounts: [
        { id: 'ac1', name: 'เงินสด', type: 'petty', bank: '', number: '', branch: '' }
      ],
      docs: [],
      vatFilings: [],
      branding: {},
      images: {}
    };
  }

  /* Which follow-on documents to offer. When output VAT arises on payment the
     combined delivery note/tax invoice is left out of the quotation's chain. */
  function nextFor(type) {
    var def = DOC_TYPES[type];
    var st = state && state.settings;
    var ov = typeSetting(type);
    var list;
    if (Array.isArray(ov.next)) {
      list = ov.next.filter(function (t) { return DOC_TYPES[t] && t !== type; });
    } else {
      list = (def && def.next) || [];
      if (type === 'QUO' && st && st.taxPoint === 'payment') {
        list = list.filter(function (t) { return t !== 'DLV'; });
      }
    }
    return list.filter(typeEnabled);
  }

  /* Per-type choices the person makes in Settings, in settings.docTypes[type]:
       name   — what the type is called on screen (blank = built-in name)
       hidden — leave it out of "create new" and follow-on buttons
       next   — follow-on types offered (absent = built-in chain)
     The VAT and stock effects are accounting rules and stay fixed. */
  var BASE_NAMES = {};
  Object.keys(DOC_TYPES).forEach(function (t) { BASE_NAMES[t] = DOC_TYPES[t].name; });

  function typeSetting(type) {
    var all = state && state.settings && state.settings.docTypes;
    return (all && all[type]) || {};
  }
  function typeEnabled(type) { return !!DOC_TYPES[type] && !typeSetting(type).hidden; }

  /* Screens read DOC_TYPES[t].name directly, so renames are written into it. */
  function applyTypeSettings() {
    Object.keys(DOC_TYPES).forEach(function (t) {
      var nm = String(typeSetting(t).name || '').trim();
      DOC_TYPES[t].name = nm || BASE_NAMES[t];
    });
  }

  /* ------------------------------------------------------------ persistence
     Two back ends behind one synchronous API (get/save/upsert/remove):
       local  — localStorage, used when the page is opened from a file
       shared — the artifact database on claude.ai, so every machine signed
                in to the same account sees one set of books.
     In shared mode every list row is its own database document
     (docs/<id>, contacts/<id> …) and the singletons live under config/.
     Screens keep mutating the in-memory state; save() works out which rows
     differ from what the database last confirmed and writes only those. */
  var COLLS = ['docs', 'contacts', 'items', 'costCenters', 'accounts', 'vatFilings'];
  /* Singletons, each its own database document under config/. Images get a
     document each so one large logo cannot push the others over a size cap. */
  function imageConf(name) {
    return {
      get: function () { return { data: String((state.images || {})[name] || '') }; },
      set: function (v) { if (!state.images) state.images = {}; state.images[name] = String(v.data || ''); }
    };
  }
  var CONFIG_DEF = {
    org:       { get: function () { return state.org || {}; }, set: function (v) { state.org = v; } },
    settings:  { get: function () { return state.settings || {}; }, set: function (v) { state.settings = Object.assign(defaultSettings(), v); applyTypeSettings(); } },
    meta:      { get: function () { return { version: 1, counters: state.counters || {} }; }, set: function (v) { state.counters = v.counters || {}; } },
    branding:  { get: function () { return state.branding || {}; }, set: function (v) { state.branding = v; } },
    logo:      imageConf('logo'),
    stamp:     imageConf('stamp'),
    signature: imageConf('signature')
  };
  var CONFIG = Object.keys(CONFIG_DEF);

  var state = null;
  var mode = 'local';          // local | shared
  var db = null;
  var synced = {};             // 'coll/id' -> stable JSON the database holds
  var loadedColl = {};         // which subscriptions have answered from the server
  var ready = false;
  var flushTimer = null, flushing = false, flushAgain = false, retryTimer = null;
  var status = 'local';        // local | connecting | synced | saving | error | offline
  var listeners = { status: [], change: [] };

  function emit(kind, arg) {
    listeners[kind].forEach(function (fn) { try { fn(arg); } catch (e) { /* listener errors stay local */ } });
  }
  function on(kind, fn) { listeners[kind].push(fn); }
  function setStatus(s) { if (s !== status) { status = s; emit('status', s); } }

  /* JSON with sorted keys, so two copies of the same row compare equal
     whatever order the database hands the fields back in. */
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    var keys = Object.keys(v).filter(function (k) { return v[k] !== undefined && typeof v[k] !== 'function'; }).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }

  /* What is stored for a row: derived fields stay out (stock on hand is
     recomputed from the documents every time). */
  function stored(coll, row) {
    var copy = JSON.parse(JSON.stringify(row));
    if (coll === 'items') {
      if (copy.openingQty === undefined) copy.openingQty = Number(copy.stockQty) || 0;
      delete copy.stockQty;
    }
    return copy;
  }

  function configValue(name) { return CONFIG_DEF[name].get(); }

  /* Everything the in-memory state says should be in the database. */
  function localImage() {
    var img = {};
    COLLS.forEach(function (c) {
      (state[c] || []).forEach(function (r) { if (r && r.id) img[c + '/' + r.id] = stable(stored(c, r)); });
    });
    CONFIG.forEach(function (n) { img['config/' + n] = stable(configValue(n)); });
    return img;
  }

  function writeLocal() {
    try { global.localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; }
    catch (e) { return false; }
  }

  function load() {
    if (mode === 'shared') return state;
    var raw = null;
    try { raw = global.localStorage.getItem(STORE_KEY); } catch (e) { raw = null; }
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1 && Array.isArray(parsed.docs)) {
          parsed.settings = Object.assign(defaultSettings(), parsed.settings || {});
          state = parsed; applyTypeSettings(); return state;
        }
      } catch (e) { /* corrupt payload — fall through to the seed */ }
    }
    state = seed();
    writeLocal();
    return state;
  }

  function save() {
    if (mode !== 'shared') return writeLocal();
    if (!ready) return false;        // never write before the database has answered
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 400);
    return true;
  }

  /* Push every row that differs from what the database last confirmed.
     Runs at most once at a time; edits made meanwhile trigger another pass. */
  function flush() {
    clearTimeout(flushTimer); flushTimer = null;
    if (mode !== 'shared' || !db || !ready) return;
    if (flushing) { flushAgain = true; return; }
    var img = localImage();
    var ops = [];
    Object.keys(img).forEach(function (k) { if (img[k] !== synced[k]) ops.push({ set: true, key: k, json: img[k] }); });
    Object.keys(synced).forEach(function (k) { if (!(k in img)) ops.push({ set: false, key: k }); });
    if (!ops.length) { if (status !== 'offline') setStatus('synced'); return; }

    flushing = true; flushAgain = false;
    setStatus('saving');
    var failed = 0, i = 0, running = 0;
    function next() {
      if (i >= ops.length) { if (!running) done(); return; }
      var op = ops[i++];
      running++;
      var ref = db.doc(op.key);
      var p = op.set ? ref.set(JSON.parse(op.json)) : ref.delete();
      Promise.resolve(p).then(function () {
        if (op.set) synced[op.key] = op.json; else delete synced[op.key];
      }, function () { failed++; }).then(function () { running--; next(); });
    }
    function done() {
      flushing = false;
      if (failed) {
        setStatus('error');
        clearTimeout(retryTimer);
        retryTimer = setTimeout(flush, 8000);
      } else if (flushAgain) flush();
      else setStatus('synced');
    }
    for (var n = 0; n < 4; n++) next();
  }

  /* Fold a database snapshot of one collection into the in-memory state.
     A row edited here and not yet written keeps the local copy (it is about
     to be written over the remote one). Returns true when anything changed. */
  function applyColl(coll, snap) {
    var fresh = !(snap.metadata && snap.metadata.fromCache);
    var incoming = {};
    snap.docs.forEach(function (d) {
      var row = JSON.parse(JSON.stringify(d.data() || {}));
      row.id = d.id;
      incoming[d.id] = row;
    });

    if (coll === 'config') {
      var changedCfg = false;
      CONFIG.forEach(function (n) {
        var key = 'config/' + n, row = incoming[n];
        if (!row) return;
        delete row.id;
        var json = stable(row);
        var dirty = synced[key] !== undefined && stable(configValue(n)) !== synced[key];
        if (!dirty && json !== stable(configValue(n))) {
          CONFIG_DEF[n].set(row);
          changedCfg = true;
        }
        synced[key] = json;
      });
      return changedCfg;
    }

    var list = state[coll] || (state[coll] = []);
    var out = [], seen = {}, changed = false;
    list.forEach(function (r) {
      var key = coll + '/' + r.id;
      var mine = stable(stored(coll, r));
      var dirty = mine !== synced[key];
      seen[r.id] = true;
      if (incoming[r.id]) {
        var json = stable(stored(coll, incoming[r.id]));
        if (!dirty && json !== mine) { out.push(incoming[r.id]); changed = true; }
        else out.push(r);
        synced[key] = json;
      } else if (fresh && synced[key] !== undefined && !dirty) {
        delete synced[key]; changed = true;          // deleted on another machine
      } else {
        out.push(r);
      }
    });
    Object.keys(incoming).forEach(function (id) {
      if (seen[id]) return;
      out.push(incoming[id]);
      synced[coll + '/' + id] = stable(stored(coll, incoming[id]));
      changed = true;
    });
    state[coll] = out;
    return changed;
  }

  /* Open the shared database. onReady(info) is called once every collection
     has answered from the server: info.empty says no book exists yet. */
  function connect(database, onReady) {
    mode = 'shared';
    db = database;
    state = blank();
    state.docs = []; state.costCenters = []; state.accounts = [];
    setStatus('connecting');
    var names = COLLS.concat(['config']);
    names.forEach(function (coll) {
      db.collection(coll).onSnapshot(function (snap) {
        var changed = applyColl(coll, snap);
        if (!(snap.metadata && snap.metadata.fromCache)) loadedColl[coll] = true;
        if (!ready) {
          if (names.every(function (n) { return loadedColl[n]; })) {
            ready = true;
            setStatus('synced');
            onReady({ empty: synced['config/org'] === undefined && !(state.docs || []).length });
          }
          return;
        }
        if (status === 'offline') setStatus('synced');
        if (changed) emit('change', coll);
      }, function () {
        setStatus('offline');
      });
    });
  }

  /* First-run choice in shared mode: an empty book or the practice data. */
  function start(next) {
    state = next;
    applyTypeSettings();
    if (mode === 'shared') { ready = true; flush(); }
    else writeLocal();
    return state;
  }

  function get() { return state || load(); }

  function reset() { return start(seed()); }
  function resetBlank() {
    var next = blank(state && state.org);
    if (state) { next.branding = state.branding || {}; next.images = state.images || {}; next.settings = Object.assign(defaultSettings(), state.settings || {}); }
    return start(next);
  }

  function replace(next) {
    if (!next || typeof next !== 'object' || !Array.isArray(next.docs)) throw new Error('ไฟล์ข้อมูลไม่ถูกต้อง: ไม่พบรายการเอกสาร');
    next.version = 1;
    next.settings = Object.assign(defaultSettings(), next.settings || {});
    COLLS.forEach(function (c) { if (!Array.isArray(next[c])) next[c] = []; });
    return start(next);
  }

  function uid(prefix) {
    return (prefix || 'id') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* --- row helpers ------------------------------------------------------- */
  function find(coll, id) {
    var list = get()[coll] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function upsert(coll, row) {
    var list = get()[coll];
    if (!list) { list = get()[coll] = []; }
    if (!row.id) row.id = uid(coll.slice(0, 2));
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === row.id) { list[i] = row; save(); return row; }
    }
    list.push(row);
    save();
    return row;
  }

  function remove(coll, id) {
    var list = get()[coll] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list.splice(i, 1); save(); return true; }
    }
    return false;
  }

  /* Try to get pending edits out before the tab goes away. */
  if (global.addEventListener) {
    global.addEventListener('pagehide', function () { if (flushTimer) flush(); });
    global.addEventListener('visibilitychange', function () {
      if (global.document && global.document.visibilityState === 'hidden' && flushTimer) flush();
    });
  }

  function partyName(id) {
    var c = find('contacts', id);
    return c ? c.name : '';
  }

  function costCenterName(id) {
    var c = find('costCenters', id);
    return c ? c.code + ' · ' + c.name : '';
  }

  global.Store = {
    KEY: STORE_KEY,
    DOC_TYPES: DOC_TYPES,
    DOC_GROUPS: DOC_GROUPS,
    STATUSES: STATUSES,
    PAY_METHODS: PAY_METHODS,
    WHT_TYPES: WHT_TYPES,
    EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    statusLabel: statusLabel,
    load: load, save: save, get: get, reset: reset, resetBlank: resetBlank, replace: replace,
    uid: uid, find: find, upsert: upsert, remove: remove,
    blank: blank, start: start, connect: connect, nextFor: nextFor,
    typeEnabled: typeEnabled, typeSetting: typeSetting, applyTypeSettings: applyTypeSettings,
    baseName: function (t) { return BASE_NAMES[t] || ''; },
    on: on, flush: flush,
    mode: function () { return mode; },
    status: function () { return status; },
    partyName: partyName, costCenterName: costCenterName
  };
})(window);
