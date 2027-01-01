import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Cabine', short_name: 'Cabine', lang: 'fr', start_url: '/', display: 'standalone', orientation: 'portrait',
    background_color: '#c3c8c9', theme_color: '#c3c8c9',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
