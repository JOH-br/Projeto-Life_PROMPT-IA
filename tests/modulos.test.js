/**
 * Testes dos módulos novos: benefícios (FGTS, 13º, férias, rescisão), análise quantitativa,
 * carteira, parsers de mercado, simuladores, ideias, hábitos/saúde/metas e lançamento por texto.
 */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../dev/load');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol === undefined ? 0.01 : tol), (msg || '') + ` esperado ${b}, veio ${a}`);

/** Resposta do Yahoo v8/chart montada a partir de fechamentos (datas em dias úteis a partir de `ini`). */
function yahooJson(symbol, ini, closes, extra) {
  const ts = [];
  let d = new Date(ini + 'T13:00:00Z');
  closes.forEach(() => {
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = new Date(d.getTime() + 864e5);
    ts.push(Math.floor(d.getTime() / 1000));
    d = new Date(d.getTime() + 864e5);
  });
  return JSON.stringify({ chart: { result: [Object.assign({
    meta: { currency: (extra && extra.currency) || 'BRL', symbol, longName: symbol + ' S.A.', gmtoffset: -10800, regularMarketPrice: closes[closes.length - 1], regularMarketTime: ts[ts.length - 1] + 3600 },
    timestamp: ts,
    indicators: { quote: [{ close: closes, open: closes, high: closes, low: closes, volume: closes.map(() => 1000) }] }
  }, extra && extra.events ? { events: extra.events } : {})], error: null } });
}

function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function serieSintetica(tipo, seed, n) {
  const rnd = mulberry(seed);
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const c = [100]; let mu = 0;
  for (let i = 1; i < n; i++) {
    let r;
    if (tipo === 'momentum') { mu = 0.995 * mu + 0.0006 * g(); r = mu + 0.01 * g(); }
    else if (tipo === 'reversao') r = -0.06 * Math.log(c[i - 1] / 100) + 0.015 * g();
    else r = 0.012 * g();
    c.push(c[i - 1] * Math.exp(r));
  }
  return c;
}

const CFG_PLANILHA = {
  salarioHistorico: [{ desde: '2025-01-01', valor: 1500 }, { desde: '2026-09-01', valor: 2000 }], admissao: '2025-01-01',
  jornadaSemanaMin: [0, 480, 480, 480, 480, 480, 0], intervaloAutoMin: 60, bancoHoras: true, salarioProporcionalHoras: true,
  variaveisMesSeguinte: true, horaNoturnaNaJornada: false, noturnoPct: 30, descontarAtrasos: false, descontarFaltasDsr: false,
  adiantamentoPct: 40, diaAdiantamento: 15, regraPagamento: 'ultimoDiaUtil', abonoExigeBatida: true
};

// ── Salário: regras novas ─────────────────────────────────
test('pagamento no último dia útil do mês e vale no dia 15 (ou útil anterior)', () => {
  const L = load({ today: '2026-12-27' });
  const f = L.Payroll.calcFolha('2026-03', {}, CFG_PLANILHA);
  assert.strictEqual(f.dataPagamento, '2026-03-31');     // terça
  assert.strictEqual(f.dataAdiantamento, '2026-03-13');  // 15/03 é domingo → sexta 13
  const f2 = L.Payroll.calcFolha('2026-05', {}, CFG_PLANILHA);
  assert.strictEqual(f2.dataPagamento, '2026-05-29');    // 31/05 domingo, 30 sábado → 29
  assert.strictEqual(f2.dataAdiantamento, '2026-05-15');
});

test('abono paga a jornada mesmo sem batida (como a planilha e o RH); Horas manda', () => {
  const L = load({ today: '2026-12-27' });
  const fer = L.Payroll.feriados(L.Payroll.config(CFG_PLANILHA), [2026]);
  const sem = L.Payroll.calcDia('2026-03-10', { Tipo: 'abono', Marcacoes: '' }, L.Payroll.config(CFG_PLANILHA), fer);
  assert.strictEqual(sem.trabalhado, 480);
  assert.strictEqual(sem.normal, 480);
  const comHoras = L.Payroll.calcDia('2026-03-10', { Tipo: 'abono', Marcacoes: '', Horas: '04:00' }, L.Payroll.config(CFG_PLANILHA), fer);
  assert.strictEqual(comHoras.trabalhado, 240);
});

