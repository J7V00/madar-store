"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { createApp } = require("../server");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "madar-auth-"));
let googleProfileEmail = "google-customer@example.com";
const { app, database } = createApp({
  databasePath: path.join(directory, "test.sqlite"),
  adminEmail: "amjdbilalsalah@gemail.com",
  adminPassword: "test-manager-password",
  googleClientId: "test-google-client-id",
  googleClientSecret: "test-google-client-secret",
  googleRedirectUri: "http://localhost:3000/auth/google/callback",
  fetch: async url => {
    if (String(url).includes("/token")) {
      return { ok: true, status: 200, json: async () => ({ access_token: "mock-access-token" }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        email: googleProfileEmail,
        email_verified: true,
        name: "Google User"
      })
    };
  }
});
let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  database.close();
  fs.rmSync(directory, { recursive: true, force: true });
});

async function postJson(route, body, cookie) {
  const headers = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  return fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "manual"
  });
}

function sessionCookie(response) {
  return response.headers.get("set-cookie").split(";")[0];
}

test("database roles, login routing, and protected pages are server enforced", async () => {
  const unauthenticatedHome = await fetch(`${baseUrl}/`, { redirect: "manual" });
  assert.equal(unauthenticatedHome.status, 302);
  assert.equal(unauthenticatedHome.headers.get("location"), "/auth/login.html");
  for (const page of ["/index.html", "/pages/products.html", "/pages/checkout.html", "/pages/categories.html"]) {
    const response = await fetch(`${baseUrl}${page}`, { redirect: "manual" });
    assert.equal(response.status, 302, `${page} should require a session`);
    assert.equal(response.headers.get("location"), "/auth/login.html");
  }
  const publicLogin = await fetch(`${baseUrl}/auth/login.html`);
  assert.equal(publicLogin.status, 200);
  assert.match(await publicLogin.text(), /تسجيل الدخول عبر Google/);

  const blockedAdminPage = await fetch(`${baseUrl}/admin/dashboard.html`, { redirect: "manual" });
  assert.equal(blockedAdminPage.status, 302);
  assert.equal(blockedAdminPage.headers.get("location"), "/admin/login.html");

  const sourceFile = await fetch(`${baseUrl}/server.js`);
  assert.equal(sourceFile.status, 404);
  const databaseFile = await fetch(`${baseUrl}/data/madar.sqlite`);
  assert.equal(databaseFile.status, 404);

  const registration = await postJson("/api/auth/register", {
    name: "Customer One",
    email: "customer@example.com",
    password: "customer-secret-12",
    role: "admin"
  });
  assert.equal(registration.status, 201);
  assert.equal((await registration.json()).user.role, "customer");
  assert.equal(registration.headers.get("set-cookie"), null);

  const registrationReturnPage = await fetch(`${baseUrl}/auth/login.html`, { redirect: "manual" });
  assert.equal(registrationReturnPage.status, 200);
  const unauthenticatedSession = await fetch(`${baseUrl}/api/auth/session`);
  assert.equal((await unauthenticatedSession.json()).user, null);
  const customerLogin = await postJson("/api/auth/login", {
    email: "customer@example.com",
    password: "customer-secret-12"
  });
  assert.equal(customerLogin.status, 200);
  assert.equal((await customerLogin.json()).user.role, "customer");
  assert.match(sessionCookie(customerLogin), /^madar_session=/);

  const customerCookie = sessionCookie(customerLogin);
  const customerLoginLanding = await fetch(`${baseUrl}/auth/login.html`, {
    headers: { Cookie: customerCookie },
    redirect: "manual"
  });
  assert.equal(customerLoginLanding.status, 302);
  assert.equal(customerLoginLanding.headers.get("location"), "/index.html");
  const customerHome = await fetch(`${baseUrl}/`, {
    headers: { Cookie: customerCookie },
    redirect: "manual"
  });
  assert.equal(customerHome.status, 302);
  assert.equal(customerHome.headers.get("location"), "/index.html");
  const customerHomePage = await fetch(`${baseUrl}/index.html`, {
    headers: { Cookie: customerCookie },
    redirect: "manual"
  });
  assert.equal(customerHomePage.status, 200);
  assert.match(await customerHomePage.text(), /مَدار/);
  const customerPage = await fetch(`${baseUrl}/pages/account.html`, {
    headers: { Cookie: customerCookie },
    redirect: "manual"
  });
  assert.equal(customerPage.status, 200);
  const customerBlockedAdminPage = await fetch(`${baseUrl}/admin/products.html`, {
    headers: { Cookie: customerCookie },
    redirect: "manual"
  });
  assert.equal(customerBlockedAdminPage.status, 302);
  assert.equal(customerBlockedAdminPage.headers.get("location"), "/admin/login.html");

  const blockedCustomerAdmin = await fetch(`${baseUrl}/admin/dashboard.html`, {
    headers: { Cookie: customerCookie },
    redirect: "manual"
  });
  assert.equal(blockedCustomerAdmin.status, 302);

  const claimAdmin = await postJson("/api/auth/register", {
    name: "Impersonator",
    email: "amjdbilalsalah@gemail.com",
    password: "another-secret-12",
    role: "admin"
  });
  assert.equal(claimAdmin.status, 409);

  const customerAdminLogin = await postJson("/api/auth/admin-login", {
    email: "customer@example.com",
    password: "customer-secret-12"
  });
  assert.equal(customerAdminLogin.status, 403);
  assert.equal(customerAdminLogin.headers.get("set-cookie"), null);

  const failedManagerLogin = await postJson("/api/auth/admin-login", {
    email: "amjdbilalsalah@gemail.com",
    password: "wrong-password"
  });
  assert.equal(failedManagerLogin.status, 401);

  const managerLogin = await postJson("/api/auth/login", {
    email: "amjdbilalsalah@gemail.com",
    password: "test-manager-password"
  });
  assert.equal(managerLogin.status, 200);
  const managerCookie = sessionCookie(managerLogin);
  const managerLoginLanding = await fetch(`${baseUrl}/auth/login.html`, {
    headers: { Cookie: managerCookie },
    redirect: "manual"
  });
  assert.equal(managerLoginLanding.status, 302);
  assert.equal(managerLoginLanding.headers.get("location"), "/admin/dashboard.html");
  assert.equal((await managerLogin.json()).user.role, "admin");

  const managerPage = await fetch(`${baseUrl}/admin/dashboard.html`, {
    headers: { Cookie: managerCookie }
  });
  assert.equal(managerPage.status, 200);
  assert.match(await managerPage.text(), /لوحة التحكم/);

  const storedPassword = database.prepare("SELECT password_hash FROM users WHERE email = ?")
    .get("amjdbilalsalah@gemail.com").password_hash;
  assert.doesNotMatch(storedPassword, /test-manager-password/);
  assert.match(storedPassword, /^scrypt\$/);

  const logout = await postJson("/api/auth/logout", {}, managerCookie);
  assert.equal(logout.status, 204);
  const loggedOutPage = await fetch(`${baseUrl}/admin/dashboard.html`, {
    headers: { Cookie: managerCookie },
    redirect: "manual"
  });
  assert.equal(loggedOutPage.status, 302);
});

