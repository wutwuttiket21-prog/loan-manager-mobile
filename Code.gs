// ============================================================
// ระบบจัดการเงินกู้ — Google Apps Script
// Sheet หลัก: Investment_WutW
// ใช้คู่กับไฟล์ index.html / app.js ในโปรเจกต์นี้
// ============================================================

const SHEET_NAME_LOANS = 'เงินกู้';
const SHEET_NAME_PAYMENTS = 'ดอกเบี้ย';
const SHEET_NAME_TXNS = 'ปล่อย-คืน';
const SHEET_NAME_LOG = 'Log';

const LINE_TOKEN_CELL = 'Settings!B1';
const NOTIFY_DAYS_CELL = 'Settings!B2';
const ALERT_EMAIL_CELL = 'Settings!B3';

// Date | Name | Percentage | จำนวนเงินกู้ | ดอกเบี้ยรวม | เงินต้น-ดอกเบี้ย | จำนวนเงินคืน | ยอดคงเหลือ | Slip | Remark | Routine | ดอกเบี้ย | Status | Type
const COL = {
  DATE: 0,
  NAME: 1,
  RATE: 2,
  PRINCIPAL: 3,
  TOTAL_INT: 4,
  NET: 5,
  PAID_BACK: 6,
  BALANCE: 7,
  SLIP: 8,
  REMARK: 9,
  DUE_DAY: 10,
  MONTHLY_INT: 11,
  STATUS: 12,
  TYPE: 13,
};

function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

function handleRequest(e) {
  try {
    const params = e.parameter || {};
    let body = {};
    if (params.body) {
      try {
        body = JSON.parse(params.body);
      } catch (err) {
        body = {};
      }
    }
    if (e.postData && e.postData.contents) {
      try {
        body = JSON.parse(e.postData.contents);
      } catch (err) {
        body = {};
      }
    }

    const action = params.action || body.action;
    let result;

    switch (action) {
      case 'getLoans':
        result = getLoans(String(params.includeAll || body.includeAll) === 'true');
        break;
      case 'getLoan':
        result = getLoan(params.name || body.name);
        break;
      case 'getSummary':
        result = getSummary();
        break;
      case 'getPayments':
        result = getPayments(params.name || body.name);
        break;
      case 'addPayment':
        result = addPayment(body);
        break;
      case 'closeLoan':
        result = closeLoan(body);
        break;
      case 'addLoan':
        result = addLoan(body);
        break;
      case 'getAlerts':
        result = getAlerts();
        break;
      case 'sendTestAlert':
        result = sendTestLineAlert();
        break;
      default:
        result = { ok: false, error: 'Unknown action: ' + action };
    }

    return jsonResponse(result, params.callback);
  } catch (err) {
    logError(err);
    return jsonResponse({ ok: false, error: err.message }, e && e.parameter && e.parameter.callback);
  }
}

