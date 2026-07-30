import type { Metadata } from "next";

import { MainNav } from "@/components/nav";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Arabiyyah — study companion for Al-Arabiyyah Bayna Yadayk",
    template: "%s · Arabiyyah",
  },
  description:
    "Learn, practise and revise every lesson of Al-Arabiyyah Bayna Yadayk with an AI tutor that never teaches ahead of your book.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/*
          Theme is applied before first paint so a student studying at night is
          not flashed a white screen. Inlined rather than bundled because it has
          to run before React hydrates.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var stored = localStorage.getItem("arabiyyah.theme");
                var dark = stored ? stored === "dark"
                  : window.matchMedia("(prefers-color-scheme: dark)").matches;
                if (dark) document.documentElement.classList.add("dark");
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent-600 focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>
        <MainNav />
        <main id="main" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          {children}
        </main>
      </body>
    </html>
  );
}
