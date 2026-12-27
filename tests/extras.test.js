const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const novo = () => load({ today: '2026-12-27' });
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return r.data;
};
const igual = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg);
const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol || 0.01), (msg || '') + ' ' + a + ' ≠ ' + b);

test('extrato: números e datas em formatos de banco', () => {
  const { Extrato } = novo();
  assert.equal(Extrato.num('1.234,56'), 1234.56);
  assert.equal(Extrato.num('-12.50'), -12.5);
  assert.equal(Extrato.num('(10,00)'), -10);
  assert.equal(Extrato.num('R$ 5,00 D'), -5);
  assert.equal(Extrato.num('1,234.56'), 1234.56);
  assert.equal(Extrato.num('1.500'), 1500);
  assert.equal(Extrato.num('abc'), null);
  assert.equal(Extrato.data('20261226120000[-3:BRT]'), '2026-12-26');
  assert.equal(Extrato.data('26/12/26'), '2026-12-26');
  assert.equal(Extrato.data('5/1', '2027'), '2027-01-05');
  assert.equal(Extrato.data('32/01/2026'), null);
});

test('extrato: OFX, CSV com cabeçalho, CSV de fatura (invertido) e sem cabeçalho', () => {
  const { Extrato } = novo();
  const ofx = '<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261220<TRNAMT>-89.90<FITID>A1<MEMO>CONTA DE LUZ</STMTTRN><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261221<TRNAMT>500.00<FITID>A2<MEMO>PIX RECEBIDO</STMTTRN></BANKTRANLIST></OFX>';
  const a = Extrato.ler(ofx);
  assert.equal(a.length, 2);
  igual([a[0].valor, a[0].ref, a[0].descricao], [-89.9, 'A1', 'CONTA DE LUZ']);
  const csv = 'Data;Descrição;Valor\n20/12/2026;Padaria;-12,50\n21/12/2026;Salário;3.200,00\n';
  const b = Extrato.ler(csv);
  igual(b.map(x => x.valor), [-12.5, 3200]);
  assert.ok(b[0].ref && b[0].ref !== b[1].ref, 'ref estável gerado');
  assert.equal(Extrato.ler(csv)[0].ref, b[0].ref, 'mesmo arquivo → mesma ref');
  const fatura = 'date,title,amount\n2026-12-10,Uber,23.40\n2026-12-11,Estorno,-5.00\n';
  igual(Extrato.ler(fatura).map(x => x.valor), [-23.4, 5], 'fatura: positivo é gasto');
  const sem = '20/12/2026;MERCADO BOM PRECO;-150,30\n22/12/2026;TED RECEBIDA;1.000,00';
  igual(Extrato.ler(sem).map(x => [x.descricao, x.valor]), [['MERCADO BOM PRECO', -150.3], ['TED RECEBIDA', 1000]]);
});

test('extrato: prévia casa conta em aberto, importa sem duplicar e não mexe no saldo antigo', () => {
  const L = novo();
  api(L, 'saldo.definir', { valor: 1000 });
  const conta = api(L, 'contas.salvar', { Descricao: 'Internet', Valor: 99.9, Vencimento: '2026-12-26', Categoria: 'Contas da casa' });
  const csv = 'Data;Histórico;Valor\n26/12/2026;DEB AUT INTERNET;-99,90\n24/12/2026;UBER TRIP;-23,00\n23/12/2026;PIX JOAO;150,00\n';
  const pv = api(L, 'extrato.previa', { texto: csv });
  const porDesc = d => pv.linhas.find(l => l.descricao.indexOf(d) >= 0);
  assert.equal(porDesc('INTERNET').acao, 'pagar');
  assert.equal(porDesc('INTERNET').contaId, conta.ID);
  assert.equal(porDesc('UBER').acao, 'gasto');
  assert.equal(porDesc('UBER').categoria, 'Transporte');
  assert.equal(porDesc('PIX').acao, 'receita');
  const n = api(L, 'extrato.importar', { linhas: pv.linhas });
  igual([n.pagamentos, n.gastos, n.receitas], [1, 1, 1]);
  const pv2 = api(L, 'extrato.previa', { texto: csv });
  assert.equal(pv2.duplicadas, 3, 'segunda vez: tudo duplicado');
  assert.equal(api(L, 'extrato.importar', { linhas: pv2.linhas }).ignoradas, 3);
  assert.equal(api(L, 'saldo.atual').valor, 1000, 'datas anteriores ao saldo informado não contam');
  const lista = api(L, 'contas.listar', { comp: '2026-12' });
  assert.equal(lista.contas.find(c => c.ID === conta.ID).status, 'paga');
});

