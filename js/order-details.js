"use strict";

(function () {
  const main = document.querySelector("[data-order-details]");
  const orderId = new URLSearchParams(window.location.search).get("id");
  if (!main) return;
  if (!orderId) {
    main.textContent = "لم يتم تحديد رقم الطلب.";
    return;
  }
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);

  fetch(`/api/orders/${encodeURIComponent(orderId)}`, { credentials: "same-origin" })
    .then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "تعذر تحميل الطلب.");
      const order = data.order;
      const items = order.items.map(item => `
        <article class="order-detail-item">
          ${item.image ? `<img src="${escapeHtml(item.image)}" alt="">` : ""}
          <div><strong>${escapeHtml(item.name)}</strong><p>الكمية: ${Number(item.quantity)}</p></div>
          <b>${Number(item.line_total).toFixed(2)} ر.س</b>
        </article>
      `).join("");
      const coordinates = order.latitude == null ? "لم يتم تحديد موقع على الخريطة." :
        `<a target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(order.latitude)}&mlon=${encodeURIComponent(order.longitude)}#map=16/${encodeURIComponent(order.latitude)}/${encodeURIComponent(order.longitude)}">عرض موقع التوصيل على الخريطة</a>`;
      main.innerHTML = `
        <p class="eyebrow">تفاصيل الطلب</p><h1>الطلب #${escapeHtml(order.id)}</h1>
        <p>الحالة: <strong>${escapeHtml(order.status)}</strong></p>
        <section class="customer-account-section"><h2>المنتجات</h2>${items}</section>
        <section class="customer-account-section"><h2>عنوان التوصيل</h2>
          <p>${escapeHtml(order.customer_name)} · ${escapeHtml(order.phone)}</p>
          <p>${escapeHtml(order.city)}، ${escapeHtml(order.neighborhood)}، ${escapeHtml(order.address)}</p>
          <p>${coordinates}</p>
        </section>
        <section class="customer-account-section">
          <div class="summary-row"><span>المنتجات</span><strong>${Number(order.subtotal).toFixed(2)} ر.س</strong></div>
          <div class="summary-row"><span>التوصيل</span><strong>${Number(order.shipping).toFixed(2)} ر.س</strong></div>
          <div class="summary-row"><span>الإجمالي</span><strong>${Number(order.total).toFixed(2)} ر.س</strong></div>
        </section>
      `;
    })
    .catch(error => {
      console.error("Could not load customer order:", error);
      main.textContent = error.message;
    });
})();
