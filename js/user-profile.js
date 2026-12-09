// โปรไฟล์แพ้อาหารและเป้าหมายสุขภาพของผู้ใช้
// เก็บใน localStorage ทันที (ใช้งานได้แม้ยังไม่ล็อกอิน) และซิงก์เข้า Supabase user_metadata เมื่อล็อกอินแล้ว

const HEALTH_PROFILE_KEY = "kindee_health_profile_v1";

const ALLERGEN_OPTIONS = [
  {
    id: "milk",
    label: "นม / แลคโตส",
    keywords: ["นม", "แลคโตส", "เวย์", "เนย", "ชีส", "ครีม", "milk", "lactose", "whey", "dairy", "casein", "butter", "cheese"],
  },
  {
    id: "peanut",
    label: "ถั่วลิสง",
    keywords: ["ถั่วลิสง", "peanut", "peanuts"],
  },
  {
    id: "tree_nut",
    label: "ถั่วเปลือกแข็ง",
    keywords: ["อัลมอนด์", "เม็ดมะม่วงหิมพานต์", "วอลนัท", "เฮเซลนัท", "พิสตาชิโอ", "แมคคาเดเมีย", "almond", "cashew", "walnut", "hazelnut", "pistachio", "nuts", "tree nut"],
  },
  {
    id: "gluten",
    label: "กลูเตน / แป้งสาลี",
    keywords: ["กลูเตน", "แป้งสาลี", "ข้าวสาลี", "ข้าวบาร์เลย์", "ข้าวไรย์", "gluten", "wheat", "barley", "rye"],
  },
  {
    id: "egg",
    label: "ไข่",
    keywords: ["ไข่", "ไข่ไก่", "ไข่เป็ด", "egg", "eggs", "albumin"],
  },
  {
    id: "soy",
    label: "ถั่วเหลือง",
    keywords: ["ถั่วเหลือง", "ซอสถั่วเหลือง", "เลซิตินจากถั่วเหลือง", "soy", "soya", "soybean", "tofu"],
  },
  {
    id: "seafood",
    label: "กุ้ง / ปู / อาหารทะเล",
    keywords: ["กุ้ง", "ปู", "หอย", "หมึก", "อาหารทะเล", "สัตว์น้ำมีเปลือก", "shrimp", "crab", "shellfish", "crustacean", "mollusc", "squid"],
  },
  {
    id: "fish",
    label: "ปลา",
    keywords: ["ปลา", "น้ำปลา", "fish", "anchovy", "tuna", "salmon"],
  },
  {
    id: "sesame",
    label: "งา",
    keywords: ["งา", "น้ำมันงา", "sesame"],
  },
];

const DIET_OPTIONS = [
  { id: "low_sugar", label: "คุมน้ำตาล" },
  { id: "low_sodium", label: "คุมโซเดียม" },
  { id: "low_fat", label: "คุมไขมัน" },
  { id: "high_protein", label: "เน้นโปรตีน" },
  { id: "vegetarian", label: "มังสวิรัติ" },
];

const MEAT_KEYWORDS = ["เนื้อหมู", "เนื้อวัว", "เนื้อไก่", "หมู", "ไก่", "ปลา", "กุ้ง", "ปู", "หอย", "หมึก", "น้ำปลา", "เบคอน", "แฮม", "ไส้กรอก", "เจลาติน", "pork", "beef", "chicken", "meat", "fish", "shrimp", "gelatin", "bacon"];

function getUserHealthProfile() {
  try {
    const raw = localStorage.getItem(HEALTH_PROFILE_KEY);
    if (!raw) return { allergens: [], diets: [] };
    const parsed = JSON.parse(raw);
    return {
      allergens: Array.isArray(parsed?.allergens) ? parsed.allergens : [],
      diets: Array.isArray(parsed?.diets) ? parsed.diets : [],
    };
  } catch {
    return { allergens: [], diets: [] };
  }
}

