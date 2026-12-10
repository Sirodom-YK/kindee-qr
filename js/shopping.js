// หน้า "ซื้อซ้ำ & หารค่าของ":
// - แท็บ 1: รายการซื้อซ้ำ (restock_items) แยกส่วนกลาง/ส่วนตัว + ย้ายเข้าของในบ้านเมื่อซื้อแล้ว
// - แท็บ 2: หารค่าของ (shared_expenses) คำนวณยอดสุทธิระหว่างรูมเมท + สร้าง QR พร้อมเพย์
// - ซิงก์แบบเรียลไทม์ผ่าน Supabase Realtime

const shoppingState = {
  user: null,
  isGuest: false,
  household: null,
  members: [], // [{ user_id, display_name }]
  restockItems: [],
  expenses: [],
  realtimeChannel: null,
  pendingSlipTarget: null, // { mode: "single", expense } | { mode: "all" }
};

const SPLIT_OPTIONS = [
  { value: "shared", label: "หารร่วมกัน" },
  { value: "personal", label: "จ่ายส่วนตัว" },
];

document.addEventListener("DOMContentLoaded", async () => {
  initShoppingTabs();
  renderChoiceChips(document.getElementById("restock-split-type"), SPLIT_OPTIONS, { value: "shared" });
  renderChoiceChips(document.getElementById("expense-split-type"), SPLIT_OPTIONS, { value: "shared" });

  document.getElementById("restock-form").addEventListener("submit", handleAddRestock);
  document.getElementById("expense-form").addEventListener("submit", handleAddExpense);
  document.getElementById("promptpay-form").addEventListener("submit", handleGeneratePromptPay);
  document.getElementById("close-promptpay-btn").addEventListener("click", () => {
    document.getElementById("promptpay-card").style.display = "none";
  });

  document.getElementById("promptpay-slip-btn").addEventListener("click", () => {
    triggerSlipUpload({ mode: "all" });
  });
  document.getElementById("promptpay-paid-btn").addEventListener("click", () => {
    const activeShared = shoppingState.expenses.filter((e) => !e.settled && e.split_type === "shared");
    if (activeShared.length > 0) markAllSharedSettled(activeShared);
  });
  document.getElementById("expense-slip-input").addEventListener("change", handleSlipFileSelected);
  document.getElementById("close-slip-modal-btn").addEventListener("click", closeSlipModal);
  document.getElementById("slip-modal").addEventListener("click", (e) => {
    if (e.target.id === "slip-modal") closeSlipModal();
  });

  const addGuestMemberBtn = document.getElementById("add-guest-member-btn");
  if (addGuestMemberBtn) addGuestMemberBtn.addEventListener("click", handleAddGuestMember);

  const restockDetails = document.getElementById("restock-form-details");
  if (restockDetails) {
    restockDetails.querySelector("summary")?.addEventListener("click", () => {
      restockDetails.dataset.userToggled = "1";
    });
  }

  const savedTarget = getSavedPromptPayId();
  if (savedTarget) document.getElementById("promptpay-target").value = savedTarget;

  shoppingState.user = await getCurrentUser();
  if (!shoppingState.user) {
    await enterGuestShoppingMode();
    return;
  }

  await loadShoppingHousehold();
});

async function enterGuestShoppingMode() {
  shoppingState.isGuest = true;
  shoppingState.household = { id: "guest", name: "โหมดทดลอง (เครื่องนี้)" };
  shoppingState.members = getGuestMembers();

  document.getElementById("shopping-household-line").textContent = "โหมดทดลอง (เก็บในเครื่องนี้)";
  document.getElementById("shopping-guest-banner").style.display = "flex";
  document.getElementById("guest-members-card").style.display = "block";
  document.getElementById("shopping-panel").style.display = "block";

  renderGuestMembersUi();
  populatePaidBySelect();
  await Promise.all([loadRestockItems(), loadExpenses()]);
}

function renderGuestMembersUi() {
  const wrap = document.getElementById("guest-members-chips");
  if (!wrap) return;
  wrap.innerHTML = "";
  shoppingState.members.forEach((m) => {
    const chip = document.createElement("span");
    chip.className = "badge";
    chip.textContent = m.display_name;
    if (m.user_id !== "guest-me" && shoppingState.members.length > 1) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "badge-remove-btn";
      rm.setAttribute("aria-label", `ลบ ${m.display_name}`);
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        shoppingState.members = shoppingState.members.filter((x) => x.user_id !== m.user_id);
        saveGuestMembers(shoppingState.members);
        renderGuestMembersUi();
        populatePaidBySelect();
        renderSettlementSummary();
      });
      chip.appendChild(rm);
    }
    wrap.appendChild(chip);
  });
}

