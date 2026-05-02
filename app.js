const GAS_URL_KEY = "loan-manager-gas-url";

const state = {
  gasUrl: localStorage.getItem(GAS_URL_KEY) || "",
  summary: null,
  loans: [],
  activeTab: "dashboard",
  filters: {
    type: "all",
    search: "",
  },
  loading: false,
};

const els = {
  connectionNotice: document.querySelector("#connectionNotice"),
  noticeTitle: document.querySelector("#noticeTitle"),
  noticeMessage: document.querySelector("#noticeMessage"),
  noticeSettings: document.querySelector("#noticeSettings"),
  openSettings: document.querySelector("#openSettings"),
  settingsDialog: document.querySelector("#settingsDialog"),
  settingsForm: document.querySelector("#settingsForm"),
  gasUrl: document.querySelector("#gasUrl"),
  testConnection: document.querySelector("#testConnection"),
  refreshButton: document.querySelector("#refreshButton"),
  totalBalance: document.querySelector("#totalBalance"),
  totalInterest: document.querySelector("#totalInterest"),
  loanCount: document.querySelector("#loanCount"),
  alertCount: document.querySelector("#alertCount"),
  typeSummary: document.querySelector("#typeSummary"),
  alertList: document.querySelector("#alertList"),
  searchInput: document.querySelector("#searchInput"),
  typeFilter: document.querySelector("#typeFilter"),
  emptyState: document.querySelector("#emptyState"),
  loanList: document.querySelector("#loanList"),
  loanForm: document.querySelector("#loanForm"),
  borrowerName: document.querySelector("#borrowerName"),
  principal: document.querySelector("#principal"),
  rate: document.querySelector("#rate"),
  dueDay: document.querySelector("#dueDay"),
  startDate: document.querySelector("#startDate"),
  remark: document.querySelector("#remark"),
  paymentDialog: document.querySelector("#paymentDialog"),
  paymentForm: document.querySelector("#paymentForm"),
  paymentTitle: document.querySelector("#paymentTitle"),
  paymentName: document.querySelector("#paymentName"),
  paymentAmount: document.querySelector("#paymentAmount"),
  paymentNote: document.querySelector("#paymentNote"),
};

const typeLabels = {
  loan: "เงินกู้",
  installment: "ผ่อนของ",
};

