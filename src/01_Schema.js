/**
 * 01_Schema.js — tabelas do banco (uma aba por tabela na planilha DB_Life).
 *
 * Tipos de coluna:  t = texto · d = data ISO · n = número · b = booleano · j = JSON
 * Coluna ou tabela nova: basta editar aqui. Na planilha, a aba e as colunas que faltam são criadas
 * na primeira leitura (91_DbSheets); setupLife() faz o mesmo e formata.
 */
const SCHEMA = {
  CFG: 'ID:t Chave:t Valor:j AtualizadoEm:t',

  // ── Financeiro ──────────────────────────────────────────────
  FIN_Contas: 'ID:t Descricao:t Categoria:t Valor:n Vencimento:d Competencia:t RecorrenciaID:t Parcela:t Obs:t CriadoEm:t',
  FIN_Pagamentos: 'ID:t ContaID:t Data:d Valor:n Forma:t Obs:t CriadoEm:t Ref:t',
  FIN_Recorrencias: 'ID:t Descricao:t Categoria:t Tipo:t Valor:n Dia:n Inicio:t Parcelas:n Fim:t Ativa:b CriadoEm:t',
  FIN_Receitas: 'ID:t Descricao:t Tipo:t Previsto:n Recebido:n Data:d Competencia:t Origem:t RecebidoEm:t CriadoEm:t',
  FIN_Gastos: 'ID:t Data:d Descricao:t Categoria:t Valor:n Forma:t CriadoEm:t CartaoID:t Parcelas:n Ref:t',
  // cartões de crédito: a compra no cartão (FIN_Gastos.CartaoID) entra na fatura, que vira uma conta (RecorrenciaID 'cc:'+ID)
  FIN_Cartoes: 'ID:t Nome:t Fechamento:n Vencimento:n Limite:n Categoria:t Ativo:b CriadoEm:t Final:t',
  // avisos do banco (notificação do celular, e-mail) esperando conferência; Ref = chave da mensagem (também nos lançamentos)
  BANCO_Entrada: 'ID:t Origem:t App:t Tipo:t Valor:n Data:d Hora:t Descricao:t Estabelecimento:t Cartao:t Credito:b Texto:t Status:t Sugestao:t Ref:t CriadoEm:t',
  // dívidas a negociar: valor original, com juros, proposta à vista e parcelada
  FIN_Dividas: 'ID:t Credor:t Inicio:d ValorOriginal:n ValorAtual:n VistaValor:n Entrada:n Parcelas:n ValorParcela:n Status:t Obs:t AtualizadoEm:t CriadoEm:t',
  // empréstimos, financiamentos e consórcios em andamento; Amortizacoes = JSON [{id, comp, valor, modo, tipo, data, contaId}]
  FIN_Contratos: 'ID:t Tipo:t Nome:t Credor:t Sistema:t Valor:n TaxaMes:n Prazo:n Parcela:n Inicio:t Dia:n Encargos:n TaxaAdm:n FundoReserva:n Reajuste:n Contemplacao:t Credito:n Amortizacoes:t GerarContas:b Categoria:t Status:t Obs:t AtualizadoEm:t CriadoEm:t',

  // ── Salário & ponto ─────────────────────────────────────────
  PONTO_Dias: 'ID:t Data:d Tipo:t Marcacoes:t Horas:t Obs:t AtualizadoEm:t',
  SAL_Historico: 'ID:t Competencia:t LiquidoCalculado:n LiquidoRH:n BrutoCalculado:n BrutoRH:n Obs:t CriadoEm:t Tipo:t',

  FERIAS: 'ID:t Periodo:n Inicio:d Dias:n AbonoDias:n Adiantar13:b Obs:t CriadoEm:t',

  // ── Investimentos & mercado ─────────────────────────────────
  INV_Ativos: 'ID:t Ticker:t Nome:t Classe:t Moeda:t Indexador:t Taxa:n Vencimento:d Isento:b Corretora:t Obs:t CriadoEm:t',
  INV_Movimentos: 'ID:t AtivoID:t Data:d Tipo:t Quantidade:n Preco:n Taxas:n Valor:n Obs:t CriadoEm:t',
  INV_Snapshots: 'ID:t Data:d Total:n Custo:n Resultado:n RentabilidadePct:n CdiPct:n Detalhe:j CriadoEm:t',
  MKT_Watchlist: 'ID:t Ticker:t Nome:t Classe:t AlvoCompra:n AlvoVenda:n UltimoPreco:n UltimoScore:n UltimoSinal:t Variacao1d:n AtualizadoEm:t Obs:t CriadoEm:t',
  MKT_Alertas: 'ID:t DataHora:t Ticker:t Nivel:t Titulo:t Texto:t Lido:b',
  MKT_Eventos: 'ID:t Titulo:t Alvo:t Peso:n Inicio:d Fim:d Obs:t CriadoEm:t',

  // ── Planos & ideias ─────────────────────────────────────────
  PLAN_Planos: 'ID:t Tipo:t Nome:t Params:j Resumo:j AtualizadoEm:t CriadoEm:t',
  IDEIAS: 'ID:t Titulo:t Descricao:t Categoria:t Custo:n RetornoMensal:n HorasSemana:n Status:t FeedbackIA:t AtualizadoEm:t CriadoEm:t MetaID:t PlanoID:t',

  // ── Vida ────────────────────────────────────────────────────
  METAS: 'ID:t Titulo:t Tipo:t Alvo:n Inicial:n Atual:n Unidade:t Prazo:d Vinculo:t Status:t Obs:t CriadoEm:t',
  HAB_Habitos: 'ID:t Nome:t Icone:t MetaSemana:n Ativo:b Ordem:n CriadoEm:t',
  HAB_Registros: 'ID:t HabitoID:t Data:d CriadoEm:t',
  SAU_Medidas: 'ID:t Data:d Tipo:t Valor:n Obs:t CriadoEm:t',
  DOC_Itens: 'ID:t Nome:t Tipo:t Numero:t Validade:d AvisoDias:n Obs:t CriadoEm:t Anexo:t AnexoID:t AnexoNome:t',
  NOTAS: 'ID:t Titulo:t Texto:t Tags:t Fixada:b AtualizadoEm:t CriadoEm:t',
  LIFE_Itens: 'ID:t Modulo:t Titulo:t Detalhe:t Data:d Feito:b Prioridade:t Valor:n Repetir:t Categoria:t CriadoEm:t Hora:t Pai:t CasaID:t Coluna:t Ordem:n ProjetoID:t',
  QUADRO_Colunas: 'ID:t Nome:t Ordem:n CriadoEm:t',
  PROJETOS: 'ID:t Nome:t Cor:t MetaID:t Status:t Ordem:n Obs:t CriadoEm:t',
  // estudos: faculdade (disciplinas, notas, faltas, calendário do Moodle), cursos livres, flashcards e sessões de foco
  EST_Disciplinas: 'ID:t Nome:t Professor:t Curso:t Periodo:t Dias:t HoraIni:t HoraFim:t Local:t Link:t Moodle:t MediaMin:n AulasTotal:n FreqMin:n FaltasMax:n Cor:t Status:t Obs:t CriadoEm:t',
  EST_Avaliacoes: 'ID:t DisciplinaID:t Nome:t Peso:n Nota:t NotaMax:n Data:d Origem:t CriadoEm:t',
  EST_Faltas: 'ID:t DisciplinaID:t Data:d Qtd:n Obs:t CriadoEm:t',
  EST_Eventos: 'ID:t UID:t DisciplinaID:t Curso:t Titulo:t Tipo:t Data:d Hora:t Fim:t Link:t Feito:b Origem:t AtualizadoEm:t CriadoEm:t',
  EST_Cursos: 'ID:t Nome:t Plataforma:t Link:t HorasTotal:n HorasFeitas:n Prazo:d Status:t DocID:t Obs:t CriadoEm:t',
  EST_Cartoes: 'ID:t DisciplinaID:t Frente:t Verso:t Facilidade:n Intervalo:n Repeticoes:n Proxima:d Ultima:d CriadoEm:t',
  EST_Sessoes: 'ID:t Data:d Inicio:t Minutos:n DisciplinaID:t CursoID:t Obs:t CriadoEm:t',
  // casa: cômodos e móveis (mapa num grid), itens com estoque e eventos (abriu / acabou / entrou)
  CASA_Locais: 'ID:t Nome:t Tipo:t Movel:t Pai:t X:n Y:n L:n A:n Cor:t Ordem:n Obs:t CriadoEm:t Piso:t Parede:t Teto:t Destaque:t',
  CASA_Itens: 'ID:t Nome:t Categoria:t LocalID:t Quantidade:n Unidade:t Tamanho:n Minimo:n Antecedencia:n DuracaoDias:n Validade:d Preco:n Marca:t FotoID:t AutoLista:b Ativo:b AjusteEm:t Obs:t CriadoEm:t',
  CASA_Eventos: 'ID:t ItemID:t Data:d Tipo:t Qtd:n Obs:t CriadoEm:t',
  ROUPAS: 'ID:t Nome:t Tipo:t Cor:t Estilo:t Estacao:t Quantidade:n Tamanho:t Marca:t LocalID:t FotoID:t UltimoUso:d Usos:n Ativo:b Obs:t CriadoEm:t',
  LIVROS: 'ID:t Titulo:t Autor:t Status:t Paginas:n PaginaAtual:n Inicio:d Fim:d Nota:n Genero:t LocalID:t FotoID:t Emprestado:t Obs:t AtualizadoEm:t CriadoEm:t',
  LUGARES: 'ID:t Nome:t Tipo:t Status:t Cidade:t Endereco:t Nota:n Custo:n Obs:t CriadoEm:t',
  VIAGENS: 'ID:t Destino:t LugarID:t Ida:d Volta:d Pessoas:n Transporte:t Status:t Params:j Checklist:j Roteiro:t MetaID:t Obs:t CriadoEm:t',
  FOTOS: 'ID:t Dados:t CriadoEm:t',
  // preço de cada item da lista de compras quando foi marcado como comprado
  COMP_Precos: 'ID:t Item:t Chave:t Preco:n Data:d Local:t CriadoEm:t',

  // ── Assistente ──────────────────────────────────────────────
  AI_Log: 'ID:t DataHora:t Pergunta:t Resposta:t',

  // ── Sincronização com os aparelhos (27_Sync.js) ─────────────
  SYNC_Excluidos: 'ID:t Tabela:t Linha:t'
};

