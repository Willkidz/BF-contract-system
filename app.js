const FIXED_CONTRACT_AMOUNT = 5000;
const TAIWAN_TIME_ZONE = "Asia/Taipei";
const SIGNATURE_MIN_INK_PIXELS = 180;
const SIGNATURE_MIN_STROKE_DISTANCE = 60;

const app = document.querySelector("#app");
const routeLinks = document.querySelectorAll("[data-route-link]");

const agreementText =
  "我已詳細閱讀並完全理解本協議的所有內容，並自願同意接受本協議的所有條款和條件。我確認已充分了解相關的權利、義務和風險，並願意承擔相應的法律責任。";

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    if (response.status === 401 && document.body.dataset.page === "admin") {
      window.location.href = "/login.html";
    }

    const error = await response.json().catch(() => ({ message: "伺服器連線失敗，請稍後再試。" }));
    throw new Error(error.message || "伺服器連線失敗，請稍後再試。");
  }

  return response.json();
}

function fetchContracts(search = "") {
  const query = search ? `?search=${encodeURIComponent(search)}` : "";
  return apiRequest(`/api/contracts${query}`);
}

function createContract(payload) {
  return apiRequest("/api/contracts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

function seedContracts() {
  return apiRequest("/api/contracts/seed", { method: "POST" });
}

function fetchAdminUsers() {
  return apiRequest("/api/admin-users");
}

function createAdminUser(payload) {
  return apiRequest("/api/admin-users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

function updateAdminPassword(id, password) {
  return apiRequest(`/api/admin-users/${id}/password`, {
    method: "PATCH",
    body: JSON.stringify({ password }),
  });
}

function deleteAdminUser(id) {
  return apiRequest(`/api/admin-users/${id}`, { method: "DELETE" });
}

function fetchCurrentAdmin() {
  return apiRequest("/api/auth/me");
}

function logoutAdmin() {
  return apiRequest("/api/auth/logout", { method: "POST" });
}

function getTaiwanDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TAIWAN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  return parts.reduce((result, part) => {
    if (part.type !== "literal") {
      result[part.type] = part.value;
    }
    return result;
  }, {});
}

function getToday() {
  const { year, month, day } = getTaiwanDateParts();
  return `${year}-${month}-${day}`;
}

function applySigningDate(root, dateValue = getToday()) {
  const todayLabel = root.querySelector("[data-today-label]");
  const effectiveDateInput = root.querySelector("#effectiveDate");
  const contractDateLabel = root.querySelector("[data-contract-effective-date]");

  if (todayLabel) {
    todayLabel.textContent = formatDisplayDate(dateValue);
  }

  if (effectiveDateInput) {
    effectiveDateInput.value = dateValue;
  }

  if (contractDateLabel) {
    contractDateLabel.textContent = dateValue;
  }
}

function formatDisplayDate(dateValue) {
  if (!dateValue) return "";
  const [year, month, day] = dateValue.split("-");
  return `${year}/${Number(month)}/${Number(day)}`;
}

function formatCurrency(value) {
  return `${Number(value || 0).toLocaleString("zh-TW")} 元`;
}

function updateActiveNav(route) {
  routeLinks.forEach((link) => {
    link.classList.toggle("active", link.dataset.routeLink === route);
  });
}

function renderRoute() {
  const rawRoute = window.location.hash.replace("#/", "");
  const route = rawRoute === "admin" ? "admin" : "signing";
  updateActiveNav(route);

  if (route === "admin") {
    renderAdmin();
    return;
  }

  renderSigning();
}

function cloneTemplate(id) {
  const template = document.querySelector(id);
  return template.content.cloneNode(true);
}

function renderSigning() {
  app.innerHTML = "";
  app.appendChild(cloneTemplate("#signing-template"));

  const form = app.querySelector("#signing-form");
  const message = app.querySelector(".form-message");
  const amountInput = app.querySelector("#amount");
  const signatureModal = app.querySelector("[data-signature-modal]");
  const signatureModalMessage = app.querySelector("[data-signature-modal-message]");
  const signatureStatus = app.querySelector("[data-signature-status]");
  const signaturePreviewWrap = app.querySelector("[data-signature-preview-wrap]");
  const signaturePreview = app.querySelector("[data-signature-preview]");
  const openSignatureButton = app.querySelector("[data-open-signature-modal]");
  const resignSignatureButton = app.querySelector("[data-resign-signature]");
  const modalCanvas = app.querySelector("#signatureModalCanvas");
  const confirmSignatureButton = app.querySelector("[data-confirm-signature]");
  let confirmedSignatureImage = "";
  let modalSignaturePad = null;

  applySigningDate(app);
  amountInput.value = FIXED_CONTRACT_AMOUNT;

  function setConfirmedSignature(dataUrl) {
    confirmedSignatureImage = dataUrl;
    if (dataUrl) {
      signatureStatus.textContent = "已完成電子簽名";
      signatureStatus.classList.add("is-complete");
      signaturePreview.src = dataUrl;
      signaturePreviewWrap.classList.remove("is-hidden");
      openSignatureButton.textContent = "重新進行電子簽名";
    } else {
      signatureStatus.textContent = "尚未完成簽名";
      signatureStatus.classList.remove("is-complete");
      signaturePreview.removeAttribute("src");
      signaturePreviewWrap.classList.add("is-hidden");
      openSignatureButton.textContent = "點此進行電子簽名";
    }
  }

  function openSignatureModal() {
    signatureModal.classList.remove("is-hidden");
    document.body.classList.add("signature-modal-open");
    signatureModalMessage.textContent = "請手寫簽名，需出現黑色筆跡後才可確認。";
    confirmSignatureButton.disabled = true;

    if (!modalSignaturePad) {
      modalSignaturePad = createSignaturePad(modalCanvas, {
        onValidityChange: (isValid) => {
          confirmSignatureButton.disabled = !isValid;
          signatureModalMessage.textContent = isValid
            ? "簽名有效，請按「確認簽名」。"
            : "請手寫簽名，需出現黑色筆跡後才可確認。";
        },
      });
    } else {
      modalSignaturePad.clear();
    }

    window.setTimeout(() => modalCanvas.focus(), 0);
  }

  function closeSignatureModal() {
    signatureModal.classList.add("is-hidden");
    document.body.classList.remove("signature-modal-open");
    signatureModalMessage.textContent = "";
    confirmSignatureButton.disabled = true;
  }

  openSignatureButton.addEventListener("click", openSignatureModal);
  resignSignatureButton.addEventListener("click", () => {
    setConfirmedSignature("");
    openSignatureModal();
  });

  app.querySelectorAll("[data-close-signature-modal]").forEach((button) => {
    button.addEventListener("click", closeSignatureModal);
  });

  app.querySelector("[data-clear-modal-signature]")?.addEventListener("click", () => {
    modalSignaturePad?.clear();
    signatureModalMessage.textContent = "請手寫簽名，需出現黑色筆跡後才可確認。";
  });

  confirmSignatureButton.addEventListener("click", () => {
    if (!modalSignaturePad?.hasValidSignature()) {
      signatureModalMessage.textContent = "簽名內容不足，請重新手寫黑色筆跡。";
      return;
    }

    setConfirmedSignature(modalSignaturePad.getDataUrl());
    message.textContent = "";
    closeSignatureModal();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    applySigningDate(app);
    const formData = new FormData(form);
    const borrowerName = String(formData.get("borrowerName") || "").trim();
    const identityNumber = String(formData.get("identityNumber") || "").trim().toUpperCase();

    if (!borrowerName) {
      message.textContent = "請填寫姓名。";
      form.querySelector("#borrowerName").focus();
      return;
    }

    if (!identityNumber) {
      message.textContent = "請填寫身分證字號。";
      form.querySelector("#identityNumber").focus();
      return;
    }

    if (!/^[A-Z0-9]{10}$/.test(identityNumber)) {
      message.textContent = "身分證格式錯誤。";
      form.querySelector("#identityNumber").focus();
      return;
    }

    if (!confirmedSignatureImage || !hasValidSignatureDataUrl(confirmedSignatureImage)) {
      message.textContent = "請先完成電子簽名並確認。";
      openSignatureModal();
      return;
    }

    if (!formData.get("agreement")) {
      message.textContent = "請先勾選同意條款。";
      return;
    }

    const submitButton = form.querySelector("button[type='submit']");
    submitButton.disabled = true;
    message.textContent = "資料送出中，請稍候...";

    try {
      const record = await createContract({
        borrowerName,
        identityNumber,
        agreementAccepted: Boolean(formData.get("agreement")),
        signatureImage: confirmedSignatureImage,
      });

      form.reset();
      applySigningDate(app);
      amountInput.value = FIXED_CONTRACT_AMOUNT;
      setConfirmedSignature("");
      modalSignaturePad?.clear();
      renderSigningSuccess({
        ...record,
        completedAt: new Date().toISOString(),
      });
    } catch (error) {
      message.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });
}

function renderSigningSuccess(record) {
  const completedAt = new Date(record.completedAt || record.createdAt || Date.now());
  const signedDate = record.signedDate || record.effectiveDate || getToday();
  const signedTime = Number.isNaN(completedAt.getTime())
    ? "--:--:--"
    : completedAt.toLocaleTimeString("zh-TW", { hour12: false, timeZone: TAIWAN_TIME_ZONE });

  app.innerHTML = `
    <section class="success-page">
      <article class="success-card">
        <div class="success-icon" aria-hidden="true">✓</div>
        <h1>簽署成功！</h1>
        <p class="success-subtitle">您的遊戲點數借支契約已成功簽署並保存。</p>

        <div class="success-divider"></div>

        <div class="success-info-grid">
          <div class="success-info-card">
            <span>合約編號</span>
            <strong>${escapeHtml(record.contractNumber)}</strong>
          </div>
          <div class="success-info-card">
            <span>簽署時間</span>
            <strong>${formatDisplayDate(signedDate)}</strong>
            <strong>${signedTime}</strong>
          </div>
        </div>

        <div class="success-divider"></div>

        <p class="success-hint">請立即檢視或下載合約副本妥善保管。</p>
        <div class="success-actions">
          <button class="primary-button" type="button" data-download-contract>檢視/下載合約</button>
          <button class="ghost-button" type="button" data-back-signing>返回首頁</button>
        </div>

        <p class="success-footer">
          本合約已自動保存至系統。甲方管理員可透過管理後台查看、搜尋及下載所有簽署紀錄。
        </p>
      </article>

      <aside class="success-reminder">
        <h2>重要提醒</h2>
        <p>✓ 請妥善保管下載的合約副本</p>
        <p>✓ 合約編號可用於日後查詢和對帳</p>
        <p>✓ 所有簽署紀錄已自動備份至系統</p>
      </aside>
    </section>
  `;

  app.querySelector("[data-download-contract]").addEventListener("click", () => {
    openContractWindow(record, true);
  });
  app.querySelector("[data-back-signing]").addEventListener("click", renderSigning);
}

function countInkPixels(ctx, canvas) {
  const { width, height } = canvas;
  if (!width || !height) return 0;

  const imageData = ctx.getImageData(0, 0, width, height);
  const { data } = imageData;
  let inkPixels = 0;

  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3];
    if (alpha < 20) continue;

    const red = data[index];
    const green = data[index + 1];
    const blue = data[index + 2];
    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;

    if (luminance < 80) {
      inkPixels += 1;
    }
  }

  return inkPixels;
}

function hasValidSignatureDataUrl(dataUrl) {
  return typeof dataUrl === "string" && dataUrl.startsWith("data:image/png;base64,") && dataUrl.length > 8000;
}

function createSignaturePad(canvas, options = {}) {
  const ctx = canvas.getContext("2d");
  let drawing = false;
  let lastPoint = null;
  let strokeDistance = 0;
  let activePointerId = null;

  function setupCanvas() {
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(Math.floor(rect.width * ratio), 1);
    canvas.height = Math.max(Math.floor(rect.height * ratio), 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#1f1d1b";
    drawBaseline();
    notifyValidity();
  }

  function drawBaseline() {
    const rect = canvas.getBoundingClientRect();
    ctx.save();
    ctx.strokeStyle = "#e8cda8";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(24, rect.height - 44);
    ctx.lineTo(rect.width - 24, rect.height - 44);
    ctx.stroke();
    ctx.restore();
  }

  function getPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function hasValidSignature() {
    return (
      strokeDistance >= SIGNATURE_MIN_STROKE_DISTANCE &&
      countInkPixels(ctx, canvas) >= SIGNATURE_MIN_INK_PIXELS
    );
  }

  function notifyValidity() {
    options.onValidityChange?.(hasValidSignature());
  }

  function start(event) {
    if (activePointerId !== null && activePointerId !== event.pointerId) return;
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    activePointerId = event.pointerId;
    drawing = true;
    lastPoint = getPoint(event);
    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
  }

  function move(event) {
    if (!drawing || activePointerId !== event.pointerId) return;
    event.preventDefault();
    const point = getPoint(event);
    if (lastPoint) {
      strokeDistance += Math.hypot(point.x - lastPoint.x, point.y - lastPoint.y);
    }
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPoint = point;
    notifyValidity();
  }

  function stop(event) {
    if (activePointerId !== null && event?.pointerId !== undefined && activePointerId !== event.pointerId) {
      return;
    }
    drawing = false;
    lastPoint = null;
    activePointerId = null;
    notifyValidity();
  }

  function clear() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    strokeDistance = 0;
    drawing = false;
    lastPoint = null;
    activePointerId = null;
    drawBaseline();
    notifyValidity();
  }

  setupCanvas();
  window.addEventListener("resize", setupCanvas);
  canvas.addEventListener("pointerdown", start);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", stop);
  canvas.addEventListener("pointerleave", stop);
  canvas.addEventListener("pointercancel", stop);

  return {
    clear,
    hasValidSignature,
    getDataUrl: () => canvas.toDataURL("image/png"),
  };
}

function renderAdmin() {
  app.innerHTML = "";
  app.appendChild(cloneTemplate("#admin-template"));

  const views = app.querySelectorAll("[data-admin-view]");
  const searchInput = app.querySelector("#contractSearch");
  const pageSizeSelect = app.querySelector("#pageSizeSelect");
  const tableBody = app.querySelector("#contractsTable");
  const emptyState = app.querySelector("#emptyState");
  const pagination = app.querySelector("#contractsPagination");
  const seedButton = app.querySelector("[data-seed-records]");
  const printButton = app.querySelector("[data-print-contract]");
  const adminUserForm = app.querySelector("#adminUserForm");
  const adminUsersTable = app.querySelector("#adminUsersTable");
  const adminUserMessage = app.querySelector("[data-admin-user-message]");
  let contracts = [];
  let selectedContract = null;
  let currentPage = 1;
  let pageSize = Number(pageSizeSelect.value);

  function showAdminView(viewName) {
    views.forEach((view) => {
      view.hidden = view.dataset.adminView !== viewName;
    });

    document.querySelectorAll("[data-admin-nav]").forEach((button) => {
      button.classList.toggle("active", button.dataset.adminNav === viewName);
    });

    if (viewName === "users") {
      loadAdminUsers();
    }
  }

  async function loadContracts() {
    tableBody.innerHTML = `<tr><td colspan="6">資料載入中...</td></tr>`;
    pagination.innerHTML = "";
    try {
      contracts = await fetchContracts(searchInput.value.trim());
      renderTable(contracts);
    } catch (error) {
      contracts = [];
      tableBody.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
      emptyState.style.display = "none";
      renderDetail(null);
    }
  }

  function renderTable(records) {
    const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * pageSize;
    const pageRecords = records.slice(start, start + pageSize);

    tableBody.innerHTML = pageRecords
      .map(
        (record) => `
          <tr>
            <td>${escapeHtml(record.contractNumber)}</td>
            <td>${escapeHtml(record.borrowerName)}</td>
            <td>${escapeHtml(record.identityNumber)}</td>
            <td>${formatCurrency(record.amount)}</td>
            <td>${formatDisplayDate(record.signedDate)}</td>
            <td>
              <div class="row-actions">
                <button class="icon-button" type="button" title="預覽電子合約" data-preview="${record.id}">👁</button>
                <button class="icon-button" type="button" title="打開 HTML" data-open="${record.id}">↗</button>
                <button class="icon-button" type="button" title="下載 PDF 合約" data-download="${record.id}">PDF</button>
              </div>
            </td>
          </tr>
        `,
      )
      .join("");

    emptyState.style.display = records.length ? "none" : "block";
    renderPagination(records.length, totalPages);

    if (!selectedContract || !records.some((record) => record.id === selectedContract.id)) {
      selectedContract = pageRecords[0] || null;
    }

    renderDetail(selectedContract);
  }

  function renderPagination(totalRecords, totalPages) {
    if (totalRecords <= pageSize) {
      pagination.innerHTML = totalRecords ? `<span>共 ${totalRecords} 筆</span>` : "";
      return;
    }

    const buttons = Array.from({ length: totalPages }, (_, index) => {
      const page = index + 1;
      return `<button class="page-button${page === currentPage ? " active" : ""}" type="button" data-page="${page}">${page}</button>`;
    }).join("");

    pagination.innerHTML = `
      <span>共 ${totalRecords} 筆，第 ${currentPage} / ${totalPages} 頁</span>
      <div class="page-buttons">${buttons}</div>
    `;
  }

  tableBody.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (!target) return;
    const id = target.dataset.preview || target.dataset.open || target.dataset.download;
    const record = contracts.find((item) => String(item.id) === String(id));
    if (!record) return;

    selectedContract = record;
    renderDetail(record);

    if (target.dataset.open) {
      openContractWindow(record);
    }

    if (target.dataset.download) {
      openContractWindow(record, true);
    }
  });

  searchInput.addEventListener("input", () => {
    currentPage = 1;
    selectedContract = null;
    loadContracts();
  });
  pageSizeSelect.addEventListener("change", () => {
    pageSize = Number(pageSizeSelect.value);
    currentPage = 1;
    selectedContract = null;
    renderTable(contracts);
  });
  pagination.addEventListener("click", (event) => {
    const target = event.target.closest("[data-page]");
    if (!target) return;
    currentPage = Number(target.dataset.page);
    selectedContract = null;
    renderTable(contracts);
  });
  seedButton.addEventListener("click", async () => {
    seedButton.disabled = true;
    await seedContracts().catch((error) => {
      alert(error.message);
    });
    selectedContract = null;
    await loadContracts();
    seedButton.disabled = false;
  });
  printButton.addEventListener("click", () => {
    if (selectedContract) openContractWindow(selectedContract, true);
  });

  adminUserForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(adminUserForm);
    const submitButton = adminUserForm.querySelector("button[type='submit']");
    submitButton.disabled = true;
    adminUserMessage.textContent = "新增中...";

    try {
      await createAdminUser({
        username: formData.get("username"),
        password: formData.get("password"),
      });
      adminUserForm.reset();
      adminUserMessage.textContent = "員工帳號已新增。";
      await loadAdminUsers();
    } catch (error) {
      adminUserMessage.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });

  adminUsersTable.addEventListener("click", async (event) => {
    const target = event.target.closest("[data-admin-action]");
    if (!target) return;
    const id = target.dataset.adminId;

    if (target.dataset.adminAction === "password") {
      const password = window.prompt("請輸入新密碼，至少 6 碼：");
      if (!password) return;

      try {
        await updateAdminPassword(id, password);
        adminUserMessage.textContent = "密碼已更新。";
      } catch (error) {
        adminUserMessage.textContent = error.message;
      }
      return;
    }

    if (target.dataset.adminAction === "delete") {
      if (!window.confirm("確定要刪除此後台帳號嗎？")) return;

      try {
        await deleteAdminUser(id);
        adminUserMessage.textContent = "帳號已刪除。";
        await loadAdminUsers();
      } catch (error) {
        adminUserMessage.textContent = error.message;
      }
    }
  });

  showAdminView("contracts");
  loadContracts();

  async function loadAdminUsers() {
    adminUsersTable.innerHTML = `<tr><td colspan="4">資料載入中...</td></tr>`;
    try {
      const users = await fetchAdminUsers();
      adminUsersTable.innerHTML = users
        .map(
          (user) => `
            <tr>
              <td>${escapeHtml(user.username)}</td>
              <td>${user.role === "super_admin" ? "總權限帳號" : "員工帳號"}</td>
              <td>${formatDisplayDate(String(user.createdAt).slice(0, 10))}</td>
              <td>
                <div class="row-actions">
                  <button class="ghost-button small-button" type="button" data-admin-action="password" data-admin-id="${user.id}">修改密碼</button>
                  <button class="ghost-button small-button danger-button" type="button" data-admin-action="delete" data-admin-id="${user.id}">刪除</button>
                </div>
              </td>
            </tr>
          `,
        )
        .join("");
    } catch (error) {
      adminUsersTable.innerHTML = `<tr><td colspan="4">${escapeHtml(error.message)}</td></tr>`;
    }
  }

  window.showAdminView = showAdminView;
}

