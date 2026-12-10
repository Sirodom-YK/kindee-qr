// ระบบโหมดทดลองใช้งานฟรี (Guest Mode) — เก็บข้อมูลใน localStorage ของเครื่อง
// ให้ผู้ใช้ลองจดของในบ้าน, ลิสต์ซื้อซ้ำ, หารค่าของ, สร้าง QR พร้อมเพย์, ถ่ายใบเสร็จ และใช้ AI คิดเมนูได้จริงโดยไม่ต้องสมัครก่อน
// และเมื่อเข้าสู่ระบบ + มีบ้านแล้ว ระบบจะย้ายข้อมูลที่จดไว้ในเครื่องขึ้น Supabase ให้อัตโนมัติ

const GUEST_PANTRY_KEY = "kindee_guest_pantry_v1";
const GUEST_RESTOCK_KEY = "kindee_guest_restock_v1";
const GUEST_EXPENSES_KEY = "kindee_guest_expenses_v1";
const GUEST_MEMBERS_KEY = "kindee_guest_members_v1";
const GUEST_AI_QUOTA_KEY = "kindee_guest_ai_quota_v1";

const GUEST_MAX_PANTRY_ITEMS = 15;
const GUEST_DAILY_AI_LIMIT = 3;

function guestMakeId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? `guest-${crypto.randomUUID()}`
    : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function guestReadArray(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function guestWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn("guestWrite failed:", e);
    return false;
  }
}

// ============ Pantry (ของในบ้านในเครื่อง) ============

function getGuestPantryItems() {
  return guestReadArray(GUEST_PANTRY_KEY, []);
}

function saveGuestPantryItems(items) {
  return guestWrite(GUEST_PANTRY_KEY, items);
}

function addGuestPantryItems(newItems) {
  const existing = getGuestPantryItems();
  const activeCount = existing.filter((i) => i.status === "active").length;
  const remaining = Math.max(0, GUEST_MAX_PANTRY_ITEMS - activeCount);
  if (remaining === 0) {
    return { ok: false, reason: "limit", max: GUEST_MAX_PANTRY_ITEMS };
  }

  const now = new Date().toISOString();
  const toAdd = newItems.slice(0, remaining).map((item) => ({
    id: guestMakeId(),
    household_id: "guest",
    added_by: "guest-me",
    product_id: item.product_id || null,
    barcode: item.barcode || null,
    name: String(item.name || "").slice(0, 200),
    image_url: item.image_url || null,
    item_type: item.item_type || "food",
    location: item.location || "pantry",
    custom_type: item.custom_type ? String(item.custom_type).slice(0, 40) : null,
    custom_location: item.custom_location ? String(item.custom_location).slice(0, 40) : null,
    quantity: Number(item.quantity) || 1,
    unit: String(item.unit || "ชิ้น").slice(0, 20),
    expiry_date: item.expiry_date || null,
    date_kind: item.date_kind || "exp",
    note: item.note ? String(item.note).slice(0, 500) : null,
    status: "active",
    created_at: now,
    updated_at: now,
  }));

  saveGuestPantryItems([...toAdd, ...existing]);
  return {
    ok: true,
    addedCount: toAdd.length,
    truncated: newItems.length > toAdd.length,
    max: GUEST_MAX_PANTRY_ITEMS,
  };
}

// ============ Shopping & Split (ซื้อซ้ำ + หารค่าของในเครื่อง) ============

function getGuestRestockItems() {
  return guestReadArray(GUEST_RESTOCK_KEY, []);
}

function saveGuestRestockItems(items) {
  return guestWrite(GUEST_RESTOCK_KEY, items);
}

function addGuestRestockItem(item) {
  const existing = getGuestRestockItems();
  const now = new Date().toISOString();
  const entry = {
    id: guestMakeId(),
    household_id: "guest",
    added_by: "guest-me",
    name: String(item.name || "").slice(0, 200),
    quantity: Number(item.quantity) || 1,
    unit: String(item.unit || "ชิ้น").slice(0, 20),
    split_type: item.split_type === "personal" ? "personal" : "shared",
    estimated_price:
      typeof item.estimated_price === "number" && Number.isFinite(item.estimated_price)
        ? item.estimated_price
        : null,
    checked: false,
    created_at: now,
    updated_at: now,
  };
  saveGuestRestockItems([entry, ...existing]);
  return entry;
}

function getGuestExpenses() {
  return guestReadArray(GUEST_EXPENSES_KEY, []);
}

function saveGuestExpenses(items) {
  return guestWrite(GUEST_EXPENSES_KEY, items);
}

function addGuestExpenses(newExpenses) {
  const existing = getGuestExpenses();
  const now = new Date().toISOString();
  const toAdd = newExpenses.map((e) => ({
    id: guestMakeId(),
    household_id: "guest",
    title: String(e.title || "").slice(0, 200),
    amount: Number(e.amount) || 0,
    split_type: e.split_type === "personal" ? "personal" : "shared",
    paid_by: e.paid_by || "guest-me",
    settled: false,
    settled_at: null,
    note: e.note ? String(e.note).slice(0, 500) : null,
    created_at: now,
  }));
  saveGuestExpenses([...toAdd, ...existing]);
  return toAdd;
}

