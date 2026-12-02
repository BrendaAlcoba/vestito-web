import { collection, getDocs, query, orderBy } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db, CATEGORIAS, STORE_CONFIG } from "./firebase-config.js";
import { addToCart } from "./cart.js";
import { formatPrice, esc, optimizeImg, whatsappLink } from "./utils.js";

const categoryNav = document.getElementById("categoryNav");
const productGrid = document.getElementById("productGrid");
const activeCategoryTitle = document.getElementById("activeCategoryTitle");
const productCountLabel = document.getElementById("productCountLabel");
const catalogSearch = document.getElementById("catalogSearch");
const loadMoreWrap = document.getElementById("loadMoreWrap");
const loadMoreBtn = document.getElementById("loadMoreBtn");

const PAGE_SIZE = 8;
let allProducts = [];
let selectedCategory = "all";
let visibleLimit = PAGE_SIZE;
let searchTerm = "";
let bagToastTimer = null;

function getCategoryName(slug) {
  return CATEGORIAS.find((c) => c.slug === slug)?.nombre ?? slug;
}

function selectCategory(slug, shouldScroll = false) {
  selectedCategory = slug || "all";
  visibleLimit = PAGE_SIZE;
  activeCategoryTitle.textContent =
    selectedCategory === "all" ? "Todas las prendas" : getCategoryName(selectedCategory);
  renderCategories();
  renderProducts();

  if (shouldScroll) {
    document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth" });
  }
}

function renderCategories() {
  if (!categoryNav) return;
  const items = [{ slug: "all", nombre: "Todo" }, ...CATEGORIAS];
  categoryNav.innerHTML = items
    .map(
      (cat) => `
      <button type="button" class="cat-pill ${selectedCategory === cat.slug ? "active" : ""}" data-slug="${esc(cat.slug)}">
        ${esc(cat.nombre)}
      </button>`
    )
    .join("");

  categoryNav.querySelectorAll(".cat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectCategory(btn.dataset.slug, false);
    });
  });
}

function getCartItemsSafe() {
  try {
    if (window.VestitoCart?.getItems) {
      return window.VestitoCart.getItems();
    }
    for (const key of ["vestito_cart_v1", "vestito_cart", "cart"]) {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (Array.isArray(parsed?.items)) return parsed.items;
      }
    }
  } catch { /* ignorar */ }
  return [];
}

function getItemQtyInCart(productId, talle) {
  const items = getCartItemsSafe();
  const found = items.find(
    (it) => String(it.id) === String(productId) && String(it.talle || "Único") === String(talle || "Único")
  );
  return found ? Number(found.qty || found.cantidad || 1) : 0;
}