function renderDetail(record) {
  const detail = app.querySelector("#contractDetail");
  if (!record) {
    detail.innerHTML = `<p class="empty-state" style="display:block;">請先選擇一筆合約。</p>`;
    return;
  }

  detail.innerHTML = `
    <div class="detail-item">
      <span>合約編號</span>
      <strong>${escapeHtml(record.contractNumber)}</strong>
    </div>
    <div class="detail-item">
      <span>借用人</span>
      <strong>${escapeHtml(record.borrowerName)}</strong>
    </div>
    <div class="detail-item">
      <span>身份證字號</span>
      <strong>${escapeHtml(record.identityNumber)}</strong>
    </div>
    <div class="detail-item">
      <span>合約金額</span>
      <strong>${formatCurrency(record.amount)}</strong>
    </div>
    <div class="detail-item">
      <span>簽屬日期</span>
      <strong>${formatDisplayDate(record.signedDate)}</strong>
    </div>
    <div class="detail-item">
      <span>電子簽名</span>
      <img class="signature-preview" src="${record.signatureImage}" alt="電子簽名預覽" />
    </div>
    <div class="detail-item">
      <span>協議內容</span>
      <div class="admin-contract-preview">
        ${renderContractAgreement(record)}
      </div>
    </div>
  `;
}

