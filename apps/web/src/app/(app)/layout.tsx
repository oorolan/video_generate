import { Navbar } from "@/components/Navbar";

export default function AppShellLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-vf-canvas md:flex-row">
      <Navbar />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
