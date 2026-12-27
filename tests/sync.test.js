/**
 * Sincronização servidor ↔ aparelhos (27_Sync.js) e a porta dos aparelhos com login por código (95_Remoto.js).
 * Um "servidor" e dois "aparelhos", cada um com o seu banco em memória, editando sem internet e sincronizando.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const crypto = require('crypto');
const { load } = require('../dev/load');

const HOJE = '2027-03-01';
const api = (L, acao, p) => { const r = L.Api.call(acao, p); if (!r.ok) throw new Error(acao + ': ' + r.erro); return r.data; };
const clone = o => JSON.parse(JSON.stringify(o));

function servidor(extra) { return load(Object.assign({ today: HOJE, papel: 'servidor' }, extra || {})); }
function aparelho(origem) {
  const pend = new Map();
  const L = load({
    today: HOJE, origem, prefixo: origem + '-',
    aoMudar: (op, t, x, sync, em) => {
      if (sync) return;
      if (op === 'put') x.forEach(r => pend.set(t + '|' + r.ID, { t, id: r.ID }));
      else x.forEach(id => pend.set(t + '|' + id, { t, id, del: true, em }));
    }
  });
  return { L, origem, pend, cursor: 0, epoca: '' };
}
/** Um ciclo: manda o pendente, recebe o que mudou (como o app faz pela internet, com JSON no meio). */
function sincronizar(ap, srv) {
  const mudancas = ap.L.Sync.pacote([...ap.pend.values()]);
  ap.pend.clear();
  const req = clone({ mudancas, cursor: ap.cursor, epoca: ap.epoca, origem: ap.origem });
  const recebidas = srv.Sync.receber(req.mudancas);
  const resp = clone(srv.Sync.enviar(req));
  const n = ap.L.Sync.aplicar(resp, new Set(ap.pend.keys()));
  ap.cursor = resp.cursor; ap.epoca = resp.epoca;
  return { recebidas, resp, n };
}
const espera = ms => { const fim = Date.now() + ms; while (Date.now() < fim) { /* */ } };
const linha = (L, t, id) => L.Db.all(t).find(r => r.ID === id);