/**
 * Toda tabela ganha duas colunas de sincronização:
 *  - SyncEm: quando a linha foi editada e por quem ("2027-01-01T12:00:00.000Z#001#srv"); a edição mais recente vence.
 *  - SyncSeq: quando o servidor gravou a linha (ms); os aparelhos pedem "o que mudou desde".
 */
const SYNC_COLS = ' SyncEm:t SyncSeq:n';

/** { tabela: [{name, type}] } */
const SCHEMA_COLS = Object.keys(SCHEMA).reduce((acc, t) => {
  acc[t] = (SCHEMA[t] + SYNC_COLS).split(/\s+/).map(c => {
    const [name, type] = c.split(':');
    return { name, type: type || 't' };
  });
  return acc;
}, {});

/** Converte um valor cru (planilha / formulário) para o tipo da coluna. */
function coerce_(type, v) {
  switch (type) {
    case 'n': return U.num(v);
    case 'b': return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1';
    case 'd': return U.toIso(v);
    case 'j':
      if (v === '' || v === null || v === undefined) return null;
      if (typeof v !== 'string') return v;
      try { return JSON.parse(v); } catch (e) { return v; }
    default: return v === null || v === undefined ? '' : (v instanceof Date ? U.iso(v) : String(v));
  }
}

/**
 * Categorias padrão (editáveis em Config → Categorias).
 */
