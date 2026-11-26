"use strict";

(function () {
  const form = document.getElementById("productEditorForm");
  if (!form) return;

  const nameInput = document.getElementById("productName");
  const categorySelect = document.getElementById("productCategory");
  const priceInput = document.getElementById("productPrice");
  const quantityInput = document.getElementById("productQuantity");
  const imageInput = document.getElementById("productImageUrl");
  const fileInput = document.getElementById("productImageFile");
  const descriptionInput = document.getElementById("productDescription");
  const publishedInput = document.getElementById("productPublished");
  const generateButton = document.getElementById("generateCardImageBtn");
  const stage = document.getElementById("productImageStage");
  const canvas = document.getElementById("productDesignCanvas");
  const previewTitle = document.getElementById("previewTitle");
  const previewPrice = document.getElementById("previewPrice");
  const previewDescription = document.getElementById("previewDesc");
  const statusElement = document.getElementById("productEditorStatus");
  const saveButton = document.getElementById("productSaveButton");
  const productId = new URLSearchParams(window.location.search).get("id");
  const isEditing = productId !== null;

  function showStatus(message, isError = false) {
    if (!statusElement) return;
    statusElement.textContent = message;
    statusElement.classList.toggle("status-error", isError);
  }

  function renderGeneratedCanvas() {
    const context = canvas?.getContext("2d");
    if (!context || !stage) return;

    const title = nameInput.value.trim() || "منتج مَدار";
    const category = categorySelect.value.trim() || "مَدار";
    const price = Number(priceInput.value || 0);
    const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, "#111318");
    gradient.addColorStop(1, "#262b36");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.strokeStyle = "rgba(251, 191, 36, 0.35)";
    context.lineWidth = 4;
    context.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
    context.fillStyle = "#fbbf24";
    context.font = "bold 28px sans-serif";
    context.textAlign = "right";
    context.fillText(`MADAR • ${category}`, canvas.width - 64, 92);
    context.fillStyle = "#ffffff";
    context.font = "bold 46px sans-serif";
    context.fillText(title.slice(0, 28), canvas.width - 64, canvas.height / 2);
    context.fillStyle = "#d1d5db";
    context.font = "bold 34px sans-serif";
    context.fillText(`${price} ريال`, canvas.width - 64, canvas.height - 76);

    imageInput.value = canvas.toDataURL("image/png");
    stage.replaceChildren(canvas);
  }

  function setImagePreview(source) {
    if (!stage) return;
    if (!source) {
      renderGeneratedCanvas();
      return;
    }

    const image = document.createElement("img");
    image.alt = "معاينة صورة المنتج";
    image.src = source;
    stage.replaceChildren(image);
  }

  function syncPreviewText() {
    previewTitle.textContent = nameInput.value.trim() || "اسم المنتج";
    previewPrice.textContent = `${Number(priceInput.value || 0)} ريال`;
    previewDescription.textContent =
      descriptionInput.value.trim() || "وصف المنتج سيظهر هنا أثناء الكتابة.";
  }

  function setCategory(value) {
    if (![...categorySelect.options].some(option => option.value === value)) {
      categorySelect.add(new Option(value, value));
    }
    categorySelect.value = value;
  }

  async function loadProduct() {
    if (!/^\d+$/.test(productId)) {
      throw new Error("رقم المنتج غير صالح.");
    }

    const response = await fetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "تعذر تحميل بيانات المنتج.");

    const product = data.product;
    nameInput.value = product.name || "";
    setCategory(product.category || "");
    priceInput.value = product.price;
    quantityInput.value = product.quantity;
    descriptionInput.value = product.description || "";
    imageInput.value = product.image || "";
    publishedInput.checked = Number(product.published) === 1;
    syncPreviewText();
    setImagePreview(imageInput.value);
  }

  nameInput.addEventListener("input", syncPreviewText);
  categorySelect.addEventListener("change", syncPreviewText);
  priceInput.addEventListener("input", syncPreviewText);
  descriptionInput.addEventListener("input", syncPreviewText);

  generateButton.addEventListener("click", () => {
    renderGeneratedCanvas();
    syncPreviewText();
    showStatus("تم إنشاء صورة للمنتج.");
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (
      file.size > 6 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ) {
      fileInput.value = "";
      showStatus("اختر صورة PNG أو JPG أو WEBP لا تتجاوز 6MB.", true);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => showStatus("تعذرت قراءة صورة المنتج.", true);
    reader.onload = () => {
      imageInput.value = String(reader.result || "");
      setImagePreview(imageInput.value);
      showStatus("تم تحميل الصورة للمعاينة.");
    };
    reader.readAsDataURL(file);
  });

  imageInput.addEventListener("change", () => {
    setImagePreview(imageInput.value.trim());
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    if (!imageInput.value.trim()) renderGeneratedCanvas();
    saveButton.disabled = true;
    showStatus(isEditing ? "جارٍ تحديث المنتج..." : "جارٍ حفظ المنتج...");

    try {
      const response = await fetch(
        isEditing
          ? `/api/admin/products/${encodeURIComponent(productId)}`
          : "/api/admin/products",
        {
          method: isEditing ? "PUT" : "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            name: nameInput.value,
            category: categorySelect.value,
            price: Number(priceInput.value),
            quantity: Number(quantityInput.value),
            description: descriptionInput.value,
            image: imageInput.value.trim(),
            published: publishedInput.checked
          })
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "تعذر حفظ المنتج.");

      window.location.replace(`/admin/products.html?${isEditing ? "updated" : "created"}=1`);
    } catch (error) {
      console.error("Could not save manager product:", error);
      showStatus(error instanceof TypeError ? "تعذر الاتصال بالخادم." : error.message, true);
      saveButton.disabled = false;
    }
  });

  renderGeneratedCanvas();
  syncPreviewText();
  if (isEditing) {
    document.getElementById("productEditorHeading").textContent = "تعديل المنتج";
    document.getElementById("productEditorBreadcrumb").textContent = "تعديل منتج";
    saveButton.textContent = "حفظ التغييرات";
    loadProduct().catch(error => {
      console.error("Could not load manager product:", error);
      showStatus(error instanceof TypeError ? "تعذر الاتصال بالخادم." : error.message, true);
      saveButton.disabled = true;
    });
  }
})();
