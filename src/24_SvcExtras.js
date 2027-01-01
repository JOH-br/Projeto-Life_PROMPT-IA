/**
 * 24_SvcExtras.js — casos de uso das funções novas (extrato, cartão, orçamento, espelho de ponto, simulador de HE,
 * nota de corretagem, IR mensal, rebalanceamento, notícias com IA, comparar ativos, ideia → plano, revisão mensal,
 * remédios e consultas, sono × turno, histórico de preços, Google Agenda, anexos no Drive, resumo matinal).
 * Serviços do Google (Agenda, Drive, e-mail, Telegram) ficam em 94_Servidor.js; aqui só se usam quando existem.
 */
Object.assign(Svc, {
  // ── Extrato do banco ───────────────────────────────────────
  refsImportadas() {
    const refs = {};
    Db.all('FIN_Gastos').forEach(g => { if (g.Ref) refs[g.Ref] = true; });
    Db.all('FIN_Pagamentos').forEach(g => { if (g.Ref) refs[g.Ref] = true; });
    Db.all('FIN_Receitas').forEach(r => { if (String(r.Origem || '').indexOf('EXT:') === 0) refs[r.Origem.slice(4)] = true; });
    Db.cfg('extratoRecebidas', []).forEach(r => { refs[r] = true; });   // linhas que confirmaram uma receita prevista
    return refs;
  },

  previaExtrato(p) {
    const linhas = Extrato.ler(p.texto, { inverter: !!p.inverter, ano: p.ano || Db.today().slice(0, 4) });
    if (!linhas.length) throw new Error('Não encontrei lançamentos. Use o arquivo OFX ou o CSV exportado pelo banco (com colunas de data e valor).');
    const contas = Svc.contasEnriquecidas().filter(c => c.status !== 'paga' && String(c.RecorrenciaID || '').indexOf('cc:') !== 0);
    const receitas = Db.all('FIN_Receitas').filter(r => U.num(r.Recebido) < U.num(r.Previsto));
    // o que já entrou pelos avisos do banco (notificação/e-mail) não entra de novo pelo extrato
    const parecidos = Db.all('BANCO_Entrada').filter(e => e.Status === 'lancado').map(e => ({ id: e.ID, valor: U.num(e.Valor), data: e.Data, descricao: e.Descricao }));
    const sug = Extrato.sugerir(linhas, { contas, receitas, refs: Svc.refsImportadas(), categoria: Vida.categoria, parecidos });
    return {
      linhas: sug,
      entradas: U.round2(sug.filter(l => l.valor > 0).reduce((s, l) => s + l.valor, 0)),
      saidas: U.round2(sug.filter(l => l.valor < 0).reduce((s, l) => s - l.valor, 0)),
      duplicadas: sug.filter(l => l.duplicada).length,
      contas: contas.map(c => ({ ID: c.ID, nome: c.Descricao + ' · ' + U.brl(c.restante) + ' · ' + c.Vencimento.split('-').reverse().join('/') }))
    };
  },

  /**
   * linhas: [{data, valor, descricao, ref, acao: gasto|receita|pagar|receber|ignorar, categoria, contaId, receitaId}]
   * Lançamentos importados ficam com a data do banco como "criado em": o que é anterior ao saldo informado não mexe no saldo.
   */
  importarExtrato(p) {
    const refs = Svc.refsImportadas();
    const n = { gastos: 0, receitas: 0, pagamentos: 0, recebimentos: 0, ignoradas: 0 };
    const recebidas = [];
    (p.linhas || []).forEach(l => {
      if (!l || l.acao === 'ignorar' || !l.ref || refs[l.ref]) { n.ignoradas++; return; }
      const valor = Math.abs(U.round2(U.num(l.valor)));
      const data = U.toIso(l.data) || Db.today();
      const quando = data + ' 12:00:00';
      if (l.acao === 'pagar' && l.contaId) {
        Db.insert('FIN_Pagamentos', { ContaID: l.contaId, Data: data, Valor: valor, Forma: l.forma || 'extrato', Obs: l.descricao || '', Ref: l.ref, CriadoEm: quando });
        n.pagamentos++;
      } else if (l.acao === 'receber' && l.receitaId) {
        const r = Db.all('FIN_Receitas').find(x => x.ID === l.receitaId);
        if (!r) { n.ignoradas++; return; }
        Db.update('FIN_Receitas', r.ID, { Recebido: U.round2(U.num(r.Recebido) + valor), RecebidoEm: quando });
        recebidas.push(l.ref);
        n.recebimentos++;
      } else if (l.acao === 'receita' || (l.valor > 0 && l.acao !== 'gasto')) {
        Db.insert('FIN_Receitas', { Descricao: l.descricao || 'Entrada', Tipo: l.categoria || 'Extra', Previsto: valor, Recebido: valor, Data: data, Competencia: U.comp(data), Origem: 'EXT:' + l.ref, RecebidoEm: quando });
        n.receitas++;
      } else {
        Db.insert('FIN_Gastos', { Data: data, Descricao: l.descricao || 'Gasto', Categoria: l.categoria || 'Outros', Valor: valor, Forma: l.forma || 'extrato', Ref: l.ref, CriadoEm: quando });
        n.gastos++;
      }
      refs[l.ref] = true;
    });
    if (recebidas.length) Db.setCfg('extratoRecebidas', Db.cfg('extratoRecebidas', []).concat(recebidas).slice(-3000));
    return n;
  },

  // ── Cartões de crédito ─────────────────────────────────────
  sincronizarFaturas(cartaoId) {
    const cart = Db.all('FIN_Cartoes').find(c => c.ID === cartaoId);
    const rid = 'cc:' + cartaoId;
    const existentes = Db.all('FIN_Contas').filter(c => c.RecorrenciaID === rid);
    const pagas = {};
    Db.all('FIN_Pagamentos').forEach(pg => { pagas[pg.ContaID] = true; });
    const fat = cart ? Cartao.faturas(cart, Db.all('FIN_Gastos')) : {};
    Object.keys(fat).forEach(comp => {
      const ex = existentes.find(c => c.Competencia === comp);
      const obs = fat[comp].itens.length + ' compra(s)';
      if (ex) { if (U.round2(U.num(ex.Valor)) !== fat[comp].total || ex.Obs !== obs) Db.update('FIN_Contas', ex.ID, { Valor: fat[comp].total, Obs: obs }); }
      else Db.insert('FIN_Contas', { Descricao: 'Fatura ' + cart.Nome, Categoria: cart.Categoria || 'Cartão de crédito', Valor: fat[comp].total, Vencimento: Cartao.vencimentoEm(comp, cart.Vencimento), Competencia: comp, RecorrenciaID: rid, Parcela: '', Obs: obs });
    });
    existentes.filter(c => !fat[c.Competencia] && !pagas[c.ID]).forEach(c => Db.remove('FIN_Contas', c.ID));
    return Object.keys(fat).length;
  },

  cartoes() {
    const hoje = Db.today();
    const contas = Svc.contasEnriquecidas();
    const gastos = Db.all('FIN_Gastos');
    return Db.all('FIN_Cartoes').map(c => {
      const fat = Cartao.faturas(c, gastos);
      const atual = Cartao.faturaDe(hoje, c.Fechamento, c.Vencimento);
      const minhas = contas.filter(k => k.RecorrenciaID === 'cc:' + c.ID);
      const emAberto = U.round2(minhas.filter(k => k.status !== 'paga').reduce((s, k) => s + k.restante, 0));
      const faturas = Object.keys(fat).sort().filter(k => k >= U.addMonths(atual, -2)).slice(0, 8).map(k => {
        const conta = minhas.find(x => x.Competencia === k);
        return {
          comp: k, total: fat[k].total, vencimento: Cartao.vencimentoEm(k, c.Vencimento), fechamento: Cartao.fechamentoEm(k, c.Fechamento, c.Vencimento),
          status: conta ? conta.status : '', contaId: conta ? conta.ID : '', aberta: k === atual,
          itens: fat[k].itens.sort((a, b) => (a.data < b.data ? 1 : -1))
        };
      });
      return Object.assign({}, c, { faturaAtual: atual, faturas, emAberto, disponivel: U.num(c.Limite) ? U.round2(U.num(c.Limite) - emAberto) : null, usoPct: U.num(c.Limite) ? Math.round(emAberto / U.num(c.Limite) * 100) : null });
    });
  },

  salvarCartao(p) {
    if (!p.Nome) throw new Error('Dê um nome ao cartão.');
    const reg = { Nome: String(p.Nome).trim(), Fechamento: U.clamp(Math.round(U.num(p.Fechamento)) || 1, 1, 31), Vencimento: U.clamp(Math.round(U.num(p.Vencimento)) || 10, 1, 31), Limite: U.round2(U.num(p.Limite)), Categoria: p.Categoria || 'Cartão de crédito', Ativo: p.Ativo !== false };
    if (p.Final !== undefined) reg.Final = String(p.Final || '').replace(/\D/g, '').slice(-4);
    const c = p.ID ? Db.update('FIN_Cartoes', p.ID, reg) : Db.insert('FIN_Cartoes', reg);
    Svc.sincronizarFaturas(c.ID);
    return c;
  },

  excluirCartao(p) {
    if (Db.all('FIN_Gastos').some(g => g.CartaoID === p.ID)) throw new Error('Este cartão tem compras lançadas. Exclua as compras (ou mude o cartão delas) antes.');
    Db.removeWhere('FIN_Contas', c => c.RecorrenciaID === 'cc:' + p.ID && !Db.all('FIN_Pagamentos').some(pg => pg.ContaID === c.ID));
    return Db.remove('FIN_Cartoes', p.ID);
  },

  // ── Orçamento por categoria ────────────────────────────────
  orcamento(p) {
    const hoje = Db.today();
    const comp = (p && p.comp) || U.comp(hoje);
    const limites = Db.cfg('orcamentos', {});
    const gastoCat = Orcamento.gastoPorCategoria(comp, Db.all('FIN_Contas'), Db.all('FIN_Gastos'));
    const status = Orcamento.status(limites, gastoCat, hoje, comp);
    const semLimite = Object.keys(gastoCat).filter(k => !U.num(limites[k])).map(k => ({ categoria: k, gasto: gastoCat[k] })).sort((a, b) => b.gasto - a.gasto);
    // média dos últimos 3 meses por categoria: base para sugerir o limite
    const media = {};
    [1, 2, 3].forEach(n => {
      const g = Orcamento.gastoPorCategoria(U.addMonths(comp, -n), Db.all('FIN_Contas'), Db.all('FIN_Gastos'));
      Object.keys(g).forEach(k => { media[k] = (media[k] || 0) + g[k] / 3; });
    });
    Object.keys(media).forEach(k => { media[k] = Math.round(media[k]); });
    return { comp, limites, status, semLimite, media, total: { limite: U.round2(status.reduce((s, x) => s + x.limite, 0)), gasto: U.round2(status.reduce((s, x) => s + x.gasto, 0)) } };
  },

  salvarOrcamento(p) {
    const lim = Object.assign({}, Db.cfg('orcamentos', {}));
    if (p.limites) Object.keys(p.limites).forEach(k => { const v = U.round2(U.num(p.limites[k])); if (v > 0) lim[k] = v; else delete lim[k]; });
    if (p.categoria) { const v = U.round2(U.num(p.limite)); if (v > 0) lim[p.categoria] = v; else delete lim[p.categoria]; }
    Db.setCfg('orcamentos', lim);
    return Svc.orcamento({ comp: p.comp });
  },

  // ── Salário: espelho de ponto e simulador de HE ────────────
  previaEspelho(p) {
    const dias = Espelho.ler(p.texto, Db.today());
    if (!dias.length) throw new Error('Não achei dias com batidas. Copie a tabela do espelho (data + horários), ou envie o PDF/CSV.');
    const ja = {};
    Db.all('PONTO_Dias').forEach(r => { ja[r.Data] = r.Marcacoes || r.Tipo; });
    return { dias: dias.map(d => Object.assign({}, d, { existente: ja[d.data] || '' })), texto: dias.map(d => d.linha).join('\n') };
  },

  /** "Se eu fizer X horas extras no mês M": calcula a folha que paga essas horas com e sem elas. */
  simularHE(p) {
    const cfg = Svc.payrollConfig();
    const reg = Svc.registrosPonto();
    const comp = (p && p.comp) || U.comp(Db.today());
    const compPaga = Payroll.config(cfg).variaveisMesSeguinte ? U.addMonths(comp, 1) : comp;
    const extra = { he: Math.round(U.num(p.he50) * 60), he100: Math.round(U.num(p.he100) * 60), noturno: Math.round(U.num(p.noturnas) * 60) };
    const horas = (extra.he + extra.he100) / 60;
    if (!(horas > 0) && !(extra.noturno > 0)) throw new Error('Informe as horas extras.');
    const base = Payroll.calcFolha(compPaga, reg, cfg);
    const sim = Payroll.calcFolha(compPaga, reg, Object.assign({}, cfg, { simularExtra: extra }));
    const resumo = f => ({ bruto: f.totalProventos, descontos: f.totalDescontos, liquido: f.liquidoAjustado, inss: (f.descontos.find(d => /INSS/i.test(d.nome)) || { valor: 0 }).valor, irrf: (f.descontos.find(d => /IRRF|imposto de renda/i.test(d.nome)) || { valor: 0 }).valor });
    const a = resumo(base), b = resumo(sim);
    const novos = sim.proventos.filter(x => { const y = base.proventos.find(z => z.nome === x.nome); return !y || y.valor !== x.valor; })
      .map(x => { const y = base.proventos.find(z => z.nome === x.nome); return { nome: x.nome, ref: x.ref, antes: y ? y.valor : 0, depois: x.valor, diferenca: U.round2(x.valor - (y ? y.valor : 0)) }; });
    const dLiq = U.round2(b.liquido - a.liquido), dBruto = U.round2(b.bruto - a.bruto);
    return {
      comp, compPaga, dataPagamento: sim.dataPagamento, extra, horas, antes: a, depois: b, itens: novos,
      deltaBruto: dBruto, deltaLiquido: dLiq, impostos: U.round2(dBruto - dLiq),
      porHoraLiquida: horas ? U.round2(dLiq / horas) : null, porHoraBruta: horas ? U.round2(dBruto / horas) : null,
      valorHora: base.valorHora, fgts: U.round2(dBruto * 0.08)
    };
  },

  // ── Investimentos: nota de corretagem, IR, rebalanceamento ──
  previaNota(p) {
    const nota = NotaCorretagem.ler(p.texto);
    if (!nota.operacoes.length) throw new Error('Não achei operações. Copie o texto da nota (a parte “Negócios realizados”) ou envie o PDF.');
    const ativos = Db.all('INV_Ativos');
    nota.operacoes.forEach(o => {
      const a = o.ticker && ativos.find(x => U.fold(x.Ticker) === U.fold(o.ticker));
      o.ativoId = a ? a.ID : '';
      o.classe = a ? a.Classe : (/11$/.test(o.ticker) ? 'fii' : /3[2-5]$/.test(o.ticker) ? 'bdr' : 'acao');
    });
    return nota;
  },

  importarNota(p) {
    const data = U.toIso(p.data);
    if (!data) throw new Error('Informe a data do pregão.');
    let n = 0;
    (p.operacoes || []).forEach(o => {
      if (!o || o.ignorar || !o.ticker || !(U.num(o.quantidade) > 0)) return;
      Svc.movimentar({ AtivoID: o.ativoId || '', Ticker: o.ticker, Classe: o.classe, Data: data, Tipo: o.tipo === 'venda' ? 'venda' : 'compra', Quantidade: U.num(o.quantidade), Preco: U.num(o.preco), Taxas: U.num(o.taxas), Obs: 'nota de corretagem' });
      n++;
    });
    return { importadas: n };
  },

  irMensal() {
    const r = IrMensal.apurar(Db.all('INV_Ativos'), Db.all('INV_Movimentos'));
    const contas = Db.all('FIN_Contas');
    r.meses.forEach(m => { m.contaLancada = contas.some(c => c.RecorrenciaID === 'darf:' + m.comp); });
    return r;
  },

  lancarDarf(p) {
    const m = IrMensal.apurar(Db.all('INV_Ativos'), Db.all('INV_Movimentos')).meses.find(x => x.comp === p.comp);
    if (!m) throw new Error('Mês sem vendas.');
    const valor = U.round2(m.darf + (m.cripto.imposto || 0));
    if (!(valor > 0)) throw new Error('Não há imposto a pagar neste mês.');
    if (Db.all('FIN_Contas').some(c => c.RecorrenciaID === 'darf:' + m.comp)) throw new Error('A DARF deste mês já está nas contas.');
    return Db.insert('FIN_Contas', { Descricao: 'DARF ' + (m.darf ? '6015' : '') + (m.darf && m.cripto.imposto ? ' + ' : '') + (m.cripto.imposto ? '4600' : '') + ' (IR ' + m.comp.slice(5) + '/' + m.comp.slice(0, 4) + ')', Categoria: 'Impostos', Valor: valor, Vencimento: m.vencimento, Competencia: U.comp(m.vencimento), RecorrenciaID: 'darf:' + m.comp, Parcela: '', Obs: 'IR sobre vendas em bolsa' });
  },

  alocacaoAlvo() { return Db.cfg('alocacaoAlvo', {}); },
  salvarAlocacaoAlvo(p) {
    const alvo = {};
    Object.keys(p.alvo || {}).forEach(k => { const v = U.num(p.alvo[k]); if (v > 0) alvo[k] = Math.round(v * 10) / 10; });
    const soma = Object.keys(alvo).reduce((s, k) => s + alvo[k], 0);
    if (Object.keys(alvo).length && Math.abs(soma - 100) > 0.5) throw new Error('A soma do alvo precisa dar 100% (está em ' + soma.toFixed(1).replace('.', ',') + '%).');
    Db.setCfg('alocacaoAlvo', alvo);
    return alvo;
  },
  rebalancear(p) {
    return Object.assign(Rebalancear.calcular(p.alocacao || [], Svc.alocacaoAlvo(), p.aporte), { alvo: Svc.alocacaoAlvo() });
  },

  // ── Mercado: notícias com IA e comparação ──────────────────
  analisarNoticias(p) {
    const info = Mercado.normalizar(p.ticker);
    const noticias = Mercado.noticias(info);
    const sent = Quant.sentimento(noticias, Date.now());
    const regras = {
      modo: 'regras', sentimento: sent.valor, n: sent.n,
      resumo: !sent.n ? 'Sem notícias recentes para ' + info.ticker + '.' : 'Leitura automática de ' + sent.n + ' manchete(s): tom ' + (sent.valor > 0.15 ? 'positivo' : sent.valor < -0.15 ? 'negativo' : 'neutro') + '.',
      positivos: sent.itens.filter(i => i.sentimento > 0.2).slice(0, 3).map(i => i.titulo),
      riscos: sent.itens.filter(i => i.sentimento < -0.2).slice(0, 3).map(i => i.titulo)
    };
    if (!noticias.length || typeof Ai === 'undefined' || !Ai.chave || !Ai.chave()) return Object.assign(regras, { aviso: typeof Ai === 'undefined' || !Ai.chave || !Ai.chave() ? 'Com a IA ligada (sua chave GEMINI_API_KEY em Configurações do projeto → Propriedades do script), vem um resumo escrito das notícias.' : '' });
    const cache = Kv.get('noticiasIa:' + info.ticker);
    if (cache) return cache;
    try {
      const txt = Ai.chamar(
        'Você é um analista de mercado. Leia as manchetes e responda SÓ com JSON válido no formato ' +
        '{"resumo":"2-3 frases em português","tom":"positivo|neutro|negativo","positivos":["..."],"riscos":["..."],"oQueAcompanhar":["..."]}. ' +
        'Não invente fatos além das manchetes. Não recomende compra ou venda.',
        'ATIVO: ' + info.ticker + ' (' + (info.nome || '') + ')\nMANCHETES:\n' + noticias.slice(0, 12).map(n => '- ' + n.titulo + (n.fonte ? ' (' + n.fonte + ')' : '') + (n.data ? ' ' + n.data : '')).join('\n'), 700);
      const j = JSON.parse(String(txt).replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
      const out = { modo: 'ia', sentimento: sent.valor, n: sent.n, resumo: j.resumo || '', tom: j.tom || '', positivos: j.positivos || [], riscos: j.riscos || [], acompanhar: j.oQueAcompanhar || [] };
      Kv.put('noticiasIa:' + info.ticker, out, 3 * 3600);
      return out;
    } catch (e) {
      return Object.assign(regras, { aviso: 'A IA não respondeu agora (' + e.message + '); mostrando a leitura automática.' });
    }
  },

  compararAtivos(p) {
    if (!p.a || !p.b) throw new Error('Escolha os dois ativos.');
    const ia = Mercado.normalizar(p.a), ib = Mercado.normalizar(p.b);
    const range = p.range || '5y';   // o mesmo histórico da análise (aproveita o cache)
    const sa = Mercado.historico(ia, range), sb = Mercado.historico(ib, range);
    let cdi = 10;
    try { const m = Svc.macro(); cdi = (m && (m.cdiAnual || m.cdi12m)) || cdi; } catch (e) { /* usa 10% a.a. */ }
    return Object.assign(Comparar.calcular(sa, sb, [ia.ticker, ib.ticker], cdi), { cdiAnual: cdi, nomesLongos: [sa.nome || ia.nome, sb.nome || ib.nome] });
  },

  // ── Ideias → plano, metas e tarefas ────────────────────────
  passosIdeia(ideia) {
    const PASSOS = {
      negocio: ['Validar: conversar com 5 possíveis clientes', 'Calcular custo por unidade e preço de venda', 'Fazer um teste pequeno (até 10% do custo)', 'Medir o resultado do teste e decidir: seguir, ajustar ou parar'],
      compra: ['Pesquisar 3 opções e o preço médio', 'Decidir à vista × parcelado (Planos → À vista × parcelado)', 'Separar o valor numa reserva própria', 'Comprar quando a meta chegar a 100%'],
      carreira: ['Listar o que precisa aprender e o custo', 'Reservar horário fixo na semana', 'Fazer a primeira aula/módulo', 'Revisar o progresso em 30 dias'],
      investimento: ['Ler sobre o ativo e o risco (Mercado & análise)', 'Definir quanto da carteira pode ir para isso', 'Fazer o primeiro aporte pequeno', 'Revisar em 3 meses'],
      pessoal: ['Definir o que é “pronto”', 'Dar o primeiro passo esta semana', 'Revisar em 30 dias']
    };
    let passos = PASSOS[ideia.Categoria] || PASSOS.pessoal;
    if (typeof Ai !== 'undefined' && Ai.chave && Ai.chave()) {
      try {
        const txt = Ai.chamar('Responda só com uma lista de 3 a 5 passos curtos (até 70 caracteres cada), um por linha, sem numeração, em português do Brasil. Passos baratos e concretos para começar.',
          'IDEIA: ' + ideia.Titulo + '. ' + (ideia.Descricao || '') + (ideia.FeedbackIA ? '\nFEEDBACK JÁ RECEBIDO: ' + String(ideia.FeedbackIA).slice(0, 2500) : ''), 400);
        const ls = String(txt).split(/\r?\n/).map(s => s.replace(/^[-*•\d.)\s]+/, '').trim()).filter(s => s.length > 3).slice(0, 5);
        if (ls.length >= 3) passos = ls;
      } catch (e) { /* fica com o modelo */ }
    }
    return passos;
  },

  ideiaParaPlano(p) {
    const lista = Svc.ideias();
    const ideia = lista.ideias.find(i => i.ID === p.ID);
    if (!ideia) throw new Error('Ideia não encontrada.');
    if (ideia.PlanoID && Db.all('PLAN_Planos').some(x => x.ID === ideia.PlanoID)) throw new Error('Esta ideia já virou plano.');
    const hoje = Db.today();
    const cap = lista.capacidade;
    const custo = U.num(ideia.Custo);
    let meta = null;
    if (custo > 0) {
      const porMes = Math.max(50, U.num(cap.sobraMensal) * 0.5);
      const meses = U.clamp(Math.ceil(custo / porMes), 1, 60);
      meta = Svc.salvarMeta({ Titulo: ideia.Titulo, Tipo: 'financeira', Alvo: custo, Inicial: 0, Atual: 0, Unidade: 'R$', Prazo: U.addMonthsIso(hoje, meses), Vinculo: 'manual', Obs: 'Criada a partir da ideia' });
    }
    const passos = Svc.passosIdeia(ideia);
    const tarefa = Svc.salvarItem({ Modulo: 'tarefas', Titulo: 'Ideia: ' + ideia.Titulo, Detalhe: 'Plano criado a partir de Ideias', Data: U.addDays(hoje, 7 * passos.length), Prioridade: 'media' });
    passos.forEach((s, k) => Svc.salvarItem({ Modulo: 'tarefas', Titulo: s, Data: U.addDays(hoje, 7 * (k + 1)), Pai: tarefa.ID }));
    const plano = Db.insert('PLAN_Planos', { Tipo: 'ideia', Nome: ideia.Titulo, Params: { ideiaId: ideia.ID, custo, retornoMensal: U.num(ideia.RetornoMensal) }, Resumo: { passos, metaId: meta ? meta.ID : '', tarefaId: tarefa.ID, score: ideia.avaliacao && ideia.avaliacao.score }, AtualizadoEm: Db.now() });
    Db.update('IDEIAS', ideia.ID, { Status: 'fazendo', MetaID: meta ? meta.ID : '', PlanoID: plano.ID, AtualizadoEm: Db.now() });
    return { plano, meta, tarefa, passos };
  },

  // ── Metas: revisão mensal guiada ───────────────────────────
  revisao() {
    const hoje = Db.today();
    const comp = Number(hoje.slice(8, 10)) <= 10 ? U.addMonths(U.comp(hoje), -1) : U.comp(hoje);
    const feitas = Db.cfg('revisoes', {});
    return {
      comp, feita: feitas[comp] || null, ultimas: Object.keys(feitas).sort().reverse().slice(0, 6).map(k => ({ comp: k, em: feitas[k].em, notaId: feitas[k].notaId })),
      metas: Svc.metas().filter(m => m.pct < 100),
      perguntas: [
        ['ganhos', 'O que deu certo neste mês?'],
        ['travas', 'O que travou ou atrasou?'],
        ['dinheiro', 'Como foi o dinheiro (gastos fora do plano, sobras)?'],
        ['foco', 'Qual é o foco do próximo mês (1 a 3 coisas)?']
      ]
    };
  },

  salvarRevisao(p) {
    const comp = String(p.comp || U.comp(Db.today())).slice(0, 7);
    const linhas = [];
    (p.metas || []).forEach(m => {
      const at = Db.all('METAS').find(x => x.ID === m.ID);
      if (!at) return;
      if (m.Atual !== undefined && m.Atual !== '' && U.num(m.Atual) !== U.num(at.Atual) && (at.Vinculo || 'manual') === 'manual') Db.update('METAS', at.ID, { Atual: U.num(m.Atual) });
      linhas.push('- **' + at.Titulo + '**: ' + (m.Atual !== undefined && m.Atual !== '' ? m.Atual : at.Atual) + ' de ' + at.Alvo + (at.Unidade ? ' ' + at.Unidade : ''));
    });
    const r = p.respostas || {};
    const sec = (t, k) => r[k] ? '\n## ' + t + '\n' + String(r[k]).trim() + '\n' : '';
    const nome = comp.slice(5) + '/' + comp.slice(0, 4);
    const texto = '# Revisão de ' + nome + '\n' + (linhas.length ? '\n## Metas\n' + linhas.join('\n') + '\n' : '') +
      sec('Deu certo', 'ganhos') + sec('Travou', 'travas') + sec('Dinheiro', 'dinheiro') + sec('Foco do próximo mês', 'foco');
    const feitas = Object.assign({}, Db.cfg('revisoes', {}));
    const ex = feitas[comp] && Db.all('NOTAS').find(n => n.ID === feitas[comp].notaId);
    const nota = ex ? Db.update('NOTAS', ex.ID, { Texto: texto, AtualizadoEm: Db.now() }) : Svc.salvarNota({ Titulo: 'Revisão de ' + nome, Texto: texto, Tags: 'revisao, metas' });
    feitas[comp] = { em: Db.now(), notaId: nota.ID };
    Db.setCfg('revisoes', feitas);
    return { nota, comp };
  },

  // ── Saúde: remédios, consultas, sono × turno ───────────────
  saudeExtras(p) {
    const hoje = Db.today();
    const agora = (p && p.agora) || '';
    const itens = Db.all('LIFE_Itens');
    const remedios = itens.filter(i => i.Modulo === 'remedio');
    const regs = Db.all('HAB_Registros').filter(r => String(r.ID).indexOf('rem|') === 0 && r.Data === hoje);
    const consultas = itens.filter(i => i.Modulo === 'consulta' && !i.Feito).sort((a, b) => ((a.Data || '9') + (a.Hora || '') < (b.Data || '9') + (b.Hora || '') ? -1 : 1));
    return { remedios, doses: Remedios.doses(remedios, regs, hoje, agora), consultas, sono: Svc.sonoTurno() };
  },

  marcarDose(p) {
    const ex = Db.all('HAB_Registros').find(r => r.ID === p.id);
    if (ex) { Db.remove('HAB_Registros', ex.ID); return { tomada: false }; }
    const partes = String(p.id).split('|');
    Db.insert('HAB_Registros', { ID: p.id, HabitoID: 'rem:' + partes[1], Data: partes[2] || Db.today() });
    return { tomada: true };
  },

  /** Minutos noturnos por dia (turno que começou no dia), dos últimos 4 meses de ponto. */
  noturnoPorDia() {
    const out = {};
    try {
      const cfg = Svc.payrollConfig(), reg = Svc.registrosPonto();
      const hoje = Db.today();
      [3, 2, 1, 0].forEach(n => {
        Payroll.calcPeriodo(U.addMonths(U.comp(hoje), -n), reg, cfg).dias.forEach(d => { if (!d.previsto) out[d.data] = d.noturno; });
      });
    } catch (e) { /* sem ponto */ }
    return out;
  },

  sonoTurno() {
    const sono = Db.all('SAU_Medidas').filter(m => m.Tipo === 'sono' && m.Data >= U.addDays(Db.today(), -120));
    return SonoTurno.analisar(sono, Svc.noturnoPorDia());
  },

  // ── Compras: histórico de preços ───────────────────────────
  precos() { return Precos.resumo(Db.all('COMP_Precos')); },
  excluirPreco(p) { return Db.remove('COMP_Precos', p.ID); },

  // ── Agenda e documentos (serviços do Google) ───────────────
  criarEvento(p) {
    if (typeof Calendario === 'undefined' || !Calendario.criar) throw new Error('Criar evento no Google Agenda funciona só no app publicado.');
    if (!p.titulo || !U.toIso(p.data)) throw new Error('Informe o título e a data.');
    return Calendario.criar({ titulo: String(p.titulo).slice(0, 200), data: U.toIso(p.data), hora: p.hora || '', duracaoMin: U.num(p.duracaoMin) || 60, descricao: p.descricao || '', lembreteMin: p.lembreteMin === undefined ? 30 : U.num(p.lembreteMin) });
  },

  anexarDocumento(p) {
    const d = Db.all('DOC_Itens').find(x => x.ID === p.ID);
    if (!d) throw new Error('Documento não encontrado.');
    if (typeof Arquivos === 'undefined') throw new Error('O anexo vai para o seu Google Drive — funciona só no app publicado.');
    if (!p.base64) throw new Error('Escolha o arquivo.');
    if (String(p.base64).length > 14e6) throw new Error('Arquivo grande demais (máx. ~10 MB).');
    const f = Arquivos.salvar({ nome: p.nome || d.Nome, mime: p.mime || 'application/octet-stream', base64: p.base64 });
    if (d.AnexoID) { try { Arquivos.lixeira(d.AnexoID); } catch (e) { /* já não existe */ } }
    return Db.update('DOC_Itens', d.ID, { Anexo: f.url, AnexoID: f.id, AnexoNome: p.nome || d.Nome });
  },

  removerAnexo(p) {
    const d = Db.all('DOC_Itens').find(x => x.ID === p.ID);
    if (!d) throw new Error('Documento não encontrado.');
    if (d.AnexoID && typeof Arquivos !== 'undefined') { try { Arquivos.lixeira(d.AnexoID); } catch (e) { /* */ } }
    return Db.update('DOC_Itens', d.ID, { Anexo: '', AnexoID: '', AnexoNome: '' });
  },

  // ── Assistente: resumo matinal ─────────────────────────────
  /** O dia em poucas linhas: saldo, contas, agenda, remédios, tarefas, alertas. Usado no e-mail, no Telegram e na tela. */
  resumoMatinal() {
    const p = Svc.painel();
    const hoje = p.hoje;
    const blocos = [];
    const add = (titulo, linhas) => { if (linhas.length) blocos.push({ titulo, linhas }); };
    add('Dinheiro', [
      'Saldo: ' + U.brl(p.saldo.valor),
      p.projecao && p.projecao.primeiroNegativo ? 'Atenção: o saldo fica negativo em ' + Insights.dataBr(p.projecao.primeiroNegativo) : '',
      p.resumo ? 'Sobra prevista no mês: ' + U.brl(p.resumo.sobraPrevista) : ''
    ].filter(Boolean));
    const contas = Svc.contasEnriquecidas().filter(c => c.status !== 'paga' && (c.status === 'vencida' || (c.diasParaVencer !== null && c.diasParaVencer <= 2)));
    add('Contas', contas.slice(0, 8).map(c => c.Descricao + ' · ' + U.brl(c.restante) + ' · ' + (c.status === 'vencida' ? 'VENCIDA' : c.diasParaVencer === 0 ? 'vence hoje' : 'vence em ' + c.diasParaVencer + 'd')));
    let ag = [];
    try { ag = Svc.agenda({ dias: 1 }).itens.filter(i => i.data === hoje && i.tipo !== 'conta' && i.tipo !== 'receita'); } catch (e) { ag = []; }
    add('Hoje', ag.slice(0, 8).map(i => (i.hora ? i.hora + ' ' : '') + i.titulo));
    const sx = Svc.saudeExtras({});
    add('Remédios', sx.doses.map(d => d.hora + ' ' + d.nome + (d.dose ? ' (' + d.dose + ')' : '')));
    add('Tarefas', p.tarefasHoje.map(t => t.Titulo + (t.Data < hoje ? ' (atrasada)' : '')));
    add('Atenção', p.insights.filter(i => i.nivel === 'alerta' || i.nivel === 'aviso').slice(0, 5).map(i => i.titulo));
    if (p.carteira) add('Carteira', [U.brl(p.carteira.total) + ' · resultado ' + U.brl(p.carteira.resultado)]);
    const dataBr = hoje.split('-').reverse().join('/');
    try {
      const cc = Svc.contextoCasa(hoje), l = [];
      (cc.rodizioHoje || []).forEach(t => l.push('🚗 ' + t));
      if ((cc.casaAcabando || []).length) l.push('🥫 Acabando: ' + cc.casaAcabando.slice(0, 6).map(i => i.nome).join(', ') + ' (já na lista de compras)');
      (cc.casaVencendo || []).forEach(i => l.push('📆 ' + i.nome + (i.dias <= 0 ? ' vence hoje' : ' vence em ' + i.dias + ' dia(s)')));
      (cc.viagens || []).forEach(v => l.push('🧳 ' + v.destino + ' em ' + v.faltam + ' dia(s)' + (v.atrasados.length ? ' · falta: ' + v.atrasados.slice(0, 2).join('; ') : '')));
      const cl = Svc.climaHoje();
      if (cl) l.unshift('🌤️ ' + Math.round(cl.min) + '–' + Math.round(cl.max) + '°C' + (cl.chuva >= 40 ? ', chuva ' + cl.chuva + '%' : ''));
      add('Casa e rua', l);
    } catch (e) { /* módulo casa sem dados */ }
    const texto = 'Bom dia! Resumo de ' + dataBr + '\n\n' + blocos.map(b => b.titulo.toUpperCase() + '\n' + b.linhas.map(l => '• ' + l).join('\n')).join('\n\n');
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = '<div style="font-family:Inter,system-ui,sans-serif;font-size:14px;line-height:1.55;color:#14202b;max-width:560px">' +
      '<h2 style="margin:0 0 4px;color:#0b8c8f">Bom dia!</h2><div style="color:#667;margin-bottom:14px">Resumo de ' + dataBr + '</div>' +
      blocos.map(b => '<div style="margin:0 0 14px"><div style="font-weight:700;text-transform:uppercase;font-size:12px;letter-spacing:.06em;color:#0b8c8f">' + esc(b.titulo) + '</div>' +
        b.linhas.map(l => '<div>' + esc(l) + '</div>').join('') + '</div>').join('') +
      '<div style="color:#99a;font-size:12px">Enviado pelo Life.</div></div>';
    return { data: hoje, assunto: 'Life · seu dia ' + dataBr, texto, html, blocos };
  }
});

