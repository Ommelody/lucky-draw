# Lucky Draw - Golden Night Edition v2 (Google Apps Script)

## ไฟล์
- `Code.gs` : Backend, ฐานข้อมูล Google Sheets, login, นำเข้า, check-in, สุ่ม, ยกเลิกผล
- `index.html` : หน้า Admin / Controller (มือถือพิธีกร) / Display (โปรเจกเตอร์)

## ติดตั้ง
1. สร้าง Google Spreadsheet ใหม่ แล้วเปิด Extensions > Apps Script
2. วาง `Code.gs` และเพิ่มไฟล์ HTML ชื่อ `index` แล้ววาง `index.html`
3. เลือกฟังก์ชัน `setupSheets` แล้ว Run และอนุญาตสิทธิ์
   - ระบบจะ**สุ่ม PIN** ให้ แล้วแสดงใน Execution log (ดูได้ที่ Project Settings > Script Properties: `ADMIN_PIN`, `CONTROLLER_PIN` และเปลี่ยนได้เอง)
4. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone with the link หรือจำกัดตามองค์กร)
5. เปิด URL
   - Admin: `.../exec?page=admin`
   - มือถือพิธีกร: `.../exec?page=controller`
   - จอโปรเจกเตอร์: `.../exec?page=display` (ดับเบิลคลิกเพื่อเต็มจอ)

หลังแก้โค้ด ต้อง Deploy > Manage deployments > New version ทุกครั้ง

## CSV นำเข้ารายชื่อ
UTF-8 มีหัวตาราง `participant_code,full_name,department` รองรับช่องที่ครอบด้วย `"` และมี comma ภายใน
`000001,นายสมชาย ใจดี,การเงิน`

## วิธีเตรียมงาน
1. Admin นำเข้ารายชื่อ และเพิ่มรางวัล (ใส่ URL รูป https:// ได้ ไม่บังคับ)
2. Check-in ผู้เข้าร่วมด้วยรหัส หรือค้นหาชื่อแล้วกดปุ่ม (ยกเลิก check-in ได้)
3. เปลี่ยนสถานะเป็น LIVE
4. เปิด Display บนโน้ตบุ๊กที่ต่อโปรเจกเตอร์ และ Controller บนมือถือ
5. พิธีกรเลือกรางวัลแล้วกดสุ่ม จอ Display จะวนชื่อ ~4.5 วินาทีแล้วเฉลยพร้อมพลุกระดาษ

## ตั้งค่าในชีต Config
- `require_checkin` = `true` (ค่าเริ่มต้น) สุ่มเฉพาะคนที่ check-in แล้ว ตั้งเป็น `false` เพื่อสุ่มจากทุกคนที่ active
- `event_name` ชื่องานบนหน้าจอ

## สิ่งที่ปรับจากเวอร์ชันเดิม
- แก้บั๊กสำคัญ: ค่า `Date` ส่งกลับไปหน้าเว็บผ่าน `google.script.run` ไม่ได้ ทำให้การสุ่ม/โหลดข้อมูลล้มเหลว จึงแปลงเป็น ISO string ทุกจุด
- idempotency ตรวจก่อนเงื่อนไขอื่น กดซ้ำหรือเน็ตหลุดแล้วลองใหม่ได้ผลเดิม ไม่สุ่มซ้ำ
- PIN สุ่มตอน setup (ไม่ใช้ค่าเริ่มต้นที่เดาได้) ล็อกชั่วคราว 5 นาทีเมื่อใส่ผิด 5 ครั้ง และ logout ล้าง session ฝั่งเซิร์ฟเวอร์
- เคารพ `require_checkin`, เก็บรหัสผู้เข้าร่วมเป็นข้อความ (เลข 0 นำหน้าไม่หาย)
- Display: แคชสถานะ 2 วินาทีลดภาระ Sheets, แอนิเมชันวนชื่อ + confetti, แสดงรูปรางวัล, ไม่เล่นแอนิเมชันซ้ำตอนรีเฟรชหน้า
- Admin: ค้นหา/ยกเลิก check-in, ยกเลิกผลด้วยปุ่ม (ไม่ต้องคัดลอก Winner ID), ลบรางวัลที่ยังไม่มีผู้ได้, CSV parser ที่รองรับ quote

## ข้อควรทราบ
- เหมาะกับงาน 300-500 คน ควรทดสอบกับบัญชีและเครือข่ายจริงก่อนวันงาน
- Display ใช้ polling ทุก ~1.8 วินาที ไม่ใช่ real-time
- PIN เป็นการควบคุมพื้นฐาน หากรางวัลมีมูลค่าสูงควรจำกัดผู้เข้าถึงด้วยบัญชี Google Workspace ขององค์กร
- หน้า Display ไม่ต้อง login และแสดงชื่อผู้ชนะ/ชื่อผู้มีสิทธิ์สำหรับแอนิเมชัน จึงควรแชร์ URL เฉพาะผู้ที่เกี่ยวข้อง
- ผู้ชนะถูกกันออกจากการสุ่มซ้ำทั้งงาน ยกเว้น Admin ยกเลิกผล
