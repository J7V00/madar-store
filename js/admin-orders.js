"use strict";

(function () {
  const container = document.querySelector("[data-admin-orders]");
  if (!container) return;

  const statusEl = document.querySelector("[data-admin-orders-status]");
  const totalEl = document.querySelector("[data-orders-total]");
  const newEl = document.querySelector("[data-orders-new]");
  const completedEl = document.querySelector("[data-orders-completed]");
  const revenueEl = document.querySelector("[data-orders-revenue]");

  const searchInput = document.querySelector("[data-orders-search]");
  const globalSearchInput = document.querySelector("[data-orders-search-global]");
  const statusFilter = document.querySelector("[data-orders-status-filter]");
  const refreshBtn = document.querySelector("[data-orders-refresh]");

  const STATUS_OPTIONS = ["طلب جديد", "قيد التجهيز", "تم الشحن", "مكتمل", "ملغي"];
  let allOrders = [];

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[ch]);
  }

  function showStatus(message, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.toggle("status-error", isError);
    statusEl.hidden = false;
    window.clearTimeout(showStatus._timer);
    showStatus._timer = window.setTimeout(() => {
      statusEl.hidden = true;
    }, 4500);
  }

  function updateStats(orders) {
    const total = orders.length;
    const newlyCreated = orders.filter((o) => o.status === "طلب جديد").length;
    const completed = orders.filter((o) => o.status === "مكتمل").length;
    const revenue = orders
      .filter((o) => o.status !== "ملغي")
      .reduce((sum, o) => sum + (Number(o.total) || 0), 0);

    if (totalEl) totalEl.textContent = total;
    if (newEl) newEl.textContent = newlyCreated;
    if (completedEl) completedEl.textContent = completed;
    if (revenueEl) revenueEl.textContent = `${revenue.toLocaleString("en-US", { maximumFractionDigits: 0 })} ريال`;
  }

  function formatItems(items) {
    if (!Array.isArray(items) || items.length === 0) {
      return '<span style="color:#7a8290;">لا توجد تفاصيل منتجات</span>';
    }
    return items
      .map((item) => `${escapeHtml(item.product_name)} × ${Number(item.quantity) || 1}`)
      .join(" ، ");
  }

  function renderOrders() {
    const q = String(searchInput?.value || globalSearchInput?.value || "")
      .trim()
      .toLowerCase();
    const selectedStatus = statusFilter?.value || "all";

    const filtered = allOrders.filter((order) => {
      if (selectedStatus !== "all" && order.status !== selectedStatus) {
        return false;
      }
      if (q) {
        const itemsText = Array.isArray(order.items)
          ? order.items.map((i) => i.product_name).join(" ")
          : "";
        const hay = `${order.id} ${order.customer_name} ${order.phone} ${order.city} ${itemsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="products-empty-state">
          <span>🛒</span>
          <h2>لا توجد طلبات مطابقة</h2>
          <p>ستظهر هنا جميع طلبات العملاء فور إتمامها في المتجر.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <table class="customers-table">
        <thead>
          <tr>
            <th>رقم الطلب</th>
            <th>العميل</th>
            <th>الجوال والمدينة</th>
            <th>المنتجات المطلوبة</th>
            <th>الإجمالي</th>
            <th>حالة الطلب</th>
            <th>التاريخ</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((order) => {
              const date = order.created_at ? new Date(order.created_at) : null;
              const displayDate =
                date && !Number.isNaN(date.getTime())
                  ? date.toLocaleDateString("ar-SA", {
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit"
                    })
                  : "—";

              return `
                <tr>
                  <td><a href="order-details.html?id=${encodeURIComponent(order.id)}" style="color:#0b96da;font-weight:700;">#${escapeHtml(order.id)}</a></td>
                  <td><span class="customer-name">${escapeHtml(order.customer_name)}</span></td>
                  <td>${escapeHtml(order.phone || "—")} · ${escapeHtml(order.city || "—")}</td>
                  <td style="white-space:normal; max-width:260px;">${formatItems(order.items)}</td>
                  <td class="customers-purchases">${Number(order.total || 0).toFixed(2)} ريال</td>
                  <td>
                    <select data-order-status-select="${escapeHtml(order.id)}" style="padding:4px 8px;border-radius:8px;border:1px solid #d5dce6;background:#fff;font:inherit;font-size:.6rem;font-weight:700;">
                      ${STATUS_OPTIONS.map(
                        (st) =>
                          `<option value="${escapeHtml(st)}" ${order.status === st ? "selected" : ""}>${escapeHtml(st)}</option>`
                      ).join("")}
                    </select>
                  </td>
                  <td>${escapeHtml(displayDate)}</td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    `;
  }

  async function loadOrders() {
    if (refreshBtn) refreshBtn.disabled = true;
    try {
      const response = await fetch("/api/admin/orders", {
        credentials: "same-origin"
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "تعذر تحميل الطلبات.");
      }
      allOrders = Array.isArray(data.orders) ? data.orders : [];
      updateStats(allOrders);
      renderOrders();
    } catch (error) {
      container.innerHTML = `<p class="products-grid-message">${escapeHtml(error.message)}</p>`;
      showStatus(error.message, true);
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  container.addEventListener("change", async (event) => {
    const select = event.target.closest("[data-order-status-select]");
    if (!select) return;

    const orderId = select.getAttribute("data-order-status-select");
    const newStatus = select.value;
    select.disabled = true;

    try {
      const response = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "تعذر تحديث حالة الطلب.");
      }

      const target = allOrders.find((o) => String(o.id) === String(orderId));
      if (target) target.status = newStatus;
      updateStats(allOrders);
      showStatus(`تم تحديث حالة الطلب #${orderId} إلى "${newStatus}".`);
    } catch (error) {
      showStatus(error.message, true);
      loadOrders();
    } finally {
      select.disabled = false;
    }
  });

  if (searchInput && globalSearchInput) {
    searchInput.addEventListener("input", () => {
      globalSearchInput.value = searchInput.value;
      renderOrders();
    });
    globalSearchInput.addEventListener("input", () => {
      searchInput.value = globalSearchInput.value;
      renderOrders();
    });
  } else {
    searchInput?.addEventListener("input", renderOrders);
    globalSearchInput?.addEventListener("input", renderOrders);
  }

  statusFilter?.addEventListener("change", renderOrders);
  refreshBtn?.addEventListener("click", loadOrders);

  loadOrders();
})();