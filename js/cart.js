import { STORE_CONFIG } from "./firebase-config.js";
import { formatPrice, esc, optimizeImg, whatsappLink } from "./utils.js";

const STORAGE_KEY = "vestito_cart_v1";

const openCartBtn = document.getElementById("openCartBtn");
const closeCartBtn = document.getElementById("closeCartBtn");
const cartDrawer = document.getElementById("cartDrawer");
const cartBackdrop = document.getElementById("cartBackdrop");
const cartCount = document.getElementById("cartCount");
const cartItemsEl = document.getElementById("cartItems");
const cartSubtotalEl = document.getElementById("cartSubtotal");
const checkoutForm = document.getElementById("checkoutForm");
const uberAddressField = document.getElementById("uberAddressField");
const streetAddressInput = document.getElementById("streetAddress");
const correoNotice = document.getElementById("correoNotice");
const checkoutError = document.getElementById("checkoutError");

// Un talle "real" es cualquier valor que no esté vacío ni sea el viejo "Único"
function hasTalle(t) {
  return Boolean(t) && !["único", "unico"].includes(String(t).trim().toLowerCase());
}

// Limpia bolsas guardadas con el formato anterior (talle "Único")
function normalizeItem(item) {
  const talle = hasTalle(item.talle) ? String(item.talle).trim() : "";
  return { ...item, talle, key: `${item.id}__${talle}` };
}

function loadCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(parsed) ? parsed.filter((i) => i && i.id).map(normalizeItem) : [];
  } catch {
    return [];
  }
}

let cart = loadCart();

function emitCartUpdated() {
  document.dispatchEvent(new CustomEvent("vestito:cart-updated", { detail: { items: cart } }));
}

function saveCart() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
  } catch {
    /* modo privado o almacenamiento lleno: el carrito sigue funcionando en memoria */
  }
  emitCartUpdated();
}

function showToast(text) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.textContent = text;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2200);
}

export function openCart() {
  cartDrawer.hidden = false;
  cartBackdrop.hidden = false;
  document.body.classList.add("no-scroll");
  renderCart();
  closeCartBtn.focus();
}

export function closeCart() {
  cartDrawer.hidden = true;
  cartBackdrop.hidden = true;
  document.body.classList.remove("no-scroll");
  openCartBtn?.focus();
}

// Devuelve true si se agregó la unidad, false si no (por ejemplo, sin más stock)
export function addToCart(product, talle = "") {
  const size = hasTalle(talle) ? String(talle).trim() : "";
  const key = `${product.id}__${size}`;
  const stock = Number(product.stock) || 0;
  const existing = cart.find((item) => item.key === key);

  if (existing) {
    if (stock > 0 && existing.cantidad >= stock) {
      showToast(`Solo quedan ${stock} unidades de este producto.`);
      return false;
    }
    existing.cantidad += 1;
    if (stock > 0) existing.stock = stock;
  } else {
    cart.push({
      key,
      id: product.id,
      nombre: product.nombre,
      precio: Number(product.precio) || 0,
      imagenUrl: product.imagenUrl || "",
      talle: size,
      stock,
      cantidad: 1
    });
  }

  saveCart();
  renderCart();
  openCartBtn?.classList.remove("bump");
  void openCartBtn?.offsetWidth;
  openCartBtn?.classList.add("bump");
  return true;
}

function updateQty(key, delta) {
  const item = cart.find((i) => i.key === key);
  if (!item) return;
  if (delta > 0 && item.stock && item.cantidad >= item.stock) {
    showToast(`Solo quedan ${item.stock} unidades de este producto.`);
    return;
  }
  item.cantidad += delta;
  if (item.cantidad <= 0) {
    cart = cart.filter((i) => i.key !== key);
  }
  saveCart();
  renderCart();
}

function removeItem(key) {
  cart = cart.filter((i) => i.key !== key);
  saveCart();
  renderCart();
}

function getSubtotal() {
  return cart.reduce((acc, item) => acc + item.precio * item.cantidad, 0);
}

