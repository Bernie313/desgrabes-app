import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// NOTA: si el repo de GitHub se llama distinto a "desgrabes-app", cambiar `base`
// para que coincida con "/nombre-del-repo/" (requisito de GitHub Pages para
// proyectos que no están en la raíz de usuario/organización).
export default defineConfig({
  base: "/desgrabes-app/",
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Desgrabes ULA — Estudio y Casos Clínicos",
        short_name: "Desgrabes ULA",
        description: "Asistente de estudio médico basado en los desgrabes de 4to y 5to año.",
        theme_color: "#0f172a",
        background_color: "#0f172a",
        display: "standalone",
        start_url: "/desgrabes-app/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
    }),
  ],
});
