/**
 * 95_Remoto.js — porta dos aparelhos (app no PC e no celular) e login do navegador (só roda no servidor).
 *
 * O web app fica publicado para "Qualquer pessoa", mas nada é respondido sem um token de aparelho:
 *  1. o aparelho (ou o navegador) pede um código: ele vai para o e-mail do dono do script (e para o Telegram, se ligado);
 *  2. com o código, o aparelho recebe um token longo; o servidor guarda só o hash (propriedades do script, nunca na planilha);
 *  3. cada pedido leva o token. Dá para ver e revogar os aparelhos em Módulos → Aparelhos.
 * Limites: 5 códigos por hora, código vale 10 minutos e 5 tentativas.
 *
 * Pedidos (POST JSON em doPost): ping · auth.codigo · auth.parear · sync · api · http
 */
const REMOTO_VERSAO = 1;

const Remoto = {
  props() { return PropertiesService.getScriptProperties(); },
  ler(k, padrao) { try { const v = Remoto.props().getProperty(k); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; } },
  gravar(k, v) { Remoto.props().setProperty(k, JSON.stringify(v)); },
  hash(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); },
  aleatorio(n) { let s = ''; while (s.length < n) s += Utilities.getUuid().replace(/-/g, ''); return s.slice(0, n); },
  dono() { return Session.getEffectiveUser().getEmail(); },
  mascarar(email) { const [u, d] = String(email || '').split('@'); return u ? u.slice(0, 2) + '***@' + d : ''; },

  // ── código por e-mail ──
  pedirCodigo(p) {
    const agora = Date.now();
    const pedidos = Remoto.ler('AUTH_PEDIDOS', []).filter(t => agora - t < 3600e3);
    if (pedidos.length >= 5) throw new Error('Muitos códigos pedidos. Espere uma hora.');
    const codigo = String(Math.floor(100000 + Math.random() * 900000));
    Remoto.gravar('AUTH_CODIGO', { hash: Remoto.hash(codigo), expira: agora + 600e3, tentativas: 0 });
    Remoto.gravar('AUTH_PEDIDOS', pedidos.concat([agora]));
    const nome = String((p && p.nome) || 'um aparelho').slice(0, 40);
    const texto = 'Código para conectar ' + nome + ' ao seu Life: ' + codigo + '\nVale por 10 minutos. Se não foi você, ignore: sem o código ninguém entra.';
    MailApp.sendEmail({ to: Remoto.dono(), subject: 'Life · código ' + codigo, body: texto });
    try { if (typeof Telegram !== 'undefined' && Telegram.token() && Db.cfg('telegramChat', '')) Telegram.enviar(texto); } catch (e) { /* e-mail basta */ }
    return { enviado: true, para: Remoto.mascarar(Remoto.dono()) };
  },
  parear(p) {
    const c = Remoto.ler('AUTH_CODIGO', null);
    if (!c || Date.now() > c.expira) throw new Error('Código vencido. Peça outro.');
    if (c.tentativas >= 5) { Remoto.props().deleteProperty('AUTH_CODIGO'); throw new Error('Tentativas demais. Peça outro código.'); }
    if (Remoto.hash(String(p.codigo || '').replace(/\D/g, '')) !== c.hash) {
      c.tentativas++; Remoto.gravar('AUTH_CODIGO', c);
      throw new Error('Código errado.');
    }
    Remoto.props().deleteProperty('AUTH_CODIGO');
    const token = Remoto.aleatorio(48);
    const id = String(p.aparelho || '').replace(/[^a-z0-9]/gi, '').slice(0, 24) || Remoto.aleatorio(10);
    const lista = Remoto.ler('AUTH_APARELHOS', []).filter(a => a.id !== id);
    lista.push({ id, nome: String(p.nome || 'Aparelho').slice(0, 40), tipo: String(p.tipo || '').slice(0, 20), hash: Remoto.hash(token), criadoEm: new Date().toISOString(), visto: Date.now() });
    Remoto.gravar('AUTH_APARELHOS', lista);
    return { token, aparelho: id, dono: Remoto.mascarar(Remoto.dono()) };
  },

  /** Aparelho dono do token (ou null). Guarda no cache 10 min; revogar limpa. */
  validar(token) {
    if (!token) return null;
    const h = Remoto.hash(token);
    const cache = CacheService.getScriptCache();
    const hit = cache.get('tok:' + h);
    if (hit) return JSON.parse(hit);
    const lista = Remoto.ler('AUTH_APARELHOS', []);
    const a = lista.find(x => x.hash === h);
    if (!a) return null;
    if (Date.now() - (a.visto || 0) > 3600e3) { a.visto = Date.now(); Remoto.gravar('AUTH_APARELHOS', lista); }
    const info = { id: a.id, nome: a.nome, tipo: a.tipo };
    cache.put('tok:' + h, JSON.stringify(info), 600);
    return info;
  },
  aparelhos(atual) {
    return {
      url: ScriptApp.getService().getUrl(),
      atual: atual ? atual.id : '',
      aparelhos: Remoto.ler('AUTH_APARELHOS', []).map(a => ({ id: a.id, nome: a.nome, tipo: a.tipo, criadoEm: a.criadoEm, visto: a.visto ? new Date(a.visto).toISOString() : '' }))
    };
  },
  revogar(id) {
    const lista = Remoto.ler('AUTH_APARELHOS', []);
    const a = lista.find(x => x.id === id);
    if (a) CacheService.getScriptCache().remove('tok:' + a.hash);
    Remoto.gravar('AUTH_APARELHOS', lista.filter(x => x.id !== id));
    return Remoto.aparelhos();
  },

  /** Executa com o lock do script e grava no fim (como api()). */
  comLock(fn) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) throw new Error('Servidor ocupado, tente de novo.');
    try { return fn(); } finally {
      if (Db.sujo()) { Db.flush(); subirVersaoDados_(); }
      lock.releaseLock();
    }
  },

  atender(req) {
    req = req || {};
    const p = req.payload || {};
    switch (req.acao) {
      case 'ping': return { ok: true, data: { life: true, versao: REMOTO_VERSAO } };
      case 'auth.codigo': return { ok: true, data: Remoto.pedirCodigo(p) };
      case 'auth.parear': return { ok: true, data: Remoto.parear(p) };
    }
    const ap = Remoto.validar(req.token);
    if (!ap) return { ok: false, auth: true, erro: 'Aparelho não conectado (ou desconectado). Conecte de novo com o código do e-mail.' };
    switch (req.acao) {
      case 'sync': return { ok: true, data: Remoto.comLock(() => {
        const r = Sync.receber(p.mudancas || []);
        return Object.assign(Sync.enviar({ cursor: p.cursor, epoca: p.epoca, origem: ap.id }), { recebidas: r });
      }) };
      case 'api': {
        if (!p.acao || /^(backup\.importar)$/.test(p.acao) && !p.confirmado) return { ok: false, erro: 'Ação não permitida pelo aparelho.' };
        const leitura = API_LEITURA_PURA[p.acao];
        const r = leitura ? Api.call(p.acao, p.payload || {}) : Remoto.comLock(() => Api.call(p.acao, p.payload || {}));
        if (leitura && Db.sujo()) { Db.flush(); subirVersaoDados_(); }
        return r;
      }
      case 'http': {
        const urls = (p.urls || []).filter(u => /^https:\/\//.test(u)).slice(0, 30);
        return { ok: true, data: Http.getAll(urls) };
      }
      case 'aparelhos': return { ok: true, data: Remoto.aparelhos(ap) };
      case 'aparelhos.revogar': return { ok: true, data: Remoto.revogar(p.id) };
      default: return { ok: false, erro: 'Pedido desconhecido: ' + req.acao };
    }
  }
};

/** Entrada dos aparelhos: POST com JSON no corpo (text/plain, sem pré-voo de CORS). */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = Remoto.atender(req);
  } catch (err) {
    out = { ok: false, erro: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Login do navegador (google.script.run): pedir código e parear, sem token. */
function entrarWeb(acao, payloadJson) {
  try {
    const p = payloadJson ? JSON.parse(payloadJson) : {};
    if (acao !== 'auth.codigo' && acao !== 'auth.parear') throw new Error('Pedido inválido.');
    return JSON.stringify(Remoto.atender({ acao, payload: p }));
  } catch (err) {
    return JSON.stringify({ ok: false, erro: String((err && err.message) || err) });
  }
}
