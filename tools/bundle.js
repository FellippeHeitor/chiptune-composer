// node tools/bundle.js    writes dist/chiptune-composer.html: the whole composer
// in one file, to keep or send around. The app itself needs no build.
'use strict';
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('style.css')}</style>`)
  .replace('<script src="js/engine.js">', m => '<script src="vendor/wasm-media-encoders.js"></script>\n' + m)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, f) => `<script>\n${read(f)
    .replace(/<\/(script)/gi, '<\\/$1')}${f.startsWith('vendor') ? '\nglobalThis.WasmMediaEncoder = WasmMediaEncoder;' : ''}</script>`);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/chiptune-composer.html'), html);
console.log(`dist/chiptune-composer.html, ${Math.round(html.length / 1024)} KB`);
