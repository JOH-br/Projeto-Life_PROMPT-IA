/**
 * Life no aparelho — o núcleo roda num Web Worker (a tela nunca trava).
 *
 * - É o mesmo código do servidor (src/*.js), com o banco do aparelho em memória; cada gravação vai
 *   para o SQLite (thread principal, cliente.js) e fica pendente até ir para o servidor.
 * - Internet: o núcleo é síncrono (nasceu no Apps Script), então Http.getAll faz um pedido síncrono ao
 *   SEU servidor, que busca por ele (sem CORS e sem chave de API no aparelho). Sem conexão, as fontes
 *   respondem "indisponível" e o app segue com o que tem.
 * - O que só existe no servidor (IA, Google Agenda, anexos no Drive, Telegram, rotina) vai inteiro para lá.
 * - Sincroniza ao abrir, a cada minuto, alguns segundos depois de cada gravação e quando a internet volta.
 *
 * Este arquivo é juntado depois do núcleo (src/*.js), db-memory.js e net-memory.js por dev/build-app.js.
 */
/* global createMemoryDb, createMemoryKv, Sync, SYNC_FORA, Api */
var Db, Http, Kv, Ai;
var CONF = { url: '', token: '', aparelho: '', prefixo: '', nome: '' };
var META = { cursor: 0, epoca: '', ultimo: '', erro: '' };
var PEND = new Map();          // 'tabela|id' → { t, id, del?, em? }
var lote = null;

/** Só no servidor (o núcleo do aparelho não tem IA, Google, Telegram nem a rotina). */
var REMOTAS = new Set(['ia.perguntar', 'ideias.ia', 'ideias.plano', 'viagens.roteiro', 'mkt.noticias.ia', 'mkt.rotina',
  'rotina.executar', 'rotina.instalar', 'rotina.status', 'matinal.status', 'matinal.instalar', 'assistente.matinal',
  'telegram.status', 'telegram.config', 'telegram.testar', 'agenda.evento', 'docs.anexar', 'docs.anexo.remover', 'estudos.ia', 'bancos.gmail', 'bancos.pasta', 'bancos.pasta.link']);
/** Melhor no servidor (traz o Google Agenda), mas funciona sem ele. */
var PREFERE_REMOTO = new Set(['agenda', 'estudos.notas.ler']);

function conectado() { return !!(CONF.url && CONF.token); }
function online() { return typeof navigator === 'undefined' || navigator.onLine !== false; }

// ── persistência: tudo que muda vai em lote para a thread principal (SQLite) ──
function enfileirar(fn) {
  if (!lote) { lote = { ops: [], pend: [] }; setTimeout(enviarLote, 0); }
  fn(lote);
}
function enviarLote() { var l = lote; lote = null; if (l) postMessage({ tipo: 'persistir', lote: l }); }
function aoMudar(op, t, x, sync, em) {
  enfileirar(function (l) {
    x.forEach(function (r) { l.ops.push(op === 'put' ? { op: 'put', t: t, id: r.ID, row: r } : { op: 'del', t: t, id: r }); });
    if (sync || SYNC_FORA[t]) return;
    x.forEach(function (r) {
      var id = op === 'put' ? r.ID : r;
      var p = op === 'put' ? { t: t, id: id } : { t: t, id: id, del: true, em: em };
      PEND.set(t + '|' + id, p);
      l.pend.push({ k: t + '|' + id, p: p });
    });
  });
  if (!sync) agendarSync(4000);
}
function salvarMeta() { postMessage({ tipo: 'meta', k: 'sync', v: META }); }
function salvarConf() { postMessage({ tipo: 'meta', k: 'conf', v: CONF }); }