function money(value) {
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function numberText(value) {
  return new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function normalizeUrl(url) {
  return String(url || "").trim();
}

function showNotice(title, message) {
  els.noticeTitle.textContent = title;
  els.noticeMessage.textContent = message;
  els.connectionNotice.classList.remove("hidden");
}

function hideNotice() {
  els.connectionNotice.classList.add("hidden");
}

function setBusy(isBusy) {
  state.loading = isBusy;
  document.querySelectorAll("button, input, select").forEach((control) => {
    if (control.closest("#settingsDialog")) return;
    control.disabled = isBusy;
  });
}

async function api(action, body = null) {
  if (!state.gasUrl) {
    throw new Error("ยังไม่ได้ตั้งค่า GAS URL");
  }

  const url = new URL(state.gasUrl);
  url.searchParams.set("action", action);
  if (body) {
    url.searchParams.set("body", JSON.stringify(body));
  }
  return jsonp(url);
}

function jsonp(url) {
  return new Promise((resolve, reject) => {
    const callbackName = `loanManagerCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("เชื่อมต่อ Apps Script หมดเวลา"));
    }, 20000);

    function cleanup() {
      window.clearTimeout(timer);
      script.remove();
      delete window[callbackName];
    }

    window[callbackName] = (data) => {
      cleanup();
      if (!data || !data.ok) {
        reject(new Error((data && data.error) || "Apps Script ส่งผลลัพธ์ไม่สำเร็จ"));
        return;
      }
      resolve(data);
    };

    url.searchParams.set("callback", callbackName);
    script.onerror = () => {
      cleanup();
      reject(new Error("โหลด Apps Script ไม่สำเร็จ กรุณาตรวจสอบ Web App URL และสิทธิ์การเข้าถึง"));
    };
    script.src = url.toString();
    document.head.appendChild(script);
  });
}

function readApiResponse(data) {
  if (!data.ok) {
    throw new Error(data.error || "Apps Script ส่งผลลัพธ์ไม่สำเร็จ");
  }
  return data;
}

async function loadData() {
  if (!state.gasUrl) {
    showNotice("ยังไม่ได้ตั้งค่า GAS URL", "เปิดตั้งค่าแล้ววาง Web App URL จาก Apps Script เพื่อเริ่มใช้งาน");
    renderAll();
    return;
  }

  setBusy(true);
  try {
    hideNotice();
    const [summary, loans] = await Promise.all([api("getSummary"), api("getLoans")]);
    state.summary = summary.data;
    state.loans = loans.data || [];
    renderAll();
  } catch (error) {
    showNotice("เชื่อมต่อ Apps Script ไม่สำเร็จ", error.message);
    renderAll();
  } finally {
    setBusy(false);
  }
}

function renderAll() {
  renderDashboard();
  renderLoans();
}

function renderDashboard() {
  const summary = state.summary || {
    totalBalance: 0,
    totalMonthlyInterest: 0,
    loanCount: 0,
    alertCount: 0,
    byType: {},
    lateList: [],
    dueList: [],
  };

  els.totalBalance.textContent = money(summary.totalBalance);
  els.totalInterest.textContent = money(summary.totalMonthlyInterest);
  els.loanCount.textContent = numberText(summary.loanCount);
  els.alertCount.textContent = numberText(summary.alertCount);

  const byType = summary.byType || {};
  els.typeSummary.innerHTML = ["loan", "installment"]
    .map((type) => {
      const item = byType[type] || { count: 0, totalBalance: 0, totalMonthlyInterest: 0 };
      return `
        <article class="mini-card">
          <div>
            <strong>${typeLabels[type]}</strong>
            <span>${numberText(item.count)} ราย · ดอก/เดือน ${money(item.totalMonthlyInterest)}</span>
          </div>
          <strong>${money(item.totalBalance)}</strong>
        </article>
      `;
    })
    .join("");

  const alerts = [
    ...(summary.lateList || []).map((item) => ({ ...item, status: "late" })),
    ...(summary.dueList || []).map((item) => ({ ...item, status: "due" })),
  ];

  els.alertList.innerHTML = alerts.length
    ? alerts.map(alertCard).join("")
    : `<div class="empty-state"><strong>ไม่มีรายการต้องติดตาม</strong><span>วันนี้ยังไม่มีรายการใกล้ครบหรือเกินกำหนด</span></div>`;
}

function alertCard(item) {
  const statusText = item.status === "late" ? "เกินกำหนด" : "ใกล้ครบ";
  return `
    <article class="alert-card">
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <span>วัน Routine ${escapeHtml(item.dueDay)} · ดอก ${money(item.monthlyInterest)}</span>
      </div>
      <span class="badge ${item.status}">${statusText}</span>
    </article>
  `;
}

function renderLoans() {
  const query = state.filters.search.trim().toLowerCase();
  const loans = state.loans.filter((loan) => {
    const matchesType = state.filters.type === "all" || loan.type === state.filters.type;
    const haystack = `${loan.name || ""} ${loan.remark || ""} ${loan.status || ""}`.toLowerCase();
    return matchesType && (!query || haystack.includes(query));
  });

  els.emptyState.classList.toggle("hidden", loans.length > 0);
  els.loanList.innerHTML = loans.map(loanCard).join("");
}

function loanCard(loan) {
  const type = loan.type === "installment" ? "installment" : "loan";
  const isClosed = Boolean(loan.closed);
  return `
    <article class="loan-card" data-name="${escapeHtml(loan.name)}">
      <div class="loan-card-head">
        <div class="loan-title">
          <strong>${escapeHtml(loan.name)}</strong>
          <span>${escapeHtml(loan.remark || "ไม่มีหมายเหตุ")}</span>
        </div>
        <span class="badge ${type === "installment" ? "installment" : ""}">${typeLabels[type]}</span>
      </div>

      <div class="money-grid">
        <div class="money-box">
          <span>ยอดคงเหลือ</span>
          <strong>${money(loan.balance)}</strong>
        </div>
        <div class="money-box">
          <span>ดอกต่อเดือน</span>
          <strong>${money(loan.monthlyInterest)}</strong>
        </div>
        <div class="money-box">
          <span>เงินต้น</span>
          <strong>${money(loan.principal)}</strong>
        </div>
        <div class="money-box">
          <span>Rate</span>
          <strong>${Number(loan.rate) || 0}%</strong>
        </div>
      </div>

      <div class="meta-line">
        เริ่ม ${escapeHtml(loan.startDate || "-")} · Routine วันที่ ${escapeHtml(loan.dueDay || "-")} · ${escapeHtml(loan.status || (isClosed ? "ปิดต้น" : "เปิดอยู่"))}
      </div>

      <div class="card-actions">
        <button class="secondary-button" type="button" data-action="pay" data-name="${escapeHtml(loan.name)}" ${isClosed ? "disabled" : ""}>รับดอก</button>
        <button class="danger-button" type="button" data-action="close" data-name="${escapeHtml(loan.name)}" ${isClosed ? "disabled" : ""}>ปิดต้น</button>
      </div>
    </article>
  `;
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.dataset.panel === tabName);
  });
  document.querySelectorAll(".nav-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === tabName);
  });
}

function openSettings() {
  els.gasUrl.value = state.gasUrl;
  els.settingsDialog.showModal();
}

function selectedType() {
  return new FormData(els.loanForm).get("type") || "loan";
}

function dateForApi(value) {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${Number(month)}/${Number(day)}/${year}`;
}

document.querySelectorAll(".nav-button").forEach((button) => {
  button.addEventListener("click", () => switchTab(button.dataset.tab));
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

els.openSettings.addEventListener("click", openSettings);
els.noticeSettings.addEventListener("click", openSettings);
els.refreshButton.addEventListener("click", loadData);

els.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  state.gasUrl = normalizeUrl(els.gasUrl.value);
  localStorage.setItem(GAS_URL_KEY, state.gasUrl);
  els.settingsDialog.close();
  loadData();
});

els.testConnection.addEventListener("click", async () => {
  const previousUrl = state.gasUrl;
  state.gasUrl = normalizeUrl(els.gasUrl.value);
  try {
    els.testConnection.disabled = true;
    await api("getSummary");
    alert("เชื่อมต่อสำเร็จ");
  } catch (error) {
    alert(error.message);
  } finally {
    state.gasUrl = previousUrl;
    els.testConnection.disabled = false;
  }
});

els.searchInput.addEventListener("input", () => {
  state.filters.search = els.searchInput.value;
  renderLoans();
});

els.typeFilter.addEventListener("change", () => {
  state.filters.type = els.typeFilter.value;
  renderLoans();
});

els.loanForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.gasUrl) {
    openSettings();
    return;
  }

  const body = {
    type: selectedType(),
    name: els.borrowerName.value.trim(),
    principal: Number(els.principal.value),
    rate: Number(els.rate.value),
    dueDay: Number(els.dueDay.value),
    startDate: dateForApi(els.startDate.value),
    remark: els.remark.value.trim(),
    addedBy: "Mobile app",
  };

  setBusy(true);
  try {
    await api("addLoan", body);
    els.loanForm.reset();
    await loadData();
    switchTab("borrowers");
  } catch (error) {
    showNotice("บันทึกรายการไม่สำเร็จ", error.message);
  } finally {
    setBusy(false);
  }
});

els.loanList.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;

  const name = button.dataset.name;
  const loan = state.loans.find((item) => item.name === name);
  if (!loan) return;

  if (button.dataset.action === "pay") {
    els.paymentForm.reset();
    els.paymentName.value = loan.name;
    els.paymentTitle.textContent = `รับดอก: ${loan.name}`;
    els.paymentAmount.value = Math.round(Number(loan.monthlyInterest) || 0);
    els.paymentDialog.showModal();
  }

  if (button.dataset.action === "close") {
    const ok = confirm(`ปิดต้นของ ${loan.name} หรือไม่\nระบบจะตั้งยอดคงเหลือและดอกต่อเดือนเป็น 0`);
    if (!ok) return;

    setBusy(true);
    try {
      await api("closeLoan", { name: loan.name, closedBy: "Mobile app" });
      await loadData();
    } catch (error) {
      showNotice("ปิดต้นไม่สำเร็จ", error.message);
    } finally {
      setBusy(false);
    }
  }
});

els.paymentForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  setBusy(true);
  try {
    await api("addPayment", {
      name: els.paymentName.value,
      amount: Number(els.paymentAmount.value),
      note: els.paymentNote.value.trim(),
      recordedBy: "Mobile app",
    });
    els.paymentDialog.close();
    await loadData();
  } catch (error) {
    showNotice("บันทึกรับดอกไม่สำเร็จ", error.message);
  } finally {
    setBusy(false);
  }
});

if (!state.gasUrl) {
  showNotice("ยังไม่ได้ตั้งค่า GAS URL", "เปิดตั้งค่าแล้ววาง Web App URL จาก Apps Script เพื่อเริ่มใช้งาน");
  renderAll();
} else {
  loadData();
}
