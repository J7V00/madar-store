"use strict";

(function () {
  const grid = document.querySelector("[data-products-grid]");
  if (!grid) return;

  const totalEl = document.querySelector("[data-products-total]");
  const publishedEl = document.querySelector("[data-products-published]");
  const draftsEl = document.querySelector("[data-products-drafts]");
  const lowStockEl = document.querySelector("[data-products-low-stock]");
  const statusEl = document.querySelector("[data-products-status]");

  const globalSearchInput = document.querySelector("[data-product-search-global]");
  const filterSearchInput = document.querySelector("[data-product-search]");
  const categorySelect = document.querySelector("[data-product-category]");
  const statusSelect = document.querySelector("[data-product-status-filter]");
  const refreshBtn = document.querySelector("[data-products-refresh]");

  let allProducts = [];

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

  function updateStats(products) {
    const total = products.length;
    const published = products.filter((p) => Number(p.published) === 1).length;
    const drafts = total - published;
    const lowStock = products.filter((p) => Number(p.quantity) <= 5).length;

    if (totalEl) totalEl.textContent = total;
    if (publishedEl) publishedEl.textContent = published;
    if (draftsEl) draftsEl.textContent = drafts;
    if (lowStockEl) lowStockEl.textContent = lowStock;
  }

  function populateCategories(products) {
    if (!categorySelect) return;
    const current = categorySelect.value;
    const categories = Array.from(
      new Set(products.map((p) => String(p.category || "").trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, "ar"));

    categorySelect.innerHTML =
      '<option value="">جميع الأقسام</option>' +
      categories
        .map((cat) => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`)
        .join("");

    if (categories.includes(current)) {
      categorySelect.value = current;
    }
  }

  function renderProducts() {
    const q = String(filterSearchInput?.value || globalSearchInput?.value || "")
      .trim()
      .toLowerCase();
    const selectedCategory = categorySelect?.value || "";
    const selectedStatus = statusSelect?.value || "all";

    const filtered = allProducts.filter((product) => {
      if (q) {
        const hay = `${product.name || ""} ${product.description || ""} ${product.category || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (selectedCategory && product.category !== selectedCategory) {
        return false;
      }
      const isPublished = Number(product.published) === 1;
      if (selectedStatus === "published" && !isPublished) return false;
      if (selectedStatus === "draft" && isPublished) return false;
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="products-empty-state">
          <span>▣</span>
          <h2>لا توجد منتجات مطابقة</h2>
          <p>أضف منتجاً جديداً أو غيّر خيارات البحث والتصفية.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered
      .map((product) => {
        const isPublished = Number(product.published) === 1;
        const qty = Number(product.quantity) || 0;
        return `
          <article class="product-card" data-product-id="${product.id}">
            <div class="product-card-image">
              ${
                product.image
                  ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">`
                  : '<span class="product-image-placeholder">MADAR</span>'
              }
              <span class="product-status-badge ${isPublished ? "is-published" : "is-draft"}">
                ${isPublished ? "منشور" : "مسودة"}
              </span>
            </div>
            <div class="product-card-info">
              <span class="product-card-category">${escapeHtml(product.category || "عام")}</span>
              <h2 title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</h2>
              <div class="product-card-price">
                <span>السعر</span>
                <strong>${Number(product.price || 0).toFixed(2)} ر.س</strong>
              </div>
              <div class="product-card-quantity">
                <span>الكمية المتاحة</span>
                <strong>${qty}</strong>
              </div>
            </div>
            <div class="product-card-actions">
              <a href="add-product.html?id=${encodeURIComponent(product.id)}">تعديل</a>
              <button type="button" data-delete-product="${product.id}">حذف</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function loadProducts() {
    if (refreshBtn) refreshBtn.disabled = true;
    try {
      const response = await fetch("/api/admin/products", {
        credentials: "same-origin"
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "تعذر تحميل المنتجات.");
      }

      allProducts = Array.isArray(data.products) ? data.products : [];
      updateStats(allProducts);
      populateCategories(allProducts);
      renderProducts();
    } catch (error) {
      grid.innerHTML = `<p class="products-grid-message">${escapeHtml(error.message)}</p>`;
      showStatus(error.message, true);
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  grid.addEventListener("click", async (event) => {
    const deleteBtn = event.target.closest("[data-delete-product]");
    if (!deleteBtn) return;

    const id = deleteBtn.getAttribute("data-delete-product");
    if (!window.confirm("هل أنت متأكد من حذف هذا المنتج نهائياً؟")) return;

    deleteBtn.disabled = true;
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin"
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "تعذر حذف المنتج.");
      }

      allProducts = allProducts.filter((p) => String(p.id) !== String(id));
      updateStats(allProducts);
      populateCategories(allProducts);
      renderProducts();
      showStatus("تم حذف المنتج بنجاح.");
    } catch (error) {
      showStatus(error.message, true);
      deleteBtn.disabled = false;
    }
  });

  if (globalSearchInput && filterSearchInput) {
    globalSearchInput.addEventListener("input", () => {
      filterSearchInput.value = globalSearchInput.value;
      renderProducts();
    });
    filterSearchInput.addEventListener("input", () => {
      globalSearchInput.value = filterSearchInput.value;
      renderProducts();
    });
  } else {
    filterSearchInput?.addEventListener("input", renderProducts);
    globalSearchInput?.addEventListener("input", renderProducts);
  }

  categorySelect?.addEventListener("change", renderProducts);
  statusSelect?.addEventListener("change", renderProducts);
  refreshBtn?.addEventListener("click", loadProducts);

  const params = new URLSearchParams(window.location.search);
  if (params.get("created") === "1") {
    showStatus("تمت إضافة المنتج وحفظه بنجاح.");
    window.history.replaceState({}, "", "products.html");
  } else if (params.get("updated") === "1") {
    showStatus("تم تحديث بيانات المنتج بنجاح.");
    window.history.replaceState({}, "", "products.html");
  }

  loadProducts();
})();