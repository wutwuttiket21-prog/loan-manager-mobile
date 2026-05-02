# แอปจัดการเงินกู้

## วิธีใช้งาน

1. เปิด Google Sheet ที่ใช้จริง แล้วไปที่ Extensions → Apps Script
2. วางไฟล์ `Code.gs` ทั้งหมดลงใน Apps Script
3. Deploy เป็น Web app โดยเลือก Execute as: Me
4. เปิดไฟล์ `index.html` ในมือถือหรือคอมพิวเตอร์
5. กดปุ่มตั้งค่า แล้ววาง GAS Web App URL

ถ้าแก้ `Code.gs` แล้ว ต้อง Deploy เวอร์ชันใหม่อีกครั้ง ไม่อย่างนั้นหน้าเว็บจะยังคุยกับโค้ด Apps Script เวอร์ชันเก่า

## โครง Sheet หลัก

ชีต `เงินกู้` ใช้คอลัมน์:

`Date | Name | Percentage | จำนวนเงินกู้ | ดอกเบี้ยรวม | เงินต้น-ดอกเบี้ย | จำนวนเงินคืน | ยอดคงเหลือ | Slip | Remark | Routine | ดอกเบี้ย | Status | Type`

ค่า `Type` ใช้ `loan` สำหรับเงินกู้ และ `installment` สำหรับผ่อนของ

## การทำงานหลัก

- Dashboard โหลดข้อมูลจาก `getSummary`
- รายชื่อโหลดข้อมูลจาก `getLoans`
- เพิ่มรายการเรียก `addLoan`
- รับดอกเรียก `addPayment`
- ปิดต้นเรียก `closeLoan` และตั้งยอดคงเหลือ/ดอกต่อเดือนเป็น 0
- หน้าเว็บเรียก Apps Script ด้วย JSONP เพื่อให้เปิดจาก `file://` ได้โดยไม่ติด CORS
