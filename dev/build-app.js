/**
 * Gera app/dist/index.html: a tela do app do PC e do celular (Tauri).
 *
 *   node dev/build-app.js   →   app/dist/index.html (o Tauri empacota esta pasta)
 *
 * - Mesma tela do Apps Script (Index.html + ui_*.html) e mais ui_app.html (servidor e sincronização).
 * - O núcleo (src/*.js, os mesmos do servidor) + db-memory.js + net-memory.js + app/web/nucleo.js vão num
 *   <script type="text/plain" id="life-nucleo">: o cliente.js cria um Web Worker com esse texto.
 * - Nenhum dado vai junto: o app começa vazio e recebe tudo do seu servidor (ou de um backup).
 * - Three.js (casa em 3D e Lumi) vai embutido, para funcionar sem internet: baixado uma vez para app/.cache/.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { CORE, SRC } = require('./load');

const root = path.join(__dirname, '..');
const web = path.join(root, 'app', 'web');
const semFechar = s => s.replace(/<\/(script)/gi, '<\\/$1');

const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
function three() {
  const arq = path.join(root, 'app', '.cache', 'three-r128.min.js');
  if (!fs.existsSync(arq)) {
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    try { execFileSync('curl', ['-fsSL', '--max-time', '60', '-o', arq, THREE_URL]); } catch (e) { try { fs.unlinkSync(arq); } catch (x) { /* */ } }
  }
  if (!fs.existsSync(arq) || fs.statSync(arq).size < 100000) { console.warn('aviso: Three.js não embutido (sem internet); o 3D vai baixar na hora'); return ''; }
  return '<script>\n' + semFechar(fs.readFileSync(arq, 'utf8')) + '\n</script>\n';
}

const nucleo = CORE.map(f => `// ── ${f}\n` + fs.readFileSync(path.join(SRC, f), 'utf8'))
  .concat(['db-memory.js', 'net-memory.js'].map(f => `// ── ${f}\n` + fs.readFileSync(path.join(__dirname, f), 'utf8')))
  .concat(['// ── nucleo.js\n' + fs.readFileSync(path.join(web, 'nucleo.js'), 'utf8')])
  .join('\n');

const inc = nome => {
  const f = path.join(SRC, nome + '.html');
  if (!fs.existsSync(f)) throw new Error('include não encontrado: ' + nome);
  const txt = fs.readFileSync(f, 'utf8');
  if (txt.indexOf('<?') >= 0) throw new Error(nome + '.html tem "<?" — o Apps Script trataria como template');
  return txt;
};
let html = fs.readFileSync(path.join(SRC, 'Index.html'), 'utf8');
if (html.indexOf("<?!= include('ui_lumi') ?>") < 0) throw new Error('Index.html sem o include do ui_lumi');
// ui_app entra antes do ui_lumi (que chama o primeiro render)
html = html.replace("<?!= include('ui_lumi') ?>", "<?!= include('ui_app') ?>\n<?!= include('ui_lumi') ?>");
html = html.replace(/<\?!=\s*include\('([\w-]+)'\)\s*\?>/g, (m, n) => inc(n));
if (html.indexOf('<?') >= 0) throw new Error('Index.html tem template que o build do app não entende');
if (html.indexOf('<!--PREVIEW-->') < 0) throw new Error('Marcador <!--PREVIEW--> não encontrado no Index.html');
const tres = three();
html = html.replace('<!--PREVIEW-->', () => tres +
  '<script type="text/plain" id="life-nucleo">\n' + semFechar(nucleo) + '\n</script>\n' +
  '<script>\n' + semFechar(fs.readFileSync(path.join(web, 'cliente.js'), 'utf8')) + '\n</script>');

const dist = path.join(root, 'app', 'dist');
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), html);
console.log('app/dist/index.html gerado (' + Math.round(html.length / 1024) + ' KB)');
