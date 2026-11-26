"use strict";

(function () {
  let allPublishedProducts = [];

  function renderProducts(list) {
    const container = document.getElementById("productsContainer");
    const emptyState = document.getElementById("storeEmptyState");
    const searchEmpty = document.getElementById("searchEmpty");

    if (!container) return;

    if (allPublishedProducts.length === 0) {
      if (emptyState) emptyState.hidden = false;
      if (searchEmpty) searchEmpty.hidden = true;
      container.innerHTML = "";
      return;
    }

    if (emptyState) emptyState.hidden = true;

    if (list.length === 0) {
      if (searchEmpty) searchEmpty.hidden = false;
      container.innerHTML = "";
      return;
    }

    if (searchEmpty) searchEmpty.hidden = true;

    container.innerHTML = list.map(p => {
      const price = Number(p.price) || 0;
      const oldPrice = Math.round(price * 1.15);
      const badgeLabel = Number(p.is_promo) === 1 && p.promo_text ? p.promo_text : "-15%";

      return `
        <article class="exact-product-card">
          <button type="button" class="exact-wish-btn" aria-label="إضافة للمفضلة">♡</button>
          <span class="exact-discount-badge">${badgeLabel}</span>

          <a class="exact-prod-img" href="pages/product.html?id=${p.id}">
            <img src="${p.image || "assets/images/category-electronics.jpg"}" alt="${p.name}">
          </a>

          <div class="exact-prod-body">
            <h3>${p.name}</h3>
            <div class="exact-prod-rating">
              <span>★ 4.8</span>
              <small>(4.8)</small>
            </div>
            <div class="exact-prod-price">
              <strong>${price.toLocaleString("en-US")} ريال</strong>
              ${Number(p.is_promo) === 1 ? `<del>${oldPrice.toLocaleString("en-US")}</del>` : ""}
            </div>
            <button
              type="button"
              class="exact-add-cart add-to-cart-btn"
              data-product-id="${p.id}"
              data-id="${p.id}"
              data-name="${p.name}"
              data-price="${price}"
              data-image="${p.image || "assets/images/category-electronics.jpg"}"
            >🛒 أضف للسلة</button>
          </div>
        </article>
      `;
    }).join("");
  }

  async function loadPublishedProducts() {
    const container = document.getElementById("productsContainer");
    if (!container) return;

    try {
      const res = await fetch("/api/products");
      if (!res.ok) throw new Error("تعذر جلب المنتجات");

      const data = await res.json();
      allPublishedProducts = Array.isArray(data?.products) ? data.products : [];
      renderProducts(allPublishedProducts);
    } catch (err) {
      console.error("تعذر تحميل المنتجات النشطة:", err);
      renderProducts([]);
    }
  }

  function initSearch() {
    const form = document.getElementById("searchForm");
    const input = document.getElementById("searchInput");
    if (!form || !input) return;

    const filterNow = () => {
      const term = input.value.trim().toLowerCase();
      if (!term) {
        renderProducts(allPublishedProducts);
        return;
      }
      const matched = allPublishedProducts.filter(
        p =>
          String(p.name || "").toLowerCase().includes(term) ||
          String(p.category || "").toLowerCase().includes(term)
      );
      renderProducts(matched);
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      filterNow();
    });

    input.addEventListener("input", filterNow);
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadPublishedProducts();
    initSearch();
  });
})();