test("Google OAuth uses state and PKCE and routes by server-side role", async () => {
  const start = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
  assert.equal(start.status, 302);
  const authorizationUrl = new URL(start.headers.get("location"));
  assert.equal(authorizationUrl.origin, "https://accounts.google.com");
  assert.equal(authorizationUrl.searchParams.get("client_id"), "test-google-client-id");
  assert.equal(authorizationUrl.searchParams.get("code_challenge_method"), "S256");
  const stateCookie = start.headers.get("set-cookie").split(";")[0];
  const callback = await fetch(
    `${baseUrl}/auth/google/callback?code=mock-code&state=${encodeURIComponent(authorizationUrl.searchParams.get("state"))}`,
    { headers: { Cookie: stateCookie }, redirect: "manual" }
  );
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get("location"), "/index.html");
  const customerCookie = callback.headers.get("set-cookie").split(";")[0];
  const customerSession = await fetch(`${baseUrl}/api/auth/session`, {
    headers: { Cookie: customerCookie }
  });
  assert.equal((await customerSession.json()).user.role, "customer");

  googleProfileEmail = "amjdbilalsalah@gemail.com";
  const managerStart = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
  const managerUrl = new URL(managerStart.headers.get("location"));
  const managerStateCookie = managerStart.headers.get("set-cookie").split(";")[0];
  const managerCallback = await fetch(
    `${baseUrl}/auth/google/callback?code=mock-code&state=${encodeURIComponent(managerUrl.searchParams.get("state"))}`,
    { headers: { Cookie: managerStateCookie }, redirect: "manual" }
  );
  assert.equal(managerCallback.status, 302);
  assert.equal(managerCallback.headers.get("location"), "/admin/dashboard.html");

  const invalidState = await fetch(
    `${baseUrl}/auth/google/callback?code=mock-code&state=invalid`,
    { headers: { Cookie: managerStateCookie }, redirect: "manual" }
  );
  assert.equal(invalidState.headers.get("location"), "/auth/login.html?error=google_failed");
});