test('férias saem do salário do mês', () => {
  const L = load({ today: '2026-12-27' });
  const reg = {};
  for (let d = 1; d <= 10; d++) { const iso = '2027-03-' + String(d).padStart(2, '0'); reg[iso] = { Tipo: 'ferias' }; }
  const cfg = Object.assign({}, CFG_PLANILHA, { salarioProporcionalHoras: false, variaveisMesSeguinte: false });
  const f = L.Payroll.calcFolha('2027-03', reg, cfg);
  const sal = f.proventos.find(p => /Salário/.test(p.nome));
  near(sal.valor, 2000 * 20 / 30, 0.01, 'salário com 10 dias de férias');
  assert.strictEqual(f.diasFerias, 10);
});

// ── Benefícios ───────────────────────────────────────────
test('13º: avos pelo mês civil (15+ dias), 1ª parcela sem descontos e IR zerado até R$ 5 mil', () => {
  const L = load({ today: '2026-12-27' });
  const cfg = Object.assign({}, CFG_PLANILHA, { admissao: '2026-02-12', salarioHistorico: [{ desde: '2026-02-12', valor: 1500 }, { desde: '2026-09-01', valor: 2000 }] });
  const d = L.Beneficios.decimoTerceiro(2026, {}, cfg, '2026-12-27');
  assert.strictEqual(d.avos, 11);                 // fevereiro (10–28 = 19 dias) conta
  near(d.primeira.valor, 2000 * 11 / 12 / 2);
  assert.strictEqual(d.primeira.data, '2026-11-30');
  assert.strictEqual(d.segunda.data, '2026-12-18'); // 20/12 é domingo → sexta
  assert.strictEqual(d.segunda.irrf, 0);            // Lei 15.270: até R$ 5 mil zera
  near(d.segunda.inss, L.Payroll.inss(d.bruto, L.Payroll.config(cfg).inss));
  near(d.liquido, d.bruto - d.segunda.inss);
});

test('13º: admissão depois do dia 17 não conta o mês', () => {
  const L = load({ today: '2026-12-27' });
  const d = L.Beneficios.decimoTerceiro(2026, {}, Object.assign({}, CFG_PLANILHA, { admissao: '2026-02-18', salarioHistorico: [{ desde: '2026-02-18', valor: 2000 }] }), '2026-12-27');
  assert.strictEqual(d.avos, 10);
});

test('férias: período aquisitivo, 1/3, abono pecuniário isento, pagamento 2 dias antes, início válido', () => {
  const L = load({ today: '2026-12-27' });
  const cfg = Object.assign({}, CFG_PLANILHA);
  const f = L.Beneficios.ferias({}, cfg, '2026-12-27', { inicio: '2027-03-01', dias: 20, abonoDias: 10, periodo: 2 }, []);
  assert.strictEqual(f.periodo.inicio, '2026-01-01');   // 2º período aquisitivo (admissão em 2025)
  assert.strictEqual(f.periodo.fim, '2026-12-31');
  assert.strictEqual(f.periodo.limite, '2027-12-31');
  assert.strictEqual(f.inicio, '2027-03-01');      // segunda, sem feriado em 2 dias
  near(f.valorFerias, 2000 / 30 * 20);
  near(f.terco, f.valorFerias / 3);
  near(f.valorAbono, 2000 / 30 * 10);
  near(f.liquido, f.valorFerias + f.terco + f.valorAbono + f.tercoAbono - f.inss - f.irrf);
  assert.strictEqual(f.dataPagamento, '2027-02-26');
  // começar numa sexta é proibido (domingo em 2 dias): pula para segunda
  const g = L.Beneficios.ferias({}, cfg, '2026-12-27', { inicio: '2027-03-05', dias: 30 }, []);
  assert.strictEqual(g.inicio, '2027-03-08');
  assert.ok(g.inicioAjustado);
});

