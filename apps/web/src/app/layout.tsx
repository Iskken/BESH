import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "lurk.",
  description: "Browse anywhere. Tell us why. Let your agent do the rest.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
