"use strict";

(function () {
  const form = document.querySelector("[data-checkout-form]");
  if (!form) return;
  const status = form.querySelector("[data-checkout-status]");
  const submitButton = form.querySelector("[data-checkout-submit]");
  const getLocationButton = form.querySelector("[data-get-location]");
  const locationStatus = form.querySelector("[data-location-status]");
  const cart = window.madarGetCart?.() || [];

  function showStatus(message, isError = false) {
    status.textContent = message;
    status.hidden = false;
    status.classList.toggle("status-error", isError);
  }

  if (!cart.length) {
    showStatus("سلتك فارغة. أضف منتجاً قبل إتمام الطلب.", true);
    submitButton.disabled = true;
  }

  fetch("/api/auth/session", { credentials: "same-origin" })
    .then(async response => {
      if (!response.ok) throw new Error("تعذر التحقق من الحساب.");
      const data = await response.json();
      if (!data.user) {
        window.location.replace("/auth/login.html");
        return;
      }
      if (data.user.role !== "customer") {
        window.location.replace("/admin/dashboard.html");
        return;
      }
      form.elements.name.value = data.user.name || "";
      form.elements.email.value = data.user.email || "";
    })
    .catch(error => {
      console.error("Could not verify checkout session:", error);
      showStatus("تعذر التحقق من حسابك. سجّل الدخول ثم حاول مجدداً.", true);
      submitButton.disabled = true;
    });

  getLocationButton.addEventListener("click", () => {
    if (!navigator.geolocation) {
      locationStatus.textContent = "ميزة تحديد الموقع غير متاحة في هذا المتصفح.";
      return;
    }
    getLocationButton.disabled = true;
    locationStatus.textContent = "جارٍ تحديد موقعك...";
    navigator.geolocation.getCurrentPosition(
      position => {
        form.elements.latitude.value = String(position.coords.latitude);
        form.elements.longitude.value = String(position.coords.longitude);
        locationStatus.textContent = `تم تحديد الموقع: ${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)}`;
        getLocationButton.disabled = false;
      },
      error => {
        console.error("Could not get customer location:", error);
        locationStatus.textContent = "تعذر تحديد الموقع. يمكنك المتابعة بإدخال العنوان التفصيلي.";
        getLocationButton.disabled = false;
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    status.hidden = true;
    submitButton.disabled = true;
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());
    payload.items = cart.map(item => ({ productId: item.productId, quantity: item.quantity }));

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (response.status === 401) {
        window.location.replace("/auth/login.html");
        return;
      }
      if (!response.ok) throw new Error(data.error || "تعذر إرسال الطلب.");
      window.madarSaveCart([]);
      window.location.replace(`order-success.html?id=${encodeURIComponent(data.order.id)}`);
    } catch (error) {
      console.error("Could not create order:", error);
      showStatus(error instanceof TypeError ? "تعذر الاتصال بالخادم. حاول لاحقاً." : error.message, true);
      submitButton.disabled = false;
    }
  });
})();
