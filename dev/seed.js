/**
 * Dados de exemplo para o preview local (valores fictícios).
 * Recebe a função call(acao, payload) e usa a própria API — o seed também testa os fluxos.
 *
 *  seedDemo(call)     → tudo de exemplo (inclusive salário e ponto)
 *  seedExemplos(call) → só os módulos que a planilha não tem (financeiro, carteira, metas, hábitos…);
 *                       usado junto com os dados reais do ponto.
 */
function seedDemo(call) {
  const hoje = Db.today();
  const comp = U.comp(hoje);
  const prev = U.addMonths(comp, -1);
  const ok = seedOk(call);

  ok('salario.config.salvar', { salarioBase: 2500, adiantamentoPct: 40, diaAdiantamento: 15, regraPagamento: 'ultimoDiaUtil', outrosDescontos: [{ nome: 'Plano de saúde', valor: 89.9 }] });
  // ponto: alguns dias do mês com extra
  const p = Payroll.periodo(comp, Svc.payrollConfig());
  let n = 0;
  for (let d = p.inicio; d < hoje && n < 12; d = U.addDays(d, 1)) {
    const wd = U.weekday(d);
    if (wd === 0 || wd === 6 || U.feriadosNacionais(Number(d.slice(0, 4))).indexOf(d) >= 0) continue;
    const saida = ['17:05', '18:40', '17:00', '19:10', '17:02'][n % 5];
    ok('ponto.salvar', { Data: d, Marcacoes: '08:0' + (n % 6) + ' 12:00 13:00 ' + saida });
    n++;
  }
  ok('salario.previsao', { comp });
  ok('salario.holerite.salvar', { Competencia: prev, LiquidoRH: 2100 });
  seedExemplos(call);
}

function seedOk(call) {
  return (a, p) => { const r = call(a, p); if (!r.ok) throw new Error(a + ': ' + r.erro); return r.data; };
}

