"use strict";

(function () {
  const reference = document.querySelector("[data-success-order]");
  const orderId = new URLSearchParams(window.location.search).get("id");
  if (!reference) return;
  if (!orderId) {
    reference.textContent = "لا يوجد رقم طلب لعرضه.";
    return;
  }
  fetch(`/api/orders/${encodeURIComponent(orderId)}`, { credentials: "same-origin" })
    .then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "تعذر تحميل بيانات الطلب.");
      reference.textContent = `رقم الطلب: ${data.order.id} · الإجمالي: ${Number(data.order.total).toFixed(2)} ر.س`;
    })
    .catch(error => {
      console.error("Could not load confirmed order:", error);
      reference.textContent = "تم تسجيل الطلب. يمكنك مراجعة تفاصيله من حسابك.";
    });
})();
