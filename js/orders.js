"use strict";

(function () {
  const form = document.querySelector("[data-track-order-form]");
  if (!form) return;
  const status = document.querySelector("[data-track-status]");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    status.hidden = true;
    const orderId = form.elements["order-number"].value.trim();
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
        credentials: "same-origin"
      });
      const data = await response.json();
      if (response.status === 401) {
        window.location.replace("/auth/login.html");
        return;
      }
      if (!response.ok) throw new Error(data.error || "تعذر العثور على الطلب.");
      status.innerHTML = "";
      const link = document.createElement("a");
      link.href = `order-details.html?id=${encodeURIComponent(data.order.id)}`;
      link.textContent = `الطلب #${data.order.id} — الحالة: ${data.order.status}. عرض التفاصيل`;
      status.appendChild(link);
      status.hidden = false;
    } catch (error) {
      status.textContent = error instanceof TypeError ? "تعذر الاتصال بالخادم." : error.message;
      status.hidden = false;
    }
  });
})();