test('cartão: fatura pelo fechamento, parcelas, fora do saldo e do total de gastos', () => {
  const L = novo();
  const { Cartao } = L;
  assert.equal(Cartao.faturaDe('2026-12-02', 3, 10), '2026-12');
  assert.equal(Cartao.faturaDe('2026-12-03', 3, 10), '2027-01', 'no dia do fechamento → próxima');
  assert.equal(Cartao.faturaDe('2026-12-20', 25, 5), '2027-01', 'vence no mês seguinte ao fechamento');
  assert.equal(Cartao.faturaDe('2026-12-26', 25, 5), '2027-02');
  api(L, 'saldo.definir', { valor: 2000 });
  const c = api(L, 'cartoes.salvar', { Nome: 'Cartão X', Fechamento: 3, Vencimento: 10, Limite: 5000 });
  api(L, 'gastos.salvar', { Valor: 300, Descricao: 'Tênis', Categoria: 'Pessoal', Data: '2026-12-27', CartaoID: c.ID, Parcelas: 3 });
  api(L, 'gastos.salvar', { Valor: 50, Descricao: 'Lanche', Categoria: 'Alimentação', Data: '2026-12-27', CartaoID: c.ID });
  const cs = api(L, 'cartoes.listar')[0];
  const jan = cs.faturas.find(f => f.comp === '2027-01');
  assert.equal(jan.total, 150);
  assert.equal(cs.faturas.find(f => f.comp === '2027-03').total, 100);
  assert.equal(cs.emAberto, 350);
  assert.equal(cs.disponivel, 4650);
  assert.equal(api(L, 'saldo.atual').valor, 2000, 'compra no cartão não sai do saldo no dia');
  const dez = api(L, 'contas.listar', { comp: '2026-12' }).resumo;
  assert.equal(dez.gastosTotal, 0, 'gasto no cartão não conta duas vezes');
  const contaJan = api(L, 'contas.listar', { comp: '2027-01' }).contas.find(k => k.RecorrenciaID === 'cc:' + c.ID);
  assert.equal(contaJan.Valor, 150);
  assert.equal(contaJan.Vencimento, '2027-01-10');
  const g = L.Db.all('FIN_Gastos').find(x => x.Descricao === 'Lanche');
  api(L, 'gastos.excluir', { ID: g.ID });
  assert.equal(api(L, 'cartoes.listar')[0].faturas.find(f => f.comp === '2027-01').total, 100);
  assert.throws(() => { const r = L.Api.call('cartoes.excluir', { ID: c.ID }); if (!r.ok) throw new Error(r.erro); }, /compras/);
});

test('orçamento: status por categoria e dica no painel', () => {
  const L = novo();
  api(L, 'orcamento.salvar', { limites: { Mercado: 500, Transporte: 200 } });
  api(L, 'gastos.salvar', { Valor: 520, Categoria: 'Mercado', Descricao: 'Feira', Data: '2026-12-20' });
  api(L, 'gastos.salvar', { Valor: 170, Categoria: 'Transporte', Descricao: 'Uber', Data: '2026-12-21' });
  const o = api(L, 'orcamento', { comp: '2026-12' });
  assert.equal(o.status.find(x => x.categoria === 'Mercado').nivel, 'estourou');
  assert.equal(o.status.find(x => x.categoria === 'Transporte').nivel, 'alerta');
  const ins = api(L, 'painel').insights;
  assert.ok(ins.some(i => /Orçamento de Mercado estourado/.test(i.titulo)));
});

