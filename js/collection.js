import { CATEGORIAS } from "./firebase-config.js";
import { addToCart } from "./cart.js";
import { formatPrice, esc, optimizeImg } from "./utils.js";
import { initShell, loadProducts, getRealSizes, observeReveals } from "./common.js";

const PAGE_SIZE = 12;
const PLUS_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;

/* ===== Qué colección se está viendo (?cat=bikinis). Sin cat o desconocida = toda la colección ===== */
const params = new URLSearchParams(window.location.search);
const category = CATEGORIAS.find((c) => c.slug === params.get("cat")) || null;
const selectedCategory = category ? category.slug : "all";
const pageTitle = category ? category.nombre : "Toda la colección";

const breadcrumb = document.getElementById("breadcrumb");
const titleEl = document.getElementById("activeCategoryTitle");
const productGrid = document.getElementById("productGrid");
const productCountLabel = document.getElementById("productCountLabel");
const catalogSearch = document.getElementById("catalogSearch");
const loadMoreWrap = document.getElementById("loadMoreWrap");
const loadMoreBtn = document.getElementById("loadMoreBtn");
const otherCollections = document.getElementById("otherCollections");
const otherCollectionsTitle = document.getElementById("otherCollectionsTitle");
const otherCollectionsList = document.getElementById("otherCollectionsList");

let allProducts = [];
let loaded = false;
let animateNext = true;
let visibleLimit = PAGE_SIZE;
let searchTerm = "";
let bagToastTimer = null;
const chosenSizes = new Map(); // productId -> talle elegido

function getProductImages(product) {
  const list = Array.isArray(product?.imagenesUrl)
    ? product.imagenesUrl
    : Array.isArray(product?.images)
      ? product.images
      : [];
  const cleaned = list.map((u) => String(u || "").trim()).filter(Boolean);
  if (cleaned.length) return cleaned;
  return product?.imagenUrl ? [String(product.imagenUrl).trim()] : [];
}

/* ===== Encabezado y ruta de navegación ===== */
document.title = `${pageTitle} | Vestito`;
titleEl.textContent = pageTitle;
breadcrumb.innerHTML = category
  ? `<a href="index.html">Inicio</a>
     <span class="bc-sep" aria-hidden="true">›</span>
     <a href="index.html#colecciones">Colección</a>
     <span class="bc-sep" aria-hidden="true">›</span>
     <span aria-current="page">${esc(category.nombre)}</span>`
  : `<a href="index.html">Inicio</a>
     <span class="bc-sep" aria-hidden="true">›</span>
     <span aria-current="page">Colección</span>`;

/* ===== Otras colecciones (abajo) ===== */
function renderOtherCollections() {
  const visible = allProducts.filter((p) => p.activo !== false);
  const list = CATEGORIAS.filter(
    (c) => c.slug !== selectedCategory && visible.some((p) => p.categoria === c.slug)
  );
  if (!list.length) {
    otherCollections.hidden = true;
    return;
  }
  otherCollectionsTitle.textContent = category ? "Seguí explorando" : "Explorá por colección";
  otherCollectionsList.innerHTML = list
    .map((c) => `<a class="cat-pill" href="coleccion.html?cat=${encodeURIComponent(c.slug)}">${esc(c.nombre)}</a>`)
    .join("");
  otherCollections.hidden = false;
}

/* ===== Bolsa en las tarjetas ===== */
function getItemQtyInCart(productId, talle) {
  const items = window.VestitoCart?.getItems?.() ?? [];
  const found = items.find(
    (it) => String(it.id) === String(productId) && String(it.talle || "") === String(talle || "")
  );
  return found ? Number(found.qty || found.cantidad || 0) : 0;
}