function renderContractAgreement(record) {
  return `
    <h3>遊戲點數服務協議（電子合約）</h3>
    <div class="contract-summary">
      <div class="contract-parties">
        <p>服務提供方（甲方）： 博富</p>
        <p>服務使用方（乙方）：${escapeHtml(record.borrowerName)}</p>
      </div>
      <h4>【乙方資料】</h4>
      <p>姓名：${escapeHtml(record.borrowerName)}</p>
      <p>合約生效日：${escapeHtml(record.effectiveDate)}</p>
      <p>合約金額：${formatCurrency(record.amount)} (相當於遊戲點數 500 點)</p>
      <p>身分證字號：${escapeHtml(record.identityNumber)}</p>
    </div>

    <h4>【合約內容】</h4>
    <h4>第一條｜服務點數</h4>
    <p>甲方同意提供乙方遊戲點數 500 點，乙方確認接受並依本協議使用之。</p>

    <h4>第二條｜點數價值</h4>
    <p>虛擬遊戲點數與新台幣比值為1:10。 舉例:遊戲點數1點兌換新台幣10元。</p>

    <h4>第三條｜交付方式</h4>
    <p>本協議第一條所載之服務遊戲點數，甲方以遊戲點數方式匯入乙方指定之遊戲帳戶，服務點數應全額交付乙方，以及相關費用另行支付。乙方確認收訖後，視為交付完成。</p>

    <h4>第四條｜結算方式</h4>
    <p>本服務期間自點數交付當日起算，至下一個週一止（若交付日為週一，則為次週週一），期滿後，如乙方申請展延，應經甲方同意，並就展延期間及費用另行約定。</p>

    <h4>第五條｜點數結算</h4>
    <p>乙方應自第四條所定之服務期間屆滿時，應如數返還第一條所載之服務點數或相對應價值的新台幣。 乙方未依約履行者，應負損害賠償責任（含但不限於相關費用、訴訟費用及律師費）。</p>

    <h4>第六條｜違約責任</h4>
    <p>乙方如未依本協議履行義務，甲方得定相當期限催告乙方履行；逾期仍未履行者，乙方應賠償甲方因此所生之損害及必要費用（包括但不限於訴訟費用及律師費用）。</p>

    <h4>第七條｜風險聲明</h4>
    <p>本服務屬娛樂性質，非投資、非存款，亦不保證任何收益或回報，相關風險由乙方自行承擔。</p>

    <h4>第八條｜使用規範</h4>
    <p>乙方不得從事下列行為： 套利、對壓或任何不當操作、使用多帳號規避規則、影響平台公平或異常使用行為。 如經查證違反，甲方得逕行限制帳號、凍結點數、終止服務，並立即進行結算。</p>

    <h4>第九條｜送達條款</h4>
    <p>雙方同意以通訊軟體（LINE）或乙方提供之聯絡資訊為通知方式，並視為合法送達。</p>

    <h4>第十條｜其他</h4>
    <p>本合約得以電子方式成立，具有與書面契約同等效力 本合約未盡事宜，依相關法令及誠信原則處理</p>

    <h4>第十一條｜確認與不可撤銷聲明</h4>
    <p>乙方確認已充分閱讀並理解本協議全部內容，並於清楚認知相關權利義務及風險情況下，自主同意使用本服務。 乙方不得以未詳閱、誤解內容、或事後主張判斷能力不足等理由，否認本協議之效力或拒絕履行相關義務。</p>

    <aside class="contract-note">
      <h4>法律風險提示：詐欺行為之法律責任</h4>
      <p>法律原則：若乙方以虛構理由取得點數或金錢、明知無法歸還，仍詐取他人財物，構成詐欺罪。</p>
      <p>常見行為態樣：</p>
      <ul>
        <li>以「先借後還」為名義，實則無意履行返還義務。</li>
        <li>取得點數或款項後，刻意規避聯繫、封鎖對方或否認借款事實。</li>
        <li>於不同平台重複進行類似行為，或使用虛假身份操作。</li>
      </ul>
      <p>法律後果：屬刑事案件，可處五年以下有期徒刑。 實務上若金額達數千至上萬元，警方多會受理報案。</p>
    </aside>
  `;
}

