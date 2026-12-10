let currentProduct = null;

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const barcode = params.get("barcode");
  if (id || barcode) {
    loadProduct(id, barcode);
  }
  renderRecentPicker();

  document.getElementById("load-product-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const value = document.getElementById("product-lookup-input").value.trim();
    if (!value) return;

    // UUID ของ Supabase มีรูปแบบ xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
    const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value
    );

    if (looksLikeUuid) {
      loadProduct(value, null);
    } else if (isLikelyBarcode(value.replace(/[\s-]/g, ""))) {
      loadProduct(null, value.replace(/[\s-]/g, ""));
    } else {
      await lookupProductByName(value);
    }
  });

  document.getElementById("ai-actions").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn || btn.disabled || !currentProduct) return;
    const text = getFieldText(currentProduct, btn.dataset.field);
    runAiAction(btn.dataset.action, text, btn);
  });
});

function renderRecentPicker() {
  const picker = document.getElementById("ai-recent-picker");
  if (!picker) return;
  const recent = getRecentProducts().filter((p) => p.id || p.barcode);
  if (recent.length === 0) return;

  picker.innerHTML = "";
  picker.style.display = "block";

  const label = document.createElement("p");
  label.className = "text-muted";
  label.style.margin = "0 0 8px";
  label.textContent = "เลือกจากสินค้าที่ดูล่าสุด:";
  picker.appendChild(label);

  const chips = document.createElement("div");
  chips.className = "chip-group quick-chips";
  recent.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = item.name;
    btn.addEventListener("click", () => loadProduct(item.id, item.barcode));
    chips.appendChild(btn);
  });
  picker.appendChild(chips);
}

async function lookupProductByName(query) {
  const contextEl = document.getElementById("product-context");
  const actionsEl = document.getElementById("ai-actions");
  contextEl.style.display = "block";
  actionsEl.style.display = "none";
  renderStatus(contextEl, `กำลังค้นหา "${query}"...`);

  let matches = await searchProductsByText(query);
  if (matches.length === 0) {
    matches = await searchOpenFoodFacts(query);
  }

  if (matches.length === 0) {
    renderStatus(contextEl, `ไม่พบสินค้า "${query}" ลองค้นหาด้วยเลขบาร์โค้ด หรือเปิดจากหน้าค้นหาสินค้า`);
    return;
  }

  if (matches.length === 1) {
    const first = matches[0];
    await loadProduct(first.id, first.barcode);
    return;
  }

  contextEl.innerHTML = "";
  const p = document.createElement("p");
  p.className = "text-muted";
  p.textContent = `พบ ${matches.length} รายการ เลือกสินค้าที่ต้องการให้ AI ช่วยอธิบาย:`;
  contextEl.appendChild(p);

  const chips = document.createElement("div");
  chips.className = "chip-group quick-chips";
  matches.slice(0, 6).forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = item.brand ? `${item.name} (${item.brand})` : item.name;
    btn.addEventListener("click", () => loadProduct(item.id, item.barcode));
    chips.appendChild(btn);
  });
  contextEl.appendChild(chips);
}

async function loadProduct(id, barcode) {
  const contextEl = document.getElementById("product-context");
  const actionsEl = document.getElementById("ai-actions");
  contextEl.style.display = "block";
  renderStatus(contextEl, "กำลังโหลดข้อมูลสินค้า...");
  actionsEl.style.display = "none";
  currentProduct = null;

  let product = null;
  if (id) {
    product = await getProductById(id);
  } else if (barcode) {
    product = await getProductByBarcode(barcode);
    if (!product) {
      product = await getProductFromOpenFoodFacts(barcode);
    }
  }

  if (!product) {
    renderStatus(contextEl, "ไม่พบข้อมูลสินค้านี้ในระบบ");
    return;
  }

  currentProduct = product;
  renderProductContext(contextEl, product);
  actionsEl.style.display = "block";
  updateActionAvailability(product);
}

