import type { MetadataRoute } from "next";

/**
 * Lets owners add the panel to their home screen. On iPhone, web push only works for a
 * home-screen app, so this is what makes "new appointment request" alerts possible there.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Magnetizy",
    short_name: "Magnetizy",
    description: "Randevu talepleri ve müşteri mesajları",
    start_url: "/tr/dashboard",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1d6fe0",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
