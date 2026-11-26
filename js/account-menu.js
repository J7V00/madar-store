"use strict";

(function () {
  const container = document.querySelector("[data-account-menu]");
  const trigger = container?.querySelector("[data-account-link]");
  const panel = container?.querySelector(".account-menu-panel");

  const nameOverlay = document.querySelector("#customerNameOverlay");
  const nameForm = document.querySelector("#customerNameForm");
  const nameInput = document.querySelector("#customerRealName");
  const nameError = document.querySelector("#customerNameError");
  const nameSubmit = document.querySelector("#customerNameSubmit");

  if (!container || !trigger || !panel) return;

  let currentUser = null;

  function updateTriggerLabel() {
    if (!currentUser) {
      trigger.classList.add("is-guest-login");
      trigger.innerHTML = `♙ <span>تسجيل الدخول</span>`;
      return;
    }

    trigger.classList.remove("is-guest-login");
    const displayName = String(currentUser?.name || "").trim();
    trigger.innerHTML = `♙ <span>${displayName || "حسابي"}</span> ▾`;
  }

  function closeMenu() {
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }

  function publishUserUpdate() {
    window.dispatchEvent(
      new CustomEvent("madar:user-updated", {
        detail: { user: currentUser }
      })
    );
  }

  function showNameModal() {
    if (!nameOverlay || !nameForm || !nameInput) return;

    nameOverlay.hidden = false;
    nameOverlay.style.display = "grid";
    if (nameError) nameError.textContent = "";
    window.setTimeout(() => nameInput.focus(), 50);
  }

  function hideNameModal() {
    if (nameOverlay) {
      nameOverlay.hidden = true;
      nameOverlay.style.display = "none";
    }
  }

  function showWelcomeBanner(name) {
    if (!name || sessionStorage.getItem("madar_welcomed") === "true") return;

    const welcomeOverlay = document.createElement("div");
    welcomeOverlay.className = "customer-name-overlay welcome-experience";
    welcomeOverlay.style.cssText = `
      position: fixed; inset: 0; z-index: 999999;
      background: rgba(5, 11, 24, 0.78); backdrop-filter: blur(8px);
      display: flex; align-items: center; justify-content: center;
      padding: 20px; direction: rtl;
    `;

    welcomeOverlay.innerHTML = `
      <div style="
        background: linear-gradient(185deg, #0b1933 0%, #071124 100%);
        border: 2px solid #d8b365; border-radius: 24px;
        padding: 38px 28px; text-align: center; max-width: 440px; width: 100%;
        box-shadow: 0 24px 60px rgba(0,0,0,0.65); color: #efe9de;
      ">
        <div style="font-size: 2rem; color: #d8b365; margin-bottom: 10px; font-weight: 900;">مَدار ✦</div>
        <h2 style="color: #f3d796; font-size: 1.55rem; margin-bottom: 14px; font-weight: 800;">مرحباً بك يا ${name}</h2>
        <p style="font-size: 1rem; line-height: 1.7; color: #e2e8f0; margin-bottom: 26px;">
          نورتنا وشرفتنا، وإن شاء الله تكون مستمتع معنا في مَدار! ✨
        </p>
        <button type="button" id="closeWelcomeBtn" style="
          background: linear-gradient(110deg, #e2c078 0%, #c89d4c 100%);
          color: #0b1933; border: none; padding: 13px 28px;
          border-radius: 12px; font-size: 1rem; font-weight: 800;
          cursor: pointer; width: 100%;
        ">تصفح المتجر الآن</button>
      </div>
    `;

    document.body.appendChild(welcomeOverlay);
    sessionStorage.setItem("madar_welcomed", "true");

    document.getElementById("closeWelcomeBtn")?.addEventListener("click", () => {
      welcomeOverlay.remove();
    });
  }

  function showError(message) {
    panel.querySelectorAll(".account-menu-error").forEach(el => el.remove());
    const notice = document.createElement("p");
    notice.className = "account-menu-error";
    notice.textContent = message;
    panel.appendChild(notice);
  }

  async function saveCustomerName(name) {
    const response = await fetch("/api/auth/profile/name", {
      method: "PATCH",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ name })
    });

    const contentType = response.headers.get("content-type") || "";
    const result = contentType.includes("application/json") ? await response.json() : {};

    if (!response.ok) {
      throw new Error(result.error || "تعذر حفظ الاسم.");
    }

    currentUser = result.user;
    updateTriggerLabel();
    renderMenu();
    publishUserUpdate();

    return currentUser;
  }

  async function submitFirstName(event) {
    event.preventDefault();

    const name = nameInput.value.trim();

    if (name.length < 2 || name.length > 100) {
      if (nameError) nameError.textContent = "الاسم يجب أن يكون بين حرفين و100 حرف.";
      nameInput.focus();
      return;
    }

    if (nameSubmit) nameSubmit.disabled = true;
    if (nameError) nameError.textContent = "";

    try {
      await saveCustomerName(name);
      hideNameModal();
      showWelcomeBanner(name);
    } catch (error) {
      if (nameError) nameError.textContent = error.message || "حدث خطأ أثناء حفظ الاسم.";
    } finally {
      if (nameSubmit) nameSubmit.disabled = false;
    }
  }

  async function changeCustomerName() {
    const newName = window.prompt("اكتب اسمك الجديد:", currentUser?.name || "");

    if (newName === null) return;

    const name = newName.trim();

    if (name.length < 2 || name.length > 100) {
      showError("الاسم يجب أن يكون بين حرفين و100 حرف.");
      return;
    }

    const button = panel.querySelector("[data-change-name]");
    if (button) button.disabled = true;

    try {
      await saveCustomerName(name);
      window.alert("تم تحديث اسمك بنجاح.");
    } catch (error) {
      showError(error.message || "حدث خطأ أثناء تغيير الاسم.");
    } finally {
      const updatedButton = panel.querySelector("[data-change-name]");
      if (updatedButton) updatedButton.disabled = false;
    }
  }

  function renderMenu() {
    const isAdmin = currentUser?.role === "admin";
    const heading = isAdmin ? "حساب المدير" : "حسابي";

    const items = isAdmin
      ? [
          ["▦", "لوحة الإدارة", "/admin/dashboard.html"],
          ["♙", "ملف المدير", "/admin/profile.html#manager-profile"],
          ["⚙", "إعدادات الحساب", "/admin/profile.html#account-settings"],
          ["◈", "الأمان والخصوصية", "/admin/profile.html#security"],
          ["▣", "الأجهزة والجلسات", "/admin/profile.html#devices"],
          ["◐", "تغيير المظهر", "#theme"],
          ["♧", "الإشعارات", "/admin/profile.html#notifications"],
          ["▤", "سجل النشاطات", "/admin/profile.html#activity"]
        ]
      : [
          ["♙", "ملفي الشخصي", "/pages/account.html#profile"],
          ["✎", "تغيير الاسم", "#change-name"],
          ["▤", "طلباتي", "/pages/account.html#orders"],
          ["⌖", "تتبع الطلب", "/pages/track-order.html"],
          ["♡", "المنتجات المفضلة", "/pages/favorites.html"],
          ["⌂", "عناويني", "/pages/account.html#addresses"],
          ["♧", "الإشعارات", "/pages/account.html#notifications"],
          ["⚿", "تغيير كلمة المرور", "/pages/account.html#password"]
        ];

    panel.innerHTML = `
      <div class="account-menu-heading">
        <span>${heading}</span>
        <strong></strong>
        <small></small>
      </div>

      <nav aria-label="${heading}">
        ${items
          .map(([icon, label, href]) => {
            if (href === "#theme") {
              return `
                <button class="account-menu-item"
                  type="button" data-account-theme>
                  <span class="account-menu-icon" aria-hidden="true">${icon}</span>
                  <span>${label}</span>
                </button>
              `;
            }

            if (href === "#change-name") {
              return `
                <button class="account-menu-item"
                  type="button" data-change-name>
                  <span class="account-menu-icon" aria-hidden="true">${icon}</span>
                  <span>${label}</span>
                </button>
              `;
            }

            return `
              <a class="account-menu-item" href="${href}">
                <span class="account-menu-icon" aria-hidden="true">${icon}</span>
                <span>${label}</span>
              </a>
            `;
          })
          .join("")}

        <button class="account-menu-item account-menu-logout"
          type="button" data-account-logout>
          <span class="account-menu-icon" aria-hidden="true">↪</span>
          <span>تسجيل الخروج</span>
        </button>
      </nav>
    `;

    panel.querySelector(".account-menu-heading strong").textContent =
      currentUser?.name || "";

    panel.querySelector(".account-menu-heading small").textContent =
      currentUser?.email || "مرحبًا بك في مَدار";

    panel.querySelector("[data-change-name]")?.addEventListener(
      "click",
      changeCustomerName
    );

    panel.querySelector("[data-account-theme]")?.addEventListener("click", () => {
      const isDark = document.body.classList.toggle("account-theme-dark");
      window.localStorage.setItem("madar-theme", isDark ? "dark" : "light");
    });

    panel.querySelector("[data-account-logout]")?.addEventListener(
      "click",
      async () => {
        const button = panel.querySelector("[data-account-logout]");
        if (button) button.disabled = true;

        try {
          const response = await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin"
          });

          if (!response.ok) {
            throw new Error("تعذر تسجيل الخروج.");
          }

          sessionStorage.removeItem("madar_welcomed");
          window.location.assign("/auth/login.html");
        } catch (error) {
          console.error("Could not sign out:", error);
          if (button) button.disabled = false;
          showError(error.message || "تعذر تسجيل الخروج.");
        }
      }
    );
  }

  if (nameForm) {
    nameForm.addEventListener("submit", submitFirstName);
  }

  updateTriggerLabel();

  fetch("/api/auth/session", {
    credentials: "same-origin",
    cache: "no-store"
  })
    .then(async response => {
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("application/json")) {
        throw new Error("تعذر التحقق من الحساب.");
      }

      const result = await response.json();
      currentUser = result.user;

      updateTriggerLabel();

      if (currentUser) {
        renderMenu();
        const cleanName = String(currentUser.name || "").trim();

        if (
          currentUser.role === "customer" &&
          (!cleanName || cleanName.includes("@"))
        ) {
          showNameModal();
        } else {
          hideNameModal();
          if (currentUser.role === "customer") {
            showWelcomeBanner(cleanName);
          }
        }
      }
    })
    .catch(error => {
      console.error("Could not resolve account menu:", error);
      currentUser = null;
      updateTriggerLabel();
    });

  if (window.localStorage.getItem("madar-theme") === "dark") {
    document.body.classList.add("account-theme-dark");
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!currentUser) {
      window.location.assign("/auth/login.html");
      return;
    }

    if (trigger.getAttribute("aria-expanded") === "true") {
      closeMenu();
      return;
    }

    renderMenu();
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
  });

  document.addEventListener("click", event => {
    if (!container.contains(event.target)) closeMenu();
  });

  document.addEventListener("keydown", event => {
    const mustEnterName =
      currentUser?.role === "customer" &&
      !String(currentUser.name || "").trim();

    if (mustEnterName && event.key === "Escape") {
      event.preventDefault();
      nameInput?.focus();
      return;
    }

    if (event.key === "Escape") {
      closeMenu();
      trigger.focus();
    }
  });
})();