async function saveUserHealthProfile(profile) {
  const clean = {
    allergens: Array.isArray(profile?.allergens) ? Array.from(new Set(profile.allergens)) : [],
    diets: Array.isArray(profile?.diets) ? Array.from(new Set(profile.diets)) : [],
  };
  try {
    localStorage.setItem(HEALTH_PROFILE_KEY, JSON.stringify(clean));
  } catch {
    // ละเว้นกรณีเบราวเซอร์บล็อก localStorage
  }

  // ถ้าล็อกอินอยู่ ให้ซิงก์เก็บใน user_metadata ของ Supabase ด้วย
  if (typeof supabaseClient !== "undefined") {
    try {
      const { data } = await supabaseClient.auth.getSession();
      if (data?.session?.user) {
        await supabaseClient.auth.updateUser({ data: { health_profile: clean } });
      }
    } catch (e) {
      console.warn("sync health_profile error:", e.message);
    }
  }
  return clean;
}

async function syncHealthProfileFromAccount() {
  if (typeof supabaseClient === "undefined") return getUserHealthProfile();
  try {
    const { data } = await supabaseClient.auth.getSession();
    const remote = data?.session?.user?.user_metadata?.health_profile;
    if (remote && (Array.isArray(remote.allergens) || Array.isArray(remote.diets))) {
      const merged = {
        allergens: Array.isArray(remote.allergens) ? remote.allergens : [],
        diets: Array.isArray(remote.diets) ? remote.diets : [],
      };
      localStorage.setItem(HEALTH_PROFILE_KEY, JSON.stringify(merged));
      return merged;
    }
  } catch {
    // ใช้ค่าในเครื่องต่อ
  }
  return getUserHealthProfile();
}

function getAllergenLabels(ids) {
  return ALLERGEN_OPTIONS.filter((o) => ids.includes(o.id)).map((o) => o.label);
}

function getDietLabels(ids) {
  return DIET_OPTIONS.filter((o) => ids.includes(o.id)).map((o) => o.label);
}

// ตรวจสอบสินค้ากับโปรไฟล์แพ้อาหารและเป้าหมายสุขภาพของผู้ใช้
function evaluateProductForProfile(product, profile) {
  const matchedAllergens = [];
  const dietNotes = [];
  if (!product || !profile) return { matchedAllergens, dietNotes };

  const haystack = [product.allergens, product.ingredients, product.warnings, product.name]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  (profile.allergens || []).forEach((id) => {
    const opt = ALLERGEN_OPTIONS.find((o) => o.id === id);
    if (!opt || !haystack) return;
    const hit = opt.keywords.find((kw) => haystack.includes(kw.toLowerCase()));
    if (hit) {
      matchedAllergens.push({ id: opt.id, label: opt.label, keyword: hit });
    }
  });

  const n = typeof cleanNutrition === "function" ? cleanNutrition(product.nutrition) : product.nutrition;
  const diets = profile.diets || [];

  if (diets.includes("low_sugar") && typeof n?.sugars_g === "number") {
    if (n.sugars_g >= 10) {
      dietNotes.push({ id: "low_sugar", tone: "warn", message: `คุมน้ำตาล: น้ำตาลค่อนข้างสูง (${n.sugars_g} ก./100 ก.)` });
    } else if (n.sugars_g <= 5) {
      dietNotes.push({ id: "low_sugar", tone: "good", message: `คุมน้ำตาล: น้ำตาลต่ำ (${n.sugars_g} ก./100 ก.)` });
    }
  }

  if (diets.includes("low_sodium") && typeof n?.sodium_mg === "number") {
    if (n.sodium_mg >= 400) {
      dietNotes.push({ id: "low_sodium", tone: "warn", message: `คุมโซเดียม: โซเดียมค่อนข้างสูง (${Math.round(n.sodium_mg)} มก./100 ก.)` });
    } else if (n.sodium_mg <= 120) {
      dietNotes.push({ id: "low_sodium", tone: "good", message: `คุมโซเดียม: โซเดียมต่ำ (${Math.round(n.sodium_mg)} มก./100 ก.)` });
    }
  }

  if (diets.includes("low_fat") && typeof n?.fat_g === "number" && n.fat_g >= 17.5) {
    dietNotes.push({ id: "low_fat", tone: "warn", message: `คุมไขมัน: ไขมันสูง (${n.fat_g} ก./100 ก.)` });
  }

  if (diets.includes("high_protein") && typeof n?.protein_g === "number" && n.protein_g >= 10) {
    dietNotes.push({ id: "high_protein", tone: "good", message: `เน้นโปรตีน: โปรตีนสูง (${n.protein_g} ก./100 ก.)` });
  }

  if (diets.includes("vegetarian") && haystack) {
    const meatHit = MEAT_KEYWORDS.find((kw) => haystack.includes(kw.toLowerCase()));
    if (meatHit) {
      dietNotes.push({ id: "vegetarian", tone: "warn", message: `มังสวิรัติ: พบส่วนผสมที่อาจมาจากเนื้อสัตว์ (${meatHit})` });
    }
  }

  return { matchedAllergens, dietNotes };
}

