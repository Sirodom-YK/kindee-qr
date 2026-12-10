// ฟีเจอร์ AI ประจำหน้า "ของในบ้าน":
// 1. AI คิดเมนูจากของใกล้หมดอายุ (คัดกรองตามโปรไฟล์แพ้อาหารและเป้าหมายสุขภาพ)
// 2. OCR ใบเสร็จรับเงินยกชุด (ถ่ายใบเสร็จ → ตรวจสอบรายการ → นำเข้าของในบ้านทีเดียวหลายชิ้น)

document.addEventListener("DOMContentLoaded", () => {
  const mealBtn = document.getElementById("ai-meal-btn");
  const mealCloseBtn = document.getElementById("close-ai-meal-btn");
  const receiptOpenBtn = document.getElementById("receipt-open-btn");
  const receiptCloseBtn = document.getElementById("close-receipt-btn");
  const receiptCamera = document.getElementById("receipt-photo-camera");
  const receiptFile = document.getElementById("receipt-photo-file");

  if (mealBtn) mealBtn.addEventListener("click", handleSuggestMealsClick);
  if (mealCloseBtn) {
    mealCloseBtn.addEventListener("click", () => {
      document.getElementById("ai-meal-panel").style.display = "none";
    });
  }
  if (receiptOpenBtn) {
    receiptOpenBtn.addEventListener("click", () => {
      const panel = document.getElementById("receipt-panel");
      panel.style.display = panel.style.display === "none" ? "block" : "none";
      if (panel.style.display === "block") {
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }
  if (receiptCloseBtn) {
    receiptCloseBtn.addEventListener("click", () => {
      document.getElementById("receipt-panel").style.display = "none";
    });
  }
  if (receiptCamera) receiptCamera.addEventListener("change", handleReceiptSelected);
  if (receiptFile) receiptFile.addEventListener("change", handleReceiptSelected);

  // ถ้าพกใบเสร็จที่อ่านไว้จากหน้า scan.html มาก่อนล็อกอิน ให้เปิดพร้อมตรวจสอบและกดบันทึกต่อได้เลย
  const params = new URLSearchParams(window.location.search);
  if (params.get("import_receipt") === "1") {
    try {
      const raw = localStorage.getItem("kindee_pending_receipt_v1");
      const saved = raw ? JSON.parse(raw) : [];
      if (Array.isArray(saved) && saved.length > 0) {
        localStorage.removeItem("kindee_pending_receipt_v1");
        const panel = document.getElementById("receipt-panel");
        const statusEl = document.getElementById("receipt-status");
        const reviewEl = document.getElementById("receipt-review");
        if (panel && statusEl && reviewEl) {
          panel.style.display = "block";
          statusEl.style.display = "block";
          statusEl.textContent = `โหลด ${saved.length} รายการจากใบเสร็จที่ถ่ายไว้แล้ว — ตรวจสอบแล้วกดนำเข้าได้เลย`;
          renderReceiptReview(reviewEl, saved);
        }
      }
    } catch {}
    window.history.replaceState({}, "", window.location.pathname);
  }
});

// ============ 1. AI คิดเมนูจากของใกล้หมดอายุ ============

async function handleSuggestMealsClick() {
  const panel = document.getElementById("ai-meal-panel");
  const body = document.getElementById("ai-meal-body");
  panel.style.display = "block";
  panel.scrollIntoView({ behavior: "smooth", block: "start" });

  const foodItems = (pantryState.items || []).filter(
    (item) => item.item_type === "food" && getExpiryStatus(item) !== "expired"
  );

  if (foodItems.length === 0) {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "text-muted";
    p.textContent = "ยังไม่มีรายการอาหารที่ยังไม่หมดอายุในบ้าน — เพิ่มของกินก่อนแล้วค่อยให้ AI ช่วยคิดเมนูครับ";
    body.appendChild(p);
    return;
  }

  if (pantryState.isGuest && typeof consumeGuestAiQuota === "function") {
    const quota = consumeGuestAiQuota();
    if (!quota.allowed) {
      body.innerHTML = "";
      const p = document.createElement("p");
      p.className = "text-muted";
      p.textContent = `โหมดทดลองใช้ AI ครบ ${quota.limit} ครั้งของวันนี้แล้ว — สมัครสมาชิกฟรีเพื่อใช้งานต่อและซิงก์กับคนในบ้าน`;
      body.appendChild(p);
      const link = document.createElement("a");
      link.className = "btn btn-primary btn-small";
      link.href = "login.html?next=pantry.html";
      link.textContent = "เข้าสู่ระบบ / สมัครฟรี";
      body.appendChild(link);
      return;
    }
  }

  // เลือกของใกล้หมด (<= 3 วัน) ก่อน ถ้าไม่มีให้ใช้รายการอาหารทั้งหมดในบ้านแทน
  const soonItems = foodItems.filter((item) => {
    const d = item.expiry_date ? daysUntil(item.expiry_date) : null;
    return d !== null && d <= 3;
  });
  const targetItems = soonItems.length > 0 ? soonItems : foodItems.slice(0, 12);

  const profile = typeof getUserHealthProfile === "function" ? getUserHealthProfile() : { allergens: [], diets: [] };
  const allergenLabels = typeof getAllergenLabels === "function" ? getAllergenLabels(profile.allergens) : [];
  const dietLabels = typeof getDietLabels === "function" ? getDietLabels(profile.diets) : [];

  body.innerHTML = "";
  const loading = document.createElement("p");
  loading.className = "text-muted";
  loading.textContent =
    soonItems.length > 0
      ? `กำลังให้ AI คิดเมนูจากของใกล้หมดอายุ ${soonItems.length} รายการ...`
      : `ไม่มีของที่ใกล้หมดใน 3 วัน กำลังคิดเมนูจากวัตถุดิบในบ้าน ${targetItems.length} รายการ...`;
  body.appendChild(loading);

  const response = await suggestMealsFromPantry({
    items: targetItems.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
      daysLeft: i.expiry_date ? daysUntil(i.expiry_date) : null,
    })),
    allergens: allergenLabels,
    diets: dietLabels,
  });

  if (!response.ok) {
    body.innerHTML = "";
    const err = document.createElement("p");
    err.className = "text-muted";
    err.textContent = response.error || "เรียกใช้ AI ไม่สำเร็จ กรุณาลองใหม่";
    body.appendChild(err);
    return;
  }

  renderMealSuggestions(body, response.result?.meals || [], {
    usedSoonOnly: soonItems.length > 0,
    allergenLabels,
    dietLabels,
  });
}

