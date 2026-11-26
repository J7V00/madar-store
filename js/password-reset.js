"use strict";

(function () {
  const form = document.querySelector("[data-reset-form]");
  const status = document.querySelector("[data-reset-status]");
  if (!form || !status) return;

  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  const emailInput = form.querySelector("#reset-email");
  const newPasswordField = form.querySelector(".reset-new-password");
  const confirmPasswordField = form.querySelector(".reset-confirm-password");
  const newPassword = form.querySelector("#reset-password");
  const confirmPassword = form.querySelector("#reset-confirm");
  const button = form.querySelector("[data-reset-submit]");

  async function readResponse(response) {
    try {
      return await response.json();
    } catch (error) {
      console.error("Password reset API returned a non-JSON response:", error);
      if (window.location.protocol === "file:" || response.status === 403) {
        throw new Error("افتح المتجر عبر خادم مَدار: شغّل npm start ثم افتح http://localhost:3000/auth/forgot-password.html. لا تفتح ملف HTML مباشرة.");
      }
      throw new Error(`استجابة غير صالحة من الخادم (HTTP ${response.status}).`);
    }
  }

  if (token) {
    emailInput.closest(".auth-field").hidden = true;
    emailInput.required = false;
    newPasswordField.hidden = false;
    confirmPasswordField.hidden = false;
    newPassword.required = true;
    confirmPassword.required = true;
    document.querySelector("[data-reset-title]").textContent = "تعيين كلمة مرور جديدة";
    document.querySelector("[data-reset-description]").textContent = "اختر كلمة مرور جديدة لا تقل عن 12 حرفاً.";
    button.textContent = "حفظ كلمة المرور";
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    button.disabled = true;
    status.hidden = true;
    let url = "/api/auth/password-reset";
    let payload = { email: emailInput.value };

    if (token) {
      if (newPassword.value !== confirmPassword.value) {
        status.textContent = "كلمتا المرور غير متطابقتين.";
        status.hidden = false;
        status.classList.add("status-error");
        button.disabled = false;
        return;
      }
      url = "/api/auth/reset-password";
      payload = { token, password: newPassword.value };
    }

    try {
      const response = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.error || "تعذر إكمال العملية.");
      status.textContent = data.message;
      status.hidden = false;
      status.classList.remove("status-error");
      if (token) button.hidden = true;
    } catch (error) {
      status.textContent = error instanceof TypeError
        ? "تعذر الاتصال بالخادم. حاول لاحقاً."
        : error.message;
      status.hidden = false;
      status.classList.add("status-error");
      button.disabled = false;
    }
  });
})();
