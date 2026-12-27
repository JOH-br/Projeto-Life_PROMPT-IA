/**
 * 30_Api.js — único ponto de entrada da interface: Api.call(acao, payload).
 * No Apps Script é exposto por api() em 90_WebApp.js; no preview local é chamado direto.
 */
const ACOES = {
  'painel': () => Svc.painel(),
  'config': () => Svc.config(),
  'config.salvar': p => Svc.salvarConfig(p),
  'saldo.definir': p => Svc.definirSaldo(p.valor),
  'saldo.atual': () => Svc.saldoAtual(),

  'contas.listar': p => Svc.listarContas(p),
  'contas.salvar': p => Svc.salvarConta(p),
  'contas.excluir': p => Svc.excluirConta(p),
  'contas.pagar': p => Svc.pagar(p),
  'pagamentos.excluir': p => Svc.excluirPagamento(p),
  'recorrencias.salvar': p => Svc.salvarRecorrencia(p),
  'recorrencias.excluir': p => Svc.excluirRecorrencia(p),

  'dividas.listar': () => Svc.dividas(),
  'dividas.salvar': p => Svc.salvarDivida(p),
  'dividas.excluir': p => Svc.excluirDivida(p),
  'dividas.acordo': p => Svc.acordoDivida(p),
  'credito.listar': () => Svc.contratos(),
  'credito.salvar': p => Svc.salvarContrato(p),
  'credito.excluir': p => Svc.excluirContrato(p),
  'credito.simular': p => Svc.simularContrato(p),
  'credito.amortizacao': p => Svc.simularAmortizacao(p),
  'credito.amortizar': p => Svc.amortizar(p),
  'credito.amortizacao.desfazer': p => Svc.desfazerAmortizacao(p),
  'credito.contemplar': p => Svc.contemplar(p),
  'credito.comparar': p => Svc.compararConsorcio(p),

  'receitas.listar': p => Svc.listarReceitas(p),
  'receitas.salvar': p => Svc.salvarReceita(p),
  'receitas.receber': p => Svc.receber(p),
  'receitas.excluir': p => Svc.excluirReceita(p),

  'gastos.listar': p => Svc.listarGastos(p),
  'gastos.salvar': p => Svc.salvarGasto(p),
  'gastos.excluir': p => Svc.excluirGasto(p),

  'salario.calcular': p => Svc.calcularSalario(p),
  'salario.config.salvar': p => Svc.salvarPayrollConfig(p),
  'salario.previsao': p => Svc.lancarPrevisaoSalario(p),
  'salario.holerite.salvar': p => Svc.salvarHolerite(p),
  'salario.holerite.excluir': p => Svc.excluirHolerite(p),
  'salario.lancamento.salvar': p => Svc.salvarLancamentoMes(p),
  'salario.lancamento.excluir': p => Svc.excluirLancamentoMes(p),
  'banco.ajuste.salvar': p => Svc.salvarAjusteBanco(p),
  'banco.ajuste.excluir': p => Svc.excluirAjusteBanco(p),
  'ponto.salvar': p => Svc.salvarDiaPonto(p),
  'ponto.importar': p => Svc.importarPonto(p),
  'backup.exportar': () => Svc.exportarBackup(),
  'backup.importar': p => Svc.importarBackup(p),

  'beneficios': p => Svc.beneficios(p),
  'beneficios.config': p => Svc.salvarBeneficiosConfig(p),
  'ferias.salvar': p => Svc.salvarFerias(p),
  'ferias.excluir': p => Svc.excluirFerias(p),
  'decimo.lancar': p => Svc.lancar13(p),

  'inv.carteira': p => Svc.carteira(p),
  'inv.ativo.salvar': p => Svc.salvarAtivo(p),
  'inv.ativo.excluir': p => Svc.excluirAtivo(p),
  'inv.mov.salvar': p => Svc.movimentar(p),
  'inv.mov.excluir': p => Svc.excluirMovimento(p),

  'mkt.buscar': p => Svc.buscar(p),
  'mkt.analisar': p => Svc.analisar(p),
  'mkt.macro': () => Svc.macro(),
  'mkt.watch.listar': () => Svc.watchlist(),
  'mkt.watch.salvar': p => Svc.salvarWatch(p),
  'mkt.watch.excluir': p => Svc.excluirWatch(p),
  'mkt.eventos': () => Svc.eventos(),
  'mkt.evento.salvar': p => Svc.salvarEvento(p),
  'mkt.evento.excluir': p => Svc.excluirEvento(p),
  'mkt.pesos.salvar': p => Svc.salvarPesos(p),
  'mkt.alertas': p => Svc.alertas(p),
  'mkt.alertas.lidos': () => Svc.marcarAlertasLidos(),
  'mkt.rotina': () => Svc.rotinaMercado(),
  'rotina.executar': () => Svc.rotinaDiaria(),
  'rotina.status': () => (typeof Rotina !== 'undefined' ? Rotina.status() : { disponivel: false, ultima: Db.cfg('rotinaUltima', null) }),
  'rotina.instalar': p => { if (typeof Rotina === 'undefined') throw new Error('A rotina diária só roda no app publicado (Apps Script).'); return Rotina.instalar(p); },

  'planos.capacidade': () => Svc.capacidade(),
  'planos.simular': p => Svc.simular(p),
  'planos.listar': () => Svc.planos(),
  'planos.salvar': p => Svc.salvarPlano(p),
  'planos.excluir': p => Svc.excluirPlano(p),

  'ideias.listar': () => Svc.ideias(),
  'ideias.salvar': p => Svc.salvarIdeia(p),
  'ideias.excluir': p => Svc.excluirIdeia(p),
  'ideias.ia': p => Ai.feedbackIdeia(p.ID),

  'metas.listar': () => Svc.metas(),
  'metas.salvar': p => Svc.salvarMeta(p),
  'metas.excluir': p => Svc.excluirMeta(p),

  'habitos.listar': () => Svc.habitos(),
  'habitos.salvar': p => Svc.salvarHabito(p),
  'habitos.excluir': p => Svc.excluirHabito(p),
  'habitos.marcar': p => Svc.marcarHabito(p),
  'saude.listar': () => Svc.saude(),
  'saude.salvar': p => Svc.salvarMedida(p),
  'saude.excluir': p => Svc.excluirMedida(p),

  'docs.listar': () => Svc.documentos(),
  'docs.salvar': p => Svc.salvarDocumento(p),
  'docs.excluir': p => Svc.excluirDocumento(p),
  'notas.listar': p => Svc.notas(p),
  'notas.salvar': p => Svc.salvarNota(p),
  'notas.excluir': p => Svc.excluirNota(p),
  'agenda': p => Svc.agenda(p),

  'cmd.executar': p => Svc.executarComando(p),
  'cmd.desfazer': p => Svc.desfazerComando(p),

  'itens.listar': p => Svc.listarItens(p),
  'itens.salvar': p => Svc.salvarItem(p),
  'itens.alternar': p => Svc.alternarItem(p),
  'itens.excluir': p => Svc.excluirItem(p),
  'itens.limparFeitos': p => Svc.limparFeitos(p),
  'itens.comprasGasto': p => Svc.comprasParaGasto(p),

  'ia.perguntar': p => Ai.perguntar(p.pergunta),

  // ── funções novas (24_SvcExtras) ──
  'extrato.previa': p => Svc.previaExtrato(p),
  'extrato.importar': p => Svc.importarExtrato(p),
  'cartoes.listar': () => Svc.cartoes(),
  'cartoes.salvar': p => Svc.salvarCartao(p),
  'cartoes.excluir': p => Svc.excluirCartao(p),
  'orcamento': p => Svc.orcamento(p),
  'orcamento.salvar': p => Svc.salvarOrcamento(p),
  'ponto.espelho': p => Svc.previaEspelho(p),
  'salario.he': p => Svc.simularHE(p),
  'inv.nota.previa': p => Svc.previaNota(p),
  'inv.nota.importar': p => Svc.importarNota(p),
  'inv.ir': () => Svc.irMensal(),
  'inv.ir.darf': p => Svc.lancarDarf(p),
  'inv.alvo.salvar': p => Svc.salvarAlocacaoAlvo(p),
  'inv.rebalancear': p => Svc.rebalancear(p),
  'mkt.noticias.ia': p => Svc.analisarNoticias(p),
  'mkt.comparar': p => Svc.compararAtivos(p),
  'inv.sim': () => Svc.simCarteira(),
  'inv.sim.salvar': p => Svc.salvarItemSim(p),
  'inv.sim.excluir': p => Svc.excluirItemSim(p),
  'ideias.plano': p => Svc.ideiaParaPlano(p),
  'metas.revisao': () => Svc.revisao(),
  'metas.revisao.salvar': p => Svc.salvarRevisao(p),
  'saude.extras': p => Svc.saudeExtras(p),
  'saude.dose': p => Svc.marcarDose(p),
  'compras.precos': () => Svc.precos(),
  'compras.preco.excluir': p => Svc.excluirPreco(p),
  'agenda.evento': p => Svc.criarEvento(p),
  'docs.anexar': p => Svc.anexarDocumento(p),
  'docs.anexo.remover': p => Svc.removerAnexo(p),
  'assistente.matinal': () => Svc.resumoMatinal(),
  'matinal.status': () => (typeof Matinal !== 'undefined' ? Matinal.status() : { disponivel: false }),
  'matinal.instalar': p => { if (typeof Matinal === 'undefined') throw new Error('O resumo por e-mail só roda no app publicado (Apps Script).'); return Matinal.instalar(p); },
  'telegram.status': () => (typeof Telegram !== 'undefined' ? Telegram.status() : { disponivel: false }),
  'telegram.config': p => { if (typeof Telegram === 'undefined') throw new Error('O bot do Telegram só roda no app publicado (Apps Script).'); return Telegram.configurar(p); },
  'telegram.testar': () => { if (typeof Telegram === 'undefined') throw new Error('O bot do Telegram só roda no app publicado (Apps Script).'); return Telegram.testar(); }
};

const Api = {
  /** Sempre devolve {ok, data} ou {ok:false, erro} — a interface nunca recebe exceção crua. */
  call(acao, payload) {
    const fn = ACOES[acao];
    if (!fn) return { ok: false, erro: 'Ação desconhecida: ' + acao };
    try {
      return { ok: true, data: fn(payload || {}) };
    } catch (e) {
      return { ok: false, erro: (e && e.message) || String(e) };
    }
  }
};
