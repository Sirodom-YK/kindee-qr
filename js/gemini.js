// เรียกใช้ Gemini ผ่าน Supabase Edge Function "gemini-proxy" เท่านั้น
// ไม่มี Gemini API Key อยู่ในไฟล์ฝั่งผู้ใช้เลย — คีย์ถูกเก็บเป็น secret ฝั่งเซิร์ฟเวอร์
async function callGeminiAction(action, text) {
  const { data, error } = await supabaseClient.functions.invoke("gemini-proxy", {
    body: { action, text },
  });

  if (error) {
    console.error("callGeminiAction error:", error.message);
    return { ok: false, error: await describeFunctionError(error) };
  }

  if (data?.error) {
    console.error("callGeminiAction server error:", data.error);
    return { ok: false, error: data.error };
  }

  return { ok: true, result: data.result };
}

// ส่งภาพไปให้ Gemini อ่านตัวอักษรบนฉลาก หรือระบุชนิดผัก/ผลไม้สดถ้าไม่มีบรรจุภัณฑ์
// คืนค่า { is_packaged, product_name, brand, barcode, produce_name_th, produce_name_en, confidence }
// โดยฟิลด์ที่อ่านไม่ได้จะเป็น null
async function readLabelImage(base64Data, mimeType) {
  return await callGeminiImageAction("read_label_image", base64Data, mimeType);
}

// อ่านวันที่บนฉลาก (ระบบของในบ้าน) — คืน { dates: [{ kind, raw_text, day, month, year }] }
// ปียังเป็นตัวเลขตามที่พิมพ์ (อาจเป็น พ.ศ./ปี 2 หลัก) ให้แปลงด้วย interpretExpiryCandidates() ใน js/expiry-date.js
async function readExpiryDate(base64Data, mimeType) {
  return await callGeminiImageAction("read_expiry_date", base64Data, mimeType);
}

// ระบบของในบ้าน: ถ่ายรูปสินค้า 1 รูป → { product_name, brand, size, item_type, barcode, dates: [...] }
// ใช้ได้กับของทุกประเภท (อาหาร ยา เครื่องสำอาง ของใช้) — dates แปลงด้วย interpretExpiryCandidates()
async function readPantryItem(base64Data, mimeType) {
  return await callGeminiImageAction("read_pantry_item", base64Data, mimeType);
}

// ระบบของในบ้าน: ถ่ายรูปใบเสร็จรับเงินยกชุด → { items: [{ name, quantity, unit, price, item_type, location, estimated_shelf_days }] }
async function readReceiptImage(base64Data, mimeType) {
  return await callGeminiImageAction("read_receipt_image", base64Data, mimeType);
}

// ระบบของในบ้าน: ให้ AI คิดเมนูจากของใกล้หมดอายุ โดยคัดกรองสารก่อภูมิแพ้และปรับตามเป้าหมายสุขภาพ
async function suggestMealsFromPantry({ items, allergens = [], diets = [] }) {
  return await callGeminiAction("suggest_meals", JSON.stringify({ items, allergens, diets }));
}

// ค้นบาร์โค้ดในฐานข้อมูลสินค้าสากล UPCitemdb (ผ่าน edge function) — คืน result = null ถ้าไม่พบ
async function lookupUpcItemDb(barcode) {
  return await callGeminiAction("upc_lookup", barcode);
}

async function callGeminiImageAction(action, base64Data, mimeType) {
  const { data, error } = await supabaseClient.functions.invoke("gemini-proxy", {
    body: { action, image: { data: base64Data, mimeType } },
  });

  if (error) {
    console.error(`${action} error:`, error.message);
    return { ok: false, error: await describeFunctionError(error) };
  }

  if (data?.error) {
    console.error(`${action} server error:`, data.error);
    return { ok: false, error: data.error };
  }

  return { ok: true, result: data.result };
}

// ค้นหาข้อมูลโภชนาการของวัตถุดิบสด (ชื่อภาษาอังกฤษ เช่น "banana") จาก USDA FoodData Central
// ผ่าน edge function เพื่อไม่ให้ USDA API key อยู่ในโค้ดฝั่งผู้ใช้ — คืน result เป็น null ถ้าไม่พบ
async function searchUsdaFood(nameEn) {
  return await callGeminiAction("usda_search", nameEn);
}

// supabase-js คืน error (ไม่ใช่ data) เมื่อ edge function ตอบ status ที่ไม่ใช่ 2xx
// ข้อความสาเหตุจริงอยู่ใน body ของ response (error.context) — อ่านออกมาแสดงแทนข้อความกลาง ๆ
async function describeFunctionError(error) {
  try {
    const body = await error.context?.json();
    if (typeof body?.error === "string") return body.error;
    if (body?.code === "WORKER_RESOURCE_LIMIT" || error.context?.status === 546) {
      return "AI ใช้เวลานานเกินไป ลองใหม่อีกครั้ง หรือกรอกเองได้เลย";
    }
  } catch {
    // body ไม่ใช่ JSON (เช่น เน็ตหลุด) → ใช้ข้อความทั่วไป
  }
  if (!navigator.onLine) return "ไม่มีการเชื่อมต่ออินเทอร์เน็ต";
  return "เรียกใช้ AI ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
}
