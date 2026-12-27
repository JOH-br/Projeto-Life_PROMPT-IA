/**
 * 28_Quadro.js — Kanban das tarefas e projetos (puro).
 *
 *  - O quadro é outra vista das mesmas tarefas (LIFE_Itens, módulo "tarefas"): cada uma tem Coluna e Ordem.
 *  - Colunas: A fazer, Fazendo, [as suas], Feito. "Feito" é a marca de concluída: mover para lá conclui,
 *    tirar de lá reabre. Tarefa sem coluna (ou de coluna apagada) fica em "A fazer".
 *  - Projeto agrupa tarefas; o progresso é a parte concluída. Uma meta pode seguir o projeto (Vinculo "projeto:ID").
 */
const COLUNAS_PADRAO = [{ id: 'afazer', nome: 'A fazer' }, { id: 'fazendo', nome: 'Fazendo' }, { id: 'feito', nome: 'Feito', fim: true }];
const CORES_PROJETO = ['#0d9488', '#6366f1', '#f59e0b', '#ec4899', '#3b82f6', '#84cc16', '#ef4444', '#8b5cf6'];

const Quadro = {
  /** A fazer, Fazendo, as colunas próprias (pela ordem) e Feito no fim. */
  colunas(proprias) {
    const p = (proprias || []).slice().sort((a, b) => (U.num(a.Ordem) - U.num(b.Ordem)) || String(a.CriadoEm || '').localeCompare(String(b.CriadoEm || '')))
      .map(c => ({ id: c.ID, nome: c.Nome || 'Coluna', propria: true }));
    return COLUNAS_PADRAO.slice(0, 2).concat(p, COLUNAS_PADRAO.slice(2)).map(c => Object.assign({}, c));
  },
  /** Em que coluna a tarefa aparece. */
  colunaDe(item, ids) {
    if (item.Feito) return 'feito';
    const c = item.Coluna;
    return c && c !== 'feito' && (!ids || ids[c]) ? c : 'afazer';
  },
  progresso(itens) {
    const total = itens.length, feitos = itens.filter(i => i.Feito).length;
    return { total, feitos, pct: total ? Math.round(feitos / total * 100) : 0 };
  },
  /** Ordem dentro da coluna: a escolhida (arrastando); sem ordem, prioridade alta e data mais perto primeiro. */
  ordenar(cards) {
    const pri = { alta: 0, media: 1, '': 1, baixa: 2 };
    return cards.slice().sort((a, b) => {
      const oa = U.num(a.Ordem), ob = U.num(b.Ordem);
      if (oa && ob && oa !== ob) return oa - ob;
      if (!!oa !== !!ob) return oa ? -1 : 1;
      const pa = pri[a.Prioridade] === undefined ? 1 : pri[a.Prioridade], pb = pri[b.Prioridade] === undefined ? 1 : pri[b.Prioridade];
      if (pa !== pb) return pa - pb;
      return (a.Data || '9') < (b.Data || '9') ? -1 : (a.Data || '9') > (b.Data || '9') ? 1 : String(a.CriadoEm || '').localeCompare(String(b.CriadoEm || ''));
    });
  },
  /**
   * O quadro pronto para a tela. Subtarefas não viram cartão: contam no cartão da tarefa-mãe.
   * projeto: só as tarefas dele ('' = todas; 'sem' = sem projeto).
   */
  montar(itens, proprias, projetos, projeto, hoje) {
    const tar = (itens || []).filter(i => i.Modulo === 'tarefas');
    const ids = {}; tar.forEach(i => { ids[i.ID] = i; });
    const raiz = tar.filter(i => !(i.Pai && ids[i.Pai]));
    const cols = Quadro.colunas(proprias), colIds = {}; cols.forEach(c => { colIds[c.id] = 1; });
    const subs = {}; tar.forEach(i => { if (i.Pai && ids[i.Pai]) (subs[i.Pai] = subs[i.Pai] || []).push(i); });
    const ps = (projetos || []).slice().sort((a, b) => U.num(a.Ordem) - U.num(b.Ordem) || String(a.Nome).localeCompare(String(b.Nome)));
    const porProj = {}; ps.forEach(p => { porProj[p.ID] = p; });
    const visiveis = raiz.filter(i => !projeto || (projeto === 'sem' ? !porProj[i.ProjetoID] : i.ProjetoID === projeto));
    cols.forEach(c => {
      c.cards = Quadro.ordenar(visiveis.filter(i => Quadro.colunaDe(i, colIds) === c.id)).map(i => {
        const s = subs[i.ID] || [], p = porProj[i.ProjetoID];
        return { id: i.ID, titulo: i.Titulo, detalhe: i.Detalhe || '', data: i.Data || '', prioridade: i.Prioridade || '', repetir: i.Repetir || '', feito: !!i.Feito,
          atrasada: !i.Feito && !!i.Data && !!hoje && i.Data < hoje, subs: { total: s.length, feitos: s.filter(x => x.Feito).length },
          projeto: p ? { id: p.ID, nome: p.Nome, cor: p.Cor || CORES_PROJETO[0] } : null };
      });
    });
    const projs = ps.map(p => Object.assign({ id: p.ID, nome: p.Nome, cor: p.Cor || CORES_PROJETO[0], metaId: p.MetaID || '', status: p.Status || 'ativo' },
      Quadro.progresso(raiz.filter(i => i.ProjetoID === p.ID))));
    return { colunas: cols, projetos: projs, total: raiz.length };
  },
  /**
   * Arrastou a tarefa id para a coluna "para", na posição "indice" (0 = topo).
   * Devolve as mudanças { ID, Coluna?, Ordem, Feito? } — só o que mudou.
   */
  mover(itens, proprias, id, para, indice, antes) {
    const tar = (itens || []).filter(i => i.Modulo === 'tarefas');
    const it = tar.find(i => i.ID === id);
    if (!it) throw new Error('Tarefa não encontrada.');
    const cols = Quadro.colunas(proprias), colIds = {}; cols.forEach(c => { colIds[c.id] = 1; });
    if (!colIds[para]) throw new Error('Coluna não encontrada.');
    const ids = {}; tar.forEach(i => { ids[i.ID] = 1; });
    const raiz = tar.filter(i => !(i.Pai && ids[i.Pai]));
    const destino = Quadro.ordenar(raiz.filter(i => i.ID !== id && Quadro.colunaDe(i, colIds) === para));
    let pos = Math.max(0, Math.min(destino.length, Math.round(U.num(indice))));
    // "antes" = ID do cartão que fica logo depois ('' = fim): vale também com o quadro filtrado por projeto
    if (antes !== undefined && antes !== null) { const k = destino.findIndex(i => i.ID === antes); pos = k >= 0 ? k : destino.length; }
    destino.splice(pos, 0, it);
    const mud = [];
    destino.forEach((i, k) => {
      const o = { ID: i.ID, Ordem: k + 1 };
      if (i.ID === id) {
        o.Coluna = para;
        if (!!i.Feito !== (para === 'feito')) o.Feito = para === 'feito';
      }
      if (i.ID !== id && U.num(i.Ordem) === k + 1) return;
      mud.push(o);
    });
    return mud;
  }
};