function handleAddGuestMember() {
  const name = prompt("ชื่อเพื่อน / รูมเมทที่ต้องการเพิ่ม:");
  if (!name || !name.trim()) return;
  shoppingState.members = [
    ...shoppingState.members,
    { user_id: guestMakeId(), display_name: name.trim().slice(0, 30) },
  ];
  saveGuestMembers(shoppingState.members);
  renderGuestMembersUi();
  populatePaidBySelect();
  renderSettlementSummary();
}

function populatePaidBySelect() {
  const select = document.getElementById("expense-paid-by");
  if (!select) return;
  const meId = shoppingState.isGuest ? "guest-me" : shoppingState.user.id;
  select.innerHTML = "";
  shoppingState.members.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.user_id;
    opt.textContent = !shoppingState.isGuest && m.user_id === meId ? `${m.display_name} (ฉัน)` : m.display_name;
    select.appendChild(opt);
  });
  select.value = meId;
}

function initShoppingTabs() {
  const tabs = document.querySelectorAll("#shopping-tabs [role='tab']");
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      document.getElementById("tab-restock").style.display = target === "restock" ? "block" : "none";
      document.getElementById("tab-split").style.display = target === "split" ? "block" : "none";
    });
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get("tab") === "split") {
    tabs[1]?.click();
  }
}

async function loadShoppingHousehold() {
  const households = await getMyHouseholds(shoppingState.user.id);
  shoppingState.household = pickCurrentHousehold(households);

  const line = document.getElementById("shopping-household-line");
  if (!shoppingState.household) {
    line.textContent = "";
    document.getElementById("shopping-no-household").style.display = "block";
    return;
  }

  line.textContent = "";
  line.appendChild(icon("house", { size: 16 }));
  const strong = document.createElement("strong");
  strong.textContent = shoppingState.household.name;
  line.appendChild(strong);

  document.getElementById("shopping-panel").style.display = "block";

  if (typeof migrateGuestDataToHousehold === "function") {
    const migrated = await migrateGuestDataToHousehold(shoppingState.household.id, shoppingState.user.id);
    if (migrated.migratedTotal > 0) {
      const banner = document.getElementById("shopping-migrate-banner");
      banner.textContent = `ย้ายข้อมูลที่จดไว้ในโหมดทดลอง (${migrated.migratedTotal} รายการ) เข้าบ้าน "${shoppingState.household.name}" เรียบร้อยแล้ว!`;
      banner.style.display = "block";
    }
  }

  await loadHouseholdMembers();
  await Promise.all([loadRestockItems(), loadExpenses()]);
  subscribeShoppingRealtime();
}

async function loadHouseholdMembers() {
  const { data } = await supabaseClient
    .from("household_members")
    .select("user_id, display_name")
    .eq("household_id", shoppingState.household.id);

  shoppingState.members = data || [];
  populatePaidBySelect();
}

function getMemberName(userId) {
  const found = shoppingState.members.find((m) => m.user_id === userId);
  return found ? found.display_name : "สมาชิก";
}

function showSchemaMissingNotice() {
  const notice = document.getElementById("shopping-schema-notice");
  notice.textContent =
    "ยังไม่ได้สร้างตาราง restock_items / shared_expenses ใน Supabase — กรุณารันไฟล์ supabase/shopping-split.sql ใน SQL Editor ก่อนใช้งาน";
  notice.style.display = "block";
}

// ============ แท็บ 1: รายการซื้อซ้ำ ============

async function loadRestockItems() {
  if (shoppingState.isGuest) {
    shoppingState.restockItems = getGuestRestockItems().sort((a, b) => Number(a.checked) - Number(b.checked));
    renderRestockList();
    return;
  }

  const { data, error } = await supabaseClient
    .from("restock_items")
    .select("*")
    .eq("household_id", shoppingState.household.id)
    .order("checked", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    if (error.code === "42P01" || error.message?.includes("does not exist")) {
      showSchemaMissingNotice();
    }
    console.error("loadRestockItems error:", error.message);
    return;
  }

  shoppingState.restockItems = data || [];
  renderRestockList();
}