test('férias: faltas reduzem os dias (art. 130)', () => {
  const L = load({ today: '2026-12-27' });
  assert.strictEqual(L.Beneficios.diasDireito(5), 30);
  assert.strictEqual(L.Beneficios.diasDireito(6), 24);
  assert.strictEqual(L.Beneficios.diasDireito(20), 18);
  assert.strictEqual(L.Beneficios.diasDireito(40), 0);
});

test('FGTS: 8% da remuneração no dia 20 seguinte, juros JAM + TR', () => {
  const L = load({ today: '2026-06-25' });
  const cfg = Object.assign({}, CFG_PLANILHA, { salarioProporcionalHoras: false, variaveisMesSeguinte: false, beneficios: { fgtsTrMensalPct: 0 } });
  const r = L.Beneficios.fgts({}, cfg, '2026-06-25', []);
  const mar = r.linhas.find(l => l.comp === '2026-03');
  near(mar.deposito, 1500 * 0.08, 0.01, 'depósito de fevereiro (proporcional ao salário cheio, sem ponto)');
  const abr = r.linhas.find(l => l.comp === '2026-04');
  near(abr.juros, mar.saldo * (Math.pow(1.03, 1 / 12) - 1), 0.01, 'juros sobre o saldo anterior');
  assert.ok(r.saldoHoje > 4 * 1500 * 0.08);
});

test('rescisão sem justa causa: aviso, 13º, férias + 1/3, multa de 40% e saque', () => {
  const L = load({ today: '2026-12-27' });
  const r = L.Beneficios.rescisao({}, CFG_PLANILHA, '2026-12-27', { tipo: 'sem_justa_causa', data: '2026-10-15' }, [], 1000);
  const nomes = r.linhas.map(l => l.nome);
  assert.ok(nomes.indexOf('Aviso prévio indenizado') >= 0);
  assert.ok(nomes.indexOf('13º proporcional') >= 0);
  assert.ok(nomes.indexOf('Férias proporcionais') >= 0);
  near(r.multaFgts, 400);
  near(r.saqueFgts, 1400);
  const p = L.Beneficios.rescisao({}, CFG_PLANILHA, '2026-12-27', { tipo: 'pedido', data: '2026-10-15', avisoIndenizado: false }, [], 1000);
  assert.strictEqual(p.multaFgts, 0);
  assert.strictEqual(p.saqueFgts, 0);
});

// ── Quant ────────────────────────────────────────────────
test('regressão: série exponencial perfeita tem R² 1 e inclinação certa', () => {
  const L = load({ today: '2026-12-27' });
  const c = Array.from({ length: 120 }, (_, i) => 100 * Math.exp(0.001 * i));
  const t = L.Quant.tendencia(c, 90);
  near(t.r2, 1, 1e-9);
  near(t.anualPct, (Math.exp(0.252) - 1) * 100, 1e-6);
  near(t.projecao[0].mid, 100 * Math.exp(0.001 * 120), 1e-6);
});

test('indicadores: SMA, RSI nos limites, MACD e Bollinger', () => {
  const L = load({ today: '2026-12-27' });
  const sobe = Array.from({ length: 60 }, (_, i) => 10 + i);
  assert.strictEqual(L.Quant.sma(sobe, 5)[4], 12);
  assert.strictEqual(L.Quant.rsi(sobe, 14)[59], 100);
  const desce = sobe.slice().reverse();
  assert.ok(L.Quant.rsi(desce, 14)[59] < 1);
  assert.ok(L.Quant.macd(sobe).linha[59] > 0);
  const bb = L.Quant.bollinger(sobe, 20, 2);
  assert.ok(bb.pb[59] > 0.5);
});

test('sentimento de manchetes (com negação)', () => {
  const L = load({ today: '2026-12-27' });
  assert.ok(L.Quant.sentimentoTexto('Petrobras tem lucro recorde e anuncia dividendos') > 0.5);
  assert.ok(L.Quant.sentimentoTexto('Ações despencam após prejuízo e investigação') < -0.5);
  assert.ok(L.Quant.sentimentoTexto('Empresa descarta prejuízo no trimestre') > 0);
  assert.strictEqual(L.Quant.sentimentoTexto('Assembleia acontece na quinta'), 0);
});

