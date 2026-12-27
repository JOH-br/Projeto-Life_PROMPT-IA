const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const novo = () => load({ today: '2026-12-27' });
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return r.data;
};
const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol || 0.01), (msg || '') + ' ' + a + ' ≠ ' + b);

test('Price e SAC: parcelas e saldo zerado', () => {
  const L = novo();
  const price = L.Credito.cronograma({ Tipo: 'emprestimo', Sistema: 'PRICE', Valor: 10000, TaxaMes: 2, Prazo: 12, Inicio: '2027-01' });
  assert.equal(price.length, 12);
  perto(price[0].parcela, 945.60, 0.01, 'PMT');
  perto(price[0].juros, 200);
  assert.equal(price[11].saldo, 0);
  const sac = L.Credito.cronograma({ Tipo: 'financiamento', Sistema: 'SAC', Valor: 12000, TaxaMes: 1, Prazo: 12, Inicio: '2027-01', Encargos: 25 });
  perto(sac[0].parcela, 1000 + 120 + 25);
  perto(sac[11].parcela, 1000 + 10 + 25);
  assert.equal(sac[11].saldo, 0);
});

test('amortização extra: reduzir prazo economiza mais que reduzir parcela', () => {
  const L = novo();
  const c = { Tipo: 'emprestimo', Sistema: 'PRICE', Valor: 10000, TaxaMes: 2, Prazo: 24, Inicio: '2027-01' };
  const s = L.Credito.simularAmortizacao(c, 3000, '2027-03', { hojeComp: '2027-01', cdiAnualPct: 14 });
  assert.ok(s.prazo.mesesAMenos >= 6, 'prazo caiu ' + s.prazo.mesesAMenos);
  perto(s.prazo.novaParcela, s.prazo.parcelaAntes, 0.02, 'parcela mantida');
  assert.equal(s.parcela.mesesAMenos, 0);
  assert.ok(s.parcela.novaParcela < s.parcela.parcelaAntes - 100);
  assert.ok(s.prazo.economia > s.parcela.economia && s.parcela.economia > 0);
  assert.equal(s.melhor, 'prazo');
  assert.equal(s.veredito.id, 'amortizar');   // 26,8% a.a. > CDI líquido
  // SAC reduzindo prazo mantém a amortização
  const sac = L.Credito.cronograma({ Tipo: 'financiamento', Sistema: 'SAC', Valor: 12000, TaxaMes: 1, Prazo: 12, Inicio: '2027-01', Amortizacoes: JSON.stringify([{ comp: '2027-02', valor: 3000, modo: 'prazo' }]) });
  assert.equal(sac.length, 9);
  perto(sac[2].amortizacao, 1000);
});

test('taxa descoberta pela parcela e taxa ao ano', () => {
  const L = novo();
  const s = api(L, 'credito.simular', { Tipo: 'emprestimo', Valor: 10000, Prazo: 12, ParcelaInformada: 945.60, Inicio: '2027-01' });
  perto(s.contrato.TaxaMes, 2, 0.001);
  const a = api(L, 'credito.simular', { Tipo: 'financiamento', Valor: 100000, Prazo: 120, TaxaMes: 12, TaxaUnidade: 'aa', Inicio: '2027-01' });
  perto(a.contrato.TaxaMes, 0.948879, 0.0001);
});

test('consórcio: parcela, reajuste, lance embutido e custo pela data da carta', () => {
  const L = novo();
  const c = { Tipo: 'consorcio', Valor: 100000, Prazo: 100, TaxaAdm: 15, FundoReserva: 2, Reajuste: 0, Inicio: '2027-01' };
  const ls = L.Credito.cronograma(c);
  assert.equal(ls.length, 100);
  perto(ls[0].parcela, 1170);
  const cedo = L.Credito.custoConsorcio(c, 1), tarde = L.Credito.custoConsorcio(c, 100);
  assert.ok(cedo.taxaAnualPct > 0 && tarde.taxaAnualPct < 0, cedo.taxaAnualPct + ' / ' + tarde.taxaAnualPct);
  const r = L.Credito.cronograma(Object.assign({}, c, { Reajuste: 5 }));
  perto(r[12].parcela, 1170 * 1.05, 0.05, 'reajuste no 13º mês');
  const emb = L.Credito.cronograma(Object.assign({}, c, { Contemplacao: '2027-06', Amortizacoes: [{ comp: '2027-06', valor: 25000, modo: 'prazo', tipo: 'lanceEmbutido' }] }));
  const m6 = emb.find(l => l.comp === '2027-06');
  perto(m6.credito, 75000, 0.01, 'carta menos o lance embutido');
  assert.ok(emb.length < 100);
  perto(emb[6].parcela, 1170, 0.01, 'parcela mantida reduzindo prazo');
  const sim = L.Credito.simularAmortizacao(c, 5000, '2027-03', { hojeComp: '2027-01', cdiAnualPct: 14 });
  assert.equal(sim.veredito.id, 'consorcio');
});

test('contrato gera as contas, amortização encurta o prazo e entra no saldo', () => {
  const L = novo();
  const c = api(L, 'credito.salvar', { Tipo: 'emprestimo', Nome: 'Consignado', Sistema: 'PRICE', Valor: 6000, TaxaMes: 1.8, Prazo: 24, Inicio: '2027-01', Dia: 10 });
  let contas = L.Db.all('FIN_Contas').filter(x => x.RecorrenciaID === 'ct:' + c.ID);
  assert.equal(contas.length, L.Svc.config().horizonteMeses - 1, 'contas geradas até o horizonte');
  assert.equal(contas[0].Parcela, '1/24');
  const antes = L.Svc.saldoAtual().valor;
  const r = api(L, 'credito.amortizar', { ID: c.ID, Valor: 2000, Data: '2027-02-15', modo: 'prazo' });
  assert.ok(r.resumo.total < 24);
  contas = L.Db.all('FIN_Contas').filter(x => x.RecorrenciaID === 'ct:' + c.ID).sort((a, b) => (a.Competencia < b.Competencia ? -1 : 1));
  assert.equal(contas[0].Parcela, '1/' + r.resumo.total);
  assert.ok(contas.length <= r.resumo.total);
  perto(L.Svc.saldoAtual().valor, antes - 2000, 0.01, 'amortização sai do saldo');
  // a sobra mensal enxerga a parcela do contrato
  const cap = L.Svc.capacidade();
  assert.ok(cap.contratos > 0);
  const lst = api(L, 'credito.listar');
  assert.equal(lst.lista[0].Amortizacoes.length, 1);
  api(L, 'credito.amortizacao.desfazer', { ID: c.ID, amortId: lst.lista[0].Amortizacoes[0].id });
  const depois = api(L, 'credito.listar');
  assert.equal(depois.lista[0].resumo.total, 24);
  perto(L.Svc.saldoAtual().valor, antes, 0.01, 'desfazer devolve');
  api(L, 'credito.excluir', { ID: c.ID });
  assert.equal(L.Db.all('FIN_Contas').filter(x => x.RecorrenciaID === 'ct:' + c.ID).length, 0);
});

test('consórcio × financiamento × juntar', () => {
  const L = novo();
  const r = api(L, 'credito.comparar', { valor: 80000, entrada: 0, prazo: 60, taxaFinAnual: 22, taxaAdm: 16, fundo: 2, reajuste: 4, contemplacaoMes: 30 });
  assert.ok(r.financiamento.total > r.consorcio.total);
  assert.equal(r.consorcio.temBemNoMes, 30);
  assert.ok(r.juntar.meses > 0 && r.juntar.meses < 60);
  assert.ok(/consórcio/.test(r.resumo));
});