function renderMealSuggestions(container, meals, { usedSoonOnly, allergenLabels, dietLabels }) {
  container.innerHTML = "";

  const meta = document.createElement("p");
  meta.className = "text-muted";
  meta.style.marginTop = "0";
  const parts = [usedSoonOnly ? "เน้นวัตถุดิบใกล้หมดอายุ (≤ 3 วัน)" : "อ้างอิงจากอาหารที่มีในบ้าน"];
  if (allergenLabels.length > 0) parts.push(`งด: ${allergenLabels.join(", ")}`);
  if (dietLabels.length > 0) parts.push(`เป้าหมาย: ${dietLabels.join(", ")}`);
  meta.textContent = parts.join(" · ");
  container.appendChild(meta);

  if (meals.length === 0) {
    const empty = document.createElement("p");
    empty.className = "text-muted";
    empty.textContent = "AI ยังไม่สามารถคิดเมนูจากรายการที่มีได้ ลองเพิ่มวัตถุดิบแล้วกดใหม่อีกครั้ง";
    container.appendChild(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = "meal-cards";

  meals.forEach((meal) => {
    const card = document.createElement("article");
    card.className = "meal-card";

    const head = document.createElement("div");
    head.className = "section-head-row";
    const h3 = document.createElement("h3");
    h3.textContent = meal.title;
    head.appendChild(h3);

    const timeBadge = document.createElement("span");
    timeBadge.className = "badge";
    timeBadge.textContent = `~${meal.time_min} นาที`;
    head.appendChild(timeBadge);
    card.appendChild(head);

    if (meal.ingredients_used?.length > 0) {
      const usedP = document.createElement("p");
      usedP.className = "meal-meta";
      const strong = document.createElement("strong");
      strong.textContent = "ของจากในบ้าน: ";
      usedP.appendChild(strong);
      usedP.appendChild(document.createTextNode(meal.ingredients_used.join(", ")));
      card.appendChild(usedP);
    }

    if (meal.extra_ingredients?.length > 0) {
      const extraP = document.createElement("p");
      extraP.className = "meal-meta text-muted";
      extraP.textContent = `เครื่องปรุง/เพิ่มเติม: ${meal.extra_ingredients.join(", ")}`;
      card.appendChild(extraP);
    }

    if (meal.steps?.length > 0) {
      const ol = document.createElement("ol");
      ol.className = "meal-steps";
      meal.steps.forEach((step) => {
        const li = document.createElement("li");
        li.textContent = step;
        ol.appendChild(li);
      });
      card.appendChild(ol);
    }

    if (meal.tip) {
      const tip = document.createElement("p");
      tip.className = "text-muted meal-tip";
      tip.textContent = `เคล็ดลับ: ${meal.tip}`;
      card.appendChild(tip);
    }

    list.appendChild(card);
  });

  container.appendChild(list);
}

// ============ 2. OCR ใบเสร็จรับเงินยกชุด ============

async function handleReceiptSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;

  const statusEl = document.getElementById("receipt-status");
  const reviewEl = document.getElementById("receipt-review");
  reviewEl.innerHTML = "";
  statusEl.style.display = "block";

  if (pantryState.isGuest && typeof consumeGuestAiQuota === "function") {
    const quota = consumeGuestAiQuota();
    if (!quota.allowed) {
      statusEl.textContent = `โหมดทดลองใช้ AI ครบ ${quota.limit} ครั้งของวันนี้แล้ว — สมัครสมาชิกฟรีเพื่อใช้งานต่อครับ`;
      const link = document.createElement("a");
      link.className = "btn btn-primary btn-small";
      link.href = "login.html?next=pantry.html";
      link.textContent = "เข้าสู่ระบบ / สมัครฟรี";
      reviewEl.appendChild(link);
      return;
    }
  }

  statusEl.textContent = "กำลังย่อภาพและให้ AI อ่านรายการจากใบเสร็จ...";

  let base64, mimeType;
  try {
    ({ base64, mimeType } = await resizeImageToBase64(file, 1600, 0.85));
  } catch (err) {
    statusEl.textContent = err.message || "ไม่สามารถอ่านไฟล์รูปภาพนี้ได้";
    return;
  }

  const response = await readReceiptImage(base64, mimeType);
  if (!response.ok) {
    statusEl.textContent = response.error || "อ่านใบเสร็จไม่สำเร็จ กรุณาลองถ่ายให้ชัดขึ้น";
    return;
  }

  const items = response.result?.items || [];
  if (items.length === 0) {
    statusEl.textContent = "ไม่พบรายการสินค้าในภาพนี้ ลองถ่ายใบเสร็จให้เห็นชื่อสินค้าชัดเจนขึ้นครับ";
    return;
  }

  statusEl.textContent = `พบ ${items.length} รายการจากใบเสร็จ — ตรวจสอบ แก้ไขชื่อหรือวันหมดอายุ แล้วกดนำเข้าได้เลย`;
  renderReceiptReview(reviewEl, items);
}

function addDaysIso(days) {
  if (!days || !Number.isInteger(days)) return "";
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function renderReceiptReview(container, items) {
  container.innerHTML = "";

  const rows = items.map((item) => ({
    checked: true,
    name: item.name,
    quantity: item.quantity || 1,
    unit: item.unit || "ชิ้น",
    price: item.price,
    split_type: item.split_type || "shared",
    item_type: item.item_type || "food",
    location: item.location || "pantry",
    expiry_date: item.expiry_date || addDaysIso(item.estimated_shelf_days),
  }));

  const list = document.createElement("div");
  list.className = "receipt-list";

  rows.forEach((row) => {
    const el = document.createElement("div");
    el.className = "receipt-row";

    const checkWrap = document.createElement("label");
    checkWrap.className = "receipt-check";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = row.checked;
    cb.addEventListener("change", () => {
      row.checked = cb.checked;
      updateImportButtonLabel();
    });
    checkWrap.appendChild(cb);
    el.appendChild(checkWrap);

    const fields = document.createElement("div");
    fields.className = "receipt-fields";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = row.name;
    nameInput.setAttribute("aria-label", "ชื่อสินค้า");
    nameInput.addEventListener("input", () => {
      row.name = nameInput.value.trim();
    });
    fields.appendChild(nameInput);

    const metaRow = document.createElement("div");
    metaRow.className = "receipt-meta-row";

    const qtyInput = document.createElement("input");
    qtyInput.type = "number";
    qtyInput.min = "1";
    qtyInput.step = "any";
    qtyInput.value = String(row.quantity);
    qtyInput.className = "receipt-qty";
    qtyInput.setAttribute("aria-label", "จำนวน");
    qtyInput.addEventListener("input", () => {
      row.quantity = Math.max(1, Number(qtyInput.value) || 1);
    });
    metaRow.appendChild(qtyInput);

    const locSelect = document.createElement("select");
    locSelect.setAttribute("aria-label", "ที่เก็บ");
    Object.entries(LOCATION_LABELS).forEach(([k, v]) => {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = v;
      locSelect.appendChild(opt);
    });
    locSelect.value = row.location;
    locSelect.addEventListener("change", () => {
      row.location = locSelect.value;
    });
    metaRow.appendChild(locSelect);

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.value = row.expiry_date;
    dateInput.setAttribute("aria-label", "วันหมดอายุโดยประมาณ");
    dateInput.addEventListener("change", () => {
      row.expiry_date = dateInput.value;
    });
    metaRow.appendChild(dateInput);

    fields.appendChild(metaRow);

    if (typeof row.price === "number") {
      const priceBar = document.createElement("div");
      priceBar.className = "receipt-price-bar";

      const priceNote = document.createElement("span");
      priceNote.className = "text-muted";
      priceNote.style.fontSize = "0.82rem";
      priceNote.textContent = `ราคา: ฿${row.price}`;
      priceBar.appendChild(priceNote);

      const splitSelect = document.createElement("select");
      splitSelect.className = "receipt-split-select";
      splitSelect.setAttribute("aria-label", "รูปแบบการหาร");
      [
        ["shared", "หารร่วมกัน"],
        ["personal", "ส่วนตัว"],
      ].forEach(([val, lbl]) => {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = lbl;
        splitSelect.appendChild(opt);
      });
      splitSelect.value = row.split_type;
      splitSelect.addEventListener("change", () => {
        row.split_type = splitSelect.value;
      });
      priceBar.appendChild(splitSelect);

      fields.appendChild(priceBar);
    }

    el.appendChild(fields);
    list.appendChild(el);
  });

  container.appendChild(list);

  const hasAnyPrice = rows.some((r) => typeof r.price === "number" && r.price > 0);
  let logExpensesCheckbox = null;
  if (hasAnyPrice) {
    const label = document.createElement("label");
    label.className = "checkbox-label";
    label.style.marginTop = "10px";
    logExpensesCheckbox = document.createElement("input");
    logExpensesCheckbox.type = "checkbox";
    logExpensesCheckbox.checked = true;
    label.appendChild(logExpensesCheckbox);
    label.appendChild(document.createTextNode(" บันทึกรายการที่มีราคาลงหน้า \"ซื้อซ้ำ/หาร\" ด้วย"));
    container.appendChild(label);
  }

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "btn btn-primary btn-block";
  importBtn.style.marginTop = "12px";

  function updateImportButtonLabel() {
    const count = rows.filter((r) => r.checked && r.name).length;
    importBtn.disabled = count === 0;
    importBtn.textContent = `นำเข้าของในบ้าน (${count} รายการ)`;
  }
  updateImportButtonLabel();

  importBtn.addEventListener("click", async () => {
    const selected = rows.filter((r) => r.checked && r.name);
    if (selected.length === 0) return;

    if (pantryState.isGuest) {
      const res = addGuestPantryItems(
        selected.map((r) => ({
          name: r.name,
          item_type: r.item_type,
          location: r.location,
          quantity: r.quantity,
          unit: r.unit,
          expiry_date: r.expiry_date || null,
          date_kind: "bbe",
          note: typeof r.price === "number" ? `นำเข้าจากใบเสร็จ (฿${r.price})` : "นำเข้าจากใบเสร็จ",
        }))
      );
      if (!res.ok && res.reason === "limit") {
        alert(`โหมดทดลองบันทึกได้สูงสุด ${res.max} รายการ — เข้าสู่ระบบฟรีเพื่อบันทึกไม่จำกัดครับ`);
        return;
      }
      if (logExpensesCheckbox?.checked) {
        const priced = selected.filter((r) => typeof r.price === "number" && r.price > 0);
        if (priced.length > 0) {
          addGuestExpenses(
            priced.map((r) => ({
              title: r.name,
              amount: r.price,
              split_type: r.split_type || "shared",
              paid_by: "guest-me",
              note: "นำเข้าจากใบเสร็จ",
            }))
          );
        }
      }
      if (res.truncated) {
        alert(`นำเข้าได้ ${res.addedCount} รายการ (ครบโควตาโหมดทดลอง ${res.max} รายการแล้ว — สมัครฟรีเพื่อบันทึกไม่จำกัด)`);
      }
      document.getElementById("receipt-panel").style.display = "none";
      document.getElementById("receipt-review").innerHTML = "";
      document.getElementById("receipt-status").style.display = "none";
      await loadItems();
      return;
    }

    if (!pantryState.household || !pantryState.user) return;

    importBtn.disabled = true;
    importBtn.textContent = "กำลังบันทึก...";

    const payload = selected.map((r) => ({
      household_id: pantryState.household.id,
      added_by: pantryState.user.id,
      name: r.name.slice(0, 200),
      item_type: r.item_type,
      location: r.location,
      quantity: r.quantity,
      unit: r.unit,
      expiry_date: r.expiry_date || null,
      date_kind: "bbe",
      note: typeof r.price === "number" ? `นำเข้าจากใบเสร็จ (฿${r.price})` : "นำเข้าจากใบเสร็จ",
      status: "active",
    }));

    const { error } = await supabaseClient.from("pantry_items").insert(payload);
    if (error) {
      console.error("receipt batch insert error:", error.message);
      alert("บันทึกไม่สำเร็จ กรุณาลองใหม่");
      updateImportButtonLabel();
      return;
    }

    if (logExpensesCheckbox?.checked) {
      const priced = selected.filter((r) => typeof r.price === "number" && r.price > 0);
      if (priced.length > 0) {
        const expPayload = priced.map((r) => ({
          household_id: pantryState.household.id,
          title: r.name.slice(0, 200),
          amount: r.price,
          split_type: r.split_type || "shared",
          paid_by: pantryState.user.id,
          note: "นำเข้าจากใบเสร็จ",
        }));
        await supabaseClient.from("shared_expenses").insert(expPayload);
      }
    }

    document.getElementById("receipt-panel").style.display = "none";
    document.getElementById("receipt-review").innerHTML = "";
    document.getElementById("receipt-status").style.display = "none";
    await loadItems();
  });

  container.appendChild(importBtn);
}
