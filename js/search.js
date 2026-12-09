const SUGGESTED_SEARCHES = ["นม", "เลย์", "ขนมปัง", "น้ำดื่ม", "กล้วย"];

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const initialQuery = (params.get("q") || "").trim();
  const input = document.getElementById("search-input");

  if (initialQuery) {
    input.value = initialQuery;
    runSearch(initialQuery);
  } else {
    renderSearchSuggestions(document.getElementById("search-result"));
  }
});

document.getElementById("search-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const query = document.getElementById("search-input").value.trim();
  const resultEl = document.getElementById("search-result");

  if (!query) {
    window.history.replaceState({}, "", window.location.pathname);
    renderSearchSuggestions(resultEl);
    return;
  }

  // เก็บคำค้นไว้ใน URL เพื่อไม่ให้กดย้อนกลับจากหน้าสินค้าแล้วผลการค้นหาหาย
  const nextUrl = `${window.location.pathname}?q=${encodeURIComponent(query)}`;
  window.history.replaceState({}, "", nextUrl);

  await runSearch(query);
});

function renderSearchSuggestions(resultEl) {
  resultEl.innerHTML = "";
  const box = document.createElement("div");
  box.className = "card";

  const p = document.createElement("p");
  p.className = "text-muted";
  p.style.marginTop = "0";
  p.textContent = "ลองค้นหาคำยอดนิยม:";
  box.appendChild(p);

  const chips = document.createElement("div");
  chips.className = "chip-group quick-chips";
  SUGGESTED_SEARCHES.forEach((word) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = word;
    btn.addEventListener("click", () => {
      document.getElementById("search-input").value = word;
      window.history.replaceState({}, "", `${window.location.pathname}?q=${encodeURIComponent(word)}`);
      runSearch(word);
    });
    chips.appendChild(btn);
  });
  box.appendChild(chips);
  resultEl.appendChild(box);
}

async function runSearch(query) {
  const resultEl = document.getElementById("search-result");
  resultEl.innerHTML = "";
  const loadingP = document.createElement("p");
  loadingP.textContent = "กำลังค้นหา...";
  resultEl.appendChild(loadingP);

  // พิมพ์เป็นเลขบาร์โค้ด (เว้นวรรค/ขีดคั่นได้) → ค้นด้วยบาร์โค้ดซึ่งแม่นกว่าการค้นด้วยชื่อ
  const barcode = query.replace(/[\s-]/g, "");
  if (isLikelyBarcode(barcode)) {
    await searchByBarcode(resultEl, loadingP, barcode);
    return;
  }

  // ค้นในฐานข้อมูลของเราก่อน ถ้าไม่พบจึงค้นต่อใน Open Food Facts
  let matches = await searchProductsByText(query);
  let source = "local";
  if (matches.length === 0) {
    loadingP.textContent = "ไม่พบในระบบ กำลังค้นหาใน Open Food Facts...";
    matches = await searchOpenFoodFacts(query);
    source = "openfoodfacts";
  }
  renderSearchResults(resultEl, query, matches, source);
}

async function searchByBarcode(resultEl, loadingP, barcode) {
  const localProduct = await getProductByBarcode(barcode);
  if (localProduct) {
    renderSearchResults(resultEl, barcode, [localProduct], "local", true);
    return;
  }

  loadingP.textContent = "ไม่พบในระบบ กำลังค้นหาบาร์โค้ดใน Open Food Facts...";
  const offProduct = await getProductFromOpenFoodFacts(barcode);
  renderSearchResults(resultEl, barcode, offProduct ? [offProduct] : [], "openfoodfacts", true);
}

function renderSearchResults(resultEl, query, matches, source, isBarcode = false) {
  resultEl.innerHTML = "";

  if (matches.length === 0) {
    const p = document.createElement("p");
    p.className = "text-muted";
    p.textContent = isBarcode
      ? `ไม่พบสินค้าบาร์โค้ด ${query} ทั้งในระบบและ Open Food Facts — ตรวจตัวเลขอีกครั้ง หรือส่งข้อมูลสินค้านี้ให้เรา`
      : `ไม่พบสินค้าที่ตรงกับ "${query}" ทั้งในระบบและ Open Food Facts — ถ้าเป็นผักผลไม้สดหรือมีฉลาก ลองถ่ายรูปที่หน้าสแกนแทน`;
    resultEl.appendChild(p);

    const actions = document.createElement("div");
    actions.className = "hero-actions";

    const photoLink = document.createElement("a");
    photoLink.className = "btn btn-primary";
    photoLink.href = "scan.html#label-upload";
    photoLink.appendChild(icon("camera", { size: 18 }));
    photoLink.appendChild(document.createTextNode("ถ่ายรูปฉลาก / ผักผลไม้"));
    actions.appendChild(photoLink);

    const submitLink = document.createElement("a");
    submitLink.className = "btn btn-secondary";
    submitLink.href = isBarcode ? getSubmitProductUrl(query, null) : getSubmitProductUrl(null, query);
    submitLink.textContent = "ส่งข้อมูลสินค้านี้ให้เรา";
    actions.appendChild(submitLink);

    resultEl.appendChild(actions);
    return;
  }

  const countP = document.createElement("p");
  countP.className = "text-muted";
  countP.textContent =
    source === "openfoodfacts"
      ? `พบ ${matches.length} รายการจาก Open Food Facts (ฐานข้อมูลสาธารณะ ยังไม่ผ่านการตรวจสอบโดยทีมงาน)`
      : `พบ ${matches.length} รายการในระบบ KinDee QR`;
  resultEl.appendChild(countP);

  const grid = document.createElement("div");
  grid.className = "product-grid";
  matches.forEach((product) => {
    grid.appendChild(createProductCardElement(product));
  });
  resultEl.appendChild(grid);

  // แม้พบในระบบแล้ว ก็ให้กดค้นต่อใน Open Food Facts ได้ (กันกรณีคำย่อยติดสินค้าอื่น เช่น "นม" ติด "ขนมปัง")
  if (source === "local" && !isBarcode) {
    const moreWrap = document.createElement("div");
    moreWrap.className = "hero-actions";
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn btn-secondary";
    moreBtn.appendChild(icon("search", { size: 18 }));
    moreBtn.appendChild(document.createTextNode(`ค้นหา "${query}" เพิ่มเติมใน Open Food Facts`));
    moreBtn.addEventListener("click", async () => {
      moreBtn.disabled = true;
      moreBtn.textContent = "กำลังค้นหาใน Open Food Facts...";
      const offMatches = await searchOpenFoodFacts(query);
      if (offMatches.length === 0) {
        moreBtn.textContent = "ไม่พบรายการเพิ่มเติมใน Open Food Facts";
        return;
      }
      moreWrap.remove();
      const offHeading = document.createElement("p");
      offHeading.className = "text-muted";
      offHeading.textContent = `พบเพิ่มเติม ${offMatches.length} รายการจาก Open Food Facts (ฐานข้อมูลสาธารณะ)`;
      resultEl.appendChild(offHeading);

      const offGrid = document.createElement("div");
      offGrid.className = "product-grid";
      offMatches.forEach((product) => offGrid.appendChild(createProductCardElement(product)));
      resultEl.appendChild(offGrid);
    });
    moreWrap.appendChild(moreBtn);
    resultEl.appendChild(moreWrap);
  }
}
