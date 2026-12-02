// Rutas posibles del logo según cómo tengas armado el proyecto (assets/, public/assets/, hosting en raíz)
const LOGO_PATHS = [
  "assets/logo-vestito.jpeg",
  "public/assets/logo-vestito.jpeg",
  "/assets/logo-vestito.jpeg",
  "../assets/logo-vestito.jpeg",
  "assets/logo-vestito.jpg",
  "assets/logo-vestito.png"
];
export const FALLBACK_IMG = LOGO_PATHS[0];

// Si una imagen no carga (logo o foto de producto), prueba las demás rutas del logo
export function installImageFallback() {
  const retry = (img) => {
    const next = Number(img.dataset.fb ?? -1) + 1;
    if (next >= LOGO_PATHS.length) return;
    img.dataset.fb = String(next);
    img.src = LOGO_PATHS[next];
  };
  document.addEventListener("error", (e) => {
    if (e.target instanceof HTMLImageElement) retry(e.target);
  }, true);
  // Imágenes que ya fallaron antes de que este script se ejecutara
  document.querySelectorAll("img").forEach((img) => {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) retry(img);
  });
}
installImageFallback();

export function formatPrice(value) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

// Evita que un nombre o descripción con HTML rompa la página (XSS)
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

// Cloudinary entrega la imagen en formato y calidad óptimos y con el ancho pedido
export function optimizeImg(url, width = 600) {
  if (!url) return FALLBACK_IMG;
  if (!url.includes("res.cloudinary.com") || !url.includes("/upload/")) return url;
  return url.replace("/upload/", `/upload/f_auto,q_auto,w_${width}/`);
}

export function whatsappLink(number, text) {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}