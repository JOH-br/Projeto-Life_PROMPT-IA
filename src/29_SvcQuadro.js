/**
 * 29_SvcQuadro.js — casos de uso do Kanban: quadro, mover cartão, colunas próprias e projetos.
 */
Object.assign(Svc, {
  quadro(p) {
    return Quadro.montar(Db.all('LIFE_Itens'), Db.all('QUADRO_Colunas'), Db.all('PROJETOS'), (p && p.projeto) || '', Db.today());
  },
  /** Arrastou o cartão. Tarefa que se repete, ao ir para "Feito", pula para a próxima data e volta para "A fazer". */
  quadroMover(p) {
    const itens = Db.all('LIFE_Itens'), it = itens.find(i => i.ID === p.ID);
    if (!it) throw new Error('Tarefa não encontrada.');
    if (p.Coluna === 'feito' && !it.Feito && it.Repetir) {
      Svc.alternarItem({ ID: it.ID });
      Db.update('LIFE_Itens', it.ID, { Coluna: 'afazer' });
      return Object.assign(Svc.quadro(p), { repetiu: true });
    }
    Quadro.mover(itens, Db.all('QUADRO_Colunas'), p.ID, p.Coluna, p.Indice, p.Antes).forEach(m => {
      // concluir pelo quadro conclui as subtarefas, como na lista
      if (m.Feito === true) Db.all('LIFE_Itens').filter(i => i.Pai === m.ID && !i.Feito).forEach(i => Db.update('LIFE_Itens', i.ID, { Feito: true }));
      const { ID, ...campos } = m;
      Db.update('LIFE_Itens', ID, campos);
    });
    return Svc.quadro(p);
  },
  salvarColuna(p) {
    const nome = String(p.Nome || '').trim();
    if (!nome) throw new Error('Dê um nome para a coluna.');
    if (p.ID) return Db.update('QUADRO_Colunas', p.ID, { Nome: nome });
    return Db.insert('QUADRO_Colunas', { Nome: nome, Ordem: Db.all('QUADRO_Colunas').length + 1 });
  },
  /** Apagar a coluna devolve os cartões dela para "A fazer". */
  excluirColuna(p) {
    Db.all('LIFE_Itens').filter(i => i.Coluna === p.ID).forEach(i => Db.update('LIFE_Itens', i.ID, { Coluna: 'afazer' }));
    return Db.remove('QUADRO_Colunas', p.ID);
  },
  projetos() { return Svc.quadro({}).projetos; },
  salvarProjeto(p) {
    const nome = String(p.Nome || '').trim();
    if (!nome) throw new Error('Dê um nome para o projeto.');
    const reg = { Nome: nome, Cor: /^#[0-9a-f]{6}$/i.test(String(p.Cor || '')) ? p.Cor : '', Obs: p.Obs || '' };
    let proj;
    if (p.ID) { if (!reg.Cor) delete reg.Cor; proj = Db.update('PROJETOS', p.ID, reg); }
    else {
      const n = Db.all('PROJETOS').length;
      proj = Db.insert('PROJETOS', Object.assign({ Status: 'ativo', Ordem: n + 1, MetaID: '' }, reg, { Cor: reg.Cor || CORES_PROJETO[n % CORES_PROJETO.length] }));
    }
    // meta que acompanha o projeto: % concluído
    if (p.CriarMeta && !proj.MetaID) {
      const m = Svc.salvarMeta({ Titulo: 'Projeto: ' + nome, Tipo: 'pessoal', Alvo: 100, Inicial: 0, Unidade: '%', Prazo: p.Prazo || '', Vinculo: 'projeto:' + proj.ID, Obs: 'Acompanha o projeto no quadro' });
      proj = Db.update('PROJETOS', proj.ID, { MetaID: m.ID });
    }
    return proj;
  },
  /** Apagar o projeto deixa as tarefas sem projeto; a meta dele volta a ser atualizada à mão. */
  excluirProjeto(p) {
    Db.all('LIFE_Itens').filter(i => i.ProjetoID === p.ID).forEach(i => Db.update('LIFE_Itens', i.ID, { ProjetoID: '' }));
    Db.all('METAS').filter(m => m.Vinculo === 'projeto:' + p.ID).forEach(m => Db.update('METAS', m.ID, { Vinculo: 'manual' }));
    return Db.remove('PROJETOS', p.ID);
  }
});