test('score segue tendência em série com momentum e o modelo aprende reversão; ruído não vira vantagem', () => {
  const L = load({ today: '2026-12-27' });
  const media = a => a.reduce((s, v) => s + v, 0) / a.length;
  const icMom = [], icRev = [], mRev = [];
  let vantagemRuido = 0;
  for (let s = 1; s <= 6; s++) {
    icMom.push(L.Quant.backtest(serieSintetica('momentum', s, 1250), 20).ic);
    const rev = serieSintetica('reversao', s, 1250);
    icRev.push(L.Quant.backtest(rev, 20).ic);
    mRev.push(L.Quant.modelo(rev, 20).icTeste);
    if (L.Quant.modelo(serieSintetica('aleatorio', s, 1250), 20).temVantagem) vantagemRuido++;
  }
  assert.ok(media(icMom) > 0.2, 'momentum: IC ' + media(icMom));
  assert.ok(media(icRev) < -0.2, 'reversão: IC ' + media(icRev));
  assert.ok(media(mRev) > 0.2, 'modelo na reversão: IC ' + media(mRev));
  assert.ok(vantagemRuido <= 1, 'ruído com vantagem em ' + vantagemRuido + '/6');
});

test('análise completa: score, sinal, cenários e leitura', () => {
  const L = load({ today: '2026-12-27' });
  const c = serieSintetica('momentum', 3, 600);
  const datas = c.map((_, i) => L.U.addDays('2024-01-01', i));
  const a = L.Quant.analisar({ datas, c }, { noticias: [{ titulo: 'Lucro recorde', ts: Date.parse('2026-12-26') }], hojeMs: Date.parse('2026-12-27'), eventos: [{ peso: 2 }] });
  assert.ok(a.score >= -100 && a.score <= 100);
  assert.ok(a.fatores.some(f => f.id === 'noticias'));
  assert.ok(a.fatores.some(f => f.id === 'eventos'));
  assert.strictEqual(a.cenarios.length, 3);
  assert.ok(a.cenarios[0].p10 < a.cenarios[0].p50 && a.cenarios[0].p50 < a.cenarios[0].p90);
  assert.ok(a.leitura.texto.length > 20);
  assert.strictEqual(a.graf.c.length, 260);
});

// ── Mercado (parsers) ────────────────────────────────────
test('normalizar tickers: B3, FII, ETF, BDR, EUA, cripto, índices', () => {
  const L = load({ today: '2026-12-27' });
  const n = q => L.Mercado.normalizar(q);
  assert.strictEqual(n('petr4').yahoo, 'PETR4.SA');
  assert.strictEqual(n('PETR4').classe, 'acao');
  assert.strictEqual(n('hglg11').classe, 'fii');
  assert.strictEqual(n('IVVB11').classe, 'etf');
  assert.strictEqual(n('AAPL34').classe, 'bdr');
  assert.strictEqual(n('AAPL').classe, 'exterior');
  assert.strictEqual(n('bitcoin').ticker, 'BTC');
  assert.strictEqual(n('BTC').yahoo, 'BTC-USD');
  assert.strictEqual(n('ibov').yahoo, '^BVSP');
  assert.strictEqual(n('dolar').yahoo, 'BRL=X');
});

