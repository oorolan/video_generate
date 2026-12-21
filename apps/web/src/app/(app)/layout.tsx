import { Navbar } from "@/components/Navbar";
import { UserSessionBootstrap } from "@/components/UserSessionBootstrap";

export default function AppShellLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-vf-canvas md:flex-row">
      <UserSessionBootstrap />
      <Navbar />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
