// เข้าถึงข้อมูลสินค้าจาก Supabase จริง (แทนที่ mock data ของขั้นที่ 1)
// โค้ดหน้าอื่น ๆ ยังเรียกใช้ผ่าน getAllProducts()/getProductById() เหมือนเดิม
// จึงไม่ต้องแก้ไข home.js หรือ product-detail.js เลย

async function getAllProducts() {
  const { data, error } = await supabaseClient
    .from("products")
    .select("*")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("getAllProducts error:", error.message);
    return [];
  }
  return data;
}

async function getProductById(id) {
  const { data, error } = await supabaseClient
    .from("products")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("getProductById error:", error.message);
    return null;
  }
  return data;
}

async function getProductByQrCodeValue(qrCodeValue) {
  const { data, error } = await supabaseClient
    .from("products")
    .select("*")
    .eq("qr_code_value", qrCodeValue)
    .maybeSingle();

  if (error) {
    console.error("getProductByQrCodeValue error:", error.message);
    return null;
  }
  return data;
}

async function getProductByBarcode(barcode) {
  const { data, error } = await supabaseClient
    .from("products")
    .select("*")
    .eq("barcode", barcode)
    .maybeSingle();

  if (error) {
    console.error("getProductByBarcode error:", error.message);
    return null;
  }
  return data;
}

// ค้นหาสินค้าจากค่าที่สแกนได้จาก QR Code — ลองจับคู่กับ qr_code_value ก่อน
// แล้วค่อยลอง barcode (เผื่อ QR Code บางอันเก็บแค่เลขบาร์โค้ด)
async function findProductByScannedValue(scannedValue) {
  const byQrCode = await getProductByQrCodeValue(scannedValue);
  if (byQrCode) return byQrCode;
  return await getProductByBarcode(scannedValue);
}

// ค้นหาสินค้าด้วยชื่อหรือแบรนด์แบบไม่สนตัวพิมพ์เล็ก-ใหญ่ (ใช้โดยหน้าค้นหา
// และตอนอ่านข้อความจากภาพฉลาก) — คืนค่าเป็นรายการที่ "อาจตรงกัน" ไม่ใช่การยืนยัน
// ว่าใช่สินค้าเดียวกัน ผู้ใช้ต้องเลือกยืนยันเองจากรายการ
async function searchProductsByText(query) {
  // ตัดอักขระที่มีความหมายพิเศษใน PostgREST filter (,()%) ออกก่อน ป้องกัน query พัง
  const sanitized = query.replace(/[,()%]/g, " ").trim();
  if (!sanitized) return [];

  const { data, error } = await supabaseClient
    .from("products")
    .select("*")
    .or(`name.ilike.%${sanitized}%,brand.ilike.%${sanitized}%`)
    .limit(10);

  if (error) {
    console.error("searchProductsByText error:", error.message);
    return [];
  }
  return data;
}

// บาร์โค้ดสินค้าทั่วไป (EAN-8, UPC-A, EAN-13, GTIN-14) เป็นตัวเลข 8-14 หลัก
function isLikelyBarcode(value) {
  return /^\d{8,14}$/.test(value.trim());
}

// ลิงก์ไปหน้าส่งข้อมูลสินค้า (submit.html) พร้อมเติมบาร์โค้ด/ชื่อที่รู้อยู่แล้ว
// ใช้ตอนสแกน/ค้นหาแล้วไม่พบข้อมูล ข้อมูลยังไม่ครบ หรือเสนอแก้ไข (ส่ง productId ของสินค้าในระบบ)
// — ข้อมูลที่ส่งต้องรอผู้ดูแลอนุมัติก่อนแสดงเสมอ
function getSubmitProductUrl(barcode, name, productId) {
  const params = new URLSearchParams();
  if (productId) params.set("id", productId);
  if (barcode) params.set("barcode", barcode);
  if (name) params.set("name", name);
  const query = params.toString();
  return query ? `submit.html?${query}` : "submit.html";
}

// ลิงก์ไปหน้าของในบ้าน (pantry.html) พร้อมข้อมูลสินค้าที่ดูอยู่ เพื่อให้บันทึกวันหมดอายุต่อได้ในแตะเดียว
function getAddToPantryUrl(product) {
  const params = new URLSearchParams();
  params.set("add", "1");
  if (product?.name) params.set("name", product.name);
  if (product?.barcode) params.set("barcode", product.barcode);
  if (product?.id) params.set("product_id", product.id);
  if (product?.image_url && !product.image_url.includes("placeholder-product.svg")) {
    params.set("image_url", product.image_url);
  }
  if (product?.category) params.set("category", product.category);
  return `pantry.html?${params.toString()}`;
}

const RECENT_PRODUCTS_KEY = "kindee_recent_products_v1";
const MAX_RECENT_PRODUCTS = 6;

function saveRecentProduct(product) {
  if (!product || !product.name) return;
  const key = product.id || product.barcode || product.name;
  const entry = {
    key,
    id: product.id || null,
    barcode: product.barcode || null,
    name: product.name,
    brand: product.brand || null,
    category: product.category || null,
    product_type: product.product_type || null,
    image_url: product.image_url || null,
    viewed_at: Date.now(),
  };
  try {
    const existing = getRecentProducts().filter((item) => item.key !== key);
    const next = [entry, ...existing].slice(0, MAX_RECENT_PRODUCTS);
    localStorage.setItem(RECENT_PRODUCTS_KEY, JSON.stringify(next));
  } catch (e) {
    // ละเว้นกรณีเบราวเซอร์บล็อก localStorage
  }
}

function getRecentProducts() {
  try {
    const raw = localStorage.getItem(RECENT_PRODUCTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}
