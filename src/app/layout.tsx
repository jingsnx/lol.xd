import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import { DM_Sans, Inter } from "next/font/google";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { SearchProvider } from "@/components/search-context";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "LoL.XD",
  description: "anotha league of legends analytics tool",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${dmSans.variable} ${inter.variable} antialiased`}
    >
      <body className="flex min-h-dvh flex-col font-sans">
        <SearchProvider>
          <Header />
          <div className="flex-1">{children}</div>
          <Footer />
        </SearchProvider>
        <Analytics />
      </body>
    </html>
  );
}
