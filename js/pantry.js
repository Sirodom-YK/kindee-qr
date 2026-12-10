// หน้า "ของในบ้าน": รายการของของบ้านที่เลือก แยกกลุ่มตามวันหมดอายุ + ฟอร์มเพิ่ม/แก้ไข
// ทุกคนในบ้านเห็นและแก้รายการชุดเดียวกัน — สิทธิ์บังคับด้วย RLS is_household_member() ใน supabase/pantry.sql
// ออกแบบให้ใช้บนมือถือได้เร็ว: ตัวเลือกเป็นชิปแตะครั้งเดียว, วันที่มีทางลัด, ปุ่มเพิ่มลอยมุมขวาล่าง

const PLACEHOLDER_IMAGE = "assets/images/placeholder-product.svg";

const GROUPS = [
  { status: "expired", title: "หมดอายุแล้ว" },
  { status: "soon", title: `ใกล้หมดอายุ (ภายใน ${SOON_DAYS} วัน)` },
  { status: "ok", title: "ยังอีกนาน" },
  { status: "none", title: "ไม่ระบุวันหมดอายุ" },
];

const DATE_SHORTCUTS = [
  { label: "พรุ่งนี้", days: 1 },
  { label: "+3 วัน", days: 3 },
  { label: "+1 สัปดาห์", days: 7 },
  { label: "+1 เดือน", months: 1 },
  { label: "+3 เดือน", months: 3 },
  { label: "+6 เดือน", months: 6 },
  { label: "+1 ปี", months: 12 },
];

const pantryState = {
  user: null,
  isGuest: false,
  household: null,
  members: {}, // user_id → display_name ใช้แสดงว่าใครเพิ่มของ
  items: [],
  statusFilter: "", // "" | "expired" | "soon" — ตั้งจากแถบสรุปด้านบน
  searchQuery: "",
  editingItem: null,
  // ข้อมูลจากการสแกน/พิมพ์บาร์โค้ด ใช้ผูกกับสินค้าในระบบ
  lookup: { barcode: null, productId: null, imageUrl: null },
  selectedImageFile: null,
  realtimeChannel: null,
};

document.addEventListener("DOMContentLoaded", async () => {
  renderChoiceChips(
    document.getElementById("filter-location"),
    labelsToOptions(LOCATION_LABELS, LOCATION_ICONS, "ทุกที่เก็บ"),
    { onChange: renderItems }
  );
  renderChoiceChips(
    document.getElementById("filter-type"),
    labelsToOptions(ITEM_TYPE_LABELS, ITEM_TYPE_ICONS, "ทุกประเภท"),
    { onChange: renderItems }
  );
  renderChoiceChips(
    document.getElementById("item-type"),
    labelsToOptions(ITEM_TYPE_LABELS, ITEM_TYPE_ICONS),
    { value: "food", onChange: (val) => toggleCustomField("item-custom-type", val === "other", true) }
  );
  renderChoiceChips(
    document.getElementById("item-location"),
    labelsToOptions(LOCATION_LABELS, LOCATION_ICONS),
    { value: "pantry", onChange: (val) => toggleCustomField("item-custom-location", val === "other", true) }
  );
  renderChoiceChips(
    document.getElementById("item-date-kind"),
    [
      { value: "exp", label: "หมดอายุ (EXP)" },
      { value: "bbe", label: "ควรบริโภคก่อน (BBE)" },
    ],
    { value: "exp" }
  );
  renderDateShortcuts();

  document.getElementById("add-item-btn").addEventListener("click", () => openItemForm(null));
  document.getElementById("close-item-btn").addEventListener("click", closeItemForm);
  document.getElementById("delete-item-btn").addEventListener("click", handleDeleteItem);
  document.getElementById("item-form").addEventListener("submit", handleSaveItem);
  document.getElementById("start-scan-btn").addEventListener("click", () => {
    startBarcodeScanner("pantry-qr-reader", lookupCode);
  });
  document.getElementById("item-code-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const code = normalizeTypedCode(document.getElementById("item-code-input").value);
    if (code) lookupCode(code);
  });
  document.getElementById("item-no-expiry").addEventListener("change", (e) => {
    document.getElementById("item-expiry").disabled = e.target.checked;
  });
  document.getElementById("qty-minus").addEventListener("click", () => stepQuantity(-1));
  document.getElementById("qty-plus").addEventListener("click", () => stepQuantity(1));
  document.getElementById("item-image-camera").addEventListener("change", handleItemImageSelected);
  document.getElementById("item-image-file").addEventListener("change", handleItemImageSelected);
  document.getElementById("pantry-search-input").addEventListener("input", (e) => {
    pantryState.searchQuery = e.target.value.trim().toLowerCase();
    renderItems();
  });

  pantryState.user = await getCurrentUser();
  if (!pantryState.user) {
    await enterGuestPantryMode();
    applyPrefillFromQuery();
    return;
  }

  await loadHousehold();
  applyPrefillFromQuery();
});