test('dois aparelhos: criar, editar ao mesmo tempo (a mais recente vence) e apagar', () => {
  const srv = servidor();
  const pc = aparelho('pc'), cel = aparelho('cel');
  const conta = api(pc.L, 'contas.salvar', { Descricao: 'Luz', Valor: 100, Vencimento: '2027-03-10', Categoria: 'Contas da casa' });
  api(pc.L, 'habitos.salvar', { Nome: 'Ler', MetaSemana: 5 });
  assert.match(conta.ID, /^pc-/, 'ID com o prefixo do aparelho');
  assert.match(conta.SyncEm, /#pc$/);
  assert.equal(sincronizar(pc, srv).recebidas.aplicadas, 2);
  const r = sincronizar(cel, srv);
  assert.ok(r.resp.completo, 'primeira vez baixa tudo');
  assert.equal(linha(cel.L, 'FIN_Contas', conta.ID).Valor, 100);
  assert.equal(cel.L.Db.all('HAB_Habitos').length, 1);

  // os dois editam a mesma conta sem internet: a do celular é depois
  pc.L.Db.update('FIN_Contas', conta.ID, { Valor: 110 });
  espera(3);   // relógio de parede: aparelhos diferentes não editam no mesmo milissegundo
  cel.L.Db.update('FIN_Contas', conta.ID, { Valor: 120 });
  sincronizar(pc, srv); sincronizar(cel, srv); sincronizar(pc, srv);
  assert.equal(linha(srv, 'FIN_Contas', conta.ID).Valor, 120);
  assert.equal(linha(pc.L, 'FIN_Contas', conta.ID).Valor, 120);
  assert.equal(linha(cel.L, 'FIN_Contas', conta.ID).Valor, 120);

  // edição antiga que chega depois da exclusão não ressuscita a linha
  cel.L.Db.update('FIN_Contas', conta.ID, { Obs: 'editado antes de apagar' });
  const velha = cel.L.Sync.pacote([...cel.pend.values()]);
  cel.pend.clear();
  pc.L.Db.remove('FIN_Contas', conta.ID);
  sincronizar(pc, srv);
  assert.equal(linha(srv, 'FIN_Contas', conta.ID), undefined);
  assert.equal(srv.Db.all('SYNC_Excluidos').length, 1, 'lápide');
  assert.equal(srv.Sync.receber(clone(velha)).ignoradas, 1);
  assert.equal(linha(srv, 'FIN_Contas', conta.ID), undefined);
  sincronizar(cel, srv);
  assert.equal(linha(cel.L, 'FIN_Contas', conta.ID), undefined, 'a exclusão chega no outro aparelho');
});

test('pedido incremental: só o que mudou, sem eco do próprio aparelho, e nada de AI_Log', () => {
  const srv = servidor();
  const pc = aparelho('pc'), cel = aparelho('cel');
  sincronizar(pc, srv); sincronizar(cel, srv);
  api(pc.L, 'notas.salvar', { Titulo: 'Nota do PC', Texto: 'x' });
  pc.L.Db.insert('AI_Log', { DataHora: 'x', Pergunta: 'p', Resposta: 'r' });
  const r = sincronizar(pc, srv);
  assert.equal(r.resp.completo, false);
  assert.equal(r.resp.n, 0, 'o PC não recebe de volta a própria nota');
  assert.equal(srv.Db.all('AI_Log').length, 0, 'AI_Log fica no aparelho');
  const r2 = sincronizar(cel, srv);
  assert.deepEqual(Object.keys(r2.resp.linhas), ['NOTAS']);
  assert.equal(cel.L.Db.all('NOTAS')[0].Titulo, 'Nota do PC');
  // margem: reenviar o mesmo pedido não muda nada
  assert.equal(cel.L.Sync.aplicar(clone(srv.Sync.enviar({ cursor: cel.cursor, epoca: cel.epoca, origem: 'cel' }))), 0);
});

test('linhas geradas sozinhas (contas fixas, previsão de salário) não duplicam entre servidor e aparelho', () => {
  const srv = servidor();
  const cel = aparelho('cel');
  api(srv, 'recorrencias.salvar', { Descricao: 'Internet', Valor: 99.9, Dia: 15, Categoria: 'Contas da casa' });
  sincronizar(cel, srv);
  // os dois geram as contas do mês sem conversar
  srv.Svc.gerarRecorrencias();
  cel.L.Svc.gerarRecorrencias();
  const nSrv = srv.Db.all('FIN_Contas').length;
  assert.ok(nSrv >= 1);
  sincronizar(cel, srv); sincronizar(cel, srv);
  assert.equal(srv.Db.all('FIN_Contas').length, nSrv, 'mesmos IDs: sem duplicar no servidor');
  assert.equal(cel.L.Db.all('FIN_Contas').length, nSrv);
  assert.ok(srv.Db.all('FIN_Contas').every(c => c.ID.indexOf('r:') === 0));
});

test('restaurar backup no servidor troca a época: o aparelho baixa tudo e guarda o que não enviou', () => {
  const srv = servidor();
  const pc = aparelho('pc');
  api(pc.L, 'notas.salvar', { Titulo: 'A', Texto: '' });
  api(pc.L, 'notas.salvar', { Titulo: 'B', Texto: '' });
  sincronizar(pc, srv);
  const ep = srv.Db.epoca();
  srv.Db.clear('NOTAS');
  srv.Db.insert('NOTAS', { Titulo: 'Do backup', Texto: '' });
  assert.notEqual(srv.Db.epoca(), ep);
  const local = api(pc.L, 'notas.salvar', { Titulo: 'Nova no PC', Texto: '' });
  // simula a nota nova ainda não enviada quando a resposta chega
  const resp = clone(srv.Sync.enviar({ cursor: pc.cursor, epoca: pc.epoca, origem: 'pc' }));
  assert.ok(resp.completo);
  pc.L.Sync.aplicar(resp, new Set(['NOTAS|' + local.ID]));
  assert.deepEqual(clone(pc.L.Db.all('NOTAS').map(n => n.Titulo).sort()), ['Do backup', 'Nova no PC']);
});

test('aparelho novo recebe tudo; lápides velhas somem; aparelho parado há muito baixa tudo', () => {
  let agora = Date.UTC(2027, 2, 1);
  const srv = servidor({ relogio: () => agora });
  const pc = aparelho('pc');
  api(pc.L, 'notas.salvar', { Titulo: 'X', Texto: '' });
  api(pc.L, 'metas.salvar', { Titulo: 'Reserva', Tipo: 'financeira', Alvo: 1000 });
  sincronizar(pc, srv);
  pc.L.Db.removeWhere('NOTAS', () => true);
  sincronizar(pc, srv);
  assert.equal(srv.Db.all('SYNC_Excluidos').length, 1);
  agora += 61 * 864e5;
  assert.equal(srv.Sync.limparLapides(agora), 1);
  const velho = srv.Sync.enviar({ cursor: Date.UTC(2026, 11, 1), epoca: srv.Db.epoca() }, agora);
  assert.ok(velho.completo, 'parado há mais de 60 dias');
  const novo = aparelho('tab');
  sincronizar(novo, srv);
  assert.equal(novo.L.Db.all('METAS').length, 1);
  assert.equal(novo.L.Db.all('NOTAS').length, 0);
});

// ── porta dos aparelhos (Apps Script simulado) ──
function gas() {
  const props = {}, cache = {}, mails = [];
  return {
    mails, props,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); },
      setProperties: o => Object.assign(props, o), deleteProperty: k => { delete props[k]; }, getProperties: () => Object.assign({}, props)
    }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    MailApp: { sendEmail: m => mails.push(m) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'dono.exemplo@exemplo.com' }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/EXEMPLO/exec' }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash(alg).update(String(s), 'utf8').digest()),
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'),
      getUuid: () => crypto.randomUUID()
    }
  };
}
function servidorGas() {
  const g = gas();
  const prelude = path.join(require('os').tmpdir(), 'life-gas-mocks.js');
  require('fs').writeFileSync(prelude, Object.keys(g).filter(k => /^[A-Z]/.test(k)).map(k => 'var ' + k + ' = __opts.gas.' + k + ';').join('\n') + '\nvar subirVersaoDados_ = () => {};');
  const L = load({ today: HOJE, papel: 'servidor', gas: g, extra: [prelude, path.join(__dirname, '../src/90_WebApp.js'), path.join(__dirname, '../src/95_Remoto.js')] });
  // como o doPost: erro vira { ok: false, erro }
  const atender = req => clone(L.run('(function () { try { return Remoto.atender(' + JSON.stringify(req) + '); } catch (e) { return { ok: false, erro: e.message }; } })()'));
  return { L, g, atender };
}
const codigoDo = mail => (mail.body.match(/\b(\d{6})\b/) || [])[1];

