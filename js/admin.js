import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { auth, db, CLOUDINARY_CONFIG, CATEGORIAS } from "./firebase-config.js";
import { formatPrice, esc, optimizeImg } from "./utils.js";
import { createPhotoManager, uploadInOrder } from "./photo-manager.js";

const $ = (id) => document.getElementById(id);

const loginSection = $("loginSection");
const dashboardSection = $("dashboardSection");
const loginForm = $("loginForm");
const loginEmail = $("loginEmail");
const loginPassword = $("loginPassword");
const loginError = $("loginError");
const loginInfo = $("loginInfo");
const forgotPasswordBtn = $("forgotPasswordBtn");
const logoutBtn = $("logoutBtn");
const userBadge = $("userBadge");

const productForm = $("productForm");
const prodNombre = $("prodNombre");
const prodCategoria = $("prodCategoria");
const prodPrecio = $("prodPrecio");
const prodPrecioPreview = $("prodPrecioPreview");
const prodTalles = $("prodTalles");
const prodStock = $("prodStock");
const prodDescripcion = $("prodDescripcion");
const prodImagen = $("prodImagen");
const prodActivo = $("prodActivo");
const formStatus = $("formStatus");
const formError = $("formError");
const saveProductBtn = $("saveProductBtn");
const adminProductList = $("adminProductList");
const coverPanelMount = $("coverPanelMount");

let currentProducts = [];
let unsubscribeProducts = null;
let searchTerm = "";
let activeCategory = "all";
let activeTab = "productos";
let customCovers = {}; // { [slug]: url }

const MAX_IMAGE_MB = 8;
const MAX_PHOTOS = 5;

const LOGIN_ERRORS = {
  "auth/invalid-credential": "Correo o contraseña incorrectos.",
  "auth/user-not-found": "Ese usuario no existe. Crealo en Firebase → Authentication → Users.",
  "auth/wrong-password": "Contraseña incorrecta.",
  "auth/invalid-email": "El correo no tiene un formato válido.",
  "auth/operation-not-allowed": "Falta activar el método Correo/Contraseña en Firebase → Authentication → Sign-in method.",
  "auth/unauthorized-domain": "Este dominio no está autorizado. Agregalo en Firebase → Authentication → Settings → Authorized domains.",
  "auth/network-request-failed": "Sin conexión con Firebase. Revisá tu internet o si algún bloqueador la corta.",
  "auth/too-many-requests": "Demasiados intentos. Esperá unos minutos y probá de nuevo.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "La apiKey de firebase-config.js no es válida.",
  "auth/invalid-api-key": "La apiKey de firebase-config.js no es válida."
};

/* ===== Pestañas principales del panel ===== */
function setActiveTab(tab) {
  activeTab = tab;
  dashboardSection.querySelectorAll(".admin-tab").forEach((btn) => {
    const isCurrent = btn.dataset.tab === tab;
    btn.classList.toggle("active", isCurrent);
    btn.setAttribute("aria-selected", String(isCurrent));
  });
  dashboardSection.querySelectorAll(".admin-view").forEach((view) => {
    view.hidden = view.dataset.view !== tab;
  });
}

dashboardSection.querySelector(".admin-tabs")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-tab]");
  if (btn) setActiveTab(btn.dataset.tab);
});

/* ===== Login y recuperación de contraseña ===== */
forgotPasswordBtn?.addEventListener("click", async () => {
  loginError.hidden = true;
  if (loginInfo) loginInfo.hidden = true;

  const email = loginEmail?.value.trim();
  if (!email) {
    loginError.textContent = "Escribí primero el correo electrónico de la administradora y luego tocá ¿Olvidaste tu contraseña?";
    loginError.hidden = false;
    loginEmail?.focus();
    return;
  }

  forgotPasswordBtn.disabled = true;
  try {
    await sendPasswordResetEmail(auth, email);
    if (loginInfo) {
      loginInfo.textContent = `Te enviamos un enlace a ${email} para restablecer la contraseña. Revisá también Spam o correo no deseado.`;
      loginInfo.hidden = false;
    }
  } catch (err) {
    console.error("Error enviando restablecimiento:", err.code, err);
    loginError.textContent =
      LOGIN_ERRORS[err.code] || "No se pudo enviar el correo de recuperación. Verificá que el correo esté bien escrito.";
    loginError.hidden = false;
  } finally {
    forgotPasswordBtn.disabled = false;
  }
});

loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.hidden = true;
  if (loginInfo) loginInfo.hidden = true;
  try {
    await setPersistence(auth, browserSessionPersistence);
    await signInWithEmailAndPassword(auth, loginEmail.value.trim(), loginPassword.value);
  } catch (err) {
    console.error("Login error:", err.code, err);
    loginError.textContent = LOGIN_ERRORS[err.code] || `No se pudo ingresar (${err.code || "error desconocido"}).`;
    loginError.hidden = false;
  }
});

/* ===== Utilidades ===== */
function toast(text, isError = false) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast";
  t.style.zIndex = "95";
  if (isError) t.style.background = "var(--danger)";
  t.setAttribute("role", "status");
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

const catName = (slug) => CATEGORIAS.find((c) => c.slug === slug)?.nombre ?? slug;

function parseTalles(text) {
  return text.split(",").map((t) => t.trim()).filter(Boolean);
}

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

function validateImage(file) {
  if (file && file.size > MAX_IMAGE_MB * 1024 * 1024) {
    throw new Error(`La foto "${file.name}" pesa más de ${MAX_IMAGE_MB} MB. Elegí una más liviana.`);
  }
}

async function uploadToCloudinary(file, categorySlug) {
  const endpoint = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CONFIG.cloudName}/image/upload`;
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_CONFIG.uploadPreset);
  formData.append("folder", `${CLOUDINARY_CONFIG.baseFolder}/${categorySlug}`);

  const response = await fetch(endpoint, { method: "POST", body: formData });
  if (!response.ok) {
    throw new Error("No se pudo subir la imagen. Revisá el nombre de la nube y el upload preset de Cloudinary.");
  }
  const data = await response.json();
  return data.secure_url;
}

function categoryOptions(selected) {
  return CATEGORIAS.map(
    (cat) => `<option value="${esc(cat.slug)}" ${cat.slug === selected ? "selected" : ""}>${esc(cat.nombre)}</option>`
  ).join("");
}

function updatePricePreview(inputEl, previewEl) {
  if (!inputEl || !previewEl) return;
  const amount = Math.max(0, Number(inputEl.value) || 0);
  previewEl.textContent = `Se verá como: ${formatPrice(amount)}`;
}

/* ===== Formulario para agregar producto ===== */
const newPhotosMount = document.createElement("div");
prodImagen.after(newPhotosMount);
const newPhotos = createPhotoManager(newPhotosMount, { max: MAX_PHOTOS });

// Cada vez que elige fotos se suman a la lista (se pueden elegir varias veces)
prodImagen.addEventListener("change", () => {
  const { skipped } = newPhotos.addFiles(prodImagen.files);
  prodImagen.value = "";
  if (skipped) toast(`Máximo ${MAX_PHOTOS} fotos por producto.`, true);
});

prodPrecio?.addEventListener("input", () => updatePricePreview(prodPrecio, prodPrecioPreview));

function populateCategories() {
  prodCategoria.innerHTML = categoryOptions(CATEGORIAS[0].slug);
}

function resetForm() {
  productForm.reset();
  prodTalles.value = "";
  prodStock.value = "5";
  prodActivo.checked = true;
  newPhotos.clear();
  updatePricePreview(prodPrecio, prodPrecioPreview);
  formError.hidden = true;
}

productForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  formError.hidden = true;
  formStatus.hidden = false;
  formStatus.textContent = "Guardando producto...";
  saveProductBtn.disabled = true;

  try {
    const photos = newPhotos.getItems();
    if (!photos.length) throw new Error("Elegí al menos una foto para el producto nuevo.");
    photos.forEach((p) => validateImage(p.file));

    const uploadedUrls = await uploadInOrder(
      photos,
      (file) => uploadToCloudinary(file, prodCategoria.value),
      (i, total) => {
        formStatus.textContent = `Subiendo foto ${i} de ${total}...`;
      }
    );

    await addDoc(collection(db, "productos"), {
      nombre: prodNombre.value.trim(),
      categoria: prodCategoria.value,
      precio: Math.max(0, Number(prodPrecio.value) || 0),
      talles: parseTalles(prodTalles.value),
      stock: Math.max(0, Math.floor(Number(prodStock.value) || 0)),
      descripcion: prodDescripcion.value.trim(),
      imagenUrl: uploadedUrls[0],
      imagenesUrl: uploadedUrls,
      activo: prodActivo.checked,
      creadoEn: serverTimestamp(),
      actualizadoEn: serverTimestamp()
    });

    resetForm();
    formStatus.hidden = true;
    toast("Producto publicado en la tienda ✓");
    setActiveTab("productos");
  } catch (err) {
    console.error("Error guardando producto:", err);
    formStatus.hidden = true;
    formError.textContent = err.message || "No se pudo guardar el producto.";
    formError.hidden = false;
  } finally {
    saveProductBtn.disabled = false;
  }
});

/* ===== Portadas de las colecciones ===== */
const coverPanel = document.createElement("div");
coverPanel.className = "panel-card cover-panel";
coverPanel.innerHTML = `
  <h2>Portadas de las colecciones</h2>
  <div class="cover-body">
    <p class="field-hint">Elegí una foto de tus productos o subí una desde tu dispositivo para usarla únicamente como portada de la colección. Si no elegís ninguna, se usa la del primer producto.</p>
    <div id="coverList" class="cover-list"></div>
  </div>`;
coverPanelMount?.appendChild(coverPanel);
const coverList = coverPanel.querySelector("#coverList");

async function loadCustomCovers() {
  const next = {};
  await Promise.all(
    CATEGORIAS.map(async (cat) => {
      try {
        const snap = await getDoc(doc(db, "portadas_colecciones", cat.slug));
        if (snap.exists() && snap.data()?.imagenUrl) {
          next[cat.slug] = snap.data().imagenUrl;
        }
      } catch { /* ignorar */ }
    })
  );
  customCovers = next;
  renderCoverPanel();
}

function renderCoverPanel() {
  const groups = CATEGORIAS.map((cat) => {
    const items = currentProducts.filter((p) => p.categoria === cat.slug && getProductImages(p).length > 0);
    const customUrl = customCovers[cat.slug] || "";
    const chosen = customUrl ? null : items.find((p) => p.portada === true);
    const auto = customUrl || chosen ? null : items.find((p) => p.activo !== false);
    const selectedId = chosen?.id ?? auto?.id;

    if (!items.length && !customUrl) {
      return `
        <div class="cover-group">
          <div class="cover-group-head">
            <h4>${esc(cat.nombre)}</h4>
            <span class="admin-section-count">Sin foto aún</span>
            <label class="btn-secondary" style="cursor:pointer;">
              Subir portada
              <input type="file" accept="image/*" hidden data-cover-upload="${esc(cat.slug)}" />
            </label>
          </div>
        </div>`;
    }

    const statusLabel = customUrl
      ? "Portada subida exclusiva"
      : chosen
        ? "Portada elegida"
        : "Automática (primer producto)";

    return `
      <div class="cover-group">
        <div class="cover-group-head">
          <h4>${esc(cat.nombre)}</h4>
          <span class="admin-section-count">${statusLabel}</span>
          <label class="btn-secondary" style="cursor:pointer;">
            Subir portada
            <input type="file" accept="image/*" hidden data-cover-upload="${esc(cat.slug)}" />
          </label>
          ${customUrl ? `<button type="button" class="btn-secondary" data-cover-clear-custom="${esc(cat.slug)}">Quitar foto subida</button>` : ""}
          ${!customUrl && chosen ? `<button type="button" class="btn-secondary" data-cover-reset="${esc(cat.slug)}">Volver a automática</button>` : ""}
        </div>
        <div class="cover-thumbs">
          ${
            customUrl
              ? `<button type="button" class="cover-thumb selected" title="Portada exclusiva de ${esc(cat.nombre)}" aria-label="Portada exclusiva de ${esc(cat.nombre)}">
                   <img src="${esc(optimizeImg(customUrl, 160))}" alt="" />
                   <span class="cover-check" aria-hidden="true">✓</span>
                 </button>`
              : ""
          }
          ${items
            .map(
              (p) => `
            <button type="button" class="cover-thumb ${!customUrl && p.id === selectedId ? "selected" : ""} ${p.activo === false ? "is-hidden" : ""}" data-cover="${esc(p.id)}" title="${esc(p.nombre)}${p.activo === false ? " (oculto)" : ""}" aria-label="Usar la foto de ${esc(p.nombre)} como portada">
              <img src="${esc(optimizeImg(getProductImages(p)[0], 160))}" alt="" />
              <span class="cover-check" aria-hidden="true">✓</span>
            </button>`
            )
            .join("")}
        </div>
      </div>`;
  }).join("");

  coverList.innerHTML = groups || `<p class="status-message">Cuando cargues productos, vas a poder elegir las portadas acá.</p>`;
}

coverPanel.addEventListener("change", async (e) => {
  const input = e.target.closest("[data-cover-upload]");
  if (!input) return;
  const slug = input.dataset.coverUpload;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  try {
    validateImage(file);
    toast("Subiendo portada...");
    const url = await uploadToCloudinary(file, `portadas/${slug}`);
    await setDoc(
      doc(db, "portadas_colecciones", slug),
      { imagenUrl: url, actualizadoEn: serverTimestamp() },
      { merge: true }
    );
    customCovers[slug] = url;
    sessionStorage.removeItem("vestito_catalog_v4");
    renderCoverPanel();
    toast("Portada de colección guardada ✓");
  } catch (err) {
    console.error("Error subiendo portada de colección:", err);
    toast(err.message || "No se pudo subir la portada.", true);
  }
});

coverPanel.addEventListener("click", async (e) => {
  const clearCustom = e.target.closest("[data-cover-clear-custom]");
  const thumb = e.target.closest("[data-cover]");
  const reset = e.target.closest("[data-cover-reset]");

  try {
    if (clearCustom) {
      const slug = clearCustom.dataset.coverClearCustom;
      await setDoc(
        doc(db, "portadas_colecciones", slug),
        { imagenUrl: "", actualizadoEn: serverTimestamp() },
        { merge: true }
      );
      delete customCovers[slug];
      sessionStorage.removeItem("vestito_catalog_v4");
      renderCoverPanel();
      toast("Portada exclusiva quitada ✓");
      return;
    }

    if (thumb) {
      const prod = currentProducts.find((p) => p.id === thumb.dataset.cover);
      if (!prod) return;
      if (customCovers[prod.categoria]) {
        await setDoc(
          doc(db, "portadas_colecciones", prod.categoria),
          { imagenUrl: "", actualizadoEn: serverTimestamp() },
          { merge: true }
        );
        delete customCovers[prod.categoria];
      }
      const batch = writeBatch(db);
      currentProducts
        .filter((p) => p.categoria === prod.categoria && p.portada === true && p.id !== prod.id)
        .forEach((p) => batch.update(doc(db, "productos", p.id), { portada: false }));
      batch.update(doc(db, "productos", prod.id), { portada: true });
      await batch.commit();
      sessionStorage.removeItem("vestito_catalog_v4");
      toast("Portada actualizada ✓");
    }

    if (reset) {
      const batch = writeBatch(db);
      currentProducts
        .filter((p) => p.categoria === reset.dataset.coverReset && p.portada === true)
        .forEach((p) => batch.update(doc(db, "productos", p.id), { portada: false }));
      await batch.commit();
      sessionStorage.removeItem("vestito_catalog_v4");
      toast("La portada vuelve a ser automática ✓");
    }
  } catch (err) {
    console.error("Error cambiando portada:", err);
    toast("No se pudo cambiar la portada. Revisá tu sesión.", true);
  }
});

/* ===== Buscador y carpetitas de categorías ===== */
const toolbar = document.createElement("div");
toolbar.className = "admin-toolbar";
toolbar.innerHTML = `
  <input type="search" id="adminSearch" class="admin-search" placeholder="Buscar producto por nombre..." aria-label="Buscar producto" />
  <div id="adminFolderTabs" class="admin-folder-tabs" role="tablist" aria-label="Carpetas por categoría"></div>`;
adminProductList.before(toolbar);

const adminSearch = toolbar.querySelector("#adminSearch");
const adminFolderTabs = toolbar.querySelector("#adminFolderTabs");

adminSearch.addEventListener("input", () => {
  searchTerm = adminSearch.value.trim().toLowerCase();
  renderAdminList();
});

adminFolderTabs.addEventListener("click", (e) => {
  const folder = e.target.closest("[data-cat]");
  if (!folder) return;
  activeCategory = folder.dataset.cat;
  renderAdminList();
});

function renderFolderTabs() {
  const items = [{ slug: "all", nombre: "Todas" }, ...CATEGORIAS];
  adminFolderTabs.innerHTML = items
    .map((cat) => {
      const count =
        cat.slug === "all"
          ? currentProducts.length
          : currentProducts.filter((p) => p.categoria === cat.slug).length;
      const isSelected = activeCategory === cat.slug;
      return `<button type="button" role="tab" aria-selected="${isSelected}" class="admin-folder-tab ${isSelected ? "active" : ""}" data-cat="${esc(cat.slug)}">${esc(cat.nombre)} (${count})</button>`;
    })
    .join("");
}

/* ===== Lista de productos ===== */
function rowHtml(p) {
  const stock = Number(p.stock) || 0;
  const oculto = p.activo === false;
  const imgs = getProductImages(p);
  const badges = [
    p.portada && !customCovers[p.categoria] ? `<span class="admin-badge cover-badge">Portada</span>` : "",
    imgs.length > 1 ? `<span class="admin-badge">${imgs.length} fotos</span>` : "",
    stock <= 0 ? `<span class="admin-badge sold">Sin stock</span>` : "",
    oculto ? `<span class="admin-badge hidden-badge">Oculto</span>` : ""
  ].join("");

  return `
    <div class="admin-row ${oculto ? "is-hidden" : ""}">
      <img src="${esc(optimizeImg(imgs[0] || "", 160))}" alt="${esc(p.nombre)}" data-edit="${esc(p.id)}" class="clickable" />
      <div>
        <p class="admin-row-title clickable" data-edit="${esc(p.id)}">${esc(p.nombre)} ${badges}</p>
        <p class="admin-row-meta">${formatPrice(p.precio)}</p>
        <div class="stock-stepper">
          <button type="button" data-stock="-1" data-id="${esc(p.id)}" aria-label="Restar stock">−</button>
          <span>Stock: ${stock}</span>
          <button type="button" data-stock="1" data-id="${esc(p.id)}" aria-label="Sumar stock">+</button>
        </div>
      </div>
      <div class="row-actions">
        <button type="button" class="btn-secondary" data-edit="${esc(p.id)}">Editar</button>
        <button type="button" class="btn-secondary" data-toggle="${esc(p.id)}">${oculto ? "Mostrar" : "Ocultar"}</button>
      </div>
    </div>`;
}

function renderAdminList() {
  renderFolderTabs();
  renderCoverPanel();

  if (currentProducts.length === 0) {
    adminProductList.innerHTML = `<p class="status-message">Todavía no cargaste productos. Usá la pestaña "+ Agregar producto".</p>`;
    return;
  }

  const matches = currentProducts.filter((p) => {
    if (activeCategory !== "all" && p.categoria !== activeCategory) return false;
    if (searchTerm) {
      const text = `${p.nombre || ""} ${p.descripcion || ""}`.toLowerCase();
      if (!text.includes(searchTerm)) return false;
    }
    return true;
  });

  if (matches.length === 0) {
    adminProductList.innerHTML = `<p class="status-message">No hay productos que coincidan con la búsqueda o carpeta.</p>`;
    return;
  }

  const known = CATEGORIAS.map((c) => c.slug);
  const extra = [...new Set(matches.map((p) => p.categoria).filter((s) => !known.includes(s)))];
  const order = activeCategory === "all" ? [...known, ...extra] : [activeCategory];

  adminProductList.innerHTML = order
    .map((slug) => {
      const items = matches.filter((p) => p.categoria === slug);
      if (items.length === 0) return "";
      return `
        <section class="admin-section-group">
          <h3 class="admin-section-title">
            <span>${esc(catName(slug))}</span>
            <span class="admin-section-count">${items.length} ${items.length === 1 ? "producto" : "productos"}</span>
          </h3>
          ${items.map(rowHtml).join("")}
        </section>`;
    })
    .join("");
}

adminProductList.addEventListener("click", async (e) => {
  const editBtn = e.target.closest("[data-edit]");
  const toggleBtn = e.target.closest("[data-toggle]");
  const stockBtn = e.target.closest("[data-stock]");

  if (editBtn) {
    const prod = currentProducts.find((p) => p.id === editBtn.dataset.edit);
    if (prod) openEditModal(prod);
    return;
  }

  if (stockBtn) {
    const prod = currentProducts.find((p) => p.id === stockBtn.dataset.id);
    if (!prod) return;
    const next = Math.max(0, (Number(prod.stock) || 0) + Number(stockBtn.dataset.stock));
    try {
      await updateDoc(doc(db, "productos", prod.id), { stock: next, actualizadoEn: serverTimestamp() });
    } catch (err) {
      console.error("Error actualizando stock:", err);
      toast("No se pudo actualizar el stock.", true);
    }
    return;
  }

  if (toggleBtn) {
    const prod = currentProducts.find((p) => p.id === toggleBtn.dataset.toggle);
    if (!prod) return;
    const nowVisible = prod.activo === false;
    try {
      await updateDoc(doc(db, "productos", prod.id), { activo: nowVisible, actualizadoEn: serverTimestamp() });
      toast(nowVisible ? "Producto visible en la tienda ✓" : "Producto oculto de la tienda ✓");
    } catch (err) {
      console.error("Error cambiando visibilidad:", err);
      toast("No se pudo cambiar la visibilidad.", true);
    }
  }
});

/* ===== Ventana de edición (incluye borrar producto y fotos ordenables) ===== */
let activeModal = null;
let modalEscHandler = null;
let editPhotos = null;

function closeEditModal() {
  if (!activeModal) return;
  activeModal.remove();
  activeModal = null;
  editPhotos?.destroy();
  editPhotos = null;
  document.body.classList.remove("no-scroll");
  document.removeEventListener("keydown", modalEscHandler);
}

function openEditModal(product) {
  closeEditModal();

  const sizesText = Array.isArray(product.talles)
    ? product.talles.filter((t) => !["único", "unico"].includes(String(t).toLowerCase())).join(", ")
    : "";
  const initialPrice = Number(product.precio) || 0;

  const backdrop = document.createElement("div");
  backdrop.className = "edit-modal-backdrop";
  backdrop.innerHTML = `
    <div class="edit-modal-card" role="dialog" aria-modal="true" aria-label="Editar producto">
      <div class="edit-modal-header">
        <h3>Editar producto</h3>
        <button type="button" class="icon-btn" data-close aria-label="Cerrar">Cerrar</button>
      </div>

      <form id="editForm" class="login-form">
        <div class="field-group">
          <label>Fotos del producto</label>
          <div id="edPhotoManager"></div>
        </div>
        <div class="field-group">
          <label for="edImagen">Agregar más fotos (opcional)</label>
          <input type="file" id="edImagen" accept="image/*" multiple />
        </div>
        <div class="field-group">
          <label for="edNombre">Nombre</label>
          <input type="text" id="edNombre" required value="${esc(product.nombre || "")}" />
        </div>
        <div class="field-group">
          <label for="edCategoria">Categoría</label>
          <select id="edCategoria" required>${categoryOptions(product.categoria)}</select>
        </div>
        <div class="field-group">
          <label for="edPrecio">Precio (ARS)</label>
          <input type="number" id="edPrecio" min="0" step="any" required value="${initialPrice}" />
          <small id="edPrecioPreview" class="price-preview">Se verá como: ${formatPrice(initialPrice)}</small>
        </div>
        <div class="field-group">
          <label for="edTalles">Talles (separados por coma, opcional)</label>
          <input type="text" id="edTalles" placeholder="Ej: S, M, L (vacío si no aplica)" value="${esc(sizesText)}" />
        </div>
        <div class="field-group">
          <label for="edStock">Stock disponible</label>
          <input type="number" id="edStock" min="0" step="1" required value="${Number(product.stock) || 0}" />
        </div>
        <div class="field-group">
          <label for="edDescripcion">Descripción breve (opcional)</label>
          <textarea id="edDescripcion" rows="2">${esc(product.descripcion || "")}</textarea>
        </div>
        <label class="radio-option">
          <input type="checkbox" id="edActivo" ${product.activo !== false ? "checked" : ""} />
          <span>Visible en la tienda</span>
        </label>

        <p id="edError" class="form-error" role="alert" hidden></p>

        <div class="form-actions">
          <button type="submit" id="edSaveBtn" class="primary-btn">Guardar cambios</button>
          <button type="button" class="btn-secondary" data-close>Cancelar</button>
        </div>

        <div class="modal-delete-wrap">
          <button type="button" id="edDeleteBtn" class="btn-danger">Borrar producto</button>
        </div>
      </form>
    </div>`;

  const q = (sel) => backdrop.querySelector(sel);

  editPhotos = createPhotoManager(q("#edPhotoManager"), { max: MAX_PHOTOS });
  editPhotos.setUrls(getProductImages(product));

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-close]")) closeEditModal();
  });

  q("#edPrecio").addEventListener("input", () => updatePricePreview(q("#edPrecio"), q("#edPrecioPreview")));

  q("#edImagen").addEventListener("change", (ev) => {
    const { skipped } = editPhotos.addFiles(ev.target.files);
    ev.target.value = "";
    if (skipped) toast(`Máximo ${MAX_PHOTOS} fotos por producto.`, true);
  });

  q("#edDeleteBtn").addEventListener("click", async () => {
    if (!confirm(`¿Borrar "${product.nombre}" de la tienda? Esta acción no se puede deshacer.`)) return;
    const delBtn = q("#edDeleteBtn");
    const errorEl = q("#edError");
    errorEl.hidden = true;
    delBtn.disabled = true;
    delBtn.textContent = "Borrando...";
    try {
      await deleteDoc(doc(db, "productos", product.id));
      closeEditModal();
      toast("Producto borrado ✓");
    } catch (err) {
      console.error("Error al borrar:", err);
      errorEl.textContent = "No se pudo borrar. Revisá tu sesión y las reglas de Firestore.";
      errorEl.hidden = false;
      delBtn.disabled = false;
      delBtn.textContent = "Borrar producto";
    }
  });

  q("#editForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const errorEl = q("#edError");
    const saveBtn = q("#edSaveBtn");
    errorEl.hidden = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Guardando...";

    try {
      const photos = editPhotos.getItems();
      if (!photos.length) throw new Error("El producto necesita al menos una foto.");
      photos.forEach((p) => validateImage(p.file));

      const categoria = q("#edCategoria").value;
      const finalImages = await uploadInOrder(
        photos,
        (file) => uploadToCloudinary(file, categoria),
        (i, total) => {
          saveBtn.textContent = `Subiendo foto ${i} de ${total}...`;
        }
      );

      await updateDoc(doc(db, "productos", product.id), {
        nombre: q("#edNombre").value.trim(),
        categoria,
        precio: Math.max(0, Number(q("#edPrecio").value) || 0),
        talles: parseTalles(q("#edTalles").value),
        stock: Math.max(0, Math.floor(Number(q("#edStock").value) || 0)),
        descripcion: q("#edDescripcion").value.trim(),
        imagenUrl: finalImages[0],
        imagenesUrl: finalImages,
        activo: q("#edActivo").checked,
        portada: categoria === product.categoria ? product.portada === true : false,
        actualizadoEn: serverTimestamp()
      });

      closeEditModal();
      toast("Producto actualizado ✓");
    } catch (err) {
      console.error("Error actualizando producto:", err);
      errorEl.textContent = err.message || "No se pudo guardar el producto.";
      errorEl.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = "Guardar cambios";
    }
  });

  modalEscHandler = (ev) => {
    if (ev.key === "Escape") closeEditModal();
  };
  document.addEventListener("keydown", modalEscHandler);

  document.body.classList.add("no-scroll");
  document.body.appendChild(backdrop);
  activeModal = backdrop;
  q("#edNombre").focus();
}

/* ===== Sesión y datos ===== */
function subscribeToProducts() {
  unsubscribeProducts?.();
  const q = query(collection(db, "productos"), orderBy("creadoEn", "desc"));
  unsubscribeProducts = onSnapshot(
    q,
    (snapshot) => {
      currentProducts = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAdminList();
    },
    (err) => {
      console.error("Error leyendo productos:", err);
      adminProductList.innerHTML = `<p class="status-message">No se pudieron cargar los productos.</p>`;
    }
  );
}

logoutBtn?.addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  if (user) {
    loginSection.hidden = true;
    dashboardSection.hidden = false;
    logoutBtn.hidden = false;
    userBadge.textContent = `Sesión: ${user.email}`;
    populateCategories();
    updatePricePreview(prodPrecio, prodPrecioPreview);
    setActiveTab(activeTab);
    loadCustomCovers();
    subscribeToProducts();
  } else {
    closeEditModal();
    loginSection.hidden = false;
    dashboardSection.hidden = true;
    logoutBtn.hidden = true;
    unsubscribeProducts?.();
    unsubscribeProducts = null;
  }
});