function seedExemplos(call, opts) {
  opts = opts || {};
  const hoje = Db.today();
  const comp = U.comp(hoje);
  const ok = seedOk(call);
  const tenta = (a, p) => { const r = call(a, p); if (!r.ok && typeof console !== 'undefined') console.warn('seed ' + a + ': ' + r.erro); return r.ok ? r.data : null; };
  const dia = n => U.addDays(hoje, n);
  // gerador determinístico (o preview fica igual a cada "Recomeçar")
  let semente = 7;
  const rnd = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };

  // ── financeiro (de exemplo; com as contas reais importadas, fica de fora) ──
  if (!opts.semFinanceiro) {
    ok('recorrencias.salvar', { Descricao: 'Aluguel', Valor: 1200, Dia: 10, Tipo: 'fixa', Categoria: 'Moradia', Inicio: U.addMonths(comp, -2) });
    ok('recorrencias.salvar', { Descricao: 'Internet', Valor: 109.9, Dia: 15, Tipo: 'fixa', Categoria: 'Contas da casa', Inicio: U.addMonths(comp, -2) });
    ok('recorrencias.salvar', { Descricao: 'Streaming', Valor: 44.9, Dia: 22, Tipo: 'assinatura', Categoria: 'Assinaturas', Inicio: U.addMonths(comp, -2) });
    ok('recorrencias.salvar', { Descricao: 'Celular novo', Valor: 189.5, Dia: 5, Tipo: 'parcelada', Parcelas: 10, Categoria: 'Cartão de crédito', Inicio: U.addMonths(comp, -3) });
    const luz = ok('contas.salvar', { Descricao: 'Luz', Valor: 187.3, Vencimento: dia(2), Categoria: 'Contas da casa' });
    ok('contas.pagar', { ContaID: luz.ID, Valor: 100, Data: hoje });
    ok('contas.salvar', { Descricao: 'IPVA (cota única)', Valor: 940, Vencimento: dia(18), Categoria: 'Transporte' });
    ok('saldo.definir', { valor: 4380 });
    [[63.4, 'Mercado', 'Mercado da semana', -1], [28.9, 'Transporte', 'Uber', -2], [45, 'Lazer', 'Cinema', -4], [112.7, 'Mercado', 'Atacadão', -8], [19.9, 'Alimentação', 'Lanche', -3]]
      .forEach(([v, c, d, k]) => ok('gastos.salvar', { Valor: v, Categoria: c, Descricao: d, Data: dia(k) }));
  }

  // ── carteira (compras com data passada: o preço vem da cotação daquele dia) ──
  [['PETR4', '2026-03-10', 100], ['ITSA4', '2026-01-15', 300], ['IVVB11', '2026-05-04', 12], ['HGLG11', '2026-04-01', 15]]
    .forEach(([t, d, q]) => tenta('inv.mov.salvar', { Ticker: t, Data: d, Quantidade: q }));
  tenta('inv.mov.salvar', { Ticker: 'BTC', Data: '2026-02-02', Valor: 1500 });
  tenta('inv.mov.salvar', { Ticker: 'PETR4', Tipo: 'venda', Data: '2026-09-15', Quantidade: 30 });
  tenta('inv.mov.salvar', { Ticker: 'CDB Banco Exemplo', Nome: 'CDB liquidez diária', Classe: 'rendafixa', Indexador: 'CDI', Taxa: 110, Data: '2026-02-20', Valor: 5000 });
  tenta('inv.mov.salvar', { Ticker: 'Tesouro Selic 2029', Classe: 'tesouro', Indexador: 'SELIC', Taxa: 0.08, Data: '2026-06-10', Valor: 3000, Vencimento: '2029-03-01' });
  [['VALE3', 52, 0], ['ITUB4', 0, 45], ['AAPL', 0, 0]].forEach(([t, c, v]) => tenta('mkt.watch.salvar', { Ticker: t, AlvoCompra: c, AlvoVenda: v }));
  tenta('mkt.evento.salvar', { Titulo: 'Exemplo: tensão comercial EUA–China', Alvo: 'classe:exterior', Peso: -1, Inicio: dia(-5), Fim: dia(25) });

  // ── metas ──
  ok('metas.salvar', { Titulo: 'Reserva de emergência', Tipo: 'financeira', Alvo: 15000, Inicial: 0, Vinculo: 'saldo', Prazo: dia(300) });
  ok('metas.salvar', { Titulo: 'Entrada do apartamento', Tipo: 'financeira', Alvo: 60000, Inicial: 0, Atual: 8200, Vinculo: 'manual', Prazo: '2028-12-31' });
  ok('metas.salvar', { Titulo: 'Chegar a 70 kg', Tipo: 'saude', Alvo: 70, Inicial: 78, Atual: 76.5, Unidade: 'kg', Vinculo: 'manual', Prazo: dia(120) });

  // ── hábitos (com histórico) e saúde ──
  const habs = [['Ler 20 min', '📚', 7, 0.72], ['Treinar', '🏋️', 4, 0.5], ['2 L de água', '💧', 7, 0.8], ['Dormir logo depois do turno', '😴', 7, 0.6]];
  habs.forEach(([nome, ic, meta, taxa], k) => {
    const h = ok('habitos.salvar', { Nome: nome, Icone: ic, MetaSemana: meta, Ordem: k });
    for (let d = 100; d >= 1; d--) if (rnd() < taxa + (d < 20 ? 0.12 : 0)) ok('habitos.marcar', { ID: h.ID, Data: dia(-d), feito: true });
    if (k === 2) ok('habitos.marcar', { ID: h.ID, Data: hoje, feito: true });
  });
  let peso = 78;
  for (let d = 75; d >= 0; d -= 1 + Math.floor(rnd() * 3)) {
    peso += -0.09 + (rnd() - 0.5) * 0.45;
    ok('saude.salvar', { Tipo: 'peso', Valor: Math.round(peso * 10) / 10, Data: dia(-d) });
    ok('saude.salvar', { Tipo: 'sono', Valor: Math.round((5.6 + rnd() * 2.2) * 10) / 10, Data: dia(-d) });
  }
  for (let d = 30; d >= 0; d -= 2) ok('saude.salvar', { Tipo: 'treino', Valor: 30 + Math.round(rnd() * 40), Data: dia(-d) });

  // ── documentos, notas, tarefas, compras ──
  ok('docs.salvar', { Nome: 'CNH', Tipo: 'CNH', Validade: dia(21), AvisoDias: 45 });
  ok('docs.salvar', { Nome: 'Seguro do carro', Tipo: 'Seguro', Validade: dia(160) });
  ok('docs.salvar', { Nome: 'Garantia do notebook', Tipo: 'Garantia', Validade: dia(-12) });
  ok('docs.salvar', { Nome: 'RG', Tipo: 'Documento pessoal' });
  ok('notas.salvar', { Titulo: 'Wi-Fi de casa', Texto: 'Rede: CasaExemplo\nSenha: (exemplo)', Tags: 'casa', Fixada: true });
  ok('notas.salvar', { Titulo: 'Presentes de fim de ano', Texto: '• Colega 1: livro\n• Colega 2: fone\n• Amigo oculto até R$ 80', Tags: 'familia compras' });
  ok('itens.salvar', { Modulo: 'tarefas', Titulo: 'Renovar a CNH', Data: dia(5), Prioridade: 'alta' });
  ok('itens.salvar', { Modulo: 'tarefas', Titulo: 'Conferir holerite com o ponto', Data: dia(3) });
  ok('itens.salvar', { Modulo: 'tarefas', Titulo: 'Revisar a carteira de investimentos', Data: dia(0), Repetir: 'mensal' });
  ok('itens.salvar', { Modulo: 'tarefas', Titulo: 'Trocar o óleo do carro', Prioridade: 'baixa' });
  [['Café', 18.9], ['Arroz 5 kg', 27.5], ['Frango', 0], ['Detergente', 2.99]].forEach(([t, v]) => ok('itens.salvar', { Modulo: 'compras', Titulo: t, Valor: v }));

  // ── ideias e um plano salvo ──
  ok('ideias.salvar', { Titulo: 'Vender marmita fit para colegas', Descricao: 'Fazer 15 marmitas no domingo e vender para colegas de escritório por R$ 18 cada. Custo de ~R$ 9 por marmita, mais potes e uma bolsa térmica para começar.', Categoria: 'negocio', Custo: 450, RetornoMensal: 520, HorasSemana: 5 });
  ok('ideias.salvar', { Titulo: 'Curso de Power BI', Descricao: 'Aprender Power BI para tentar uma vaga de analista de dados numa empresa da área. Curso online de R$ 400, estudar 4h por semana durante 3 meses.', Categoria: 'carreira', Custo: 400, HorasSemana: 4 });
  ok('ideias.salvar', { Titulo: 'Comprar uma bicicleta elétrica financiada', Descricao: 'Bicicleta elétrica de R$ 4 mil no financiamento em 12x para ir ao trabalho sem depender de app de transporte.', Categoria: 'compra', Custo: 4000, HorasSemana: 0 });
  ok('planos.salvar', { Tipo: 'financiamento', Nome: 'Exemplo: apê de R$ 280 mil em 30 anos', Params: { valorImovel: 280000, entrada: 56000, fgts: 0, prazoMeses: 360, taxaAnual: 11.19, sistema: 'SAC', trMensal: 0.15, idade: 35, aluguel: 1200 }, Resumo: {} });
  // primeira foto da carteira (no app publicado a rotina diária faz isso sozinha)
  tenta('inv.carteira', {});
}

if (typeof module !== 'undefined') module.exports = { seedDemo, seedExemplos };
