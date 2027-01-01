import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/archivo/wdth.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cabine, le studio de rap dans ton téléphone',
  description: 'Pose ta voix sur une instru, applique un preset rap, sors ton morceau et ton clip sans montrer ton visage.',
  appleWebApp: { capable: true, title: 'Cabine', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#2b0f16', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="fr"><body>{children}</body></html>;
}
