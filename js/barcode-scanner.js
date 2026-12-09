// ตัวสแกนบาร์โค้ด/QR ที่ใช้ร่วมกันระหว่างหน้าสแกน (scan.html) และหน้าของในบ้าน (pantry.html)
// ใช้ไลบรารี html5-qrcode — หน้าที่ใช้ต้องโหลด https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js ก่อน
// เรียก onCode แค่ครั้งเดียวต่อการเปิดกล้องหนึ่งครั้ง แล้วปิดกล้องให้อัตโนมัติ

let activeBarcodeScanner = null;
let activeScannerObserver = null;
let hasHandledBarcode = false;

const SCANNER_THAI_BY_ID = {
  "html5-qrcode-button-camera-permission": "อนุญาตและเปิดกล้อง",
  "html5-qrcode-button-camera-start": "เริ่มสแกน",
  "html5-qrcode-button-camera-stop": "หยุดสแกน",
};

const SCANNER_THAI_TEXT = {
  "Request Camera Permissions": "อนุญาตและเปิดกล้อง",
  "Start Scanning": "เริ่มสแกน",
  "Stop Scanning": "หยุดสแกน",
  "Select Camera": "เลือกกล้อง",
  "Camera based scan": "สแกนด้วยกล้อง",
};

function localizeScannerUi(elementId) {
  const root = document.getElementById(elementId);
  if (!root) return;
  const apply = () => {
    Object.entries(SCANNER_THAI_BY_ID).forEach(([id, label]) => {
      const btn = document.getElementById(id);
      if (btn && btn.textContent.trim() !== label) {
        btn.textContent = label;
      }
    });
    root.querySelectorAll("button, span, a").forEach((el) => {
      if (el.children.length === 0) {
        const trimmed = el.textContent.trim();
        if (SCANNER_THAI_TEXT[trimmed]) {
          el.textContent = SCANNER_THAI_TEXT[trimmed];
        }
      }
    });
  };
  apply();
  if (activeScannerObserver) activeScannerObserver.disconnect();
  activeScannerObserver = new MutationObserver(apply);
  activeScannerObserver.observe(root, { childList: true, subtree: true, characterData: true });
}

function startBarcodeScanner(elementId, onCode) {
  stopBarcodeScanner();
  hasHandledBarcode = false;
  activeBarcodeScanner = new Html5QrcodeScanner(
    elementId,
    { fps: 10, qrbox: 250 },
    /* verbose= */ false
  );
  activeBarcodeScanner.render(
    (decodedText) => {
      if (hasHandledBarcode) return;
      hasHandledBarcode = true;
      stopBarcodeScanner();
      // ไลบรารีสแกนบางตัวแถมช่องว่าง/บรรทัดใหม่ติดมา ต้องตัดก่อนนำไปจับคู่กับฐานข้อมูล
      onCode(decodedText.trim());
    },
    () => {
      // เรียกซ้ำ ๆ ตลอดเวลาที่ยังหาโค้ดไม่เจอในเฟรมกล้อง — ไม่ต้องทำอะไร
    }
  );
  localizeScannerUi(elementId);
}

function stopBarcodeScanner() {
  // กันไม่ให้ผลสแกนที่ค้างอยู่ในเฟรมสุดท้ายถูกส่งต่อหลังปิดกล้องแล้ว
  hasHandledBarcode = true;
  if (activeScannerObserver) {
    activeScannerObserver.disconnect();
    activeScannerObserver = null;
  }
  if (activeBarcodeScanner) {
    activeBarcodeScanner.clear().catch(() => {});
    activeBarcodeScanner = null;
  }
}

// รหัสที่ผู้ใช้พิมพ์เอง: ถ้าเป็นตัวเลขล้วน ตัดช่องว่าง/ขีดที่คนมักพิมพ์คั่นเลขบาร์โค้ด (เช่น "885 0123 456781")
// ถ้ามีตัวอักษร (เช่น QR "KINDEE-0001") คงขีดไว้ตามเดิม
function normalizeTypedCode(raw) {
  const value = raw.trim();
  return /^[\d\s-]+$/.test(value) ? value.replace(/[\s-]/g, "") : value;
}