function seedRecords() {
  const records = readRecords();
  const examples = [
    ["C-2026-033", "飛俠", "Y389492111", 5000, "2026-05-07"],
    ["C-2026-032", "最終測試用戶", "A999777666", 5000, "2026-05-07"],
    ["C-2026-031", "測試用戶", "Z999888777", 5000, "2026-05-07"],
    ["C-2026-030", "韓打", "K556644987", 5000, "2026-05-08"],
    ["C-2026-029", "藍款", "A182829292", 5000, "2026-05-08"],
  ];

  const seeded = examples.map(([contractNumber, borrowerName, identityNumber, amount, signedDate], index) => ({
    id: `seed-${contractNumber}`,
    contractNumber,
    borrowerName,
    identityNumber,
    amount,
    effectiveDate: signedDate,
    signedDate,
    agreementText,
    signatureImage: createSignatureImage(borrowerName),
    createdAt: new Date(Date.now() - index * 60000).toISOString(),
  }));

  const unique = [...seeded, ...records].filter(
    (record, index, list) => list.findIndex((item) => item.contractNumber === record.contractNumber) === index,
  );
  writeRecords(unique);
}

function createSignatureImage(name) {
  const canvas = document.createElement("canvas");
  canvas.width = 420;
  canvas.height = 140;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#e8cda8";
  ctx.beginPath();
  ctx.moveTo(28, 100);
  ctx.lineTo(392, 100);
  ctx.stroke();
  ctx.fillStyle = "#1f1d1b";
  ctx.font = "42px Microsoft JhengHei, sans-serif";
  ctx.fillText(name, 92, 82);
  return canvas.toDataURL("image/png");
}