async function enterGuestPantryMode() {
  pantryState.isGuest = true;
  pantryState.household = { id: "guest", name: "โหมดทดลอง (เครื่องนี้)" };
  pantryState.members = { "guest-me": "ฉัน" };

  document.getElementById("pantry-household-line").textContent = "โหมดทดลอง (เก็บในเครื่องนี้)";
  const reportLink = document.getElementById("pantry-report-link");
  if (reportLink) reportLink.style.display = "none";

  const guestBanner = document.getElementById("pantry-guest-banner");
  if (guestBanner) guestBanner.style.display = "flex";
  const loginLink = document.getElementById("pantry-login-link");
  if (loginLink) loginLink.href = "login.html?next=pantry.html";
  document.getElementById("pantry-panel").style.display = "block";
  document.getElementById("add-item-btn").style.display = "inline-flex";

  await loadItems();
}

function updateGuestBannerCount() {
  if (!pantryState.isGuest) return;
  const titleEl = document.getElementById("pantry-guest-title");
  if (titleEl) {
    titleEl.textContent = `โหมดทดลอง ${pantryState.items.length}/${GUEST_MAX_PANTRY_ITEMS} รายการ · ซิงก์ข้ามเครื่องและรับแจ้งเตือนได้ฟรี`;
  }
}

function applyPrefillFromQuery() {
  if (!pantryState.household) return;
  const params = new URLSearchParams(window.location.search);
  if (params.get("add") !== "1") return;

  const name = params.get("name") || "";
  const barcode = params.get("barcode") || null;
  const productId = params.get("product_id") || null;
  const imageUrl = params.get("image_url") || null;

  openItemForm(null);
  pantryState.lookup = { barcode, productId, imageUrl };
  if (name) document.getElementById("item-name").value = name;
  if (barcode) document.getElementById("item-code-input").value = barcode;
  setChoice("item-type", "food");
  renderItemImagePreview();
  if (name) {
    setLookupStatus(`เติมข้อมูล "${name}" จากหน้าสินค้าแล้ว — เลือกวันหมดอายุแล้วกดบันทึกได้เลย`);
  }

  // ล้าง query ออกจาก URL เพื่อไม่ให้รีเฟรชแล้วเปิดฟอร์มซ้ำ
  window.history.replaceState({}, "", window.location.pathname);
}

function renderDateShortcuts() {
  const container = document.getElementById("date-shortcuts");
  DATE_SHORTCUTS.forEach((shortcut) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = shortcut.label;
    chip.addEventListener("click", () => setExpiryDate(addToToday(shortcut)));
    container.appendChild(chip);
  });
}

// ใช้ทั้งปุ่มทางลัดและผลจาก OCR (js/pantry-ocr.js)
function setExpiryDate(isoDate) {
  document.getElementById("item-no-expiry").checked = false;
  const input = document.getElementById("item-expiry");
  input.disabled = false;
  input.value = isoDate;
}

function stepQuantity(delta) {
  const input = document.getElementById("item-quantity");
  const next = Math.max(0, (Number(input.value) || 0) + delta);
  input.value = String(next);
}

async function loadHousehold() {
  const households = await getMyHouseholds(pantryState.user.id);
  pantryState.household = pickCurrentHousehold(households);

  const line = document.getElementById("pantry-household-line");
  if (!pantryState.household) {
    line.textContent = "";
    document.getElementById("no-household").style.display = "block";
    return;
  }

  renderHouseholdLine(line, households);
  document.getElementById("pantry-panel").style.display = "block";
  document.getElementById("add-item-btn").style.display = "inline-flex";

  if (typeof migrateGuestDataToHousehold === "function") {
    const migrated = await migrateGuestDataToHousehold(pantryState.household.id, pantryState.user.id);
    if (migrated.migratedTotal > 0) {
      const banner = document.getElementById("pantry-migrate-banner");
      banner.textContent = `ย้ายข้อมูลที่จดไว้ในโหมดทดลอง (${migrated.migratedTotal} รายการ) เข้าบ้าน "${pantryState.household.name}" เรียบร้อยแล้ว!`;
      banner.style.display = "block";
    }
  }

  await Promise.all([loadMembers(), loadItems()]);
  subscribePantryRealtime();
}