test('espelho de ponto: lê batidas e tipos, ignora totais', () => {
  const { Espelho } = novo();
  const txt = 'Espelho de ponto 12/2026\nDia  Entrada Saída\n01/12/2026 seg 21:50 02:00 03:00 06:57 08:07\n02/12 ter Folga DSR\n03/12/2026 qua Atestado médico\n25/12/2026 qui Feriado\nTotal 08:07';
  const d = Espelho.ler(txt, '2026-12-27');
  igual(d.map(x => [x.data, x.tipo, x.marcacoes.join(' ')]), [
    ['2026-12-01', 'normal', '21:50 02:00 03:00 06:57'],
    ['2026-12-02', 'folga', ''],
    ['2026-12-03', 'atestado', ''],
    ['2026-12-25', 'feriado', '']
  ]);
  assert.equal(d[0].linha, '01/12/2026 21:50 02:00 03:00 06:57');
});

test('simulador de horas extras: mais horas → mais líquido, com imposto', () => {
  const L = novo();
  api(L, 'salario.config.salvar', { salarioBase: 3000, horasMensais: 220 });
  const s = api(L, 'salario.he', { comp: '2026-12', he50: 10 });
  assert.ok(s.deltaBruto > 10 * (3000 / 220) * 1.5 - 1, 'bruto inclui HE (e DSR) ' + s.deltaBruto);
  assert.ok(s.deltaLiquido > 0 && s.deltaLiquido < s.deltaBruto, 'líquido menor que o bruto');
  assert.ok(s.itens.some(i => /Hora extra 50/.test(i.nome)));
  perto(s.impostos, s.deltaBruto - s.deltaLiquido);
});

test('nota de corretagem: operações, data e rateio das taxas', () => {
  const { NotaCorretagem } = novo();
  const nota = 'NOTA DE CORRETAGEM\nData pregão\n15/12/2026\nNegócios realizados\n1-BOVESPA C VISTA PETR4 PN N2 100 38,50 3.850,00 D\n1-BOVESPA V FRACIONARIO ITSA4F PN N1 10 10,00 100,00 C\nTaxa de liquidação 0,99\nEmolumentos 0,20\n';
  const n = NotaCorretagem.ler(nota);
  assert.equal(n.data, '2026-12-15');
  igual(n.operacoes.map(o => [o.tipo, o.ticker, o.quantidade, o.preco]), [['compra', 'PETR4', 100, 38.5], ['venda', 'ITSA4', 10, 10]]);
  perto(n.taxas, 1.19);
  perto(n.operacoes[0].taxas + n.operacoes[1].taxas, 1.19, 0.011);
});

test('IR mensal: isenção de 20 mil, compensação de prejuízo, FII 20% e DARF mínima', () => {
  const { IrMensal } = novo();
  const ativos = [{ ID: 'a', Ticker: 'PETR4', Classe: 'acao' }, { ID: 'f', Ticker: 'MXRF11', Classe: 'fii' }, { ID: 'e', Ticker: 'BOVA11', Classe: 'etf' }];
  const m = (AtivoID, Data, Tipo, Quantidade, Preco) => ({ AtivoID, Data, Tipo, Quantidade, Preco, Taxas: 0 });
  const movs = [
    m('a', '2026-01-05', 'compra', 1000, 30),
    m('a', '2026-02-12', 'venda', 500, 36),      // vendas 18k ≤ 20k → lucro 3.000 isento
    m('e', '2026-02-01', 'compra', 100, 100),
    m('e', '2026-03-10', 'venda', 100, 80),      // prejuízo ETF 2.000
    m('a', '2026-04-10', 'venda', 500, 50),      // vendas 25k > 20k → lucro 10.000 − 2.000 compensado = 8.000 → 15% = 1.200
    m('f', '2026-04-01', 'compra', 100, 10),
    m('f', '2026-05-10', 'venda', 100, 10.5)     // FII lucro 50 → 20% = 10 − IRRF
  ];
  const r = IrMensal.apurar(ativos, movs);
  const por = c => r.meses.find(x => x.comp === c);
  assert.equal(por('2026-02').isentoAcoes, true);
  assert.equal(por('2026-02').lucroIsento, 3000);
  assert.equal(por('2026-02').darf, 0);
  assert.equal(por('2026-03').prejuizoComum, 2000);
  assert.equal(por('2026-04').compensadoComum, 2000);
  assert.equal(por('2026-04').baseComum, 8000);
  perto(por('2026-04').darf, 1200 - 25000 * 0.00005);
  assert.equal(por('2026-04').vencimento, '2026-05-29');
  assert.equal(por('2026-05').darf, 0, 'abaixo de R$ 10 acumula');
  perto(por('2026-05').acumulado, 10 - 1050 * 0.00005);
});