async function handleAddRestock(e) {
  e.preventDefault();
  const name = document.getElementById("restock-name").value.trim();
  const quantity = Math.max(1, Number(document.getElementById("restock-qty").value) || 1);
  const unit = document.getElementById("restock-unit").value.trim() || "ชิ้น";
  const priceRaw = document.getElementById("restock-price").value.trim();
  const estimated_price = priceRaw !== "" ? Math.max(0, Number(priceRaw)) : null;
  const split_type = getChoice("restock-split-type") || "shared";

  if (!name) return;

  if (shoppingState.isGuest) {
    addGuestRestockItem({ name, quantity, unit, estimated_price, split_type });
    e.target.reset();
    document.getElementById("restock-qty").value = "1";
    document.getElementById("restock-unit").value = "ชิ้น";
    setChoice("restock-split-type", "shared");
    await loadRestockItems();
    return;
  }

  const { error } = await supabaseClient.from("restock_items").insert({
    household_id: shoppingState.household.id,
    added_by: shoppingState.user.id,
    name,
    quantity,
    unit,
    estimated_price,
    split_type,
  });

  if (error) {
    alert("เพิ่มรายการไม่สำเร็จ กรุณาลองใหม่");
    console.error("addRestock error:", error.message);
    return;
  }

  e.target.reset();
  document.getElementById("restock-qty").value = "1";
  document.getElementById("restock-unit").value = "ชิ้น";
  setChoice("restock-split-type", "shared");
  await loadRestockItems();
}

function showShoppingToast(message) {
  const toast = document.getElementById("shopping-toast");
  if (!toast) return;
  toast.innerHTML = "";
  toast.style.display = "flex";
  const span = document.createElement("span");
  span.textContent = message;
  toast.appendChild(span);
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "icon-btn";
  closeBtn.setAttribute("aria-label", "ปิด");
  closeBtn.appendChild(icon("x", { size: 16 }));
  closeBtn.addEventListener("click", () => {
    toast.style.display = "none";
  });
  toast.appendChild(closeBtn);
}