function jsonResponse(data, callback) {
  const json = JSON.stringify(data);
  if (callback) {
    const safeCallback = String(callback).replace(/[^\w.$]/g, '');
    return ContentService
      .createTextOutput(safeCallback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function getLoans(includeAll) {
  const sheet = getRequiredSheet(SHEET_NAME_LOANS);
  ensureLoanHeaders(sheet);

  const data = sheet.getDataRange().getValues();
  const loans = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const name = row[COL.NAME];
    if (!name) continue;

    const rateValue = row[COL.RATE];
    const closed = isClosedRate(rateValue) || Number(row[COL.BALANCE] || 0) <= 0;
    if (!includeAll && closed) continue;

    const balance = parseNumber(row[COL.BALANCE]);
    const rate = closed ? 0 : parseNumber(rateValue);
    const monthlyInterest = closed ? 0 : balance * (rate / 100);

    if (parseNumber(row[COL.MONTHLY_INT]) !== monthlyInterest) {
      sheet.getRange(i + 1, COL.MONTHLY_INT + 1).setValue(monthlyInterest);
    }

    loans.push({
      rowIndex: i + 1,
      name: String(name).trim(),
      type: normalizeType(row[COL.TYPE]),
      startDate: formatDate(row[COL.DATE]),
      rate: rate,
      principal: parseNumber(row[COL.PRINCIPAL]),
      totalInterest: parseNumber(row[COL.TOTAL_INT]),
      paidBack: parseNumber(row[COL.PAID_BACK]),
      balance: balance,
      monthlyInterest: monthlyInterest,
      dueDay: parseInt(row[COL.DUE_DAY], 10) || 0,
      remark: row[COL.REMARK] || '',
      status: closed ? 'ปิดต้น' : (row[COL.STATUS] || 'เปิดอยู่'),
      closed: closed,
    });
  }

  return { ok: true, data: loans, count: loans.length };
}

function getLoan(name) {
  if (!name) return { ok: false, error: 'ต้องระบุชื่อ' };
  const result = getLoans(true);
  if (!result.ok) return result;
  const loan = result.data.find((item) => item.name === String(name).trim());
  if (!loan) return { ok: false, error: 'ไม่พบลูกหนี้: ' + name };
  return { ok: true, data: loan };
}

function getSummary() {
  const result = getLoans(false);
  if (!result.ok) return result;

  const loans = result.data;
  const today = new Date();
  const todayDay = today.getDate();
  const notifyDays = Number(getSettingValue(NOTIFY_DAYS_CELL, 3)) || 3;

  const summary = {
    totalBalance: 0,
    totalMonthlyInterest: 0,
    loanCount: loans.length,
    alertCount: 0,
    byType: {
      loan: { count: 0, totalBalance: 0, totalMonthlyInterest: 0 },
      installment: { count: 0, totalBalance: 0, totalMonthlyInterest: 0 },
    },
    lateList: [],
    dueList: [],
    asOf: Utilities.formatDate(today, 'Asia/Bangkok', 'dd/MM/yyyy HH:mm'),
  };

  loans.forEach((loan) => {
    const type = normalizeType(loan.type);
    summary.totalBalance += loan.balance;
    summary.totalMonthlyInterest += loan.monthlyInterest;
    summary.byType[type].count += 1;
    summary.byType[type].totalBalance += loan.balance;
    summary.byType[type].totalMonthlyInterest += loan.monthlyInterest;

    const diff = loan.dueDay - todayDay;
    const alertItem = {
      name: loan.name,
      type: type,
      dueDay: loan.dueDay,
      monthlyInterest: loan.monthlyInterest,
    };

    if (loan.dueDay && diff < -3) {
      summary.lateList.push(alertItem);
    } else if (loan.dueDay && diff >= 0 && diff <= notifyDays) {
      summary.dueList.push(alertItem);
    }
  });

  summary.alertCount = summary.lateList.length + summary.dueList.length;
  return { ok: true, data: summary };
}

function getPayments(name) {
  const sheet = getRequiredSheet(SHEET_NAME_PAYMENTS);
  const data = sheet.getDataRange().getValues();
  const payments = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[1]) continue;
    const rowName = String(row[1]).trim();
    if (name && rowName !== String(name).trim()) continue;

    payments.push({
      date: formatDate(row[0]),
      name: rowName,
      amount: parseNumber(row[2]),
      month: row[3],
      note: row[4] || '',
      rate: parseNumber(row[5]),
      year: parseInt(row[6], 10) || 0,
    });
  }

  payments.sort((a, b) => new Date(b.date) - new Date(a.date));
  return { ok: true, data: payments, count: payments.length };
}

function addPayment(body) {
  const name = String(body.name || '').trim();
  const amount = parseNumber(body.amount);
  if (!name || amount <= 0) return { ok: false, error: 'ต้องระบุชื่อและจำนวนเงิน' };

  const sheet = getRequiredSheet(SHEET_NAME_PAYMENTS);
  const loanResult = getLoan(name);
  if (!loanResult.ok) return loanResult;

  const today = new Date();
  const month = Utilities.formatDate(today, 'Asia/Bangkok', 'MM');
  const year = Number(Utilities.formatDate(today, 'Asia/Bangkok', 'yyyy'));
  const note = body.note || (body.recordedBy ? 'บันทึกโดย: ' + body.recordedBy : '');

  sheet.appendRow([
    Utilities.formatDate(today, 'Asia/Bangkok', 'M/d/yyyy'),
    name,
    amount,
    month,
    note,
    loanResult.data.rate,
    year,
  ]);

  addLog('addPayment', name, 'รับดอก ฿' + fmt(amount) + ' โดย ' + (body.recordedBy || 'ไม่ระบุ'));
  return { ok: true, message: 'บันทึกรับดอกจาก ' + name + ' สำเร็จ' };
}

