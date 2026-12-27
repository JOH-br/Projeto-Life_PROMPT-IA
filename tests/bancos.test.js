/**
 * Avisos do banco (notificação e e-mail), sem custo e só leitura: leitura do texto, caixa para conferir,
 * lançamento com um toque e nada repetido entre notificação, e-mail e extrato. Valores e nomes fictícios.
 * Hoje fixo: 10/03/2027.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const HOJE = '2027-03-10';
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return JSON.parse(JSON.stringify(r.data));
};
const ler = (L, t, q) => JSON.parse(JSON.stringify(L.Bancos.ler(t, { quando: q || '2027-03-10 08:00', hoje: HOJE })));

test('lê os avisos dos bancos e recusa o que não é lançamento', () => {
  const L = load({ today: HOJE });
  let m = ler(L, 'Compra de R$ 25,90 APROVADA em PADARIA BOM PAO para o cartão com final 1234.');
  assert.deepEqual([m.valor, m.sinal, m.tipo, m.credito, m.cartao, m.estabelecimento], [25.9, -1, 'compra', true, '1234', 'PADARIA BOM PAO']);
  m = ler(L, 'Compra aprovada no cartão final 5678 de R$ 1.234,56 em 09/03 às 10:20, MERCADO CENTRAL.');
  assert.deepEqual([m.valor, m.data, m.hora, m.estabelecimento], [1234.56, '2027-03-09', '10:20', 'MERCADO CENTRAL']);
  m = ler(L, 'Compra no débito de R$ 12,00 aprovada em LANCHONETE X');
  assert.deepEqual([m.credito, m.estabelecimento], [false, 'LANCHONETE X']);
  m = ler(L, 'Pix enviado: R$ 50,00 para João Exemplo às 14:02');
  assert.deepEqual([m.sinal, m.tipo, m.hora, L.Bancos.descricao(m)], [-1, 'pix', '14:02', 'Pix para João Exemplo']);
  m = ler(L, 'Pix recebido! R$ 300,00 de EMPRESA EXEMPLO LTDA');
  assert.deepEqual([m.sinal, L.Bancos.descricao(m)], [1, 'Pix de EMPRESA EXEMPLO LTDA']);
  m = ler(L, 'Você recebeu uma transferência de R$ 150,00 de Maria Exemplo.');
  assert.deepEqual([m.sinal, m.tipo], [1, 'transferencia']);
  assert.equal(ler(L, 'Pagamento de boleto de R$ 99,90 realizado com sucesso').tipo, 'pagamento');
  assert.equal(ler(L, 'Estorno de R$ 25,90 da compra em PADARIA BOM PAO').sinal, 1);
  // "31/12" lido em março: é do ano passado
  assert.equal(ler(L, 'Compra aprovada: R$ 42,00 em UBER *TRIP no cartão crédito final 1234 dia 31/12').data, '2026-12-31');
  ['Sua compra de R$ 80,00 no crédito em LOJA Y foi recusada', 'Seu código de segurança é 123456', 'A fatura do seu cartão fechou: R$ 800,00',
    'Pix agendado de R$ 100,00 para amanhã', 'Oferta: ganhe R$ 20,00 de cashback', 'Seu limite disponível é R$ 2.000,00', 'Olá! Tudo bem?']
    .forEach(t => assert.equal(L.Bancos.ler(t, { quando: '2027-03-10 08:00', hoje: HOJE }), null, t));
});

test('caixa do banco: avisos entram para conferir, viram gasto/cartão/conta paga/receita e nada se repete', () => {
  const L = load({ today: HOJE });
  const cartao = api(L, 'cartoes.salvar', { Nome: 'Cartão roxo', Fechamento: 3, Vencimento: 10, Limite: 2000, Final: '**** 1234' });
  assert.equal(cartao.Final, '1234');
  api(L, 'cartoes.salvar', { Nome: 'Outro cartão', Fechamento: 5, Vencimento: 12, Final: '9999' });
  const conta = api(L, 'contas.salvar', { Descricao: 'Internet', Valor: 99.9, Vencimento: '2027-03-12', Categoria: 'Moradia' });
  let r = api(L, 'bancos.avisos', { mensagens: [
    { texto: 'Compra de R$ 25,90 APROVADA em PADARIA BOM PAO para o cartão com final 1234.', app: 'Banco Roxo', quando: '2027-03-10 08:10', origem: 'notificacao' },
    { texto: 'Pix enviado: R$ 50,00 para João Exemplo', quando: '2027-03-10 09:00' },
    { texto: 'Pagamento de boleto de R$ 99,90 realizado com sucesso', quando: '2027-03-10 09:30' },
    { texto: 'Pix recebido! R$ 300,00 de EMPRESA EXEMPLO LTDA', quando: '2027-03-10 10:00' },
    { texto: 'Seu código de segurança é 123456', quando: '2027-03-10 10:01' },
    // a mesma notificação de novo (o Android às vezes repete)
    { texto: 'Pix enviado: R$ 50,00 para João Exemplo', quando: '2027-03-10 09:00' }
  ] });
  assert.deepEqual([r.novas, r.ignoradas, r.repetidas, r.duplicadas], [4, 1, 1, 0]);
  // o mesmo Pix chegando por e-mail: fica marcado como repetido
  r = api(L, 'bancos.avisos', { mensagens: [{ texto: 'Comprovante Pix\nVocê fez um Pix de R$ 50,00 para JOAO EXEMPLO em 10/03/2027', origem: 'email', quando: '2027-03-10 09:05' }] });
  assert.equal(r.duplicadas, 1);
  let cx = api(L, 'bancos', {});
  assert.equal(cx.pendentes.length, 4);
  const por = t => cx.pendentes.find(p => p.Descricao.indexOf(t) >= 0);
  assert.deepEqual([por('PADARIA').acao, por('PADARIA').cartaoId], ['cartao', cartao.ID], 'final 1234 → cartão roxo');
  assert.deepEqual([por('Pagamento').acao, por('Pagamento').contaId], ['pagar', conta.ID], 'boleto de mesmo valor perto do vencimento paga a conta');
  assert.equal(por('Pix para').acao, 'gasto');
  assert.equal(por('Pix de').acao, 'receita');
  assert.ok(/igual a notificação: Pix para João Exemplo/.test(cx.recentes.find(e => e.Status === 'duplicado').Sugestao));
  // lança tudo (o Pix enviado com outro nome e categoria)
  const itens = cx.pendentes.map(p => ({ ID: p.ID, acao: p.acao, categoria: p.Descricao.indexOf('Pix para') === 0 ? 'Presentes' : p.categoria, contaId: p.contaId, receitaId: p.receitaId, cartaoId: p.cartaoId, descricao: p.Descricao.indexOf('Pix para') === 0 ? 'Presente do João' : p.Descricao }));
  r = api(L, 'bancos.lancar', { itens });
  assert.equal(r.lancados, 4);
  const gastos = L.Db.all('FIN_Gastos');
  const pad = gastos.find(g => g.Descricao === 'PADARIA BOM PAO');
  assert.deepEqual([pad.CartaoID, pad.Valor, pad.Forma], [cartao.ID, 25.9, 'cartão']);
  const pres = gastos.find(g => g.Descricao === 'Presente do João');
  assert.deepEqual([pres.Categoria, pres.Forma, pres.Valor], ['Presentes', 'notificação', 50]);
  assert.ok(L.Db.all('FIN_Pagamentos').some(x => x.ContaID === conta.ID && x.Valor === 99.9));
  assert.ok(L.Db.all('FIN_Receitas').some(x => x.Descricao === 'Pix de EMPRESA EXEMPLO LTDA' && x.Recebido === 300));
  assert.ok(api(L, 'cartoes.listar').find(c => c.ID === cartao.ID).faturas.some(f => f.total === 25.9), 'compra entrou na fatura');
  cx = api(L, 'bancos', {});
  assert.equal(cx.pendentes.length, 0);
  // lançar de novo não duplica
  assert.equal(api(L, 'bancos.lancar', { itens }).lancados, 0);

  // o extrato OFX que chega depois não repete o que veio pelos avisos
  const ofx = '<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270310<TRNAMT>-50.00<FITID>A1<MEMO>PIX ENVIADO JOAO EXEMPLO</STMTTRN>' +
    '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270310<TRNAMT>300.00<FITID>A2<MEMO>PIX RECEBIDO EMPRESA EXEMPLO</STMTTRN>' +
    '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270311<TRNAMT>-18.00<FITID>A3<MEMO>FARMACIA SAUDE</STMTTRN></OFX>';
  const prev = api(L, 'extrato.previa', { texto: ofx });
  assert.deepEqual(prev.linhas.map(l => [l.ref, !!l.duplicada]), [['A1', true], ['A2', true], ['A3', false]]);
  // e o aviso que chega depois do extrato também vira "repetido"
  api(L, 'extrato.importar', { linhas: prev.linhas });
  r = api(L, 'bancos.avisos', { mensagens: [{ texto: 'Compra no débito de R$ 18,00 aprovada em FARMACIA SAUDE', quando: '2027-03-11 12:00' }] });
  assert.equal(r.duplicadas, 1);
  // ignorar, reabrir, apagar
  r = api(L, 'bancos.avisos', { mensagens: [{ texto: 'Compra no débito de R$ 7,00 aprovada em CAFE Z', quando: '2027-03-11 15:00' }] });
  const cafe = api(L, 'bancos', {}).pendentes[0];
  api(L, 'bancos.lancar', { itens: [{ ID: cafe.ID, acao: 'ignorar' }] });
  assert.equal(L.Db.all('BANCO_Entrada').find(e => e.ID === cafe.ID).Status, 'ignorado');
  api(L, 'bancos.reabrir', { ID: cafe.ID });
  assert.equal(api(L, 'bancos', {}).pendentes.length, 1);
  assert.throws(() => api(L, 'bancos.lancar', { itens: [{ ID: cafe.ID, acao: 'cartao' }] }), /Escolha o cartão/);
});

test('pasta de extratos: importa sozinho e pula o repetido; notas de e-mail do Moodle esperam conferência', () => {
  const L = load({ today: HOJE });
  const ofx = '<OFX><STMTTRN><DTPOSTED>20270308<TRNAMT>-30.00<FITID>B1<MEMO>POSTO GASOLINA</STMTTRN><STMTTRN><DTPOSTED>20270309<TRNAMT>-12.50<FITID>B2<MEMO>PADARIA</STMTTRN></OFX>';
  let r = api(L, 'bancos.config', { pastaExtratos: true });
  assert.equal(r.pastaExtratos, true);
  // o servidor chama isto para cada arquivo da pasta
  r = JSON.parse(JSON.stringify(L.Svc.importarArquivoExtrato({ texto: ofx, nome: 'extrato.ofx' })));
  assert.deepEqual([r.linhas, r.gastos, r.repetidas], [2, 2, 0]);
  r = JSON.parse(JSON.stringify(L.Svc.importarArquivoExtrato({ texto: ofx, nome: 'extrato (1).ofx' })));
  assert.deepEqual([r.gastos, r.repetidas], [0, 2], 'o mesmo arquivo de novo não duplica');
  assert.throws(() => L.Svc.importarArquivoExtrato({ texto: 'nada aqui' }), /Não encontrei/);
  // sem servidor (aqui), Gmail e pasta avisam
  assert.throws(() => api(L, 'bancos.gmail', {}), /servidor/);

  const calc = api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I' });
  r = JSON.parse(JSON.stringify(L.Svc.notasDeEmail({ textos: ['Moodle: sua nota foi publicada\nCálculo I\nAV1: 7,5'] })));
  assert.deepEqual([r.novas, r.total], [1, 1]);
  r = JSON.parse(JSON.stringify(L.Svc.notasDeEmail({ textos: ['Moodle: sua nota foi publicada\nCálculo I\nAV1: 7,5'] })));
  assert.equal(r.novas, 0, 'o mesmo e-mail duas vezes não duplica');
  const e = api(L, 'estudos', { plano: false });
  assert.deepEqual(e.notasEmail.map(n => [n.disciplinaId, n.avaliacao, n.nota]), [[calc.ID, 'AV1', 7.5]]);
  api(L, 'estudos.notas.email.limpar', {});
  assert.equal(api(L, 'estudos', { plano: false }).notasEmail.length, 0);
});

test('duas compras iguais no mesmo dia: a segunda fica como "repetido" e dá para reabrir e lançar', () => {
  const L = load({ today: HOJE });
  const t = 'Compra no débito de R$ 7,00 aprovada em CAFE Z';
  let r = api(L, 'bancos.avisos', { mensagens: [{ texto: t, quando: '2027-03-10 08:00' }, { texto: t, quando: '2027-03-10 08:00' }] });
  assert.deepEqual([r.novas, r.repetidas], [1, 1], 'mesmo minuto: a notificação repetida');
  r = api(L, 'bancos.avisos', { mensagens: [{ texto: t, quando: '2027-03-10 15:30' }] });
  assert.equal(r.duplicadas, 1, 'outro horário: fica separado para você decidir');
  const segundo = L.Db.all('BANCO_Entrada').find(e => e.Status === 'duplicado');
  api(L, 'bancos.reabrir', { ID: segundo.ID });
  const cx = api(L, 'bancos', {});
  api(L, 'bancos.lancar', { itens: cx.pendentes.map(p => ({ ID: p.ID, acao: 'gasto', categoria: 'Alimentação' })) });
  assert.equal(L.Db.all('FIN_Gastos').filter(g => g.Descricao === 'CAFE Z').length, 2);
});