test("published products and customer orders use server-owned prices and inventory", async () => {
  const managerLogin = await postJson("/api/auth/admin-login", {
    email: "amjdbilalsalah@gemail.com",
    password: "test-manager-password"
  });
  const managerCookie = sessionCookie(managerLogin);
  const managerOverview = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Cookie: managerCookie }
  });
  assert.equal(managerOverview.status, 200);
  assert.equal((await managerOverview.json()).overview.products, 0);

  const customerOverview = await fetch(`${baseUrl}/api/admin/overview`);
  assert.equal(customerOverview.status, 401);

  const created = await postJson("/api/admin/products", {
    name: "منتج اختبار",
    category: "الإلكترونيات",
    price: 250,
    quantity: 2,
    description: "وصف المنتج",
    image: "data:image/png;base64,AAAA",
    published: true
  }, managerCookie);
  assert.equal(created.status, 201);
  const product = (await created.json()).product;

  const customerRegistration = await postJson("/api/auth/register", {
    name: "Buyer",
    email: "buyer@example.com",
    password: "customer-password-12"
  });
  assert.equal(customerRegistration.status, 201);
  assert.equal(customerRegistration.headers.get("set-cookie"), null);
  const customerLogin = await postJson("/api/auth/login", {
    email: "buyer@example.com",
    password: "customer-password-12"
  });
  assert.equal(customerLogin.status, 200);
  const customerCookie = sessionCookie(customerLogin);
  const listedProducts = await fetch(`${baseUrl}/api/products?q=${encodeURIComponent("منتج اختبار")}`);
  assert.equal((await listedProducts.json()).products[0].id, product.id);

  const updatedOverview = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Cookie: managerCookie }
  });
  assert.equal((await updatedOverview.json()).overview.products, 1);

  const unauthorizedProduct = await postJson("/api/admin/products", {
    name: "منتج مرفوض",
    category: "الإلكترونيات",
    price: 1,
    quantity: 1,
    published: true
  }, customerCookie);
  assert.equal(unauthorizedProduct.status, 401);

  const createdOrder = await postJson("/api/orders", {
    name: "Buyer",
    email: "buyer@example.com",
    phone: "0500000000",
    city: "الرياض",
    neighborhood: "النرجس",
    address: "شارع تجريبي، مبنى 1",
    latitude: "24.8",
    longitude: "46.6",
    items: [{ productId: product.id, quantity: 2 }]
  }, customerCookie);
  assert.equal(createdOrder.status, 201);
  const order = (await createdOrder.json()).order;
  assert.equal(order.subtotal, 500);
  assert.equal(order.total, 525);

  const orderResponse = await fetch(`${baseUrl}/api/orders/${order.id}`, {
    headers: { Cookie: customerCookie }
  });
  const orderData = await orderResponse.json();
  assert.equal(orderResponse.status, 200);
  assert.equal(orderData.order.items[0].price, 250);
  assert.equal(orderData.order.items[0].quantity, 2);

  const adminOrderResponse = await fetch(`${baseUrl}/api/admin/orders/${order.id}`, {
    headers: { Cookie: managerCookie }
  });
  assert.equal(adminOrderResponse.status, 200);
  const statusUpdate = await fetch(`${baseUrl}/api/admin/orders/${order.id}`, {
    method: "PATCH",
    headers: {
      Cookie: managerCookie,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ status: "قيد التجهيز" })
  });
  assert.equal(statusUpdate.status, 200);
  const updatedOrderResponse = await fetch(`${baseUrl}/api/orders/${order.id}`, {
    headers: { Cookie: customerCookie }
  });
  assert.equal((await updatedOrderResponse.json()).order.status, "قيد التجهيز");

  const outOfStockProducts = await fetch(`${baseUrl}/api/products`);
  assert.deepEqual((await outOfStockProducts.json()).products, []);
});
