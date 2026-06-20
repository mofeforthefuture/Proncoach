import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pronunciation Coach",
  description:
    "Listen, record, and get scored on how closely your pronunciation matches a reference.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
