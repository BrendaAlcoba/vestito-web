import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { auth, db, CLOUDINARY_CONFIG, CATEGORIAS } from "./firebase-config.js";
import { formatPrice, esc, optimizeImg } from "./utils.js";

const $ = (id) => document.getElementById(id);

const loginSection = $("loginSection");
const dashboardSection = $("dashboardSection");
const loginForm = $("loginForm");
const loginEmail = $("loginEmail");
const loginPassword = $("loginPassword");
const loginError = $("loginError");
const logoutBtn = $("logoutBtn");
const userBadge = $("userBadge");

const productForm = $("productForm");
const formTitle = $("formTitle");
const editingId = $("editingId");
const existingImageUrl = $("existingImageUrl");
const prodNombre = $("prodNombre");
const prodCategoria = $("prodCategoria");
const prodPrecio = $("prodPrecio");
const prodTalles = $("prodTalles");
const prodStock = $("prodStock");
const prodDescripcion = $("prodDescripcion");
const prodImagen = $("prodImagen");
const prodActivo = $("prodActivo");
const formStatus = $("formStatus");
const formError = $("formError");
const saveProductBtn = $("saveProductBtn");
const cancelEditBtn = $("cancelEditBtn");
const adminProductList = $("adminProductList");

let currentProducts = [];
let unsubscribeProducts = null;

const MAX_IMAGE_MB = 8;

const LOGIN_ERRORS = {
  "auth/invalid-credential": "Correo o contraseña incorrectos, o ese usuario todavía no existe en Firebase Authentication.",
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

function populateCategories() {
  prodCategoria.innerHTML = CATEGORIAS.map(
    (cat) => `<option value="${esc(cat.slug)}">${esc(cat.nombre)}</option>`
  ).join("");
}

function resetForm() {
  productForm.reset();
  editingId.value = "";
  existingImageUrl.value = "";
  prodTalles.value = "S, M, L";
  prodStock.value = "5";
  prodActivo.checked = true;
  formTitle.textContent = "Nuevo producto";
  saveProductBtn.textContent = "Guardar producto";
  cancelEditBtn.hidden = true;
  formError.hidden = true;
}

function startEditProduct(product) {
  editingId.value = product.id;
  existingImageUrl.value = product.imagenUrl || "";
  prodNombre.value = product.nombre || "";
  prodCategoria.value = product.categoria || CATEGORIAS[0].slug;
  prodPrecio.value = product.precio ?? 0;
  prodTalles.value = Array.isArray(product.talles) ? product.talles.join(", ") : "Único";
  prodStock.value = product.stock ?? 0;
  prodDescripcion.value = product.descripcion || "";
  prodImagen.value = "";
  prodActivo.checked = product.activo !== false;

  formTitle.textContent = "Editar producto";
  saveProductBtn.textContent = "Actualizar producto";
  cancelEditBtn.hidden = false;
  formError.hidden = true;
  formStatus.hidden = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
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

function renderAdminList() {
  if (currentProducts.length === 0) {
    adminProductList.innerHTML = `<p class="status-message">Todavía no cargaste productos. Empezá con el formulario.</p>`;
    return;
  }

  const catName = (slug) => CATEGORIAS.find((c) => c.slug === slug)?.nombre ?? slug;

  adminProductList.innerHTML = currentProducts
    .map(
      (p) => `
      <div class="admin-row">
        <img src="${esc(optimizeImg(p.imagenUrl, 160))}" alt="${esc(p.nombre)}" />
        <div>
          <p class="admin-row-title">${esc(p.nombre)}</p>
          <p class="admin-row-meta">
            ${esc(catName(p.categoria))} · ${formatPrice(p.precio)} · Stock: ${Number(p.stock) || 0} · ${p.activo === false ? "Oculto" : "Visible"}
          </p>
        </div>
        <div class="row-actions">
          <button type="button" class="btn-secondary" data-edit="${esc(p.id)}">Editar</button>
          <button type="button" class="btn-danger" data-del="${esc(p.id)}">Borrar</button>
        </div>
      </div>`
    )
    .join("");
}

// Un solo listener para editar y borrar (no se vuelve a registrar en cada render)
adminProductList.addEventListener("click", async (e) => {
  const editBtn = e.target.closest("[data-edit]");
  const delBtn = e.target.closest("[data-del]");

  if (editBtn) {
    const prod = currentProducts.find((p) => p.id === editBtn.dataset.edit);
    if (prod) startEditProduct(prod);
  }

  if (delBtn) {
    const prod = currentProducts.find((p) => p.id === delBtn.dataset.del);
    if (!prod || !confirm(`¿Borrar "${prod.nombre}" de la tienda?`)) return;
    try {
      await deleteDoc(doc(db, "productos", prod.id));
    } catch (err) {
      console.error("Error al borrar:", err);
      alert("No se pudo borrar el producto. Revisá tu sesión y las reglas de Firestore.");
    }
  }
});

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

loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.hidden = true;
  try {
    await signInWithEmailAndPassword(auth, loginEmail.value.trim(), loginPassword.value);
  } catch (err) {
    console.error("Login error:", err.code, err);
    loginError.textContent = LOGIN_ERRORS[err.code] || `No se pudo ingresar (${err.code || "error desconocido"}).`;
    loginError.hidden = false;
  }
});

