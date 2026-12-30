import type { Metadata } from 'next';
import '@fontsource-variable/grenze-gotisch';
import '@fontsource/alegreya-sans/latin-400.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import './globals.css';

const FAVICON_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%231c1433'/%3E%3Ccircle cx='32' cy='32' r='23' fill='none' stroke='%23a07bff' stroke-width='2.6'/%3E%3Ccircle cx='32' cy='32' r='14' fill='none' stroke='%23cdbcff' stroke-width='1.5' stroke-dasharray='4 3'/%3E%3Cpath d='M32 7 L35 27 L57 32 L35 37 L32 57 L29 37 L7 32 L29 27 Z' fill='%23f2d28b'/%3E%3Ccircle cx='32' cy='32' r='5' fill='%23c98bff'/%3E%3C/svg%3E";

export const metadata: Metadata = {
  title: 'Battle for the Shattered Teeth',
  description: 'A turn-based 3D hex naval battle for one DM and six players.',
  icons: {
    icon: FAVICON_SVG,
    shortcut: FAVICON_SVG,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