test('login por código: e-mail para o dono, tentativas, token, revogar e limites', () => {
  const { L, g, atender } = servidorGas();
  assert.deepEqual(atender({ acao: 'ping' }).data, { life: true, versao: 1 });
  assert.equal(atender({ acao: 'sync', payload: {} }).auth, true, 'sem token não entra');
  const c = atender({ acao: 'auth.codigo', payload: { nome: 'Celular' } });
  assert.equal(c.data.para, 'do***@exemplo.com');
  assert.equal(g.mails.length, 1);
  assert.equal(g.mails[0].to, 'dono.exemplo@exemplo.com');
  const cod = codigoDo(g.mails[0]);
  assert.ok(cod && cod.length === 6);
  assert.ok(!JSON.stringify(g.props).includes(cod), 'o código não fica guardado em texto');
  assert.match(atender({ acao: 'auth.parear', payload: { codigo: '000000' } }).erro, /errado/);
  const ok = atender({ acao: 'auth.parear', payload: { codigo: cod, nome: 'Celular', aparelho: 'cel1', tipo: 'android' } });
  assert.ok(ok.ok, ok.erro);
  const token = ok.data.token;
  assert.equal(token.length, 48);
  assert.ok(!JSON.stringify(g.props).includes(token), 'só o hash do token fica no servidor');
  assert.match(atender({ acao: 'auth.parear', payload: { codigo: cod } }).erro, /vencido/, 'código vale uma vez');

  // sincroniza com o token
  const nota = { t: 'NOTAS', id: 'cel1-n1', em: '2027-03-01T10:00:00.000Z#001#cel1', row: { ID: 'cel1-n1', Titulo: 'Do celular', Texto: '' } };
  const s = atender({ acao: 'sync', token, payload: { mudancas: [nota], cursor: 0 } });
  assert.ok(s.ok, s.erro);
  assert.equal(s.data.recebidas.aplicadas, 1);
  assert.ok(s.data.completo);
  assert.equal(L.Db.all('NOTAS')[0].Titulo, 'Do celular');
  // ação do app pelo servidor (ex.: o que precisa de internet ou da IA)
  const r = atender({ acao: 'api', token, payload: { acao: 'notas.listar', payload: {} } });
  assert.ok(r.ok && r.data.length === 1);
  assert.equal(atender({ acao: 'http', token, payload: { urls: ['http://inseguro', 'file:///x'] } }).data.length, 0);
  const lista = atender({ acao: 'aparelhos', token }).data;
  assert.equal(lista.aparelhos[0].nome, 'Celular');
  assert.ok(!('hash' in lista.aparelhos[0]));
  // revogar derruba o token na hora (mesmo com cache)
  atender({ acao: 'aparelhos.revogar', token, payload: { id: 'cel1' } });
  assert.equal(atender({ acao: 'sync', token, payload: {} }).auth, true);

  // 5 tentativas erradas invalidam o código; 5 pedidos por hora
  atender({ acao: 'auth.codigo', payload: {} });
  for (let i = 0; i < 5; i++) atender({ acao: 'auth.parear', payload: { codigo: '111111' } });
  assert.match(atender({ acao: 'auth.parear', payload: { codigo: codigoDo(g.mails[g.mails.length - 1]) } }).erro, /Tentativas demais/);
  for (let i = 0; i < 3; i++) atender({ acao: 'auth.codigo', payload: {} });
  assert.match(atender({ acao: 'auth.codigo', payload: {} }).erro || '', /Muitos códigos/);
});