function renderCart() {
  const totalQty = cart.reduce((acc, item) => acc + item.cantidad, 0);
  if (cartCount) {
    cartCount.textContent = String(totalQty);
    cartCount.hidden = totalQty <= 0;
  }
  cartSubtotalEl.textContent = formatPrice(getSubtotal());

  if (cart.length === 0) {
    cartItemsEl.innerHTML = `<p class="cart-empty">Tu carrito está vacío. Elegí una prenda para empezar.</p>`;
    return;
  }

  cartItemsEl.innerHTML = cart
    .map(
      (item) => `
      <div class="cart-item">
        <img src="${esc(optimizeImg(item.imagenUrl, 160))}" alt="${esc(item.nombre)}" />
        <div>
          <p class="cart-item-title">${esc(item.nombre)}</p>
          <p class="cart-item-meta">${hasTalle(item.talle) ? `Talle ${esc(item.talle)} · ` : ""}${formatPrice(item.precio)}</p>
          <div class="qty-controls">
            <button type="button" data-action="dec" data-key="${esc(item.key)}" aria-label="Restar una unidad">−</button>
            <span>${item.cantidad}</span>
            <button type="button" data-action="inc" data-key="${esc(item.key)}" aria-label="Sumar una unidad">+</button>
          </div>
        </div>
        <button type="button" class="remove-item-btn" data-action="del" data-key="${esc(item.key)}">Quitar</button>
      </div>`
    )
    .join("");
}

window.VestitoCart = {
  getItems: () => cart.map((i) => ({ ...i, qty: i.cantidad })),
  incrementItem: (id, talle = "") => updateQty(`${id}__${talle}`, 1),
  decrementItem: (id, talle = "") => updateQty(`${id}__${talle}`, -1),
  removeItemByProduct: (id, talle = "") => removeItem(`${id}__${talle}`)
};

// Un solo listener para todos los botones del carrito
cartItemsEl.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const { action, key } = btn.dataset;
  if (action === "inc") updateQty(key, 1);
  if (action === "dec") updateQty(key, -1);
  if (action === "del") removeItem(key);
});

function containsLink(text) {
  return /(https?:\/\/|www\.|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google)/i.test(text);
}

function showCheckoutError(msg) {
  checkoutError.textContent = msg;
  checkoutError.hidden = false;
}

function handleDeliveryChange() {
  const selected = checkoutForm.querySelector('input[name="entrega"]:checked')?.value;
  uberAddressField.hidden = selected !== "uber_moto";
  correoNotice.hidden = selected !== "correo_argentino";
  checkoutError.hidden = true;
}

function handleCheckout(event) {
  event.preventDefault();
  checkoutError.hidden = true;

  if (cart.length === 0) {
    return showCheckoutError("Agregá al menos un producto al carrito antes de enviar el pedido.");
  }

  const deliveryType = checkoutForm.querySelector('input[name="entrega"]:checked')?.value || "retiro";
  const streetAddress = streetAddressInput.value.trim();

  if (deliveryType === "uber_moto") {
    if (!streetAddress) return showCheckoutError("Escribí calle y altura para el envío por Uber Moto.");
    if (containsLink(streetAddress)) {
      return showCheckoutError("Escribí solo calle y altura, sin links ni ubicaciones compartidas.");
    }
  }

  const lines = cart.map(
    (item) =>
      `• ${item.cantidad}x ${item.nombre}${hasTalle(item.talle) ? ` (Talle: ${item.talle})` : ""} - ${formatPrice(item.precio * item.cantidad)}`
  );

  let entregaTexto;
  if (deliveryType === "retiro") {
    entregaTexto = `Retiro en ${STORE_CONFIG.retiro.local} (${STORE_CONFIG.retiro.direccion}), ${STORE_CONFIG.retiro.horarios}`;
  } else if (deliveryType === "uber_moto") {
    entregaTexto = `Envío por Uber Moto (${STORE_CONFIG.envios.dias}). Dirección: ${streetAddress}`;
  } else {
    entregaTexto = "Envío por Correo Argentino (a coordinar por WhatsApp)";
  }

  const message = [
    `Hola *${STORE_CONFIG.nombre}*! Quiero hacer el siguiente pedido:`,
    "",
    ...lines,
    "",
    `*Subtotal:* ${formatPrice(getSubtotal())}`,
    `*Entrega:* ${entregaTexto}`
  ].join("\n");

  window.open(whatsappLink(STORE_CONFIG.whatsapp, message), "_blank", "noopener");
}

openCartBtn?.addEventListener("click", openCart);
closeCartBtn?.addEventListener("click", closeCart);
cartBackdrop?.addEventListener("click", closeCart);
checkoutForm?.addEventListener("change", handleDeliveryChange);
checkoutForm?.addEventListener("submit", handleCheckout);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !cartDrawer.hidden) closeCart();
});

renderCart();
emitCartUpdated();