function getGuestMembers() {
  const saved = guestReadArray(GUEST_MEMBERS_KEY, []);
  if (saved.length > 0) return saved;
  return [
    { user_id: "guest-me", display_name: "ฉัน" },
    { user_id: "guest-2", display_name: "รูมเมท" },
  ];
}

function saveGuestMembers(members) {
  return guestWrite(GUEST_MEMBERS_KEY, members);
}

// ============ โควตา AI รายวันสำหรับโหมดทดลอง (กันโควตาฟรีเต็มไว) ============

function getGuestAiQuota() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const raw = localStorage.getItem(GUEST_AI_QUOTA_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.date === today && typeof parsed.used === "number") {
      return { date: today, used: parsed.used, remaining: Math.max(0, GUEST_DAILY_AI_LIMIT - parsed.used), limit: GUEST_DAILY_AI_LIMIT };
    }
  } catch {}
  return { date: today, used: 0, remaining: GUEST_DAILY_AI_LIMIT, limit: GUEST_DAILY_AI_LIMIT };
}

function consumeGuestAiQuota() {
  const q = getGuestAiQuota();
  if (q.remaining <= 0) return { allowed: false, ...q };
  const nextUsed = q.used + 1;
  guestWrite(GUEST_AI_QUOTA_KEY, { date: q.date, used: nextUsed });
  return { allowed: true, date: q.date, used: nextUsed, remaining: Math.max(0, q.limit - nextUsed), limit: q.limit };
}

// ============ ย้ายข้อมูลที่จดไว้ในเครื่องขึ้น Supabase อัตโนมัติหลังล็อกอิน ============

async function migrateGuestDataToHousehold(householdId, userId) {
  if (!householdId || !userId || typeof supabaseClient === "undefined") {
    return { migratedTotal: 0 };
  }

  let migratedPantry = 0;
  let migratedRestock = 0;
  let migratedExpenses = 0;

  const guestPantry = getGuestPantryItems().filter((i) => i.status === "active");
  if (guestPantry.length > 0) {
    const payload = guestPantry.map((i) => ({
      household_id: householdId,
      added_by: userId,
      product_id: i.product_id || null,
      barcode: i.barcode || null,
      name: i.name,
      image_url: i.image_url && !String(i.image_url).startsWith("data:") ? i.image_url : null,
      item_type: i.item_type || "food",
      location: i.location || "pantry",
      custom_type: i.custom_type || null,
      custom_location: i.custom_location || null,
      quantity: Number(i.quantity) || 1,
      unit: i.unit || "ชิ้น",
      expiry_date: i.expiry_date || null,
      date_kind: i.date_kind || "exp",
      note: i.note || null,
      status: "active",
    }));
    const { error } = await supabaseClient.from("pantry_items").insert(payload);
    if (!error) {
      migratedPantry = payload.length;
      localStorage.removeItem(GUEST_PANTRY_KEY);
    }
  }

  const guestRestock = getGuestRestockItems();
  if (guestRestock.length > 0) {
    const payload = guestRestock.map((i) => ({
      household_id: householdId,
      added_by: userId,
      name: i.name,
      quantity: Number(i.quantity) || 1,
      unit: i.unit || "ชิ้น",
      split_type: i.split_type || "shared",
      estimated_price: i.estimated_price ?? null,
      checked: Boolean(i.checked),
    }));
    const { error } = await supabaseClient.from("restock_items").insert(payload);
    if (!error) {
      migratedRestock = payload.length;
      localStorage.removeItem(GUEST_RESTOCK_KEY);
    }
  }

  const guestExpenses = getGuestExpenses().filter((e) => !e.settled);
  if (guestExpenses.length > 0) {
    const guestMembers = getGuestMembers();
    const nameOf = (uid) => guestMembers.find((m) => m.user_id === uid)?.display_name || "สมาชิก";
    const payload = guestExpenses.map((e) => ({
      household_id: householdId,
      title: e.title,
      amount: Number(e.amount) || 0,
      split_type: e.split_type || "shared",
      paid_by: userId,
      note:
        e.paid_by !== "guest-me"
          ? `ย้ายจากโหมดทดลอง (เดิมระบุว่าจ่ายโดย ${nameOf(e.paid_by)})`
          : e.note || "ย้ายจากโหมดทดลอง",
    }));
    const { error } = await supabaseClient.from("shared_expenses").insert(payload);
    if (!error) {
      migratedExpenses = payload.length;
      localStorage.removeItem(GUEST_EXPENSES_KEY);
    }
  }

  const migratedTotal = migratedPantry + migratedRestock + migratedExpenses;
  return { migratedTotal, migratedPantry, migratedRestock, migratedExpenses };
}
