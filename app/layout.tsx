import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "豆包主线任务确定工作台",
  description: "将豆包对话沉淀为 Markdown 资产，并结合人物画像确定当前主线任务。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
