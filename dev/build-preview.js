/**
 * Gera dist/preview.html: o mesmo app, mas com o "servidor" rodando dentro do navegador
 * (Db em memória + localStorage). Serve para ver e testar a interface sem deploy.
 *
 *   node dev/build-preview.js   →   abra dist/preview.html no navegador
 *
 * - Junta o Index.html e os arquivos ui_*.html (os <?!= include('x') ?> do Apps Script).
 * - Se existir dados/dados-reais.json (dev/importar-planilha.js), o ponto e o salário são os reais;
 *   o resto (financeiro, carteira, metas, hábitos…) vem de exemplos (dev/seed.js).
 * - Cotações, notícias e juros: o build roda o mesmo cenário no Node buscando na internet (curl)
 *   e grava as respostas em dados/mkt-gravado.json (reaproveitado por 12 h). O preview responde
 *   com essas gravações — funciona offline.
 *   Use --offline para não acessar a internet (usa só o que já estiver gravado).
 */
const fs = require('fs');
const path = require('path');
const { CORE, SRC, load } = require('./load');
const { createCurlHttp } = require('./net-real');

const root = path.join(__dirname, '..');
const offline = process.argv.indexOf('--offline') >= 0;
const reaisArq = path.join(root, 'dados', 'dados-reais.json');
const temReais = fs.existsSync(reaisArq);
const contasArq = path.join(root, 'dados', 'contas-reais.json');   // dev/importar-contas.js
const temContas = temReais && fs.existsSync(contasArq);
const gravArq = path.join(root, 'dados', 'mkt-gravado.json');

// ── 1. grava as respostas de mercado rodando o cenário do preview no Node ──
let grav = {};
if (fs.existsSync(gravArq) && (offline || Date.now() - fs.statSync(gravArq).mtimeMs < 12 * 3600e3)) grav = JSON.parse(fs.readFileSync(gravArq, 'utf8'));
const curl = createCurlHttp(grav);
const http = offline ? (u => grav[u] || { code: 0, text: 'offline' }) : (u => curl.getAll([u])[0]);
const L = load({ http, extra: [path.join(__dirname, 'seed.js')] });
const t0 = Date.now();
if (temReais) {
  L.Api.call('backup.importar', { backup: JSON.parse(fs.readFileSync(reaisArq, 'utf8')), modo: 'substituir' });
  if (temContas) L.Api.call('backup.importar', { backup: JSON.parse(fs.readFileSync(contasArq, 'utf8')) });
  L.Api.call('salario.previsao', { comp: L.U.comp(L.Db.today()) });
  L.run('seedExemplos(Api.call, { semFinanceiro: ' + temContas + ' })');
} else L.run('seedDemo(Api.call)');
const tickers = {};
L.Api.call('mkt.watch.listar').data.forEach(w => { tickers[w.Ticker] = 1; });
L.Db.all('INV_Ativos').filter(a => L.Invest.ehMercado(a)).forEach(a => { tickers[a.Ticker] = 1; });
['IBOV', 'USD', 'SP500'].forEach(t => { tickers[t] = 1; });
const aquecer = [['painel'], ['inv.carteira', {}], ['mkt.macro'], ['mkt.buscar', { q: 'itau' }], ['mkt.buscar', { q: 'bitcoin' }]]
  .concat(Object.keys(tickers).map(t => ['mkt.analisar', { ticker: t }]));
const falhas = [];
aquecer.forEach(([a, p]) => { const r = L.Api.call(a, p || {}); if (!r.ok) falhas.push(a + (p && p.ticker ? ' ' + p.ticker : '') + ': ' + r.erro); });
fs.writeFileSync(gravArq, JSON.stringify(grav));
console.log('mercado: ' + Object.keys(grav).length + ' respostas gravadas (' + Math.round(fs.statSync(gravArq).size / 1024) + ' KB) em ' + Math.round((Date.now() - t0) / 1000) + ' s' + (falhas.length ? '\n  falhas: ' + falhas.join('\n          ') : ''));

// ── 2. monta o HTML ──
const parts = CORE.map(f => `// ── ${f}\n` + fs.readFileSync(path.join(SRC, f), 'utf8'));
['db-memory.js', 'net-memory.js', 'seed.js'].forEach(f => parts.push(fs.readFileSync(path.join(__dirname, f), 'utf8')));
const semFechar = s => s.replace(/<\//g, '<\\/');
parts.push('window.LIFE_DADOS_REAIS = ' + (temReais ? semFechar(fs.readFileSync(reaisArq, 'utf8')) : 'null') + ';');
parts.push('window.LIFE_CONTAS_REAIS = ' + (temContas ? semFechar(fs.readFileSync(contasArq, 'utf8')) : 'null') + ';');
parts.push('window.LIFE_HTTP = ' + semFechar(JSON.stringify(grav)) + ';');
parts.push(`
var Db = createMemoryDb({ storage: window.localStorage, key: window.LIFE_DADOS_REAIS ? 'life-preview-reais-v3' : 'life-preview-db-v2' });
var Http = createFixtureHttp(window.LIFE_HTTP);
var Kv = createMemoryKv();
var Ai = {
  perguntar: q => ({ modo: 'regras', resposta: 'No preview a IA fica desligada (no app publicado ela usa a chave GEMINI_API_KEY). O que os seus dados dizem:\\n\\n' +
    Svc.painel().insights.map(i => '• ' + i.titulo + ' — ' + i.texto).join('\\n') }),
  feedbackIdeia: () => { throw new Error('O feedback escrito da IA funciona no app publicado (com a GEMINI_API_KEY). A avaliação por critérios já está na tela.'); }
};
window.LifeLocal = {
  call: (a, p) => JSON.parse(JSON.stringify(Api.call(a, p))),
  reais: !!window.LIFE_DADOS_REAIS,
  gravadoEm: ${JSON.stringify(new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))},
  reset: () => { Db.reset(); semear(); }
};
function semear() {
  if (!window.LIFE_DADOS_REAIS) return seedDemo(Api.call);
  Api.call('backup.importar', { backup: window.LIFE_DADOS_REAIS, modo: 'substituir' });
  if (window.LIFE_CONTAS_REAIS) Api.call('backup.importar', { backup: window.LIFE_CONTAS_REAIS });
  Api.call('salario.previsao', { comp: U.comp(Db.today()) });
  seedExemplos(Api.call, { semFinanceiro: !!window.LIFE_CONTAS_REAIS });
}
if (!Db.all('CFG').length) semear();
`);

const inc = nome => {
  const f = path.join(SRC, nome + '.html');
  if (!fs.existsSync(f)) throw new Error('include não encontrado: ' + nome);
  const txt = fs.readFileSync(f, 'utf8');
  if (txt.indexOf('<?') >= 0) throw new Error(nome + '.html tem "<?" — o Apps Script trataria como template');
  return txt;
};
let html = fs.readFileSync(path.join(SRC, 'Index.html'), 'utf8').replace(/<\?!=\s*include\('([\w-]+)'\)\s*\?>/g, (m, n) => inc(n));
if (html.indexOf('<?') >= 0) throw new Error('Index.html tem template que o preview não entende');
if (html.indexOf('<!--PREVIEW-->') < 0) throw new Error('Marcador <!--PREVIEW--> não encontrado no Index.html');
html = html.replace('<!--PREVIEW-->', () => '<script>\n' + parts.join('\n') + '\n</script>');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'preview.html'), html);
console.log('dist/preview.html gerado (' + Math.round(html.length / 1024) + ' KB) · ' + (temReais ? 'ponto e salário reais + exemplos nos outros módulos' : 'dados de exemplo'));