test('parsers: Yahoo (com dividendos), BCB e RSS do Google Notícias', () => {
  const L = load({ today: '2026-12-27' });
  const y = L.Mercado.parseYahoo(yahooJson('ITSA4.SA', '2026-12-21', [12.5, 12.7, 12.82], { events: { dividends: { '1': { amount: 0.024, date: 1797944400 } } } }));
  assert.strictEqual(JSON.stringify(y.datas), JSON.stringify(['2026-12-21', '2026-12-22', '2026-12-23']));
  assert.strictEqual(y.c[2], 12.82);
  assert.strictEqual(y.div.length, 1);
  const b = L.Mercado.parseBcb('[{"data":"17/12/2026","valor":"0.050788"},{"data":"18/12/2026","valor":"13.75"}]');
  assert.strictEqual(JSON.stringify(b), JSON.stringify([{ data: '2026-12-17', valor: 0.050788 }, { data: '2026-12-18', valor: 13.75 }]));
  const rss = '<rss><channel><item><title>Petrobras sobe 3% &amp; paga dividendos - Money Times</title><link>https://noticias.example/1</link><pubDate>Thu, 24 Dec 2026 11:00:00 GMT</pubDate><source url="https://noticias.example">Money Times</source></item></channel></rss>';
  const n = L.Mercado.parseRss(rss);
  assert.strictEqual(n[0].titulo, 'Petrobras sobe 3% & paga dividendos');
  assert.strictEqual(n[0].fonte, 'Money Times');
  assert.strictEqual(n[0].ts, Date.parse('Thu, 24 Dec 2026 11:00:00 GMT'));
});

// ── Carteira ─────────────────────────────────────────────
test('carteira: preço médio, venda com resultado realizado, compra retroativa pelo fechamento do dia', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 10 + i * 0.5);   // 10 → 24,5
  const http = {};
  const L0 = load({ today: '2026-12-27' });
  http[L0.Mercado.urlYahoo('PETR4.SA', '1y')] = { code: 200, text: yahooJson('PETR4.SA', '2026-11-16', closes) };
  http[L0.Mercado.urlYahoo('^BVSP', '1y')] = { code: 200, text: yahooJson('^BVSP', '2026-11-16', closes.map(c => c * 1000)) };
  const L = load({ today: '2026-12-27', http });
  const ok = (a, p) => { const r = L.Api.call(a, p); assert.ok(r.ok, a + ': ' + r.erro); return r.data; };
  // 1ª compra sem preço: usa o fechamento de 16/11 (10,00)
  const m1 = ok('inv.mov.salvar', { Ticker: 'petr4', Tipo: 'compra', Data: '2026-11-16', Quantidade: 100 });
  assert.strictEqual(m1.Preco, 10);
  ok('inv.mov.salvar', { Ticker: 'PETR4', Tipo: 'compra', Data: '2026-11-20', Quantidade: 100, Preco: 12, Taxas: 0 });
  ok('inv.mov.salvar', { Ticker: 'PETR4', Tipo: 'venda', Data: '2026-12-01', Quantidade: 50, Preco: 16 });
  const c = ok('inv.carteira', {});
  const p = c.posicoes[0];
  assert.strictEqual(p.quantidade, 150);
  near(p.precoMedio, 11);
  near(p.realizado, 50 * (16 - 11));
  near(p.preco, 24.5);
  near(p.valor, 150 * 24.5);
  near(p.variacaoDesdeInicioPct, (24.5 / 10 - 1) * 100);
  assert.ok(c.historico.pontos.length > 5);
  assert.strictEqual(L.Db.all('INV_Snapshots').length, 1);
});

test('renda fixa: CDB % do CDI rende pelos dias úteis e calcula IR regressivo', () => {
  const L = load({ today: '2026-12-27' });
  const cdi = {};
  for (let d = '2026-01-01'; d <= '2026-12-31'; d = L.U.addDays(d, 1)) cdi[d] = 0.05;
  const ativos = [{ ID: 'a', Ticker: 'CDB X', Classe: 'rendafixa', Indexador: 'CDI', Taxa: 110 }];
  const movs = [{ ID: 'm', AtivoID: 'a', Data: '2026-12-01', Tipo: 'aporte', Valor: 1000 }];
  const pos = L.Invest.posicoes(ativos, movs, {}, { cdi }, '2026-12-11');
  const fer = L.U.feriadosEntre('2026-01-01', '2026-12-31');
  const du = L.U.diasUteis('2026-12-01', '2026-12-11', fer);
  near(pos[0].valor, 1000 * Math.pow(1 + 0.05 / 100 * 1.1, du), 0.01);
  near(pos[0].irEstimado, (pos[0].valor - 1000) * 0.225, 0.01);
});

