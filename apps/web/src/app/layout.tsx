import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DM_Sans, IBM_Plex_Mono } from "next/font/google";
import { DesktopSessionSync } from "@/components/DesktopSessionSync";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["500", "600", "700", "800"],
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"],
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600"],
});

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
    <html
      lang="es"
      className={`${bricolage.variable} ${dmSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen overflow-x-hidden bg-vf-canvas text-slate-900 antialiased selection:bg-blue-600/15 selection:text-blue-900">
        <DesktopSessionSync />
        {children}
      </body>
    </html>
  );
}
