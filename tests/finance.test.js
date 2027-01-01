const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const novo = () => load({ today: '2026-12-26' });
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return r.data;
};

test('pagamento parcial e depois o restante', () => {
  const L = novo();
  const c = api(L, 'contas.salvar', { Descricao: 'Luz', Valor: '200,00', Vencimento: '2027-01-10', Categoria: 'Contas da casa' });
  let e = api(L, 'contas.pagar', { ContaID: c.ID, Valor: 50, Data: '2026-12-26' });
  assert.equal(e.pago, 50);
  assert.equal(e.restante, 150);
  assert.equal(e.status, 'parcial');
  assert.throws(() => { const r = L.Api.call('contas.pagar', { ContaID: c.ID, Valor: 151 }); if (!r.ok) throw new Error(r.erro); }, /maior que o restante/);
  e = api(L, 'contas.pagar', { ContaID: c.ID, Data: '2026-12-27' }); // sem valor = restante
  assert.equal(e.status, 'paga');
  assert.equal(e.adiantada, true);
  assert.equal(e.pagamentos.length, 2);
});

test('conta vencida', () => {
  const L = novo();
  api(L, 'contas.salvar', { Descricao: 'Internet', Valor: 100, Vencimento: '2026-12-20' });
  const l = api(L, 'contas.listar', {});
  assert.equal(l.contas[0].status, 'vencida');
  assert.equal(l.contas[0].diasParaVencer, -6);
});

test('parcelamento 10x começando em out/2026 gera só do mês atual em diante', () => {
  const L = novo();
  api(L, 'config.salvar', { horizonteMeses: 3 });
  const r = api(L, 'recorrencias.salvar', { Descricao: 'Celular', Valor: 150, Dia: 15, Tipo: 'parcelada', Parcelas: 10, Inicio: '2026-10' });
  const l = api(L, 'contas.listar', {});
  const geradas = l.contas.filter(c => c.RecorrenciaID === r.ID);
  // dez (dia 15) já passou no dia do cadastro (26/12) → não gera; jan e fev sim
  assert.deepEqual([...geradas.map(c => c.Parcela)], ['4/10', '5/10']);
  assert.equal(geradas[0].Vencimento, '2027-01-15');
  const saldo = l.recorrencias.find(x => x.ID === r.ID).saldo;
  assert.equal(saldo.pagas, 3);          // out, nov e dez, anteriores ao cadastro
  assert.equal(saldo.emAberto, 7 * 150);
  // rodar de novo não duplica
  api(L, 'contas.listar', {});
  assert.equal(L.Db.all('FIN_Contas').length, 2);
});

