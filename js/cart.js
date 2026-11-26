"use strict";

(function () {
  const content = document.querySelector("main.page-content");
  if (!content || window.location.pathname.split("/").pop() !== "cart.html") return;
  const getCart = () => window.madarGetCart ? window.madarGetCart() : [];
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);

  function render() {
    const cart = getCart();
    const subtotal = cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0);
    if (!cart.length) {
      content.innerHTML = `
        <p class="eyebrow">طلبك</p><h1>سلة التسوق</h1>
        <div class="store-empty-state"><span aria-hidden="true">◇</span><h3>سلتك فارغة حالياً</h3><p>أضف منتجاتك المفضلة لتظهر هنا.</p></div>
        <a class="button" href="products.html">تصفح المنتجات</a>
      `;
      return;
    }

    content.innerHTML = `
      <p class="eyebrow">طلبك</p><h1>سلة التسوق</h1>
      <div class="cart-layout">
        <div class="cart-items">${cart.map(item => `
          <article class="cart-item">
            <img src="${escapeHtml(item.image || "")}" alt="">
            <div><h3>${escapeHtml(item.name)}</h3><p>${Number(item.price).toFixed(2)} ر.س</p></div>
            <div class="qty-controls">
              <button type="button" data-action="decrease" data-id="${Number(item.productId)}" aria-label="تقليل الكمية">−</button>
              <span>${Number(item.quantity)}</span>
              <button type="button" data-action="increase" data-id="${Number(item.productId)}" aria-label="زيادة الكمية">+</button>
              <button type="button" data-action="remove" data-id="${Number(item.productId)}">حذف</button>
            </div>
            <strong>${(Number(item.price) * Number(item.quantity)).toFixed(2)} ر.س</strong>
          </article>
        `).join("")}</div>
        <aside class="cart-summary">
          <h2>ملخص الطلب</h2>
          <div class="summary-row"><span>المجموع</span><strong>${subtotal.toFixed(2)} ر.س</strong></div>
          <p>تُحسب رسوم التوصيل عند إتمام الطلب.</p>
          <a class="button" href="checkout.html">إتمام الطلب</a>
        </aside>
      </div>
    `;
    content.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => {
      const cart = getCart();
      const item = cart.find(entry => Number(entry.productId) === Number(button.dataset.id));
      if (!item) return;
      if (button.dataset.action === "increase") item.quantity += 1;
      if (button.dataset.action === "decrease") item.quantity -= 1;
      if (button.dataset.action === "remove") item.quantity = 0;
      window.madarSaveCart(cart.filter(entry => entry.quantity > 0));
      render();
    }));
  }

  window.addEventListener("madar:cart-updated", render);
  render();
})();
