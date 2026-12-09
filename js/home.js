function renderRecentSection() {
  const section = document.getElementById("recent-section");
  const grid = document.getElementById("recent-grid");
  if (!section || !grid) return;

  const recent = getRecentProducts().filter((p) => p.id || p.barcode);
  if (recent.length === 0) {
    section.style.display = "none";
    return;
  }

  section.style.display = "block";
  grid.innerHTML = "";
  recent.forEach((product) => {
    grid.appendChild(createProductCardElement(product));
  });

  const clearBtn = document.getElementById("clear-recent-btn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      try {
        localStorage.removeItem(RECENT_PRODUCTS_KEY);
      } catch (e) {}
      section.style.display = "none";
      grid.innerHTML = "";
    };
  }
}

function renderSkeletonCards(grid, count = 4) {
  grid.innerHTML = "";
  for (let i = 0; i < count; i++) {
    const card = document.createElement("div");
    card.className = "card product-card skeleton-card";
    card.setAttribute("aria-hidden", "true");
    card.innerHTML =
      '<div class="skeleton-box skeleton-img"></div>' +
      '<div class="skeleton-box skeleton-line"></div>' +
      '<div class="skeleton-box skeleton-line short"></div>';
    grid.appendChild(card);
  }
}

async function renderSampleProducts() {
  const grid = document.getElementById("product-grid");
  renderSkeletonCards(grid, 4);

  const products = await getAllProducts();
  grid.innerHTML = "";

  if (products.length === 0) {
    grid.innerHTML = '<p class="text-muted">ยังไม่มีสินค้าในระบบ หรือเกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล</p>';
    return;
  }

  products.forEach((product) => {
    grid.appendChild(createProductCardElement(product));
  });
}

renderRecentSection();
renderSampleProducts();