// แสดงการ์ดตั้งค่าโปรไฟล์แพ้อาหาร & เป้าหมายสุขภาพ (ใช้ในหน้าบัญชี login.html และ household.html)
async function mountHealthProfileEditor(containerId = "health-profile-section") {
  const container = document.getElementById(containerId);
  if (!container) return;

  let profile = await syncHealthProfileFromAccount();

  container.innerHTML = "";

  const header = document.createElement("div");
  header.className = "section-head-row";
  const h2 = document.createElement("h2");
  h2.className = "section-title";
  if (typeof icon === "function") h2.appendChild(icon("shield-check", { size: 20 }));
  h2.appendChild(document.createTextNode("โปรไฟล์แพ้อาหารและสุขภาพ"));
  header.appendChild(h2);

  const savedBadge = document.createElement("span");
  savedBadge.className = "text-muted";
  savedBadge.style.fontSize = "0.82rem";
  header.appendChild(savedBadge);
  container.appendChild(header);

  const desc = document.createElement("p");
  desc.className = "text-muted";
  desc.textContent = "เลือกอาหารที่แพ้หรือเป้าหมายสุขภาพ ระบบจะเตือนอัตโนมัติเมื่อสแกนสินค้า และใช้กรองเมนูอาหารจาก AI";
  container.appendChild(desc);

  const allergenLabel = document.createElement("p");
  allergenLabel.className = "field-label";
  allergenLabel.textContent = "สารก่อภูมิแพ้ที่ต้องระวัง";
  container.appendChild(allergenLabel);

  const allergenChips = document.createElement("div");
  allergenChips.className = "chip-group quick-chips";
  container.appendChild(allergenChips);

  const dietLabel = document.createElement("p");
  dietLabel.className = "field-label";
  dietLabel.style.marginTop = "14px";
  dietLabel.textContent = "เป้าหมายสุขภาพ";
  container.appendChild(dietLabel);

  const dietChips = document.createElement("div");
  dietChips.className = "chip-group quick-chips";
  container.appendChild(dietChips);

  let savedTimer = null;
  function showSaved() {
    savedBadge.textContent = "บันทึกแล้ว";
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      savedBadge.textContent = "";
    }, 2000);
  }

  function renderChips() {
    allergenChips.innerHTML = "";
    ALLERGEN_OPTIONS.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      const active = profile.allergens.includes(opt.id);
      btn.setAttribute("aria-pressed", String(active));
      btn.textContent = opt.label;
      btn.addEventListener("click", async () => {
        if (profile.allergens.includes(opt.id)) {
          profile.allergens = profile.allergens.filter((x) => x !== opt.id);
        } else {
          profile.allergens = [...profile.allergens, opt.id];
        }
        renderChips();
        await saveUserHealthProfile(profile);
        showSaved();
      });
      allergenChips.appendChild(btn);
    });

    dietChips.innerHTML = "";
    DIET_OPTIONS.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      const active = profile.diets.includes(opt.id);
      btn.setAttribute("aria-pressed", String(active));
      btn.textContent = opt.label;
      btn.addEventListener("click", async () => {
        if (profile.diets.includes(opt.id)) {
          profile.diets = profile.diets.filter((x) => x !== opt.id);
        } else {
          profile.diets = [...profile.diets, opt.id];
        }
        renderChips();
        await saveUserHealthProfile(profile);
        showSaved();
      });
      dietChips.appendChild(btn);
    });
  }

  renderChips();
}

document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("health-profile-section")) {
    mountHealthProfileEditor("health-profile-section");
  }
});