test('rebalanceamento: aporte vai para o que está abaixo do alvo', () => {
  const { Rebalancear } = novo();
  const r = Rebalancear.calcular([{ classe: 'Ações', valor: 6000 }, { classe: 'Renda fixa', valor: 4000 }], { 'Ações': 50, 'Renda fixa': 40, 'FIIs': 10 }, 2000);
  const l = n => r.linhas.find(x => x.classe === n);
  assert.equal(l('Ações').aporte, 0);
  perto(l('Renda fixa').aporte + l('FIIs').aporte, 2000);
  perto(l('Renda fixa').aporte, 800, 0.01, 'falta 800 para 40% de 12 mil');
  perto(l('FIIs').aporte, 1200);
  assert.ok(l('FIIs').aporte > 0);
  assert.equal(r.precisaRebalancear, true);
  perto(l('Ações').ajuste, -1000);
});

test('comparar ativos: base 100, critérios e correlação', () => {
  const { Comparar } = novo();
  const datas = [], ca = [], cb = [];
  for (let i = 0; i < 300; i++) { datas.push('2026-' + String(1 + Math.floor(i / 28) % 12).padStart(2, '0') + '-' + String(1 + i % 28).padStart(2, '0') + 'x' + i); ca.push(100 * Math.pow(1.001, i) * (1 + 0.01 * Math.sin(i))); cb.push(50 * (1 + 0.03 * Math.sin(i / 3))); }
  const r = Comparar.calcular({ datas, c: ca }, { datas, c: cb }, ['AAA', 'BBB'], 10);
  assert.equal(r.a[0], 100);
  assert.equal(r.b[0], 100);
  assert.equal(r.criterios.length, 4);
  assert.equal(r.criterios[0].vencedor, 'a');
  assert.ok(r.leitura[0].indexOf('AAA') === 0);
});

test('sono × turno: menos sono depois da noite trabalhada', () => {
  const { SonoTurno } = novo();
  const sono = [], noturno = {};
  for (let i = 1; i <= 20; i++) {
    const d = '2026-11-' + String(i + 1).padStart(2, '0'), ant = '2026-11-' + String(i).padStart(2, '0');
    const noite = i % 2 === 0;
    noturno[ant] = noite ? 420 : 0;
    sono.push({ Data: d, Valor: noite ? 5.5 : 7.5 });
  }
  const r = SonoTurno.analisar(sono, noturno);
  assert.equal(r.nNoite, 10);
  perto(r.diferenca, -2);
  assert.ok(r.correlacao < -0.9);
  assert.match(r.leitura, /a menos/);
});

test('compras: preço guardado ao marcar e histórico por item', () => {
  const L = novo();
  const it = api(L, 'itens.salvar', { Modulo: 'compras', Titulo: 'Leite integral 1L', Valor: 5.49 });
  api(L, 'itens.alternar', { ID: it.ID });
  L.Db.insert('COMP_Precos', { Item: 'Leite integral', Chave: 'leite integral', Preco: 4.99, Data: '2026-11-20' });
  const p = api(L, 'compras.precos');
  assert.equal(p['leite integral'].n, 2);
  assert.equal(p['leite integral'].ultimo, 5.49);
  perto(p['leite integral'].variacaoPct, (5.49 / 4.99 - 1) * 100);
  api(L, 'itens.alternar', { ID: it.ID });
  assert.equal(api(L, 'compras.precos')['leite integral'].n, 1, 'desmarcar no mesmo dia desfaz');
});

