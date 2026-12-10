// OCR ใบเสร็จทั้งบิลบนหน้า "สแกน" (scan.html)
// ถ่ายรูปใบเสร็จ → Gemini แยกรายการสินค้า ราคา ที่เก็บ วันหมดอายุโดยประมาณ
// → ถ้าล็อกอินแล้วนำเข้าของในบ้านทันที / ถ้ายังไม่ล็อกอินเก็บไว้ใน localStorage แล้วพากลับมาบันทึกหลังล็อกอิน

const PENDING_RECEIPT_KEY = "kindee_pending_receipt_v1";

document.addEventListener("DOMContentLoaded", () => {
  const cam = document.getElementById("scan-receipt-camera");
  const file = document.getElementById("scan-receipt-file");
  if (cam) cam.addEventListener("change", handleScanReceiptSelected);
  if (file) file.addEventListener("change", handleScanReceiptSelected);
});

async function handleScanReceiptSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;

  stopBarcodeScanner();

  const statusEl = document.getElementById("scan-receipt-status");
  const reviewEl = document.getElementById("scan-receipt-review");
  reviewEl.innerHTML = "";
  statusEl.style.display = "block";

  const currentUser = await getCurrentUser();
  if (!currentUser && typeof consumeGuestAiQuota === "function") {
    const quota = consumeGuestAiQuota();
    if (!quota.allowed) {
      statusEl.textContent = `โหมดทดลองใช้ AI อ่านใบเสร็จครบ ${quota.limit} ครั้งของวันนี้แล้ว — สมัครสมาชิกฟรีเพื่อใช้งานต่อครับ`;
      const link = document.createElement("a");
      link.className = "btn btn-primary btn-small";
      link.href = "login.html?next=scan.html";
      link.textContent = "เข้าสู่ระบบ / สมัครฟรี";
      reviewEl.appendChild(link);
      return;
    }
  }

  statusEl.textContent = "กำลังย่อภาพและให้ AI อ่านรายการจากใบเสร็จทั้งบิล...";
  statusEl.scrollIntoView({ behavior: "smooth", block: "nearest" });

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
    statusEl.textContent = "ไม่พบรายการสินค้าในใบเสร็จนี้ ลองถ่ายให้เห็นชื่อสินค้าชัดเจนขึ้นครับ";
    return;
  }

  statusEl.textContent = `พบ ${items.length} รายการจากใบเสร็จ — ตรวจสอบ แก้ไข แล้วกดนำเข้าของในบ้านได้เลย`;
  renderScanReceiptReview(reviewEl, items);
}

function addShelfDaysIso(days) {
  if (!days || !Number.isInteger(days)) return "";
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function renderScanReceiptReview(container, items) {
  container.innerHTML = "";

  const rows = items.map((item) => ({
    checked: true,
    name: item.name,
    quantity: item.quantity || 1,
    unit: item.unit || "ชิ้น",
    price: item.price,
    split_type: "shared",
    item_type: item.item_type || "food",
    location: item.location || "pantry",
    expiry_date: addShelfDaysIso(item.estimated_shelf_days),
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
      updateBtn();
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
      updateBtn();
    });
    fields.appendChild(nameInput);

    const metaRow = document.createElement("div");
    metaRow.className = "receipt-meta-row";

    const qtyInput = document.createElement("input");
    qtyInput.type = "number";
    qtyInput.min = "1";
    qtyInput.step = "any";
    qtyInput.value = String(row.quantity);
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
    label.appendChild(document.createTextNode(' บันทึกรายการที่มีราคาลงหน้า "ซื้อซ้ำ/หาร" ด้วย'));
    container.appendChild(label);
  }

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "btn btn-primary btn-block";
  importBtn.style.marginTop = "12px";

  function updateBtn() {
    const count = rows.filter((r) => r.checked && r.name).length;
    importBtn.disabled = count === 0;
    importBtn.textContent = `นำเข้าของในบ้าน (${count} รายการ)`;
  }
  updateBtn();

  importBtn.addEventListener("click", async () => {
    const selected = rows.filter((r) => r.checked && r.name);
    if (selected.length === 0) return;

    importBtn.disabled = true;
    importBtn.textContent = "กำลังตรวจสอบบัญชี...";

    const user = await getCurrentUser();
    if (!user) {
      // โหมดทดลอง: บันทึกลงของในบ้านในเครื่อง (localStorage) ทันทีโดยไม่บังคับล็อกอิน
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
        updateBtn();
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
      window.location.href = "pantry.html";
      return;
    }

    const households = await getMyHouseholds(user.id);
    const household = pickCurrentHousehold(households);
    if (!household) {
      try {
        localStorage.setItem(PENDING_RECEIPT_KEY, JSON.stringify(selected));
      } catch {}
      window.location.href = "household.html";
      return;
    }

    importBtn.textContent = "กำลังนำเข้าของในบ้าน...";
    const payload = selected.map((r) => ({
      household_id: household.id,
      added_by: user.id,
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
      console.error("scan receipt insert error:", error.message);
      alert("บันทึกไม่สำเร็จ กรุณาลองใหม่");
      updateBtn();
      return;
    }

    if (logExpensesCheckbox?.checked) {
      const priced = selected.filter((r) => typeof r.price === "number" && r.price > 0);
      if (priced.length > 0) {
        await supabaseClient.from("shared_expenses").insert(
          priced.map((r) => ({
            household_id: household.id,
            title: r.name.slice(0, 200),
            amount: r.price,
            split_type: r.split_type || "shared",
            paid_by: user.id,
            note: "นำเข้าจากใบเสร็จ",
          }))
        );
      }
    }

    window.location.href = "pantry.html";
  });

  container.appendChild(importBtn);
}
