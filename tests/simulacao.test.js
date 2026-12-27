/**
 * "E se eu tivesse mantido?" (carteira simulada) e contrato com a parcela do contrato fixa.
 * Valores fictícios.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol === undefined ? 0.01 : tol), (msg || '') + ' ' + a + ' ≠ ' + b);
const igual = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return r.data;
};

/** Yahoo v8/chart com fechamentos em dias úteis de `ini` até `fim` (preços ajustados), proventos e desdobramentos. */
function yahoo(symbol, ini, fim, preco, eventos) {
  const ts = [], closes = [];
  for (let d = new Date(ini + 'T13:00:00Z'); d.toISOString().slice(0, 10) <= fim; d = new Date(d.getTime() + 864e5)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    ts.push(Math.floor(d.getTime() / 1000));
    closes.push(preco(d.toISOString().slice(0, 10)));
  }
  const t = iso => Math.floor(new Date(iso + 'T13:00:00Z').getTime() / 1000);
  const ev = { dividends: {}, splits: {} };
  (eventos.div || []).forEach(([d, v]) => { ev.dividends[t(d)] = { amount: v, date: t(d) }; });
  (eventos.splits || []).forEach(([d, n, m]) => { ev.splits[t(d)] = { date: t(d), numerator: n, denominator: m, splitRatio: n + ':' + m }; });
  return JSON.stringify({ chart: { result: [{
    meta: { currency: 'BRL', symbol, longName: 'Empresa Exemplo', gmtoffset: -10800, regularMarketPrice: closes[closes.length - 1], regularMarketTime: ts[ts.length - 1] + 3600 },
    timestamp: ts, events: ev,
    indicators: { quote: [{ close: closes, open: closes, high: closes, low: closes, volume: closes.map(() => 1000) }] }
  }], error: null } });
}

