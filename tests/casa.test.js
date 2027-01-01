/**
 * Casa (inventário e previsão), guarda-roupa (look), rodízio, viagens e livros. Valores fictícios.
 * Hoje fixo: segunda-feira, 01/03/2027.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../dev/load');

const HOJE = '2027-03-01';
const api = (L, acao, p) => {
  const r = L.Api.call(acao, p);
  if (!r.ok) throw new Error(acao + ': ' + r.erro);
  return r.data;
};
const cmd = (L, texto) => api(L, 'cmd.executar', { texto });
const geo = { results: [{ name: 'Cidade Exemplo', admin1: 'Estado X', latitude: -15.8, longitude: -47.9, country_code: 'BR' }] };
const geoPraia = { results: [{ name: 'Praia Exemplo', admin1: 'Estado X', latitude: -20.3, longitude: -40.3, country_code: 'BR' }] };
const http = u => {
  if (/geocoding-api.*name=Praia/.test(u)) return { code: 200, text: JSON.stringify(geoPraia) };
  if (/geocoding-api/.test(u)) return { code: 200, text: JSON.stringify(geo) };
  if (/api\.open-meteo\.com/.test(u)) return { code: 200, text: JSON.stringify({ daily: { time: [HOJE], temperature_2m_max: [14], temperature_2m_min: [8], precipitation_probability_max: [70] } }) };
  return { code: 404, text: '' };
};

test('situação do item: estoque, quanto dura e quando acaba', () => {
  const L = load({ today: HOJE });
  const { Casa } = L;
  const item = { ID: 'i1', Quantidade: 3, AjusteEm: '2027-01-01T00:00:00', Antecedencia: 5 };
  const ev = (Data, Tipo, n) => ({ ItemID: 'i1', Data, Tipo, CriadoEm: Data + 'T1' + (n || 0) + ':00:00' });
  // abriu 01/01, acabou 11/01 (10 dias), acabou 23/01 (12 dias: o seguinte começa quando o anterior acaba), abriu 20/02
  const evs = [ev('2027-01-01', 'abriu'), ev('2027-01-11', 'acabou'), ev('2027-01-23', 'acabou'), ev('2027-02-20', 'abriu')];
  const s = Casa.situacao(item, evs, HOJE);
  assert.equal(s.estoque, 1, '3 − 2 que acabaram');
  assert.deepEqual(Array.from(s.duracoes), [10, 12]);
  assert.equal(s.mediaDias, 11);
  assert.equal(s.abertoEm, '2027-02-20');
  assert.equal(s.acabaAtual, '2027-03-03', 'aberto em 20/02 + 11 dias');
  assert.equal(s.acabaEstoque, '2027-03-03', 'só o que está em uso');
  assert.equal(s.diasParaAcabar, 2);
  assert.equal(s.status, 'acabando');
  assert.ok(s.comprar);

  // sem histórico: usa a estimativa; com estoque 4 de 10 dias = 40 dias
  const est = Casa.situacao({ ID: 'i2', Quantidade: 4, DuracaoDias: 10, AjusteEm: '2027-01-01' }, [], HOJE);
  assert.equal(est.fonteMedia, 'estimativa');
  assert.equal(est.acabaEstoque, '2027-04-10');
  assert.equal(est.status, 'ok');
  // mínimo, validade e zerado
  assert.equal(Casa.situacao({ ID: 'i3', Quantidade: 2, Minimo: 2 }, [], HOJE).status, 'acabando');
  assert.equal(Casa.situacao({ ID: 'i4', Quantidade: 2, Validade: '2027-03-03' }, [], HOJE).status, 'vencendo');
  assert.equal(Casa.situacao({ ID: 'i5', Quantidade: 0 }, [], HOJE).status, 'acabou');
  // dois "acabou" no mesmo dia não viram duração de 1 dia
  const dup = Casa.situacao({ ID: 'i1', Quantidade: 3, AjusteEm: '2027-01-01' }, [ev('2027-01-01', 'abriu'), ev('2027-01-11', 'acabou', 1), ev('2027-01-11', 'acabou', 2)], HOJE);
  assert.deepEqual(Array.from(dup.duracoes), [10]);
  assert.equal(dup.estoque, 1);
  // medida e preço por kg/L
  assert.equal(Casa.medida({ Tamanho: 1.5, Unidade: 'l' }), '1,5 L');
  assert.deepEqual(JSON.parse(JSON.stringify(Casa.precoPorUnidade(9, 500, 'g'))), { valor: 18, un: 'kg' });
  assert.deepEqual(JSON.parse(JSON.stringify(Casa.precoPorUnidade(12, 2, 'un'))), { valor: 6, un: 'un.' });
});

test('mapa: planta pronta, mover, excluir cômodo deixa os itens sem lugar', () => {
  const L = load({ today: HOJE });
  const c = api(L, 'casa.planta', {});
  assert.equal(c.locais.filter(l => l.Tipo === 'comodo').length, 4);
  const gel = c.locais.find(l => l.Movel === 'geladeira');
  const coz = c.locais.find(l => l.Nome === 'Cozinha');
  assert.equal(gel.Pai, coz.ID, 'móvel ligado ao cômodo');
  assert.throws(() => L.Svc.plantaInicial(), /já tem cômodos/);
  api(L, 'casa.locais.mover', { locais: [{ ID: gel.ID, X: 18.4, Y: 2, L: 0, A: 3 }] });
  const g2 = api(L, 'casa').locais.find(l => l.ID === gel.ID);
  assert.equal(g2.X, 18); assert.equal(g2.L, 1, 'tamanho mínimo 1');
  assert.equal(g2.Pai, coz.ID, 'mover sem Pai mantém o cômodo');
  const it = api(L, 'casa.item.salvar', { Nome: 'Leite', LocalID: gel.ID, Quantidade: 6, Tamanho: 1, Unidade: 'l' });
  api(L, 'casa.local.excluir', { ID: coz.ID });
  const c3 = api(L, 'casa');
  assert.ok(!c3.locais.some(l => l.ID === gel.ID), 'móveis vão junto');
  assert.equal(c3.itens.find(i => i.ID === it.ID).LocalID, '');
});

test('acabou → lista de compras (sem duplicar) → comprei → volta ao estoque', () => {
  const L = load({ today: HOJE });
  const it = api(L, 'casa.item.salvar', { Nome: 'Café', Categoria: 'Alimento', Quantidade: 1, Tamanho: 500, Unidade: 'g', Preco: 18, DuracaoDias: 15 });
  assert.equal(api(L, 'casa').resumo.acabando, 0);
  const r = api(L, 'casa.evento', { ID: it.ID, Tipo: 'acabou' });
  assert.equal(r.sit.estoque, 0);
  assert.ok(r.foiParaLista);
  const lista = () => L.Db.all('LIFE_Itens').filter(i => i.Modulo === 'compras' && i.CasaID === it.ID);
  assert.equal(lista().length, 1);
  assert.match(lista()[0].Titulo, /Café 500 g/);
  assert.equal(api(L, 'casa.lista', {}).adicionados, 0, 'não duplica');
  assert.equal(api(L, 'casa').itens[0].naLista, true);
  // marcar como comprado soma 1 no estoque; desmarcar desfaz
  const compra = lista()[0];
  L.Svc.alternarItem({ ID: compra.ID });
  assert.equal(api(L, 'casa').itens[0].sit.estoque, 1);
  L.Svc.alternarItem({ ID: compra.ID });
  assert.equal(api(L, 'casa').itens[0].sit.estoque, 0);
  // AutoLista desligada: não entra sozinho
  const it2 = api(L, 'casa.item.salvar', { Nome: 'Detergente', Quantidade: 0, AutoLista: false });
  assert.equal(L.Db.all('LIFE_Itens').filter(i => i.CasaID === it2.ID).length, 0);
  // ajustar a quantidade zera a conta a partir do ajuste
  api(L, 'casa.item.salvar', { ID: it.ID, Nome: 'Café', Quantidade: 3, Tamanho: 500, Unidade: 'g' });
  assert.equal(api(L, 'casa').itens.find(i => i.ID === it.ID).sit.estoque, 3);
});

test('comandos de texto: acabou / abri / look / usei look / rodízio', () => {
  const L = load({ today: HOJE, http });
  const it = api(L, 'casa.item.salvar', { Nome: 'Shampoo', Categoria: 'Higiene', Quantidade: 2, Tamanho: 400, Unidade: 'ml' });
  let r = cmd(L, 'abri o shampoo');
  assert.ok(r.entendeu && r.ok, r.resumo);
  r = cmd(L, 'acabou o shampoo');
  assert.ok(r.ok); assert.match(r.resumo, /Acabou: Shampoo · em casa: 1/);
  assert.equal(L.Db.all('CASA_Eventos').filter(e => e.ItemID === it.ID).length, 2);
  api(L, 'cmd.desfazer', { desfazer: r.desfazer });
  assert.equal(L.Db.all('CASA_Eventos').filter(e => e.ItemID === it.ID).length, 1, 'desfazer apaga o evento');
  assert.equal(cmd(L, 'acabou o azeite').ok, false, 'item que não existe avisa');
  assert.equal(cmd(L, 'abri uma conta no banco').entendeu, false, '"abri" sem item vai para a IA');

  // look: sem ocasião pergunta com opções; com ocasião monta (clima da cidade: 14°C, chuva 70%)
  api(L, 'casa.cidade', { cidade: 'Cidade Exemplo' });
  ['Camiseta|Branco|casual', 'Camisa|Azul|trabalho', 'Calça jeans|Jeans|casual', 'Calça|Preto|trabalho', 'Tênis|Branco|casual', 'Sapato|Marrom|trabalho', 'Casaco|Preto|casual']
    .forEach(s => { const [Tipo, Cor, Estilo] = s.split('|'); api(L, 'roupas.salvar', { Tipo, Cor, Estilo }); });
  r = cmd(L, 'não sei o que vestir hoje');
  assert.equal(r.ok, false); assert.equal(r.resumo, 'Para onde você vai?');
  assert.equal(r.opcoes.length, 6);
  r = cmd(L, r.opcoes[0].texto);   // look trabalho
  assert.match(r.resumo, /^Look para trabalho/);
  assert.equal(r.look.pecas.length, 4, 'cima + baixo + casaco (frio de 14°C) + calçado');
  assert.deepEqual(Array.from(r.look.pecas, p => p.Tipo), ['Camisa', 'Calça', 'Casaco', 'Sapato']);
  assert.equal(r.opcoes[0].label, 'Vou com este');
  const usar = cmd(L, r.opcoes[0].texto);
  assert.ok(usar.ok);
  assert.equal(L.Db.all('ROUPAS').filter(p => p.UltimoUso === HOJE).length, 4);
  const outro = cmd(L, r.opcoes[1].texto);
  assert.notDeepEqual(Array.from(outro.look.ids), Array.from(r.look.ids), '"Outro" muda o look');
  assert.equal(outro.look.faltam.length, 0, 'repete o casaco (só tem um) em vez de dizer que falta');
  assert.ok(outro.look.ids.indexOf(r.look.ids[0]) < 0, 'troca a parte de cima');
  assert.match(cmd(L, 'look academia').resumo || '', /Look para academia/i);
  assert.match(cmd(L, 'look festa').resumo, /Look para festa/i);
  assert.equal(cmd(L, 'look qualquercoisa').resumo, 'Para onde você vai?');
  assert.match(cmd(L, 'que roupa eu visto pro trabalho?').resumo, /Look para trabalho/);

  // rodízio
  assert.match(cmd(L, 'rodizio').resumo, /Cadastre o carro/);
  api(L, 'carro.salvar', { apelido: 'Carro', placa: 'AAA0001' });     // final 1 = segunda
  r = cmd(L, 'tenho rodizio hoje?');
  assert.match(r.resumo, /^Hoje: Carro \(final 1\) no rodízio: 7h–10h e 17h–20h|^Hoje: Carro \(final 1\) no rodízio/);
});

test('rodízio: finais por dia, feriado, horário e regra própria', () => {
  const L = load({ today: HOJE });
  const { Rodizio } = L;
  const carro = placa => ({ apelido: 'C', placa });
  // 01/03/2027 é segunda: finais 1 e 2
  assert.ok(Rodizio.dia(carro('AAA0001'), '2027-03-01').restrito);
  assert.ok(Rodizio.dia(carro('AAA0002'), '2027-03-01').restrito);
  assert.ok(!Rodizio.dia(carro('AAA0003'), '2027-03-01').restrito);
  assert.ok(Rodizio.dia(carro('AAA0000'), '2027-03-05').restrito, 'final 0 na sexta');
  assert.ok(!Rodizio.dia(carro('AAA0001'), '2027-03-06').restrito, 'sábado livre');
  assert.equal(Rodizio.final('ABC1D23'), 3, 'placa Mercosul');
  const fer = { '2027-03-01': true };
  const f = Rodizio.dia(carro('AAA0001'), '2027-03-01', fer);
  assert.ok(!f.restrito && f.feriado);
  assert.ok(Rodizio.agora(carro('AAA0001'), '2027-03-01', '08:30'));
  assert.ok(!Rodizio.agora(carro('AAA0001'), '2027-03-01', '12:00'));
  assert.ok(!Rodizio.agora(carro('AAA0001'), '2027-03-01', '20:00'), 'até 20h exclusivo');
  assert.ok(!Rodizio.dia({ placa: 'AAA0001', rodizio: false }, '2027-03-01').restrito);
  // regra da sua cidade (fictícia): seg 1,2 e sáb 9; só de manhã
  const rg = Rodizio.montarRegra({ cidade: 'Cidade Exemplo', d1: '1, 2', d6: '9 e 9', horarios: '7h-9h30', area: 'centro' });
  assert.deepEqual(JSON.parse(JSON.stringify(rg.finais)), { 1: [1, 2], 6: [9] });
  assert.deepEqual(JSON.parse(JSON.stringify(rg.horarios)), [['07:00', '09:30']]);
  const meu = { apelido: 'C', placa: 'AAA0009', regra: rg };
  assert.ok(Rodizio.dia(meu, '2027-03-06').restrito, 'sábado na regra própria');
  assert.ok(!Rodizio.dia(meu, '2027-03-05').restrito, 'sexta livre na regra própria');
  assert.ok(Rodizio.agora(meu, '2027-03-06', '09:00') && !Rodizio.agora(meu, '2027-03-06', '10:00'));
  assert.deepEqual(JSON.parse(JSON.stringify(Rodizio.montarRegra({ d3: '5' }).horarios)), [['00:00', '23:59']], 'sem horário = o dia todo');
  assert.throws(() => Rodizio.montarRegra({ cidade: 'X' }), /finais/);
  assert.match(Rodizio.descrever(rg), /^seg 1 e 2 · sáb 9 · 07:00–09:30 · centro$/);
  const sv = api(L, 'carro.salvar', { apelido: 'Meu', placa: 'aaa-0009', tipo: 'propria', cidade: 'Cidade Exemplo', d6: '9', horarios: '07:00-10:00' });
  assert.equal(sv.lista[0].regra.cidade, 'Cidade Exemplo');
  assert.match(sv.lista[0].regraTexto, /^Cidade Exemplo: sáb 9/);
  const volta = api(L, 'carro.salvar', { id: sv.lista[0].id, apelido: 'Meu', placa: 'AAA0009', tipo: 'sp' });
  assert.equal(volta.lista[0].regra, null, 'voltar ao padrão apaga a regra própria');
  assert.equal(api(L, 'carro.salvar', { id: sv.lista[0].id, placa: 'AAA0009', tipo: 'nao' }).lista[0].rodizio, false);
  const prox = Rodizio.proximos(carro('AAA0007'), HOJE, 14);
  assert.deepEqual(Array.from(prox, p => p.data), ['2027-03-04', '2027-03-11'], 'final 7 = quinta');
  const proprio = { placa: 'AAA0005', regra: { finais: { 1: [5] }, horarios: [['06:00', '09:00']], area: '' } };
  assert.ok(Rodizio.dia(proprio, '2027-03-01').restrito);
  assert.ok(Rodizio.agora(proprio, '2027-03-01', '06:30'));
});

test('look: ocasião, clima, cor viva com neutra, usadas há pouco por último', () => {
  const L = load({ today: HOJE });
  const { Look } = L;
  const p = (ID, Tipo, Cor, Estilo, extra) => Object.assign({ ID, Tipo, Cor, Estilo, Estacao: 'todas' }, extra || {});
  const pecas = [p('c1', 'Camiseta', 'Vermelho', 'casual'), p('c2', 'Camiseta', 'Branco', 'casual', { UltimoUso: '2027-02-28' }),
    p('b1', 'Bermuda', 'Amarelo', 'casual'), p('b2', 'Bermuda', 'Bege', 'casual'), p('b3', 'Calça', 'Jeans', 'casual'),
    p('t1', 'Tênis', 'Branco', 'casual'), p('t2', 'Chinelo', 'Preto', 'casa'), p('f1', 'Moletom', 'Cinza', 'casual', { Estacao: 'frio' })];
  const calor = Look.sugerir(pecas, { ocasiao: 'casual', tempMax: 31, hoje: HOJE });
  assert.deepEqual(Array.from(calor.ids), ['c1', 'b2', 't1'], 'camiseta não usada ontem, bermuda neutra com cima colorida, sem casaco');
  assert.ok(calor.motivos.some(m => /colorida/.test(m)));
  const frio = Look.sugerir(pecas, { ocasiao: 'casual', tempMax: 15, hoje: HOJE });
  assert.ok(frio.ids.indexOf('b3') >= 0, 'frio: calça');
  assert.ok(frio.ids.indexOf('f1') >= 0, 'frio: moletom');
  const chuva = Look.sugerir(pecas, { ocasiao: 'casa', tempMax: 24, chuva: 80, hoje: HOJE });
  assert.ok(chuva.ids.indexOf('t2') < 0, 'chuva: sem chinelo');
  const falta = Look.sugerir([p('x', 'Camiseta', 'Preto', 'casual')], { ocasiao: 'casual', hoje: HOJE });
  assert.deepEqual(Array.from(falta.faltam), ['parte de baixo', 'calçado']);
  assert.equal(Look.grupo('Calça jeans'), 'baixo');
  assert.equal(Look.grupo('Vestido longo'), 'inteira');
  const paradas = Look.paradas([p('a', 'Camisa', '', '', { UltimoUso: '2026-07-01' }), p('b', 'Camisa', '', '', { UltimoUso: '2027-01-01' })], HOJE);
  assert.deepEqual(paradas.map(x => x.ID), ['a']);
});

test('viagem: distância, custo, checklist, pendências, rodízio na ida e meta', () => {
  const L = load({ today: HOJE, http });
  const { Viagem } = L;
  const d = Viagem.distancia({ lat: -23.55, lon: -46.63 }, { lat: -22.91, lon: -43.17 });
  assert.ok(d.reta > 350 && d.reta < 370, 'linha reta ~360 km: ' + d.reta);
  assert.equal(d.estrada, Math.round(d.reta * 1.25));
  const v = { Ida: '2027-04-10', Volta: '2027-04-12', Pessoas: 2, Transporte: 'carro', Params: { diaria: 300, comida: 80, pedagio: 25, passeios: 150 } };
  const c = Viagem.custo(v, { km: { estrada: 220 }, carro: { consumo: 11, litro: 6 } });
  // combustível 220×2÷11×6 = 240 · pedágio 50 · hospedagem 2×300 = 600 · comida 3×2×80 = 480 · passeios 150
  assert.equal(c.total, 1520);
  assert.equal(c.porPessoa, 760);
  assert.equal(c.linhas.length, 5);
  const aviao = Viagem.custo({ Pessoas: 2, Transporte: 'aviao', Params: { passagem: 700 } }, {});
  assert.equal(aviao.total, 1400);

  const lista = Viagem.checklist({ dias: 3, transporte: 'carro', praia: true, internacional: true, temCarro: true });
  const txt = lista.map(x => x.texto).join(' | ');
  assert.match(txt, /[Pp]assaporte/); assert.match(txt, /[Pp]rotetor/); assert.match(txt, /CNH/);
  assert.ok(lista.every(x => x.id && x.feito === false));
  const pend = Viagem.pendencias({ Ida: '2027-03-05', Checklist: [{ id: 'a', grupo: 'antes', texto: 'Reservar', diasAntes: 30, feito: false }, { id: 'b', grupo: 'antes', texto: 'Revisar o carro', diasAntes: 2, feito: false }, { id: 'c', grupo: 'levar', texto: 'Toalha', feito: false }] }, HOJE);
  assert.deepEqual(pend.map(x => [x.id, x.data, x.atrasado]), [['a', '2027-02-03', true], ['b', '2027-03-03', false]]);

  // pelo serviço: cidade de casa + carro final 1 + viagem saindo numa segunda
  api(L, 'casa.cidade', { cidade: 'Cidade Exemplo' });
  api(L, 'carro.salvar', { apelido: 'Carro', placa: 'AAA0001', consumo: 12, litro: 6 });
  const via = api(L, 'viagens.salvar', { Destino: 'Praia Exemplo', Ida: '2027-03-08', Volta: '2027-03-10', Pessoas: 2, Transporte: 'carro', diaria: 250, praia: true });
  assert.ok(Array.isArray(via.Checklist) && via.Checklist.length > 5);
  const l = api(L, 'lugares');
  const vv = l.viagens[0];
  assert.ok(vv.km && vv.km.estrada > 100, 'distância pela cidade de casa');
  assert.match(vv.rodizioNaIda || '', /final 1/);
  assert.ok(vv.custo.total > 500);
  const item = vv.Checklist[0].id;
  api(L, 'viagens.checklist', { ID: vv.ID, item, feito: true });
  api(L, 'viagens.checklist', { ID: vv.ID, novo: 'Levar a bola', grupo: 'levar' });
  const v2 = api(L, 'lugares').viagens[0];
  assert.ok(v2.Checklist.find(x => x.id === item).feito);
  assert.ok(v2.Checklist.some(x => x.texto === 'Levar a bola'));
  assert.ok(v2.progresso > 0);
  const meta = api(L, 'viagens.meta', { ID: vv.ID });
  assert.equal(meta.Titulo, 'Viagem: Praia Exemplo');
  assert.ok(L.Svc.contextoCasa(HOJE).viagens.length === 1);
  // edição sem "refazer" mantém o checklist marcado
  api(L, 'viagens.salvar', { ID: vv.ID, Destino: 'Praia Exemplo', Ida: '2027-03-08', Volta: '2027-03-11', Pessoas: 2, Transporte: 'carro' });
  assert.ok(api(L, 'lugares').viagens[0].Checklist.find(x => x.id === item).feito);
});

test('livros: ritmo, término e meta do ano', () => {
  const L = load({ today: HOJE });
  const { Livros } = L;
  const r = Livros.ritmo({ Status: 'lendo', Paginas: 300, PaginaAtual: 100, Inicio: '2027-02-19', AtualizadoEm: '2027-02-27' }, HOJE);
  assert.equal(r.pct, 33);
  assert.equal(r.porDia, 10);
  assert.equal(r.terminaEm, '2027-03-21');
  assert.equal(r.parado, 2);
  const hab = api(L, 'habitos.salvar', { Nome: 'Ler 20 páginas', MetaSemana: 5 });
  const l = api(L, 'livros.salvar', { Titulo: 'Livro Exemplo', Paginas: 200, Status: 'quero' });
  let p = api(L, 'livros.progresso', { ID: l.ID, PaginaAtual: 50 });
  assert.equal(p.Status, 'lendo', 'começar a ler muda o status');
  assert.equal(p.habito, 'Ler 20 páginas', 'avançar páginas marca o hábito de leitura');
  assert.equal(L.Db.all('HAB_Registros').filter(r => r.HabitoID === hab.ID && r.Data === HOJE).length, 1);
  p = api(L, 'livros.progresso', { ID: l.ID, PaginaAtual: 250 });
  assert.equal(p.Status, 'lido'); assert.equal(p.PaginaAtual, 200); assert.equal(p.Fim, HOJE);
  const d = api(L, 'livros.meta', { meta: 12 });
  assert.equal(d.metaAno, 12);
  assert.equal(d.ano.lidos, 1); assert.equal(d.ano.paginas, 200);
});

test('fotos, contexto do dia e insights da casa', () => {
  const L = load({ today: HOJE, http });
  assert.throws(() => L.Svc.salvarFoto({ dados: 'nao-e-imagem' }), /inválida/);
  assert.throws(() => L.Svc.salvarFoto({ dados: 'data:image/jpeg;base64,' + 'A'.repeat(48100) }), /grande/);
  const f = api(L, 'foto.salvar', { dados: 'data:image/jpeg;base64,AAAA' });
  const r = api(L, 'roupas.salvar', { Tipo: 'Camiseta', Cor: 'Preto', FotoID: f.ID });
  assert.equal(api(L, 'foto.ver', { ids: [f.ID] })[f.ID], 'data:image/jpeg;base64,AAAA');
  api(L, 'roupas.excluir', { ID: r.ID });
  assert.equal(api(L, 'foto.ver', { ids: [f.ID] })[f.ID], undefined, 'excluir a peça apaga a foto');

  api(L, 'casa.item.salvar', { Nome: 'Leite', Quantidade: 0 });
  api(L, 'carro.salvar', { placa: 'AAA0001' });
  const ctx = L.Svc.contextoCasa(HOJE);
  assert.equal(ctx.casaAcabando[0].nome, 'Leite');
  assert.equal(ctx.rodizioHoje.length, 1);
  const titulos = api(L, 'painel').insights.map(i => i.titulo).join(' | ');
  assert.match(titulos, /[Rr]odízio/);
  assert.match(titulos, /[Aa]cab/);
  const ag = L.Svc.agenda ? L.Svc.agenda({ de: HOJE, ate: '2027-03-07' }) : null;
  if (ag) assert.ok(JSON.stringify(ag).indexOf('Rodízio') >= 0 || JSON.stringify(ag).indexOf('rodízio') >= 0);
});

/** Da rua, passando só por portas, chega em quais cômodos? */
function alcancaveis(p) {
  const dono = (x, y) => p.comodos.findIndex(r => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);
  const lig = {};
  const liga = (a, b) => { (lig[a] = lig[a] || new Set()).add(b); (lig[b] = lig[b] || new Set()).add(a); };
  p.segs.filter(s => ['porta', 'portaCorrer', 'passagem'].indexOf(s.tipo) >= 0).forEach(s => {
    for (let j = s.j0; j < s.j1; j++) liga(s.o === 'v' ? dono(s.c - 1, j) : dono(j, s.c - 1), s.o === 'v' ? dono(s.c, j) : dono(j, s.c));
  });
  const visto = new Set([-1]), fila = [-1];
  while (fila.length) (lig[fila.shift()] || []).forEach(x => { if (!visto.has(x)) { visto.add(x); fila.push(x); } });
  visto.delete(-1);
  return visto.size;
}

