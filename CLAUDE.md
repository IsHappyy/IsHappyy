# CLAUDE.md

คำแนะนำสำหรับ Claude Code (claude.ai/code) เมื่อทำงานกับ repo นี้

## ภาพรวม

Repo นี้เก็บโปรแกรมใช้งานภายในโรงงานสองตัว ที่แยกกันเด็ดขาด ไม่แชร์โค้ดหรือข้อมูลกัน

| โฟลเดอร์ | คืออะไร | รันอย่างไร |
|---|---|---|
| ราก repo (`server.mjs`, `public/`, `data/`, `jigs/` …) | **บอร์ดงาน Jig/Fixture** — เซิร์ฟเวอร์ Node ในวงแลนโรงงาน | `node server.mjs` |
| `accounting/` | **ทะเบียนเอกสารบัญชีโรงงาน** — หน้าเว็บล้วน ไม่มีเซิร์ฟเวอร์ | เปิด `accounting/index.html` ในเบราว์เซอร์ |

ไม่มี `package.json` ทั้ง repo — ไม่มี npm install ไม่มี build step ไม่มีชุดทดสอบอัตโนมัติ

## 1. บอร์ดงาน Jig (ราก repo)

เซิร์ฟเวอร์ไฟล์เดียว `server.mjs` ใช้เฉพาะของที่มากับ Node 24 (`node:http`, `node:sqlite`,
`node:crypto`) จึงรันได้โดยไม่ต้องติดตั้ง dependency

```bash
node server.mjs                 # เปิดเซิร์ฟเวอร์ พอร์ต 8080 (หรือตาม $PORT)
node server.mjs import <โฟลเดอร์> # นำเข้าเอกสารจาก jigs/ parts/ orders/ logs/
node server.mjs user <ชื่อ> <role> [ชื่อแสดง]  # สร้าง/รีเซ็ตผู้ใช้ รหัสใหม่เขียนลง data/
node server.mjs backup          # สำรองฐานข้อมูลทันที
```

- **ข้อมูล**: SQLite ที่ `data/jigboard.db` (WAL) ตาราง `docs` เก็บเอกสารเป็น JSON
  ต่อ `(col, id)` พร้อมเลข `version`; ทุกการเขียนถูกบันทึกประวัติไว้ตรวจย้อนหลังได้
- **คอลเลกชัน**: `jigs` `parts` `orders` `logs` — ไฟล์ JSON ต้นฉบับอยู่ในโฟลเดอร์ชื่อเดียวกัน
  ที่รากและนำเข้าได้ด้วยคำสั่ง `import`
- **สิทธิ์**: `viewer` < `contributor` < `editor` < `admin` (เรียงลำดับใน `ROLES`)
- **หน้าเว็บ**: `public/index.html` (ไฟล์เดียวขนาดใหญ่) + `public/app.css`
  + `public/vendor/` (ฟอนต์, pdf.js, xlsx) — โหลดแบบ classic script ไม่มี bundler
- **สคริปต์ Windows**: `start-server.bat`, `backup-now.bat`, `ตั้งค่า-firewall.bat`,
  `รีเซ็ตรหัส-admin.bat` — วิธีติดตั้งบน Windows อยู่ใน `README.md`
- `data/` มีรหัสผ่าน admin และสำเนาสำรอง **ห้าม commit ไฟล์ใน `data/`**

## 2. ทะเบียนเอกสารบัญชีโรงงาน (`accounting/`)

แอปหน้าเดียวสำหรับออกและติดตามเอกสารบัญชี–ภาษีของโรงงาน (ใบเสนอราคา → ใบส่งของ/ใบกำกับภาษี
→ ใบเสร็จ, ใบสั่งซื้อ → ใบรับสินค้า → ใบสำคัญจ่าย, ภ.พ.30, หัก ณ ที่จ่าย ภ.ง.ด.3/53, รายงาน)

เปิดใช้งานได้ทันทีด้วยการดับเบิลคลิก `accounting/index.html` — ทำงานผ่าน `file://` ได้
จึงใช้ **classic script เท่านั้น ห้ามใช้ ES module** (`import`/`export` จะพังบน `file://`)

### ลำดับการโหลด (สำคัญ — แก้ `index.html` ต้องรักษาลำดับนี้)

```
store.js → calc.js → ui.js → paper.js → documents.js → masters.js → tax.js → reports.js → app.js
```