test('subtarefas: concluir a tarefa conclui as filhas; excluir apaga junto', () => {
  const L = novo();
  const pai = api(L, 'itens.salvar', { Modulo: 'tarefas', Titulo: 'Mudança' });
  api(L, 'itens.salvar', { Modulo: 'tarefas', Titulo: 'Caixas', Pai: pai.ID });
  api(L, 'itens.salvar', { Modulo: 'tarefas', Titulo: 'Frete', Pai: pai.ID });
  api(L, 'itens.alternar', { ID: pai.ID });
  assert.ok(L.Db.all('LIFE_Itens').filter(i => i.Pai === pai.ID).every(i => i.Feito));
  api(L, 'itens.excluir', { ID: pai.ID });
  assert.equal(L.Db.all('LIFE_Itens').length, 0);
});

test('remédios e consultas: doses do dia, marcar e agenda', () => {
  const L = novo();
  const r = api(L, 'itens.salvar', { Modulo: 'remedio', Titulo: 'Vitamina D', Detalhe: '1 cápsula', Hora: '8, 20:00' });
  api(L, 'itens.salvar', { Modulo: 'consulta', Titulo: 'Dentista', Data: '2026-12-28', Hora: '14:30', Detalhe: 'Clínica X' });
  const s = api(L, 'saude.extras', { agora: '12:00' });
  igual(s.doses.map(d => [d.hora, d.atrasada]), [['08:00', true], ['20:00', false]]);
  api(L, 'saude.dose', { id: s.doses[0].id });
  assert.equal(api(L, 'saude.extras', { agora: '12:00' }).doses[0].tomada, true);
  assert.equal(r.Hora, '8, 20:00');
  const ag = api(L, 'agenda', { dias: 5 }).itens;
  assert.ok(JSON.stringify(ag).indexOf('Dentista') >= 0);
  assert.ok(api(L, 'painel').insights.some(i => /Consulta em 28\/12/.test(i.titulo)));
});

test('ideia vira meta + tarefa com passos; revisão mensal vira nota', () => {
  const L = novo();
  const i = api(L, 'ideias.salvar', { Titulo: 'Vender marmita', Categoria: 'negocio', Custo: 1200 });
  const r = api(L, 'ideias.plano', { ID: i.ID });
  assert.equal(r.meta.Alvo, 1200);
  assert.equal(r.passos.length, 4);
  assert.equal(L.Db.all('LIFE_Itens').filter(x => x.Pai === r.tarefa.ID).length, 4);
  assert.equal(L.Db.all('IDEIAS')[0].Status, 'fazendo');
  assert.throws(() => { const x = L.Api.call('ideias.plano', { ID: i.ID }); if (!x.ok) throw new Error(x.erro); }, /já virou plano/);
  const rv = api(L, 'metas.revisao');
  assert.equal(rv.comp, '2026-12');
  assert.equal(rv.metas.length, 1);
  const s = api(L, 'metas.revisao.salvar', { comp: rv.comp, metas: [{ ID: r.meta.ID, Atual: 300 }], respostas: { ganhos: 'Fechei 3 clientes', foco: 'Divulgar' } });
  assert.match(s.nota.Texto, /# Revisão de 12\/2026/);
  assert.match(s.nota.Texto, /Fechei 3 clientes/);
  assert.equal(L.Db.all('METAS')[0].Atual, 300);
  assert.equal(api(L, 'metas.revisao').feita !== null, true);
});

test('resumo matinal e bot: texto do dia e comandos', () => {
  const L = novo();
  api(L, 'contas.salvar', { Descricao: 'Luz', Valor: 120, Vencimento: '2026-12-27' });
  const r = api(L, 'assistente.matinal');
  assert.match(r.texto, /Luz/);
  assert.match(r.html, /Bom dia/);
  igual(L.Bot.comando('/start ab12'), { cmd: 'start', args: 'ab12', texto: '/start ab12' });
  assert.equal(L.Bot.comando('/Saldo@meubot').cmd, 'saldo');
  assert.equal(L.Bot.comando('gastei 20').cmd, '');
  assert.match(L.Api.call('agenda.evento', { titulo: 'x', data: '2026-12-30' }).erro, /só no app publicado/);
  assert.match(L.Api.call('docs.anexar', { ID: 'x' }).erro, /não encontrado|só no app/);
});
