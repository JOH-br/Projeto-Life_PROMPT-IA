/**
 * Kanban das tarefas e projetos. Valores fictícios. Hoje fixo: 01/03/2027.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const HOJE = '2027-03-01';
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return JSON.parse(JSON.stringify(r.data));   // sai do contexto do vm (deepEqual compara protótipos)
};
const nomes = (q, col) => q.colunas.find(c => c.id === col).cards.map(c => c.titulo);
const tarefa = (L, Titulo, extra) => api(L, 'itens.salvar', Object.assign({ Modulo: 'tarefas', Titulo }, extra || {}));

test('quadro: colunas, ordem por prioridade, arrastar entre colunas e dentro da coluna', () => {
  const L = load({ today: HOJE });
  const a = tarefa(L, 'Lavar o carro', { Prioridade: 'baixa' });
  const b = tarefa(L, 'Pagar boleto', { Prioridade: 'alta', Data: '2027-02-27' });
  const c = tarefa(L, 'Ligar para o banco');
  tarefa(L, 'Subtarefa do boleto', { Pai: b.ID });
  let q = api(L, 'quadro', {});
  assert.deepEqual(q.colunas.map(x => x.id), ['afazer', 'fazendo', 'feito']);
  assert.deepEqual(nomes(q, 'afazer'), ['Pagar boleto', 'Ligar para o banco', 'Lavar o carro'], 'sem ordem: prioridade primeiro; subtarefa não vira cartão');
  const card = q.colunas[0].cards[0];
  assert.deepEqual([card.atrasada, card.subs.total], [true, 1]);

  // arrastar "Lavar o carro" para Fazendo e "Ligar" para cima dele
  q = api(L, 'quadro.mover', { ID: a.ID, Coluna: 'fazendo', Indice: 0 });
  q = api(L, 'quadro.mover', { ID: c.ID, Coluna: 'fazendo', Indice: 0 });
  assert.deepEqual(nomes(q, 'fazendo'), ['Ligar para o banco', 'Lavar o carro']);
  assert.deepEqual(nomes(q, 'afazer'), ['Pagar boleto']);
  // reordenar dentro da coluna
  q = api(L, 'quadro.mover', { ID: c.ID, Coluna: 'fazendo', Indice: 1 });
  assert.deepEqual(nomes(q, 'fazendo'), ['Lavar o carro', 'Ligar para o banco']);
  // soltar "antes de" um cartão (como a tela faz) e no fim ('')
  q = api(L, 'quadro.mover', { ID: c.ID, Coluna: 'fazendo', Antes: a.ID });
  assert.deepEqual(nomes(q, 'fazendo'), ['Ligar para o banco', 'Lavar o carro']);
  q = api(L, 'quadro.mover', { ID: c.ID, Coluna: 'fazendo', Antes: '' });
  assert.deepEqual(nomes(q, 'fazendo'), ['Lavar o carro', 'Ligar para o banco']);

  // Feito conclui (e conclui as subtarefas); tirar de lá reabre
  q = api(L, 'quadro.mover', { ID: b.ID, Coluna: 'feito', Indice: 0 });
  let itens = api(L, 'itens.listar', { modulo: 'tarefas' });
  assert.ok(itens.find(i => i.ID === b.ID).Feito);
  assert.ok(itens.find(i => i.Titulo === 'Subtarefa do boleto').Feito, 'subtarefa concluída junto');
  q = api(L, 'quadro.mover', { ID: b.ID, Coluna: 'afazer', Indice: 0 });
  assert.equal(api(L, 'itens.listar', { modulo: 'tarefas' }).find(i => i.ID === b.ID).Feito, false);
  // marcar na lista também leva para Feito no quadro
  api(L, 'itens.alternar', { ID: a.ID });
  assert.deepEqual(nomes(api(L, 'quadro', {}), 'feito'), ['Lavar o carro']);
  api(L, 'itens.alternar', { ID: a.ID });
  assert.ok(nomes(api(L, 'quadro', {}), 'fazendo').includes('Lavar o carro'), 'desmarcada volta para a coluna onde estava');
});

test('quadro: tarefa que se repete pula a data; colunas próprias; projeto com meta', () => {
  const L = load({ today: HOJE });
  const r = tarefa(L, 'Regar as plantas', { Data: '2027-03-01', Repetir: 'semanal' });
  let q = api(L, 'quadro.mover', { ID: r.ID, Coluna: 'feito', Indice: 0 });
  assert.equal(q.repetiu, true);
  const it = api(L, 'itens.listar', { modulo: 'tarefas' }).find(i => i.ID === r.ID);
  assert.deepEqual([it.Feito, it.Data], [false, '2027-03-08']);
  assert.deepEqual(nomes(q, 'afazer'), ['Regar as plantas']);

  // coluna própria entra antes de Feito; apagar devolve os cartões
  const col = api(L, 'quadro.coluna.salvar', { Nome: 'Esperando' });
  q = api(L, 'quadro.mover', { ID: r.ID, Coluna: col.ID, Indice: 0 });
  assert.deepEqual(q.colunas.map(x => x.nome), ['A fazer', 'Fazendo', 'Esperando', 'Feito']);
  assert.deepEqual(nomes(q, col.ID), ['Regar as plantas']);
  assert.throws(() => api(L, 'quadro.mover', { ID: r.ID, Coluna: 'nao-existe', Indice: 0 }), /Coluna/);
  api(L, 'quadro.coluna.excluir', { ID: col.ID });
  assert.deepEqual(nomes(api(L, 'quadro', {}), 'afazer'), ['Regar as plantas']);

  // projeto: agrupa, filtra, mede o progresso e move a meta ligada
  const p = api(L, 'projetos.salvar', { Nome: 'Mudança', CriarMeta: true, Prazo: '2027-06-30' });
  assert.ok(p.MetaID && p.Cor);
  ['Caixas', 'Transportadora', 'Endereço novo', 'Internet'].forEach(t => tarefa(L, t, { ProjetoID: p.ID }));
  q = api(L, 'quadro', { projeto: p.ID });
  assert.equal(q.colunas[0].cards.length, 4, 'filtro do projeto');
  assert.equal(q.colunas[0].cards[0].projeto.nome, 'Mudança');
  assert.equal(api(L, 'quadro', { projeto: 'sem' }).colunas[0].cards.length, 1, 'sem projeto');
  const caixas = q.colunas[0].cards.find(c => c.titulo === 'Caixas');
  api(L, 'quadro.mover', { ID: caixas.id, Coluna: 'feito', Indice: 0, projeto: p.ID });
  const pr = api(L, 'projetos.listar').find(x => x.id === p.ID);
  assert.deepEqual([pr.total, pr.feitos, pr.pct], [4, 1, 25]);
  const meta = api(L, 'metas.listar').find(m => m.id === p.MetaID);
  assert.deepEqual([meta.atual, meta.pct, meta.vinculo], [25, 25, 'projeto:' + p.ID]);
  // apagar o projeto: tarefas ficam, a meta volta a ser manual
  api(L, 'projetos.excluir', { ID: p.ID });
  assert.equal(api(L, 'quadro', {}).total, 5);
  assert.equal(api(L, 'metas.listar').find(m => m.id === p.MetaID).vinculo, 'manual');
});