test('web app público: manutenção (setup, apagar tudo) só o dono, pelo editor', () => {
  const vm = require('vm'), fs = require('fs');
  let tocou = 0;
  const ctx = vm.createContext({
    Session: { getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => 'dono.exemplo@exemplo.com' }) },
    PropertiesService: { getScriptProperties: () => { tocou++; return { getProperty: () => null }; } },
    SpreadsheetApp: { openById: () => { tocou++; throw new Error('não devia abrir'); } }, SCHEMA_COLS: {}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/92_Setup.js'), 'utf8'), ctx);
  assert.throws(() => ctx.resetarDadosLife(), /Só o dono/, 'visitante anônimo');
  assert.throws(() => ctx.setupLife(), /Só o dono/);
  ctx.Session.getActiveUser = () => ({ getEmail: () => 'dono.exemplo@exemplo.com' }); ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'x' });
  assert.throws(() => ctx.resetarDadosLife(), /Só o dono/, 'outra conta');
  ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'dono.exemplo@exemplo.com' });
  assert.equal(tocou, 0, 'nada da planilha foi tocado');
  ctx.Session.getActiveUser = () => ({ getEmail: () => 'dono.exemplo@exemplo.com' });
  assert.throws(() => ctx.resetarDadosLife(), /não devia abrir|null/, 'o dono passa da trava');
});

const WEB_COM_LOGIN = /function api\(acao, payloadJson, token\)/.test(require('fs').readFileSync(path.join(__dirname, '../src/90_WebApp.js'), 'utf8'));
test('navegador: api() exige token e lista os aparelhos', { skip: !WEB_COM_LOGIN && 'o login do navegador entra junto com o web app público' }, () => {
  const { L, g, atender } = servidorGas();
  const semToken = JSON.parse(L.run("api('notas.listar', '{}', '')"));
  assert.equal(semToken.auth, true);
  atender({ acao: 'auth.codigo', payload: { nome: 'Navegador' } });
  const tk = atender({ acao: 'auth.parear', payload: { codigo: codigoDo(g.mails[0]), nome: 'Navegador', aparelho: 'web1', tipo: 'web' } }).data.token;
  L.run('var CacheService = { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {}, getAll: () => ({}), putAll: () => {} }) }; var LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };');
  const r = JSON.parse(L.run("api('notas.listar', '{}', " + JSON.stringify(tk) + ')'));
  assert.ok(r.ok, r.erro);
  const ap = JSON.parse(L.run("api('aparelhos', '{}', " + JSON.stringify(tk) + ')'));
  assert.equal(ap.data.url, 'https://script.google.com/macros/s/EXEMPLO/exec');
  assert.equal(ap.data.atual, 'web1');
});
