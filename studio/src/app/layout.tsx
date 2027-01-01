import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/archivo/wdth.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cabine, le studio de rap dans ton téléphone',
  description: 'Pose ta voix sur une instru, applique un preset rap, sors ton morceau et ton clip sans montrer ton visage.',
  appleWebApp: { capable: true, title: 'Cabine', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#2b0f16', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

// Les téléphones demandent l'icône et le manifeste sans cookies : tant que le
// site est protégé, ils seraient refusés et l'ancien logo resterait affiché.
const logoIos = `data:image/jpeg;base64,${readFileSync(join(process.cwd(), 'src/app/logo-ios.jpg')).toString('base64')}`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="fr">
    <head>
      <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
      <link rel="apple-touch-icon" sizes="180x180" href={logoIos} />
    </head>
    <body>{children}</body></html>;
}
