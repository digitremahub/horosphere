import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Cabine', short_name: 'Cabine', lang: 'fr', start_url: '/', display: 'standalone', orientation: 'portrait',
    background_color: '#2b0f16', theme_color: '#2b0f16',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