// ── "E se eu tivesse mantido?" (carteira simulada, guardada no CFG 'carteiraSimulada') ──
Object.assign(Svc, {
  itensSim() { return (Db.cfg('carteiraSimulada', []) || []).filter(x => x && x.Ticker); },

  simCarteira() {
    const itens = Svc.itensSim();
    const hoje = Db.today();
    const watch = Db.all('MKT_Watchlist').map(w => w.Ticker).filter(t => !itens.some(i => String(i.Ticker).toUpperCase() === String(t).toUpperCase()));
    if (!itens.length) return { itens, linhas: [], totais: null, leitura: [], watchFaltando: watch };
    // um histórico por ticker, do tamanho da compra mais antiga (sem data: 10 anos, para achar desdobramentos)
    const porTk = {};
    itens.forEach(i => {
      const tk = String(i.Ticker).toUpperCase().trim(), d = SimCarteira.data(i.Data);
      const r = d ? Mercado.rangeDesde(d, hoje) : '10y';
      const ordem = ['1y', '2y', '5y', '10y', 'max'];
      porTk[tk] = !porTk[tk] || ordem.indexOf(r) > ordem.indexOf(porTk[tk]) ? r : porTk[tk];
    });
    const series = {}, moedas = {};
    Object.keys(porTk).forEach(tk => {
      try {
        const info = Mercado.normalizar(tk);
        const s = Mercado.historico(info, porTk[tk]);
        series[tk] = s;
        if (s.moeda && s.moeda !== 'BRL') moedas[s.moeda] = true;
      } catch (e) { series[tk] = { erro: tk + ': ' + e.message }; }
    });
    // dólar (ativos lá fora): hoje e no dia da compra
    const fx = {}, fxSerie = {};
    Object.keys(moedas).forEach(m => {
      if (m !== 'USD') return;
      try { const s = Mercado.historico(Mercado.normalizar('USD'), '10y'); fxSerie.USD = s; fx.USD = U.num(s.preco || s.c[s.c.length - 1]); } catch (e) { /* sem conversão */ }
    });
    const datas = itens.map(i => SimCarteira.data(i.Data)).concat(itens.map(i => SimCarteira.data(i.DataVenda))).filter(Boolean).sort();
    let cdiFator = null;
    if (datas.length) {
      try {
        const ctxT = Invest.ctxTaxas(Mercado.taxas(datas[0], hoje));
        const fer = U.feriadosEntre(datas[0], hoje);
        const cdi = { Indexador: 'CDI', Taxa: 100 };
        cdiFator = (de, ate) => Invest.fatorPeriodo(cdi, de, ate, ctxT, fer);
      } catch (e) { cdiFator = null; }
    }
    const r = SimCarteira.calcular(itens, series, { hoje, cdiFator, fx, fxEm: (m, iso) => (fxSerie[m] ? Invest.precoEm(fxSerie[m], iso) : null) });
    return Object.assign(r, { itens, watchFaltando: watch, hoje });
  },

  salvarItemSim(p) {
    const tk = String(p.Ticker || '').toUpperCase().trim();
    if (!tk) throw new Error('Informe o ticker.');
    const lista = Svc.itensSim();
    const item = {
      id: p.id || 's' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), Ticker: tk,
      Qtd: U.num(p.Qtd) || '', PrecoPago: U.num(p.PrecoPago) || '', TotalPago: U.num(p.TotalPago) || '',
      Data: SimCarteira.data(p.Data) || '', TotalVenda: U.num(p.TotalVenda) || '', DataVenda: SimCarteira.data(p.DataVenda) || ''
    };
    if (String(p.Data || '').trim() && !item.Data) throw new Error('Data não entendida: use dd/mm/aaaa, mm/aaaa ou só o ano.');
    if (!item.Qtd && !item.TotalPago) throw new Error('Informe a quantidade ou o total pago.');
    if (!item.PrecoPago && !item.Data && !(item.TotalPago && item.Qtd)) throw new Error('Informe o preço pago por ação, o total pago com a quantidade, ou a data da compra.');
    const i = lista.findIndex(x => x.id === item.id);
    if (i >= 0) lista[i] = item; else lista.push(item);
    Db.setCfg('carteiraSimulada', lista);
    return item;
  },

  excluirItemSim(p) {
    Db.setCfg('carteiraSimulada', Svc.itensSim().filter(x => x.id !== p.id));
    return { ok: true };
  }
});