function subscribePantryRealtime() {
  if (!pantryState.household) return;
  if (pantryState.realtimeChannel) {
    supabaseClient.removeChannel(pantryState.realtimeChannel);
  }
  const hid = pantryState.household.id;
  pantryState.realtimeChannel = supabaseClient
    .channel(`pantry-${hid}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "pantry_items", filter: `household_id=eq.${hid}` },
      () => loadItems()
    )
    .subscribe();
}

// อยู่บ้านเดียว: แสดงชื่อบ้าน / อยู่หลายบ้าน: ช่องเลือกบ้าน เปลี่ยนแล้วโหลดของบ้านนั้นทันที
// บ้านที่เลือกถูกจำไว้ (saveCurrentHouseholdId) หน้าบ้านของฉันและหน้ารายงานจึงใช้บ้านเดียวกัน
function renderHouseholdLine(line, households) {
  line.textContent = "";
  line.appendChild(icon("house", { size: 16 }));

  if (households.length > 1) {
    const select = document.createElement("select");
    select.id = "household-switch";
    select.className = "household-switch";
    select.setAttribute("aria-label", "เลือกบ้าน");
    households.forEach((h) => {
      const option = document.createElement("option");
      option.value = h.id;
      option.textContent = h.name;
      select.appendChild(option);
    });
    select.value = pantryState.household.id;
    select.addEventListener("change", () => switchHousehold(households, select.value));
    line.appendChild(select);
  } else {
    const name = document.createElement("strong");
    name.textContent = pantryState.household.name;
    line.appendChild(name);
  }

  const manageLink = document.createElement("a");
  manageLink.href = "household.html";
  manageLink.textContent = "จัดการบ้าน";
  line.appendChild(manageLink);
}

async function switchHousehold(households, householdId) {
  pantryState.household = households.find((h) => h.id === householdId);
  saveCurrentHouseholdId(householdId);

  // ฟอร์มที่เปิดค้างอยู่เป็นของบ้านเดิม — ปิดก่อน กันบันทึกของผิดบ้าน
  closeItemForm();
  setChoice("filter-location", "");
  setChoice("filter-type", "");
  pantryState.statusFilter = "";
  pantryState.items = [];
  renderItems();

  await Promise.all([loadMembers(), loadItems()]);
  subscribePantryRealtime();
}

async function loadMembers() {
  const { data } = await supabaseClient
    .from("household_members")
    .select("user_id, display_name")
    .eq("household_id", pantryState.household.id);
  pantryState.members = Object.fromEntries((data || []).map((m) => [m.user_id, m.display_name]));
}

async function loadItems() {
  if (pantryState.isGuest) {
    const active = getGuestPantryItems()
      .filter((item) => item.status === "active")
      .sort((a, b) => {
        if (!a.expiry_date && !b.expiry_date) return 0;
        if (!a.expiry_date) return 1;
        if (!b.expiry_date) return -1;
        return a.expiry_date.localeCompare(b.expiry_date);
      });
    pantryState.items = active;
    updateGuestBannerCount();
    renderItems();
    return;
  }

  const { data, error } = await supabaseClient
    .from("pantry_items")
    .select("*")
    .eq("household_id", pantryState.household.id)
    .eq("status", "active")
    .order("expiry_date", { ascending: true, nullsFirst: false });

  if (error) {
    console.error("loadItems error:", error.message);
    return;
  }
  pantryState.items = data;
  renderItems();
}

// ============ แสดงรายการ ============

function renderItems() {
  const location = getChoice("filter-location");
  const type = getChoice("filter-type");
  const query = pantryState.searchQuery;
  const items = pantryState.items.filter(
    (item) =>
      (!location || item.location === location) &&
      (!type || item.item_type === type) &&
      (!pantryState.statusFilter || getExpiryStatus(item) === pantryState.statusFilter) &&
      (!query ||
        (item.name && item.name.toLowerCase().includes(query)) ||
        (item.note && item.note.toLowerCase().includes(query)) ||
        (item.custom_type && item.custom_type.toLowerCase().includes(query)) ||
        (item.custom_location && item.custom_location.toLowerCase().includes(query)))
  );

  renderSummary();

  const container = document.getElementById("pantry-groups");
  container.innerHTML = "";

  if (items.length === 0) {
    container.appendChild(createEmptyState());
    return;
  }

  GROUPS.forEach(({ status, title }) => {
    const groupItems = items.filter((item) => getExpiryStatus(item) === status);
    if (groupItems.length === 0) return;

    const section = document.createElement("section");
    const h2 = document.createElement("h2");
    h2.className = "group-title";
    const dot = document.createElement("span");
    dot.className = `status-dot status-${status}`;
    h2.appendChild(dot);
    h2.appendChild(document.createTextNode(`${title} · ${groupItems.length}`));
    section.appendChild(h2);

    const list = document.createElement("div");
    list.className = "pantry-list";
    groupItems.forEach((item) => list.appendChild(createItemCard(item, status)));
    section.appendChild(list);

    container.appendChild(section);
  });
}

function createEmptyState() {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.appendChild(icon("package-open", { size: 40 }));
  const p = document.createElement("p");
  p.textContent =
    pantryState.items.length === 0
      ? "ยังไม่มีของในบ้าน กดปุ่ม \"เพิ่มของ\" มุมขวาล่างเพื่อเริ่มบันทึก"
      : "ไม่มีของที่ตรงกับตัวกรอง";
  empty.appendChild(p);
  return empty;
}

// แถบสรุปนับจากรายการทั้งหมด (ไม่สนตัวกรอง) เพื่อไม่ให้พลาดของที่ใกล้หมด แตะเพื่อกรองดูเฉพาะกลุ่ม
function renderSummary() {
  const counts = { expired: 0, soon: 0 };
  pantryState.items.forEach((item) => {
    const status = getExpiryStatus(item);
    if (status in counts) counts[status]++;
  });

  const strip = document.getElementById("summary-strip");
  strip.innerHTML = "";
  [
    { filter: "expired", label: "หมดอายุแล้ว", count: counts.expired },
    { filter: "soon", label: "ใกล้หมด", count: counts.soon },
    { filter: "", label: "ทั้งหมด", count: pantryState.items.length },
  ].forEach(({ filter, label, count }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(pantryState.statusFilter === filter));

    const number = document.createElement("strong");
    number.textContent = count;
    if (filter === "expired" && count > 0) number.style.color = "var(--color-danger)";
    if (filter === "soon" && count > 0) number.style.color = "var(--color-warning)";
    btn.appendChild(number);

    const caption = document.createElement("span");
    if (filter) {
      const dot = document.createElement("span");
      dot.className = `status-dot status-${filter}`;
      caption.appendChild(dot);
    }
    caption.appendChild(document.createTextNode(label));
    btn.appendChild(caption);

    btn.addEventListener("click", () => {
      // แตะซ้ำที่กลุ่มเดิม = เลิกกรอง
      pantryState.statusFilter = pantryState.statusFilter === filter ? "" : filter;
      renderItems();
    });
    strip.appendChild(btn);
  });
}

// ใช้ DOM API แทน innerHTML เพราะชื่อ/หมายเหตุเป็นข้อความที่สมาชิกพิมพ์เอง
function createItemCard(item, status) {
  const card = document.createElement("article");
  card.className = "card pantry-item";

  const img = document.createElement("img");
  img.src = item.image_url || PLACEHOLDER_IMAGE;
  img.alt = "";
  img.loading = "lazy";
  card.appendChild(img);

  const body = document.createElement("div");
  body.className = "pantry-item-body";

  const top = document.createElement("div");
  top.className = "pantry-item-top";
  const h3 = document.createElement("h3");
  h3.textContent = item.name;
  top.appendChild(h3);
  const pill = document.createElement("span");
  pill.className = `status-pill status-${status}`;
  if (status === "expired" || status === "soon") pill.appendChild(icon("clock", { size: 14 }));
  pill.appendChild(document.createTextNode(shortDaysLeft(item)));
  top.appendChild(pill);
  body.appendChild(top);

  const meta = document.createElement("p");
  meta.className = "text-muted";
  const locationText =
    item.location === "other" && item.custom_location
      ? item.custom_location
      : LOCATION_LABELS[item.location];
  const customTypeText = item.item_type === "other" && item.custom_type ? item.custom_type : null;
  meta.textContent = [
    customTypeText,
    locationText,
    `${formatQuantity(item.quantity)} ${item.unit}`,
    item.expiry_date && `${DATE_KIND_LABELS[item.date_kind]} ${formatThaiDate(item.expiry_date)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  body.appendChild(meta);

  const extra = [item.note, pantryState.members[item.added_by] && `เพิ่มโดย ${pantryState.members[item.added_by]}`]
    .filter(Boolean)
    .join(" · ");
  if (extra) {
    const note = document.createElement("p");
    note.className = "text-muted";
    note.textContent = extra;
    body.appendChild(note);
  }

  const actions = document.createElement("div");
  actions.className = "item-actions";
  actions.appendChild(createActionButton("minus", "ใช้ 1", () => handleUseOne(item)));
  actions.appendChild(createActionButton("check", "ใช้หมด", () => finishItem(item, "used")));
  actions.appendChild(createActionButton("trash-2", "ทิ้ง", () => finishItem(item, "discarded")));

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "icon-btn";
  editBtn.setAttribute("aria-label", `แก้ไข ${item.name}`);
  editBtn.appendChild(icon("pencil", { size: 18 }));
  editBtn.addEventListener("click", () => openItemForm(item));
  actions.appendChild(editBtn);

  body.appendChild(actions);
  card.appendChild(body);
  return card;
}

function createActionButton(iconName, text, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-secondary";
  btn.appendChild(icon(iconName, { size: 16 }));
  btn.appendChild(document.createTextNode(text));
  btn.addEventListener("click", onClick);
  return btn;
}

function formatQuantity(quantity) {
  return Number.isInteger(Number(quantity)) ? String(Number(quantity)) : Number(quantity).toFixed(1);
}

// ============ ใช้ / ทิ้ง ============

async function handleUseOne(item) {
  const remaining = Math.max(0, Number(item.quantity) - 1);
  if (remaining === 0) {
    await finishItem(item, "used");
    return;
  }
  await updateItem(item.id, { quantity: remaining });
}

// used = ใช้หมด, discarded = ทิ้ง — ไม่เด้ง confirm() ขัดจังหวะ แต่แสดงแถบ "เลิกทำ (Undo)" แทน
async function finishItem(item, status) {
  const prevQuantity = item.quantity;
  await updateItem(item.id, {
    status,
    quantity: status === "used" ? 0 : item.quantity,
    finished_at: new Date().toISOString(),
  });

  showFinishToast(item, status, prevQuantity);
}

function showFinishToast(item, status, prevQuantity) {
  const toast = document.getElementById("pantry-restock-toast");
  if (!toast) return;
  toast.innerHTML = "";
  toast.style.display = "flex";

  const text = document.createElement("span");
  text.textContent =
    status === "used" ? `ใช้ "${item.name}" หมดแล้ว` : `ทิ้ง "${item.name}" แล้ว`;
  toast.appendChild(text);

  const actions = document.createElement("div");
  actions.className = "restock-toast-actions";

  if (status === "used") {
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-small";
    addBtn.textContent = "+ ซื้อซ้ำ";
    addBtn.addEventListener("click", async () => {
      addBtn.disabled = true;
      if (pantryState.isGuest) {
        addGuestRestockItem({
          name: item.name,
          quantity: 1,
          unit: item.unit || "ชิ้น",
          split_type: "shared",
        });
      } else {
        const { error } = await supabaseClient.from("restock_items").insert({
          household_id: pantryState.household.id,
          added_by: pantryState.user.id,
          name: item.name,
          quantity: 1,
          unit: item.unit || "ชิ้น",
          split_type: "shared",
        });
        if (error) {
          text.textContent = "เพิ่มไม่สำเร็จ";
          addBtn.disabled = false;
          return;
        }
      }
      toast.innerHTML = "";
      const done = document.createElement("span");
      done.textContent = `เพิ่ม "${item.name}" ลงลิสต์ซื้อซ้ำแล้ว`;
      toast.appendChild(done);
      const goLink = document.createElement("a");
      goLink.className = "btn btn-secondary btn-small";
      goLink.href = "shopping.html";
      goLink.textContent = "ดูลิสต์";
      toast.appendChild(goLink);
    });
    actions.appendChild(addBtn);
  }

  const undoBtn = document.createElement("button");
  undoBtn.type = "button";
  undoBtn.className = "btn btn-secondary btn-small";
  undoBtn.textContent = "เลิกทำ";
  undoBtn.addEventListener("click", async () => {
    undoBtn.disabled = true;
    await updateItem(item.id, { status: "active", quantity: prevQuantity, finished_at: null });
    toast.style.display = "none";
  });
  actions.appendChild(undoBtn);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "icon-btn";
  closeBtn.setAttribute("aria-label", "ปิด");
  closeBtn.appendChild(icon("x", { size: 16 }));
  closeBtn.addEventListener("click", () => {
    toast.style.display = "none";
  });
  actions.appendChild(closeBtn);

  toast.appendChild(actions);
}

async function updateItem(itemId, changes) {
  if (pantryState.isGuest) {
    const all = getGuestPantryItems().map((it) =>
      it.id === itemId ? { ...it, ...changes, updated_at: new Date().toISOString() } : it
    );
    saveGuestPantryItems(all);
    await loadItems();
    return;
  }

  const { error } = await supabaseClient
    .from("pantry_items")
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq("id", itemId);

  if (error) {
    console.error("updateItem error:", error.message);
    alert("บันทึกไม่สำเร็จ กรุณาลองใหม่");
    return;
  }
  await loadItems();
}

// ============ ฟอร์มเพิ่ม/แก้ไข ============

function toggleCustomField(inputId, show, shouldFocus = false) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.style.display = show ? "block" : "none";
  if (show && shouldFocus) input.focus();
}

function openItemForm(item) {
  pantryState.editingItem = item;
  pantryState.selectedImageFile = null;
  pantryState.lookup = {
    barcode: item?.barcode || null,
    productId: item?.product_id || null,
    imageUrl: item?.image_url || null,
  };

  document.getElementById("item-form-title").textContent = item ? "แก้ไขของ" : "เพิ่มของ";
  document.getElementById("item-lookup").style.display = item ? "none" : "block";
  document.getElementById("delete-item-btn").style.display = item ? "inline-flex" : "none";
  setLookupStatus("");
  document.getElementById("item-code-input").value = "";

  const itemType = item?.item_type || "food";
  const itemLocation = item?.location || "pantry";
  document.getElementById("item-name").value = item?.name || "";
  setChoice("item-type", itemType);
  setChoice("item-location", itemLocation);
  const customTypeEl = document.getElementById("item-custom-type");
  if (customTypeEl) customTypeEl.value = item?.custom_type || "";
  const customLocEl = document.getElementById("item-custom-location");
  if (customLocEl) customLocEl.value = item?.custom_location || "";
  toggleCustomField("item-custom-type", itemType === "other");
  toggleCustomField("item-custom-location", itemLocation === "other");
  document.getElementById("item-quantity").value = item ? formatQuantity(item.quantity) : "1";
  document.getElementById("item-unit").value = item?.unit || "ชิ้น";
  document.getElementById("item-expiry").value = item?.expiry_date || "";
  setChoice("item-date-kind", item?.date_kind || "exp");
  const noExpiry = Boolean(item) && !item.expiry_date;
  document.getElementById("item-no-expiry").checked = noExpiry;
  document.getElementById("item-expiry").disabled = noExpiry;
  document.getElementById("item-note").value = item?.note || "";
  renderItemImagePreview();
  if (typeof clearExpiryOcrResult === "function") clearExpiryOcrResult(); // อยู่ใน js/pantry-ocr.js

  // ปุ่มลอยซ้อนกับปุ่มบันทึกบนมือถือ — ซ่อนระหว่างกรอกฟอร์ม
  document.getElementById("add-item-btn").style.display = "none";
  const section = document.getElementById("item-form-section");
  section.classList.remove("reveal");
  section.classList.add("is-visible");
  section.style.display = "block";
  section.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeItemForm() {
  stopBarcodeScanner();
  pantryState.editingItem = null;
  document.getElementById("item-form").reset();
  document.getElementById("item-form-section").style.display = "none";
  if (pantryState.household) {
    document.getElementById("add-item-btn").style.display = "inline-flex";
  }
}

function setLookupStatus(text) {
  const el = document.getElementById("item-lookup-status");
  el.textContent = text;
  el.style.display = text ? "block" : "none";
}

// สแกน/พิมพ์บาร์โค้ด → ค้นตามลำดับ แล้วเติมชื่อ รูป ประเภท (ที่เก็บ/หน่วย ถ้าเคยบันทึกในบ้านนี้)
//   1) ของที่บ้านนี้เคยบันทึกด้วยบาร์โค้ดเดียวกัน — แม่นที่สุด และทำงานได้แม้สินค้าไม่มีในฐานข้อมูลใดเลย
//   2) ตาราง products ของระบบเรา
//   3) เครือ Open Food Facts ทุกประเภท (อาหาร / เครื่องสำอาง / ของใช้ / อาหารสัตว์)
//   4) UPCitemdb ฐานข้อมูลบาร์โค้ดสากล (ฟรี 100 ครั้ง/วัน)
// ไม่พบเลย → ให้ถ่ายรูปสินค้าให้ AI อ่านชื่อ หรือพิมพ์เอง (บาร์โค้ดถูกจำไว้ ครั้งหน้าจะเจอจากข้อ 1)
async function lookupCode(code) {
  setLookupStatus(`กำลังค้นหา ${code}...`);
  pantryState.lookup.barcode = code;

  const steps = [
    () => findHouseholdItemByBarcode(code),
    () => findProductByScannedValue(code),
    () => (isLikelyBarcode(code) ? getProductFromOpenFoodFacts(code, { anyType: true }) : null),
    () => (isLikelyBarcode(code) ? findProductInUpcItemDb(code) : null),
  ];

  let product = null;
  for (const step of steps) {
    try {
      product = await step();
    } catch (err) {
      console.error("lookupCode step error:", err);
    }
    if (product?.name) break;
  }

  if (!product?.name) {
    setLookupStatus(
      `ไม่พบข้อมูลของบาร์โค้ด ${code} — กด "ถ่ายรูปสินค้า" ให้ AI อ่านชื่อ หรือพิมพ์ชื่อเองด้านล่าง`
    );
    document.getElementById("item-name").focus();
    return;
  }

  pantryState.lookup.productId = product.id || null;
  pantryState.lookup.imageUrl =
    product.image_url && product.image_url !== PLACEHOLDER_IMAGE ? product.image_url : null;
  document.getElementById("item-name").value = product.name;
  setChoice("item-type", guessItemType(product));
  if (product.location) setChoice("item-location", product.location);
  if (product.unit) document.getElementById("item-unit").value = product.unit;
  renderItemImagePreview();
  setLookupStatus(`พบ: ${product.name} (${product.sourceLabel || "ฐานข้อมูลสินค้า"}) — ตรวจชื่อ ใส่วันหมดอายุ แล้วกดบันทึก`);
}

// ของที่บ้านนี้เคยบันทึกด้วยบาร์โค้ดเดียวกัน (รวมของที่ใช้หมด/ทิ้งไปแล้ว) — ใช้ชื่อที่คนในบ้านตั้งเอง
async function findHouseholdItemByBarcode(code) {
  if (!pantryState.household) return null;
  if (pantryState.isGuest) {
    const found = getGuestPantryItems().find((i) => i.barcode === code);
    return found ? { ...found, id: found.product_id, sourceLabel: "เคยบันทึกในเครื่องนี้" } : null;
  }
  const { data, error } = await supabaseClient
    .from("pantry_items")
    .select("name, item_type, location, unit, image_url, product_id")
    .eq("household_id", pantryState.household.id)
    .eq("barcode", code)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  const item = data[0];
  return { ...item, id: item.product_id, sourceLabel: "เคยบันทึกในบ้านนี้" };
}

async function findProductInUpcItemDb(code) {
  const response = await lookupUpcItemDb(code); // อยู่ใน js/gemini.js
  if (!response.ok || !response.result) return null;
  const { name, brand, image_url } = response.result;
  const fullName = brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name;
  return { name: fullName, image_url, sourceLabel: "UPCitemdb" };
}

function handleItemImageSelected(e) {
  const file = e.target.files[0];
  e.target.value = ""; // เลือกไฟล์เดิมซ้ำได้อีกครั้ง
  if (!file) return;
  pantryState.selectedImageFile = file;
  renderItemImagePreview();
}

function renderItemImagePreview() {
  const img = document.getElementById("item-image-preview");
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);

  if (pantryState.selectedImageFile) {
    img.src = URL.createObjectURL(pantryState.selectedImageFile);
  } else {
    img.src = pantryState.lookup.imageUrl || PLACEHOLDER_IMAGE;
  }
}

async function handleSaveItem(e) {
  e.preventDefault();
  const noExpiry = document.getElementById("item-no-expiry").checked;
  const expiryDate = document.getElementById("item-expiry").value;

  if (!noExpiry && !expiryDate) {
    alert("กรุณาใส่วันหมดอายุ หรือติ๊ก \"ไม่มีวันหมดอายุบนฉลาก\"");
    return;
  }

  const submitBtn = e.target.querySelector("button[type=submit]");
  submitBtn.disabled = true;

  let imageUrl = pantryState.lookup.imageUrl;
  if (pantryState.selectedImageFile) {
    try {
      if (pantryState.isGuest) {
        const { base64, mimeType } = await resizeImageToBase64(pantryState.selectedImageFile, 320, 0.7);
        imageUrl = `data:${mimeType};base64,${base64}`;
      } else {
        imageUrl = await uploadProductImage(pantryState.selectedImageFile);
      }
    } catch (err) {
      submitBtn.disabled = false;
      alert(`อัปโหลดรูปไม่สำเร็จ: ${err.message}`);
      return;
    }
  }

  const note = document.getElementById("item-note").value.trim();
  const chosenType = getChoice("item-type") || "other";
  const chosenLocation = getChoice("item-location") || "other";
  const customTypeEl = document.getElementById("item-custom-type");
  const customLocEl = document.getElementById("item-custom-location");
  const customType = chosenType === "other" && customTypeEl ? customTypeEl.value.trim() || null : null;
  const customLocation = chosenLocation === "other" && customLocEl ? customLocEl.value.trim() || null : null;
  const payload = {
    name: document.getElementById("item-name").value.trim(),
    item_type: chosenType,
    location: chosenLocation,
    custom_type: customType,
    custom_location: customLocation,
    quantity: Number(document.getElementById("item-quantity").value),
    unit: document.getElementById("item-unit").value.trim() || "ชิ้น",
    expiry_date: noExpiry ? null : expiryDate,
    date_kind: getChoice("item-date-kind") || "exp",
    note: note || null,
    image_url: imageUrl,
    barcode: pantryState.lookup.barcode,
    product_id: pantryState.lookup.productId,
    updated_at: new Date().toISOString(),
  };

  if (pantryState.isGuest) {
    if (pantryState.editingItem) {
      const all = getGuestPantryItems().map((it) =>
        it.id === pantryState.editingItem.id ? { ...it, ...payload } : it
      );
      saveGuestPantryItems(all);
    } else {
      const res = addGuestPantryItems([payload]);
      if (!res.ok && res.reason === "limit") {
        submitBtn.disabled = false;
        alert(`โหมดทดลองบันทึกได้สูงสุด ${res.max} รายการ — เข้าสู่ระบบฟรีเพื่อบันทึกไม่จำกัดและซิงก์กับคนในบ้านครับ`);
        return;
      }
    }
    submitBtn.disabled = false;
    closeItemForm();
    await loadItems();
    return;
  }

  let error;
  if (pantryState.editingItem) {
    ({ error } = await supabaseClient
      .from("pantry_items")
      .update(payload)
      .eq("id", pantryState.editingItem.id));
  } else {
    ({ error } = await supabaseClient.from("pantry_items").insert({
      ...payload,
      household_id: pantryState.household.id,
      added_by: pantryState.user.id,
    }));
  }

  submitBtn.disabled = false;

  if (error) {
    console.error("save item error:", error.message);
    alert("บันทึกไม่สำเร็จ กรุณาตรวจสอบข้อมูลแล้วลองใหม่");
    return;
  }

  closeItemForm();
  await loadItems();
}

async function handleDeleteItem() {
  const item = pantryState.editingItem;
  if (!item) return;
  // ลบ = บันทึกผิด ไม่นับในรายงาน ต่างจาก "ใช้หมด/ทิ้ง" ที่นับในรายงาน
  if (!confirm(`ลบ "${item.name}" ออกจากรายการเลยใช่หรือไม่? (ใช้กรณีบันทึกผิด จะไม่นับในรายงาน)`)) {
    return;
  }

  if (pantryState.isGuest) {
    saveGuestPantryItems(getGuestPantryItems().filter((it) => it.id !== item.id));
    closeItemForm();
    await loadItems();
    return;
  }

  const { error } = await supabaseClient.from("pantry_items").delete().eq("id", item.id);
  if (error) {
    console.error("delete item error:", error.message);
    alert("ลบไม่สำเร็จ");
    return;
  }

  closeItemForm();
  await loadItems();
}