test('recorrência fixa com dia 31 cai no último dia de fevereiro', () => {
  const L = novo();
  api(L, 'config.salvar', { horizonteMeses: 4 });
  api(L, 'recorrencias.salvar', { Descricao: 'Aluguel', Valor: 1200, Dia: 31, Tipo: 'fixa' });
  const venc = L.Db.all('FIN_Contas').map(c => c.Vencimento).sort();
  assert.deepEqual([...venc], ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
});

test('excluir recorrência apaga só as futuras sem pagamento', () => {
  const L = novo();
  api(L, 'config.salvar', { horizonteMeses: 3 });
  const r = api(L, 'recorrencias.salvar', { Descricao: 'Streaming', Valor: 40, Dia: 28, Tipo: 'assinatura' });
  const dez = L.Db.all('FIN_Contas').find(c => c.Competencia === '2026-12');
  api(L, 'contas.pagar', { ContaID: dez.ID });
  const res = api(L, 'recorrencias.excluir', { ID: r.ID });
  assert.equal(res.removidas, 2);
  assert.equal(L.Db.all('FIN_Contas').length, 1);
});

test('saldo atual desconta pagamentos e gastos feitos depois de informado', () => {
  const L = novo();
  api(L, 'saldo.definir', { valor: 1000 });
  const c = api(L, 'contas.salvar', { Descricao: 'Água', Valor: 80, Vencimento: '2027-01-05' });
  api(L, 'contas.pagar', { ContaID: c.ID, Valor: 80 });
  api(L, 'gastos.salvar', { Valor: 20, Categoria: 'Mercado' });
  const rec = api(L, 'receitas.salvar', { Descricao: 'Pix', Previsto: 50, Data: '2026-12-26' });
  api(L, 'receitas.receber', { ID: rec.ID });
  assert.equal(api(L, 'saldo.atual').valor, 1000 - 80 - 20 + 50);
});

test('projeção acha o primeiro dia negativo e o mínimo', () => {
  const L = novo();
  api(L, 'saldo.definir', { valor: 500 });
  api(L, 'contas.salvar', { Descricao: 'Cartão', Valor: 800, Vencimento: '2027-01-02' });
  api(L, 'receitas.salvar', { Descricao: 'Salário', Previsto: 2500, Data: '2027-01-08' });
  const p = api(L, 'painel');
  assert.equal(p.projecao.primeiroNegativo, '2027-01-02');
  assert.equal(p.projecao.minimo.saldo, -300);
  assert.equal(p.projecao.saldoFinal, 2200);
  assert.equal(p.insights[0].nivel, 'alerta');
});

test('receita atrasada entra hoje na projeção e gera aviso', () => {
  const L = novo();
  api(L, 'saldo.definir', { valor: 100 });
  api(L, 'receitas.salvar', { Descricao: 'Vale', Previsto: 1000, Data: '2026-12-18' });
  api(L, 'contas.salvar', { Descricao: 'Boleto', Valor: 300, Vencimento: '2026-12-28' });
  const p = api(L, 'painel');
  assert.equal(p.projecao.pontos[0].saldo, 1100);
  assert.equal(p.projecao.minimo.saldo, 800);       // fim do dia 28, não o saldo antes do vale
  assert.ok(p.insights.some(i => /sem confirmação/.test(i.titulo)));
});

test('previsão de salário vira receita e não duplica', () => {
  const L = novo();
  api(L, 'salario.config.salvar', { salarioBase: 3000 });
  api(L, 'salario.previsao', { comp: '2026-12' });
  api(L, 'salario.previsao', { comp: '2026-12' });
  const rs = L.Db.all('FIN_Receitas');
  assert.equal(rs.length, 2);
  const adi = rs.find(r => r.Tipo === 'Adiantamento');
  assert.equal(adi.Previsto, 1200);
  assert.equal(adi.Data, '2026-12-18');
  assert.equal(rs.find(r => r.Tipo === 'Salário').Data, '2027-01-07');
});

test('importar ponto colado', () => {
  const L = novo();
  const r = api(L, 'ponto.importar', { texto: '01/12/2026 08:00 12:00 13:00 19:00\n2026-12-02 folga\nlixo' });
  assert.equal(r.importados, 2);
  assert.equal(r.erros.length, 1);
  const s = api(L, 'salario.calcular', { comp: '2026-12' });
  assert.equal(s.folha.totais.he, 120);
  assert.equal(s.folha.dias.find(d => d.data === '2026-12-02').tipo, 'folga');
});

test('holerite do RH alimenta a calibração', () => {
  const L = novo();
  api(L, 'salario.config.salvar', { salarioBase: 3000 });
  api(L, 'salario.holerite.salvar', { Competencia: '2026-11', LiquidoRH: 2780 });
  const s = api(L, 'salario.calcular', { comp: '2026-12' });
  assert.equal(s.calibracao.meses, 1);
  assert.ok(s.calibracao.fatorSugerido > 0.9 && s.calibracao.fatorSugerido < 1.1);
});

test('itens de tarefas', () => {
  const L = novo();
  const i = api(L, 'itens.salvar', { Modulo: 'tarefas', Titulo: 'Renovar CNH' });
  api(L, 'itens.alternar', { ID: i.ID });
  assert.equal(api(L, 'itens.listar', { modulo: 'tarefas' })[0].Feito, true);
  assert.equal(api(L, 'itens.limparFeitos', { modulo: 'tarefas' }), 1);
});

// ── Dívidas ────────────────────────────────────────────────
test('dívidas: lê a proposta, acha os juros do parcelado e decide pelo CDI', () => {
  const { load } = require('../dev/load');
  const L = load({ today: '2026-12-27' });
  const F = L.Finance;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(F.lerProposta('Entrada: R$50,00+12xR$40,00'))), { entrada: 50, parcelas: 12, parcela: 40 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(F.lerProposta('24xR$150,00'))), { entrada: 0, parcelas: 24, parcela: 150 });
  // 12 × 100 sobre 1.000 à vista → 2,92% a.m.
  assert.ok(Math.abs(F.taxaImplicita(1000, 0, 12, 100) - 0.02923) < 0.0001);
  assert.strictEqual(F.taxaImplicita(1000, 0, 10, 100), 0);
  const caro = F.analisarDivida({ ValorOriginal: 1000, ValorAtual: 3000, VistaValor: 2000, Parcelas: 24, ValorParcela: 150, Inicio: '2024-03-06' }, { hoje: '2026-12-27', cdiAnualPct: 14, sobraMensal: 1500 });
  assert.strictEqual(caro.veredito.id, 'vista');
  assert.strictEqual(caro.economiaVista, 1600);
  assert.strictEqual(caro.negativacaoAte, '2029-03-06');
  assert.strictEqual(caro.mesesParaVista, 2);
  const barato = F.analisarDivida({ ValorAtual: 1100, VistaValor: 1000, Parcelas: 12, ValorParcela: 88 }, { hoje: '2026-12-27', cdiAnualPct: 14, sobraMensal: 1500 });
  assert.strictEqual(barato.veredito.id, 'parcelar');       // ~0,8% a.m. < CDI ~1,1% a.m.
  const semCdi = F.analisarDivida({ ValorAtual: 1100, VistaValor: 1000, Parcelas: 12, ValorParcela: 88 }, { hoje: '2026-12-27', sobraMensal: 1500 });
  assert.strictEqual(semCdi.veredito.id, 'comparar');
  // plano: o maior ágio primeiro, guardando a sobra
  const pl = F.planoDividas([Object.assign(caro, { id: 'a', credor: 'A' }), Object.assign(barato, { id: 'b', credor: 'B' })], 1500, 0, '2027-01');
  // B tem juros abaixo do CDI: a sugestão é parcelar, e a parcela sai da sobra antes de juntar para A
  assert.deepStrictEqual(Array.from(pl.passos, p => p.credor), ['A']);
  assert.deepStrictEqual(Array.from(pl.parcelar, p => p.credor), ['B']);
  assert.strictEqual(pl.sobraParaVista, 1412);
  assert.strictEqual(pl.passos[0].comp, '2027-02');   // 2 × 1.441,30 ≥ 2.310,50 → 2º mês
  assert.strictEqual(pl.quitadoEm, '2027-02');
});

test('dívidas: fechar acordo parcelado cria entrada e parcelamento', () => {
  const { load } = require('../dev/load');
  const L = load({ today: '2026-12-27' });
  const d = L.Svc.salvarDivida({ Credor: 'Banco Exemplo', ValorOriginal: 1000, ValorAtual: 2000, VistaValor: 700, Proposta: 'Entrada: R$50,00+12xR$40,00' });
  assert.strictEqual(d.Parcelas, 12);
  L.Svc.acordoDivida({ ID: d.ID, forma: 'parcelado', Data: '2027-01-10', PrimeiraParcela: '2027-02-10' });
  const rec = L.Db.all('FIN_Recorrencias').find(r => /Banco Exemplo/.test(r.Descricao));
  assert.strictEqual(rec.Parcelas, 12);
  assert.strictEqual(rec.Inicio, '2027-02');
  assert.ok(L.Db.all('FIN_Contas').some(c => /entrada/.test(c.Descricao) && c.Valor === 50));
  assert.strictEqual(L.Db.all('FIN_Dividas')[0].Status, 'acordo');
});