function openContractWindow(record, autoPrint = false) {
  const win = window.open("", "_blank");
  if (!win) return;
  const watermarkText = Array.from({ length: 8 }, () => `Bofu${record.contractNumber}`).join("   ");
  const watermarkLines = Array.from(
    { length: 18 },
    (_, index) =>
      `<span class="watermark-line" style="top:${index * 190 - 560}px;">${escapeHtml(watermarkText)}</span>`,
  ).join("");

  win.document.write(`
    <!doctype html>
    <html lang="zh-Hant">
      <head>
        <meta charset="UTF-8" />
        <title>${escapeHtml(record.contractNumber)} 電子合約</title>
        <style>
          body { font-family: "Microsoft JhengHei", Arial, sans-serif; color: #222; padding: 40px; line-height: 1.8; }
          .contract { position: relative; z-index: 1; max-width: 820px; margin: 0 auto; border: 1px solid #ddd; padding: 40px; background: #fff; overflow: hidden; }
          .watermark-layer { position: absolute; inset: 0; z-index: 2; overflow: hidden; pointer-events: none; }
          .watermark-line { position: absolute; left: -680px; display: block; width: 2200px; color: rgba(120,120,120,0.22); font-family: Arial, sans-serif; font-size: 32px; font-weight: 700; line-height: 1; letter-spacing: 1px; white-space: pre; transform: rotate(-45deg); transform-origin: center; }
          .contract-content { position: relative; z-index: 1; }
          h1 { text-align: center; }
          h3 { text-align: center; font-size: 28px; }
          .contract-summary { margin: 22px 0 30px; padding: 26px 0; border-top: 2px solid #f29a4b; border-bottom: 2px solid #f29a4b; }
          .contract-note { margin-top: 28px; padding: 16px 18px; border-left: 4px solid #d7d0c8; border-radius: 14px; background: #f6f3ef; color: #827b73; font-size: 13px; }
          img { width: 280px; height: 100px; object-fit: contain; border: 1px solid #ddd; }
        </style>
      </head>
      <body>
        <article class="contract">
          <div class="watermark-layer" aria-hidden="true">${watermarkLines}</div>
          <div class="contract-content">
            ${renderContractAgreement(record)}
            <p>合約編號：${escapeHtml(record.contractNumber)}</p>
            <p>簽屬日期：${formatDisplayDate(record.signedDate)}</p>
            <h2>乙方電子簽名</h2>
            <img src="${record.signatureImage}" alt="乙方電子簽名" />
          </div>
        </article>
        ${autoPrint ? "<script>window.print();</script>" : ""}
      </body>
    </html>
  `);
  win.document.close();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

if (document.body.dataset.page === "admin") {
  const menuToggle = document.querySelector("#menuToggle");
  const adminMenu = document.querySelector("#adminMenu");
  const menuClose = document.querySelector("#menuClose");
  const menuOverlay = document.querySelector("#menuOverlay");
  const adminUsersNav = document.querySelector("[data-admin-nav='users']");

  fetchCurrentAdmin()
    .then((admin) => {
      if (admin.role !== "super_admin") {
        adminUsersNav?.remove();
      }
    })
    .catch(() => {});

  function setMenuOpen(isOpen) {
    adminMenu.classList.toggle("open", isOpen);
    menuOverlay.hidden = !isOpen;
    document.body.classList.toggle("menu-open", isOpen);
    menuToggle?.setAttribute("aria-expanded", String(isOpen));
  }

  menuToggle?.addEventListener("click", () => {
    setMenuOpen(!adminMenu.classList.contains("open"));
  });
  menuClose?.addEventListener("click", () => setMenuOpen(false));
  menuOverlay?.addEventListener("click", () => setMenuOpen(false));

  adminMenu?.addEventListener("click", async (event) => {
    const target = event.target.closest("[data-admin-nav]");
    if (!target) return;

    setMenuOpen(false);

    if (target.dataset.adminNav === "logout") {
      await logoutAdmin().catch(() => {});
      window.location.href = "/login.html";
      return;
    }

    window.showAdminView?.(target.dataset.adminNav);
  });
  renderAdmin();
} else {
  renderSigning();
}
