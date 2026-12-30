import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orbit — Personal Second Brain",
  description:
    "Local-first spatial Second Brain where every Markdown note is a star, every folder is a constellation, and every WikiLink connects two ideas.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="h-screen w-screen overflow-hidden bg-orbit-void font-sans text-orbit-text">
        <a href="#orbit-main" className="skip-link visually-hidden">
          Skip to workspace
        </a>
        {children}
      </body>
    </html>
  );
}
