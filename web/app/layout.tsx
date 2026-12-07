import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pulse — Cloud Heart Rate Telemetry",
  description:
    "Private, zero-cost cloud heart rate monitoring for Google Pixel Watch (Wear OS), hosted on Vercel Hobby and Supabase Free.",
  icons: {
    icon: "/favicon.svg",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-pulse-bg text-slate-100 selection:bg-rose-500/30 selection:text-rose-200">
        {children}
      </body>
    </html>
  );
}
