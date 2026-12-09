// สร้างข้อความ EMVCo PromptPay QR ตามมาตรฐานธนาคารแห่งประเทศไทย (สแกนได้กับทุกแอปธนาคารไทย)
// รองรับเบอร์มือถือ 10 หลัก (08x-xxx-xxxx), เลขบัตรประชาชน 13 หลัก และ e-Wallet 15 หลัก + ระบุยอดเงินอัตโนมัติ

const PROMPTPAY_ID_STORAGE_KEY = "kindee_promptpay_id_v1";

function tlv(tag, value) {
  const len = String(value.length).padStart(2, "0");
  return `${tag}${len}${value}`;
}

function crc16Ccitt(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function sanitizePromptPayTarget(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && digits.startsWith("0")) {
    return { subTag: "01", value: `0066${digits.slice(1)}`, display: `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` };
  }
  if (digits.length === 11 && digits.startsWith("66")) {
    return { subTag: "01", value: `00${digits}`, display: `0${digits.slice(2, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}` };
  }
  if (digits.length === 13) {
    return { subTag: "02", value: digits, display: `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}` };
  }
  if (digits.length === 15) {
    return { subTag: "03", value: digits, display: digits };
  }
  return null;
}

function buildPromptPayPayload(rawTarget, amount) {
  const target = sanitizePromptPayTarget(rawTarget);
  if (!target) return null;

  const numAmount = Number(amount);
  const hasAmount = Number.isFinite(numAmount) && numAmount > 0;

  const merchantInfo = tlv("00", "A000000677010111") + tlv(target.subTag, target.value);

  let payload = "";
  payload += tlv("00", "01"); // Payload Format Indicator
  payload += tlv("01", hasAmount ? "12" : "11"); // 12 = dynamic (with amount), 11 = static
  payload += tlv("29", merchantInfo);
  payload += tlv("53", "764"); // THB
  if (hasAmount) {
    payload += tlv("54", numAmount.toFixed(2));
  }
  payload += tlv("58", "TH");
  payload += "6304";
  payload += crc16Ccitt(payload);

  return { payload, target, amount: hasAmount ? Number(numAmount.toFixed(2)) : null };
}

function getSavedPromptPayId() {
  try {
    return localStorage.getItem(PROMPTPAY_ID_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function savePromptPayId(raw) {
  try {
    const clean = String(raw || "").trim();
    if (clean) localStorage.setItem(PROMPTPAY_ID_STORAGE_KEY, clean);
  } catch {
    // ละเว้น
  }
}

async function renderPromptPayQrToCanvas(canvasEl, rawTarget, amount) {
  const built = buildPromptPayPayload(rawTarget, amount);
  if (!built) {
    return { ok: false, error: "กรุณากรอกเบอร์มือถือ 10 หลัก หรือเลขบัตรประชาชน 13 หลักให้ถูกต้อง" };
  }
  if (typeof qrcode !== "function") {
    return { ok: false, error: "ไม่สามารถโหลดตัวสร้าง QR Code ได้ กรุณาตรวจสอบอินเทอร์เน็ต" };
  }
  try {
    const qr = qrcode(0, "M");
    qr.addData(built.payload);
    qr.make();

    const count = qr.getModuleCount();
    const cellSize = 6;
    const margin = 16;
    const size = count * cellSize + margin * 2;
    canvasEl.width = size;
    canvasEl.height = size;
    const ctx = canvasEl.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#1e3a32";
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(margin + c * cellSize, margin + r * cellSize, cellSize, cellSize);
        }
      }
    }

    savePromptPayId(rawTarget);
    return { ok: true, ...built };
  } catch (e) {
    console.error("renderPromptPayQrToCanvas error:", e);
    return { ok: false, error: "สร้าง QR Code ไม่สำเร็จ" };
  }
}