function notifyCartUpdated() {
  document.dispatchEvent(new CustomEvent("vestito:cart-updated"));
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

function updateCardActionControl(card, product) {
  const controls = card.querySelector(".product-controls");
  const select = card.querySelector(".size-select");
  if (!controls || !product || Number(product.stock) <= 0) return;

  const chosenSize = select?.value || "Único";
  const qty = getItemQtyInCart(product.id, chosenSize);

  controls.querySelector(".add-btn, .card-qty-stepper")?.remove();

  if (qty > 0) {
    const stepper = document.createElement("div");
    stepper.className = "card-qty-stepper";
    stepper.innerHTML = `
      <button type="button" class="card-qty-btn qty-minus" aria-label="Restar unidad">−</button>
      <span class="card-qty-val">${qty}</span>
      <button type="button" class="card-qty-btn qty-plus" aria-label="Sumar unidad">+</button>
    `;

    stepper.querySelector(".qty-plus").addEventListener("click", () => {
      addToCart(product, chosenSize);
      notifyCartUpdated();
      updateCardActionControl(card, product);
      showBagToast(product.nombre);
    });

    stepper.querySelector(".qty-minus").addEventListener("click", () => {
      if (window.VestitoCart?.decrementItem) {
        window.VestitoCart.decrementItem(product.id, chosenSize);
      } else {
        const items = getCartItemsSafe();
        const idx = items.findIndex(
          (it) => String(it.id) === String(product.id) && String(it.talle || "Único") === String(chosenSize)
        );
        if (idx > -1) {
          const currentQty = Number(items[idx].qty || items[idx].cantidad || 1);
          if (currentQty <= 1) {
            items.splice(idx, 1);
          } else {
            items[idx].qty = currentQty - 1;
          }
          localStorage.setItem("vestito_cart_v1", JSON.stringify(items));
        }
      }
      notifyCartUpdated();
      updateCardActionControl(card, product);
    });

    controls.appendChild(stepper);
  } else {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "add-btn";
    btn.textContent = "Agregar";
    btn.addEventListener("click", () => {
      addToCart(product, chosenSize);
      notifyCartUpdated();
      updateCardActionControl(card, product);
      showBagToast(product.nombre);
    });
    controls.appendChild(btn);
  }
}

function renderProducts() {
  if (!productGrid) return;

  const filtered = allProducts.filter((p) => {
    if (p.activo === false) return false;
    if (selectedCategory !== "all" && p.categoria !== selectedCategory) return false;
    if (searchTerm) {
      const text = `${p.nombre || ""} ${p.descripcion || ""}`.toLowerCase();
      if (!text.includes(searchTerm)) return false;
    }
    return true;
  });

  if (productCountLabel) {
    productCountLabel.textContent = `${filtered.length} ${filtered.length === 1 ? "producto" : "productos"}`;
  }

  if (filtered.length === 0) {
    if (loadMoreWrap) loadMoreWrap.hidden = true;
    productGrid.innerHTML = `<p class="status-message">${
      searchTerm
        ? "No encontramos prendas que coincidan con tu búsqueda."
        : "Todavía no hay prendas en esta categoría. Volvé pronto."
    }</p>`;
    return;
  }

  const visible = filtered.slice(0, visibleLimit);
  const remaining = filtered.length - visible.length;

  if (loadMoreWrap && loadMoreBtn) {
    if (remaining > 0) {
      loadMoreWrap.hidden = false;
      loadMoreBtn.textContent = "Ver más";
    } else {
      loadMoreWrap.hidden = true;
    }
  }

  productGrid.innerHTML = visible
    .map((p) => {
      const talles = Array.isArray(p.talles) && p.talles.length ? p.talles : ["Único"];
      const sinStock = Number(p.stock) <= 0;
      const badge = sinStock ? "Sin stock" : p.categoria === "promos" ? "Promo" : "";

      return `
        <article class="product-card" data-id="${esc(p.id)}">
          <div class="product-media">
            <img src="${esc(optimizeImg(p.imagenUrl, 600))}" alt="${esc(p.nombre)}" loading="lazy" />
            ${badge ? `<span class="product-badge ${sinStock ? "sold-out" : ""}">${badge}</span>` : ""}
          </div>
          <div class="product-body">
            <span class="product-cat">${esc(getCategoryName(p.categoria))}</span>
            <h3 class="product-name">${esc(p.nombre)}</h3>
            ${p.descripcion ? `<p class="product-desc">${esc(p.descripcion)}</p>` : ""}
            <div class="product-price">${formatPrice(p.precio)}</div>
            <div class="product-controls">
              <select class="size-select" aria-label="Talle de ${esc(p.nombre)}" ${sinStock ? "disabled" : ""}>
                ${talles.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("")}
              </select>
              ${
                sinStock
                  ? `<button type="button" class="add-btn" disabled>Agotado</button>`
                  : `<button type="button" class="add-btn">Agregar</button>`
              }
            </div>
          </div>
        </article>`;
    })
    .join("");

  productGrid.querySelectorAll(".product-card").forEach((card) => {
    const product = visible.find((item) => item.id === card.dataset.id);
    const select = card.querySelector(".size-select");
    if (!product || Number(product.stock) <= 0) return;

    updateCardActionControl(card, product);

    select?.addEventListener("change", () => {
      updateCardActionControl(card, product);
    });
  });
}

const CACHE_KEY = "vestito_catalog_v2";
const CACHE_TTL_MS = 5 * 60 * 1000;

function readCache() {
  try {
    const c = JSON.parse(sessionStorage.getItem(CACHE_KEY));
    return c && Array.isArray(c.items) ? c : null;
  } catch {
    return null;
  }
}

function writeCache(items) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items }));
  } catch { /* sin caché, no pasa nada */ }
}

async function loadCatalog() {
  const cached = readCache();
  if (cached) {
    allProducts = cached.items;
    renderProducts();
    if (Date.now() - cached.at < CACHE_TTL_MS) return;
  }
  try {
    const snap = await getDocs(query(collection(db, "productos"), orderBy("creadoEn", "desc")));
    allProducts = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
      creadoEn: undefined,
      actualizadoEn: undefined
    }));
    writeCache(allProducts);
    renderProducts();
  } catch (error) {
    console.error("Error cargando catálogo:", error);
    if (!cached && productGrid) {
      productGrid.innerHTML = `<p class="status-message">No pudimos cargar el catálogo. Recargá la página en unos minutos.</p>`;
    }
  }
}

