import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'growthdosage',
  description: 'Read. Tick. Track. Continue. Your personal 360-day Bible reading journey, saved across devices.',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48', type: 'image/x-icon' },
      { url: '/favicon.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
