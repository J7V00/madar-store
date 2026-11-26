"use strict";

(function () {
  const mainContent = document.querySelector("main.page-content") || document.querySelector("main");
  if (!mainContent) return;
  const pageName = window.location.pathname.split("/").pop();
  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get("id");

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function productCard(product) {
    const image = escapeHtml(product.image || "");
    return `
      <article class="product-card" data-name="${escapeHtml(product.name)}">
        <a class="product-image" href="product-details.html?id=${encodeURIComponent(product.id)}">
          ${image ? `<img src="${image}" alt="${escapeHtml(product.name)}">` : '<span class="product-image-placeholder" aria-hidden="true">مَدار</span>'}
        </a>
        <div class="product-info">
          <div class="product-title"><h3>${escapeHtml(product.name)}</h3></div>
          <p>${escapeHtml(product.description)}</p>
          <div class="price-row"><strong>${Number(product.price).toFixed(2)} ر.س</strong><span>متوفر: ${Number(product.quantity)}</span></div>
          <button class="add-to-cart" type="button" data-product-id="${product.id}" data-product-name="${escapeHtml(product.name)}" data-product-price="${product.price}" data-product-image="${image}">أضف إلى السلة <span>🛒</span></button>
        </div>
      </article>
    `;
  }

  const category = params.get("name") || "";
  const query = params.get("q") || "";
  const endpoint = requestedId
    ? `/api/products?id=${encodeURIComponent(requestedId)}`
    : `/api/products?${new URLSearchParams({ category, q: query })}`;

  fetch(endpoint, { credentials: "same-origin" })
    .then(async response => {
      if (!response.ok) throw new Error("تعذر تحميل المنتجات المنشورة.");
      const data = await response.json();
      if (pageName === "product-details.html") {
        const product = data.products.find(item => String(item.id) === requestedId);
        if (!product) {
          mainContent.innerHTML = '<p class="eyebrow">تفاصيل المنتج</p><h1>المنتج غير متاح</h1><p>ربما لم يعد منشوراً أو نفدت كميته.</p><a class="button" href="products.html">العودة إلى المنتجات</a>';
          return;
        }
        const image = escapeHtml(product.image || "");
        mainContent.innerHTML = `
          <p class="eyebrow">${escapeHtml(product.category)}</p>
          <h1>${escapeHtml(product.name)}</h1>
          ${image ? `<img class="product-detail-image" src="${image}" alt="${escapeHtml(product.name)}">` : ""}
          <p>${escapeHtml(product.description)}</p>
          <p class="product-detail-price">${Number(product.price).toFixed(2)} ر.س</p>
          <p>الكمية المتاحة: ${Number(product.quantity)}</p>
          <button class="button add-to-cart" type="button" data-product-id="${product.id}" data-product-name="${escapeHtml(product.name)}" data-product-price="${product.price}" data-product-image="${image}">أضف إلى السلة</button>
        `;
        return;
      }

      const listing = document.createElement("section");
      listing.className = "products-grid published-products-grid";
      if (data.products.length) {
        listing.innerHTML = data.products.map(productCard).join("");
      } else {
        listing.innerHTML = '<div class="store-empty-state"><span aria-hidden="true">◇</span><h3>لا توجد منتجات حالياً</h3><p>ستظهر المنتجات هنا بمجرد إضافتها من إدارة المتجر.</p></div>';
      }
      mainContent.appendChild(listing);
    })
    .catch(error => {
      console.error("Could not load published products:", error);
      const message = document.createElement("p");
      message.className = "status-message status-error";
      message.textContent = "تعذر تحميل المنتجات حالياً. يرجى تحديث الصفحة.";
      mainContent.appendChild(message);
    });
})();
