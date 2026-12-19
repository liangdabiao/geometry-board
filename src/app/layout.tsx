import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ThemeScript } from "@/lib/theme/theme-script";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Geometry Board — AI 几何画板",
  description: "说人话画数学:AI 驱动的几何画板",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <head>
        <ThemeScript/>
      </head>
      <body className={inter.className}>{children}</body>
    </html>
  );
}
