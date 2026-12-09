async function renderProductDetail() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const barcode = params.get("barcode");
  const food = params.get("food");
  const foodNameTh = params.get("name_th");

  const detailEl = document.getElementById("product-detail");
  const notFoundEl = document.getElementById("product-not-found");

  const { product, source } = food
    ? await resolveFreshFood(food, foodNameTh)
    : await resolveProduct(id, barcode);

  if (!product) {
    // ผักผลไม้สด (?food=) ไม่มีบาร์โค้ด จึงเติมแค่ชื่อ
    document.getElementById("not-found-submit-link").href = getSubmitProductUrl(
      barcode,
      foodNameTh
    );
    notFoundEl.style.display = "block";
    detailEl.style.display = "none";
    return;
  }

  detailEl.style.display = "block";
  notFoundEl.style.display = "none";
  saveRecentProduct(product);
  renderProduct(detailEl, product, source);
}

// ลำดับการค้นหา: ?id=... ดูในฐานข้อมูลของเราก่อนเสมอ
// ?barcode=... ดูในฐานข้อมูลของเราก่อน ถ้าไม่พบจึงลองค้นจาก Open Food Facts
async function resolveProduct(id, barcode) {
  if (id) {
    const product = await getProductById(id);
    return { product, source: product ? "local" : null };
  }

  if (barcode) {
    const localProduct = await getProductByBarcode(barcode);
    if (localProduct) {
      return { product: localProduct, source: "local" };
    }
    const offProduct = await getProductFromOpenFoodFacts(barcode);
    return { product: offProduct, source: offProduct ? "openfoodfacts" : null };
  }

  return { product: null, source: null };
}

// ?food=<ชื่ออังกฤษ>&name_th=... มาจากการถ่ายรูปผัก/ผลไม้สด (ดู js/label-ocr.js)
// ค้นข้อมูลโภชนาการจาก USDA FoodData Central — ไม่มีส่วนประกอบ/บาร์โค้ดเพราะเป็นวัตถุดิบสด
async function resolveFreshFood(nameEn, nameTh) {
  const response = await searchUsdaFood(nameEn);
  if (!response.ok || !response.result) {
    return { product: null, source: null };
  }

  const usda = response.result;
  return {
    product: {
      source: "usda",
      id: null,
      name: nameTh || nameEn,
      brand: null,
      barcode: null,
      image_url: null,
      product_type: usda.description,
      category: null,
      ingredients: null,
      usage_instructions: null,
      warnings: null,
      allergens: null,
      nutrition: cleanNutrition(usda.nutrition),
      source_url: usda.source_url,
      updated_at: usda.updated_at,
    },
    source: "usda",
  };
}

const SOURCE_LABELS = {
  local: "ข้อมูลในระบบ KinDee QR",
  openfoodfacts: "Open Food Facts",
  usda: "USDA FoodData Central",
};

