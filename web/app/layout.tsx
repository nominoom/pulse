import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Live Health",
  description: "Personal Google Pixel Watch live health statistics widget.",
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        {children}
      </body>
    </html>
  );
}