function closeLoan(body) {
  const name = String(body.name || '').trim();
  if (!name) return { ok: false, error: 'ต้องระบุชื่อ' };

  const loanResult = getLoan(name);
  if (!loanResult.ok) return loanResult;

  const sheet = getRequiredSheet(SHEET_NAME_LOANS);
  const rowIndex = loanResult.data.rowIndex;

  sheet.getRange(rowIndex, COL.RATE + 1).setValue('ปิดต้น');
  sheet.getRange(rowIndex, COL.PAID_BACK + 1).setValue(loanResult.data.principal);
  sheet.getRange(rowIndex, COL.BALANCE + 1).setValue(0);
  sheet.getRange(rowIndex, COL.MONTHLY_INT + 1).setValue(0);
  sheet.getRange(rowIndex, COL.STATUS + 1).setValue('ปิดต้น');

  appendTxn(name, 'closeLoan', loanResult.data.balance, body.closedBy || '');
  addLog('closeLoan', name, 'ปิดต้น โดย ' + (body.closedBy || 'ไม่ระบุ'));

  return { ok: true, message: 'ปิดต้น ' + name + ' สำเร็จ' };
}

function addLoan(body) {
  const name = String(body.name || '').trim();
  const principal = parseNumber(body.principal);
  const rate = parseNumber(body.rate);
  if (!name || principal <= 0) return { ok: false, error: 'ต้องระบุชื่อและเงินต้น' };

  const sheet = getRequiredSheet(SHEET_NAME_LOANS);
  ensureLoanHeaders(sheet);

  const type = normalizeType(body.type);
  const dueDay = Number(body.dueDay) || '';
  const monthlyInterest = principal * (rate / 100);
  const startDate = body.startDate || Utilities.formatDate(new Date(), 'Asia/Bangkok', 'M/d/yyyy');
  const remark = body.remark || (body.addedBy ? 'เพิ่มโดย: ' + body.addedBy : '');

  sheet.appendRow([
    startDate,
    name,
    rate,
    principal,
    0,
    principal,
    0,
    principal,
    '',
    remark,
    dueDay,
    monthlyInterest,
    'เปิดอยู่',
    type,
  ]);

  appendTxn(name, 'addLoan', principal, body.addedBy || '');
  addLog('addLoan', name, 'เพิ่ม ' + type + ' ฿' + fmt(principal) + ' ดอก ' + rate + '% โดย ' + (body.addedBy || 'ไม่ระบุ'));

  return { ok: true, message: 'เพิ่มรายการ ' + name + ' สำเร็จ' };
}

function getAlerts() {
  const summary = getSummary();
  if (!summary.ok) return summary;
  return {
    ok: true,
    data: {
      late: summary.data.lateList,
      due: summary.data.dueList,
      count: summary.data.alertCount,
    },
  };
}

function sendDailyAlert() {
  const token = getSettingValue(LINE_TOKEN_CELL, '');
  if (!token) return;

  const result = getAlerts();
  if (!result.ok || result.data.count === 0) return;

  const messages = [];
  if (result.data.late.length) {
    messages.push('เกินกำหนด:');
    result.data.late.forEach((item) => {
      messages.push('- ' + item.name + ' (' + typeLabel(item.type) + ') ดอก ฿' + fmt(item.monthlyInterest) + ' วันที่ ' + item.dueDay);
    });
  }
  if (result.data.due.length) {
    messages.push('ใกล้ครบกำหนด:');
    result.data.due.forEach((item) => {
      messages.push('- ' + item.name + ' (' + typeLabel(item.type) + ') ดอก ฿' + fmt(item.monthlyInterest) + ' วันที่ ' + item.dueDay);
    });
  }

  const today = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy');
  sendLineNotify(token, '\nแจ้งเตือนเงินกู้ ' + today + '\n' + messages.join('\n'));
}

