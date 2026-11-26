"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { createApp } = require("../server");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "madar-products-"));
const app = createApp({
  databasePath: path.join(directory, "test.sqlite"),
  adminEmail: "products-manager@example.com",
  adminPassword: "products-manager-test-password"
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
  fs.rmSync(directory, { recursive: true, force: true });
});

test("admin product CRUD is authenticated and uses persisted product data", async () => {
  const unauthenticatedList = await fetch(`${baseUrl}/api/admin/products`);
  assert.equal(unauthenticatedList.status, 401);

  const loginResponse = await fetch(`${baseUrl}/api/auth/admin-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "products-manager@example.com",
      password: "products-manager-test-password"
    })
  });
  assert.equal(loginResponse.status, 200);
  const managerCookie = loginResponse.headers.get("set-cookie").split(";")[0];

  const createResponse = await fetch(`${baseUrl}/api/admin/products`, {
    method: "POST",
    headers: {
      Cookie: managerCookie,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      name: "منتج إدارة",
      category: "إلكترونيات",
      price: 89.5,
      quantity: 3,
      description: "وصف للاختبار",
      image: "",
      published: true
    })
  });
  assert.equal(createResponse.status, 201);
  const created = (await createResponse.json()).product;

  const listResponse = await fetch(`${baseUrl}/api/admin/products`, {
    headers: { Cookie: managerCookie }
  });
  assert.equal(listResponse.status, 200);
  assert.equal((await listResponse.json()).products.some(product => product.id === created.id), true);

  const publicResponse = await fetch(
    `${baseUrl}/api/products?q=${encodeURIComponent("منتج إدارة")}`
  );
  assert.equal((await publicResponse.json()).products[0].id, created.id);

  const updateResponse = await fetch(`${baseUrl}/api/admin/products/${created.id}`, {
    method: "PUT",
    headers: {
      Cookie: managerCookie,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      name: "منتج محدث",
      category: "إكسسوارات",
      price: 120,
      quantity: 0,
      description: "وصف محدث",
      image: "",
      published: false
    })
  });
  assert.equal(updateResponse.status, 200);
  assert.equal((await updateResponse.json()).product.name, "منتج محدث");

  const hiddenPublicProduct = await fetch(
    `${baseUrl}/api/products?q=${encodeURIComponent("منتج محدث")}`
  );
  assert.deepEqual((await hiddenPublicProduct.json()).products, []);

  const deleteResponse = await fetch(`${baseUrl}/api/admin/products/${created.id}`, {
    method: "DELETE",
    headers: { Cookie: managerCookie }
  });
  assert.equal(deleteResponse.status, 200);

  const missingResponse = await fetch(`${baseUrl}/api/admin/products/${created.id}`, {
    headers: { Cookie: managerCookie }
  });
  assert.equal(missingResponse.status, 404);
});