// XPTO3: R$ 20 antes do desdobramento 2:1 de 02/06/2025 (R$ 10 ajustado), R$ 15 no último pregão.
const XPTO = yahoo('XPTO3.SA', '2016-01-04', '2026-12-24', d => (d >= '2026-12-24' ? 15 : 10), { div: [['2024-06-03', 0.25], ['2025-09-01', 0.5]], splits: [['2025-06-02', 2, 1]] });
const http = u => {
  if (/chart\/XPTO3\.SA/.test(u)) return { code: 200, text: XPTO };
  if (/chart\//.test(u)) return { code: 404, text: '{"chart":{"result":null,"error":{"description":"No data found"}}}' };
  return { code: 0, text: '' };   // BCB fora: CDI usa a taxa padrão
};
const novo = () => load({ today: '2026-12-27', http });

test('parser do Yahoo lê os desdobramentos', () => {
  const L = novo();
  const s = L.Mercado.parseYahoo(XPTO);
  igual(s.splits, [{ data: '2025-06-02', fator: 2, texto: '2:1' }]);
  assert.equal(L.SimCarteira.fatorSplits(s, '2024-01-01', '2026-12-27'), 2);
  assert.equal(L.SimCarteira.fatorSplits(s, '2025-07-01', '2026-12-27'), 1);
});

test('datas do que a pessoa lembra: ano, mês/ano, dia', () => {
  const L = novo();
  assert.equal(L.SimCarteira.data('2021'), '2021-01-01');
  assert.equal(L.SimCarteira.data('3/2021'), '2021-03-01');
  assert.equal(L.SimCarteira.data('2021-03'), '2021-03-01');
  assert.equal(L.SimCarteira.data('15/03/2021'), '2021-03-15');
  assert.equal(L.SimCarteira.data('ontem'), '');
  // data num sábado (06/01) → o pregão seguinte (segunda, 08/01); antes do histórico → nada
  const s = L.Mercado.parseYahoo(XPTO);
  assert.equal(L.SimCarteira.pregaoDesde(s, '2024-01-01').data, '2024-01-01');
  assert.equal(L.SimCarteira.pregaoDesde(s, '2024-01-06').data, '2024-01-08');
  assert.equal(L.SimCarteira.pregaoDesde(s, '2010-01-01'), null);
});

test('e se eu tivesse mantido: preço pago, total + data, sem data e venda', () => {
  const L = novo();
  api(L, 'inv.sim.salvar', { Ticker: 'xpto3', Qtd: 100, PrecoPago: 20, Data: '2024' });            // A
  api(L, 'inv.sim.salvar', { Ticker: 'XPTO3', TotalPago: 1000, Data: '03/2024' });                // B
  api(L, 'inv.sim.salvar', { Ticker: 'XPTO3', Qtd: 10, PrecoPago: 12, TotalVenda: 130, DataVenda: '2025' }); // C
  api(L, 'inv.sim.salvar', { Ticker: 'NADA9', Qtd: 1, PrecoPago: 5 });                            // D
  const r = api(L, 'inv.sim');
  const [a, b, c, d] = r.linhas;
  // A: comprou 100 a R$ 20 antes do 2:1 → 200 hoje a R$ 15, + proventos (ajustados) 0,75 × 200
  assert.equal(a.qtdHoje, 200);
  assert.equal(a.investido, 2000);
  assert.equal(a.valorHoje, 3000);
  assert.equal(a.proventos, 150);
  assert.equal(a.resultado, 1150);
  assert.ok(a.seCdi > 2000, 'CDI desde 2024');
  // B: sem preço → fechamento de 01/03/2024 (10 ajustado = 20 da época) → 50 ações → 100 hoje
  assert.equal(b.precoCompra, 20);
  assert.equal(b.qtd, 50);
  assert.equal(b.qtdHoje, 100);
  assert.equal(b.valorHoje, 1500);
  assert.equal(b.proventos, 75);
  assert.match(b.origemPreco, /fechamento de 01\/03\/2024/);
  // C: sem data → sem proventos/CDI, com aviso do desdobramento; vendeu por 130
  assert.equal(c.valorHoje, 150);
  assert.equal(c.proventos, null);
  assert.equal(c.seCdi, undefined);
  assert.ok(c.avisoSplits && /2:1/.test(c.avisoSplits[0]));
  assert.equal(c.venda.diferenca, 20);
  assert.ok(c.venda.vendaNoCdi > 130);
  // D: ticker que não existe vira erro só na linha
  assert.match(d.erro, /NADA9/);
  assert.equal(r.totais.investido, 2000 + 1000 + 120);
  assert.equal(r.totais.totalHoje, 3000 + 150 + 1500 + 75 + 150);
  assert.ok(r.leitura.some(x => /desdobramento/.test(x)));
});

test('carteira simulada: validação, edição, exclusão e watchlist', () => {
  const L = novo();
  assert.throws(() => L.Svc.salvarItemSim({ Ticker: 'XPTO3', PrecoPago: 10 }), /quantidade ou o total/);
  assert.throws(() => L.Svc.salvarItemSim({ Ticker: 'XPTO3', Qtd: 10 }), /preço pago/);
  assert.throws(() => L.Svc.salvarItemSim({ Ticker: 'XPTO3', Qtd: 10, Data: 'semana passada' }), /Data não entendida/);
  L.Db.insert('MKT_Watchlist', { Ticker: 'XPTO3' });
  L.Db.insert('MKT_Watchlist', { Ticker: 'ABCD4' });
  assert.deepEqual(Array.from(api(L, 'inv.sim').watchFaltando), ['XPTO3', 'ABCD4']);
  const it = api(L, 'inv.sim.salvar', { Ticker: 'XPTO3', Qtd: 10, PrecoPago: 12 });
  assert.deepEqual(Array.from(api(L, 'inv.sim').watchFaltando), ['ABCD4']);
  api(L, 'inv.sim.salvar', { id: it.id, Ticker: 'XPTO3', Qtd: 20, PrecoPago: 12 });
  assert.equal(L.Svc.itensSim().length, 1);
  assert.equal(api(L, 'inv.sim').linhas[0].valorHoje, 300);
  api(L, 'inv.sim.excluir', { id: it.id });
  assert.equal(L.Svc.itensSim().length, 0);
});

test('empréstimo antigo: a parcela do contrato fica exata e "já paguei N" acha o início', () => {
  const L = load({ today: '2026-12-27' });
  const c = api(L, 'credito.salvar', { Tipo: 'emprestimo', Nome: 'Empréstimo X', Valor: 8000, TaxaMes: 3.5, Prazo: 24, ParcelaInformada: 540, ParcelasPagas: 6, Dia: 5, Sistema: 'PRICE' });
  assert.equal(c.Inicio, '2026-06');
  assert.equal(c.Parcela, 540);
  const ls = L.Credito.cronograma(c);
  assert.equal(ls.length, 24);
  ls.slice(0, 23).forEach(l => assert.equal(l.parcela, 540));
  perto(ls[23].parcela, 540, 0.05, 'última');
  assert.equal(ls[23].saldo, 0);
  const r = L.Credito.resumo(c, '2026-12');
  assert.equal(r.pagas, 6);
  assert.equal(r.parcelaAtual, 540);
  // 540 × 24 a 3,5% a.m. = 8.671,54 financiados: 671,54 de IOF/seguro sobre os 8.000 recebidos
  perto(r.valorFinanciado, 540 * (1 - Math.pow(1.035, -24)) / 0.035, 0.01);
  perto(r.financiadoExtra, r.valorFinanciado - 8000, 0.01);
  assert.ok(r.cetMesPct > 3.5 && r.cetMesPct < 5, 'CET ' + r.cetMesPct);
  // só a parcela (sem taxa): a taxa sai dela e não há diferença a explicar
  const d = api(L, 'credito.salvar', { Tipo: 'emprestimo', Nome: 'Só parcela', Valor: 8000, Prazo: 24, ParcelaInformada: 540, Sistema: 'PRICE' });
  const rd = L.Credito.resumo(d, '2026-12');
  assert.ok(d.TaxaMes > 4 && d.TaxaMes < 5, 'taxa ' + d.TaxaMes);
  assert.equal(rd.financiadoExtra, undefined);
  perto(rd.parcelaAtual, 540, 0.01);
  // sem parcela informada continua como antes
  const e = api(L, 'credito.salvar', { Tipo: 'emprestimo', Nome: 'Normal', Valor: 10000, TaxaMes: 2, Prazo: 12, Sistema: 'PRICE' });
  perto(L.Credito.resumo(e, '2026-12').parcelaAtual, 945.60, 0.01);
  assert.throws(() => L.Svc.normalizarContrato({ Tipo: 'emprestimo', Valor: 1000, TaxaMes: 2, Prazo: 10, ParcelasPagas: 10 }), /todas as parcelas/);
});
