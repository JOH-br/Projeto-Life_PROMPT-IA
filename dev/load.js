/**
 * Carrega o código de src/ (as partes que não dependem do Apps Script) num contexto
 * isolado do Node, com o Db em memória e Http/Kv falsos. Usado pelos testes.
 *
 * opts.today  data fixa · opts.extra arquivos a mais para rodar no contexto · opts.http { url: {code, text} } respostas gravadas (ou função url → resposta)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');
const CORE = ['00_Util.js', '01_Schema.js', '10_Payroll.js', '11_Finance.js', '12_Insights.js', '13_Beneficios.js', '14_Quant.js', '15_Invest.js',
  '16_Planos.js', '17_Vida.js', '18_Mercado.js', '19_Credito.js', '23_Extras.js', '25_Casa.js', '28_Quadro.js', '29a_Estudos.js', '29c_Bancos.js', '20_Services.js', '21_SvcMais.js', '22_SvcCredito.js', '24_SvcExtras.js', '26_SvcCasa.js', '29_SvcQuadro.js', '29b_SvcEstudos.js', '29d_SvcBancos.js', '27_Sync.js', '30_Api.js'];

function load(opts) {
  const ctx = vm.createContext({ console });
  CORE.forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'db-memory.js'), 'utf8'), ctx, { filename: 'db-memory.js' });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'net-memory.js'), 'utf8'), ctx, { filename: 'net-memory.js' });
  ctx.__opts = opts || {};
  vm.runInContext(`
    var Db = createMemoryDb(__opts);
    var Http = createFixtureHttp(__opts.http || {});
    var Kv = createMemoryKv();
    var Ai = { perguntar: q => ({ modo: 'teste', resposta: 'ok: ' + q }), feedbackIdeia: () => ({ feedback: 'teste' }) };
  `, ctx);
  (ctx.__opts.extra || []).forEach(f => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: path.basename(f) }));
  ctx.__run = code => vm.runInContext(code, ctx);
  return vm.runInContext('({ run: __run, U, SCHEMA_COLS, Payroll, PAYROLL_DEFAULTS, Beneficios, Finance, Insights, Quant, Invest, Planos, Vida, Mercado, Credito, Extrato, Cartao, Orcamento, Espelho, NotaCorretagem, IrMensal, Rebalancear, Comparar, SonoTurno, Precos, Remedios, Bot, SimCarteira, Casa, Look, Rodizio, Viagem, Livros, Estudos, Bancos, OCASIOES, Sync, Svc, Api, Db, Http, Kv })', ctx);
}

module.exports = { load, CORE, SRC };
