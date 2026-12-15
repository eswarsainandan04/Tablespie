import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tablespie - Table Extractor",
  description: "Extract structured HTML and CSV tables from PDFs and images.",
  icons: {
    icon: "/tab_logo.png",
    shortcut: "/tab_logo.png",
    apple: "/tab_logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
