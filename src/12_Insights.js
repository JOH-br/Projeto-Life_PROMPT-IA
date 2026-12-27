/**
 * 12_Insights.js — dicas automáticas por regras (funciona sem IA).
 * Cada regra recebe o contexto do painel e devolve 0..n dicas.
 * nivel: 'alerta' (agir já) · 'aviso' (atenção) · 'dica' (otimização) · 'ok'
 */
const Insights = {
  gerar(ctx) {
    const out = [];
    const push = (nivel, titulo, texto) => out.push({ nivel, titulo, texto });
    const contas = ctx.contas || [];

    const vencidas = contas.filter(c => c.status === 'vencida');
    if (vencidas.length) {
      const total = vencidas.reduce((s, c) => s + c.restante, 0);
      push('alerta', vencidas.length + ' conta(s) vencida(s)',
        U.brl(total) + ' em atraso: ' + vencidas.slice(0, 3).map(c => c.Descricao).join(', ') +
        (vencidas.length > 3 ? '…' : '') + '. Atraso costuma ter multa de 2% + juros de 1% ao mês.');
    }

    const proximas = contas.filter(c => c.status !== 'paga' && c.status !== 'vencida' && c.diasParaVencer !== null && c.diasParaVencer <= 3);
    if (proximas.length) {
      push('aviso', proximas.length + ' conta(s) vencem em até 3 dias',
        proximas.map(c => c.Descricao + ' (' + U.brl(c.restante) + ', ' + (c.diasParaVencer === 0 ? 'hoje' : 'em ' + c.diasParaVencer + 'd') + ')').join(' · '));
    }

    const atrasadas = (ctx.receitas || []).filter(x => x.Data < ctx.hoje && U.num(x.Recebido) < U.num(x.Previsto));
    if (atrasadas.length) {
      push('aviso', atrasadas.length + ' receita(s) com data passada sem confirmação',
        atrasadas.map(x => x.Descricao + ' (' + Insights.dataBr(x.Data) + ')').join(', ') +
        '. Se já caiu, toque em “Recebi” — enquanto isso a projeção conta como se entrasse hoje.');
    }

    const p = ctx.projecao;
    if (p && p.primeiroNegativo) {
      push('alerta', 'Saldo fica negativo em ' + Insights.dataBr(p.primeiroNegativo),
        'Pelas contas e receitas cadastradas, o menor saldo será ' + U.brl(p.minimo.saldo) + ' em ' + Insights.dataBr(p.minimo.data) +
        '. Dá para adiar/renegociar algo que vence antes dessa data ou antecipar uma receita.');
    } else if (p && p.minimo.saldo > 0 && p.eventos.length) {
      const sobra = p.minimo.saldo;
      const adiantaveis = contas.filter(c => c.status !== 'paga' && c.restante <= sobra && c.diasParaVencer > 3)
        .sort((a, b) => a.diasParaVencer - b.diasParaVencer);
      if (adiantaveis.length && sobra > 0) {
        push('dica', 'Folga de ' + U.brl(sobra) + ' no período',
          'Seu saldo nunca fica abaixo disso nos próximos ' + U.diffDays(p.inicio, p.fim) + ' dias. Se quiser adiantar: ' +
          adiantaveis.slice(0, 2).map(c => c.Descricao + ' (' + U.brl(c.restante) + ')').join(', ') +
          '. Adiantar só vale a pena se houver desconto — senão o dinheiro rende mais parado numa conta que paga CDI.');
      }
    }

    const r = ctx.resumo;
    if (r && r.receitasPrevistas > 0) {
      const comprometido = r.contasTotal / r.receitasPrevistas * 100;
      if (comprometido > 70) push('aviso', Math.round(comprometido) + '% da renda do mês já está em contas',
        'A referência comum é até ~50% em gastos essenciais. Vale olhar as maiores categorias: ' +
        r.porCategoria.slice(0, 3).map(c => c.categoria + ' ' + U.brl(c.valor)).join(', ') + '.');
      if (r.sobraPrevista > 0 && comprometido <= 70) push('ok', 'Sobra prevista de ' + U.brl(r.sobraPrevista),
        'Separar parte disso logo que o salário cair (pague-se primeiro) evita que a sobra suma em gastos pequenos.');
    }

    const assin = (ctx.recorrencias || []).filter(x => x.Tipo === 'assinatura' && x.Ativa !== false);
    if (assin.length) {
      const total = assin.reduce((s, x) => s + U.num(x.Valor), 0);
      push('dica', assin.length + ' assinatura(s): ' + U.brl(total) + '/mês (' + U.brl(total * 12) + '/ano)',
        'Revise as que você não usou nos últimos 30 dias: ' + assin.map(x => x.Descricao).join(', ') + '.');
    }

    const f = ctx.folha;
    if (f && ctx.hoje) {
      const sem = f.dias.filter(d => d.previsto && d.jornada && d.data < ctx.hoje);
      if (sem.length) {
        push('dica', sem.length + (sem.length === 1 ? ' dia útil sem ponto lançado' : ' dias úteis sem ponto lançado'),
          'Desde ' + Insights.dataBr(sem[0].data) + '. A previsão do salário assume jornada normal sem extras nesses dias: lance as batidas em Salário → Ponto.');
      }
    }
    if (f && f.bancoHoras && Math.abs(f.bancoHoras.saldo) >= 240) {
      const neg = f.bancoHoras.saldo < 0;
      push(neg ? 'aviso' : 'dica', 'Banco de horas ' + (neg ? 'negativo: −' : 'positivo: ') + U.fmtMin(Math.abs(f.bancoHoras.saldo)),
        neg ? 'Horas devidas à empresa. Dias com saída mais tarde vão abatendo o débito.'
            : 'Dá para pedir uma folga compensada ou a quitação (paga como hora extra).');
    }
    if (f && f.totais.he + f.totais.he100 > 0) {
      const v = f.proventos.filter(x => /Hora extra|DSR/.test(x.nome)).reduce((s, x) => s + x.valor, 0);
      push('ok', 'Horas extras do mês: ' + U.fmtMin(f.totais.he + f.totais.he100), 'Somam ' + U.brl(v) + ' brutos (com reflexo no DSR).');
    }

    // ── investimentos ──
    const am = ctx.alertasMercado || [];
    const crit = am.filter(x => x.Nivel === 'critico');
    const boas = am.filter(x => x.Nivel === 'boa');
    if (crit.length) push('alerta', crit.length + ' alerta(s) crítico(s) no mercado', crit.slice(0, 3).map(x => x.Titulo).join(' · ') + '. Veja em Mercado.');
    if (boas.length) push('dica', boas.length + ' sinal(is) de boa hora', boas.slice(0, 3).map(x => x.Titulo).join(' · ') + '. Sinal não é garantia — confira o backtest do ativo.');
    if (ctx.snapshot && ctx.snapshot.CdiPct > 0.5 && ctx.snapshot.RentabilidadePct < ctx.snapshot.CdiPct - 2) {
      push('aviso', 'Carteira rendendo abaixo do CDI', U.round2(ctx.snapshot.RentabilidadePct).toFixed(2).replace('.', ',') + '% contra ' + U.round2(ctx.snapshot.CdiPct).toFixed(2).replace('.', ',') + '% do CDI no mesmo período (mesmas datas de aporte).');
    }
    // ── documentos ──
    (ctx.documentos || []).filter(d => d.status === 'vencido' || d.status === 'vence logo').slice(0, 3).forEach(d => {
      push(d.status === 'vencido' ? 'alerta' : 'aviso', d.Nome + (d.status === 'vencido' ? ' venceu' : ' vence em ' + d.dias + ' dia(s)'), 'Validade ' + Insights.dataBr(d.Validade) + '/' + d.Validade.slice(0, 4) + '. Renove antes para não pagar multa ou ficar sem.');
    });
    // ── hábitos ──
    const risco = (ctx.habitos || []).filter(h => h.meta === 7 && !h.feitoHoje && h.sequencia >= 3);
    if (risco.length) push('dica', 'Não quebre a sequência', risco.map(h => h.icone + ' ' + h.nome + ' (' + h.sequencia + ' dias)').join(' · ') + ' — ainda dá tempo hoje.');
    // ── metas ──
    (ctx.metas || []).filter(m => m.ritmo && (m.ritmo.status === 'atrás do ritmo' || m.ritmo.status === 'atrasada')).slice(0, 2).forEach(m => {
      push('aviso', 'Meta “' + m.titulo + '” ' + m.ritmo.status, m.pct + '% feito com ' + Math.round(m.ritmo.tempoPct) + '% do prazo. ' + (m.ritmo.meses > 0 && m.unidade === 'R$' ? 'Precisa de ' + U.brl(m.ritmo.porMes) + ' por mês até ' + Insights.dataBr(m.prazo) + '/' + m.prazo.slice(0, 4) + '.' : ''));
    });
    // ── férias ──
    (ctx.ferias || []).forEach(f => {
      const dias = U.diffDays(ctx.hoje, f.limite);
      if (dias < 0) push('alerta', 'Férias vencidas (período ' + f.n + ')', 'Passou do prazo de concessão: pela CLT a empresa deve pagar em dobro (art. 137). Fale com o RH.');
      else if (dias <= 120) push('aviso', 'Tire as férias do período ' + f.n, f.saldo + ' dias a gozar até ' + Insights.dataBr(f.limite) + '/' + f.limite.slice(0, 4) + '. Depois disso a empresa paga em dobro.');
    });
    if (ctx.feriasDisponivelEm && U.diffDays(ctx.hoje, ctx.feriasDisponivelEm) <= 60 && U.diffDays(ctx.hoje, ctx.feriasDisponivelEm) >= 0) {
      push('dica', 'Férias liberadas em ' + Insights.dataBr(ctx.feriasDisponivelEm), 'Simule em Salário → Benefícios: dá para vender 10 dias (abono sem IR e INSS) e adiantar a 1ª parcela do 13º.');
    }

    // ── orçamento por categoria ──
    (ctx.orcamento || []).filter(o => o.nivel === 'estourou').slice(0, 3).forEach(o => push('alerta', 'Orçamento de ' + o.categoria + ' estourado', U.brl(o.gasto) + ' de ' + U.brl(o.limite) + ' (' + Math.round(o.pct) + '%). Passou ' + U.brl(-o.resta) + ' do limite.'));
    (ctx.orcamento || []).filter(o => o.nivel === 'alerta').slice(0, 3).forEach(o => push('aviso', o.categoria + ': ' + Math.round(o.pct) + '% do orçamento', 'Restam ' + U.brl(o.resta) + ' até o fim do mês (' + o.mesPct + '% do mês passou).'));
    (ctx.orcamento || []).filter(o => o.nivel === 'ritmo').slice(0, 2).forEach(o => push('dica', o.categoria + ' acima do ritmo', Math.round(o.pct) + '% do limite gasto com ' + o.mesPct + '% do mês.'));
    // ── saúde ──
    const atrasadas2 = (ctx.doses || []).filter(d => !d.tomada && ctx.agora && d.hora < ctx.agora);
    if (atrasadas2.length) push('aviso', 'Remédio: ' + atrasadas2.map(d => d.nome + ' ' + d.hora).join(', '), 'Ainda não marcado como tomado hoje.');
    (ctx.consultas || []).forEach(c => push('aviso', 'Consulta ' + (c.Data === ctx.hoje ? 'hoje' : 'em ' + Insights.dataBr(c.Data)) + (c.Hora ? ' às ' + c.Hora : '') + ': ' + c.Titulo, c.Detalhe || ''));
    // ── revisão do mês e IR ──
    if (ctx.revisaoPendente) push('dica', 'Revisão de ' + ctx.revisaoPendente.slice(5) + '/' + ctx.revisaoPendente.slice(0, 4), 'Leva 5 minutos: atualize as metas e anote o que funcionou. Em Metas → Revisão do mês.');
    if (ctx.rodizioHoje && ctx.rodizioHoje.length) push('aviso', 'Hoje tem rodízio', ctx.rodizioHoje.join(' '));
    else if (ctx.rodizioAmanha && ctx.rodizioAmanha.length && String(ctx.agora || '') >= '17:00') push('dica', 'Amanhã tem rodízio', ctx.rodizioAmanha.join(' '));
    if (ctx.casaAcabando && ctx.casaAcabando.length) push('aviso', ctx.casaAcabando.length === 1 ? 'Acabando em casa: ' + ctx.casaAcabando[0].nome : ctx.casaAcabando.length + ' itens acabando em casa', ctx.casaAcabando.slice(0, 5).map(i => i.nome + (i.status === 'acabou' ? ' (acabou)' : i.dias !== null && i.dias !== undefined ? ' (~' + i.dias + ' dia' + (i.dias === 1 ? '' : 's') + ')' : '')).join(', ') + '. O que acaba vai sozinho para a lista de compras.');
    if (ctx.casaVencendo && ctx.casaVencendo.length) push('aviso', 'Vence logo: ' + ctx.casaVencendo.slice(0, 3).map(i => i.nome).join(', '), ctx.casaVencendo.map(i => i.nome + (i.dias < 0 ? ' venceu' : i.dias === 0 ? ' vence hoje' : ' em ' + i.dias + ' dia(s)')).join(', ') + '. Use primeiro.');
    (ctx.viagens || []).forEach(v => { if (v.atrasados.length) push('aviso', 'Viagem para ' + v.destino + ' em ' + v.faltam + ' dia(s)', 'Ainda falta: ' + v.atrasados.slice(0, 3).join('; ') + '.'); });
    if (ctx.darf) push('aviso', 'DARF de ' + ctx.darf.comp.slice(5) + '/' + ctx.darf.comp.slice(0, 4) + ': ' + U.brl(ctx.darf.darf + ctx.darf.cripto.imposto), 'IR sobre vendas em bolsa, vence em ' + Insights.dataBr(ctx.darf.vencimento) + '. Em Investimentos → IR dá para lançar como conta.');

    if (!out.length) push('ok', 'Tudo em dia', 'Nenhuma conta vencida ou saldo negativo à vista.');
    const ordem = { alerta: 0, aviso: 1, dica: 2, ok: 3 };
    return out.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
  },

  dataBr(iso) {
    return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '';
  }
};