// ใช้ DOM API สร้าง element แทน innerHTML เพราะข้อมูลจาก Open Food Facts
// เป็นฐานข้อมูลสาธารณะที่ใครก็แก้ไขได้ ต้องป้องกัน XSS เมื่อนำมาแสดงผล
function renderProduct(container, product, source) {
  container.innerHTML = "";

  // แถบด้านบน: ปุ่มย้อนกลับ + ปุ่มเสนอแก้ไขข้อมูล
  const toolbar = document.createElement("div");
  toolbar.className = "detail-toolbar detail-toolbar-split";

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "btn btn-secondary btn-small";
  backBtn.appendChild(icon("arrow-left", { size: 16 }));
  backBtn.appendChild(document.createTextNode("ย้อนกลับ"));
  backBtn.addEventListener("click", () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = "index.html";
    }
  });
  toolbar.appendChild(backBtn);

  const editLink = document.createElement("a");
  editLink.className = "btn btn-secondary btn-small";
  editLink.href = getSubmitProductUrl(product.barcode, product.name, product.id);
  editLink.appendChild(icon("pencil", { size: 16 }));
  editLink.appendChild(document.createTextNode("แก้ไขข้อมูล"));
  editLink.title = "เสนอแก้ไขข้อมูลหรือรูปสินค้านี้ (ทีมงานจะตรวจสอบก่อนแสดง)";
  toolbar.appendChild(editLink);
  container.appendChild(toolbar);

  const img = document.createElement("img");
  const isPlaceholder = !product.image_url || product.image_url.includes("placeholder-product.svg");
  img.src = product.image_url || "assets/images/placeholder-product.svg";
  img.alt = product.name || "สินค้า";
  if (isPlaceholder) img.classList.add("is-placeholder");
  img.onerror = () => {
    img.onerror = null;
    img.src = "assets/images/placeholder-product.svg";
    img.classList.add("is-placeholder");
  };
  container.appendChild(img);

  const h1 = document.createElement("h1");
  h1.textContent = product.name || "ไม่มีชื่อสินค้า";
  container.appendChild(h1);

  const badgeRow = document.createElement("p");
  if (product.brand) badgeRow.appendChild(createBadge(product.brand));
  if (CATEGORY_LABELS[product.category]) {
    badgeRow.appendChild(createBadge(CATEGORY_LABELS[product.category]));
  }
  if (product.product_type) badgeRow.appendChild(createBadge(product.product_type));
  if (product.barcode) badgeRow.appendChild(createBadge(`บาร์โค้ด ${product.barcode}`));
  badgeRow.appendChild(createBadge(SOURCE_LABELS[source]));
  container.appendChild(badgeRow);

  const scoreRow = createScoreRow(product);
  if (scoreRow) container.appendChild(scoreRow);

  // แจ้งเตือนอัตโนมัติตามโปรไฟล์แพ้อาหารและเป้าหมายสุขภาพของผู้ใช้
  const profileAlerts = createProfileAlertSection(product);
  if (profileAlerts) container.appendChild(profileAlerts);

  // แสดงไว้ด้านบนให้เห็นก่อน ผู้ใช้จะได้รู้ว่า "ไม่มีข้อมูล" ด้านล่างเป็นเพราะฐานข้อมูลยังไม่ครบ ไม่ใช่เว็บพัง
  if (source === "openfoodfacts" && product.missing_sections?.length > 0) {
    container.appendChild(createIncompleteNotice(product));
  }

  // ปุ่มหลัก: เพิ่มเข้าของในบ้าน (ส่งข้อมูลสินค้าไปเติมในฟอร์มทันที) + ให้ AI ช่วยอธิบาย
  const mainActions = document.createElement("div");
  mainActions.className = "hero-actions detail-main-actions";

  const addPantryLink = document.createElement("a");
  addPantryLink.className = "btn btn-primary";
  addPantryLink.href = getAddToPantryUrl(product);
  addPantryLink.appendChild(icon("plus", { size: 18 }));
  addPantryLink.appendChild(document.createTextNode("เพิ่มเข้าของในบ้าน"));
  mainActions.appendChild(addPantryLink);

  const hasExplainableData = Boolean(product.ingredients || cleanNutrition(product.nutrition));
  if ((product.id || product.barcode) && hasExplainableData) {
    const aiLink = document.createElement("a");
    aiLink.className = "btn btn-secondary";
    aiLink.href = product.id
      ? `ai-assistant.html?id=${encodeURIComponent(product.id)}`
      : `ai-assistant.html?barcode=${encodeURIComponent(product.barcode)}`;
    aiLink.appendChild(icon("bot", { size: 18 }));
    aiLink.appendChild(document.createTextNode("ให้ AI ช่วยอธิบาย"));
    mainActions.appendChild(aiLink);
  }
  container.appendChild(mainActions);

  container.appendChild(createNutritionSection(product.nutrition));

  if (source !== "usda") {
    container.appendChild(createFieldSection("ส่วนประกอบ", product.ingredients));
    container.appendChild(createFieldSection("สารก่อภูมิแพ้", product.allergens, "warning-box"));
    if (product.additives) {
      container.appendChild(createFieldSection("วัตถุเจือปนอาหาร", product.additives));
    }
    container.appendChild(createFieldSection("วิธีเก็บรักษา/รับประทาน", product.usage_instructions));
    container.appendChild(createFieldSection("คำเตือน", product.warnings, "warning-box"));
  }

  const notice = createSourceNotice(source);
  if (notice) container.appendChild(notice);

  if (source !== "usda") container.appendChild(createCompletenessSection(product));
  container.appendChild(createSourceUrlSection(product));
}