// ใช้ DOM API แทน innerHTML เพราะข้อมูลสินค้าอาจมาจาก Open Food Facts
// ซึ่งเป็นฐานข้อมูลสาธารณะที่ใครก็แก้ไขได้
function renderProductContext(container, product) {
  container.innerHTML = "";

  const head = document.createElement("div");
  head.className = "section-head-row";
  const h2 = document.createElement("h2");
  h2.textContent = "ข้อมูลต้นฉบับจากระบบ";
  head.appendChild(h2);

  if (product.id || product.barcode) {
    const detailLink = document.createElement("a");
    detailLink.className = "btn btn-secondary btn-small";
    detailLink.href = product.id
      ? `product-detail.html?id=${encodeURIComponent(product.id)}`
      : `product-detail.html?barcode=${encodeURIComponent(product.barcode)}`;
    detailLink.textContent = "ดูหน้าสินค้า";
    head.appendChild(detailLink);
  }
  container.appendChild(head);

  container.appendChild(createDataRow("ชื่อสินค้า", product.name));
  container.appendChild(createDataRow("แบรนด์", product.brand));
  container.appendChild(createDataRow("ส่วนประกอบ", product.ingredients));
  container.appendChild(createDataRow("สารก่อภูมิแพ้", product.allergens));
  container.appendChild(createDataRow("ข้อมูลโภชนาการ", formatNutritionText(product.nutrition)));
  container.appendChild(createDataRow("คำเตือน", product.warnings));
}

// nutrition เป็น object (jsonb) จึงต้องแปลงเป็นข้อความก่อนส่งให้ AI
function getFieldText(product, field) {
  return field === "nutrition" ? formatNutritionText(product.nutrition) : product[field];
}

function createDataRow(label, value) {
  const p = document.createElement("p");

  const strong = document.createElement("strong");
  strong.textContent = `${label}: `;
  p.appendChild(strong);

  const span = document.createElement("span");
  span.textContent = value || "ไม่มีข้อมูล";
  if (!value) span.className = "text-muted";
  p.appendChild(span);

  return p;
}

function updateActionAvailability(product) {
  document.querySelectorAll("#ai-actions button[data-action]").forEach((btn) => {
    const hasField = Boolean(getFieldText(product, btn.dataset.field));
    btn.disabled = !hasField;
    btn.title = hasField ? "" : "ไม่มีข้อมูลในฟิลด์นี้ให้ AI ช่วยอธิบาย";
  });
}

async function runAiAction(action, text, btn) {
  const resultEl = document.getElementById("ai-result");
  const allBtns = Array.from(document.querySelectorAll("#ai-actions button[data-action]"));
  resultEl.style.display = "block";
  allBtns.forEach((b) => (b.disabled = true));
  const originalLabel = btn.textContent;
  btn.textContent = "กำลังให้ AI ช่วย...";
  renderStatus(resultEl, "กำลังให้ AI วิเคราะห์ข้อมูล...");
  resultEl.scrollIntoView({ behavior: "smooth", block: "nearest" });

  const response = await callGeminiAction(action, text);

  btn.textContent = originalLabel;
  if (currentProduct) updateActionAvailability(currentProduct);

  if (!response.ok) {
    renderStatus(resultEl, `เกิดข้อผิดพลาด: ${response.error}`);
    return;
  }

  renderAiResult(resultEl, response.result);
  resultEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// แปลงข้อความ Markdown พื้นฐาน (**ตัวหนา**, รายการ -/*, ย่อหน้า) ด้วย DOM API อย่างปลอดภัย (ไม่ใช้ innerHTML)
function appendFormattedInline(parent, text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  parts.forEach((part) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      const strong = document.createElement("strong");
      strong.textContent = part.slice(2, -2);
      parent.appendChild(strong);
    } else if (part) {
      parent.appendChild(document.createTextNode(part));
    }
  });
}

function renderFormattedText(container, text) {
  const wrap = document.createElement("div");
  wrap.className = "ai-answer-body";
  const lines = String(text || "").split(/\r?\n/);
  let currentList = null;

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      currentList = null;
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (!currentList) {
        currentList = document.createElement("ul");
        wrap.appendChild(currentList);
      }
      const li = document.createElement("li");
      appendFormattedInline(li, bulletMatch[1]);
      currentList.appendChild(li);
      return;
    }

    currentList = null;
    const p = document.createElement("p");
    appendFormattedInline(p, line);
    wrap.appendChild(p);
  });

  container.appendChild(wrap);
}

function renderAiResult(container, resultText) {
  container.innerHTML = "";

  const label = document.createElement("span");
  label.className = "badge";
  label.textContent = "คำอธิบายจาก AI (Gemini)";
  container.appendChild(label);

  renderFormattedText(container, resultText);

  const disclaimer = document.createElement("p");
  disclaimer.className = "text-muted";
  disclaimer.textContent =
    "AI ใช้สำหรับแปล/อธิบายข้อมูลที่มีอยู่จริงเท่านั้น ไม่ได้ยืนยันความถูกต้อง ความแท้ หรือความปลอดภัยของสินค้า";
  container.appendChild(disclaimer);
}

function renderStatus(container, text) {
  container.innerHTML = "";
  const p = document.createElement("p");
  p.textContent = text;
  container.appendChild(p);
}
