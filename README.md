# Lucky Draw - Golden Night Edition (Firebase)

ระบบสุ่มจับรางวัลเต็มรูปแบบ หน้าเว็บอยู่บน **GitHub Pages** ข้อมูลอยู่ใน **Firebase (Cloud Firestore + Authentication)**
จอ Display อัปเดตแบบ real-time ผ่าน Firestore (ไม่ต้อง polling)

## หน้าในระบบ (`docs/`)
| หน้า | ใช้ทำอะไร | เข้าสู่ระบบ |
| --- | --- | --- |
| `display.html` | จอโปรเจกเตอร์: แสดงรูปและชื่อรางวัลเมื่อพิธีกรเลือก, หมุนรายชื่อ, เฉลยผู้โชคดีทุกคน (ดับเบิลคลิก = เต็มจอ) | ไม่ต้อง |
| `draw.html` | หน้ากดสุ่ม: เลือกรางวัล > เริ่มหมุน > รับสิทธิ์ / สละสิทธิ์ > สุ่มใหม่ตามจำนวนที่ขาด | admin / controller |
| `admin.html` | ตั้งค่างาน, อัปโหลดรายชื่อ, ของรางวัลและรูป, ผู้ได้รับรางวัล (ส่งออก CSV / คืนสิทธิ์), ผู้ใช้งาน, QR, ล้างข้อมูล | admin |
| `checkin.html` | เช็คอินด้วยตนเอง: สแกน QR หน้างาน แล้วกรอกรหัสพนักงาน (หรือสแกน QR บัตร) ระบบแสดงชื่อ หน่วยงาน เบอร์ (ปิดบัง) หมายเหตุ ให้ยืนยัน | ไม่ต้อง |
| `result.html` | ตรวจสอบผลด้วยรหัสพนักงาน: ได้รางวัลแสดงชื่อรางวัล ไม่ได้แสดงข้อความที่ตั้งค่าได้ (ค่าเริ่มต้น "ใกล้แล้ว ปีหน้าลองใหม่นะ") | ไม่ต้อง |

## กติกาการสุ่ม
- สุ่มจากผู้ที่เช็คอินแล้ว (ปิดได้ในตั้งค่า) และยังไม่เคยได้รางวัล: **ได้แล้วคัดออก**
- รางวัลที่มีหลายชิ้นสุ่มได้หลายคนในรอบเดียว และจอแสดงรายชื่อทุกคน
- ผู้ถูกสุ่มมีสถานะ "รอยืนยัน" จนพิธีกรกด **รับสิทธิ์** หรือ **สละสิทธิ์** ต้องจัดการให้ครบก่อนสุ่มรอบถัดไป
- ผู้สละสิทธิ์ไม่ได้ลุ้นต่อ (Admin กด "คืนสิทธิ์" ได้) และระบบเปิดให้สุ่มใหม่เท่าจำนวนที่ยังขาด
- สุ่มด้วย `crypto.getRandomValues` และบันทึกใน Firestore transaction (กันได้รางวัลซ้ำหรือเกินจำนวน)

## ติดตั้ง (ครั้งเดียว)
1. **Firestore**: Firebase Console > Build > Firestore Database > Create database (Production mode, region `asia-southeast1`)
2. **Rules**: Firestore > Rules วางเนื้อหาไฟล์ [`firestore.rules`](firestore.rules) ทั้งหมด > Publish
3. **Authentication**: Build > Authentication > Get started > Sign-in method > เปิด **Email/Password**
4. **Web app config**: Project settings > General > Your apps > เพิ่ม Web app (`</>`) แล้วคัดลอกค่า `firebaseConfig` มาใส่ใน [`docs/js/firebase-config.js`](docs/js/firebase-config.js)
5. **Admin คนแรก**
   - Authentication > Users > Add user (อีเมลและรหัสผ่าน)
   - Firestore > Start collection `roles` > Document ID = อีเมลนั้นแบบ **ตัวพิมพ์เล็ก** > field `role` (string) = `admin`
   - ผู้ใช้คนต่อไป (admin/controller) เพิ่มได้จากหน้า Admin > ผู้ใช้งาน
6. **GitHub Pages**: Settings > Pages > Branch `main` โฟลเดอร์ `/docs` (ใช้ `/root` ก็ได้ มีหน้าเด้งไป `docs/`)
7. เปิด `admin.html` > ตั้งค่างาน > กดบันทึกหนึ่งครั้ง (สร้างเอกสาร `settings/event` ที่หน้าเช็คอินใช้)

## เตรียมงาน
1. Admin > รายชื่อ: ดาวน์โหลดเทมเพลต [`participants-template.csv`](docs/templates/participants-template.csv) (`employee_code, full_name, department, phone, note`) กรอกแล้วอัปโหลด
2. Admin > ของรางวัล: เพิ่มชื่อ จำนวน ลำดับ และรูป (ระบบย่อรูปอัตโนมัติ เก็บใน Firestore ไม่ต้องใช้ Cloud Storage)
3. Admin > ตั้งค่างาน & ลิงก์: ดาวน์โหลด QR เช็คอิน พิมพ์ติดหน้างาน
4. วันงาน: เปิด `display.html` บนเครื่องที่ต่อโปรเจกเตอร์ และ `draw.html` บนมือถือหรือแท็บเล็ตของพิธีกร
5. จบงาน: เปิด "ให้ตรวจสอบผลรางวัล" แล้วแชร์ลิงก์ `result.html`

## โครงสร้างข้อมูล Firestore
| คอลเลกชัน | เนื้อหา | ใครอ่าน |
| --- | --- | --- |
| `settings/event` | ชื่องาน ข้อความ สวิตช์เช็คอิน/ตรวจผล | ทุกคน |
| `stage/current` | สถานะจอ Display (idle / ready / spinning / revealed) | ทุกคน |
| `prizes`, `prizeImages` | ของรางวัล ตัวนับ และรูป (base64) | ทุกคน |
| `people/{รหัส}` | ชื่อ หน่วยงาน เบอร์ปิดบัง หมายเหตุ เช็คอิน ผลรางวัล | ค้นทีละรหัส: ทุกคน / ทั้งหมด: เจ้าหน้าที่ |
| `people_private/{รหัส}` | เบอร์โทรเต็ม | Admin |
| `winners` | ประวัติการสุ่มทุกครั้ง | เจ้าหน้าที่ |
| `roles/{อีเมล}` | บทบาท admin / controller | Admin |

## ข้อควรทราบ
- หน้าเช็คอินและตรวจผลเป็นสาธารณะ ใครรู้รหัสพนักงานจะเห็นชื่อ หน่วยงาน หมายเหตุ และเบอร์แบบปิดบังของรหัสนั้น และเช็คอินแทนกันได้ (เปลี่ยนได้เฉพาะจาก "ยังไม่เช็คอิน" เป็น "เช็คอินแล้ว") อย่าใส่ข้อมูลลับในช่องหมายเหตุ
- ค่า `firebaseConfig` ไม่ใช่ความลับ ความปลอดภัยอยู่ที่ `firestore.rules` อย่าเปิด Firestore แบบ test mode
- การสร้างบัญชีจากหน้า Admin ต้องเปิด "Enable create (sign-up)" ใน Authentication > Settings > User actions (ผู้ที่สมัครเองแต่ไม่มีบทบาทใน `roles` เข้าระบบไม่ได้)
- งาน 300-1,000 คนอยู่ในโควตาฟรี (Spark) ของ Firestore
