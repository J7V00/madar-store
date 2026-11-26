"use strict";

(function () {
  const CART_KEY = "madar-cart";
  const readCart = () => {
    try {
      const cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      return Array.isArray(cart) ? cart : [];
    } catch (error) {
      console.error("Could not read the shopping cart:", error);
      return [];
    }
  };
  const saveCart = cart => {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    window.dispatchEvent(new CustomEvent("madar:cart-updated"));
  };
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const itemCount = () => readCart().reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  if (!document.querySelector("[data-cart-widget]")) {
    const widget = document.createElement("div");
    widget.dataset.cartWidget = "";
    widget.innerHTML = `
      <button class="floating-cart" type="button" aria-label="فتح سلة التسوق" aria-expanded="false">
        <span aria-hidden="true">🛒</span><b data-cart-count>0</b><small>السلة</small>
      </button>
      <div class="cart-widget-backdrop" data-cart-close hidden></div>
      <aside class="cart-widget-panel" aria-label="سلة التسوق" aria-hidden="true">
        <header><div><small>مَدار</small><h2>سلة التسوق</h2></div><button type="button" data-cart-close aria-label="إغلاق السلة">×</button></header>
        <div class="cart-widget-items" data-cart-items></div>
        <footer><div class="cart-widget-total"><span>الإجمالي</span><strong data-cart-total>0 ر.س</strong></div><a class="cart-widget-checkout" href="/pages/cart.html">عرض السلة وإتمام الطلب</a></footer>
      </aside>
      <p class="cart-toast" role="status" aria-live="polite" data-cart-toast hidden></p>
    `;
    document.body.appendChild(widget);
  }

  const widget = document.querySelector("[data-cart-widget]");
  const cartButton = widget.querySelector(".floating-cart");
  const panel = widget.querySelector(".cart-widget-panel");
  const backdrop = widget.querySelector(".cart-widget-backdrop");
  const itemsContainer = widget.querySelector("[data-cart-items]");
  const toast = widget.querySelector("[data-cart-toast]");
  let toastTimer;

  function render() {
    const cart = readCart();
    const count = itemCount();
    document.querySelectorAll("[data-cart-count], #cartCount").forEach(element => {
      element.textContent = String(count);
    });
    const total = cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0);
    widget.querySelector("[data-cart-total]").textContent = `${total.toFixed(2)} ر.س`;
    if (!cart.length) {
      itemsContainer.innerHTML = '<div class="cart-widget-empty"><span aria-hidden="true">◇</span><strong>السلة فارغة</strong><p>أضف منتجاً لتبدأ التسوق.</p></div>';
      return;
    }
    itemsContainer.innerHTML = cart.map(item => `
      <article class="cart-widget-item">
        <img src="${escapeHtml(item.image || "")}" alt="">
        <div class="cart-widget-item-copy"><strong>${escapeHtml(item.name)}</strong><small>${Number(item.price || 0).toFixed(2)} ر.س</small></div>
        <div class="cart-widget-quantity">
          <button type="button" data-cart-action="decrease" data-product-id="${escapeHtml(item.productId)}" aria-label="تقليل الكمية">−</button>
          <span>${Number(item.quantity)}</span>
          <button type="button" data-cart-action="increase" data-product-id="${escapeHtml(item.productId)}" aria-label="زيادة الكمية">+</button>
        </div>
      </article>
    `).join("");
  }

  function setOpen(open) {
    panel.classList.toggle("is-open", open);
    panel.setAttribute("aria-hidden", String(!open));
    backdrop.hidden = !open;
    cartButton.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("cart-widget-open", open);
    if (open) panel.querySelector("[data-cart-close]").focus();
  }

  function showToast(name) {
    toast.textContent = `✓ تمت إضافة ${name} إلى سلة التسوق`;
    toast.hidden = false;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
      toast.hidden = true;
    }, 2800);
  }

  function flyImage(product, source) {
    const target = cartButton.getBoundingClientRect();
    const sourceRect = source?.getBoundingClientRect();
    if (!sourceRect || !product.image || !target.width) return;
    const image = document.createElement("img");
    image.src = product.image;
    image.alt = "";
    image.className = "cart-flying-image";
    image.style.left = `${sourceRect.left + sourceRect.width / 2 - 28}px`;
    image.style.top = `${sourceRect.top + sourceRect.height / 2 - 28}px`;
    document.body.appendChild(image);
    requestAnimationFrame(() => {
      image.style.left = `${target.left + target.width / 2 - 8}px`;
      image.style.top = `${target.top + target.height / 2 - 8}px`;
      image.style.width = "16px";
      image.style.height = "16px";
      image.style.opacity = "0.3";
      image.style.transform = "scale(.25) rotate(25deg)";
    });
    image.addEventListener("transitionend", () => image.remove(), { once: true });
  }

  function addToCart(product, source) {
    if (!product || !Number.isInteger(Number(product.id))) {
      throw new Error("تعذر إضافة المنتج؛ حدّث الصفحة وحاول مجدداً.");
    }
    const cart = readCart();
    const existing = cart.find(item => Number(item.productId) === Number(product.id));
    if (existing) existing.quantity += 1;
    else cart.push({
      productId: Number(product.id),
      name: product.name,
      price: Number(product.price),
      image: product.image || "",
      quantity: 1
    });
    saveCart(cart);
    render();
    flyImage(product, source);
    showToast(product.name);
    cartButton.classList.remove("cart-bump");
    void cartButton.offsetWidth;
    cartButton.classList.add("cart-bump");
  }

  cartButton.addEventListener("click", () => setOpen(!panel.classList.contains("is-open")));
  widget.querySelectorAll("[data-cart-close]").forEach(button => button.addEventListener("click", () => setOpen(false)));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel.classList.contains("is-open")) setOpen(false);
  });
  itemsContainer.addEventListener("click", event => {
    const button = event.target.closest("[data-cart-action]");
    if (!button) return;
    const cart = readCart();
    const item = cart.find(entry => Number(entry.productId) === Number(button.dataset.productId));
    if (!item) return;
    item.quantity += button.dataset.cartAction === "increase" ? 1 : -1;
    saveCart(cart.filter(entry => entry.quantity > 0));
    render();
  });
  document.addEventListener("click", event => {
    const button = event.target.closest(".add-to-cart[data-product-id]");
    if (!button) return;
    try {
      addToCart({
        id: button.dataset.productId,
        name: button.dataset.productName,
        price: button.dataset.productPrice,
        image: button.dataset.productImage
      }, button.closest(".product-card")?.querySelector("img") || button);
      button.classList.add("added");
      window.setTimeout(() => button.classList.remove("added"), 850);
    } catch (error) {
      showToast(error.message);
    }
  });
  window.addEventListener("madar:cart-updated", render);
  window.madarAddToCart = addToCart;
  window.madarGetCart = readCart;
  window.madarSaveCart = saveCart;
  window.madarUpdateCartCount = render;
  render();
})();
