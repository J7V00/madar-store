"use strict";

(function () {
  const DISCOUNTS_KEY = "madar-discounts";

  function readStorage(key) {
    try {
      const value = window.localStorage.getItem(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Ignore storage failures.
    }
  }

  const form = document.querySelector("form");
  if (form) {
    form.addEventListener("submit", event => {
      event.preventDefault();

      const code = document.getElementById("code")?.value.trim();
      const percentage = Number(document.getElementById("percentage")?.value || 0);
      if (!code || !percentage) return;

      const discounts = Array.isArray(readStorage(DISCOUNTS_KEY)) ? readStorage(DISCOUNTS_KEY) : [];
      discounts.push({ code, percentage });
      writeStorage(DISCOUNTS_KEY, discounts);

      const message = document.createElement("p");
      message.className = "status-message";
      message.textContent = `تمت إضافة كود الخصم ${code} بنجاح.`;
      form.insertAdjacentElement("afterend", message);
      form.reset();
    });
  }
})();
