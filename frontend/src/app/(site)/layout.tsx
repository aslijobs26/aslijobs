import { AnalyticsBeacon } from "@/components/analytics/AnalyticsBeacon";
import { ChatbotWidget } from "@/components/chatbot/ChatbotWidget";
import { FloatingBottomNav } from "@/components/layout/FloatingBottomNav";
import { FloatingWhatsAppButton } from "@/components/layout/FloatingWhatsAppButton";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/footer/Footer";
import type { ReactNode } from "react";

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AnalyticsBeacon portal="public_site" />
      <Navbar />
      {/* Clearance for FloatingBottomNav on small screens. */}
      <div className="min-w-0 overflow-x-clip pb-[calc(5.875rem+env(safe-area-inset-bottom)+0.75rem)] md:pb-0">
        {children}
      </div>
      <Footer />
      <FloatingBottomNav />
      <FloatingWhatsAppButton />
      {/* Shown only when the AI Chatbot is turned on in the operations dashboard. */}
      <ChatbotWidget />
    </>
  );
}
