'use client';
import { useState } from 'react';

// Filet : sans cet écran, une erreur laisse une page blanche, sans rien à nous dire.
export default function Erreur({ error }: { error: Error & { digest?: string } }) {
  const [copie, setCopie] = useState(false);
  const detail = `${error.name}: ${error.message}\n${(error.stack ?? '').split('\n').slice(1, 6).join('\n')}\n${navigator.userAgent}`;
  return (
    <div className="app">
      <main className="vue" style={{ padding: 20 }}>
        <h3>Cabine a eu un problème</h3>
        <p style={{ margin: '8px 0 14px' }}>Tes pistes enregistrées sont sur ton téléphone. Recharge la page pour reprendre.</p>
        <button className="bouton plein grand" onClick={() => location.reload()}>Recharger</button>
        <button className="bouton clair plein" style={{ marginTop: 8 }} onClick={() => navigator.clipboard.writeText(detail).then(() => setCopie(true), () => {})}>{copie ? 'Copié' : 'Copier le détail'}</button>
        <pre className="petit" style={{ marginTop: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }}>{detail}</pre>
      </main>
    </div>
  );
}
