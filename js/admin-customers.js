(() => {
  const form = document.querySelector("[data-customer-filters]");
  const rows = document.querySelector("[data-customers-rows]");
  if (!form || !rows) return;

  const searchInput = form.querySelector("[data-customer-search]");
  const verificationSelect = form.querySelector("[data-customer-verification]");
  const citySelect = form.querySelector("[data-customer-city]");
  const ordersSelect = form.querySelector("[data-customer-orders-filter]");
  const dateFromInput = form.querySelector("[data-customer-date-from]");
  const dateToInput = form.querySelector("[data-customer-date-to]");
  const dateFromLabel = document.querySelector('[data-customer-date-label="from"]');
  const dateToLabel = document.querySelector('[data-customer-date-label="to"]');
  const pageSizeSelect = document.querySelector("[data-customer-page-size]");
  const statusMessage = document.querySelector("[data-customers-status]");
  const rangeLabel = document.querySelector("[data-customers-range]");
  const pageButtons = document.querySelector("[data-customers-page-buttons]");
  const previousButton = document.querySelector("[data-customers-prev]");
  const nextButton = document.querySelector("[data-customers-next]");
  const refreshButtons = document.querySelectorAll("[data-customers-refresh]");
  const menuButton = document.querySelector("[data-customers-menu]");
  const sidebarFilters = document.querySelectorAll("[data-customer-sidebar-filter]");

  const numberFormat = new Intl.NumberFormat("en-US");
  const currencyFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

  const state = {
    page: 1,
    search: "",
    verification: "all",
    city: "all",
    orders: "all",
    dateFrom: "",
    dateTo: "",
    pageSize: Number(pageSizeSelect?.value) || 5
  };

  let latestRequest = 0;
  let searchTimer;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function formatDate(value) {
    if (value === null || value === undefined || value === "") return "—";
    return escapeHtml(String(value).slice(0, 10));
  }

  function formatTime(value) {
    const timestamp = Number(value);
    if (!Number.isFinite(timestamp) || timestamp <= 0) return "—";
    const parts = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    }).formatToParts(new Date(timestamp));
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    const period = parts.find((part) => part.type === "dayPeriod")?.value;
    return `${hour}:${minute} ${period === "AM" ? "ص" : "م"}`;
  }

  function showMessage(message) {
    if (!statusMessage) return;
    statusMessage.textContent = message;
    statusMessage.hidden = !message;
  }

  function updateDateLabel(input, label, placeholder) {
    if (label) label.textContent = input.value || placeholder;
  }

  function syncSidebarFilter() {
    let activeFilter = "all";
    if (state.verification !== "all") {
      activeFilter = state.verification;
    } else if (state.orders !== "all") {
      activeFilter = `orders-${state.orders}`;
    }
    sidebarFilters.forEach((filter) => {
      filter.checked = filter.value === activeFilter;
    });
  }

  function renderRows(users, page, pageSize) {
    if (!Array.isArray(users) || !users.length) {
      rows.innerHTML = '<tr><td class="customers-table-message" colspan="10">لا توجد حسابات تطابق عوامل البحث.</td></tr>';
      return;
    }

    rows.innerHTML = users.map((user, index) => {
      const name = user.name || user.username || "—";
      const verified = Number(user.email_verified) === 1;
      const verificationClass = verified ? "" : " unverified";
      const verificationText = verified ? "موثق" : "غير موثق";
      const purchases = Number(user.purchases_total) || 0;

      return `
        <tr>
          <td><span class="customers-row-number">${numberFormat.format((page - 1) * pageSize + index + 1)}</span></td>
          <td><span class="customer-name">${escapeHtml(name)}</span></td>
          <td dir="ltr">${escapeHtml(user.email || "—")}</td>
          <td dir="ltr">${escapeHtml(user.phone || "—")}</td>
          <td dir="ltr">—</td>
          <td>${escapeHtml(user.latest_city || "—")}</td>
          <td><strong class="customers-purchases">${currencyFormat.format(purchases)} ريال</strong></td>
          <td>${formatDate(user.created_at)}</td>
          <td>${formatTime(user.last_login)}</td>
          <td><span class="customer-verification${verificationClass}"><i aria-hidden="true"></i>${verificationText}</span></td>
        </tr>`;
    }).join("");
  }

  function renderStats(stats = {}) {
    const values = [
      ["[data-customers-total]", stats.totalCustomers],
      ["[data-customers-orders]", stats.totalOrders],
      ["[data-customers-new-month]", stats.newThisMonth],
      ["[data-customers-new-today]", stats.newToday]
    ];
    values.forEach(([selector, value]) => {
      const element = document.querySelector(selector);
      if (element) element.textContent = numberFormat.format(Number(value) || 0);
    });
  }

  function renderRegions(regions) {
    if (!citySelect) return;
    const availableRegions = Array.isArray(regions) ? regions : [];
    if (state.city !== "all" && !availableRegions.includes(state.city)) {
      state.city = "all";
    }
    citySelect.innerHTML = [
      '<option value="all">جميع المناطق</option>',
      ...availableRegions.map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`)
    ].join("");
    citySelect.value = state.city;
  }

  function renderPageButtons(totalPages, currentPage) {
    if (!pageButtons) return;
    const safeTotal = Math.max(1, Number(totalPages) || 1);
    const firstPage = Math.max(1, Math.min(currentPage - 2, safeTotal - 4));
    const lastPage = Math.min(safeTotal, firstPage + 4);
    const pages = [];
    for (let page = firstPage; page <= lastPage; page += 1) pages.push(page);
    pageButtons.innerHTML = pages.map((page) => `
      <button type="button" data-customers-page-number="${page}"${page === currentPage ? ' class="active" aria-current="page"' : ""}>
        ${numberFormat.format(page)}
      </button>
    `).join("");
  }

  async function loadCustomers() {
    const requestId = ++latestRequest;
    showMessage("");
    rows.innerHTML = '<tr><td class="customers-table-message" colspan="10">جارٍ تحميل بيانات العملاء...</td></tr>';
    refreshButtons.forEach((button) => { button.disabled = true; });

    const parameters = new URLSearchParams({
      page: String(state.page),
      pageSize: String(state.pageSize),
      search: state.search,
      verification: state.verification,
      city: state.city,
      orders: state.orders,
      dateFrom: state.dateFrom,
      dateTo: state.dateTo
    });

    try {
      const response = await fetch(`/api/admin/users?${parameters}`, {
        credentials: "same-origin",
        headers: { Accept: "application/json" }
      });

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("استجابة الخادم ليست JSON. تأكد من تشغيل server.js على المنفذ 3000.");
      }

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "تعذر تحميل بيانات العملاء.");
      }
      if (requestId !== latestRequest) return;

      renderRegions(result.regions);
      renderRows(result.users, result.page, result.pageSize);
      renderStats(result.stats);

      const total = Number(result.total) || 0;
      const currentPage = Number(result.page) || 1;
      const currentSize = Number(result.pageSize) || state.pageSize;
      const totalPages = Math.max(1, Number(result.totalPages) || 1);
      const first = total ? (currentPage - 1) * currentSize + 1 : 0;
      const last = Math.min(currentPage * currentSize, total);

      if (rangeLabel) {
        rangeLabel.textContent = `عرض ${numberFormat.format(first)}–${numberFormat.format(last)} من ${numberFormat.format(total)} عميل`;
      }

      renderPageButtons(totalPages, currentPage);
      if (previousButton) previousButton.disabled = currentPage <= 1;
      if (nextButton) nextButton.disabled = currentPage >= totalPages;
      state.page = currentPage;
    } catch (error) {
      if (requestId !== latestRequest) return;
      rows.innerHTML = '<tr><td class="customers-table-message" colspan="10">تعذر تحميل قائمة العملاء.</td></tr>';
      showMessage(error.message || "تعذر تحميل بيانات العملاء.");
    } finally {
      if (requestId === latestRequest) {
        refreshButtons.forEach((button) => { button.disabled = false; });
      }
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    state.search = searchInput?.value.trim() || "";
    state.page = 1;
    loadCustomers();
  });

  searchInput?.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.search = searchInput.value.trim();
      state.page = 1;
      loadCustomers();
    }, 250);
  });

  verificationSelect?.addEventListener("change", () => {
    state.verification = verificationSelect.value;
    syncSidebarFilter();
    state.page = 1;
    loadCustomers();
  });

  sidebarFilters.forEach((filter) => {
    filter.addEventListener("change", () => {
      if (filter.value === "all") {
        state.verification = "all";
        state.orders = "all";
      } else if (filter.value.startsWith("orders-")) {
        state.verification = "all";
        state.orders = filter.value.slice("orders-".length);
      } else {
        state.verification = filter.value;
        state.orders = "all";
      }
      if (verificationSelect) verificationSelect.value = state.verification;
      if (ordersSelect) ordersSelect.value = state.orders;
      syncSidebarFilter();
      state.page = 1;
      loadCustomers();
    });
  });

  citySelect?.addEventListener("change", () => {
    state.city = citySelect.value;
    state.page = 1;
    loadCustomers();
  });

  ordersSelect?.addEventListener("change", () => {
    state.orders = ordersSelect.value;
    syncSidebarFilter();
    state.page = 1;
    loadCustomers();
  });

  dateFromInput?.addEventListener("change", () => {
    state.dateFrom = dateFromInput.value;
    updateDateLabel(dateFromInput, dateFromLabel, "من تاريخ...");
    state.page = 1;
    loadCustomers();
  });

  dateToInput?.addEventListener("change", () => {
    state.dateTo = dateToInput.value;
    updateDateLabel(dateToInput, dateToLabel, "إلى تاريخ...");
    state.page = 1;
    loadCustomers();
  });

  pageSizeSelect?.addEventListener("change", () => {
    state.pageSize = Number(pageSizeSelect.value) || 5;
    state.page = 1;
    loadCustomers();
  });

  previousButton?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      loadCustomers();
    }
  });

  nextButton?.addEventListener("click", () => {
    state.page += 1;
    loadCustomers();
  });

  pageButtons?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-customers-page-number]");
    if (!button) return;
    state.page = Number(button.dataset.customersPageNumber) || 1;
    loadCustomers();
  });

  refreshButtons.forEach((button) => {
    button.addEventListener("click", () => loadCustomers());
  });

  menuButton?.addEventListener("click", () => {
    const hidden = document.body.classList.toggle("customers-sidebar-hidden");
    menuButton.setAttribute("aria-expanded", String(!hidden));
  });

  loadCustomers();
})();