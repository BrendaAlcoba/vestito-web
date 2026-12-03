import { collection, doc, getDoc, getDocs, query, orderBy } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db, STORE_CONFIG, CATEGORIAS } from "./firebase-config.js";
import { whatsappLink } from "./utils.js";

/* ===== Talles reales: ignora vacíos y el viejo "Único" ===== */
export function getRealSizes(p) {
  return (Array.isArray(p.talles) ? p.talles : [])
    .map((t) => String(t).trim())
    .filter((t) => t && !["único", "unico"].includes(t.toLowerCase()));
}

let customCollectionCovers = {};

/* ===== Foto de portada de una colección =====
   0) foto exclusiva subida para la colección en portadas_colecciones
   1) la que eligió el admin (portada: true), aunque el producto esté oculto
   2) si no eligió, el primer producto visible con foto */
export function pickCover(products, slug) {
  const customUrl = customCollectionCovers[slug];
  if (customUrl) {
    return { imagenUrl: customUrl, isCustomCover: true };
  }
  const inCategory = products.filter((p) => p.categoria === slug && p.imagenUrl);
  return (
    inCategory.find((p) => p.portada === true) ||
    inCategory.find((p) => p.activo !== false) ||
    null
  );
}

/* ===== Productos + portadas exclusivas (con caché corta para que los cambios del admin se vean rápido) ===== */
const CACHE_KEY = "vestito_catalog_v4";
const CACHE_TTL_MS = 60 * 1000;

function readCache() {
  try {
    const c = JSON.parse(sessionStorage.getItem(CACHE_KEY));
    return c && Array.isArray(c.items) ? c : null;
  } catch {
    return null;
  }
}

function writeCache(items, covers) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items, covers }));
  } catch { /* sin caché, no pasa nada */ }
}

async function fetchCollectionCovers() {
  const covers = {};
  await Promise.all(
    CATEGORIAS.map(async (cat) => {
      try {
        const snap = await getDoc(doc(db, "portadas_colecciones", cat.slug));
        if (snap.exists() && snap.data()?.imagenUrl) {
          covers[cat.slug] = snap.data().imagenUrl;
        }
      } catch { /* ignorar */ }
    })
  );
  return covers;
}

export async function loadProducts(onData, onError) {
  const cached = readCache();
  if (cached) {
    if (cached.covers) customCollectionCovers = cached.covers;
    onData(cached.items);
    if (Date.now() - cached.at < CACHE_TTL_MS) return;
  }
  try {
    const [snap, covers] = await Promise.all([
      getDocs(query(collection(db, "productos"), orderBy("creadoEn", "desc"))),
      fetchCollectionCovers()
    ]);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
      creadoEn: undefined,
      actualizadoEn: undefined
    }));
    customCollectionCovers = covers;
    writeCache(items, covers);
    onData(items);
  } catch (error) {
    console.error("Error cargando productos:", error);
    if (!cached) onError?.(error);
  }
}

/* ===== Animaciones al scrollear ===== */
let scrollObserver = null;

export function observeReveals() {
  if (!scrollObserver) {
    scrollObserver = new IntersectionObserver(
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
  }
  document.querySelectorAll(".reveal-on-scroll:not(.is-visible)").forEach((el) => {
    scrollObserver.observe(el);
  });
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

  // Cualquier link del menú lo cierra (si cambia de página, la navegación sigue normal)
  headerNavMenu.addEventListener("click", (e) => {
    if (e.target.closest("a")) closeHeaderMenu();
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".nav-dropdown")) closeHeaderMenu();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeHeaderMenu();
  });
}

/* ===== Lo común a todas las páginas ===== */
export function initShell() {
  const hello = whatsappLink(STORE_CONFIG.whatsapp, "Hola Vestito! Quería hacer una consulta.");
  ["footerWhatsappLink", "heroWhatsappLink", "floatWhatsappLink"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.href = hello;
  });
  initHeaderMenu();
  observeReveals();
}