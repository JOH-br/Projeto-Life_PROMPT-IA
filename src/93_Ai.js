/**
 * 93_Ai.js — assistente (só roda no servidor).
 *
 * Responde perguntas em linguagem natural e dá feedback de ideias usando um resumo dos seus dados.
 * Configuração (Projeto → Configurações → Propriedades do script):
 *   GEMINI_API_KEY   a SUA chave do Google AI Studio (obrigatória para ligar a IA). Cada pessoa usa a própria;
 *                    não há chave padrão e a chave nunca vai para o código nem para o repositório.
 *   GEMINI_MODEL     opcional. Sem ele, tenta os modelos de AI_MODELOS em ordem; se o Google aposentar um modelo,
 *                    segue para o próximo (e para o que a própria mensagem de erro sugerir) e guarda o que
 *                    funcionou em GEMINI_MODEL_OK.
 * Sem chave, responde com as dicas automáticas (12_Insights.js) e a avaliação por critérios (16_Planos.js).
 */
const AI_MODELOS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest'];

const Ai = {
  chave() { return PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'); },

  /** anexo opcional {mime, dados (base64)}: PDF ou imagem lidos junto com o texto. */
  chamar(sistema, texto, maxTokens, anexo) {
    const props = PropertiesService.getScriptProperties();
    const key = Ai.chave();
    const okAntes = props.getProperty('GEMINI_MODEL_OK');
    const fila = [okAntes, props.getProperty('GEMINI_MODEL')].concat(AI_MODELOS).filter((m, i, a) => m && a.indexOf(m) === i);
    const ruins = {};
    const body = {
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: 'user', parts: [{ text: texto }].concat(anexo && anexo.dados ? [{ inlineData: { mimeType: anexo.mime || 'application/pdf', data: String(anexo.dados).replace(/^data:[^,]*,/, '') } }] : []) }],
      generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens || 1400 }
    };
    let erro = '';
    for (let k = 0; k < fila.length && k < 8; k++) {
      const model = fila[k];
      if (ruins[model]) continue;
      const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-goog-api-key': key },
        payload: JSON.stringify(body)
      });
      let json = {};
      try { json = JSON.parse(res.getContentText() || '{}'); } catch (e) { json = {}; }
      if (res.getResponseCode() === 200) {
        if (model !== okAntes) props.setProperty('GEMINI_MODEL_OK', model);
        return (((json.candidates || [])[0] || {}).content || { parts: [] }).parts.map(p => p.text || '').join('');
      }
      erro = (json.error && json.error.message) || String(res.getResponseCode());
      // modelo aposentado/inexistente: tenta o próximo (e o que a mensagem sugerir); outro erro (chave, cota) para aqui
      if (!(res.getResponseCode() === 404 || /no longer available|not found|not supported|deprecated|retired|unknown model/i.test(erro))) break;
      ruins[model] = true;
      if (model === okAntes) props.deleteProperty('GEMINI_MODEL_OK');
      (erro.match(/models\/[\w.-]+(?= is no longer| is not| was)/g) || []).forEach(m => { ruins[m.slice(7)] = true; });
      (erro.match(/models\/[\w.-]+/g) || []).map(m => m.slice(7).replace(/[.]$/, '')).filter(m => !ruins[m] && fila.indexOf(m) < 0).forEach(m => fila.splice(k + 1, 0, m));
    }
    throw new Error('IA indisponível: ' + erro);
  },

  perguntar(pergunta) {
    const q = String(pergunta || '').trim();
    if (!q) throw new Error('Escreva uma pergunta.');
    const painel = Svc.painel();
    if (!Ai.chave()) {
      return {
        modo: 'regras',
        resposta: 'A IA ainda não está ligada: adicione a sua chave GEMINI_API_KEY em Configurações do projeto → Propriedades do script. Enquanto isso, o que os seus dados dizem:\n\n' +
          painel.insights.map(i => '• ' + i.titulo + ' — ' + i.texto).join('\n')
      };
    }
    const texto = Ai.chamar(
      'Você é o assistente pessoal do app Life. Responda em português do Brasil, direto e prático, usando só os dados fornecidos. ' +
      'Valores em R$. Se faltar dado, diga qual. Não invente cotações. Investimentos: nunca prometa retorno; fale de risco. Hoje é ' + painel.hoje + '.',
      'DADOS:\n' + JSON.stringify(Ai.contexto(painel, q)) + '\n\nPERGUNTA: ' + q);
    Db.insert('AI_Log', { DataHora: Db.now(), Pergunta: q, Resposta: texto.slice(0, 45000) });
    return { modo: 'ia', resposta: texto };
  },

  /** Feedback de uma ideia: a avaliação por critérios + a opinião da IA (se ligada). */
  feedbackIdeia(id) {
    const lista = Svc.ideias();
    const ideia = lista.ideias.find(i => i.ID === id);
    if (!ideia) throw new Error('Ideia não encontrada.');
    if (!Ai.chave()) throw new Error('Ligue a IA para o feedback escrito: adicione a sua chave GEMINI_API_KEY em Configurações do projeto → Propriedades do script. A avaliação por critérios já está na tela.');
    const cap = lista.capacidade;
    const texto = Ai.chamar(
      'Você é um mentor franco e prático. Avalie a ideia do usuário em português do Brasil, com números quando der. ' +
      'Estruture em: 1) Em uma frase; 2) Pontos fortes; 3) Riscos e o que pode dar errado; 4) Conta rápida (custo, retorno, prazo, comparação com deixar o dinheiro no CDI); ' +
      '5) Os 3 próximos passos mais baratos para testar; 6) Veredito (seguir / ajustar / não seguir). Seja específico para a realidade financeira informada. Máximo 350 palavras.',
      'IDEIA: ' + JSON.stringify({ titulo: ideia.Titulo, descricao: ideia.Descricao, categoria: ideia.Categoria, custo: ideia.Custo, retornoMensal: ideia.RetornoMensal, horasSemana: ideia.HorasSemana }) +
      '\nAVALIAÇÃO POR CRITÉRIOS DO APP: ' + JSON.stringify({ score: ideia.avaliacao.score, criterios: ideia.avaliacao.criterios, alertas: ideia.avaliacao.alertas }) +
      '\nREALIDADE FINANCEIRA: ' + JSON.stringify({ rendaLiquidaMensal: cap.rendaLiquida, despesasMensais: cap.despesasFixas, sobraMensal: cap.sobraMensal, saldo: cap.saldo, carteira: cap.carteira, fgts: cap.fgts, cdiAnualPct: cap.cdiAnual, rotina: Ai.rotina() }), 1600);
    Svc.salvarIdeia(Object.assign({}, ideia, { FeedbackIA: texto.slice(0, 45000) }));
    return { feedback: texto };
  },

  /** Turno de trabalho visto no ponto dos últimos meses (para o mentor considerar o tempo livre). */
  rotina() {
    const n = Svc.noturnoPorDia();
    const dias = Object.keys(n).length, noite = Object.keys(n).filter(d => n[d] > 120).length;
    if (!dias) return 'sem ponto registrado';
    return (noite / dias > 0.5 ? 'trabalha no turno da noite' : 'trabalha de dia') + ' (pelo ponto), CLT';
  },

  /** Resumo enxuto (sem IDs) para mandar à IA. A carteira simulada só entra quando a pergunta é sobre ela (busca cotações). */
  contexto(p, pergunta) {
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
      dicasAutomaticas: p.insights.map(i => i.titulo + ': ' + i.texto),
      watchlist: Db.all('MKT_Watchlist').map(w => ({ ticker: w.Ticker, preco: w.UltimoPreco, sinal: w.UltimoSinal, score: w.UltimoScore })),
      carteiraSimulada: Ai.simulada(pergunta),
      casa: Ai.casa(pergunta)
    };
  },

  /** Casa, roupas, livros e viagens: só o que a pergunta pede (evita mandar o inventário inteiro). */
  casa(pergunta) {
    const q = U.fold(pergunta || '');
    const out = {};
    try {
      const ctx = Svc.contextoCasa(Db.today());
      out.acabando = ctx.casaAcabando; out.vencendo = ctx.casaVencendo;
      if (ctx.rodizioHoje && ctx.rodizioHoje.length) out.rodizioHoje = ctx.rodizioHoje;
      if (ctx.viagens && ctx.viagens.length) out.proximasViagens = ctx.viagens;
      if (/(casa|geladeira|armario|acab|estoque|comprar|compra|dura|despensa)/.test(q)) {
        const c = Svc.casa();
        out.itens = c.itens.slice(0, 80).map(i => ({ item: i.Nome, local: i.local, emCasa: i.sit.estoque, medida: i.medida, duraDias: i.sit.mediaDias, acabaEm: i.sit.acabaEstoque, validade: i.sit.validade || undefined, status: i.sit.status }));
      }
      if (/(vest|roupa|look|usar hoje|guarda.roupa)/.test(q)) {
        const r = Svc.roupas();
        out.roupas = r.pecas.slice(0, 120).map(x => ({ id: x.ID, tipo: x.Tipo, cor: x.Cor, estilo: x.Estilo, clima: x.Estacao, ultimoUso: x.UltimoUso || 'nunca' }));
        out.climaHoje = r.clima;
      }
      if (/(livro|ler|leitura)/.test(q)) out.livros = Svc.livros().lista.filter(l => l.Status !== 'lido').map(l => ({ titulo: l.Titulo, autor: l.Autor, status: l.Status, pct: l.ritmo.pct }));
      if (/(viag|viajar|passeio|lugar|ferias)/.test(q)) {
        const l = Svc.lugares();
        out.lugares = l.lugares.map(x => ({ nome: x.Nome, status: x.Status, cidade: x.Cidade }));
        out.viagens = l.viagens.map(v => ({ destino: v.Destino, ida: v.Ida, volta: v.Volta, custo: v.custo.total, checklistPct: v.progresso, pendente: v.pendencias.slice(0, 5).map(c => c.texto) }));
      }
      if (/(carro|rodizio|placa)/.test(q)) out.carros = Svc.carros().lista.map(c => ({ carro: c.apelido, final: String(c.placa).slice(-1), hoje: c.hojeRodizio.texto || 'livre', proximos: c.proximos.slice(0, 3).map(x => x.data) }));
    } catch (e) { out.erro = e.message; }
    return out;
  },

  simulada(pergunta) {
    if (!/(mantid|manter|mantivesse|vend|tivesse|teria|simul|watch|carteira antiga)/i.test(String(pergunta || ''))) return undefined;
    try {
      const s = Svc.simCarteira();
      if (!s.itens.length) return { vazia: true, comoUsar: 'Mercado → aba "E se eu tivesse mantido?": cadastre cada ativo com a quantidade e o preço pago (ou o total, ou a data). Sem isso não dá para calcular quanto valeria.' };
      return {
        totais: s.totais, leitura: s.leitura,
        ativos: s.linhas.map(l => l.erro ? { ticker: l.Ticker, erro: l.erro } : { ticker: l.Ticker, comprou: l.Data || 'data não informada', qtdHoje: l.qtdHoje, precoCompra: l.precoCompra, precoHoje: l.precoHoje, custou: l.investido, valeriaHoje: l.valorHoje, proventos: l.proventos, resultadoPct: Math.round(l.resultadoPct * 10) / 10, seFosseCdi: l.seCdi, moeda: l.moeda, venda: l.venda })
      };
    } catch (e) { return { erro: e.message }; }
  }
};