function showBagToast(productName) {
  let toast = document.getElementById("bagAddedToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "bagAddedToast";
    toast.className = "bag-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.innerHTML = `
      <span class="bag-toast-text"></span>
      <button type="button" class="bag-toast-btn">Ver pedido</button>
    `;
    toast.querySelector(".bag-toast-btn").addEventListener("click", () => {
      toast.classList.remove("is-open");
      clearTimeout(bagToastTimer);
      document.getElementById("openCartBtn")?.click();
    });
    document.body.appendChild(toast);
  }

  toast.querySelector(".bag-toast-text").textContent = `Sumaste ${productName}`;
  requestAnimationFrame(() => toast.classList.add("is-open"));

  clearTimeout(bagToastTimer);
  bagToastTimer = setTimeout(() => {
    toast.classList.remove("is-open");
  }, 3600);
}

// Muestra "+" o el contador − n + sobre la foto, según lo que haya en la bolsa
function updateCardActionControl(card, product) {
  const slot = card.querySelector(".quick-add");
  if (!slot || !product) return;

  const hasSizes = card.dataset.hasSizes === "1";
  const size = card.dataset.size || "";
  const qty = hasSizes && !size ? 0 : getItemQtyInCart(product.id, size);

  slot.innerHTML =
    qty > 0
      ? `<div class="quick-stepper">
           <button type="button" class="qty-minus" aria-label="Restar una unidad">−</button>
           <span>${qty}</span>
           <button type="button" class="qty-plus" aria-label="Sumar una unidad">+</button>
         </div>`
      : `<button type="button" class="quick-plus" aria-label="Agregar ${esc(product.nombre)} a la bolsa">${PLUS_ICON}</button>`;
}

function handleAdd(card, product, selectedSizeOverride = null) {
  const hasSizes = card.dataset.hasSizes === "1";
  const size = selectedSizeOverride !== null ? selectedSizeOverride : card.dataset.size || "";

  if (hasSizes && !size) {
    openProductDetail(product, card);
    return false;
  }

  if (addToCart(product, size)) {
    showBagToast(product.nombre);
    return true;
  }
  return false;
}

/* ===== Productos ===== */
function renderProducts() {
  if (!loaded) return;

  const filtered = allProducts.filter((p) => {
    if (p.activo === false) return false;
    if (selectedCategory !== "all" && p.categoria !== selectedCategory) return false;
    if (searchTerm) {
      const text = `${p.nombre || ""} ${p.descripcion || ""}`.toLowerCase();
      if (!text.includes(searchTerm)) return false;
    }
    return true;
  });

  productCountLabel.textContent = `${filtered.length} ${filtered.length === 1 ? "producto" : "productos"}`;

  if (filtered.length === 0) {
    loadMoreWrap.hidden = true;
    productGrid.innerHTML = `<p class="status-message">${
      searchTerm
        ? "No encontramos prendas que coincidan con tu búsqueda."
        : "Todavía no hay prendas en esta colección. Volvé pronto."
    }</p>`;
    return;
  }

  const visible = filtered.slice(0, visibleLimit);
  loadMoreWrap.hidden = filtered.length - visible.length <= 0;

  const animate = animateNext;
  animateNext = false;

  productGrid.innerHTML = visible
    .map((p, idx) => {
      const talles = getRealSizes(p);
      const hasSizes = talles.length > 0;
      const remembered = chosenSizes.get(p.id);
      const initialSize =
        talles.length === 1 ? talles[0] : talles.includes(remembered) ? remembered : "";
      const sinStock = Number(p.stock) <= 0;
      const badge = sinStock ? "Agotado" : p.categoria === "promos" ? "Promo" : "";
      const imgs = getProductImages(p);
      const coverImg = imgs[0] || "";

      return `
        <article class="product-card ${animate ? "reveal-on-scroll" : ""}" style="--stagger: ${(idx % 4) * 0.06}s" data-id="${esc(p.id)}" data-has-sizes="${hasSizes ? "1" : "0"}" data-size="${esc(initialSize)}">
          <div class="product-media" data-open-detail="1">
            <img src="${esc(optimizeImg(coverImg, 600))}" alt="${esc(p.nombre)}" loading="lazy" />
            ${badge ? `<span class="product-badge ${sinStock ? "sold-out" : ""}">${badge}</span>` : ""}
            ${imgs.length > 1 ? `<span class="multi-photo-pill">+${imgs.length - 1}</span>` : ""}
            ${sinStock ? "" : `<div class="quick-add"></div>`}
          </div>
          <div class="product-body" data-open-detail="1">
            <h3 class="product-name">${esc(p.nombre)}</h3>
            <div class="product-price">${formatPrice(p.precio)}</div>
          </div>
        </article>`;
    })
    .join("");

  productGrid.querySelectorAll(".product-card").forEach((card) => {
    const product = visible.find((item) => item.id === card.dataset.id);
    if (product) updateCardActionControl(card, product);
  });

  if (animate) observeReveals();
}

/* ===== Vista de detalle al tocar el producto ===== */


// ===== Vista de detalle al tocar el producto =====
// En js/collection.js, reemplazá TODA la función openProductDetail
// (desde "function openProductDetail" hasta justo antes del comentario "Eventos") por esta.
function openProductDetail(product, sourceCard = null) {
  const imgs = getProductImages(product);
  const talles = getRealSizes(product);
  const hasSizes = talles.length > 0;
  const stock = Number(product.stock) || 0;
  const sinStock = stock <= 0;
  const description = String(product.descripcion || "").trim();
  const categoryName = CATEGORIAS.find((c) => c.slug === product.categoria)?.nombre || "";
  const remembered = chosenSizes.get(product.id);
  let activeSize =
    sourceCard?.dataset.size ||
    (talles.length === 1 ? talles[0] : talles.includes(remembered) ? remembered : "");
  let idx = 0;
  let touchStartX = null;

  document.querySelector(".pd-modal")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "pd-modal";

  overlay.innerHTML = `
    <div class="pd-card" role="dialog" aria-modal="true" aria-label="${esc(product.nombre)}">
      <button type="button" class="pd-close" data-close aria-label="Cerrar">✕</button>

      <div class="pd-gallery">
        <div class="pd-stage" id="pdStage">
          <img id="pdMainImg" src="${esc(optimizeImg(imgs[0] || "", 900))}" alt="${esc(product.nombre)}" />
          ${
            imgs.length > 1
              ? `<button type="button" class="pd-nav pd-prev" data-nav="-1" aria-label="Foto anterior">‹</button>
                 <button type="button" class="pd-nav pd-next" data-nav="1" aria-label="Foto siguiente">›</button>
                 <span class="pd-counter" id="pdCounter">1 / ${imgs.length}</span>`
              : ""
          }
        </div>
        ${
          imgs.length > 1
            ? `<div class="pd-thumbs">
                 ${imgs
                   .map(
                     (u, i) => `
                   <button type="button" class="pd-thumb ${i === 0 ? "is-active" : ""}" data-thumb-idx="${i}" aria-label="Ver foto ${i + 1}">
                     <img src="${esc(optimizeImg(u, 160))}" alt="" />
                   </button>`
                   )
                   .join("")}
               </div>`
            : ""
        }
      </div>

      <div class="pd-info">
        ${categoryName ? `<span class="pd-category">${esc(categoryName)}</span>` : ""}
        <h2 class="pd-title">${esc(product.nombre)}</h2>
        <div class="pd-price">${formatPrice(product.precio)}</div>
        ${
          sinStock
            ? `<span class="pd-note is-out">Agotado</span>`
            : stock <= 3
              ? `<span class="pd-note">Últimas unidades</span>`
              : ""
        }
        ${description ? `<p class="pd-desc">${esc(description)}</p>` : ""}

        ${
          hasSizes
            ? `<div class="size-picker" role="radiogroup" aria-label="Talle de ${esc(product.nombre)}">
                 <span class="size-label">Talle</span>
                 <div class="size-options">
                   ${talles
                     .map(
                       (t) => `
                     <button type="button" role="radio" aria-checked="${t === activeSize}" class="size-chip ${t === activeSize ? "selected" : ""}" data-detail-size="${esc(t)}" ${sinStock ? "disabled" : ""}>${esc(t)}</button>`
                     )
                     .join("")}
                 </div>
                 <span class="size-hint">Elegí un talle antes de agregar.</span>
               </div>`
            : ""
        }

        <div class="pd-actions">
          ${
            sinStock
              ? `<button type="button" class="primary-btn" disabled>Agotado</button>`
              : `<button type="button" id="detailAddBtn" class="primary-btn">Agregar al carrito</button>`
          }
        </div>
      </div>
    </div>`;

  const q = (sel) => overlay.querySelector(sel);

  function showPhoto(i) {
    if (imgs.length < 2) return;
    idx = (i + imgs.length) % imgs.length;
    q("#pdMainImg").src = optimizeImg(imgs[idx], 900);
    const counter = q("#pdCounter");
    if (counter) counter.textContent = `${idx + 1} / ${imgs.length}`;
    overlay.querySelectorAll("[data-thumb-idx]").forEach((b, n) => b.classList.toggle("is-active", n === idx));
  }

  function closeDetail() {
    overlay.remove();
    document.body.classList.remove("no-scroll");
    document.removeEventListener("keydown", onKey);
  }

  function onKey(ev) {
    if (ev.key === "Escape") closeDetail();
    if (ev.key === "ArrowLeft") showPhoto(idx - 1);
    if (ev.key === "ArrowRight") showPhoto(idx + 1);
  }

  // Deslizar la foto con el dedo en el celular
  const stage = q("#pdStage");
  stage.addEventListener("touchstart", (ev) => { touchStartX = ev.touches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", (ev) => {
    if (touchStartX === null) return;
    const dx = ev.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) > 40) showPhoto(idx + (dx < 0 ? 1 : -1));
  });

  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay || ev.target.closest("[data-close]")) return closeDetail();

    const navBtn = ev.target.closest("[data-nav]");
    if (navBtn) return showPhoto(idx + Number(navBtn.dataset.nav));

    const thumbBtn = ev.target.closest("[data-thumb-idx]");
    if (thumbBtn) return showPhoto(Number(thumbBtn.dataset.thumbIdx) || 0);

    const sizeBtn = ev.target.closest("[data-detail-size]");
    if (sizeBtn && !sizeBtn.disabled) {
      activeSize = sizeBtn.dataset.detailSize;
      chosenSizes.set(product.id, activeSize);
      if (sourceCard) {
        sourceCard.dataset.size = activeSize;
        updateCardActionControl(sourceCard, product);
      }
      overlay.querySelectorAll("[data-detail-size]").forEach((b) => {
        const on = b === sizeBtn;
        b.classList.toggle("selected", on);
        b.setAttribute("aria-checked", String(on));
      });
      q(".size-picker")?.classList.remove("needs-size");
      return;
    }

    if (ev.target.closest("#detailAddBtn")) {
      if (hasSizes && !activeSize) {
        const picker = q(".size-picker");
        picker?.classList.remove("needs-size");
        void picker?.offsetWidth;
        picker?.classList.add("needs-size");
        return;
      }
      if (addToCart({ ...product, imagenUrl: imgs[0] || product.imagenUrl || "" }, activeSize)) {
        closeDetail();
        showBagToast(product.nombre);
      }
    }
  });

  document.addEventListener("keydown", onKey);
  document.body.classList.add("no-scroll");
  document.body.appendChild(overlay);
}



/* ===== Eventos ===== */
catalogSearch?.addEventListener("input", (e) => {
  searchTerm = e.target.value.trim().toLowerCase();
  visibleLimit = PAGE_SIZE;
  renderProducts();
});

loadMoreBtn?.addEventListener("click", () => {
  visibleLimit += PAGE_SIZE;
  renderProducts();
});

// Un solo listener para "+", contador y apertura de detalle de todas las tarjetas
productGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".product-card");
  if (!card) return;
  const product = allProducts.find((p) => p.id === card.dataset.id);
  if (!product) return;

  if (e.target.closest(".quick-plus, .qty-plus")) {
    handleAdd(card, product);
    return;
  }

  if (e.target.closest(".qty-minus")) {
    window.VestitoCart?.decrementItem(product.id, card.dataset.size || "");
    return;
  }

  if (e.target.closest(".quick-add")) return;
  if (e.target.closest("[data-open-detail]")) openProductDetail(product, card);
});

// Cuando cambia la bolsa (desde una tarjeta, detalle o carrito), se actualizan las tarjetas
document.addEventListener("vestito:cart-updated", () => {
  productGrid.querySelectorAll(".product-card").forEach((card) => {
    const product = allProducts.find((item) => item.id === card.dataset.id);
    if (product) updateCardActionControl(card, product);
  });
});

/* ===== Inicio ===== */
initShell();
loadProducts(
  (items) => {
    allProducts = items;
    loaded = true;
    renderOtherCollections();
    renderProducts();
  },
  () => {
    productGrid.innerHTML = `<p class="status-message">No pudimos cargar los productos. Recargá la página en unos minutos.</p>`;
  }
);