function sendMonthlyReport() {
  const summary = getSummary();
  if (!summary.ok) return;

  const data = summary.data;
  const msg = '\nสรุปประจำเดือน\n' +
    'ยอดคงเหลือรวม: ฿' + fmt(data.totalBalance) + '\n' +
    'ดอกเบี้ย/เดือน: ฿' + fmt(data.totalMonthlyInterest) + '\n' +
    'ลูกหนี้ทั้งหมด: ' + data.loanCount + ' ราย\n' +
    'เงินกู้: ' + data.byType.loan.count + ' ราย\n' +
    'ผ่อนของ: ' + data.byType.installment.count + ' ราย\n' +
    'แจ้งเตือน: ' + data.alertCount + ' ราย';

  const token = getSettingValue(LINE_TOKEN_CELL, '');
  if (token) sendLineNotify(token, msg);

  const email = getSettingValue(ALERT_EMAIL_CELL, '');
  if (email) GmailApp.sendEmail(email, 'สรุปเงินกู้ประจำเดือน', msg.replace(/\n/g, '\r\n'));
}

function sendLineNotify(token, message) {
  UrlFetchApp.fetch('https://notify-api.line.me/api/notify', {
    method: 'post',
    headers: { Authorization: 'Bearer ' + token },
    payload: { message: message },
    muteHttpExceptions: true,
  });
}

function sendTestLineAlert() {
  const token = getSettingValue(LINE_TOKEN_CELL, '');
  if (!token) return { ok: false, error: 'ไม่มี LINE Token ใน Settings!B1' };
  sendLineNotify(token, '\nทดสอบระบบแจ้งเตือน — เชื่อมต่อสำเร็จ');
  return { ok: true, message: 'ส่งทดสอบไปยัง LINE แล้ว' };
}

function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach((trigger) => ScriptApp.deleteTrigger(trigger));

  ScriptApp.newTrigger('sendDailyAlert')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .inTimezone('Asia/Bangkok')
    .create();

  ScriptApp.newTrigger('sendMonthlyReport')
    .timeBased()
    .onMonthDay(1)
    .atHour(9)
    .inTimezone('Asia/Bangkok')
    .create();
}

function getRequiredSheet(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('ไม่พบ Sheet: ' + name);
  return sheet;
}

function ensureLoanHeaders(sheet) {
  const lastColumn = sheet.getLastColumn();
  if (lastColumn <= COL.TYPE) {
    sheet.getRange(1, COL.TYPE + 1).setValue('Type');
    return;
  }

  const header = sheet.getRange(1, COL.TYPE + 1).getValue();
  if (!header) sheet.getRange(1, COL.TYPE + 1).setValue('Type');
}

function appendTxn(name, action, amount, actor) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_NAME_TXNS);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME_TXNS);
      sheet.appendRow(['Timestamp', 'Name', 'Action', 'Amount', 'Actor']);
    }
    sheet.appendRow([
      Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy HH:mm:ss'),
      name,
      action,
      amount,
      actor,
    ]);
  } catch (err) {
    Logger.log('appendTxn error: ' + err.message);
  }
}

function getSettingValue(cellA1, defaultValue) {
  try {
    const value = SpreadsheetApp.getActiveSpreadsheet().getRange(cellA1).getValue();
    return value || defaultValue;
  } catch (err) {
    return defaultValue;
  }
}

function addLog(action, name, detail) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_NAME_LOG);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME_LOG);
      sheet.appendRow(['Timestamp', 'Action', 'Name', 'Detail']);
    }
    sheet.appendRow([
      Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy HH:mm:ss'),
      action,
      name,
      detail,
    ]);
  } catch (err) {
    Logger.log('Log error: ' + err.message);
  }
}

function logError(err) {
  try {
    addLog('ERROR', '', err.message + ' | ' + err.stack);
  } catch (e) {}
}

function normalizeType(value) {
  const text = String(value || '').trim().toLowerCase();
  if (text === 'installment' || text === 'ผ่อนของ') return 'installment';
  return 'loan';
}

function typeLabel(value) {
  return normalizeType(value) === 'installment' ? 'ผ่อนของ' : 'เงินกู้';
}

function isClosedRate(value) {
  return String(value || '').trim() === 'ปิดต้น';
}

function parseNumber(value) {
  if (typeof value === 'number') return value;
  const clean = String(value || '').replace(/,/g, '').trim();
  return Number(clean) || 0;
}

function formatDate(value) {
  if (!value) return '';
  if (value instanceof Date) {
    return Utilities.formatDate(value, 'Asia/Bangkok', 'yyyy-MM-dd');
  }
  return String(value);
}

function fmt(value) {
  return Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 0 });
}
