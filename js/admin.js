"use strict";

document.addEventListener("DOMContentLoaded", () => {
  // 1. حقن تنسيقات إصلاح القص الأفقي وتوحيد الهوية في جميع صفحات الإدارة
  const fixStyle = document.createElement("style");
  fixStyle.textContent = `
    html, body { max-width: 100vw; overflow-x: hidden !important; }
    .admin-shell { display: flex; min-height: 100vh; width: 100%; overflow-x: hidden; }
    .admin-sidebar {
      width: 265px;
      min-width: 265px;
      background: #0e172a;
      color: #f4e6c8;
      display: flex;
      flex-direction: column;
      border-left: 1.5px solid #c8a256;
      transition: all 0.25s ease;
      z-index: 90;
    }
    .admin-shell.sidebar-collapsed .admin-sidebar {
      width: 0;
      min-width: 0;
      padding: 0;
      overflow: hidden;
      border: 0;
    }
    .admin-main {
      flex: 1;
      min-width: 0 !important; /* يمنع خروج البطاقات والجداول خارج الشاشة كما حدث في الإعلانات والأقسام */
      max-width: 100%;
      overflow-x: hidden;
      display: flex;
      flex-direction: column;
    }
    .admin-content {
      width: 100%;
      max-width: 100%;
      padding: 22px 26px;
      box-sizing: border-box;
    }
    /* منع تداخل البطاقات العريضة في الإعلانات والتصنيفات */
    .admin-content * { max-width: 100%; box-sizing: border-box; }
    .admin-content table { display: block; width: 100%; overflow-x: auto; }
    .admin-content thead, .admin-content tbody, .admin-content tr { width: 100%; }
  `;
  document.head.appendChild(fixStyle);

  // 2. توحيد الشريط الجانبي الكامل في كل صفحات الإدارة بدون استثناء
  const sidebar = document.querySelector(".admin-sidebar, aside.sidebar");
  if (sidebar) {
    sidebar.className = "admin-sidebar";
    const currentFile = window.location.pathname.split("/").pop() || "dashboard.html";
    const isActive = (file) => (currentFile === file ? 'class="active"' : "");

    sidebar.innerHTML = `
      <a href="dashboard.html" class="madar-css-logo-card" style="display:block; margin:16px; padding:14px; background:#fcfaf5; border:1.5px solid #c8a256; border-radius:14px; text-align:center; text-decoration:none; color:#0e172a;">
        <div style="font-size:24px; font-weight:900; line-height:1.1;">مدار</div>
        <div style="font-size:11px; letter-spacing:3px; color:#9e7426; font-weight:800;">MADAR</div>
        <div style="font-size:11px; color:#64748b; margin-top:2px;">متجرك الإلكتروني</div>
      </a>

      <nav class="admin-nav" style="display:flex; flex-direction:column; gap:4px; padding:0 12px; flex:1;">
        <a ${isActive("dashboard.html")} href="dashboard.html"><span class="nav-icon">⌂</span>لوحة التحكم</a>
        <a ${isActive("products.html")} href="products.html"><span class="nav-icon">▣</span>المنتجات</a>
        <a ${isActive("add-product.html")} href="add-product.html"><span class="nav-icon">＋</span>إضافة منتج</a>
        <a ${isActive("storefront-manager.html")} href="storefront-manager.html"><span class="nav-icon">✦</span>إدارة الواجهة والأقسام</a>
        <a ${isActive("orders.html")} href="orders.html"><span class="nav-icon">🛒</span>الطلبات</a>
        <a ${isActive("customers.html")} href="customers.html"><span class="nav-icon">♟</span>العملاء</a>
        <a ${isActive("categories.html")} href="categories.html"><span class="nav-icon">▦</span>الأقسام</a>
        <a ${isActive("discounts.html")} href="discounts.html"><span class="nav-icon">◆</span>الخصومات</a>
        <a ${isActive("ads.html")} href="ads.html"><span class="nav-icon">◀</span>الإعلانات</a>
        <a ${isActive("reports.html")} href="reports.html"><span class="nav-icon">▥</span>التقارير والمبيعات</a>

        <div style="margin:14px 8px 6px; padding-top:10px; border-top:1px solid rgba(200,162,86,0.25); font-size:11.5px; color:#94a3b8; font-weight:800;">المتجر</div>
        <a ${isActive("store-status.html")} href="dashboard.html#store-status"><span class="nav-icon" style="color:#eab308;">●</span>حالة المتجر</a>
        <a ${isActive("settings.html")} href="settings.html"><span class="nav-icon">⚙</span>إعدادات المتجر</a>
        <a ${isActive("profile.html")} href="profile.html"><span class="nav-icon">👤</span>حساب المدير</a>
        <a href="../index.html"><span class="nav-icon">↗</span>الصفحة الرئيسية للمتجر</a>
      </nav>

      <div style="padding:14px 12px; border-top:1px solid rgba(200,162,86,0.25);">
        <button type="button" onclick="adminLogout()" style="width:100%; padding:10px; border-radius:10px; border:1px solid rgba(200,162,86,0.45); background:rgba(255,255,255,0.05); color:#f4e6c8; font-weight:800; cursor:pointer;">↪ تسجيل الخروج</button>
      </div>
    `;
  }

  // 3. تفعيل زر الثلاثة خطوط (☰) لفتح وإغلاق الشريط الجانبي في جميع الصفحات
  const toggleBtn = document.querySelector(".sidebar-toggle, #sidebarToggleBtn");
  const shell = document.querySelector(".admin-shell");
  if (toggleBtn && shell) {
    toggleBtn.addEventListener("click", () => {
      shell.classList.toggle("sidebar-collapsed");
    });
  }
});

function adminLogout() {
  localStorage.removeItem("madar_active_user");
  fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  window.location.href = "../auth/login.html";
}