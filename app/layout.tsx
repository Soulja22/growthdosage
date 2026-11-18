import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'growthdosage',
  description: 'Read. Tick. Track. Continue. Your personal 360-day Bible reading journey, saved across devices.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
