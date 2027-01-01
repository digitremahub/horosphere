import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
export default {
  devIndicators: false,
  // Ce dossier vit dans le dépôt d'un autre site : on fixe la racine pour que
  // Next ne remonte pas au package-lock.json du parent.
  turbopack: { root: path.dirname(fileURLToPath(import.meta.url)) },
};
