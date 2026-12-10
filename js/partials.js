// ============ ธีมสว่าง / โหมดมืด ============
const THEME_STORAGE_KEY = "kindee_theme_v1";

function getPreferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {}
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme, { persist = false } = {}) {
  const normalized = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = normalized;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", normalized === "dark" ? "#111614" : "#2f5d50");

  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch {}
  }

  updateThemeToggleUi(normalized);
}

function updateThemeToggleUi(theme) {
  const btn = document.getElementById("theme-toggle-btn");
  if (!btn) return;
  const isDark = theme === "dark";
  btn.setAttribute("aria-pressed", String(isDark));
  btn.setAttribute("aria-label", isDark ? "สลับเป็นโหมดสว่าง" : "สลับเป็นโหมดมืด");
  btn.title = isDark ? "เปลี่ยนเป็นโหมดสว่าง" : "เปลี่ยนเป็นโหมดมืด";
  btn.innerHTML = "";
  if (typeof icon === "function") {
    btn.appendChild(icon(isDark ? "sun" : "moon", { size: 18 }));
  }
}

function initThemeToggle() {
  const btn = document.getElementById("theme-toggle-btn");
  if (!btn) return;
  updateThemeToggleUi(document.documentElement.dataset.theme || getPreferredTheme());
  btn.addEventListener("click", () => {
    const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    applyTheme(current === "dark" ? "light" : "dark", { persist: true });
  });
}

// ใช้ธีมทันทีตอนสคริปต์โหลดเพื่อลดอาการจอกระพริบ
applyTheme(getPreferredTheme());

async function loadPartials() {
  const [headerHtml, footerHtml] = await Promise.all([
    fetch("partials/header.html?v=3", { cache: "no-cache" }).then((r) => r.text()),
    fetch("partials/footer.html?v=3", { cache: "no-cache" }).then((r) => r.text()),
  ]);

  document.getElementById("site-header").innerHTML = headerHtml;
  document.getElementById("site-footer").innerHTML = footerHtml;

  // แปลง <i data-icon="..."> ทั้งหน้า (รวม header/footer ที่เพิ่งใส่) เป็น SVG — ดู js/icons.js
  renderStaticIcons();
  initThemeToggle();
  highlightActiveNav();
  await updateAccountNav();
}

function highlightActiveNav() {
  const currentPage = document.body.dataset.page;
  document.querySelectorAll(".nav-link").forEach((link) => {
    if (link.dataset.page === currentPage) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }
  });
}

// เมนูบัญชี: login แล้วไปหน้าบ้านของฉัน ยังไม่ login ไปหน้าเข้าสู่ระบบ
// partials.js โหลดก่อน supabase-client.js แต่ fetch ด้านบนเสร็จหลังทุกสคริปต์รันแล้ว จึงใช้ supabaseClient ได้
async function updateAccountNav() {
  const link = document.getElementById("nav-account");
  if (!link || typeof supabaseClient === "undefined") return;

  const { data } = await supabaseClient.auth.getSession();
  if (data.session) {
    link.href = "household.html";
  }
}

// ไอคอนในเนื้อหาของหน้า (นอก header/footer) แสดงได้ทันทีโดยไม่ต้องรอ fetch
document.addEventListener("DOMContentLoaded", () => {
  renderStaticIcons();
  initMotion();
});

// ============ อนิเมชันเบา ๆ ทั้งเว็บ ============
// - การ์ด/รายการค่อย ๆ โผล่ขึ้นตอนเลื่อนถึง (รวมรายการที่สร้างทีหลังด้วย JS)
// - วงคลื่นตอนแตะปุ่ม
// - เงา header ตอนเลื่อนหน้า
// ปิดเองเมื่อผู้ใช้ตั้งค่า "ลดการเคลื่อนไหว" ในเครื่อง

const REVEAL_SELECTOR = [
  "main .card",
  "main .tile",
  ".product-card",
  ".pantry-item",
  ".shopping-row",
  ".meal-card",
  ".receipt-row",
  ".settlement-row",
  ".preview-row",
].join(",");

const RIPPLE_SELECTOR = ".btn, .chip, .tile, .nav-link, .summary-strip button, .segmented button";

function initMotion() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // เงา header ตอนเลื่อน
  const onScroll = () => {
    const header = document.querySelector(".site-header");
    if (header) header.classList.toggle("is-scrolled", window.scrollY > 4);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  if (reduceMotion) return;

  // วงคลื่นตอนแตะ
  document.addEventListener("pointerdown", (e) => {
    const target = e.target.closest(RIPPLE_SELECTOR);
    if (!target || target.disabled) return;
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const ripple = document.createElement("span");
    ripple.className = "ripple";
    ripple.style.width = ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    target.appendChild(ripple);
    ripple.addEventListener("animationend", () => ripple.remove());
  });

  if (!("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("motion-ready");

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    },
    { rootMargin: "0px 0px -24px 0px", threshold: 0.05 }
  );

  const SKIP_REVEAL_IDS = new Set([
    "item-form-section",
    "ai-meal-panel",
    "receipt-panel",
    "promptpay-card",
    "scan-result",
    "product-context",
    "ai-actions",
    "ai-result",
    "no-household",
    "join-invite-section",
  ]);

  const prepare = (el) => {
    if (el.dataset.revealed) return;
    el.dataset.revealed = "1";
    // ไม่ใส่ .reveal กับกล่องที่ซ่อนอยู่ (display:none) หรือฟอร์ม/พาเนลที่เปิดทีหลัง กันค้างที่ opacity:0
    if (SKIP_REVEAL_IDS.has(el.id) || el.offsetParent === null) return;
    // หน่วงเวลาไล่ลำดับในกลุ่มเดียวกัน (สูงสุด ~240ms ไม่ให้รอนาน)
    const index = Array.prototype.indexOf.call(el.parentElement?.children || [], el);
    el.style.setProperty("--reveal-delay", `${Math.min(Math.max(index, 0), 6) * 40}ms`);
    el.classList.add("reveal");
    io.observe(el);
  };

  document.querySelectorAll(REVEAL_SELECTOR).forEach(prepare);

  // รายการที่สร้างภายหลัง (ผลค้นหา ของในบ้าน ฯลฯ)
  const mo = new MutationObserver((mutations) => {
    mutations.forEach((m) => {
      m.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.(REVEAL_SELECTOR)) prepare(node);
        node.querySelectorAll?.(REVEAL_SELECTOR).forEach(prepare);
      });
    });
  });
  mo.observe(document.body, { childList: true, subtree: true });
}

loadPartials();
