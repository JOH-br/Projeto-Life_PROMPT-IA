/**
 * 20_Services.js — casos de uso. Usam o objeto global `Db`
 * (planilha no Apps Script, memória no preview/testes) e as regras puras.
 *
 * Interface esperada de Db:
 *   all(t) · insert(t, obj) · update(t, id, patch) · remove(t, id) · removeWhere(t, fn)
 *   cfg(chave, padrao) · setCfg(chave, valor) · today() → 'yyyy-mm-dd' · now() → 'yyyy-mm-dd HH:mm:ss'
 */
const Svc = {
  // ── Configuração geral ─────────────────────────────────────
  config() {
    return {
      saldo: Db.cfg('saldo', { valor: 0, em: '' }),
      categorias: Db.cfg('categorias', CATEGORIAS_PADRAO),
      horizonteMeses: Db.cfg('horizonteMeses', 3),
      diasProjecao: Db.cfg('diasProjecao', 45)
    };
  },

  salvarConfig(p) {
    if (p.categorias) Db.setCfg('categorias', p.categorias.map(String).filter(Boolean));
    if (p.horizonteMeses) Db.setCfg('horizonteMeses', Math.max(1, Math.min(24, U.num(p.horizonteMeses))));
    if (p.diasProjecao) Db.setCfg('diasProjecao', Math.max(7, Math.min(365, U.num(p.diasProjecao))));
    return Svc.config();
  },

  /** Saldo informado manualmente ("quanto tenho hoje na conta"). */
  definirSaldo(valor) {
    Db.setCfg('saldo', { valor: U.round2(U.num(valor)), em: Db.now() });
    return Svc.saldoAtual();
  },

  /**
   * Saldo atual = saldo informado + o que entrou − o que saiu depois de informado
   * (pagamentos, gastos e receitas registrados no app). Calculado sempre — apagar um
   * lançamento corrige o saldo sozinho.
   */
  saldoAtual() {
    const s = Db.cfg('saldo', { valor: 0, em: '' });
    const depois = x => !s.em || String(x) >= s.em;
    const saiu = Db.all('FIN_Pagamentos').filter(p => depois(p.CriadoEm)).reduce((a, p) => a + U.num(p.Valor), 0)
      + Db.all('FIN_Gastos').filter(g => !g.CartaoID && depois(g.CriadoEm)).reduce((a, g) => a + U.num(g.Valor), 0);
    const entrou = Db.all('FIN_Receitas').filter(r => r.RecebidoEm && depois(r.RecebidoEm)).reduce((a, r) => a + U.num(r.Recebido), 0);
    return { informado: s.valor, informadoEm: s.em, entrou: U.round2(entrou), saiu: U.round2(saiu), valor: U.round2(U.num(s.valor) + entrou - saiu) };
  },

  // ── Contas ─────────────────────────────────────────────────
  gerarRecorrencias() {
    const hoje = Db.today();
    const desde = U.comp(hoje);
    const ate = U.addMonths(desde, Svc.config().horizonteMeses - 1);
    const novas = Finance.gerarOcorrencias(Db.all('FIN_Recorrencias'), Db.all('FIN_Contas'), desde, ate);
    novas.forEach(c => Db.insert('FIN_Contas', Object.assign({ ID: c.RecorrenciaID ? 'r:' + c.RecorrenciaID + ':' + c.Competencia : undefined }, c)));
    if (Svc.sincronizarContratos) Svc.sincronizarContratos();
    return novas.length;
  },

  contasEnriquecidas() {
    return Finance.enriquecer(Db.all('FIN_Contas'), Db.all('FIN_Pagamentos'), Db.today());
  },

  listarContas(p) {
    Svc.gerarRecorrencias();
    const comp = (p && p.comp) || '';
    const todas = Svc.contasEnriquecidas();
    const hojeComp = U.comp(Db.today());
    const recs = Db.all('FIN_Recorrencias').map(r => Object.assign({}, r, { saldo: Finance.saldoParcelado(r, todas, hojeComp) }));
    return {
      comp,
      contas: comp ? todas.filter(c => c.Competencia === comp || (c.status === 'vencida' && c.Competencia < comp)) : todas,
      recorrencias: recs,
      resumo: comp ? Finance.resumoMes(comp, todas, Db.all('FIN_Receitas'), Db.all('FIN_Gastos')) : null
    };
  },

  salvarConta(p) {
    const valor = U.round2(U.num(p.Valor));
    if (!p.Descricao) throw new Error('Informe a descrição.');
    if (valor <= 0) throw new Error('Valor precisa ser maior que zero.');
    if (!p.Vencimento) throw new Error('Informe o vencimento.');
    const reg = {
      Descricao: String(p.Descricao).trim(), Categoria: p.Categoria || 'Outros', Valor: valor,
      Vencimento: U.toIso(p.Vencimento), Competencia: p.Competencia || U.comp(U.toIso(p.Vencimento)),
      Obs: p.Obs || ''
    };
    return p.ID ? Db.update('FIN_Contas', p.ID, reg) : Db.insert('FIN_Contas', Object.assign(reg, { RecorrenciaID: '', Parcela: p.Parcela || '' }));
  },

  excluirConta(p) {
    Db.removeWhere('FIN_Pagamentos', x => x.ContaID === p.ID);
    return Db.remove('FIN_Contas', p.ID);
  },

  /** Paga (total, parcial ou adiantado). Valor vazio = paga o restante. */
  pagar(p) {
    const conta = Svc.contasEnriquecidas().find(c => c.ID === p.ContaID);
    if (!conta) throw new Error('Conta não encontrada.');
    const valor = U.round2(p.Valor === '' || p.Valor === undefined ? conta.restante : U.num(p.Valor));
    if (valor <= 0) throw new Error('Valor do pagamento precisa ser maior que zero.');
    if (valor > conta.restante + 0.009) throw new Error('Valor maior que o restante (' + U.brl(conta.restante) + ').');
    Db.insert('FIN_Pagamentos', { ContaID: conta.ID, Data: U.toIso(p.Data) || Db.today(), Valor: valor, Forma: p.Forma || '', Obs: p.Obs || '' });
    return Svc.contasEnriquecidas().find(c => c.ID === conta.ID);
  },

  excluirPagamento(p) {
    return Db.remove('FIN_Pagamentos', p.ID);
  },

  // ── Recorrências / parcelamentos ───────────────────────────
  salvarRecorrencia(p) {
    if (!p.Descricao) throw new Error('Informe a descrição.');
    if (U.num(p.Valor) <= 0) throw new Error('Valor precisa ser maior que zero.');
    const tipo = TIPOS_RECORRENCIA[p.Tipo] ? p.Tipo : 'fixa';
    if (tipo === 'parcelada' && U.num(p.Parcelas) < 1) throw new Error('Informe o número de parcelas.');
    const reg = {
      Descricao: String(p.Descricao).trim(), Categoria: p.Categoria || 'Outros', Tipo: tipo,
      Valor: U.round2(U.num(p.Valor)), Dia: Math.min(31, Math.max(1, U.num(p.Dia) || 1)),
      Inicio: p.Inicio || U.comp(Db.today()), Parcelas: tipo === 'parcelada' ? U.num(p.Parcelas) : 0,
      Fim: tipo === 'parcelada' ? '' : (p.Fim || ''), Ativa: p.Ativa !== false
    };
    const rec = p.ID ? Db.update('FIN_Recorrencias', p.ID, reg) : Db.insert('FIN_Recorrencias', reg);
    if (p.ID && p.aplicarFuturas) {
      // atualiza valor/dia das contas futuras ainda sem pagamento
      const hoje = Db.today();
      const pagas = {};
      Db.all('FIN_Pagamentos').forEach(x => { pagas[x.ContaID] = true; });
      Db.all('FIN_Contas').filter(c => c.RecorrenciaID === rec.ID && c.Vencimento >= hoje && !pagas[c.ID]).forEach(c => {
        Db.update('FIN_Contas', c.ID, { Descricao: rec.Descricao, Categoria: rec.Categoria, Valor: rec.Valor, Vencimento: U.dateInComp(c.Competencia, rec.Dia) });
      });
    }
    Svc.gerarRecorrencias();
    return rec;
  },

  /** Encerra a recorrência; contas futuras sem pagamento são removidas. */
  excluirRecorrencia(p) {
    const hoje = Db.today();
    const pagas = {};
    Db.all('FIN_Pagamentos').forEach(x => { pagas[x.ContaID] = true; });
    const removidas = Db.removeWhere('FIN_Contas', c => c.RecorrenciaID === p.ID && c.Vencimento >= hoje && !pagas[c.ID]);
    Db.remove('FIN_Recorrencias', p.ID);
    return { removidas };
  },

  // ── Receitas ───────────────────────────────────────────────
  listarReceitas(p) {
    const comp = (p && p.comp) || '';
    const rs = Db.all('FIN_Receitas').sort((a, b) => (a.Data < b.Data ? -1 : 1));
    return comp ? rs.filter(r => (r.Competencia || U.comp(r.Data)) === comp) : rs;
  },

  salvarReceita(p) {
    if (!p.Descricao) throw new Error('Informe a descrição.');
    if (!p.Data) throw new Error('Informe a data prevista.');
    const data = U.toIso(p.Data);
    const reg = {
      Descricao: String(p.Descricao).trim(), Tipo: p.Tipo || 'Outro', Previsto: U.round2(U.num(p.Previsto)),
      Data: data, Competencia: U.comp(data)
    };
    if (p.Recebido !== undefined && p.Recebido !== '') {
      reg.Recebido = U.round2(U.num(p.Recebido));
      reg.RecebidoEm = reg.Recebido > 0 ? Db.now() : '';
    }
    return p.ID ? Db.update('FIN_Receitas', p.ID, reg) : Db.insert('FIN_Receitas', Object.assign({ Recebido: 0, Origem: '', RecebidoEm: '' }, reg));
  },

  /** Marca como recebida (valor vazio = o previsto). */
  receber(p) {
    const r = Db.all('FIN_Receitas').find(x => x.ID === p.ID);
    if (!r) throw new Error('Receita não encontrada.');
    const v = p.Valor === '' || p.Valor === undefined ? U.num(r.Previsto) : U.num(p.Valor);
    return Db.update('FIN_Receitas', r.ID, { Recebido: U.round2(v), RecebidoEm: v > 0 ? Db.now() : '' });
  },

  excluirReceita(p) {
    return Db.remove('FIN_Receitas', p.ID);
  },

  // ── Gastos do dia a dia ────────────────────────────────────
  listarGastos(p) {
    const comp = (p && p.comp) || '';
    const gs = Db.all('FIN_Gastos').sort((a, b) => (a.Data > b.Data ? -1 : 1));
    return comp ? gs.filter(g => U.comp(g.Data) === comp) : gs;
  },

  salvarGasto(p) {
    if (U.num(p.Valor) <= 0) throw new Error('Valor precisa ser maior que zero.');
    const reg = {
      Data: U.toIso(p.Data) || Db.today(), Descricao: String(p.Descricao || p.Categoria || 'Gasto').trim(),
      Categoria: p.Categoria || 'Outros', Valor: U.round2(U.num(p.Valor)), Forma: p.Forma || '',
      CartaoID: p.CartaoID || '', Parcelas: p.CartaoID ? Math.max(1, Math.min(48, Math.round(U.num(p.Parcelas) || 1))) : 1
    };
    if (reg.CartaoID && !reg.Forma) reg.Forma = 'Cartão';
    const antes = p.ID ? Db.all('FIN_Gastos').find(g => g.ID === p.ID) : null;
    const g = p.ID ? Db.update('FIN_Gastos', p.ID, reg) : Db.insert('FIN_Gastos', reg);
    if (Svc.sincronizarFaturas) {
      if (reg.CartaoID) Svc.sincronizarFaturas(reg.CartaoID);
      if (antes && antes.CartaoID && antes.CartaoID !== reg.CartaoID) Svc.sincronizarFaturas(antes.CartaoID);
    }
    return g;
  },

  excluirGasto(p) {
    const g = Db.all('FIN_Gastos').find(x => x.ID === p.ID);
    const r = Db.remove('FIN_Gastos', p.ID);
    if (g && g.CartaoID && Svc.sincronizarFaturas) Svc.sincronizarFaturas(g.CartaoID);
    return r;
  },

  // ── Salário & ponto ────────────────────────────────────────
  payrollConfig() {
    return Payroll.config(Db.cfg('payroll', {}));
  },

  salvarPayrollConfig(p) {
    const atual = Db.cfg('payroll', {});
    const novo = Object.assign({}, atual, p || {});
    Db.setCfg('payroll', novo);
    return Payroll.config(novo);
  },

  /**
   * Lançamento manual no banco de horas (positivo ou negativo) que conta só na competência informada.
   * p = { comp:'yyyy-mm', horas:'+1:30' | '-0:45' | minutos, obs }
   */
  salvarAjusteBanco(p) {
    const comp = String((p && p.comp) || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(comp)) throw new Error('Informe o mês do ajuste.');
    const txt = String(p.horas === undefined || p.horas === null ? '' : p.horas).trim().replace(/\s/g, '').toLowerCase();
    const neg = /^[-−–]/.test(txt);
    const corpo = txt.replace(/^[-−–+]/, '');
    let min = 0, m;
    if ((m = corpo.match(/^(\d{1,3})[:h](\d{1,2})?$/))) min = Number(m[1]) * 60 + Number(m[2] || 0);
    else if ((m = corpo.match(/^(\d+)(m|min)?$/))) min = Number(m[1]);   // só número = minutos
    if (!min) throw new Error('Informe as horas como h:mm (ou minutos), com − na frente para tirar do banco. Ex.: 1:30 ou -0:45.');
    const atual = Db.cfg('payroll', {});
    const lista = (atual.bancoAjustes || []).slice();
    lista.push({ id: 'aj' + Date.now().toString(36), comp, min: neg ? -min : min, obs: String(p.obs || '').slice(0, 120), em: Db.today() });
    Db.setCfg('payroll', Object.assign({}, atual, { bancoAjustes: lista }));
    return Svc.calcularSalario({ comp });
  },

  excluirAjusteBanco(p) {
    const atual = Db.cfg('payroll', {});
    const lista = (atual.bancoAjustes || []).filter(a => a.id !== p.id);
    Db.setCfg('payroll', Object.assign({}, atual, { bancoAjustes: lista }));
    return Svc.calcularSalario({ comp: p.comp });
  },

  /** Ponto por data. Dias de férias registradas (tabela FERIAS) entram como tipo 'ferias'. */
  registrosPonto() {
    const map = {};
    Db.all('PONTO_Dias').forEach(r => { map[r.Data] = r; });
    Db.all('FERIAS').forEach(f => {
      for (let k = 0; k < U.num(f.Dias); k++) {
        const d = U.addDays(U.toIso(f.Inicio), k);
        if (!map[d]) map[d] = { Data: d, Tipo: 'ferias', Marcacoes: '', Horas: '', virtual: true };
      }
    });
    return map;
  },

  calcularSalario(p) {
    const comp = (p && p.comp) || U.comp(Db.today());
    const cfg = Svc.payrollConfig();
    const regs = Svc.registrosPonto();
    const folha = Payroll.calcFolha(comp, regs, cfg);
    const hist = Svc.compararHolerites(regs, cfg);
    return { folha, config: cfg, tiposDia: TIPOS_DIA, tiposHolerite: TIPOS_HOLERITE, historico: hist, calibracao: Payroll.calibracao(hist.filter(h => h.Tipo === 'mensal' && h.LiquidoCalculado > 0)) };
  },

  /**
   * Holerites reais do RH com o valor que o app calcula HOJE para cada um (muda quando o ponto,
   * a configuração ou os lançamentos do mês mudam). Mensal = vale + salário; 13º por parcela; férias.
   */
  compararHolerites(regs, cfg) {
    const hoje = Db.today();
    let memo = null, gozadas = null;
    const m = () => memo || (memo = Beneficios.memo(regs, cfg));
    const fer = () => gozadas || (gozadas = Svc.feriasRegistradas());
    const decimos = {};
    const decimo = ano => (ano in decimos ? decimos[ano] : (decimos[ano] = Beneficios.decimoTerceiro(ano, regs, cfg, hoje, m())));
    return Db.all('SAL_Historico').map(h => {
      const tipo = TIPOS_HOLERITE[h.Tipo] ? h.Tipo : 'mensal';
      let liq = 0, bruto = 0, aviso = '';
      try {
        if (tipo === 'mensal') {
          const f = Payroll.calcFolha(h.Competencia, regs, cfg);
          liq = f.liquido; bruto = f.totalProventos;
        } else if (tipo === '13-1' || tipo === '13-2') {
          const d = decimo(Number(h.Competencia.slice(0, 4)));
          if (!d) aviso = 'Sem 13º nesse ano.';
          else if (tipo === '13-1') { liq = d.primeira.valor; bruto = d.primeira.valor; }
          else { liq = d.segunda.valor; bruto = d.segunda.bruto; }
        } else {
          // férias pagas naquele mês (registradas na aba Benefícios)
          const todas = fer();
          const sims = todas.map(f => Beneficios.ferias(regs, cfg, hoje, { inicio: f.Inicio, dias: f.Dias, abonoDias: f.AbonoDias, adiantar13: f.Adiantar13, periodo: f.Periodo }, todas.filter(x => x.ID !== f.ID), m()))
            .filter(sm => U.comp(sm.dataPagamento) === h.Competencia || U.comp(sm.inicio) === h.Competencia);
          if (!sims.length) aviso = 'Registre essas férias na aba Benefícios para comparar.';
          else { liq = U.round2(sims.reduce((a, sm) => a + sm.liquido, 0)); bruto = U.round2(sims.reduce((a, sm) => a + sm.bruto, 0)); }
        }
      } catch (e) { aviso = e.message; }
      return Object.assign({}, h, { Tipo: tipo, LiquidoCalculado: liq, BrutoCalculado: bruto, aviso });
    }).sort((a, b) => (a.Competencia === b.Competencia ? (a.Tipo < b.Tipo ? -1 : 1) : a.Competencia < b.Competencia ? 1 : -1));
  },

  /**
   * Desconto ou provento pontual do holerite (consignado CLT, coparticipação, farmácia, bônus…).
   * p = { comp, tipo:'desconto'|'provento', nome, valor, parcelas, incide }
   */
  salvarLancamentoMes(p) {
    const comp = String((p && p.comp) || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(comp)) throw new Error('Informe o mês.');
    const valor = U.round2(U.num(p.valor));
    if (!(valor > 0)) throw new Error('Informe o valor.');
    const tipo = p.tipo === 'provento' ? 'provento' : 'desconto';
    const atual = Db.cfg('payroll', {});
    const lista = (atual.lancamentosMes || []).slice();
    const reg = { id: p.id || 'lm' + Date.now().toString(36), comp, tipo, nome: String(p.nome || '').trim().slice(0, 60) || (tipo === 'provento' ? 'Provento do mês' : 'Desconto do mês'),
      valor, parcelas: Math.max(1, Math.min(120, Math.round(U.num(p.parcelas) || 1))), incide: tipo === 'provento' ? p.incide !== false : !!p.incide };
    const i = lista.findIndex(l => l.id === reg.id);
    if (i >= 0) lista[i] = reg; else lista.push(reg);
    Db.setCfg('payroll', Object.assign({}, atual, { lancamentosMes: lista }));
    return Svc.calcularSalario({ comp: p.compTela || comp });
  },

  excluirLancamentoMes(p) {
    const atual = Db.cfg('payroll', {});
    Db.setCfg('payroll', Object.assign({}, atual, { lancamentosMes: (atual.lancamentosMes || []).filter(l => l.id !== p.id) }));
    return Svc.calcularSalario({ comp: p.comp });
  },

  salvarDiaPonto(p) {
    const data = U.toIso(p.Data);
    if (!data) throw new Error('Informe a data.');
    const tipo = TIPOS_DIA[p.Tipo] ? p.Tipo : 'normal';
    const marcs = Payroll.parseMarcacoes(p.Marcacoes).map(U.fmtMin).map(s => s.padStart(5, '0')).join(' ');
    const hm = p.Horas !== undefined && String(p.Horas).trim() !== '' ? U.hm(String(p.Horas).trim()) : null;
    const horas = hm === null ? '' : U.fmtMin(hm).padStart(5, '0');
    const existe = Db.all('PONTO_Dias').find(r => r.Data === data);
    if (!marcs && !horas && tipo === 'normal' && !p.Obs) {
      if (existe) Db.remove('PONTO_Dias', existe.ID);
      return null;
    }
    const reg = { Data: data, Tipo: tipo, Marcacoes: marcs, Horas: horas, Obs: p.Obs || '', AtualizadoEm: Db.now() };
    return existe ? Db.update('PONTO_Dias', existe.ID, reg) : Db.insert('PONTO_Dias', Object.assign({ ID: data }, reg));
  },

  /**
   * Importa várias linhas coladas (ex.: do espelho de ponto ou da planilha antiga):
   *   26/12/2026 08:02 12:00 13:01 17:15
   *   2026-12-27 folga
   *   2026-02-15 13:19 21:44 h=8:25      (h= horas informadas à mão)
   *   2026-02-28 quitacao 3:16
   */
  importarPonto(p) {
    const linhas = String(p.texto || '').split(/\r?\n/);
    let ok = 0;
    const erros = [];
    linhas.forEach((l, i) => {
      const s = l.trim();
      if (!s) return;
      const m = s.match(/^(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})\s*(.*)$/);
      if (!m) { erros.push('Linha ' + (i + 1) + ': data não reconhecida'); return; }
      let resto = m[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      let horas = '';
      const h = resto.match(/h\s*=\s*(\d{1,2}:\d{2})/);
      if (h) { horas = h[1]; resto = resto.replace(h[0], ' '); }
      const tipo = Object.keys(TIPOS_DIA).find(t => resto.indexOf(t) >= 0) || 'normal';
      if (tipo === 'quitacao' && !horas) {
        const q = resto.match(/\d{1,2}:\d{2}/);
        if (q) { horas = q[0]; resto = resto.replace(q[0], ' '); }
      }
      Svc.salvarDiaPonto({ Data: U.toIso(m[1]), Tipo: tipo, Marcacoes: resto, Horas: horas });
      ok++;
    });
    return { importados: ok, erros };
  },

  /** Cria/atualiza as receitas previstas (adiantamento + saldo) da competência. */
  lancarPrevisaoSalario(p) {
    const comp = (p && p.comp) || U.comp(Db.today());
    const f = Payroll.calcFolha(comp, Svc.registrosPonto(), Svc.payrollConfig());
    const itens = [];
    if (f.adiantamento > 0) itens.push({ origem: 'SAL:' + comp + ':ADI', Descricao: 'Adiantamento ' + comp, Tipo: 'Adiantamento', Previsto: f.adiantamento, Data: f.dataAdiantamento });
    itens.push({ origem: 'SAL:' + comp + ':SAL', Descricao: 'Salário ' + comp, Tipo: 'Salário', Previsto: f.adiantamento > 0 ? f.saldoAReceber : f.liquidoAjustado, Data: f.dataPagamento });
    const todas = Db.all('FIN_Receitas');
    return itens.map(it => {
      const ex = todas.find(r => r.Origem === it.origem);
      const reg = { Descricao: it.Descricao, Tipo: it.Tipo, Previsto: it.Previsto, Data: it.Data, Competencia: U.comp(it.Data) };
      return ex ? Db.update('FIN_Receitas', ex.ID, reg) : Db.insert('FIN_Receitas', Object.assign({ ID: 'o:' + it.origem, Recebido: 0, Origem: it.origem, RecebidoEm: '' }, reg));
    });
  },

  /** Registra o holerite real do RH para medir o erro do cálculo. */
  salvarHolerite(p) {
    const comp = p.Competencia;
    if (!/^\d{4}-\d{2}$/.test(comp || '')) throw new Error('Competência inválida (use aaaa-mm).');
    if (U.num(p.LiquidoRH) <= 0) throw new Error('Informe o líquido do holerite.');
    const tipo = TIPOS_HOLERITE[p.Tipo] ? p.Tipo : 'mensal';
    const reg = {
      Competencia: comp, Tipo: tipo, LiquidoRH: U.round2(U.num(p.LiquidoRH)), BrutoRH: U.round2(U.num(p.BrutoRH)), Obs: p.Obs || ''
    };
    // o calculado é refeito a cada abertura (compararHolerites); aqui fica só a foto do dia do registro
    const calc = Svc.compararHolerites(Svc.registrosPonto(), Svc.payrollConfig()).find(h => h.ID === p.ID);
    if (calc) { reg.LiquidoCalculado = calc.LiquidoCalculado; reg.BrutoCalculado = calc.BrutoCalculado; }
    const ex = Db.all('SAL_Historico').find(h => h.Competencia === comp && (TIPOS_HOLERITE[h.Tipo] ? h.Tipo : 'mensal') === tipo);
    return ex ? Db.update('SAL_Historico', ex.ID, reg) : Db.insert('SAL_Historico', reg);
  },

  excluirHolerite(p) {
    return Db.remove('SAL_Historico', p.ID);
  },

  // ── Backup / restauração ───────────────────────────────────
  /** Todas as tabelas num JSON só (para guardar ou levar para outra planilha). */
  exportarBackup() {
    const tabelas = {};
    Object.keys(SCHEMA_COLS).forEach(t => { if (t !== 'AI_Log') tabelas[t] = Db.all(t); });
    return { formato: 'life-backup', versao: 1, geradoEm: Db.now(), tabelas };
  },

  /**
   * Restaura um backup (ou o arquivo gerado por dev/importar-planilha.js).
   * modo 'mesclar' (padrão): mesmo ID substitui, o resto é inserido; tabelas fora do backup ficam.
   * modo 'substituir': cada tabela presente no backup é apagada antes.
   */
  importarBackup(p) {
    const b = typeof p.backup === 'string' ? JSON.parse(p.backup) : p.backup;
    if (!b || b.formato !== 'life-backup' || !b.tabelas) throw new Error('Arquivo não é um backup do Life.');
    const modo = p.modo === 'substituir' ? 'substituir' : 'mesclar';
    const res = {};
    Object.keys(b.tabelas).forEach(t => {
      if (!SCHEMA_COLS[t] || t === 'AI_Log') return;
      const linhas = (b.tabelas[t] || []).filter(r => r && typeof r === 'object');
      if (t === 'CFG') {
        if (modo === 'substituir') Db.clear('CFG');
        linhas.forEach(r => { if (r.Chave) Db.setCfg(r.Chave, r.Valor); });
        res[t] = linhas.length;
        return;
      }
      if (modo === 'substituir') Db.clear(t);
      else {
        const ids = {};
        linhas.forEach(r => { if (r.ID) ids[r.ID] = true; });
        Db.removeWhere(t, r => !!ids[r.ID]);
      }
      res[t] = Db.insertMany(t, linhas);
    });
    return { modo, tabelas: res };
  },

  // ── Itens simples (tarefas, compras) ───────────────────────
  listarItens(p) {
    const pri = { alta: 0, media: 1, '': 1, baixa: 2 };
    return Db.all('LIFE_Itens').filter(i => i.Modulo === p.modulo).sort((a, b) => {
      if (a.Feito !== b.Feito) return a.Feito ? 1 : -1;
      if ((pri[a.Prioridade] || 1) !== (pri[b.Prioridade] || 1)) return (pri[a.Prioridade] === undefined ? 1 : pri[a.Prioridade]) - (pri[b.Prioridade] === undefined ? 1 : pri[b.Prioridade]);
      return (a.Data || '9') < (b.Data || '9') ? -1 : 1;
    });
  },

  salvarItem(p) {
    if (!p.Titulo) throw new Error('Informe o título.');
    const reg = { Modulo: p.Modulo, Titulo: String(p.Titulo).trim(), Detalhe: p.Detalhe || '', Data: U.toIso(p.Data), Prioridade: p.Prioridade || '', Valor: U.round2(U.num(p.Valor)), Repetir: p.Repetir || '', Categoria: p.Categoria || '', Hora: p.Hora || '', Pai: p.Pai || '', CasaID: p.CasaID || '', ProjetoID: p.ProjetoID || '', Coluna: p.Coluna || '' };
    if (p.ID) { Object.keys(reg).forEach(k => { if (p[k] === undefined && k !== 'Modulo') delete reg[k]; }); return Db.update('LIFE_Itens', p.ID, reg); }
    return Db.insert('LIFE_Itens', Object.assign({ Feito: false }, reg));
  },

  /** Marca/desmarca. Tarefa que se repete pula para a próxima data em vez de ficar feita. */
  alternarItem(p) {
    const it = Db.all('LIFE_Itens').find(i => i.ID === p.ID);
    if (!it) throw new Error('Item não encontrado.');
    if (!it.Feito && it.Repetir && it.Modulo === 'tarefas') {
      const base = it.Data || Db.today();
      const prox = it.Repetir === 'diaria' ? U.addDays(base, 1) : it.Repetir === 'semanal' ? U.addDays(base, 7) : it.Repetir === 'mensal' ? U.addMonthsIso(base, 1) : U.addYears(base, 1);
      return Db.update('LIFE_Itens', it.ID, { Data: prox });
    }
    const feito = !it.Feito;
    // tarefa concluída conclui as subtarefas
    if (feito && it.Modulo === 'tarefas') Db.all('LIFE_Itens').filter(i => i.Pai === it.ID && !i.Feito).forEach(i => Db.update('LIFE_Itens', i.ID, { Feito: true }));
    // item de compra com preço: guarda no histórico de preços (desmarcar no mesmo dia desfaz)
    if (it.Modulo === 'compras' && U.num(it.Valor) > 0) {
      const id = 'pr|' + it.ID + '|' + Db.today();
      const ex = Db.all('COMP_Precos').find(r => r.ID === id);
      if (feito && !ex) Db.insert('COMP_Precos', { ID: id, Item: it.Titulo, Chave: Precos.chave(it.Titulo), Preco: U.round2(U.num(it.Valor)), Data: Db.today(), Local: it.Categoria || '' });
      if (!feito && ex) Db.remove('COMP_Precos', id);
    }
    // item da casa comprado: entra no estoque
    if (it.Modulo === 'compras' && it.CasaID && Svc.compraParaCasa) Svc.compraParaCasa(it, feito);
    return Db.update('LIFE_Itens', it.ID, { Feito: feito });
  },

  excluirItem(p) {
    Db.removeWhere('LIFE_Itens', i => i.Pai === p.ID);
    return Db.remove('LIFE_Itens', p.ID);
  },

  limparFeitos(p) {
    return Db.removeWhere('LIFE_Itens', i => i.Modulo === p.modulo && i.Feito);
  },

  /** Itens de compra marcados viram um gasto (soma dos preços) e saem da lista. */
  comprasParaGasto(p) {
    const itens = Db.all('LIFE_Itens').filter(i => i.Modulo === 'compras' && i.Feito);
    const total = U.round2(itens.reduce((s, i) => s + U.num(i.Valor), 0));
    const valor = p && U.num(p.Valor) > 0 ? U.num(p.Valor) : total;
    if (valor <= 0) throw new Error('Informe o valor da compra (ou o preço dos itens).');
    const g = Svc.salvarGasto({ Valor: valor, Categoria: (p && p.Categoria) || 'Mercado', Descricao: 'Compras: ' + itens.map(i => i.Titulo).slice(0, 6).join(', ') + (itens.length > 6 ? '…' : ''), Data: (p && p.Data) || Db.today(), Forma: (p && p.Forma) || '' });
    Db.removeWhere('LIFE_Itens', i => i.Modulo === 'compras' && i.Feito);
    return { gasto: g, itens: itens.length };
  },

  /** Dados dos outros módulos que entram nas dicas e no painel (sem chamar a internet). */
  contextoVida(hoje) {
    const out = { snapshot: null, alertasMercado: [], habitos: [], metas: [], documentos: [], ferias: null };
    try { out.snapshot = Db.all('INV_Snapshots').sort((a, b) => (a.Data < b.Data ? 1 : -1))[0] || null; } catch (e) { /* tabela nova */ }
    try { out.alertasMercado = Db.all('MKT_Alertas').filter(a => !a.Lido).sort((a, b) => (a.DataHora < b.DataHora ? 1 : -1)); } catch (e) { /* */ }
    try { out.habitos = Svc.habitos(); } catch (e) { /* */ }
    try { out.metas = Svc.metas(); } catch (e) { /* */ }
    try { out.documentos = Svc.documentos(); } catch (e) { /* */ }
    try {
      const cfg = Svc.payrollConfig();
      if (cfg.admissao) {
        const f = Beneficios.ferias(Svc.registrosPonto(), cfg, hoje, {}, Svc.feriasRegistradas());
        out.ferias = f.periodos.filter(x => x.completo && x.saldo > 0).map(x => ({ n: x.n, limite: x.limite, saldo: x.saldo, status: x.status }));
        out.feriasDisponivelEm = f.periodos.filter(x => !x.completo).map(x => x.disponivelEm)[0] || '';
      }
    } catch (e) { /* */ }
    // funções novas: orçamento, revisão do mês, remédios, DARF
    out.agora = Db.now().slice(11, 16);
    try { if (Svc.orcamento) out.orcamento = Svc.orcamento({ comp: U.comp(hoje) }).status; } catch (e) { /* */ }
    try { if (Svc.revisao && Db.all('METAS').length) { const r = Db.cfg('revisoes', {}); const c = Number(hoje.slice(8, 10)) <= 10 ? U.addMonths(U.comp(hoje), -1) : U.comp(hoje); out.revisaoPendente = (Number(hoje.slice(8, 10)) >= 25 || Number(hoje.slice(8, 10)) <= 10) && !r[c] ? c : ''; } } catch (e) { /* */ }
    try {
      const rem = Db.all('LIFE_Itens').filter(i => i.Modulo === 'remedio');
      if (rem.length) out.doses = Remedios.doses(rem, Db.all('HAB_Registros').filter(r => String(r.ID).indexOf('rem|') === 0 && r.Data === hoje), hoje, '');
      out.consultas = Db.all('LIFE_Itens').filter(i => i.Modulo === 'consulta' && !i.Feito && i.Data && i.Data >= hoje && i.Data <= U.addDays(hoje, 2));
    } catch (e) { /* */ }
    try {
      if (Db.all('INV_Movimentos').some(m => m.Tipo === 'venda')) {
        const ir = IrMensal.apurar(Db.all('INV_Ativos'), Db.all('INV_Movimentos'));
        const ant = ir.meses.find(m => m.comp === U.addMonths(U.comp(hoje), -1));
        if (ant && (ant.darf > 0 || ant.cripto.imposto > 0) && !Db.all('FIN_Contas').some(c => c.RecorrenciaID === 'darf:' + ant.comp)) out.darf = ant;
      }
    } catch (e) { /* */ }
    try { if (Svc.contextoCasa) Object.assign(out, Svc.contextoCasa(hoje)); } catch (e) { /* */ }
    return out;
  },

  // ── Painel (tela inicial) ──────────────────────────────────
  painel() {
    Svc.gerarRecorrencias();
    const hoje = Db.today();
    const comp = U.comp(hoje);
    const cfg = Svc.config();
    const contas = Svc.contasEnriquecidas();
    const receitas = Db.all('FIN_Receitas');
    const saldo = Svc.saldoAtual();
    const projecao = Finance.projecao(saldo.valor, hoje, contas, receitas, cfg.diasProjecao);
    const resumo = Finance.resumoMes(comp, contas, receitas, Db.all('FIN_Gastos'));
    let folha = null;
    try { folha = Payroll.calcFolha(comp, Svc.registrosPonto(), Svc.payrollConfig()); } catch (e) { folha = null; }
    const recorrencias = Db.all('FIN_Recorrencias');
    const extras = Svc.contextoVida(hoje);
    const insights = Insights.gerar(Object.assign({ hoje, contas, receitas, projecao, resumo, recorrencias, folha }, extras));
    const naoPagas = contas.filter(c => c.status !== 'paga');
    return {
      hoje, comp, saldo, projecao, resumo, insights,
      proximas: naoPagas.slice(0, 8),
      folha: folha && {
        comp: folha.comp, liquidoAjustado: folha.liquidoAjustado, adiantamento: folha.adiantamento,
        saldoAReceber: folha.saldoAReceber, dataAdiantamento: folha.dataAdiantamento, dataPagamento: folha.dataPagamento,
        horasExtras: folha.totais.he + folha.totais.he100, parcial: folha.parcial, diasRegistrados: folha.totais.diasRegistrados
      },
      carteira: extras.snapshot ? { total: extras.snapshot.Total, resultado: extras.snapshot.Resultado, rentabilidadePct: extras.snapshot.RentabilidadePct, cdiPct: extras.snapshot.CdiPct, data: extras.snapshot.Data } : null,
      alertasMercado: extras.alertasMercado.slice(0, 5),
      habitosHoje: extras.habitos.map(h => ({ id: h.id, nome: h.nome, icone: h.icone, feito: h.feitoHoje, sequencia: h.sequencia, unidade: h.unidadeSequencia })),
      metas: extras.metas.slice(0, 4),
      tarefasHoje: Db.all('LIFE_Itens').filter(i => i.Modulo === 'tarefas' && !i.Feito && i.Data && i.Data <= hoje).slice(0, 6),
      tarefasAbertas: Db.all('LIFE_Itens').filter(i => i.Modulo === 'tarefas' && !i.Feito).length,
      comprasAbertas: Db.all('LIFE_Itens').filter(i => i.Modulo === 'compras' && !i.Feito).length,
      modulos: MODULOS
    };
  }
};
