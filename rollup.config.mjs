// The page is one self-contained html file: the code is bundled to a single script, then set into
// the page template with the stylesheet and the icon. three.js stays a global from its cdn.
import { readFileSync } from 'node:fs';
import typescript from '@rollup/plugin-typescript';

const read = (file) => readFileSync(file, 'utf8');

const page = () => ({
  name: 'page',
  buildStart() {
    ['src/page/page.html', 'src/page/style.css', 'favicon.svg'].forEach((file) => this.addWatchFile(file));
  },
  generateBundle(_opts, bundle) {
    const chunk = Object.values(bundle).find((c) => c.type === 'chunk');
    const icon = `data:image/svg+xml,${encodeURIComponent(read('favicon.svg').trim())}`;
    // a function replacement keeps `$` in the code from being read as a pattern
    const html = read('src/page/page.html')
                 .replace('/* build:icon */', () => icon)
                 .replace('/* build:style */', () => read('src/page/style.css').trimEnd())
                 .replace('/* build:script */', () => chunk.code.replaceAll('</script', '<\\/script'));
    this.emitFile({ type: 'asset', fileName: 'index.html', source: html });
    delete bundle[chunk.fileName];
  },
});

export default {
  input: 'src/main.ts',
  external: ['three'],
  // rollup does the bundling, so typescript only transpiles
  plugins: [typescript(), page()],
  output: { dir: 'dist', format: 'iife', sourcemap: false, globals: { three: 'window.THREE' }, interop: 'esModule' },
};
