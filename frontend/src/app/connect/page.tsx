import { AiConnectPageContent } from "@/components/ai-connect/AiConnectPageContent";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Connect your AI app | AsliJobs",
  robots: { index: false, follow: false },
};

/** Opened by ChatGPT / Claude to connect a job seeker's AsliJobs account. */
export default function ConnectPage() {
  return <AiConnectPageContent />;
}