แต่ละไฟล์ประกาศ global namespace ตัวเดียว: `Store` `Calc` `UI` `Paper` `Documents` `Masters`
`Tax` `Reports` `App` และอ้างถึงกันผ่าน global เหล่านั้น ไม่มี bundler ไม่มี transpiler
โค้ดเป็น ES5-compatible (`var`, `function`) ทั้งหมด

### สถาปัตยกรรม

- **`store.js`** — schema + ข้อมูลตัวอย่าง + persistence
  - `Store.DOC_TYPES` คือหัวใจของระบบ: เอกสาร 15 ชนิด แต่ละชนิดระบุ `prefix`, `group`
    (sale/purchase/expense/production), `vat` (`output`/`output-neg`/`input`/`none`),
    `stock` (−1/0/+1), `next[]` (เอกสารต่อเนื่องที่ออกต่อได้) และ `party`
    **เพิ่มชนิดเอกสารใหม่ = เพิ่มรายการใน `DOC_TYPES` เท่านั้น** ส่วนอื่นอ่านค่าจากตารางนี้
  - **ที่เก็บข้อมูลมีสองแบบ** หลัง API เดียวกัน (`get`/`save`/`upsert`/`remove` แบบ synchronous):
    - เปิดผ่าน claude.ai (มี `window.claude.use`) → **ที่เก็บกลาง** (artifact `db`) ทุกเครื่องที่ใช้บัญชีเดียวกัน
      เห็นข้อมูลชุดเดียวกัน แต่ละแถวเป็นเอกสาร db หนึ่งตัว (`docs/<id>`, `contacts/<id>`, `items/<id>`,
      `costCenters/<id>`, `accounts/<id>`, `vatFilings/<id>`) ส่วน `org`/`settings`/`counters` อยู่ที่
      `config/org`, `config/settings`, `config/meta`
    - `save()` ไม่เขียนทั้งก้อน แต่เทียบทุกแถวกับสิ่งที่ db ยืนยันล่าสุด (`synced`) แล้วเขียนเฉพาะที่ต่าง
      (หน่วง 400 ms) จึงแก้ state ตรง ๆ แล้วเรียก `S.save()` ได้เหมือนเดิม ฟิลด์ที่คำนวณได้
      (`items.stockQty`) ไม่ถูกเก็บ — ถ้าเพิ่มฟิลด์คำนวณใหม่ให้ตัดออกใน `stored()`
    - อีกเครื่องแก้ข้อมูล → `Store.on('change')` → `app.js` วาดหน้าใหม่ (รอถ้ามีฟอร์มเปิดหรือกำลังพิมพ์)
    - db ว่าง → หน้าเริ่มใช้งานให้เลือก "ข้อมูลว่าง + ชื่อบริษัทจริง" (`Store.blank`) หรือ "ข้อมูลทดลอง" (`seed`)
      ห้ามเขียนข้อมูลตั้งต้นเองตอนโหลด
    - เปิดจากไฟล์ (`file://`) → `localStorage` คีย์ **`fadr.v1`** เหมือนเดิม (ธีมเก็บแยกที่ `fadr.theme`)
      ถ้า localStorage ใช้ไม่ได้ จะ fallback เป็น in-memory โดยไม่ error
  - `settings.docTypes[type]` = สิ่งที่ผู้ใช้ปรับต่อชนิดเอกสารในหน้าตั้งค่า: `name` (ชื่อเรียก),
    `hidden` (ปิดจากปุ่มสร้างใหม่/เอกสารต่อเนื่อง), `next` (เอกสารต่อเนื่อง) — `applyTypeSettings()`
    เขียนชื่อใหม่ทับ `DOC_TYPES[t].name` ทุกครั้งที่ settings เปลี่ยน; ผล VAT/สต็อกแก้ไม่ได้
    ใช้ `S.nextFor()` และ `S.typeEnabled()` แทนการอ่าน `def.next` ตรง ๆ
  - ค่าตั้งต้น (`defaultSettings`): `taxPoint: 'payment'` (ภาษีขายเกิดตอนรับเงิน — ตัดใบส่งของ/ใบกำกับ
    ออกจากเอกสารต่อเนื่องของใบเสนอราคา ผ่าน `Store.nextFor()`), `creditDays: 30`
  - artifact หลัก slug `4c036956-9642-43e9-8dc7-89994bdf27d2` ประกาศ capability `db`
    (rules: read/write = `interact`) และ `downloads` (บันทึก PDF/PNG)
  - `config/branding` = รูปแบบเอกสาร (`state.branding`: สี ฟอนต์ ข้อมูลชำระเงิน ข้อความท้าย
    `templates[type]`), รูปภาพอยู่แยกเอกสารละรูปที่ `config/logo` `config/stamp` `config/signature`
    (`state.images`, data URL PNG ≤ ~240 KB)
