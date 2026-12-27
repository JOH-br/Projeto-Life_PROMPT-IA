/**
 * 93_Ai.js — assistente (só roda no servidor).
 *
 * Responde perguntas em linguagem natural e dá feedback de ideias usando um resumo dos seus dados.
 * Configuração (Projeto → Configurações → Propriedades do script):
 *   GEMINI_API_KEY   chave do Google AI Studio (obrigatória para ligar a IA)
 *   GEMINI_MODEL     opcional, padrão gemini-2.5-flash
 * Sem chave, responde com as dicas automáticas (12_Insights.js) e a avaliação por critérios (16_Planos.js).
 */
const Ai = {
  chave() { return PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'); },

  chamar(sistema, texto, maxTokens) {
    const props = PropertiesService.getScriptProperties();
    const key = Ai.chave();
    const model = props.getProperty('GEMINI_MODEL') || 'gemini-2.5-flash';
    const body = {
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: 'user', parts: [{ text: texto }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens || 1400 }
    };
    const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify(body)
    });
    const json = JSON.parse(res.getContentText() || '{}');
    if (res.getResponseCode() !== 200) throw new Error('IA indisponível: ' + ((json.error && json.error.message) || res.getResponseCode()));
    return (((json.candidates || [])[0] || {}).content || { parts: [] }).parts.map(p => p.text || '').join('');
  },

  perguntar(pergunta) {
    const q = String(pergunta || '').trim();
    if (!q) throw new Error('Escreva uma pergunta.');
    const painel = Svc.painel();
    if (!Ai.chave()) {
      return {
        modo: 'regras',
        resposta: 'A IA ainda não está ligada (falta GEMINI_API_KEY nas propriedades do script). Enquanto isso, o que os seus dados dizem:\n\n' +
          painel.insights.map(i => '• ' + i.titulo + ' — ' + i.texto).join('\n')
      };
    }
    const texto = Ai.chamar(
      'Você é o assistente pessoal do app Life. Responda em português do Brasil, direto e prático, usando só os dados fornecidos. ' +
      'Valores em R$. Se faltar dado, diga qual. Não invente cotações. Investimentos: nunca prometa retorno; fale de risco. Hoje é ' + painel.hoje + '.',
      'DADOS:\n' + JSON.stringify(Ai.contexto(painel)) + '\n\nPERGUNTA: ' + q);
    Db.insert('AI_Log', { DataHora: Db.now(), Pergunta: q, Resposta: texto.slice(0, 45000) });
    return { modo: 'ia', resposta: texto };
  },

  /** Feedback de uma ideia: a avaliação por critérios + a opinião da IA (se ligada). */
  feedbackIdeia(id) {
    const lista = Svc.ideias();
    const ideia = lista.ideias.find(i => i.ID === id);
    if (!ideia) throw new Error('Ideia não encontrada.');
    if (!Ai.chave()) throw new Error('Ligue a IA (GEMINI_API_KEY) para receber o feedback escrito. A avaliação por critérios já está na tela.');
    const cap = lista.capacidade;
    const texto = Ai.chamar(
      'Você é um mentor franco e prático. Avalie a ideia do usuário em português do Brasil, com números quando der. ' +
      'Estruture em: 1) Em uma frase; 2) Pontos fortes; 3) Riscos e o que pode dar errado; 4) Conta rápida (custo, retorno, prazo, comparação com deixar o dinheiro no CDI); ' +
      '5) Os 3 próximos passos mais baratos para testar; 6) Veredito (seguir / ajustar / não seguir). Seja específico para a realidade financeira informada. Máximo 350 palavras.',
      'IDEIA: ' + JSON.stringify({ titulo: ideia.Titulo, descricao: ideia.Descricao, categoria: ideia.Categoria, custo: ideia.Custo, retornoMensal: ideia.RetornoMensal, horasSemana: ideia.HorasSemana }) +
      '\nAVALIAÇÃO POR CRITÉRIOS DO APP: ' + JSON.stringify({ score: ideia.avaliacao.score, criterios: ideia.avaliacao.criterios, alertas: ideia.avaliacao.alertas }) +
      '\nREALIDADE FINANCEIRA: ' + JSON.stringify({ rendaLiquidaMensal: cap.rendaLiquida, despesasMensais: cap.despesasFixas, sobraMensal: cap.sobraMensal, saldo: cap.saldo, carteira: cap.carteira, fgts: cap.fgts, cdiAnualPct: cap.cdiAnual, rotina: 'trabalha no turno da noite, CLT' }), 1600);
    Svc.salvarIdeia(Object.assign({}, ideia, { FeedbackIA: texto.slice(0, 45000) }));
    return { feedback: texto };
  },

  /** Resumo enxuto (sem IDs) para mandar à IA. */
  contexto(p) {
    let cap = null;
    try { cap = Svc.capacidade(); } catch (e) { cap = null; }
    return {
      saldoAtual: p.saldo.valor,
      mes: p.resumo,
      contasNaoPagas: Svc.contasEnriquecidas().filter(c => c.status !== 'paga').slice(0, 40)
        .map(c => ({ conta: c.Descricao, categoria: c.Categoria, vencimento: c.Vencimento, restante: c.restante, status: c.status, parcela: c.Parcela })),
      receitasPrevistas: Db.all('FIN_Receitas').filter(r => U.num(r.Recebido) < U.num(r.Previsto) && r.Data >= p.hoje)
        .map(r => ({ receita: r.Descricao, data: r.Data, valor: U.num(r.Previsto) - U.num(r.Recebido) })),
      recorrencias: Db.all('FIN_Recorrencias').map(r => ({ nome: r.Descricao, tipo: r.Tipo, valor: r.Valor, dia: r.Dia, parcelas: r.Parcelas })),
      projecao: { menorSaldo: p.projecao.minimo, primeiroNegativo: p.projecao.primeiroNegativo, saldoFinal: p.projecao.saldoFinal, ate: p.projecao.fim },
      salarioDoMes: p.folha,
      capacidade: cap,
      carteira: p.carteira,
      alertasMercado: p.alertasMercado.map(a => a.Titulo),
      metas: p.metas.map(m => ({ meta: m.titulo, pct: m.pct, alvo: m.alvo, atual: m.atual, prazo: m.prazo })),
      dicasAutomaticas: p.insights.map(i => i.titulo + ': ' + i.texto)
    };
  }
};