function renderRestockList() {
  const container = document.getElementById("restock-list-container");
  container.innerHTML = "";

  // ถ้ามีรายการอยู่แล้ว พับฟอร์มบนมือถือตอนโหลดครั้งแรกเพื่อให้เห็นรายการทันที
  const details = document.getElementById("restock-form-details");
  if (details && !details.dataset.userToggled) {
    details.open = shoppingState.restockItems.length === 0;
  }

  if (shoppingState.restockItems.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.appendChild(icon("list-checks", { size: 40 }));
    const p = document.createElement("p");
    p.textContent = "ยังไม่มีรายการซื้อซ้ำ เพิ่มด้านบนหรือกด \"ใช้หมด\" จากหน้าของในบ้าน";
    empty.appendChild(p);
    container.appendChild(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = "pantry-list";

  shoppingState.restockItems.forEach((item) => {
    const card = document.createElement("article");
    card.className = `card shopping-row${item.checked ? " is-checked" : ""}`;

    const checkLabel = document.createElement("label");
    checkLabel.className = "shopping-check-wrap";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = Boolean(item.checked);
    cb.setAttribute("aria-label", `ซื้อ ${item.name} แล้ว`);
    cb.addEventListener("change", () => toggleRestockChecked(item, cb.checked));
    checkLabel.appendChild(cb);
    card.appendChild(checkLabel);

    const body = document.createElement("div");
    body.className = "shopping-row-body";

    const title = document.createElement("strong");
    title.textContent = item.name;
    body.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "shopping-meta";
    const parts = [`${item.quantity} ${item.unit}`];
    if (typeof item.estimated_price === "number") parts.push(`~฿${item.estimated_price}`);
    meta.appendChild(document.createTextNode(parts.join(" · ")));

    const pill = document.createElement("span");
    pill.className = `status-pill ${item.split_type === "shared" ? "status-ok" : "status-none"}`;
    pill.textContent = item.split_type === "shared" ? "หารร่วมกัน" : "ส่วนตัว";
    meta.appendChild(pill);
    body.appendChild(meta);
    card.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "shopping-row-actions";

    if (item.checked) {
      const moveBtn = document.createElement("button");
      moveBtn.type = "button";
      moveBtn.className = "btn btn-secondary btn-small";
      moveBtn.textContent = "เข้าตู้";
      moveBtn.title = "ย้ายเข้าของในบ้าน (และบันทึกค่าใช้จ่ายถ้ามีราคา)";
      moveBtn.addEventListener("click", () => moveRestockToPantry(item));
      actions.appendChild(moveBtn);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn";
    delBtn.setAttribute("aria-label", "ลบรายการ");
    delBtn.appendChild(icon("trash-2", { size: 18 }));
    delBtn.addEventListener("click", () => deleteRestockItem(item.id));
    actions.appendChild(delBtn);

    card.appendChild(actions);
    list.appendChild(card);
  });

  container.appendChild(list);
}

async function toggleRestockChecked(item, checked) {
  if (shoppingState.isGuest) {
    const all = getGuestRestockItems().map((it) =>
      it.id === item.id ? { ...it, checked, updated_at: new Date().toISOString() } : it
    );
    saveGuestRestockItems(all);
    await loadRestockItems();
    return;
  }
  await supabaseClient
    .from("restock_items")
    .update({ checked, updated_at: new Date().toISOString() })
    .eq("id", item.id);
  await loadRestockItems();
}

async function deleteRestockItem(id) {
  if (shoppingState.isGuest) {
    saveGuestRestockItems(getGuestRestockItems().filter((it) => it.id !== id));
    await loadRestockItems();
    return;
  }
  await supabaseClient.from("restock_items").delete().eq("id", id);
  await loadRestockItems();
}

async function moveRestockToPantry(item) {
  if (shoppingState.isGuest) {
    const res = addGuestPantryItems([
      { name: item.name, quantity: item.quantity, unit: item.unit, item_type: "food", location: "pantry" },
    ]);
    if (!res.ok && res.reason === "limit") {
      alert(`ของในบ้านโหมดทดลองครบ ${res.max} รายการแล้ว — สมัครฟรีเพื่อบันทึกไม่จำกัดครับ`);
      return;
    }
    if (typeof item.estimated_price === "number" && item.estimated_price > 0) {
      addGuestExpenses([
        { title: item.name, amount: item.estimated_price, split_type: item.split_type || "shared", paid_by: "guest-me" },
      ]);
    }
    saveGuestRestockItems(getGuestRestockItems().filter((it) => it.id !== item.id));
    await Promise.all([loadRestockItems(), loadExpenses()]);
    showShoppingToast(
      typeof item.estimated_price === "number" && item.estimated_price > 0
        ? `ย้าย "${item.name}" เข้าของในบ้านและบันทึกค่าใช้จ่าย ฿${item.estimated_price} แล้ว`
        : `ย้าย "${item.name}" เข้าของในบ้านแล้ว`
    );
    return;
  }

  const { error } = await supabaseClient.from("pantry_items").insert({
    household_id: shoppingState.household.id,
    added_by: shoppingState.user.id,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    item_type: "food",
    location: "pantry",
    status: "active",
  });
  if (error) {
    alert("ย้ายเข้าของในบ้านไม่สำเร็จ");
    return;
  }

  if (typeof item.estimated_price === "number" && item.estimated_price > 0) {
    await supabaseClient.from("shared_expenses").insert({
      household_id: shoppingState.household.id,
      title: item.name,
      amount: item.estimated_price,
      split_type: item.split_type || "shared",
      paid_by: shoppingState.user.id,
    });
  }

  await supabaseClient.from("restock_items").delete().eq("id", item.id);
  await Promise.all([loadRestockItems(), loadExpenses()]);
  showShoppingToast(
    typeof item.estimated_price === "number" && item.estimated_price > 0
      ? `ย้าย "${item.name}" เข้าของในบ้านและบันทึกค่าใช้จ่าย ฿${item.estimated_price} แล้ว`
      : `ย้าย "${item.name}" เข้าของในบ้านแล้ว`
  );
}

// ============ แท็บ 2: หารค่าของ & พร้อมเพย์ ============

async function loadExpenses() {
  if (shoppingState.isGuest) {
    shoppingState.expenses = getGuestExpenses().sort((a, b) => Number(a.settled) - Number(b.settled));
    renderSettlementSummary();
    renderExpenseList();
    return;
  }

  const { data, error } = await supabaseClient
    .from("shared_expenses")
    .select("*")
    .eq("household_id", shoppingState.household.id)
    .order("settled", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    if (error.code === "42P01" || error.message?.includes("does not exist")) {
      showSchemaMissingNotice();
    }
    console.error("loadExpenses error:", error.message);
    return;
  }

  shoppingState.expenses = data || [];
  renderSettlementSummary();
  renderExpenseList();
}

async function handleAddExpense(e) {
  e.preventDefault();
  const title = document.getElementById("expense-title").value.trim();
  const amount = Number(document.getElementById("expense-amount").value);
  const paid_by = document.getElementById("expense-paid-by").value || (shoppingState.isGuest ? "guest-me" : shoppingState.user.id);
  const split_type = getChoice("expense-split-type") || "shared";

  if (!title || !Number.isFinite(amount) || amount <= 0) return;

  if (shoppingState.isGuest) {
    addGuestExpenses([{ title, amount, split_type, paid_by }]);
    e.target.reset();
    document.getElementById("expense-paid-by").value = "guest-me";
    setChoice("expense-split-type", "shared");
    await loadExpenses();
    return;
  }

  const { error } = await supabaseClient.from("shared_expenses").insert({
    household_id: shoppingState.household.id,
    title,
    amount,
    split_type,
    paid_by,
  });

  if (error) {
    alert("บันทึกค่าใช้จ่ายไม่สำเร็จ กรุณาลองใหม่");
    console.error("addExpense error:", error.message);
    return;
  }

  e.target.reset();
  document.getElementById("expense-paid-by").value = shoppingState.user.id;
  setChoice("expense-split-type", "shared");
  await loadExpenses();
}

// คำนวณยอดสุทธิที่แต่ละคนต้องโอนให้กัน (นับเฉพาะรายการ shared ที่ยัง settled = false)
function computeTransfers() {
  const activeShared = shoppingState.expenses.filter((e) => !e.settled && e.split_type === "shared");
  const totalShared = activeShared.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const memberIds = shoppingState.members.map((m) => m.user_id);
  const count = Math.max(1, memberIds.length);
  const perPerson = totalShared / count;

  const paidMap = Object.fromEntries(memberIds.map((id) => [id, 0]));
  activeShared.forEach((e) => {
    paidMap[e.paid_by] = (paidMap[e.paid_by] || 0) + Number(e.amount || 0);
  });

  const debtors = [];
  const creditors = [];
  Object.entries(paidMap).forEach(([uid, paid]) => {
    const net = Math.round((paid - perPerson) * 100) / 100;
    if (net < -0.5) debtors.push({ user_id: uid, amount: -net });
    else if (net > 0.5) creditors.push({ user_id: uid, amount: net });
  });

  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay >= 0.5) {
      transfers.push({
        from: debtors[i].user_id,
        to: creditors[j].user_id,
        amount: Math.round(pay * 100) / 100,
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount < 0.5) i++;
    if (creditors[j].amount < 0.5) j++;
  }

  return { totalShared, perPerson, activeShared, transfers };
}

function renderSettlementSummary() {
  const container = document.getElementById("settlement-summary");
  container.innerHTML = "";

  const { totalShared, perPerson, activeShared, transfers } = computeTransfers();

  const stats = document.createElement("p");
  stats.className = "text-muted";
  stats.style.marginTop = "0";
  stats.textContent = `ยอดส่วนกลางค้างเคลียร์: ฿${totalShared.toFixed(2)} (${shoppingState.members.length} คน · เฉลี่ยคนละ ฿${perPerson.toFixed(2)})`;
  container.appendChild(stats);

  if (transfers.length === 0) {
    const ok = document.createElement("p");
    ok.textContent = activeShared.length === 0 ? "ยังไม่มีรายการส่วนกลางที่ค้างเคลียร์" : "ยอดหารลงตัวแล้ว ไม่มียอดค้างโอน";
    container.appendChild(ok);
    return;
  }

  const list = document.createElement("div");
  list.className = "settlement-list";
  transfers.forEach((t) => {
    const row = document.createElement("div");
    row.className = "settlement-row";

    const text = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${getMemberName(t.from)} → โอนให้ ${getMemberName(t.to)}`;
    text.appendChild(strong);
    const amt = document.createElement("span");
    amt.className = "settlement-amount";
    amt.textContent = `฿${t.amount.toFixed(2)}`;
    text.appendChild(amt);
    row.appendChild(text);

    const qrBtn = document.createElement("button");
    qrBtn.type = "button";
    qrBtn.className = "btn btn-primary btn-small";
    qrBtn.textContent = "สร้าง QR พร้อมเพย์";
    qrBtn.addEventListener("click", () => openPromptPayCard(t));
    row.appendChild(qrBtn);

    list.appendChild(row);
  });
  container.appendChild(list);

  const settleWrap = document.createElement("div");
  settleWrap.className = "hero-actions";
  const settleBtn = document.createElement("button");
  settleBtn.type = "button";
  settleBtn.className = "btn btn-secondary btn-small";
  settleBtn.textContent = "บันทึกว่าเคลียร์ยอดทั้งหมดแล้ว";
  settleBtn.addEventListener("click", () => markAllSharedSettled(activeShared));
  settleWrap.appendChild(settleBtn);
  container.appendChild(settleWrap);
}

function openPromptPayCard(transfer) {
  const card = document.getElementById("promptpay-card");
  document.getElementById("promptpay-subtitle").textContent =
    `ยอดที่ ${getMemberName(transfer.from)} ต้องโอนให้ ${getMemberName(transfer.to)}: ฿${transfer.amount.toFixed(2)}`;
  document.getElementById("promptpay-amount").value = transfer.amount.toFixed(2);
  document.getElementById("promptpay-error").style.display = "none";
  document.getElementById("promptpay-qr-output").style.display = "none";
  card.style.display = "block";
  card.scrollIntoView({ behavior: "smooth", block: "start" });

  // ถ้ามีเบอร์พร้อมเพย์ที่เคยบันทึกไว้แล้ว ให้สร้าง QR ทันทีเลย
  if (document.getElementById("promptpay-target").value.trim()) {
    document.getElementById("promptpay-form").requestSubmit();
  }
}

async function handleGeneratePromptPay(e) {
  e.preventDefault();
  const target = document.getElementById("promptpay-target").value.trim();
  const amount = document.getElementById("promptpay-amount").value.trim();
  const errEl = document.getElementById("promptpay-error");
  const outEl = document.getElementById("promptpay-qr-output");
  const canvas = document.getElementById("promptpay-canvas");

  errEl.style.display = "none";
  const res = await renderPromptPayQrToCanvas(canvas, target, amount);
  if (!res.ok) {
    errEl.textContent = res.error;
    errEl.style.display = "block";
    outEl.style.display = "none";
    return;
  }

  document.getElementById("promptpay-caption").textContent =
    `พร้อมเพย์ ${res.target.display}${res.amount ? ` · ยอด ฿${res.amount.toFixed(2)}` : ""}`;
  outEl.style.display = "flex";
}

async function markAllSharedSettled(activeShared, slipUrl = null, skipConfirm = false) {
  if (!skipConfirm && !confirm(`ยืนยันเคลียร์ยอดรายการส่วนกลางทั้งหมด ${activeShared.length} รายการ?`)) return;
  const ids = new Set(activeShared.map((e) => e.id));
  const now = new Date().toISOString();

  if (shoppingState.isGuest) {
    saveGuestExpenses(
      getGuestExpenses().map((e) =>
        ids.has(e.id)
          ? { ...e, settled: true, settled_at: now, slip_url: slipUrl || e.slip_url || null }
          : e
      )
    );
    document.getElementById("promptpay-card").style.display = "none";
    await loadExpenses();
    return;
  }

  for (const exp of activeShared) {
    const changes = { settled: true, settled_at: now };
    if (slipUrl) changes.note = attachSlipToNote(exp.note, slipUrl);
    const { error } = await supabaseClient.from("shared_expenses").update(changes).eq("id", exp.id);
    if (error) {
      alert("อัปเดตไม่สำเร็จ กรุณาลองใหม่");
      return;
    }
  }
  document.getElementById("promptpay-card").style.display = "none";
  await loadExpenses();
}

// ============ จ่ายแล้วรายหัวข้อ + แนบสลิป + แสดงวันเวลาที่จ่าย ============

function parseExpenseNote(exp) {
  const raw = String(exp?.note || "");
  const match = raw.match(/\[slip:([^\]]+)\]/);
  const slipUrl = exp?.slip_url || (match ? match[1] : null);
  const text = raw.replace(/\s*\[slip:[^\]]+\]\s*/g, " ").trim();
  return { text, slipUrl };
}

function attachSlipToNote(existingNote, slipUrl) {
  const cleaned = String(existingNote || "").replace(/\s*\[slip:[^\]]+\]\s*/g, " ").trim();
  const tag = `[slip:${slipUrl}]`;
  if (!cleaned) return tag.slice(0, 500);
  const maxTextLen = Math.max(0, 500 - tag.length - 1);
  return `${cleaned.slice(0, maxTextLen)} ${tag}`.trim();
}

function formatPaidTimestamp(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const datePart = d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
  const timePart = d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${datePart} · ${timePart} น.`;
}

function triggerSlipUpload(target) {
  shoppingState.pendingSlipTarget = target;
  const input = document.getElementById("expense-slip-input");
  input.value = "";
  input.click();
}

async function handleSlipFileSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  const target = shoppingState.pendingSlipTarget;
  shoppingState.pendingSlipTarget = null;
  if (!file || !target) return;

  let slipUrl = null;
  try {
    if (shoppingState.isGuest) {
      const { base64, mimeType } = await resizeImageToBase64(file, 480, 0.72);
      slipUrl = `data:${mimeType};base64,${base64}`;
    } else {
      slipUrl = await uploadProductImage(file);
    }
  } catch (err) {
    console.error("slip upload error:", err);
    alert("อัปโหลดรูปสลิปไม่สำเร็จ กรุณาลองใหม่");
    return;
  }

  if (target.mode === "all") {
    const activeShared = shoppingState.expenses.filter((x) => !x.settled && x.split_type === "shared");
    if (activeShared.length > 0) {
      await markAllSharedSettled(activeShared, slipUrl, true);
    }
  } else if (target.mode === "single" && target.expense) {
    await markSingleExpensePaid(target.expense, slipUrl);
  }
}

async function markSingleExpensePaid(exp, slipUrl = null) {
  const now = new Date().toISOString();
  if (shoppingState.isGuest) {
    saveGuestExpenses(
      getGuestExpenses().map((x) =>
        x.id === exp.id
          ? { ...x, settled: true, settled_at: now, slip_url: slipUrl || x.slip_url || null }
          : x
      )
    );
    await loadExpenses();
    return;
  }

  const changes = { settled: true, settled_at: now };
  if (slipUrl) changes.note = attachSlipToNote(exp.note, slipUrl);
  const { error } = await supabaseClient.from("shared_expenses").update(changes).eq("id", exp.id);
  if (error) {
    alert("บันทึกสถานะไม่สำเร็จ กรุณาลองใหม่");
    return;
  }
  await loadExpenses();
}

async function unmarkSingleExpensePaid(exp) {
  if (!confirm(`เปลี่ยน "${exp.title}" กลับเป็นยังไม่จ่าย?`)) return;
  if (shoppingState.isGuest) {
    saveGuestExpenses(
      getGuestExpenses().map((x) =>
        x.id === exp.id ? { ...x, settled: false, settled_at: null } : x
      )
    );
    await loadExpenses();
    return;
  }

  const { error } = await supabaseClient
    .from("shared_expenses")
    .update({ settled: false, settled_at: null })
    .eq("id", exp.id);
  if (error) {
    alert("อัปเดตไม่สำเร็จ");
    return;
  }
  await loadExpenses();
}

function openSlipModal(title, paidTime, slipUrl) {
  document.getElementById("slip-modal-title").textContent = `สลิป: ${title}`;
  document.getElementById("slip-modal-meta").textContent = paidTime ? `บันทึกว่าจ่ายเมื่อ ${paidTime}` : "";
  document.getElementById("slip-modal-img").src = slipUrl;
  document.getElementById("slip-modal").style.display = "flex";
}

function closeSlipModal() {
  document.getElementById("slip-modal").style.display = "none";
  document.getElementById("slip-modal-img").src = "";
}

function renderExpenseList() {
  const container = document.getElementById("expense-list-container");
  container.innerHTML = "";

  if (shoppingState.expenses.length === 0) return;

  const h2 = document.createElement("h2");
  h2.textContent = "ประวัติค่าของในบ้าน";
  container.appendChild(h2);

  const list = document.createElement("div");
  list.className = "pantry-list";

  shoppingState.expenses.forEach((exp) => {
    const { text: noteText, slipUrl } = parseExpenseNote(exp);
    const paidTime = formatPaidTimestamp(exp.settled_at);

    const card = document.createElement("article");
    card.className = `card expense-card${exp.settled ? " is-settled" : ""}`;

    const topRow = document.createElement("div");
    topRow.className = "expense-card-top";

    const body = document.createElement("div");
    body.className = "shopping-row-body";

    const title = document.createElement("strong");
    title.textContent = exp.title;
    body.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "shopping-meta";
    meta.appendChild(document.createTextNode(`จ่ายโดย ${getMemberName(exp.paid_by)} · ฿${Number(exp.amount).toFixed(2)}`));

    const splitPill = document.createElement("span");
    splitPill.className = `status-pill ${exp.split_type === "shared" ? "status-ok" : "status-none"}`;
    splitPill.textContent = exp.split_type === "shared" ? "หารร่วมกัน" : "ส่วนตัว";
    meta.appendChild(splitPill);

    if (exp.settled) {
      const donePill = document.createElement("span");
      donePill.className = "status-pill status-ok";
      donePill.textContent = "จ่ายแล้ว";
      meta.appendChild(donePill);
    }

    body.appendChild(meta);

    if (exp.settled && paidTime) {
      const timeLine = document.createElement("p");
      timeLine.className = "expense-paid-time text-muted";
      timeLine.textContent = `จ่ายเมื่อ ${paidTime}${slipUrl ? " · มีสลิปแนบ" : ""}`;
      body.appendChild(timeLine);
    } else if (noteText) {
      const noteLine = document.createElement("p");
      noteLine.className = "expense-paid-time text-muted";
      noteLine.textContent = noteText;
      body.appendChild(noteLine);
    }

    topRow.appendChild(body);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn";
    delBtn.setAttribute("aria-label", "ลบรายการ");
    delBtn.appendChild(icon("trash-2", { size: 18 }));
    delBtn.addEventListener("click", async () => {
      if (!confirm(`ลบรายการ "${exp.title}"?`)) return;
      if (shoppingState.isGuest) {
        saveGuestExpenses(getGuestExpenses().filter((x) => x.id !== exp.id));
        await loadExpenses();
        return;
      }
      await supabaseClient.from("shared_expenses").delete().eq("id", exp.id);
      await loadExpenses();
    });
    topRow.appendChild(delBtn);
    card.appendChild(topRow);

    // แถบปุ่มจัดการสถานะจ่ายเงินรายหัวข้อ (เฉพาะรายการหารร่วมกัน หรือรายการที่มีสลิปแล้ว)
    if (exp.split_type === "shared" || slipUrl) {
      const actionBar = document.createElement("div");
      actionBar.className = "item-actions";

      if (!exp.settled) {
        const paidBtn = document.createElement("button");
        paidBtn.type = "button";
        paidBtn.className = "btn btn-secondary btn-small";
        paidBtn.appendChild(icon("check", { size: 16 }));
        paidBtn.appendChild(document.createTextNode("กดจ่ายแล้ว"));
        paidBtn.addEventListener("click", () => markSingleExpensePaid(exp));
        actionBar.appendChild(paidBtn);

        const slipBtn = document.createElement("button");
        slipBtn.type = "button";
        slipBtn.className = "btn btn-secondary btn-small";
        slipBtn.appendChild(icon("image", { size: 16 }));
        slipBtn.appendChild(document.createTextNode("แนบสลิป & จ่ายแล้ว"));
        slipBtn.addEventListener("click", () => triggerSlipUpload({ mode: "single", expense: exp }));
        actionBar.appendChild(slipBtn);
      } else {
        if (slipUrl) {
          const viewSlipBtn = document.createElement("button");
          viewSlipBtn.type = "button";
          viewSlipBtn.className = "btn btn-secondary btn-small";
          viewSlipBtn.appendChild(icon("image", { size: 16 }));
          viewSlipBtn.appendChild(document.createTextNode("ดูสลิปโอนเงิน"));
          viewSlipBtn.addEventListener("click", () => openSlipModal(exp.title, paidTime, slipUrl));
          actionBar.appendChild(viewSlipBtn);
        } else {
          const addSlipBtn = document.createElement("button");
          addSlipBtn.type = "button";
          addSlipBtn.className = "btn btn-secondary btn-small";
          addSlipBtn.appendChild(icon("image", { size: 16 }));
          addSlipBtn.appendChild(document.createTextNode("แนบสลิปเพิ่ม"));
          addSlipBtn.addEventListener("click", () => triggerSlipUpload({ mode: "single", expense: exp }));
          actionBar.appendChild(addSlipBtn);
        }

        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "text-btn";
        undoBtn.textContent = "เปลี่ยนเป็นยังไม่จ่าย";
        undoBtn.addEventListener("click", () => unmarkSingleExpensePaid(exp));
        actionBar.appendChild(undoBtn);
      }

      card.appendChild(actionBar);
    }

    list.appendChild(card);
  });

  container.appendChild(list);
}

// ============ Supabase Realtime Sync ============

function subscribeShoppingRealtime() {
  if (shoppingState.realtimeChannel) {
    supabaseClient.removeChannel(shoppingState.realtimeChannel);
  }
  const hid = shoppingState.household.id;
  shoppingState.realtimeChannel = supabaseClient
    .channel(`shopping-${hid}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "restock_items", filter: `household_id=eq.${hid}` },
      () => loadRestockItems()
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "shared_expenses", filter: `household_id=eq.${hid}` },
      () => loadExpenses()
    )
    .subscribe();
}