const NOVA_LABELS = {
  1: "อาหารไม่แปรรูปหรือแปรรูปน้อย",
  2: "วัตถุดิบปรุงอาหาร",
  3: "อาหารแปรรูป",
  4: "อาหารแปรรูปสูง (ultra-processed)",
};

// Nutri-Score (A-E) และ NOVA (1-4) เป็นค่าที่ Open Food Facts คำนวณไว้ เราแค่นำมาแสดง ไม่ได้คำนวณเอง
function createProfileAlertSection(product) {
  if (typeof getUserHealthProfile !== "function") return null;
  const profile = getUserHealthProfile();
  const hasProfile = profile.allergens.length > 0 || profile.diets.length > 0;

  if (!hasProfile) {
    const tip = document.createElement("p");
    tip.className = "profile-tip-line";
    tip.appendChild(icon("shield-check", { size: 16 }));
    tip.appendChild(document.createTextNode("ตั้งค่า "));
    const link = document.createElement("a");
    link.href = "login.html#health-profile-section";
    link.textContent = "สิ่งที่แพ้ / เป้าหมายสุขภาพ";
    tip.appendChild(link);
    tip.appendChild(document.createTextNode(" เพื่อให้ระบบเตือนอัตโนมัติ"));
    return tip;
  }

  const { matchedAllergens, dietNotes } = evaluateProductForProfile(product, profile);
  if (matchedAllergens.length === 0 && dietNotes.length === 0) return null;

  const wrap = document.createElement("div");
  wrap.className = "profile-alerts-wrap";

  if (matchedAllergens.length > 0) {
    const box = document.createElement("section");
    box.className = "danger-box";
    const head = document.createElement("strong");
    head.className = "section-title";
    head.appendChild(icon("triangle-alert", { size: 18 }));
    head.appendChild(
      document.createTextNode(
        `ระวัง! พบสารก่อภูมิแพ้ที่คุณตั้งค่าไว้: ${matchedAllergens.map((a) => a.label).join(", ")}`
      )
    );
    box.appendChild(head);
    const sub = document.createElement("p");
    sub.textContent = "ตรวจพบคำที่เกี่ยวข้องในข้อมูลสินค้า โปรดตรวจสอบฉลากจริงบนบรรจุภัณฑ์อีกครั้งก่อนบริโภค";
    box.appendChild(sub);
    wrap.appendChild(box);
  }

  if (dietNotes.length > 0) {
    const row = document.createElement("div");
    row.className = "diet-notes-row";
    dietNotes.forEach((note) => {
      const pill = document.createElement("span");
      pill.className = `status-pill ${note.tone === "good" ? "status-ok" : "status-soon"}`;
      pill.textContent = note.message;
      row.appendChild(pill);
    });
    wrap.appendChild(row);
  }

  return wrap;
}

function createScoreRow(product) {
  if (!product.nutriscore_grade && !product.nova_group) return null;
  const row = document.createElement("p");

  if (product.nutriscore_grade) {
    const grade = product.nutriscore_grade.toLowerCase();
    const span = createBadge(`Nutri-Score ${grade.toUpperCase()}`);
    span.classList.add("nutriscore", `nutriscore-${grade}`);
    row.appendChild(span);
  }

  if (product.nova_group) {
    const label = NOVA_LABELS[product.nova_group];
    row.appendChild(createBadge(`NOVA ${product.nova_group}${label ? ` — ${label}` : ""}`));
  }

  return row;
}

function createNutritionSection(nutrition) {
  const section = document.createElement("section");

  const h2 = document.createElement("h2");
  h2.textContent = "ข้อมูลโภชนาการ (ต่อ 100 กรัม)";
  section.appendChild(h2);

  const cleaned = cleanNutrition(nutrition);
  if (cleaned) {
    section.appendChild(createNutritionTable(cleaned));
  } else {
    const p = document.createElement("p");
    p.className = "text-muted";
    p.textContent = "ไม่มีข้อมูล";
    section.appendChild(p);
  }

  return section;
}