test('casa em 3D: paredes, portas, janelas e entrada saem da planta; dá para andar por todos os cômodos', () => {
  const L = load({ today: HOJE });
  const c = api(L, 'casa.planta', {});
  const p = L.Casa.planta3d(c.locais);
  assert.equal(p.auto, false, 'a planta pronta já tem portas');
  assert.ok(p.entrada && p.entrada.fora, 'tem porta para a rua');
  assert.equal(alcancaveis(p), 4, 'entra em todos os cômodos pelas portas');
  assert.equal(p.segs.filter(s => s.tipo === 'janela').length, 3);
  assert.ok(p.segs.some(s => s.tipo === 'parede' && s.o === 'v' && s.c === 12), 'parede entre sala e cozinha');
  assert.ok(!p.moveis.some(m => m.movel === 'porta' || m.movel === 'janela'), 'porta e janela não viram móvel');
  const sofa = p.moveis.find(m => m.movel === 'sofa'), cama = p.moveis.find(m => m.movel === 'cama'), pia = p.moveis.find(m => m.movel === 'pia');
  assert.equal(sofa.frente, 'n', 'sofá encostado na parede de baixo olha para a TV');
  assert.equal(cama.frente, 'n');
  assert.equal(pia.frente, 'o', 'pia na parede da direita');
  assert.equal(p.moveis.find(m => m.movel === 'geladeira').frente, 's');

  // casa só com cômodos (sem porta nenhuma): o 3D abre passagens e uma entrada na sala
  const L2 = load({ today: HOJE });
  ['Cozinha|0|0|8|6', 'Sala|8|0|10|6', 'Quarto|0|6|9|7', 'Banheiro|9|6|4|4'].forEach(t => {
    const [Nome, X, Y, Lg, A] = t.split('|');
    api(L2, 'casa.local.salvar', { Tipo: 'comodo', Nome, X: +X, Y: +Y, L: +Lg, A: +A });
  });
  const p2 = L2.Casa.planta3d(api(L2, 'casa').locais);
  assert.equal(p2.auto, true);
  assert.equal(alcancaveis(p2), 4, 'passagens automáticas ligam tudo');
  const sala = p2.comodos.find(r => r.nome === 'Sala');
  const e = p2.entrada;
  assert.ok(e.o === 'v' ? e.c === sala.x1 || e.c === sala.x0 : e.c === sala.y0 || e.c === sala.y1, 'entrada na sala');
  assert.equal(L2.Casa.planta3d([]), null);
});