/* ===== Menú hamburguesa y submenú Colección ===== */
function initHeaderMenu() {
  const menuToggleBtn = document.getElementById("menuToggleBtn");
  const headerNavMenu = document.getElementById("headerNavMenu");
  const coleccionSubToggle = document.getElementById("coleccionSubToggle");
  const coleccionSubMenu = document.getElementById("coleccionSubMenu");

  if (!menuToggleBtn || !headerNavMenu) return;

  function closeHeaderMenu() {
    headerNavMenu.hidden = true;
    menuToggleBtn.setAttribute("aria-expanded", "false");
    if (coleccionSubMenu && coleccionSubToggle) {
      coleccionSubMenu.hidden = true;
      coleccionSubToggle.setAttribute("aria-expanded", "false");
    }
  }

  menuToggleBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const willOpen = headerNavMenu.hidden;
    headerNavMenu.hidden = !willOpen;
    menuToggleBtn.setAttribute("aria-expanded", String(willOpen));
  });

  coleccionSubToggle?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!coleccionSubMenu) return;
    const willOpen = coleccionSubMenu.hidden;
    coleccionSubMenu.hidden = !willOpen;
    coleccionSubToggle.setAttribute("aria-expanded", String(willOpen));
  });

  headerNavMenu.addEventListener("click", (e) => {
    const catLink = e.target.closest("[data-nav-cat]");
    if (catLink) {
      e.preventDefault();
      selectCategory(catLink.dataset.navCat, true);
      closeHeaderMenu();
      return;
    }

    const sectionLink = e.target.closest("a.dropdown-item[href^='#']");
    if (sectionLink) {
      e.preventDefault();
      const targetId = sectionLink.getAttribute("href").slice(1);
      const targetEl = document.getElementById(targetId);
      closeHeaderMenu();
      targetEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".nav-dropdown")) {
      closeHeaderMenu();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeHeaderMenu();
    }
  });
}

/* ===== Animaciones al scrollear + Zoom de imagen ===== */
function initScrollAndLightbox() {
  const scrollObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          scrollObserver.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 }
  );

  function observeReveals() {
    document.querySelectorAll(".reveal-on-scroll:not(.is-visible)").forEach((el) => {
      scrollObserver.observe(el);
    });
  }

  if (productGrid) {
    const gridObserver = new MutationObserver(() => {
      productGrid.querySelectorAll(".product-card").forEach((card, idx) => {
        card.classList.add("reveal-on-scroll");
        card.style.setProperty("--stagger", `${(idx % 4) * 0.06}s`);
      });
      observeReveals();
    });
    gridObserver.observe(productGrid, { childList: true });
  }

  observeReveals();

  productGrid?.addEventListener("click", (e) => {
    const media = e.target.closest(".product-media");
    if (!media) return;
    const img = media.querySelector("img");
    if (!img) return;
    const card = media.closest(".product-card");
    const title = card?.querySelector(".product-name")?.textContent || "Prenda Vestito";
    const price = card?.querySelector(".product-price")?.textContent || "";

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
    document.addEventListener(
      "keydown",
      function onEsc(ev) {
        if (ev.key === "Escape") {
          overlay.remove();
          document.removeEventListener("keydown", onEsc);
        }
      }
    );
    document.body.appendChild(overlay);
  });
}

function initStore() {
  const hello = whatsappLink(STORE_CONFIG.whatsapp, "Hola Vestito! Quería hacer una consulta.");
  ["footerWhatsappLink", "heroWhatsappLink", "floatWhatsappLink"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.href = hello;
  });

  catalogSearch?.addEventListener("input", (e) => {
    searchTerm = e.target.value.trim().toLowerCase();
    visibleLimit = PAGE_SIZE;
    renderProducts();
  });

  loadMoreBtn?.addEventListener("click", () => {
    visibleLimit += PAGE_SIZE;
    renderProducts();
  });

  document.addEventListener("vestito:cart-updated", () => {
    productGrid?.querySelectorAll(".product-card").forEach((card) => {
      const product = allProducts.find((item) => item.id === card.dataset.id);
      if (product) updateCardActionControl(card, product);
    });
  });

  renderCategories();
  loadCatalog();
  initHeaderMenu();
  initScrollAndLightbox();
}

initStore();