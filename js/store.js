import { CATEGORIAS } from "./firebase-config.js";
import { esc, optimizeImg } from "./utils.js";
import { initShell, loadProducts, pickCover, observeReveals } from "./common.js";

const collectionsSection = document.getElementById("colecciones");
const collectionsTrack = document.getElementById("collectionsTrack");
const collPrev = document.getElementById("collPrev");
const collNext = document.getElementById("collNext");

let autoSlideTimer = null;
let resumeTimer = null;

function getCards() {
  return collectionsTrack ? [...collectionsTrack.querySelectorAll(".collection-card")] : [];
}

function updateFocusedCard() {
  const cards = getCards();
  if (!cards.length || !collectionsTrack) return;

  const trackLeft = collectionsTrack.getBoundingClientRect().left;
  let closest = cards[0];
  let minDist = Infinity;

  cards.forEach((card) => {
    const dist = Math.abs(card.getBoundingClientRect().left - trackLeft);
    if (dist < minDist) {
      minDist = dist;
      closest = card;
    }
  });

  cards.forEach((card) => card.classList.toggle("is-focus", card === closest));
}

function updateCollectionArrows() {
  if (!collectionsTrack) return;
  const max = collectionsTrack.scrollWidth - collectionsTrack.clientWidth - 4;
  if (collPrev) collPrev.disabled = collectionsTrack.scrollLeft <= 4;
  if (collNext) collNext.disabled = collectionsTrack.scrollLeft >= max;
  updateFocusedCard();
}

function stopAutoSlide() {
  clearInterval(autoSlideTimer);
  autoSlideTimer = null;
}

function scheduleAutoSlide(delay = 3800) {
  stopAutoSlide();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  autoSlideTimer = setInterval(() => {
    if (!collectionsTrack || document.hidden) return;
    const cards = getCards();
    if (cards.length <= 1) return;

    const maxScroll = collectionsTrack.scrollWidth - collectionsTrack.clientWidth - 6;
    if (collectionsTrack.scrollLeft >= maxScroll) {
      collectionsTrack.scrollTo({ left: 0, behavior: "smooth" });
    } else {
      const cardWidth = cards[0].offsetWidth + 16; // ancho tarjeta + gap
      collectionsTrack.scrollBy({ left: cardWidth, behavior: "smooth" });
    }
  }, delay);
}

function pauseAndResumeLater() {
  stopAutoSlide();
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => scheduleAutoSlide(), 5000);
}

function renderCollections(products) {
  if (!collectionsTrack || !collectionsSection) return;
  const visible = products.filter((p) => p.activo !== false);

  const cards = CATEGORIAS.map((cat) => {
    const items = visible.filter((p) => p.categoria === cat.slug);
    const cover = pickCover(products, cat.slug) || items[0];
    if (!items.length && !cover?.isCustomCover) return "";

    return `
      <a class="collection-card" href="coleccion.html?cat=${encodeURIComponent(cat.slug)}" aria-label="Ver colección ${esc(cat.nombre)}">
        <img src="${esc(optimizeImg(cover.imagenUrl, 520))}" alt="" loading="lazy" />
        <span class="collection-info">
          <span class="collection-name">${esc(cat.nombre)}</span>
          <span class="collection-count">${items.length} ${items.length === 1 ? "producto" : "productos"}</span>
          <span class="collection-cta">Ver colección</span>
        </span>
      </a>`;
  }).join("");

  if (!cards) {
    collectionsSection.hidden = true;
    stopAutoSlide();
    return;
  }

  collectionsSection.hidden = false;
  collectionsTrack.innerHTML = cards;
  requestAnimationFrame(() => {
    updateCollectionArrows();
    scheduleAutoSlide();
  });
  observeReveals();
}

function initCollectionArrows() {
  if (!collectionsTrack) return;
  const step = () => Math.max(220, collectionsTrack.clientWidth * 0.8);

  collPrev?.addEventListener("click", () => {
    pauseAndResumeLater();
    collectionsTrack.scrollBy({ left: -step(), behavior: "smooth" });
  });

  collNext?.addEventListener("click", () => {
    pauseAndResumeLater();
    collectionsTrack.scrollBy({ left: step(), behavior: "smooth" });
  });

  collectionsTrack.addEventListener("scroll", updateCollectionArrows, { passive: true });
  collectionsTrack.addEventListener("pointerdown", pauseAndResumeLater, { passive: true });
  collectionsTrack.addEventListener("touchstart", pauseAndResumeLater, { passive: true });
  collectionsTrack.addEventListener("mouseenter", stopAutoSlide);
  collectionsTrack.addEventListener("mouseleave", () => scheduleAutoSlide());
  window.addEventListener("resize", updateCollectionArrows);
}

initShell();
initCollectionArrows();
loadProducts(renderCollections, () => {
  if (collectionsTrack) {
    collectionsTrack.innerHTML = `<p class="status-message">No pudimos cargar las colecciones. Recargá la página en unos minutos.</p>`;
  }
});