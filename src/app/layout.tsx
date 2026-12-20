import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
// KaTeX 样式与字体随构建打包(与 katex JS 同版本),不依赖外部 CDN。
// 漏掉这一行时公式仍有 HTML 但没有排版样式:分数、根号会显示错乱。
import "katex/dist/katex.min.css";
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
