import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import "./globals.css";

// Anek has Devanagari, Kannada, Tamil and other Indian siblings, for when
// the app speaks more than English.
const anek = Anek_Latin({ subsets: ["latin"], variable: "--font-anek" });

export const metadata: Metadata = {
  // Absolute links in previews (og:image) need the public address, which
  // is fixed when the image is built.
  metadataBase: process.env.SITE_URL ? new URL(process.env.SITE_URL) : undefined,
  title: "Voltmap: EV chargers in India",
  description: "Find a public EV charger in India and see when it was last confirmed working.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9fafb" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1013" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Browser extensions (ColorZilla, Grammarly, Dark Reader) add attributes
  // to <html> and <body> before React hydrates. suppressHydrationWarning
  // ignores those two elements' own attributes only; mismatches inside
  // the page are still reported.
  return (
    <html lang="en" className={anek.variable} suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
