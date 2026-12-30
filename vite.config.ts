import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8' }).trim();
/** Augmente tout seul à chaque commit : rien à incrémenter à la main. */
const VERSION = Number(process.env.APP_VERSION ?? git('rev-list --count HEAD'));
const DATE = git('log -1 --format=%cd --date=format:%d/%m/%Y');

/** Politique de sécurité de la page publiée : seuls les scripts de l'app s'exécutent, et le réseau se limite au https. */
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "font-src 'self'", "manifest-src 'self'", "worker-src 'self'",
  "connect-src 'self' https: wss://0.peerjs.com", "base-uri 'none'", "form-action 'none'",
].join('; ');

const STATIC_FILES = ['manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

function pwa(): Plugin {
  return {
    name: 'poker-pwa',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map'));
        const hash = createHash('sha256');
        for (const f of files.sort()) hash.update(f);
        for (const f of STATIC_FILES) hash.update(readFileSync(`public/${f}`));
        hash.update(readFileSync('index.html')).update(CSP);
        const source = readFileSync('src/sw.js', 'utf8')
          .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
          .replace("['__FILES__']", JSON.stringify(['./', ...[...files, ...STATIC_FILES].map((f) => `./${f}`)]));
        this.emitFile({ type: 'asset', fileName: 'sw.js', source });
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION }) });
      },
    },
  };
}

export default defineConfig({
  build: { assetsInlineLimit: 0 }, // la politique de sécurité refuse les fichiers intégrés en data:
  base: './', // fonctionne à la racine comme sous /poker/
  define: { __APP_VERSION__: VERSION, __APP_DATE__: JSON.stringify(DATE) },
  plugins: [pwa()],
});
