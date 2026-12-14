# Lucky Draw - Golden Night Edition (v3)

ระบบสุ่มจับรางวัล หน้าเว็บอยู่บน **GitHub Pages** และเก็บข้อมูลใน **Google Sheets**
โดยมี Apps Script ขนาดเล็กใน Sheet ทำหน้าที่เป็น JSON API (เว็บบน GitHub เขียนลง Sheet ตรง ๆ อย่างปลอดภัยไม่ได้ จึงต้องมีตัวกลางนี้)

```
เบราว์เซอร์ (GitHub Pages: docs/)  --fetch POST-->  Apps Script (apps-script/Code.gs)  -->  Google Sheets
```

## โครงสร้าง
- `docs/` หน้าเว็บ (เปิด GitHub Pages ที่โฟลเดอร์นี้)
  - `index.html` เมนูเข้าหน้าใช้งาน
  - `controller.html` พิธีกร (มือถือ), `admin.html` Admin, `display.html` จอโปรเจกเตอร์
  - `config.js` เก็บ API URL ของ Apps Script (แก้ที่เดียว ใช้ร่วมกันทุกเครื่อง)
- `apps-script/Code.gs` API + ตรรกะสุ่มและบันทึกลง Sheets

## ติดตั้ง

### 1) ฝั่ง Google Sheets / Apps Script
1. สร้าง Google Spreadsheet ใหม่ แล้วเปิด Extensions > Apps Script
2. วางเนื้อหา `apps-script/Code.gs` ลงใน `Code.gs`
3. เลือกฟังก์ชัน `setupSheets` แล้ว Run และอนุญาตสิทธิ์ ระบบจะสร้างชีตและ**สุ่ม PIN** แสดงใน Execution log
   (ดู/เปลี่ยนได้ที่ Project Settings > Script Properties: `ADMIN_PIN`, `CONTROLLER_PIN`)
4. Deploy > New deployment > Web app
   - Execute as: **Me**
   - Who has access: **Anyone** (จำเป็น เพราะเรียกจากหน้าเว็บบน github.io; การป้องกันอยู่ที่ PIN)
5. คัดลอก URL ที่ลงท้าย `/exec`

หลังแก้ `Code.gs` ต้อง Deploy > Manage deployments > แก้ไข > New version ทุกครั้ง

### 2) ฝั่ง GitHub Pages
1. Settings > Pages > Source: **Deploy from a branch**, Branch `main`, โฟลเดอร์ `/docs`
2. ใส่ URL ที่ลงท้าย `/exec` ในไฟล์ `docs/config.js` (ค่า `API_URL`) แล้ว commit/push
3. เปิด `https://<user>.github.io/lucky-draw/`

## วิธีเตรียมงาน
1. Admin นำเข้า CSV (`participant_code,full_name,department`, UTF-8; ไฟล์ตัวอย่าง: [`docs/templates/participants-template.csv`](docs/templates/participants-template.csv) ดาวน์โหลดได้จากหน้า Admin) และเพิ่มรางวัล (ใส่ URL รูป https:// ได้)
2. Check-in ผู้เข้าร่วม (พิมพ์รหัส หรือค้นหาแล้วกดปุ่ม)
3. เปลี่ยนสถานะเป็น LIVE
4. เปิด `display.html` บนโน้ตบุ๊กที่ต่อโปรเจกเตอร์ (ดับเบิลคลิกเพื่อเต็มจอ) และ `controller.html` บนมือถือพิธีกร
5. พิธีกรเลือกรางวัลแล้วกดสุ่ม จอ Display วนชื่อ ~4.5 วินาทีแล้วเฉลยพร้อมพลุกระดาษ

## ชีตที่ระบบสร้าง
`Config`, `Participants`, `Prizes`, `Winners`, `Logs` ใน Config ตั้ง `require_checkin` เป็น `false` ได้เพื่อสุ่มจากทุกคนที่ active

## ความปลอดภัยและข้อจำกัด
- API เปิดแบบ Anyone จึงมีใครรู้ URL ก็เรียกได้ การป้องกันอยู่ที่ PIN (ล็อก 5 นาทีเมื่อผิด 5 ครั้ง) ไม่ใช่ระบบยืนยันตัวตนระดับสูง
- คำสั่ง `display` ไม่ต้อง login และคืนชื่อผู้ชนะล่าสุดกับรายชื่อตัวอย่างสำหรับแอนิเมชัน ควรเผยแพร่ URL เฉพาะผู้เกี่ยวข้อง
- **อย่าใส่ PIN หรือข้อมูลรายชื่อจริงลงใน repo** (PIN อยู่ใน Script Properties และข้อมูลอยู่ใน Sheet เท่านั้น)
- Display ใช้ polling ทุก ~1 วินาที (ไม่ใช่ real-time) ข้อมูลฝั่ง Apps Script ถูกแคชและล้างทันทีเมื่อมีการเขียนผ่านระบบ (ถ้าแก้ชีตด้วยมืออาจเห็นผลช้าสูงสุด ~20 วินาที) จอจะเปลี่ยนเป็น "รางวัลถัดไป" ทันทีที่พิธีกรเลือกรางวัล และเริ่มวนชื่อทันทีที่กดสุ่ม; Apps Script มี quota และ latency ควรทดสอบกับบัญชีและเครือข่ายจริงก่อนวันงาน เหมาะกับงาน 300-500 คน
- การสุ่มและบันทึกผู้ชนะทำบนเซิร์ฟเวอร์ภายใต้ Script Lock และมี requestId กันสุ่มซ้ำเมื่อกดซ้ำหรือเน็ตหลุด
- ผู้ชนะถูกกันออกจากการสุ่มซ้ำทั้งงาน ยกเว้น Admin ยกเลิกผล (คืนสิทธิ์ให้บุคคลนั้น)