test('histórico da carteira: rentabilidade por cotas = variação do preço com um único aporte', () => {
  const L = load({ today: '2026-12-27' });
  const datas = [], c = [];
  for (let d = '2026-12-01', i = 0; d <= '2026-12-10'; d = L.U.addDays(d, 1), i++) { datas.push(d); c.push(100 + i); }
  const h = L.Invest.historico([{ ID: 'a', Ticker: 'X', Classe: 'acao', Moeda: 'BRL' }], [{ AtivoID: 'a', Data: '2026-12-01', Tipo: 'compra', Quantidade: 10, Preco: 100 }], { X: { datas, c } }, {}, '2026-12-10');
  near(h.rentabilidadePct, 9, 1e-6);
  near(h.valor, 1090);
});

// ── Planos ───────────────────────────────────────────────
test('financiamento SAC e Price (sem TR e sem seguros) batem com a fórmula', () => {
  const L = load({ today: '2026-12-27' });
  const base = { valorImovel: 300000, entrada: 60000, prazoMeses: 360, taxaAnual: 12, trMensal: 0, mipPct: 0.0000001, dfiPct: 0, taxaAdm: 0, itbiPct: 3, cartorioPct: 1, avaliacao: 3000 };
  const i = Math.pow(1.12, 1 / 12) - 1;
  const sac = L.Planos.financiamento(Object.assign({ sistema: 'SAC' }, base));
  near(sac.primeira, 240000 / 360 + 240000 * i, 0.05);
  assert.ok(sac.ultima < sac.primeira);
  near(sac.custosCompra, 9000 + 3000 + 3000);
  const price = L.Planos.financiamento(Object.assign({ sistema: 'PRICE' }, base));
  near(price.primeira, L.Planos.pmt(240000, i, 360), 0.05);
  near(price.ultima, price.primeira, 0.05);
  assert.ok(price.totalJuros > sac.totalJuros);
  near(price.cetAnualPct, 12, 0.05);
  // amortizar com FGTS a cada 24 meses reduz o prazo
  const extra = L.Planos.financiamento(Object.assign({ sistema: 'SAC', amortExtra: 10000, amortCadaMeses: 24, amortModo: 'prazo' }, base));
  assert.ok(extra.meses < 360);
  assert.ok(extra.totalJuros < sac.totalJuros);
});

test('financiamento: veredito "cabe no bolso" usa a renda e as despesas', () => {
  const L = load({ today: '2026-12-27' });
  const f = L.Planos.financiamento({ valorImovel: 250000, entrada: 50000, prazoMeses: 360, rendaLiquida: 3500, rendaBruta: 4000, despesasFixas: 1500 });
  assert.ok(['nao', 'apertado'].indexOf(f.veredito.id) >= 0);
  const g = L.Planos.financiamento({ valorImovel: 150000, entrada: 60000, prazoMeses: 360, rendaLiquida: 9000, rendaBruta: 11000, despesasFixas: 2000 });
  assert.strictEqual(g.veredito.id, 'cabe');
});

test('meta de poupança e à vista × parcelado', () => {
  const L = load({ today: '2026-12-27' });
  const m = L.Planos.meta({ valorAlvo: 12000, prazoMeses: 12, taxaAnual: 0 });
  near(m.aporteMensal, 1000);
  const a = L.Planos.aVistaOuParcelado({ preco: 1000, descontoPct: 10, parcelas: 10, rendimentoAnual: 12 });
  assert.strictEqual(a.melhor, 'avista');
  const b = L.Planos.aVistaOuParcelado({ preco: 1000, descontoPct: 1, parcelas: 10, rendimentoAnual: 14 });
  assert.strictEqual(b.melhor, 'parcelado');
});

