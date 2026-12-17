import { ContactDrawer } from "@/components/contact-drawer";
import { PasswordBanner } from "@/components/password-banner";
import { Providers } from "@/components/providers";
import { Sidebar } from "@/components/sidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="min-w-0 flex-1 px-8 py-6">
          <PasswordBanner />
          {children}
        </main>
      </div>
      <ContactDrawer />
    </Providers>
  );
}
