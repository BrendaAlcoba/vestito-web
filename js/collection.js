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

function handleAdd(card, product) {
  const hasSizes = card.dataset.hasSizes === "1";
  const size = card.dataset.size || "";

  if (hasSizes && !size) {
    const picker = card.querySelector(".size-picker");
    picker?.classList.remove("needs-size");
    void picker?.offsetWidth;
    picker?.classList.add("needs-size");
    return;
  }

  if (addToCart(product, size)) showBagToast(product.nombre);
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

      return `
        <article class="product-card ${animate ? "reveal-on-scroll" : ""}" style="--stagger: ${(idx % 4) * 0.06}s" data-id="${esc(p.id)}" data-has-sizes="${hasSizes ? "1" : "0"}" data-size="${esc(initialSize)}">
          <div class="product-media">
            <img src="${esc(optimizeImg(p.imagenUrl, 600))}" alt="${esc(p.nombre)}" loading="lazy" />
            ${badge ? `<span class="product-badge ${sinStock ? "sold-out" : ""}">${badge}</span>` : ""}
            ${sinStock ? "" : `<div class="quick-add"></div>`}
          </div>
          <div class="product-body">
            <h3 class="product-name">${esc(p.nombre)}</h3>
            ${p.descripcion ? `<p class="product-desc">${esc(p.descripcion)}</p>` : ""}
            <div class="product-price">${formatPrice(p.precio)}</div>
            ${
              hasSizes
                ? `<div class="size-picker" role="radiogroup" aria-label="Talle de ${esc(p.nombre)}">
                    <span class="size-label">Talle</span>
                    <div class="size-options">
                      ${talles
                        .map(
                          (t) => `<button type="button" role="radio" aria-checked="${t === initialSize}" class="size-chip ${t === initialSize ? "selected" : ""}" data-size="${esc(t)}" ${sinStock ? "disabled" : ""}>${esc(t)}</button>`
                        )
                        .join("")}
                    </div>
                    <span class="size-hint">Elegí un talle</span>
                  </div>`
                : ""
            }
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

/* ===== Vista ampliada de la foto ===== */
function openLightbox(card) {
  const img = card.querySelector(".product-media img");
  if (!img) return;
  const title = card.querySelector(".product-name")?.textContent || "Prenda Vestito";
  const price = card.querySelector(".product-price")?.textContent || "";

  document.querySelector(".img-lightbox")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "img-lightbox";
  overlay.innerHTML = `
    <div class="img-lightbox-card" role="dialog" aria-label="${esc(title)}">
      <img src="${esc(img.src)}" alt="${esc(title)}" />
      <div class="img-lightbox-caption">
        <span>${esc(title)} · ${esc(price)}</span>
        <button type="button" class="icon-btn">Cerrar</button>
      </div>
    </div>`;
  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay || ev.target.closest("button")) overlay.remove();
  });
  document.addEventListener("keydown", function onEsc(ev) {
    if (ev.key === "Escape") {
      overlay.remove();
      document.removeEventListener("keydown", onEsc);
    }
  });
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

// Un solo listener para talles, "+", contador y foto de todas las tarjetas
productGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".product-card");
  if (!card) return;
  const product = allProducts.find((p) => p.id === card.dataset.id);
  if (!product) return;

  const chip = e.target.closest(".size-chip");
  if (chip && !chip.disabled) {
    card.dataset.size = chip.dataset.size;
    chosenSizes.set(product.id, chip.dataset.size);
    card.querySelectorAll(".size-chip").forEach((c) => {
      const on = c === chip;
      c.classList.toggle("selected", on);
      c.setAttribute("aria-checked", String(on));
    });
    card.querySelector(".size-picker")?.classList.remove("needs-size");
    updateCardActionControl(card, product);
    return;
  }

  if (e.target.closest(".quick-plus, .qty-plus")) {
    handleAdd(card, product);
    return;
  }

  if (e.target.closest(".qty-minus")) {
    window.VestitoCart?.decrementItem(product.id, card.dataset.size || "");
    return;
  }

  if (e.target.closest(".quick-add")) return;
  if (e.target.closest(".product-media")) openLightbox(card);
});

// Cuando cambia la bolsa (desde una tarjeta o desde el carrito), se actualizan las tarjetas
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