test('ideias: avaliação aponta risco e compara retorno com o CDI', () => {
  const L = load({ today: '2026-12-27' });
  const fin = { saldo: 2000, sobraMensal: 500, cdiAnual: 13.65, horasLivresSemana: 20, reserva: 0 };
  const boa = L.Planos.avaliarIdeia({ Titulo: 'Vender marmita congelada', Descricao: 'Fazer marmitas aos domingos e vender para colegas do trabalho e vizinhos, preço de 18 reais, custo de 9 reais por unidade.', Custo: 800, RetornoMensal: 600, HorasSemana: 5, Categoria: 'negocio' }, fin);
  const ruim = L.Planos.avaliarIdeia({ Titulo: 'Day trade alavancado', Descricao: 'Pegar empréstimo e fazer day trade com retorno garantido', Custo: 20000, RetornoMensal: 0 }, fin);
  assert.ok(boa.score > ruim.score);
  assert.ok(ruim.alertas.some(a => /emprestado|fácil/.test(a)));
  assert.ok(boa.numeros.roiAnualPct > 13.65);
  assert.ok(boa.proximosPassos.length >= 3);
});

// ── Vida ─────────────────────────────────────────────────
test('lançamento por texto entende frases comuns', () => {
  const L = load({ today: '2026-12-27' });   // domingo
  const i = t => L.Vida.interpretar(t, '2026-12-27');
  assert.strictEqual(JSON.stringify([i('paguei 120 de luz').acao, i('paguei 120 de luz').Valor, i('paguei 120 de luz').Categoria]), JSON.stringify(['pagar', 120, 'Contas da casa']));
  assert.strictEqual(i('gastei 35,90 no uber ontem').Data, '2026-12-26');
  assert.strictEqual(i('gastei 35,90 no uber ontem').Valor, 35.9);
  assert.strictEqual(i('recebi 1.500 do freela').Valor, 1500);
  assert.strictEqual(i('conta 89,90 internet dia 15').Vencimento, '2027-01-15');
  assert.strictEqual(i('lembrar de renovar a CNH sexta').Data, '2027-01-01');
  assert.strictEqual(i('lembrar de renovar a CNH sexta').Titulo, 'renovar a CNH');
  assert.strictEqual(JSON.stringify(i('comprar leite, pão e café').Itens), JSON.stringify(['leite', 'pão', 'café']));
  assert.strictEqual(i('peso 78,4').Valor, 78.4);
  assert.strictEqual(i('dormi 6h30').Valor, 6.5);
  assert.strictEqual(i('ponto 21:50 06:57').Marcacoes, '21:50 06:57');
  assert.strictEqual(i('ponto ontem folga').Tipo, 'folga');
  assert.strictEqual(i('ideia: app de caronas do turno').acao, 'ideia');
  assert.strictEqual(i('blá blá'), null);
});

test('executar comando: paga a conta certa e dá para desfazer', () => {
  const L = load({ today: '2026-12-27' });
  const ok = (a, p) => { const r = L.Api.call(a, p); assert.ok(r.ok, a + ': ' + r.erro); return r.data; };
  ok('contas.salvar', { Descricao: 'Conta de luz', Valor: 187.3, Vencimento: '2027-01-05' });
  const r = ok('cmd.executar', { texto: 'paguei 100 de luz' });
  assert.ok(/Conta de luz/.test(r.resumo));
  assert.strictEqual(L.Db.all('FIN_Pagamentos').length, 1);
  ok('cmd.desfazer', { desfazer: r.desfazer });
  assert.strictEqual(L.Db.all('FIN_Pagamentos').length, 0);
  const g = ok('cmd.executar', { texto: 'gastei 42 no mercado' });
  assert.strictEqual(L.Db.all('FIN_Gastos')[0].Categoria, 'Mercado');
  assert.ok(g.ok);
  assert.strictEqual(ok('cmd.executar', { texto: 'qual meu saldo?' }).entendeu, false);
});

test('hábitos: sequência diária, semanal e taxa de 30 dias', () => {
  const L = load({ today: '2026-12-27' });
  const d = n => L.U.addDays('2026-12-27', -n);
  const h = L.Vida.habito({ ID: 'h', Nome: 'Ler', MetaSemana: 7 }, [d(1), d(2), d(3), d(5)], '2026-12-27');
  assert.strictEqual(h.sequencia, 3);           // hoje ainda não feito: conta até ontem
  assert.strictEqual(h.feitoHoje, false);
  const s = L.Vida.habito({ ID: 'h', Nome: 'Treino', MetaSemana: 3 }, [d(0), d(2), d(4), d(7), d(9), d(11)], '2026-12-27');
  assert.ok(s.sequencia >= 1);
  assert.strictEqual(h.grade.length, 112);
});