const CATEGORIAS_PADRAO = [
  'Moradia', 'Contas da casa', 'Mercado', 'Transporte', 'Saúde', 'Educação',
  'Assinaturas', 'Cartão de crédito', 'Empréstimo', 'Lazer', 'Pessoal', 'Outros'
];

/**
 * Mapa de módulos do Life — o "rascunho de tudo".
 * status: ativo | basico | planejado
 */
const MODULOS = [
  { id: 'financeiro', nome: 'Financeiro', icone: '💰', status: 'ativo',
    resumo: 'Contas a pagar, pagamentos parciais e adiantados, receitas, gastos do dia a dia, saldo projetado, extrato do banco (OFX/CSV, também sozinho por uma pasta do Drive), avisos do banco por notificação do celular e e-mail para conferir e lançar com um toque (sem repetir o que veio do extrato), cartões por fatura (com parcelas), orçamento por categoria com alerta, dívidas com análise das propostas e crédito (empréstimos, financiamentos e consórcios com amortização).',
    proximos: [] },
  { id: 'salario', nome: 'Salário, FGTS, férias e 13º', icone: '⏱️', status: 'ativo',
    resumo: 'Salário pelo ponto (regras da sua planilha), espelho de ponto em PDF/CSV, simulador de horas extras (com DSR, INSS e IR), banco de horas, FGTS acumulado, 13º, férias e simulação de rescisão.',
    proximos: [] },
  { id: 'investimentos', nome: 'Investimentos', icone: '📈', status: 'ativo',
    resumo: 'Carteira com ações, FIIs, ETFs, cripto e renda fixa; nota de corretagem; IR mensal com isenção de R$ 20 mil e DARF; alocação-alvo com distribuição do aporte; rentabilidade contra CDI e Ibovespa; foto diária automática.',
    proximos: [] },
  { id: 'mercado', nome: 'Mercado & análise', icone: '🔎', status: 'ativo',
    resumo: 'Pesquisa de ativos, tendência por regressão (R²), indicadores, notícias com sentimento e resumo da IA, comparação de dois ativos, macro, score com pesos, alertas e backtest.',
    proximos: [] },
  { id: 'planos', nome: 'Planos & simuladores', icone: '🏠', status: 'ativo',
    resumo: 'Financiamento (SAC/Price, TR, seguros, CET), cabe no bolso, alugar × comprar, metas de poupança, à vista × parcelado, consórcio × financiamento × juntar (carro ou imóvel).',
    proximos: [] },
  { id: 'ideias', nome: 'Ideias', icone: '💡', status: 'ativo',
    resumo: 'Anote ideias e receba feedback (clareza, bolso, retorno × CDI, tempo, risco; e da IA, se ligada). Uma ideia aprovada vira plano: meta, tarefa e passos.',
    proximos: [] },
  { id: 'metas', nome: 'Metas', icone: '🎯', status: 'ativo',
    resumo: 'Metas com prazo e ritmo; as financeiras acompanham sozinhas o saldo, a carteira ou o FGTS. Revisão do mês guiada, salva em Notas.',
    proximos: [] },
  { id: 'saude', nome: 'Hábitos & saúde', icone: '❤️', status: 'ativo',
    resumo: 'Hábitos com sequência e mapa de 16 semanas; peso, sono, água e treino com tendência; remédios com horários e consultas; sono × turno da noite.',
    proximos: [] },
  { id: 'tarefas', nome: 'Tarefas', icone: '✅', status: 'ativo',
    resumo: 'Afazeres em lista ou quadro (Kanban: arrastar entre colunas, colunas próprias), com data, prioridade, repetição, subtarefas e projetos que movem metas; viram evento no Google Agenda.',
    proximos: [] },
  { id: 'compras', nome: 'Compras', icone: '🛒', status: 'ativo',
    resumo: 'Lista de mercado com preço e histórico de preços por item; o que foi comprado vira gasto com um toque.',
    proximos: [] },
  { id: 'casa', nome: 'Casa', icone: '🏡', status: 'ativo',
    resumo: 'Casa em 3D para andar dentro (mouse, toque ou controle), com portas e janelas onde você quiser, pintura, piso e decoração; mapa 2D, inventário com quantidade em un./g/ml, validade e foto; cada "acabou" ensina quanto o item dura e o que vai acabar entra sozinho na lista de compras. Carro com aviso de rodízio.',
    proximos: [] },
  { id: 'roupas', nome: 'Guarda-roupa', icone: '👕', status: 'ativo',
    resumo: 'Peças com tipo, cor, estilo, quantidade e foto; o look do dia pela ocasião e pelo clima (e pela IA, se ligada), sem repetir o de ontem; peças paradas há 6 meses.',
    proximos: [] },
  { id: 'livros', nome: 'Livros', icone: '📚', status: 'ativo',
    resumo: 'Estante (quero ler, lendo, lidos, emprestados), ritmo de leitura, previsão de término e meta de livros no ano.',
    proximos: [] },
  { id: 'lugares', nome: 'Lugares & viagens', icone: '🧭', status: 'ativo',
    resumo: 'Lugares favoritos e que quer conhecer; viagens com custo estimado (combustível pela distância, hospedagem, comida), checklist do que fazer antes e do que levar, previsão do tempo, meta para juntar e roteiro pela IA.',
    proximos: [] },
  { id: 'estudos', nome: 'Estudos', icone: '🎓', status: 'ativo',
    resumo: 'Faculdade (disciplinas, notas com peso e quanto falta para passar, faltas com aviso, provas e entregas do Moodle pelo link do calendário, notas lidas do boletim), cursos livres com horas e certificado, flashcards com revisão espaçada, cronômetro de foco que marca o hábito e uma semana de estudo que respeita o turno.',
    proximos: [] },
  { id: 'agenda', nome: 'Agenda', icone: '📅', status: 'ativo',
    resumo: 'Tudo que tem data numa linha do tempo: contas, vale, salário, 13º, férias, tarefas, consultas, documentos, provas e entregas da faculdade e o Google Agenda (ver e criar eventos).',
    proximos: [] },
  { id: 'documentos', nome: 'Documentos & vencimentos', icone: '📄', status: 'ativo',
    resumo: 'CNH, documentos, garantias, seguros e IPVA com alerta antes de vencer e anexo (foto/PDF) no seu Drive.',
    proximos: [] },
  { id: 'notas', nome: 'Notas', icone: '📝', status: 'ativo',
    resumo: 'Anotações em Markdown com prévia, tags, busca e fixadas.',
    proximos: [] },
  { id: 'assistente', nome: 'Assistente', icone: '🤖', status: 'ativo',
    resumo: 'Lumi: lança por texto, dá dicas automáticas, responde perguntas (com IA, se ligada), manda o resumo da manhã por e-mail e conversa pelo Telegram.',
    proximos: [] }
];
