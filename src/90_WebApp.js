/**
 * 90_WebApp.js — entradas do Apps Script (só roda no servidor).
 * A interface é dividida em vários arquivos HTML juntados por include().
 *
 * Velocidade:
 *  - Leituras puras (não gravam nada) rodam sem o lock: várias telas carregam em paralelo.
 *  - Toda resposta de leitura fica no CacheService, numa chave com a "versão dos dados".
 *    Qualquer gravação (Db sujo) sobe a versão, então o cache nunca devolve dado velho.
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Life')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Usado no Index.html: <?!= include('ui_base') ?> */
function include(nome) {
  return HtmlService.createHtmlOutputFromFile(nome).getContent();
}

/** Leituras que nunca gravam: sem lock. */
const API_LEITURA_PURA = {
  'config': 1, 'saldo.atual': 1, 'receitas.listar': 1, 'gastos.listar': 1, 'salario.calcular': 1, 'beneficios': 1,
  'mkt.buscar': 1, 'mkt.macro': 1, 'mkt.watch.listar': 1, 'mkt.eventos': 1, 'mkt.alertas': 1, 'rotina.status': 1,
  'planos.capacidade': 1, 'planos.simular': 1, 'planos.listar': 1, 'ideias.listar': 1, 'metas.listar': 1,
  'habitos.listar': 1, 'saude.listar': 1, 'docs.listar': 1, 'notas.listar': 1, 'agenda': 1, 'itens.listar': 1, 'dividas.listar': 1,
  'credito.listar': 1, 'credito.simular': 1, 'credito.amortizacao': 1, 'credito.comparar': 1,
  'extrato.previa': 1, 'cartoes.listar': 1, 'orcamento': 1, 'ponto.espelho': 1, 'salario.he': 1, 'inv.nota.previa': 1, 'inv.ir': 1,
  'inv.rebalancear': 1, 'mkt.noticias.ia': 1, 'mkt.comparar': 1, 'inv.sim': 1, 'casa': 1, 'roupas': 1, 'roupas.look': 1, 'livros': 1, 'carros': 1, 'lugares': 1, 'foto.ver': 1, 'metas.revisao': 1, 'saude.extras': 1, 'compras.precos': 1,
  'matinal.status': 1, 'telegram.status': 1
};
/** Leituras que às vezes gravam (contas fixas do mês, foto da carteira, nota da watchlist): com lock, mas com cache. */
const API_LEITURA_COM_LOCK = { 'painel': 1, 'contas.listar': 1, 'inv.carteira': 1, 'mkt.analisar': 1, 'assistente.matinal': 1 };
/** Validade (s) do cache das respostas que dependem de cotação ou do Google Agenda; o resto vale até mudar a versão. */
const API_TTL = { 'dividas.listar': 3600, 'credito.listar': 3600, 'credito.amortizacao': 3600, 'inv.carteira': 600, 'mkt.analisar': 900, 'mkt.macro': 1800, 'mkt.buscar': 3600, 'agenda': 900, 'painel': 1800, 'mkt.noticias.ia': 10800, 'mkt.comparar': 1800, 'inv.sim': 900, 'roupas': 3600, 'roupas.look': 1800, 'lugares': 3600, 'assistente.matinal': 900, 'matinal.status': 300, 'telegram.status': 60 };

/**
 * Chamado pela interface: google.script.run.api(acao, payloadJson).
 * Trafega JSON em texto para não depender da serialização do google.script.run.
 */
function api(acao, payloadJson, token) {
  const ap = Remoto.validar(token);
  if (!ap) return JSON.stringify({ ok: false, auth: true, erro: 'Entre com o código enviado ao seu e-mail.' });
  if (acao === 'aparelhos') return JSON.stringify({ ok: true, data: Remoto.aparelhos(ap) });
  if (acao === 'aparelhos.revogar') return JSON.stringify({ ok: true, data: Remoto.revogar((payloadJson ? JSON.parse(payloadJson) : {}).id) });
  const payload = payloadJson ? JSON.parse(payloadJson) : {};
  const leitura = API_LEITURA_PURA[acao] || API_LEITURA_COM_LOCK[acao];
  let chave = null;
  if (leitura) {
    chave = 'api:' + versaoDados_() + ':' + Db.today() + ':' + acao + ':' + (payloadJson || '{}');
    const hit = cacheLer_(chave);
    if (hit) return hit;
  }
  const lock = API_LEITURA_PURA[acao] ? null : LockService.getScriptLock();
  if (lock && !lock.tryLock(25000)) return JSON.stringify({ ok: false, erro: 'Outra gravação em andamento, tente de novo.' });
  try {
    const res = Api.call(acao, payload);
    const txt = JSON.stringify(res);
    // Só guarda se a chamada não gravou nada (se gravou, a versão vai mudar e a chave já nasce velha).
    if (chave && res.ok && !Db.sujo()) cacheGravar_(chave, txt, API_TTL[acao] || 21600);
    return txt;
  } finally {
    if (Db.sujo()) { Db.flush(); subirVersaoDados_(); }
    if (lock) lock.releaseLock();
  }
}

// ── versão dos dados (persistente) ─────────────────────────
function versaoDados_() {
  return PropertiesService.getScriptProperties().getProperty('LIFE_VERSAO') || '0';
}
function subirVersaoDados_() {
  PropertiesService.getScriptProperties().setProperty('LIFE_VERSAO', Date.now().toString(36));
}

// ── cache em partes (o CacheService aceita até 100 KB por valor) ──
const API_PARTE = 45000; // caracteres por parte (acentos ocupam 2 bytes em UTF-8)
function chaveCurta_(k) {
  return 'L' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, k, Utilities.Charset.UTF_8));
}
function cacheLer_(k) {
  try {
    const c = CacheService.getScriptCache();
    const base = chaveCurta_(k);
    const n = Number(c.get(base) || 0);
    if (!n) return null;
    const chaves = [];
    for (let i = 0; i < n; i++) chaves.push(base + ':' + i);
    const partes = c.getAll(chaves);
    let s = '';
    for (let i = 0; i < n; i++) { const p = partes[base + ':' + i]; if (p === undefined || p === null) return null; s += p; }
    return s;
  } catch (e) { return null; }
}
function cacheGravar_(k, s, seg) {
  try {
    const n = Math.ceil(s.length / API_PARTE);
    if (n > 30) return; // > ~1,3 MB: não vale a pena
    const base = chaveCurta_(k);
    const obj = {};
    for (let i = 0; i < n; i++) obj[base + ':' + i] = s.slice(i * API_PARTE, (i + 1) * API_PARTE);
    const c = CacheService.getScriptCache();
    const ttl = Math.min(21600, seg);
    c.putAll(obj, ttl);
    c.put(base, String(n), ttl);
  } catch (e) { /* cache é só otimização */ }
}
