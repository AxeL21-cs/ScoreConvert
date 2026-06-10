import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "AI Music Sheet Editor",
  description:
    "Create, edit, play, import and export music sheets in the browser.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
