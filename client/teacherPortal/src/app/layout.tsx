import type { Metadata } from 'next';
import { Toaster } from 'sonner';
import './globals.css';

export const metadata: Metadata = {
  title: 'SafeWatch — Teacher Portal',
  description: 'Attendance & PPE monitoring for teachers',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* richColors + closeButton: errors and PPE compliance warnings
            shouldn't rely on auto-dismiss alone before someone reads them
            (SAFEWATCH_DESIGN_AND_HOSTING.md §3.3). */}
        <Toaster position="top-right" richColors closeButton duration={5000} />
      </body>
    </html>
  );
}
