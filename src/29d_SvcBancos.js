/**
 * 29d_SvcBancos.js — entrada do banco, só leitura e sem custo: avisos de notificação (Android) e de e-mail (Gmail)
 * caem numa caixa para conferir; com um toque viram gasto, compra no cartão, pagamento de conta ou receita.
 * O mesmo lançamento vindo por outro caminho (notificação × e-mail × extrato OFX) fica marcado como repetido.
 */
Object.assign(Svc, {
  /** Lançado no Financeiro ou já na caixa (de outro caminho)? → {texto} ou null. */
  lancamentoParecido(item, ref) {
    const perto = d => d && Math.abs(U.diffDays(String(d).slice(0, 10), item.data)) <= 3;
    const cand = [];
    Db.all('FIN_Gastos').filter(g => perto(g.Data)).forEach(g => cand.push({ valor: -U.num(g.Valor), data: g.Data, descricao: g.Descricao, onde: 'gasto' }));
    Db.all('FIN_Pagamentos').filter(g => perto(g.Data)).forEach(g => cand.push({ valor: -U.num(g.Valor), data: g.Data, descricao: g.Obs || '', onde: 'pagamento' }));
    Db.all('FIN_Receitas').filter(r => U.num(r.Recebido) > 0 && perto(r.RecebidoEm || r.Data)).forEach(r => cand.push({ valor: U.num(r.Recebido), data: String(r.RecebidoEm || r.Data).slice(0, 10), descricao: r.Descricao, onde: 'receita' }));
    Db.all('BANCO_Entrada').filter(e => e.Ref !== ref && e.Status !== 'ignorado' && e.Status !== 'duplicado' && perto(e.Data)).forEach(e => cand.push({ valor: U.num(e.Valor), data: e.Data, descricao: e.Descricao, onde: e.Origem === 'email' ? 'e-mail' : 'notificação' }));
    const m = cand.find(c => Bancos.parecido(c, item));
    return m ? { texto: 'igual a ' + m.onde + ': ' + (m.descricao || '') + ' em ' + m.data.split('-').reverse().slice(0, 2).join('/') } : null;
  },

  /** Avisos chegando. mensagens: [{texto, titulo?, app?, quando ('yyyy-MM-dd HH:mm'), origem: notificacao|email}] */
  receberAvisos(p) {
    const hoje = Db.today();
    const out = { novas: 0, repetidas: 0, ignoradas: 0, duplicadas: 0 };
    const refs = {};
    Db.all('BANCO_Entrada').forEach(e => { refs[e.Ref] = true; });
    (p.mensagens || []).forEach(m => {
      const texto = [m.titulo, m.texto].filter(Boolean).join(' · ').replace(/\s+/g, ' ').trim().slice(0, 1200);
      const quando = String(m.quando || Db.now());
      const origem = m.origem === 'email' ? 'email' : 'notificacao';
      const r = Bancos.ler(texto, { quando, hoje, app: m.app });
      if (!r) { out.ignoradas++; return; }
      // mesmo texto no mesmo minuto = a mesma notificação repetida; em outro minuto pode ser outra compra igual (vira "repetido", dá para reabrir)
      const ref = Bancos.ref(origem, texto, quando.slice(0, 16));
      if (refs[ref]) { out.repetidas++; return; }
      refs[ref] = true;
      const valor = r.sinal * r.valor, desc = Bancos.descricao(r);
      const dup = Svc.lancamentoParecido({ valor, data: r.data, descricao: desc }, ref);
      Db.insert('BANCO_Entrada', { Origem: origem, App: String(m.app || '').slice(0, 60), Tipo: r.tipo, Valor: valor, Data: r.data, Hora: r.hora, Descricao: desc, Estabelecimento: r.estabelecimento, Cartao: r.cartao, Credito: !!r.credito, Texto: texto, Status: dup ? 'duplicado' : 'pendente', Sugestao: dup ? dup.texto : '', Ref: ref });
      if (dup) out.duplicadas++; else out.novas++;
    });
    if (out.novas) Svc.alertar('BANCO', 'atencao', out.novas + ' lançamento(s) do banco para conferir', 'Em Financeiro → Do banco: confira e lance com um toque.');
    return out;
  },

  /** A caixa: pendentes com a sugestão (pagar conta, receber receita, compra no cartão, gasto ou receita). */
  bancosEntrada() {
    const todos = Db.all('BANCO_Entrada').sort((a, b) => ((a.Data + a.Hora) < (b.Data + b.Hora) ? 1 : -1));
    const pend = todos.filter(e => e.Status === 'pendente');
    const contas = Svc.contasEnriquecidas().filter(c => c.status !== 'paga' && String(c.RecorrenciaID || '').indexOf('cc:') !== 0);
    const receitas = Db.all('FIN_Receitas').filter(r => U.num(r.Recebido) < U.num(r.Previsto));
    const sug = Extrato.sugerir(pend.map(e => ({ data: e.Data, valor: U.num(e.Valor), descricao: e.Descricao, ref: e.Ref })), { contas, receitas, refs: Svc.refsImportadas(), categoria: Vida.categoria });
    const cartoes = Db.all('FIN_Cartoes').filter(c => c.Ativo !== false);
    const pendentes = pend.map((e, i) => {
      const s = sug[i];
      const o = Object.assign({}, e, { acao: s.acao, categoria: s.categoria || (U.num(e.Valor) > 0 ? 'Extra' : 'Outros'), contaId: s.contaId || '', contaNome: s.contaNome || '', receitaId: s.receitaId || '', receitaNome: s.receitaNome || '', cartaoId: '' });
      const credito = e.Credito === true || e.Credito === 'TRUE' || e.Credito === 'true';
      if (U.num(e.Valor) < 0 && credito && s.acao === 'gasto') {
        const c = cartoes.find(x => x.Final && String(x.Final) === String(e.Cartao)) || (cartoes.length === 1 ? cartoes[0] : null);
        if (c) { o.acao = 'cartao'; o.cartaoId = c.ID; o.cartaoNome = c.Nome; }
      }
      return o;
    });
    return {
      pendentes,
      recentes: todos.filter(e => e.Status !== 'pendente').slice(0, 40),
      cartoes: cartoes.map(c => ({ ID: c.ID, Nome: c.Nome, Final: c.Final || '' })),
      contas: contas.map(c => ({ ID: c.ID, nome: c.Descricao + ' · ' + U.brl(c.restante) + ' · ' + c.Vencimento.split('-').reverse().join('/') })),
      cfg: { gmailBancos: !!Db.cfg('gmailBancos', false), gmailMoodle: !!Db.cfg('gmailMoodle', false), pastaExtratos: !!Db.cfg('pastaExtratos', false) },
      gmail: Db.cfg('gmailUltima', null), pasta: Db.cfg('pastaUltima', null)
    };
  },

  /** itens: [{ID, acao: gasto|cartao|pagar|receita|receber|ignorar, categoria, contaId, receitaId, cartaoId, descricao}] */
  lancarAvisos(p) {
    const ent = Db.all('BANCO_Entrada');
    const n = { lancados: 0, ignorados: 0 };
    const linhas = [], cartoesMexidos = {};
    (p.itens || []).forEach(it => {
      const e = ent.find(x => x.ID === it.ID);
      if (!e || e.Status === 'lancado') return;
      if (it.acao === 'ignorar') { Db.update('BANCO_Entrada', e.ID, { Status: 'ignorado' }); n.ignorados++; return; }
      const desc = String(it.descricao || e.Descricao || '').trim() || e.Descricao;
      const quando = e.Data + ' ' + (e.Hora || '12:00') + ':00';
      if (it.acao === 'cartao') {
        if (!it.cartaoId) throw new Error('Escolha o cartão de "' + desc + '".');
        Db.insert('FIN_Gastos', { Data: e.Data, Descricao: desc, Categoria: it.categoria || Vida.categoria(desc), Valor: Math.abs(U.num(e.Valor)), Forma: 'cartão', CartaoID: it.cartaoId, Parcelas: 1, Ref: e.Ref, CriadoEm: quando });
        cartoesMexidos[it.cartaoId] = true;
      } else {
        linhas.push({ data: e.Data, valor: U.num(e.Valor), descricao: desc, ref: e.Ref, acao: it.acao, categoria: it.categoria, contaId: it.contaId, receitaId: it.receitaId, forma: e.Origem === 'email' ? 'e-mail' : 'notificação' });
      }
      Db.update('BANCO_Entrada', e.ID, { Status: 'lancado', Descricao: desc });
      n.lancados++;
    });
    Object.keys(cartoesMexidos).forEach(id => Svc.sincronizarFaturas(id));
    if (linhas.length) n.detalhe = Svc.importarExtrato({ linhas });
    return n;
  },
  reabrirAviso(p) { return Db.update('BANCO_Entrada', p.ID, { Status: 'pendente', Sugestao: '' }); },
  excluirAviso(p) { return Db.remove('BANCO_Entrada', p.ID); },
  salvarBancosCfg(p) {
    ['gmailBancos', 'gmailMoodle', 'pastaExtratos'].forEach(k => { if (p[k] !== undefined) Db.setCfg(k, !!p[k]); });
    return Svc.bancosEntrada().cfg;
  },

  /** Arquivo de extrato (pasta do Drive): importa sozinho o que não é repetido e devolve o resumo. */
  importarArquivoExtrato(p) {
    const prev = Svc.previaExtrato({ texto: p.texto });
    const novas = prev.linhas.filter(l => !l.duplicada && l.acao !== 'ignorar');
    const r = novas.length ? Svc.importarExtrato({ linhas: novas }) : { gastos: 0, receitas: 0, pagamentos: 0, recebimentos: 0, ignoradas: 0 };
    return Object.assign({ linhas: prev.linhas.length, repetidas: prev.linhas.length - novas.length }, r);
  },

  /** Notas que chegaram por e-mail do Moodle: ficam esperando você conferir na tela de Estudos. */
  notasDeEmail(p) {
    const atuais = Db.cfg('estudosNotasEmail', []) || [];
    const chave = l => [l.disciplinaId || l.disciplina, U.fold(l.avaliacao), l.nota].join('|');
    const vistas = {};
    atuais.forEach(l => { vistas[chave(l)] = true; });
    let novas = 0;
    (p.textos || []).forEach(t => {
      let lidas = [];
      try { lidas = Svc.lerNotas({ texto: t }).linhas; } catch (e) { lidas = []; }
      lidas.forEach(l => { if (!vistas[chave(l)]) { vistas[chave(l)] = true; atuais.push(l); novas++; } });
    });
    Db.setCfg('estudosNotasEmail', atuais.slice(-60));
    return { novas, total: atuais.length };
  },
  limparNotasEmail() { Db.setCfg('estudosNotasEmail', []); return true; }
});
