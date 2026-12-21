import type { Metadata, Viewport } from "next";
import { DesktopSessionSync } from "@/components/DesktopSessionSync";
import "./globals.css";

export const metadata: Metadata = {
  title: "VideoForge AI — Estudio de Producción de YouTube Shorts",
  description:
    "Produce videos verticales 9:16 con guion, escenas animadas, voz neural, subtítulos sincronizados y publicación directa en YouTube Shorts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F3F4F6",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700;800&family=DM+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
        />
      </head>
      <body className="min-h-screen overflow-x-hidden bg-vf-canvas text-slate-900 antialiased selection:bg-blue-600/15 selection:text-blue-900">
        <DesktopSessionSync />
        {children}
      </body>
    </html>
  );
}
