import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyD-bdJQY_isQG3cRfxMVeh_mzXj8gBuQ2A",
  authDomain: "vestito-web.firebaseapp.com",
  projectId: "vestito-web",
  storageBucket: "vestito-web.firebasestorage.app",
  messagingSenderId: "191745666146",
  appId: "1:191745666146:web:058b660c96e93e57fb753b"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

export const CLOUDINARY_CONFIG = {
  cloudName: "xuiik7dp",
  uploadPreset: "vestito_unsigned",
  baseFolder: "vestito"
};

export const STORE_CONFIG = {
  nombre: "Vestito",
  instagram: "@vestitoo",
  whatsapp: "5492634794563",
  retiro: {
    local: "@celular tienda store",
    direccion: "Isidoro Bousquets 503, La Colonia, Junín, Mendoza (M5570)",
    horarios: "Lunes a sábados de 10:00 a 13:00 y de 18:00 a 21:00 hs"
  },
  envios: {
    dias: "Lunes a sábados",
    notaCorreo: "Envíos por Correo Argentino se gestionan directamente por WhatsApp."
  }
};

export const CATEGORIAS = [
  { slug: "promos", nombre: "Promos" },
  { slug: "calzados", nombre: "Calzados" },
  { slug: "marroquineria-accesorios", nombre: "Marroquinería y accesorios" },
  { slug: "bikinis", nombre: "Bikinis" },
  { slug: "remeras-tops", nombre: "Remeras y tops" },
  { slug: "pantalones-faldas", nombre: "Pantalones y faldas" }
];