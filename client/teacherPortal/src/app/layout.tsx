import type { Metadata } from 'next';
import { Outfit, Poppins, Geist_Mono } from 'next/font/google';
import { Toaster } from 'sonner';
import './globals.css';
import { THEME_BOOT_SCRIPT } from '@/components/ThemeToggle';

// Figma fonts (identified by eye in S6.0: the PDF export outlines its glyphs):
// Outfit for the app, Poppins for the login card. Geist Mono stays for IDs/timestamps.
// next/font self-hosts them (no runtime request).
const outfit = Outfit({ variable: '--font-outfit', subsets: ['latin'], weight: ['400', '500', '600', '700', '800'] });
const poppins = Poppins({ variable: '--font-poppins', subsets: ['latin'], weight: ['400', '500', '600'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'SafeWatch — Teacher Portal',
  description: 'Attendance & PPE monitoring for teachers',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${outfit.variable} ${poppins.variable} ${geistMono.variable}`}>
      <head>
        {/* Applies the saved theme before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="font-sans bg-canvas text-foreground">
        {children}
        {/* richColors + closeButton: errors and PPE compliance warnings
            shouldn't rely on auto-dismiss alone before someone reads them
            (SAFEWATCH_DESIGN_AND_HOSTING.md §3.3). */}
        <Toaster position="top-right" richColors closeButton duration={5000} />
      </body>
    </html>
  );
}
