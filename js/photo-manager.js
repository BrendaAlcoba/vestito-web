import { esc, optimizeImg } from "./utils.js";

// Gestor de fotos: previsualiza, ordena (arrastrando o con flechas) y quita fotos.
// La primera foto de la lista es la portada del producto.
let seq = 0;

export function createPhotoManager(mount, { max = 5 } = {}) {
  let items = []; // { key, url?, file?, preview }
  let dragKey = null;

  mount.classList.add("photo-manager");

  const indexOfKey = (key) => items.findIndex((it) => it.key === key);

  function render() {
    if (!items.length) {
      mount.innerHTML = "";
      mount.hidden = true;
      return;
    }
    mount.hidden = false;
    mount.innerHTML = `
      <p class="photo-hint">La foto 1 es la portada. Arrastrá las fotos o usá las flechas para cambiar el orden.</p>
      <ul class="photo-list">
        ${items
          .map(
            (it, i) => `
          <li class="photo-item ${it.file ? "is-new" : ""}" draggable="true" data-key="${it.key}">
            <img src="${esc(it.preview)}" alt="Foto ${i + 1}" draggable="false" />
            <span class="photo-order">${i + 1}</span>
            ${i === 0 ? `<span class="photo-cover">Portada</span>` : ""}
            <div class="photo-tools">
              <button type="button" data-move="-1" aria-label="Mover la foto ${i + 1} a la izquierda" ${i === 0 ? "disabled" : ""}>←</button>
              <button type="button" data-move="1" aria-label="Mover la foto ${i + 1} a la derecha" ${i === items.length - 1 ? "disabled" : ""}>→</button>
              <button type="button" data-remove class="photo-remove" aria-label="Quitar la foto ${i + 1}">×</button>
            </div>
          </li>`
          )
          .join("")}
      </ul>
      <p class="photo-count">${items.length} de ${max} fotos</p>`;
  }

  function move(from, to) {
    if (from < 0 || to < 0 || to >= items.length || from === to) return;
    const [item] = items.splice(from, 1);
    items.splice(to, 0, item);
    render();
  }

  mount.addEventListener("click", (e) => {
    const li = e.target.closest(".photo-item");
    if (!li) return;
    const i = indexOfKey(li.dataset.key);
    if (i < 0) return;

    const moveBtn = e.target.closest("[data-move]");
    if (moveBtn) return move(i, i + Number(moveBtn.dataset.move));

    if (e.target.closest("[data-remove]")) {
      const [gone] = items.splice(i, 1);
      if (gone.file) URL.revokeObjectURL(gone.preview);
      render();
    }
  });

  mount.addEventListener("dragstart", (e) => {
    const li = e.target.closest(".photo-item");
    if (!li) return;
    dragKey = li.dataset.key;
    li.classList.add("is-dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragKey);
  });

  mount.addEventListener("dragover", (e) => {
    if (dragKey && e.target.closest(".photo-item")) e.preventDefault();
  });

  mount.addEventListener("drop", (e) => {
    const li = e.target.closest(".photo-item");
    if (!li || !dragKey) return;
    e.preventDefault();
    const from = indexOfKey(dragKey);
    const to = indexOfKey(li.dataset.key);
    dragKey = null;
    move(from, to);
  });

  mount.addEventListener("dragend", () => {
    dragKey = null;
    mount.querySelector(".is-dragging")?.classList.remove("is-dragging");
  });

  function clear() {
    items.forEach((it) => it.file && URL.revokeObjectURL(it.preview));
    items = [];
    render();
  }

  render();

  return {
    // Suma fotos nuevas al final. Devuelve cuántas quedaron afuera por el máximo.
    addFiles(fileList) {
      const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
      const room = Math.max(0, max - items.length);
      files.slice(0, room).forEach((file) => {
        items.push({ key: `p${++seq}`, file, preview: URL.createObjectURL(file) });
      });
      render();
      return { skipped: Math.max(0, files.length - room) };
    },
    // Carga las fotos que el producto ya tiene (en su orden)
    setUrls(urls) {
      clear();
      (urls || []).forEach((url) => {
        items.push({ key: `p${++seq}`, url, preview: optimizeImg(url, 240) });
      });
      render();
    },
    getItems: () => items.map(({ url, file }) => ({ url, file })),
    clear,
    destroy: clear
  };
}

// Sube solo las fotos nuevas y devuelve todas las URLs en el orden elegido
export async function uploadInOrder(photos, upload, onProgress) {
  const total = photos.filter((p) => p.file).length;
  let done = 0;
  const urls = [];
  for (const photo of photos) {
    if (photo.file) {
      onProgress?.(++done, total);
      urls.push(await upload(photo.file));
    } else {
      urls.push(photo.url);
    }
  }
  return urls;
}