test('casa em 3D: aberturas tocando na parede, parede fechada, pintura e decoração', () => {
  const L = load({ today: HOJE });
  const ids = {};
  ['Sala|0|0|10|8', 'Cozinha|10|0|6|8', 'Quarto|0|8|10|6'].forEach(t => {
    const [Nome, X, Y, Lg, A] = t.split('|');
    ids[Nome] = api(L, 'casa.local.salvar', { Tipo: 'comodo', Nome, X: +X, Y: +Y, L: +Lg, A: +A }).ID;
  });
  const planta = () => L.Casa.planta3d(api(L, 'casa').locais);
  // parede fechada entre sala e quarto: a passagem automática não abre ali, só entre sala e cozinha
  api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'parede', Nome: 'fechada', X: 0, Y: 8, L: 10, A: 0 });
  let p = planta();
  assert.equal(p.auto, true);
  assert.ok(!p.segs.some(s => s.o === 'h' && s.c === 8 && s.tipo !== 'parede'), 'sala ↔ quarto continua fechada');
  assert.ok(p.segs.some(s => s.o === 'v' && s.c === 10 && s.tipo === 'porta'), 'sala ↔ cozinha abre sozinha');
  assert.equal(alcancaveis(p), 2, 'o quarto fica sem porta');

  // porta de correr fina (A = 0) em cima da linha y = 8: só abre a linha dela, e liga o quarto
  const pc = api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'portaCorrer', Nome: 'correr', X: 3, Y: 8, L: 3, A: 0 });
  assert.equal(api(L, 'casa').locais.find(l => l.ID === pc.ID).A, 0, 'abertura pode ser fina');
  p = planta();
  assert.equal(p.auto, false, 'com uma porta marcada, a regra automática sai');
  const s = p.segs.find(x => x.tipo === 'portaCorrer');
  assert.deepEqual([s.o, s.c, s.j0, s.j1, s.ref], ['h', 8, 3, 6, pc.ID]);
  assert.ok(!p.segs.some(x => x.o === 'v' && x.tipo === 'portaCorrer'), 'não abre parede vertical que cruza a linha');
  assert.deepEqual([s.a, s.b], [ids.Sala, ids.Quarto], 'cada lado sabe o seu cômodo');
  // passagem na borda da sala (rua) vira a entrada
  api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'passagem', Nome: 'entrada', X: 0, Y: 3, L: 0, A: 2 });
  api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'porta', Nome: 'cozinha', X: 10, Y: 3, L: 0, A: 2 });
  p = planta();
  assert.equal(alcancaveis(p), 3);
  assert.deepEqual([p.entrada.o, p.entrada.c, p.entrada.fora], ['v', 0, -1]);
  // arrastar mantém a abertura fina; móvel comum continua com 1 quadrado no mínimo
  const mesa = api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'mesa', Nome: 'mesa', X: 2, Y: 2, L: 2, A: 2, Pai: ids.Sala });
  api(L, 'casa.locais.mover', { locais: [{ ID: pc.ID, X: 4, Y: 8, L: 3, A: 0 }, { ID: mesa.ID, X: 3, Y: 2, L: 0, A: 0 }] });
  const ls = api(L, 'casa').locais;
  assert.deepEqual([ls.find(l => l.ID === pc.ID).X, ls.find(l => l.ID === pc.ID).A], [4, 0]);
  assert.deepEqual([ls.find(l => l.ID === mesa.ID).L, ls.find(l => l.ID === mesa.ID).A], [1, 1]);

  // pintura: piso, paredes, teto e parede de destaque; valor inválido não grava
  api(L, 'casa.local.salvar', { ID: ids.Sala, Tipo: 'comodo', Piso: 'cimento', Parede: '#b9c9b3', Teto: 'azul', Destaque: 'n:#1f3a5f' });
  assert.equal(api(L, 'casa').locais.find(l => l.ID === ids.Sala).Nome, 'Sala', 'pintar não renomeia');
  api(L, 'casa.local.salvar', { ID: mesa.ID, Tipo: 'movel', Nome: 'Mesa nova' });
  const m2 = api(L, 'casa').locais.find(l => l.ID === mesa.ID);
  assert.deepEqual([m2.Movel, m2.Pai], ['mesa', ids.Sala], 'renomear não muda o tipo nem o cômodo');
  p = planta();
  const sala = p.comodos.find(r => r.id === ids.Sala), coz = p.comodos.find(r => r.id === ids.Cozinha);
  assert.deepEqual(JSON.parse(JSON.stringify([sala.piso, sala.parede, sala.teto, sala.destaque])), ['cimento', '#b9c9b3', '', { lado: 'n', cor: '#1f3a5f' }]);
  assert.equal(coz.piso, 'porcelanato', 'cozinha sem escolha: porcelanato');
  assert.equal(p.comodos.find(r => r.id === ids.Quarto).piso, 'madeira');

  // decoração: quadro na parede (encosto = distância até ela), tapete no chão
  api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'quadro', Nome: 'Quadro', X: 4, Y: 0, L: 2, A: 1, Cor: '#b45309', Pai: ids.Sala });
  api(L, 'casa.local.salvar', { Tipo: 'movel', Movel: 'tapete', Nome: 'Tapete', X: 3, Y: 4, L: 4, A: 3, Pai: ids.Sala });
  p = planta();
  const q = p.moveis.find(m => m.movel === 'quadro'), t = p.moveis.find(m => m.movel === 'tapete');
  assert.deepEqual([q.decor, q.naParede, q.frente, q.encosto, q.cor], [true, true, 's', 0, '#b45309']);
  assert.deepEqual([t.decor, t.naParede], [true, false]);
  const tm = api(L, 'casa').tiposMovel;
  assert.ok(tm.tapete.chao && !tm.quadro.guarda && tm.prateleira.guarda);
});
