import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Elephant Gateway | AI Orchestration, Model Discovery & Automation",
  description: "Connect, compare and coordinate AI models in one workspace. Build intelligent workflows, examine code, verify results and optimize AI costs with Elephant Gateway.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
