/**
 * 27_Sync.js — sincronização entre o servidor (Apps Script + planilha) e os aparelhos (app no PC e no celular).
 *
 * Modelo (local-first):
 *  - Cada aparelho tem o banco inteiro e funciona sem internet. Cada edição carimba a linha (SyncEm).
 *  - Ao sincronizar, o aparelho manda as linhas que mudou e recebe o que mudou no servidor desde o último cursor.
 *  - Conflito: a edição mais recente vence, linha a linha (SyncEm compara como texto: data UTC + contador + origem).
 *  - Exclusão vira uma "lápide" (SYNC_Excluidos) para não ressuscitar em outro aparelho.
 *  - O cursor é o relógio do servidor; cada pedido volta alguns minutos (margem) porque uma execução longa
 *    do Apps Script pode gravar com um horário anterior ao fim de outra. Reaplicar a mesma linha não muda nada.
 *  - Restaurar um backup no servidor troca a "época": os aparelhos baixam tudo de novo.
 *
 * Usa só a interface do Db: all, gravarSync, excluirSync, tabelasDesde, epoca.
 */
const SYNC_FORA = { AI_Log: 1, SYNC_Excluidos: 1 };   // não vão para os aparelhos
const SYNC_MARGEM_MS = 8 * 60 * 1000;
const SYNC_LAPIDE_DIAS = 60;                          // lápides mais velhas somem; aparelho parado há mais tempo baixa tudo

const Sync = {
  tabelas() { return Object.keys(SCHEMA_COLS).filter(t => !SYNC_FORA[t]); },

  indice(linhas) { const o = {}; linhas.forEach(r => { o[r.ID] = r; }); return o; },

  /**
   * Servidor: aplica as mudanças de um aparelho.
   * mudancas: [{ t, id, em, row } | { t, id, em, del: true }]
   */
  receber(mudancas) {
    let aplicadas = 0, ignoradas = 0;
    const tabs = {};
    let lapides = null;
    const lapide = (t, id) => {
      if (!lapides) lapides = Sync.indice(Db.all('SYNC_Excluidos').map(x => Object.assign({}, x, { ID: x.Tabela + '|' + x.Linha })));
      return lapides[t + '|' + id];
    };
    (mudancas || []).forEach(m => {
      if (!m || !SCHEMA_COLS[m.t] || SYNC_FORA[m.t] || !m.id || !m.em) { ignoradas++; return; }
      const linhas = tabs[m.t] || (tabs[m.t] = Sync.indice(Db.all(m.t)));
      const atual = linhas[m.id];
      if (atual && String(atual.SyncEm || '') >= m.em) { ignoradas++; return; }
      const lap = !atual && lapide(m.t, m.id);
      if (lap && String(lap.SyncEm || '') >= m.em) { ignoradas++; return; }   // apagada depois em outro lugar
      if (m.del) {
        if (atual) { Db.excluirSync(m.t, m.id, m.em); delete linhas[m.id]; aplicadas++; } else ignoradas++;
        return;
      }
      const row = Object.assign({}, m.row || {}, { ID: m.id, SyncEm: m.em });
      Db.gravarSync(m.t, row, !!atual);
      linhas[m.id] = row;
      aplicadas++;
    });
    return { aplicadas, ignoradas };
  },

  /**
   * Servidor: o que mudou desde o cursor do aparelho.
   * p: { cursor, epoca, origem } → { cursor, epoca, completo, linhas: {tabela: [...]}, excluidos: [{t, id, em}], n }
   */
  enviar(p, agora) {
    p = p || {};
    agora = agora || Date.now();
    const ep = Db.epoca();
    const cursor = U.num(p.cursor);
    const completo = !cursor || String(p.epoca || '') !== String(ep) || agora - cursor > SYNC_LAPIDE_DIAS * 864e5;
    const desde = completo ? 0 : cursor - SYNC_MARGEM_MS;
    const mudaram = completo ? null : Db.tabelasDesde(desde);
    const tabs = completo ? Sync.tabelas() : mudaram.filter(t => SCHEMA_COLS[t] && !SYNC_FORA[t]);
    const suaEdicao = r => !completo && p.origem && String(r.SyncEm || '').slice(-(p.origem.length + 1)) === '#' + p.origem;
    const linhas = {};
    let n = 0;
    tabs.forEach(t => {
      const rs = Db.all(t).filter(r => (completo || U.num(r.SyncSeq) >= desde) && !suaEdicao(r));
      if (rs.length) { linhas[t] = rs; n += rs.length; }
    });
    const excluidos = completo || mudaram.indexOf('SYNC_Excluidos') < 0 ? []
      : Db.all('SYNC_Excluidos').filter(x => U.num(x.SyncSeq) >= desde).map(x => ({ t: x.Tabela, id: x.Linha, em: x.SyncEm }));
    return { cursor: agora, epoca: ep, completo, linhas, excluidos, n: n + excluidos.length };
  },

  /** Servidor: apaga lápides velhas (rotina diária). */
  limparLapides(agora) {
    const limite = (agora || Date.now()) - SYNC_LAPIDE_DIAS * 864e5;
    return Db.removeWhere('SYNC_Excluidos', x => U.num(x.SyncSeq) && U.num(x.SyncSeq) < limite);
  },

  /**
   * Aparelho: monta o pacote com as linhas pendentes.
   * pendentes: [{ t, id, del?, em? }] (a edição mais recente de cada linha).
   */
  pacote(pendentes) {
    const tabs = {};
    return (pendentes || []).filter(x => SCHEMA_COLS[x.t] && !SYNC_FORA[x.t]).map(x => {
      const linhas = tabs[x.t] || (tabs[x.t] = Sync.indice(Db.all(x.t)));
      const row = linhas[x.id];
      if (!row || x.del) return { t: x.t, id: x.id, em: x.em || (row && row.SyncEm) || U.carimbo('del'), del: true };
      const limpa = Object.assign({}, row);
      delete limpa.SyncSeq;
      return { t: x.t, id: x.id, em: row.SyncEm || U.carimbo('pacote'), row: limpa };
    });
  },

  /**
   * Aparelho: aplica a resposta do servidor (a mais recente vence; o que ainda não foi enviado é protegido no "completo").
   * pendentes: Set de 'tabela|id' ainda não enviados. Devolve quantas linhas mudaram.
   */
  aplicar(resp, pendentes) {
    if (!resp) return 0;
    const pend = (t, id) => !!(pendentes && pendentes.has(t + '|' + id));
    let n = 0;
    const tabs = resp.completo ? Sync.tabelas() : Object.keys(resp.linhas || {});
    tabs.forEach(t => {
      if (!SCHEMA_COLS[t] || SYNC_FORA[t]) return;
      const locais = Sync.indice(Db.all(t));
      const vistos = {};
      ((resp.linhas || {})[t] || []).forEach(r => {
        vistos[r.ID] = 1;
        const l = locais[r.ID];
        if (l && String(l.SyncEm || '') >= String(r.SyncEm || '') && !(resp.completo && !l.SyncEm && !r.SyncEm)) return;
        Db.gravarSync(t, r, !!l);
        n++;
      });
      if (resp.completo) Object.keys(locais).forEach(id => { if (!vistos[id] && !pend(t, id)) { Db.excluirSync(t, id); n++; } });
    });
    (resp.excluidos || []).forEach(x => {
      if (!SCHEMA_COLS[x.t]) return;
      const l = Db.all(x.t).find(r => r.ID === x.id);
      if (l && String(l.SyncEm || '') <= String(x.em || '')) { Db.excluirSync(x.t, x.id, x.em); n++; }
    });
    return n;
  }
};