function createIncompleteNotice(product) {
  const box = document.createElement("section");
  box.className = "warning-box";

  const p = document.createElement("p");
  p.textContent = `สินค้านี้มีอยู่ใน Open Food Facts แต่ยังไม่มีใครกรอก${product.missing_sections.join(
    "และ"
  )}จากฉลาก ข้อมูลส่วนนั้นจึงแสดงเป็น "ไม่มีข้อมูล" — ดูจากฉลากจริงบนบรรจุภัณฑ์แทน หรือพิมพ์ข้อมูลจากฉลากส่งให้เราได้`;
  box.appendChild(p);

  const actions = document.createElement("div");
  actions.className = "hero-actions";

  const submitLink = document.createElement("a");
  submitLink.className = "btn btn-primary";
  submitLink.href = getSubmitProductUrl(product.barcode, product.name);
  submitLink.textContent = "ส่งข้อมูลจากฉลากให้เรา";
  actions.appendChild(submitLink);

  const offLink = document.createElement("a");
  offLink.className = "btn btn-secondary";
  offLink.href = product.source_url;
  offLink.target = "_blank";
  offLink.rel = "noopener noreferrer";
  offLink.textContent = "ช่วยเพิ่มข้อมูลใน Open Food Facts";
  actions.appendChild(offLink);

  box.appendChild(actions);
  return box;
}

function createSourceNotice(source) {
  const texts = {
    openfoodfacts:
      "ข้อมูลนี้มาจากฐานข้อมูลสาธารณะ Open Food Facts ซึ่งใครก็สามารถแก้ไขได้ ยังไม่ผ่านการตรวจสอบโดยทีมงาน KinDee QR และไม่ได้เป็นการยืนยันว่าสินค้าแท้หรือปลอดภัย โปรดตรวจสอบกับฉลากจริงเสมอ",
    usda:
      "ข้อมูลโภชนาการเป็นค่าเฉลี่ยของวัตถุดิบดิบจาก USDA FoodData Central (สหรัฐอเมริกา) ค่าจริงอาจต่างไปตามสายพันธุ์และแหล่งปลูก ชนิดของผัก/ผลไม้ระบุโดย AI จากภาพซึ่งอาจผิดพลาดได้",
  };
  if (!texts[source]) return null;

  const notice = document.createElement("p");
  notice.className = "text-muted";
  notice.textContent = texts[source];
  return notice;
}

function createBadge(text) {
  const span = document.createElement("span");
  span.className = "badge";
  span.textContent = text;
  return span;
}

function createFieldSection(title, value, extraClass) {
  const section = document.createElement("section");
  // ใช้กล่องเตือนสีเหลืองเฉพาะเมื่อมีข้อมูลจริง (ไม่ให้ "ไม่มีข้อมูล" ดูเหมือนคำเตือนเร่งด่วน)
  if (extraClass && value) section.className = extraClass;

  const h2 = document.createElement("h2");
  h2.textContent = title;
  section.appendChild(h2);

  const p = document.createElement("p");
  p.textContent = value || "ไม่มีข้อมูล";
  if (!value) p.className = "text-muted";
  section.appendChild(p);

  return section;
}

function createCompletenessSection(product) {
  const fields = [
    { label: "ส่วนประกอบ", value: product.ingredients },
    { label: "ข้อมูลโภชนาการ", value: cleanNutrition(product.nutrition) },
  ];
  const missing = fields.filter((f) => !f.value).map((f) => f.label);

  const section = document.createElement("section");
  const p = document.createElement("p");
  p.className = "text-muted";
  p.textContent =
    missing.length === 0
      ? "สถานะข้อมูล: ครบถ้วน"
      : `สถานะข้อมูล: ยังไม่มีข้อมูลในส่วน ${missing.join(", ")}`;
  section.appendChild(p);
  return section;
}

function createSourceUrlSection(product) {
  const section = document.createElement("section");

  const h2 = document.createElement("h2");
  h2.textContent = "แหล่งที่มาข้อมูล";
  section.appendChild(h2);

  if (product.source_url) {
    const p = document.createElement("p");
    const a = document.createElement("a");
    a.href = product.source_url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = product.source_url;
    p.appendChild(a);
    section.appendChild(p);
  }

  const updatedP = document.createElement("p");
  updatedP.className = "text-muted";
  updatedP.textContent = `อัปเดตล่าสุด: ${
    product.updated_at ? formatDate(product.updated_at) : "ไม่มีข้อมูล"
  }`;
  section.appendChild(updatedP);

  return section;
}

function formatDate(dateValue) {
  const d = new Date(dateValue);
  if (isNaN(d.getTime())) return String(dateValue);
  return d.toLocaleDateString("th-TH", { year: "numeric", month: "long", day: "numeric" });
}

renderProductDetail();