logoutBtn?.addEventListener("click", () => signOut(auth));
cancelEditBtn?.addEventListener("click", resetForm);

productForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  formError.hidden = true;
  formStatus.hidden = false;
  formStatus.textContent = "Guardando producto...";
  saveProductBtn.disabled = true;

  try {
    const file = prodImagen.files?.[0];
    let imageUrl = existingImageUrl.value;

    if (!editingId.value && !file) throw new Error("Elegí una foto para el producto nuevo.");
    if (file && file.size > MAX_IMAGE_MB * 1024 * 1024) {
      throw new Error(`La foto pesa más de ${MAX_IMAGE_MB} MB. Elegí una más liviana.`);
    }

    if (file) {
      formStatus.textContent = "Subiendo foto...";
      imageUrl = await uploadToCloudinary(file, prodCategoria.value);
    }

    const talles = prodTalles.value.split(",").map((t) => t.trim()).filter(Boolean);

    const payload = {
      nombre: prodNombre.value.trim(),
      categoria: prodCategoria.value,
      precio: Math.max(0, Number(prodPrecio.value) || 0),
      talles: talles.length ? talles : ["Único"],
      stock: Math.max(0, Math.floor(Number(prodStock.value) || 0)),
      descripcion: prodDescripcion.value.trim(),
      imagenUrl: imageUrl,
      activo: prodActivo.checked,
      actualizadoEn: serverTimestamp()
    };

    if (editingId.value) {
      await updateDoc(doc(db, "productos", editingId.value), payload);
      resetForm();
      formStatus.hidden = false;
      formStatus.textContent = "Producto actualizado.";
    } else {
      payload.creadoEn = serverTimestamp();
      await addDoc(collection(db, "productos"), payload);
      resetForm();
      formStatus.hidden = false;
      formStatus.textContent = "Producto publicado en la tienda.";
    }
  } catch (err) {
    console.error("Error guardando producto:", err);
    formStatus.hidden = true;
    formError.textContent = err.message || "No se pudo guardar el producto.";
    formError.hidden = false;
  } finally {
    saveProductBtn.disabled = false;
  }
});

onAuthStateChanged(auth, (user) => {
  if (user) {
    loginSection.hidden = true;
    dashboardSection.hidden = false;
    logoutBtn.hidden = false;
    userBadge.textContent = `Sesión: ${user.email}`;
    populateCategories();
    subscribeToProducts();
  } else {
    loginSection.hidden = false;
    dashboardSection.hidden = true;
    logoutBtn.hidden = true;
    unsubscribeProducts?.();
    unsubscribeProducts = null;
  }
});