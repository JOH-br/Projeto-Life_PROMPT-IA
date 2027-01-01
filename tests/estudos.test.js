/**
 * Estudos: notas com peso, faltas, calendário do Moodle, flashcards, foco e a semana de estudo
 * em volta do turno da noite. Valores fictícios. Hoje fixo: 01/03/2027 (segunda-feira).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const HOJE = '2027-03-01';
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return JSON.parse(JSON.stringify(r.data));
};
const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Moodle//NONSGML Moodle//EN',
  'BEGIN:VEVENT', 'UID:ev-101-moodle', 'SUMMARY:Prova AV1 de Cálculo I', 'DTSTART:20270305T220000Z', 'DTEND:20270306T000000Z', 'CATEGORIES:CALC1 - Cálculo I', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:ev-102-moodle', 'SUMMARY:Atividade 2 - Lista de exercícios', 'DESCRIPTION:Enviar o PDF\\, até as 23:59\\nBom trabalho', 'DTSTART:20270303T025900Z', 'CATEGORIES:ALG - Algoritmos', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:ev-103-moodle', 'SUMMARY:Webconferência semana 3', 'DTSTART;VALUE=DATE:20270310', 'CATEGORIES:ALG - Algoritmos', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:ev-104-moodle', 'SUMMARY:Fórum de apresenta', ' ção', 'DTSTART:20270320T120000', 'CATEGORIES:FIS - Física', 'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n');

test('notas com peso: média, garantido, quanto preciso e situação', () => {
  const L = load({ today: HOJE });
  const E = (av, min) => JSON.parse(JSON.stringify(L.Estudos.media(av, min)));
  // AV1 (40%) = 5, AV2 (60%) pendente, média 6 → precisa 6,67 na AV2
  let m = E([{ Nome: 'AV1', Peso: 40, Nota: '5' }, { Nome: 'AV2', Peso: 60, Nota: '' }], 6);
  assert.deepEqual([m.media, m.garantido, m.precisa, m.situacao], [5, 2, 6.67, 'ok']);
  // nota em outra escala (0 a 100) e sem peso: valem igual
  m = E([{ Nome: 'T1', Nota: '80', NotaMax: 100 }, { Nome: 'T2', Nota: '' }], 7);
  assert.deepEqual([m.media, m.precisa], [8, 6]);
  assert.equal(E([{ Nome: 'AV1', Peso: 1, Nota: '9' }, { Nome: 'AV2', Peso: 1, Nota: '' }], 4).situacao, 'garantido');
  assert.equal(E([{ Nome: 'AV1', Peso: 1, Nota: '1' }, { Nome: 'AV2', Peso: 1, Nota: '' }], 6).situacao, 'impossivel');
  assert.equal(E([{ Nome: 'AV1', Peso: 1, Nota: '3' }, { Nome: 'AV2', Peso: 1, Nota: '' }], 6).situacao, 'atencao', 'precisa de 9');
  assert.equal(E([{ Nome: 'AV1', Peso: 1, Nota: '7' }, { Nome: 'AV2', Peso: 1, Nota: '5' }], 6).situacao, 'aprovado');
  assert.equal(E([], 6).situacao, 'sem notas');
  // nota zero conta (não é "sem nota")
  assert.equal(E([{ Nome: 'AV1', Peso: 1, Nota: '0' }, { Nome: 'AV2', Peso: 1, Nota: '10' }], 6).media, 5);
});

test('disciplina, avaliações, faltas com limite e o que estudar primeiro', () => {
  const L = load({ today: HOJE });
  const d = api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I', Moodle: 'CALC1', Dias: 'seg, qua', HoraIni: '19:00', HoraFim: '20:40', AulasTotal: 40 });
  assert.equal(d.Dias, 'seg,qua');
  assert.equal(d.MediaMin, 6);
  api(L, 'estudos.avaliacao.salvar', { DisciplinaID: d.ID, Nome: 'AV1', Peso: 40, Nota: '3,5' });
  api(L, 'estudos.avaliacao.salvar', { DisciplinaID: d.ID, Nome: 'AV2', Peso: 60, Data: '2027-03-12' });
  assert.throws(() => api(L, 'estudos.avaliacao.salvar', { DisciplinaID: d.ID, Nome: 'AV3', Nota: '11' }), /0 a 10/);
  for (let k = 0; k < 8; k++) api(L, 'estudos.falta', { DisciplinaID: d.ID, Data: U(k) });
  function U(k) { return '2027-02-' + String(10 + k).padStart(2, '0'); }
  const e = api(L, 'estudos', { plano: false });
  const calc = e.disciplinas[0];
  assert.deepEqual([calc.media.media, calc.media.precisa, calc.media.situacao], [3.5, 7.67, 'atencao']);
  assert.deepEqual([calc.freq.faltas, calc.freq.limite, calc.freq.restam, calc.freq.status], [8, 10, 2, 'atencao'], '25% de 40 aulas = 10 faltas');
  assert.ok(e.prioridades.some(p => p.titulo === 'Reforçar Cálculo I' && /7.67/.test(p.motivo)));
  assert.ok(e.prioridades.some(p => p.titulo === 'Não faltar em Cálculo I'));
  // avaliação com data e sem nota aparece na Agenda
  assert.ok(api(L, 'agenda', { dias: 30 }).itens.some(i => i.tipo === 'estudo' && /AV2/.test(i.titulo)));
  // apagar a disciplina leva as notas e as faltas junto
  api(L, 'estudos.disciplina.excluir', { ID: d.ID });
  assert.equal(L.Db.all('EST_Avaliacoes').length + L.Db.all('EST_Faltas').length, 0);
});

test('Moodle: lê o .ics (UTC → Brasília, linha dobrada), casa com a disciplina, atualiza sem duplicar e manda para a Agenda', () => {
  let ics = ICS;
  const L = load({ today: HOJE, http: u => (/moodle\.exemplo/.test(u) ? { code: 200, text: ics } : { code: 404, text: '' }) });
  const evs = JSON.parse(JSON.stringify(L.Estudos.ical(ICS)));
  assert.equal(evs.length, 4);
  assert.deepEqual([evs[0].data, evs[0].hora, evs[0].tipo], ['2027-03-05', '19:00', 'prova']);
  assert.deepEqual([evs[1].data, evs[1].hora, evs[1].tipo], ['2027-03-02', '23:59', 'entrega'], '02:59Z do dia 3 = 23:59 do dia 2');
  assert.equal(evs[1].descricao, 'Enviar o PDF, até as 23:59\nBom trabalho');
  assert.deepEqual([evs[2].data, evs[2].hora, evs[2].tipo], ['2027-03-10', '', 'aula']);
  assert.equal(evs[3].titulo, 'Fórum de apresentação');

  const calc = api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I', Moodle: 'CALC1' });
  assert.throws(() => api(L, 'estudos.moodle.config', { url: 'http://inseguro' }), /https/);
  let r = api(L, 'estudos.moodle.config', { url: 'https://moodle.exemplo.edu/calendar/export_execute.php?userid=1&authtoken=abc' });
  assert.deepEqual([r.eventos, r.novos], [4, 4]);
  const prova = L.Db.all('EST_Eventos').find(e => e.Tipo === 'prova');
  assert.equal(prova.DisciplinaID, calc.ID, 'CATEGORIES "CALC1 - Cálculo I" casa com a disciplina');
  // disciplina criada depois pega os eventos que estavam sem dona
  const alg = api(L, 'estudos.disciplina.salvar', { Nome: 'Algoritmos' });
  assert.equal(L.Db.all('EST_Eventos').filter(e => e.DisciplinaID === alg.ID).length, 2);
  // marcar entregue some da agenda; sincronizar de novo não duplica nem desmarca
  const ent = L.Db.all('EST_Eventos').find(e => e.Tipo === 'entrega');
  api(L, 'estudos.evento.salvar', { ID: ent.ID, Feito: true });
  r = api(L, 'estudos.moodle.sincronizar', {});
  assert.deepEqual([r.novos, r.atualizados, r.removidos], [0, 0, 0]);
  assert.equal(L.Db.all('EST_Eventos').length, 4);
  assert.equal(L.Db.all('EST_Eventos').find(e => e.ID === ent.ID).Feito, true);
  const ag = api(L, 'agenda', { dias: 30 }).itens.filter(i => i.tipo === 'estudo');
  assert.ok(ag.some(i => /Prova AV1/.test(i.titulo) && i.detalhe === 'Cálculo I'));
  assert.ok(!ag.some(i => /Atividade 2/.test(i.titulo)), 'entregue não aparece');
  // prova adiada: some a antiga e vale a nova data (mesmo UID)
  ics = ICS.replace('DTSTART:20270305T220000Z', 'DTSTART:20270308T220000Z').replace(/BEGIN:VEVENT\r\nUID:ev-103[\s\S]*?END:VEVENT\r\n/, '');
  r = api(L, 'estudos.moodle.sincronizar', {});
  assert.deepEqual([r.atualizados, r.removidos], [1, 1]);
  assert.equal(L.Db.all('EST_Eventos').find(e => e.Tipo === 'prova').Data, '2027-03-08');
  // na rotina diária também
  assert.ok(api(L, 'rotina.executar', {}).moodle.ok);
  // link que não é calendário
  ics = '<html>login</html>';
  assert.throws(() => api(L, 'estudos.moodle.sincronizar', {}), /não devolveu um calendário/);
});

test('notas coladas do boletim (sem IA), conferidas e gravadas sem duplicar', () => {
  const L = load({ today: HOJE });
  const calc = api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I' });
  const alg = api(L, 'estudos.disciplina.salvar', { Nome: 'Algoritmos' });
  const lido = api(L, 'estudos.notas.ler', { texto: 'Boletim 2027/1\nCálculo I\nAV1: 6,5\nTrabalho 8/10\nAlgoritmos\nAV1 - 72 de 100\nFrequência: 90%' });
  assert.equal(lido.ia, false);
  assert.deepEqual(lido.linhas.map(l => [l.disciplina, l.avaliacao, l.nota, l.max]), [
    ['Cálculo I', 'AV1', 6.5, 10], ['Cálculo I', 'Trabalho', 8, 10], ['Algoritmos', 'AV1', 72, 100]], 'frequência com % não vira nota');
  let r = api(L, 'estudos.notas.aplicar', { linhas: lido.linhas });
  assert.deepEqual([r.novas, r.atualizadas], [3, 0]);
  r = api(L, 'estudos.notas.aplicar', { linhas: [{ disciplinaId: calc.ID, avaliacao: 'av1', nota: 7, max: 10 }] });
  assert.deepEqual([r.novas, r.atualizadas], [0, 1]);
  const e = api(L, 'estudos', { plano: false });
  assert.equal(e.disciplinas.find(d => d.ID === calc.ID).media.media, 7.5);
  assert.equal(e.disciplinas.find(d => d.ID === alg.ID).media.media, 7.2);
  assert.throws(() => api(L, 'estudos.notas.ler', { arquivo: { mime: 'application/pdf', dados: 'JVBER' } }), /IA/);
});

test('flashcards: importar, revisão espaçada e o que vence hoje', () => {
  const L = load({ today: HOJE });
  const d = api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I' });
  assert.equal(api(L, 'estudos.cartao.importar', { texto: 'Derivada de x² :: 2x\nIntegral de 1/x\tln|x| + C\nlinha sem resposta', DisciplinaID: d.ID }).criados, 2);
  let hoje = api(L, 'estudos.cartoes', { revisar: true });
  assert.equal(hoje.length, 2, 'cartão novo vence hoje');
  const [a, b] = hoje;
  let r = api(L, 'estudos.cartao.revisar', { ID: a.ID, resposta: 2 });
  assert.deepEqual([r.Intervalo, r.Proxima, r.Repeticoes], [1, '2027-03-02', 1]);
  r = api(L, 'estudos.cartao.revisar', { ID: b.ID, resposta: 3 });
  assert.deepEqual([r.Intervalo, r.Proxima], [3, '2027-03-04']);
  assert.equal(api(L, 'estudos.cartoes', { revisar: true }).length, 0);
  // a 2ª e a 3ª revisão "bom" espaçam; errar volta para amanhã
  const S = (c, resp, dia) => JSON.parse(JSON.stringify(L.Estudos.revisar(c, resp, dia)));
  let c = { Facilidade: 2.5, Repeticoes: 1, Intervalo: 1 };
  c = Object.assign(c, S(c, 2, '2027-03-02'));
  assert.equal(c.Intervalo, 3);
  c = Object.assign(c, S(c, 2, '2027-03-05'));
  assert.equal(c.Intervalo, 8);
  c = Object.assign(c, S(c, 0, '2027-03-13'));
  assert.deepEqual([c.Intervalo, c.Repeticoes, c.Proxima], [1, 0, '2027-03-14']);
  assert.ok(c.Facilidade < 2.5 && c.Facilidade >= 1.3);
  assert.equal(api(L, 'estudos', { plano: false }).cartoes.total, 2);
});

test('foco: guarda a sessão, soma horas no curso e marca o hábito de estudar', () => {
  const L = load({ today: HOJE });
  const curso = api(L, 'estudos.curso.salvar', { Nome: 'Excel avançado', HorasTotal: 10, Prazo: '2027-03-31' });
  let r = api(L, 'estudos.foco', { Minutos: 30, CursoID: curso.ID, Inicio: '14:00' });
  assert.equal(r.habito, 'Estudar', 'cria o hábito na primeira sessão');
  const hab = L.Db.all('HAB_Habitos').find(h => h.Nome === 'Estudar');
  assert.ok(L.Db.all('HAB_Registros').some(x => x.HabitoID === hab.ID && x.Data === HOJE));
  r = api(L, 'estudos.foco', { Minutos: 30, CursoID: curso.ID });
  assert.equal(L.Db.all('HAB_Habitos').filter(h => /Estud/.test(h.Nome)).length, 1, 'não cria outro hábito');
  assert.equal(L.Db.all('HAB_Registros').length, 1, 'um registro por dia');
  const e = api(L, 'estudos', { plano: false });
  assert.equal(e.cursos[0].HorasFeitas, 1);
  assert.equal(e.cursos[0].pct, 10);
  assert.equal(e.foco.hojeMin, 60);
  assert.ok(e.prioridades.some(p => p.titulo === 'Curso: Excel avançado'));
  // sessão curta não marca hábito
  assert.equal(api(L, 'estudos.foco', { Minutos: 5 }).habito, null);
  assert.throws(() => api(L, 'estudos.foco', { Minutos: 0 }), /curta/);
  // só as horas: bateu a carga horária, conclui
  const curto = api(L, 'estudos.curso.salvar', { Nome: 'Curso curto', HorasTotal: 2, Status: 'andamento' });
  assert.equal(api(L, 'estudos.curso.salvar', { ID: curto.ID, HorasFeitas: 2 }).Status, 'concluido');
  // certificado vira documento (uma vez só)
  const c1 = api(L, 'estudos.curso.certificado', { ID: curso.ID });
  const c2 = api(L, 'estudos.curso.certificado', { ID: curso.ID });
  assert.equal(c1.doc, c2.doc);
  assert.equal(c2.existia, true);
  assert.equal(L.Db.all('DOC_Itens').find(d => d.ID === c1.doc).Tipo, 'Certificado');
  assert.equal(L.Db.all('EST_Cursos')[0].Status, 'concluido');
});

test('semana de estudo em volta do turno da noite (22:00–06:00), do sono depois do turno e das aulas', () => {
  const L = load({ today: HOJE });
  // seis semanas de ponto: segunda a sexta, 22:00 → 06:00
  for (let k = 1; k <= 42; k++) {
    const d = L.U.addDays(HOJE, -k), dia = L.U.weekday(d);
    if (dia >= 1 && dia <= 5) api(L, 'ponto.salvar', { Data: d, Marcacoes: '22:00 06:00' });
  }
  const t = JSON.parse(JSON.stringify(L.Estudos.turnos(Object.values(L.Svc.registrosPonto()), [0, 480, 480, 480, 480, 480, 0], HOJE)));
  assert.equal(t[0], null);
  assert.deepEqual([t[1].ini, t[1].fim], [22 * 60, 30 * 60], 'vira a meia-noite');
  // ponto lançado até umas semanas atrás ainda vale; muito antigo, não
  const T = (h) => JSON.parse(JSON.stringify(L.Estudos.turnos(Object.values(L.Svc.registrosPonto()), [0, 480, 480, 480, 480, 480, 0], h)));
  assert.ok(T('2027-04-10')[1], '6 semanas depois da última batida');
  assert.equal(T('2027-08-01')[1], null, 'mais de 4 meses sem ponto');
  const calc = api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I', Dias: 'sab', HoraIni: '14:00', HoraFim: '17:00' });
  api(L, 'estudos.evento.salvar', { Titulo: 'Prova de Cálculo', Data: '2027-03-04', DisciplinaID: calc.ID });
  const p = api(L, 'estudos.plano', { agoraMin: 0 });
  assert.equal(p.dias.length, 7);
  assert.ok(p.turnos[1].vira);
  const min = s => s;
  p.dias.forEach(d => {
    assert.ok(d.blocos.length <= 2, d.data + ': no máximo 2 blocos');
    d.blocos.forEach(b => {
      assert.ok(b.ini >= 8 * 60 && b.fim <= 23 * 60, d.data + ': dentro da janela');
      const util = ['seg', 'ter', 'qua', 'qui', 'sex'].indexOf(d.dia) >= 0;
      if (util) assert.ok(b.fim <= 21 * 60, d.data + ': antes de sair para o turno (22h − 1h de trajeto)');
      if (['ter', 'qua', 'qui', 'sex', 'sab'].indexOf(d.dia) >= 0) assert.ok(b.ini >= 13 * 60 + 30, d.data + ': dorme depois do turno até ~13h30');
      if (d.dia === 'sab') assert.ok(b.fim <= 14 * 60 - 15 || b.ini >= 17 * 60 + 15, 'não cai na aula de sábado');
    });
  });
  assert.ok(p.planejadoMin >= p.metaMin, 'cobre a meta da semana (6 h)');
  // a prova de quinta puxa os primeiros blocos; depois dela, não aparece mais
  const ate = p.dias.filter(d => d.data <= '2027-03-04').flatMap(d => d.blocos);
  assert.ok(ate.filter(b => /Prova de Cálculo/.test(b.titulo)).length >= 2);
  assert.ok(!p.dias.filter(d => d.data > '2027-03-04').flatMap(d => d.blocos).some(b => /Prova de Cálculo/.test(b.titulo)));
  void min;
  // meta menor = menos blocos; agora (16h de hoje) não marca nada antes
  api(L, 'estudos.config', { metaSemanaMin: 100 });
  const p2 = api(L, 'estudos.plano', { agoraMin: 16 * 60 });
  assert.equal(p2.planejadoMin, 100);
  assert.ok(p2.dias[0].blocos.every(b => b.ini >= 16 * 60));
});

test('com IA (simulada): lê PDF/print do boletim com o anexo e escreve sugestões', () => {
  const L = load({ today: HOJE });
  api(L, 'estudos.disciplina.salvar', { Nome: 'Cálculo I' });
  L.run(`var __chamadas = []; Ai = { chave: () => 'x', chamar: (s, t, m, anexo) => { __chamadas.push({ s, t, anexo }); return /boletins/.test(s)
    ? '\`\`\`json\\n{"notas":[{"disciplina":"CALCULO I","avaliacao":"AV1","nota":8.5,"max":10,"peso":40},{"disciplina":"Química","avaliacao":"P1","nota":6,"max":10,"peso":null}]}\\n\`\`\`'
    : '## Revise primeiro\\n- Cálculo I'; } };`);
  const r = api(L, 'estudos.notas.ler', { arquivo: { mime: 'image/png', dados: 'data:image/png;base64,iVBORw0KGgo=' } });
  assert.equal(r.ia, true);
  assert.deepEqual(r.linhas.map(l => [l.disciplina, l.avaliacao, l.nota, l.peso, !!l.disciplinaId]), [['Cálculo I', 'AV1', 8.5, 40, true], ['Química', 'P1', 6, '', false]]);
  const ch = JSON.parse(JSON.stringify(L.run('__chamadas')));
  assert.deepEqual(ch[0].anexo, { mime: 'image/png', dados: 'data:image/png;base64,iVBORw0KGgo=' }, 'o arquivo vai para a IA');
  assert.ok(/Cálculo I/.test(ch[0].s), 'a IA recebe os nomes das disciplinas');
  // gravar: a de disciplina desconhecida fica de fora
  assert.equal(api(L, 'estudos.notas.aplicar', { linhas: r.linhas }).novas, 1);
  assert.match(api(L, 'estudos.ia').texto, /Revise primeiro/);
  assert.ok(JSON.parse(L.run('__chamadas')[1].t).disciplinas[0].notas[0].indexOf('AV1: 8.5/10') === 0);
});
