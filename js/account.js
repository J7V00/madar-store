"use strict";

(function () {
  const form = document.querySelector("[data-auth-form]");
  const accountPage = document.querySelector(".customer-account-page");
  const status = document.querySelector("[data-auth-status]");

  function showStatus(message, isError = false) {
    if (!status) return;
    status.textContent = message;
    status.hidden = false;
    status.classList.toggle("status-error", isError);
  }

  async function readApiResponse(response) {
    try {
      return await response.json();
    } catch (error) {
      console.error("Authentication API returned a non-JSON response:", error);
      if (window.location.protocol === "file:" || response.status === 403) {
        throw new Error("افتح المتجر عبر خادم مَدار: شغّل npm start ثم افتح صفحة الدخول من http://localhost:3000. لا تفتح ملف HTML مباشرة.");
      }
      throw new Error(`استجابة غير صالحة من الخادم (HTTP ${response.status}).`);
    }
  }

  function destination(user) {
    return user.role === "admin" ? "/admin/dashboard.html" : "/index.html";
  }

  async function currentUser() {
    const response = await fetch("/api/auth/session", { credentials: "same-origin" });
    if (response.status === 401) return null;
    const data = await readApiResponse(response);
    if (!response.ok) throw new Error(data.error || "تعذر التحقق من الجلسة.");
    return data.user;
  }

  if (accountPage) {
    const logoutModal = document.querySelector("[data-logout-modal]");
    const logoutCancel = document.querySelector("[data-logout-cancel]");
    const logoutConfirm = document.querySelector("[data-logout-confirm]");

    function openLogoutModal() {
      if (!logoutModal) return;
      logoutModal.hidden = false;
      logoutModal.style.display = "flex";
    }

    function closeLogoutModal() {
      if (!logoutModal) return;
      logoutModal.hidden = true;
      logoutModal.style.display = "none";
    }

    async function performLogout(triggerButton) {
      if (triggerButton) triggerButton.disabled = true;
      if (logoutConfirm) logoutConfirm.disabled = true;
      try {
        const response = await fetch("/api/auth/logout", {
          method: "POST",
          credentials: "same-origin"
        });
        if (!response.ok) throw new Error("تعذر تسجيل الخروج.");
        window.location.replace("/auth/login.html");
      } catch (error) {
        console.error("Customer sign out failed:", error);
        closeLogoutModal();
        showStatus(error.message, true);
        if (triggerButton) triggerButton.disabled = false;
        if (logoutConfirm) logoutConfirm.disabled = false;
      }
    }

    document.querySelectorAll("[data-account-logout]").forEach(button => {
      button.addEventListener("click", () => {
        if (logoutModal) {
          openLogoutModal();
        } else if (window.confirm("هل أنت متأكد أنك تريد أن تسجل خروج؟")) {
          performLogout(button);
        }
      });
    });

    logoutCancel?.addEventListener("click", closeLogoutModal);
    logoutModal?.addEventListener("click", event => {
      if (event.target === logoutModal) closeLogoutModal();
    });
    logoutConfirm?.addEventListener("click", () => {
      performLogout(logoutConfirm);
    });

    currentUser()
      .then(user => {
        if (!user) {
          window.location.replace("/auth/login.html");
          return;
        }
        if (user.role === "admin") {
          window.location.replace("/admin/dashboard.html");
          return;
        }
        const profile = accountPage.querySelector("#profile p");
        if (profile) {
          const displayName = user.name || user.username || "عميل مَدار";
          const phonePart = user.phone ? ` — ${user.phone}` : "";
          profile.textContent = `${displayName} — ${user.email}${phonePart}`;
        }
        const ordersList = accountPage.querySelector("[data-customer-orders]");
        if (ordersList) {
          fetch("/api/orders", { credentials: "same-origin" })
            .then(async response => {
              if (!response.ok) throw new Error("تعذر تحميل طلباتك.");
              const data = await response.json();
              if (!data.orders.length) {
                ordersList.innerHTML = "<p>لا توجد طلبات حتى الآن. ستظهر مشترياتك هنا بعد إتمام أول طلب.</p>";
                return;
              }
              ordersList.innerHTML = data.orders.map(order => `
                <a class="customer-order-card" href="order-details.html?id=${encodeURIComponent(order.id)}">
                  <strong>الطلب #${order.id}</strong>
                  <span>${new Date(`${order.created_at}Z`).toLocaleDateString("ar")}</span>
                  <span>${order.status}</span>
                  <b>${Number(order.total).toFixed(2)} ر.س</b>
                </a>
              `).join("");
            })
            .catch(error => {
              console.error("Could not load customer orders:", error);
              ordersList.textContent = "تعذر تحميل الطلبات. أعد المحاولة لاحقاً.";
            });
        }
      })
      .catch(error => {
        console.error("Could not load customer account:", error);
        window.location.replace("/auth/login.html");
      });
    return;
  }

  if (!form) return;

  const loginUsernameInput = form.querySelector("#login-username");
  const usernameInput = form.querySelector("#username");
  const usernameLabel = usernameInput?.closest(".auth-field");
  const nameInput = form.querySelector("#name");
  const nameLabel = nameInput?.closest(".auth-field");
  const phoneInput = form.querySelector("#phone");
  const phoneLabel = phoneInput?.closest(".auth-field");
  const title = document.querySelector("[data-auth-title]");
  const description = document.querySelector("[data-auth-description]");
  const submitLabel = form.querySelector("[data-submit-label]");
  const modePrompt = document.querySelector("[data-mode-prompt]");
  const modeToggle = document.querySelector("[data-mode-toggle]");
  const formOptions = document.querySelector(".auth-form-options");
  const authError = new URLSearchParams(window.location.search).get("error");
  if (authError === "google_unavailable") {
    showStatus("تسجيل الدخول عبر Google غير مفعّل بعد. أضف إعدادات Google OAuth إلى ملف الخادم.", true);
  } else if (authError === "google_failed") {
    showStatus("تعذر تسجيل الدخول عبر Google. حاول مرة أخرى.", true);
  }
  let mode = form.dataset.authMode || "login";
  if (mode === "login" && new URLSearchParams(window.location.search).get("registered") === "1") {
    showStatus("تم إنشاء حسابك بنجاح. سجّل الدخول باستخدام بريدك وكلمة المرور.");
  }

  function updateModePresentation() {
    const registering = mode === "register";
    [
      { input: usernameInput, label: usernameLabel },
      { input: nameInput, label: nameLabel },
      { input: phoneInput, label: phoneLabel }
    ].forEach(({ input, label }) => {
      if (input) {
        input.hidden = !registering;
        input.required = registering;
      }
      if (label) label.hidden = !registering;
    });

    if (title) title.textContent = registering ? "إنشاء حساب جديد" : "تسجيل الدخول";
    if (description) {
      description.textContent = registering
        ? "أنشئ حساب عميل لمتابعة طلباتك ومفضلاتك."
        : "سجّل دخولك للمتابعة إلى حسابك.";
    }
    if (submitLabel) submitLabel.textContent = registering ? "إنشاء حساب جديد" : "دخول إلى مَدار";
    if (formOptions) formOptions.hidden = registering;
  }
  updateModePresentation();

  modeToggle?.addEventListener("click", event => {
    event.preventDefault();
    mode = mode === "login" ? "register" : "login";
    const registering = mode === "register";
    updateModePresentation();
    document.getElementById("password").autocomplete = registering ? "new-password" : "current-password";
    if (modePrompt) modePrompt.textContent = registering ? "لديك حساب بالفعل؟" : "ليس لديك حساب؟";
    if (modeToggle) {
      modeToggle.textContent = registering ? "تسجيل الدخول" : "إنشاء حساب عميل";
      modeToggle.href = registering ? "login.html" : "register.html";
    }
    showStatus("", false);
  });

  currentUser()
    .then(user => {
      if (user) window.location.replace(destination(user));
    })
    .catch(error => {
      console.error("Could not check existing session:", error);
      showStatus("تعذر الاتصال بالخادم. تأكد من تشغيل المتجر عبر خادم مَدار.", true);
    });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    status.hidden = true;

    const payload = {
      email: form.elements.email.value.trim(),
      password: form.elements.password.value
    };
    if (mode === "login" && loginUsernameInput) {
      payload.username = loginUsernameInput.value.trim();
    }
    if (mode === "register") {
      if (usernameInput) payload.username = usernameInput.value.trim();
      if (nameInput) payload.name = nameInput.value.trim();
      if (phoneInput) payload.phone = phoneInput.value.trim();
    }

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await readApiResponse(response);
      if (!response.ok) throw new Error(data.error || "تعذر تسجيل الدخول.");
      if (data.verificationRequired) {
        window.location.replace("/auth/verify.html");
        return;
      }

      if (!data.user) {
        throw new Error("لم تصل بيانات الحساب من الخادم.");
      }

      window.location.replace(destination(data.user));
    } catch (error) {
      showStatus(
        error instanceof TypeError
          ? "تعذر الاتصال بالخادم. تأكد من تشغيل المتجر عبر خادم مَدار."
          : error.message,
        true
      );
      button.disabled = false;
    }
  });

  document.querySelectorAll("[data-password-toggle]").forEach(toggle => {
    toggle.addEventListener("click", () => {
      const password = form.querySelector("#password");
      const visible = password.type === "text";
      password.type = visible ? "password" : "text";
      toggle.setAttribute("aria-label", visible ? "إظهار كلمة المرور" : "إخفاء كلمة المرور");
    });
  });
})();