test('saúde: tendência do peso por semana e metas com ritmo', () => {
  const L = load({ today: '2026-12-27' });
  const regs = Array.from({ length: 8 }, (_, k) => ({ Tipo: 'peso', Data: L.U.addDays('2026-12-27', -7 * (7 - k)), Valor: 82 - 0.5 * k }));
  const m = L.Vida.medida('peso', regs, '2026-12-27');
  near(m.tendencia.porSemana, -0.5, 1e-9);
  near(m.ultimo.valor, 78.5);
  const meta = L.Vida.meta({ ID: 'x', Titulo: 'Reserva', Alvo: 10000, Inicial: 0, Prazo: '2027-12-27', CriadoEm: '2026-12-27' }, 2500, '2026-12-27');
  assert.strictEqual(meta.pct, 25);
  assert.strictEqual(meta.ritmo.status, 'no ritmo');
});

test('agenda junta contas, previsões de salário e 13º', () => {
  const L = load({ today: '2026-11-20' });
  const ok = (a, p) => { const r = L.Api.call(a, p); assert.ok(r.ok, a + ': ' + r.erro); return r.data; };
  ok('salario.config.salvar', CFG_PLANILHA);
  ok('contas.salvar', { Descricao: 'Internet', Valor: 100, Vencimento: '2026-11-25' });
  ok('itens.salvar', { Modulo: 'tarefas', Titulo: 'Renovar CNH', Data: '2026-11-28' });
  const ag = ok('agenda', { dias: 40 });
  const tipos = ag.itens.map(i => i.titulo);
  assert.ok(tipos.some(t => /Internet/.test(t)));
  assert.ok(tipos.some(t => /Renovar CNH/.test(t)));
  assert.ok(tipos.some(t => /13º 2026 — 1ª parcela/.test(t)));
  assert.ok(tipos.some(t => /Salário 11\/2026/.test(t)));
});

test('compras com preço viram gasto e tarefas que repetem pulam de data', () => {
  const L = load({ today: '2026-12-27' });
  const ok = (a, p) => { const r = L.Api.call(a, p); assert.ok(r.ok, a + ': ' + r.erro); return r.data; };
  const a = ok('itens.salvar', { Modulo: 'compras', Titulo: 'Café', Valor: 18.9 });
  const b = ok('itens.salvar', { Modulo: 'compras', Titulo: 'Arroz', Valor: 25 });
  ok('itens.alternar', { ID: a.ID }); ok('itens.alternar', { ID: b.ID });
  const g = ok('itens.comprasGasto', {});
  near(g.gasto.Valor, 43.9);
  assert.strictEqual(L.Db.all('LIFE_Itens').length, 0);
  const t = ok('itens.salvar', { Modulo: 'tarefas', Titulo: 'Pagar fatura', Data: '2026-12-27', Repetir: 'mensal' });
  const t2 = ok('itens.alternar', { ID: t.ID });
  assert.strictEqual(t2.Data, '2027-01-27');
  assert.strictEqual(t2.Feito, false);
});

test('férias registradas viram receita prevista e saem do salário do mês', () => {
  const L = load({ today: '2026-12-27' });
  const ok = (a, p) => { const r = L.Api.call(a, p); assert.ok(r.ok, a + ': ' + r.erro); return r.data; };
  ok('salario.config.salvar', Object.assign({}, CFG_PLANILHA, { salarioProporcionalHoras: false, variaveisMesSeguinte: false }));
  const r = ok('ferias.salvar', { Inicio: '2027-03-01', Dias: 30 });
  assert.strictEqual(r.simulacao.dataPagamento, '2027-02-26');
  const rec = L.Db.all('FIN_Receitas').find(x => /^FER:/.test(x.Origem));
  near(rec.Previsto, r.simulacao.liquido);
  const f = ok('salario.calcular', { comp: '2027-03' }).folha;
  assert.strictEqual(f.diasFerias, 30);
  const b = ok('beneficios', {});
  assert.strictEqual(b.registradas.length, 1);
});
