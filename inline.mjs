// Puts the built JS inside index.html so the game is one file you can open or host anywhere.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
let html = readFileSync('dist/index.html', 'utf8');
const js = readdirSync('dist/assets').find((f) => f.endsWith('.js'));
const code = readFileSync(`dist/assets/${js}`, 'utf8').replace(/<\/script/gi, '<\\/script');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
html = html.replace(/<script type="module" crossorigin src="[^"]+"><\/script>/, () => `<script type="module">\n${code}\n</script>`);
writeFileSync('dist/tikam-ang-pao.html', html);
console.log('dist/tikam-ang-pao.html', Math.round(html.length / 1024), 'KB');