- **`calc.js`** — ฟังก์ชันล้วน ไม่แตะ DOM: `totals()` (VAT รวมใน/แยกนอก), `whtAmount()`
  (คิดจากฐานก่อน VAT เสมอ), `bahtText()`, วันที่ พ.ศ. (`thaiDate`), `claimDeadline()`
  (สิทธิ์ภาษีซื้อ 6 เดือน), `nextDocNo()` (เลขที่ตาม `settings.numbering[type]` ผ่าน
  `docNoFormat()` — ค่าปริยาย prefix ของชนิดเอกสาร + ปีเดือน พ.ศ. + `-` + ลำดับ 4 หลัก
  ลำดับเริ่มใหม่เมื่อส่วนหน้าเปลี่ยน), `taxIdValid()`
  ทุกกฎทางบัญชีอยู่ที่นี่ หน้าจออื่นห้ามคำนวณเอง
- **`ui.js`** — primitive สร้าง DOM (`el`, `table`, `overlay`, `toast`, `exportPanel`,
  กราฟ SVG) ไม่มี framework
- **`paper.js`** — หน้ากระดาษ A4 ที่ส่งลูกค้า (`Paper.sheet`), แม่แบบต่อชนิดเอกสาร
  (`TYPE_DEFAULTS` + สิ่งที่ผู้ใช้แก้ใน `branding.templates`), หน้า "ตั้งค่าเอกสาร" และการบันทึก
  PDF/PNG (html2canvas + jsPDF โหลดจาก cdnjs ตอนกดเท่านั้น) — html2canvas อ่าน `color-mix()`
  ไม่ได้ ห้ามใช้ใน CSS ของ `.a4` (คำนวณสีใน JS แทน เช่น `tint()`)
- **`documents.js` / `masters.js` / `tax.js` / `reports.js`** — หนึ่งไฟล์ต่อกลุ่มหน้าจอ
  แต่ละไฟล์เปิดเมธอด `render…(host, refresh)` ให้ `app.js` เรียก
- **`app.js`** — รายการเมนู (`VIEWS`), หน้าภาพรวม, router ตาม `location.hash`
- **`docs/flowaccount-study.html`** — บทเรียนฟังก์ชัน FlowAccount ที่ใช้เป็นแบบอ้างอิงของแอปนี้
  มีตารางเทียบว่าแอปขาดอะไร และลำดับความสำคัญของสิ่งที่ควรเพิ่ม — อ่านก่อนเพิ่มฟีเจอร์ใหม่

### ข้อตกลงที่ต่างจากค่าปริยายของ framework

- ไม่ใช้ `alert`/`confirm`/`window.print`/การสั่งดาวน์โหลดจากสคริปต์ — หน้านี้ถูก publish
  เป็น artifact ด้วย ซึ่ง sandbox ปิดสิ่งเหล่านี้ไว้ ให้ใช้ `UI.overlay`, `UI.confirmBox`
  และ `UI.exportPanel` (กดคัดลอก CSV/JSON) แทน ยกเว้นใน `paper.js`: บันทึกไฟล์ผ่าน capability
  `downloads` บน claude.ai และใช้ลิงก์ดาวน์โหลด/`window.print` เฉพาะตอนเปิดจากไฟล์
- ข้อความบน UI เป็นภาษาไทยทั้งหมด วันที่แสดงเป็น พ.ศ.
- ธีมสว่าง/มืด: token ทั้งหมดประกาศใน `:root` ของ `css/app.css` แล้ว override ใน
  `@media (prefers-color-scheme: dark)` และ `:root[data-theme="dark"]`
- สต็อกไม่เก็บเป็นยอดคงเหลือ แต่คำนวณใหม่ทุกครั้งจาก `openingQty` + ผลของเอกสารทุกใบ
  (`Documents.applyStock()`)

### ตรวจงานก่อนส่ง

```bash
for f in accounting/js/*.js; do node --check "$f"; done
```

ไม่มีชุดทดสอบในโปรเจกต์ — ถ้าแก้ `calc.js` ให้เขียนสคริปต์ assert ชั่วคราวใน scratchpad
แล้วรันด้วย `node` ก่อน