// ── internet pelo servidor ──
function httpPeloServidor() {
  return {
    getAll: function (urls) {
      var falha = function (txt) { return urls.map(function () { return { code: 0, text: txt }; }); };
      if (!conectado()) return falha('Conecte o app ao seu servidor para buscar na internet.');
      if (!online()) return falha('Sem internet.');
      try {
        var x = new XMLHttpRequest();
        x.open('POST', CONF.url, false);
        x.send(JSON.stringify({ acao: 'http', token: CONF.token, payload: { urls: urls } }));
        var r = JSON.parse(x.responseText);
        if (r.auth) desconectado();
        return r.ok ? r.data : falha(r.erro || 'Servidor recusou.');
      } catch (e) { return falha(String((e && e.message) || e)); }
    }
  };
}
var SEM_ACESSO = 'O servidor não deixou o app entrar. No Apps Script: Implantar → Gerenciar implantações → editar (lápis) → Versão: Nova versão, Executar como: Eu, Quem pode acessar: Qualquer pessoa → Implantar. Use o link que termina em /exec.';
async function post(req, ms) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, ms || 90000);
  try {
    var r = await fetch(req.url || CONF.url, { method: 'POST', body: JSON.stringify(req), signal: ctrl.signal, redirect: 'follow' });
    var txt = await r.text();
    var j;
    try { j = JSON.parse(txt); } catch (e) {
      throw new Error(r.status === 401 || r.status === 403 ? SEM_ACESSO : r.status === 200 ? 'O endereço não respondeu como o Life. Confira se é o link do web app (termina em /exec) publicado para "Qualquer pessoa".' : 'Servidor respondeu ' + r.status + '.');
    }
    if (j.auth && req.token) desconectado();
    return j;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('O servidor demorou demais para responder.');
    // fetch sem resposta legível: sem internet, ou o Google pediu login (implantação não está em "Qualquer pessoa")
    if (e instanceof TypeError) throw new Error(online() ? SEM_ACESSO : 'Sem internet.');
    throw e;
  } finally { clearTimeout(timer); }
}
function desconectado() {
  CONF.token = '';
  META.erro = 'O servidor não reconhece mais este aparelho. Conecte de novo.';
  salvarConf(); salvarMeta(); avisarEstado();
}

// ── sincronização ──
var sincronizando = null, timerSync = null;
function agendarSync(ms) {
  clearTimeout(timerSync);
  timerSync = setTimeout(function () { sincronizar().catch(function () { /* fica no estado */ }); }, ms || 0);
}
function sincronizar() {
  if (sincronizando) return sincronizando;
  if (!conectado() || !online()) return Promise.resolve(estado());
  sincronizando = (async function () {
    var mudou = 0;
    try {
      var lista = Array.from(PEND.values());
      var partes = Math.max(1, Math.ceil(lista.length / 300));
      for (var i = 0; i < partes; i++) {
        var parte = lista.slice(i * 300, (i + 1) * 300);
        var r = await post({ acao: 'sync', token: CONF.token, payload: { mudancas: Sync.pacote(parte), cursor: META.cursor, epoca: META.epoca } });
        if (!r.ok) throw new Error(r.erro || 'Falha ao sincronizar.');
        var fora = [];
        parte.forEach(function (p) { var k = p.t + '|' + p.id; if (PEND.get(k) === p) { PEND.delete(k); fora.push(k); } });
        if (fora.length) enfileirar(function (l) { fora.forEach(function (k) { l.pend.push({ k: k, p: null }); }); });
        mudou += Sync.aplicar(r.data, new Set(PEND.keys()));
        META.cursor = r.data.cursor; META.epoca = r.data.epoca;
      }
      META.ultimo = new Date().toISOString(); META.erro = '';
    } catch (e) {
      META.erro = String((e && e.message) || e);
    } finally {
      salvarMeta();
      sincronizando = null;
      if (mudou) postMessage({ tipo: 'mudou', n: mudou });
      avisarEstado();
    }
    return estado();
  })();
  return sincronizando;
}
function estado() {
  return { conectado: conectado(), url: CONF.url, nome: CONF.nome, aparelho: CONF.aparelho, pendentes: PEND.size,
    ultimo: META.ultimo, erro: META.erro, sincronizando: !!sincronizando, online: online() };
}
function avisarEstado() { postMessage({ tipo: 'estado', estado: estado() }); }

// ── ações do próprio app (conectar, desconectar…) ──
async function acaoApp(acao, p) {
  p = p || {};
  var url = String(p.url || CONF.url || '').trim();
  switch (acao) {
    case 'app.estado': return estado();
    case 'app.sincronizar': return sincronizar();
    case 'app.ping': {
      if (!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(url)) throw new Error('Cole o link do web app do Apps Script (https://script.google.com/macros/s/…/exec).');
      var r = await post({ url: url, acao: 'ping' }, 30000);
      if (!r.ok || !r.data || !r.data.life) throw new Error('Esse endereço não é um servidor do Life.');
      return r.data;
    }
    case 'app.codigo': {
      var c = await post({ url: url, acao: 'auth.codigo', payload: { nome: p.nome || CONF.nome } }, 30000);
      if (!c.ok) throw new Error(c.erro);
      return c.data;
    }
    case 'app.parear': {
      var pr = await post({ url: url, acao: 'auth.parear', payload: { codigo: p.codigo, nome: p.nome || CONF.nome, aparelho: CONF.aparelho, tipo: p.tipo || '' } }, 30000);
      if (!pr.ok) throw new Error(pr.erro);
      CONF.url = url; CONF.token = pr.data.token; CONF.nome = p.nome || CONF.nome;
      salvarConf();
      META = { cursor: 0, epoca: '', ultimo: '', erro: '' };
      if (p.modo === 'substituir') {
        PEND.clear();
        enfileirar(function (l) { l.pend.push({ k: '*', p: null }); });
        Sync.tabelas().forEach(function (t) { Db.all(t).forEach(function (r) { Db.excluirSync(t, r.ID); }); });
      } else {
        // juntar: tudo que está no aparelho vai para o servidor (a edição mais recente vence)
        Sync.tabelas().forEach(function (t) {
          Db.all(t).forEach(function (r) {
            var pp = { t: t, id: r.ID };
            PEND.set(t + '|' + r.ID, pp);
            enfileirar(function (l) { l.pend.push({ k: t + '|' + r.ID, p: pp }); });
          });
        });
      }
      salvarMeta();
      return sincronizar();
    }
    case 'app.desconectar': {
      CONF.url = ''; CONF.token = ''; META.erro = '';
      salvarConf(); salvarMeta(); avisarEstado();
      return estado();
    }
    case 'app.aparelhos': {
      var a = await post({ acao: 'aparelhos', token: CONF.token }, 30000);
      if (!a.ok) throw new Error(a.erro);
      return a.data;
    }
    case 'app.revogar': {
      var rv = await post({ acao: 'aparelhos.revogar', token: CONF.token, payload: { id: p.id } }, 30000);
      if (!rv.ok) throw new Error(rv.erro);
      return rv.data;
    }
    case 'app.nome': { CONF.nome = String(p.nome || '').slice(0, 40) || CONF.nome; salvarConf(); return estado(); }
    default: throw new Error('Ação desconhecida: ' + acao);
  }
}

async function atender(acao, payload) {
  if (acao.indexOf('app.') === 0) {
    try { return { ok: true, data: await acaoApp(acao, payload) }; } catch (e) { return { ok: false, erro: String((e && e.message) || e) }; }
  }
  if (REMOTAS.has(acao) || PREFERE_REMOTO.has(acao)) {
    if (conectado() && online()) {
      try {
        var r = await post({ acao: 'api', token: CONF.token, payload: { acao: acao, payload: payload } });
        if (r.ok || REMOTAS.has(acao)) { if (!LEITURA_REMOTA[acao]) agendarSync(300); return r; }
      } catch (e) {
        if (REMOTAS.has(acao)) return { ok: false, erro: 'Sem conexão com o servidor: ' + e.message };
      }
    } else if (REMOTAS.has(acao)) {
      return { ok: false, erro: conectado() ? 'Sem internet agora: isto roda no seu servidor.' : 'Isto roda no seu servidor (IA, Google Agenda, Telegram, rotina). Conecte o app em Sistema → Servidor & sincronização.' };
    }
  }
  return Api.call(acao, payload || {});
}
var LEITURA_REMOTA = { 'agenda': 1, 'rotina.status': 1, 'matinal.status': 1, 'telegram.status': 1, 'assistente.matinal': 1 };

onmessage = async function (e) {
  var m = e.data || {};
  if (m.tipo === 'init') {
    CONF = Object.assign(CONF, m.conf || {});
    META = Object.assign(META, m.meta || {});
    (m.pendentes || []).forEach(function (p) { PEND.set(p.t + '|' + p.id, p); });
    Db = createMemoryDb({ dados: m.dados || {}, origem: CONF.aparelho, prefixo: CONF.prefixo, aoMudar: aoMudar });
    Http = httpPeloServidor();
    Kv = createMemoryKv();
    Ai = {
      chave: function () { return false; },
      perguntar: function () { throw new Error('A IA responde pelo servidor.'); },
      feedbackIdeia: function () { throw new Error('A IA responde pelo servidor.'); }
    };
    postMessage({ tipo: 'pronto', estado: estado() });
    agendarSync(1200);
    setInterval(function () { agendarSync(0); }, 60000);
  } else if (m.tipo === 'call') {
    var res;
    try { res = await atender(m.acao, m.payload); } catch (err) { res = { ok: false, erro: String((err && err.message) || err) }; }
    try { res = JSON.parse(JSON.stringify(res)); } catch (err) { res = { ok: false, erro: 'Resposta inválida.' }; }
    postMessage({ tipo: 'resp', id: m.id, res: res });
  } else if (m.tipo === 'acordar') {
    agendarSync(m.ms || 0);
  }
};
