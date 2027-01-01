/**
 * 29b_SvcEstudos.js — casos de uso de Estudos: disciplinas, notas, faltas, calendário do Moodle,
 * cursos livres, flashcards, cronômetro de foco e a semana de estudo.
 */
function hashTexto_(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

Object.assign(Svc, {
  estudosCfg() { return Object.assign({}, ESTUDO_PADRAO, Db.cfg('estudos', {}) || {}); },

  /** Tudo da tela de Estudos. */
  estudos(p) {
    const hoje = Db.today();
    const avals = Db.all('EST_Avaliacoes'), faltas = Db.all('EST_Faltas'), eventos = Db.all('EST_Eventos');
    const disciplinas = Db.all('EST_Disciplinas').map((d, i) => {
      const av = avals.filter(a => a.DisciplinaID === d.ID).sort((a, b) => ((a.Data || '9') < (b.Data || '9') ? -1 : (a.Data || '9') > (b.Data || '9') ? 1 : (a.CriadoEm < b.CriadoEm ? -1 : 1)));
      const fs = faltas.filter(f => f.DisciplinaID === d.ID).sort((a, b) => (a.Data < b.Data ? 1 : -1));
      return Object.assign({}, d, {
        Cor: d.Cor || CORES_DISCIPLINA[i % CORES_DISCIPLINA.length],
        avaliacoes: av, faltasLista: fs,
        media: Estudos.media(av, d.MediaMin), freq: Estudos.frequencia(d, fs),
        proximos: eventos.filter(e => e.DisciplinaID === d.ID && !e.Feito && e.Data >= hoje).sort((a, b) => (a.Data + a.Hora < b.Data + b.Hora ? -1 : 1)).slice(0, 3)
      });
    }).sort((a, b) => ((a.Status === 'concluida') - (b.Status === 'concluida')) || String(a.Nome).localeCompare(String(b.Nome)));
    const cursos = Db.all('EST_Cursos').map(c => Object.assign({}, c, { pct: U.num(c.HorasTotal) > 0 ? Math.min(100, Math.round(U.num(c.HorasFeitas) / U.num(c.HorasTotal) * 100)) : (c.Status === 'concluido' ? 100 : 0) }))
      .sort((a, b) => ((a.Status === 'concluido') - (b.Status === 'concluido')) || ((a.Prazo || '9') < (b.Prazo || '9') ? -1 : 1));
    const cartoes = Db.all('EST_Cartoes');
    const proximos = eventos.filter(e => !e.Feito && e.Data >= U.addDays(hoje, -3) && e.Data <= U.addDays(hoje, 30)).sort((a, b) => (a.Data + a.Hora < b.Data + b.Hora ? -1 : 1));
    const sessoes = Db.all('EST_Sessoes');
    const semana = U.addDays(hoje, -6);
    const prioridades = Estudos.prioridades({ hoje, disciplinas, eventos, cartoes, cursos });
    const moodle = Db.cfg('moodleIcal', '');
    return {
      hoje, disciplinas, cursos, proximos,
      semEventoDisciplina: eventos.filter(e => !e.DisciplinaID && e.Curso && e.Data >= hoje).map(e => e.Curso).filter((c, i, a) => a.indexOf(c) === i),
      cartoes: { total: cartoes.length, hoje: Estudos.vencidos(cartoes, hoje).length, porDisciplina: disciplinas.map(d => ({ id: d.ID, nome: d.Nome, total: cartoes.filter(c => c.DisciplinaID === d.ID).length, hoje: Estudos.vencidos(cartoes.filter(c => c.DisciplinaID === d.ID), hoje).length })).filter(x => x.total), semDisciplina: cartoes.filter(c => !c.DisciplinaID).length },
      foco: { semanaMin: sessoes.filter(s => s.Data >= semana).reduce((s, x) => s + U.num(x.Minutos), 0), hojeMin: sessoes.filter(s => s.Data === hoje).reduce((s, x) => s + U.num(x.Minutos), 0), recentes: sessoes.sort((a, b) => (a.Data + a.Inicio < b.Data + b.Inicio ? 1 : -1)).slice(0, 8) },
      prioridades: prioridades.filter(x => !x.fundo).slice(0, 8),
      moodle: { ligado: !!moodle, ultima: Db.cfg('moodleUltima', null) },
      notasEmail: Db.cfg('estudosNotasEmail', []) || [],
      cfg: Svc.estudosCfg(),
      plano: p && p.plano === false ? null : Svc.planoEstudos({ prioridades, disciplinas, agoraMin: p && p.agoraMin })
    };
  },

  planoEstudos(p) {
    const hoje = Db.today();
    let turnos = [];
    try { const cfg = Svc.payrollConfig(); turnos = Estudos.turnos(Object.values(Svc.registrosPonto()), cfg.jornadaSemanaMin, hoje); } catch (e) { turnos = []; }
    const disciplinas = (p && p.disciplinas) || Db.all('EST_Disciplinas');
    const itens = (p && p.prioridades) || Estudos.prioridades({ hoje, disciplinas: Svc.estudos({ plano: false }).disciplinas, eventos: Db.all('EST_Eventos'), cartoes: Db.all('EST_Cartoes'), cursos: Db.all('EST_Cursos') });
    const feitoMin = {};
    Db.all('EST_Sessoes').filter(s => s.Data >= hoje).forEach(s => { feitoMin[s.Data] = (feitoMin[s.Data] || 0) + U.num(s.Minutos); });
    return Estudos.plano({ hoje, dias: 7, turnos, aulas: disciplinas.filter(d => d.Status !== 'concluida' && d.Dias && d.HoraIni && d.HoraFim), itens, cfg: Svc.estudosCfg(), feitoMin, agoraMin: p && p.agoraMin !== undefined && p.agoraMin !== null ? U.num(p.agoraMin) : U.hm(String(Db.now()).slice(11, 16)) });  // hoje: só daqui para a frente
  },
  salvarEstudosCfg(p) {
    const atual = Db.cfg('estudos', {}) || {};
    const n = (k, min, max) => { if (p[k] !== undefined && p[k] !== '') atual[k] = U.clamp(Math.round(U.num(p[k])), min, max); };
    n('metaSemanaMin', 30, 60 * 60); n('blocoMin', 15, 180); n('maxBlocosDia', 1, 6); n('sonoMin', 240, 720); n('trajetoMin', 0, 240);
    ['inicioJanela', 'fimJanela', 'acordaMin', 'dormeMin'].forEach(k => { if (p[k] !== undefined && p[k] !== '') { const v = typeof p[k] === 'string' ? U.hm(p[k]) : U.num(p[k]); if (v !== null) atual[k] = U.clamp(v, 0, 1440); } });
    Db.setCfg('estudos', atual);
    return Svc.estudosCfg();
  },

  // ── disciplinas, notas e faltas ─────────────────────────────
  salvarDisciplina(p) {
    const nome = String(p.Nome || '').trim();
    if (!nome) throw new Error('Dê o nome da disciplina.');
    const campos = ['Professor', 'Curso', 'Periodo', 'Dias', 'HoraIni', 'HoraFim', 'Local', 'Link', 'Moodle', 'Cor', 'Status', 'Obs'];
    const reg = { Nome: nome };
    campos.forEach(k => { if (p[k] !== undefined) reg[k] = String(p[k] || '').trim(); });
    ['MediaMin', 'AulasTotal', 'FreqMin', 'FaltasMax'].forEach(k => { if (p[k] !== undefined) reg[k] = p[k] === '' ? '' : U.num(p[k]); });
    if (reg.Dias !== undefined) reg.Dias = Estudos.diasDe(reg.Dias).map(d => DIAS_SEMANA[d]).join(',');
    if (p.ID) return Db.update('EST_Disciplinas', p.ID, reg);
    const n = Db.all('EST_Disciplinas').length;
    const d = Db.insert('EST_Disciplinas', Object.assign({ Status: 'ativa', MediaMin: 6, FreqMin: 75, Cor: CORES_DISCIPLINA[n % CORES_DISCIPLINA.length] }, reg));
    // eventos do Moodle que ainda não tinham disciplina
    Db.all('EST_Eventos').filter(e => !e.DisciplinaID).forEach(e => { if (Estudos.casarDisciplina(e.Curso, e.Titulo, [d])) Db.update('EST_Eventos', e.ID, { DisciplinaID: d.ID }); });
    return d;
  },
  excluirDisciplina(p) {
    ['EST_Avaliacoes', 'EST_Faltas'].forEach(t => Db.removeWhere(t, r => r.DisciplinaID === p.ID));
    ['EST_Eventos', 'EST_Cartoes', 'EST_Sessoes'].forEach(t => Db.all(t).filter(r => r.DisciplinaID === p.ID).forEach(r => Db.update(t, r.ID, { DisciplinaID: '' })));
    return Db.remove('EST_Disciplinas', p.ID);
  },
  salvarAvaliacao(p) {
    if (!p.DisciplinaID && !p.ID) throw new Error('Escolha a disciplina.');
    const nome = String(p.Nome || '').trim();
    if (!nome) throw new Error('Dê um nome para a avaliação (ex.: AV1, Trabalho).');
    const max = U.num(p.NotaMax) || 10;
    const nota = p.Nota === undefined || p.Nota === null || String(p.Nota).trim() === '' ? '' : U.num(String(p.Nota).replace(',', '.'));
    if (nota !== '' && (nota < 0 || nota > max)) throw new Error('A nota vai de 0 a ' + max + '.');
    const reg = { Nome: nome, Peso: p.Peso === '' || p.Peso === undefined || p.Peso === null || String(p.Peso).trim() === '' ? '' : U.num(String(p.Peso).replace(',', '.')), Nota: nota === '' ? '' : String(nota), NotaMax: max, Data: U.toIso(p.Data) || '' };
    if (p.ID) return Db.update('EST_Avaliacoes', p.ID, reg);
    return Db.insert('EST_Avaliacoes', Object.assign({ DisciplinaID: p.DisciplinaID, Origem: p.Origem || 'manual' }, reg));
  },
  excluirAvaliacao(p) { return Db.remove('EST_Avaliacoes', p.ID); },
  marcarFalta(p) {
    if (!p.DisciplinaID) throw new Error('Escolha a disciplina.');
    return Db.insert('EST_Faltas', { DisciplinaID: p.DisciplinaID, Data: U.toIso(p.Data) || Db.today(), Qtd: U.num(p.Qtd) || 1, Obs: p.Obs || '' });
  },
  excluirFalta(p) { return Db.remove('EST_Faltas', p.ID); },

  /** Notas lidas de um texto, PDF ou print (boletim, e-mail do Moodle). Não grava: a tela mostra para conferir. */
  lerNotas(p) {
    const disciplinas = Db.all('EST_Disciplinas').filter(d => d.Status !== 'concluida');
    const temIa = typeof Ai !== 'undefined' && Ai.chave && Ai.chave();
    if (p.arquivo && !temIa) throw new Error('Para ler PDF ou print, ligue a IA: adicione a sua chave GEMINI_API_KEY em Configurações do projeto → Propriedades do script. Sem ela, cole o texto do boletim.');
    if (temIa && (p.arquivo || p.texto)) {
      const sistema = 'Você extrai notas de boletins e e-mails acadêmicos. Responda APENAS um JSON: {"notas":[{"disciplina":"nome como aparece","avaliacao":"AV1, Prova 2, Trabalho…","nota":7.5,"max":10,"peso":null}]}. Ignore médias finais calculadas e frequência. Use ponto decimal. Disciplinas conhecidas: ' + disciplinas.map(d => d.Nome).join('; ');
      const txt = Ai.chamar(sistema, p.texto || 'Leia as notas deste arquivo.', 1500, p.arquivo ? { mime: p.arquivo.mime, dados: p.arquivo.dados } : null);
      let js = {};
      try { js = JSON.parse(String(txt).replace(/^```(?:json)?|```$/gm, '').trim()); } catch (e) { const m = /\{[\s\S]*\}/.exec(String(txt)); try { js = m ? JSON.parse(m[0]) : {}; } catch (e2) { js = {}; } }
      const linhas = (js.notas || []).map(n => {
        const d = Estudos.casarDisciplina(n.disciplina, n.disciplina, disciplinas);
        return { disciplinaId: d ? d.ID : '', disciplina: d ? d.Nome : String(n.disciplina || ''), avaliacao: String(n.avaliacao || 'Nota'), nota: U.num(n.nota), max: U.num(n.max) || 10, peso: n.peso === null || n.peso === undefined ? '' : U.num(n.peso) };
      }).filter(n => n.nota >= 0 && n.nota <= n.max);
      return { linhas, ia: true };
    }
    return { linhas: Estudos.lerNotasTexto(p.texto, disciplinas), ia: false };
  },
  /** Grava as notas conferidas: atualiza a avaliação de mesmo nome ou cria. */
  aplicarNotas(p) {
    let novas = 0, atualizadas = 0;
    (p.linhas || []).forEach(l => {
      if (!l.disciplinaId) return;
      const ex = Db.all('EST_Avaliacoes').find(a => a.DisciplinaID === l.disciplinaId && U.fold(a.Nome) === U.fold(l.avaliacao));
      const reg = { Nota: String(U.num(l.nota)), NotaMax: U.num(l.max) || 10 };
      if (l.peso !== '' && l.peso !== undefined && l.peso !== null) reg.Peso = U.num(l.peso);
      if (ex) { Db.update('EST_Avaliacoes', ex.ID, reg); atualizadas++; }
      else { Db.insert('EST_Avaliacoes', Object.assign({ DisciplinaID: l.disciplinaId, Nome: l.avaliacao, Peso: '', Data: '', Origem: p.origem || 'importado' }, reg)); novas++; }
    });
    return { novas, atualizadas };
  },

  // ── Moodle ──────────────────────────────────────────────────
  moodleConfig(p) {
    const url = String(p.url || '').trim();
    if (url && !/^https:\/\/.+/i.test(url)) throw new Error('Cole o link que o Moodle mostra em Calendário → Exportar calendário → Obter URL do calendário (começa com https://).');
    Db.setCfg('moodleIcal', url);
    if (!url) { Db.setCfg('moodleUltima', null); return { ligado: false }; }
    return Svc.moodleSincronizar();
  },
  /** Busca o calendário do Moodle e atualiza provas, entregas e aulas. Também roda na rotina diária. */
  moodleSincronizar(p) {
    const url = Db.cfg('moodleIcal', '');
    const texto = p && p.texto;  // .ics colado/enviado (sem link)
    if (!url && !texto) throw new Error('Ligue o Moodle primeiro (link do calendário).');
    let ics = texto;
    if (!ics) {
      const [r] = Http.getAll([url]);
      if (!r || r.code !== 200 || !/BEGIN:VCALENDAR/.test(r.text || '')) {
        const out = { ok: false, erro: r && r.code === 200 ? 'O link não devolveu um calendário. Gere de novo no Moodle.' : 'O Moodle não respondeu (código ' + (r ? r.code : '?') + ').', em: Db.now() };
        Db.setCfg('moodleUltima', out);
        throw new Error(out.erro);
      }
      ics = r.text;
    }
    const evs = Estudos.ical(ics);
    const hoje = Db.today();
    const disciplinas = Db.all('EST_Disciplinas');
    const existentes = {};
    Db.all('EST_Eventos').filter(e => e.Origem === 'moodle').forEach(e => { existentes[e.ID] = e; });
    let novos = 0, mudou = 0;
    const vistos = {};
    evs.forEach(e => {
      const id = 'md' + hashTexto_(e.uid);
      vistos[id] = true;
      const d = Estudos.casarDisciplina(e.curso, e.titulo + ' ' + e.descricao, disciplinas);
      const reg = { UID: e.uid, Curso: e.curso, Titulo: e.titulo, Tipo: e.tipo, Data: e.data, Hora: e.hora, Fim: e.fim, Link: e.link, Origem: 'moodle', AtualizadoEm: Db.now() };
      const ex = existentes[id];
      if (!ex) { Db.insert('EST_Eventos', Object.assign({ ID: id, DisciplinaID: d ? d.ID : '', Feito: false }, reg)); novos++; return; }
      if (['Titulo', 'Tipo', 'Data', 'Hora', 'Curso', 'Link'].some(k => String(ex[k] || '') !== String(reg[k] || ''))) {
        if (!ex.DisciplinaID && d) reg.DisciplinaID = d.ID;
        Db.update('EST_Eventos', id, reg); mudou++;
      }
    });
    // saiu do calendário (cancelado ou adiado para outro dia): só os que ainda não passaram
    let removidos = 0;
    Object.keys(existentes).forEach(id => { if (!vistos[id] && existentes[id].Data >= hoje) { Db.remove('EST_Eventos', id); removidos++; } });
    const out = { ok: true, eventos: evs.length, novos, atualizados: mudou, removidos, em: Db.now() };
    Db.setCfg('moodleUltima', out);
    return out;
  },
  salvarEventoEstudo(p) {
    if (p.ID && p.Feito !== undefined && Object.keys(p).length <= 2) return Db.update('EST_Eventos', p.ID, { Feito: !!p.Feito });
    const titulo = String(p.Titulo || '').trim();
    if (!titulo) throw new Error('Dê um título (ex.: Prova de Cálculo).');
    const reg = { Titulo: titulo, Tipo: p.Tipo || Estudos.tipoEvento(titulo), Data: U.toIso(p.Data), Hora: p.Hora || '', DisciplinaID: p.DisciplinaID || '', Link: p.Link || '', AtualizadoEm: Db.now() };
    if (!reg.Data) throw new Error('Informe a data.');
    if (p.ID) return Db.update('EST_Eventos', p.ID, reg);
    return Db.insert('EST_Eventos', Object.assign({ Feito: false, Origem: 'manual', UID: '', Curso: '', Fim: '' }, reg));
  },
  excluirEventoEstudo(p) { return Db.remove('EST_Eventos', p.ID); },

  // ── cursos livres ───────────────────────────────────────────
  salvarCurso(p) {
    const nome = String(p.Nome || '').trim();
    // editar só as horas (ou o status) não exige o nome de novo
    if (!nome && !(p.ID && p.Nome === undefined)) throw new Error('Dê o nome do curso.');
    const reg = nome ? { Nome: nome } : {};
    ['Plataforma', 'Link', 'Status', 'Obs'].forEach(k => { if (p[k] !== undefined) reg[k] = String(p[k] || '').trim(); });
    ['HorasTotal', 'HorasFeitas'].forEach(k => { if (p[k] !== undefined) reg[k] = U.num(String(p[k]).replace(',', '.')); });
    if (p.Prazo !== undefined) reg.Prazo = U.toIso(p.Prazo) || '';
    // bateu a carga horária: concluído (também quando só as horas mudaram)
    const atual = p.ID ? Db.all('EST_Cursos').find(c => c.ID === p.ID) || {} : {};
    const tot = reg.HorasTotal !== undefined ? reg.HorasTotal : U.num(atual.HorasTotal), feitas = reg.HorasFeitas !== undefined ? reg.HorasFeitas : U.num(atual.HorasFeitas);
    if (tot && feitas >= tot && !p.Status && atual.Status !== 'concluido') reg.Status = 'concluido';
    if (p.ID) return Db.update('EST_Cursos', p.ID, reg);
    return Db.insert('EST_Cursos', Object.assign({ Status: 'andamento', HorasFeitas: 0, DocID: '' }, reg));
  },
  excluirCurso(p) { return Db.remove('EST_Cursos', p.ID); },
  /** Curso concluído: o certificado vira um item em Documentos (o anexo vai por lá). */
  certificadoCurso(p) {
    const c = Db.all('EST_Cursos').find(x => x.ID === p.ID);
    if (!c) throw new Error('Curso não encontrado.');
    if (c.DocID && Db.all('DOC_Itens').some(d => d.ID === c.DocID)) return { doc: c.DocID, existia: true };
    const d = Svc.salvarDocumento({ Nome: 'Certificado: ' + c.Nome, Tipo: 'Certificado', Obs: [c.Plataforma, c.HorasTotal ? c.HorasTotal + ' h' : ''].filter(Boolean).join(' · ') });
    Db.update('EST_Cursos', c.ID, { DocID: d.ID, Status: 'concluido' });
    return { doc: d.ID, existia: false };
  },

  // ── flashcards ──────────────────────────────────────────────
  flashcards(p) {
    const hoje = Db.today();
    let lista = Db.all('EST_Cartoes');
    if (p && p.disciplina) lista = lista.filter(c => (p.disciplina === 'sem' ? !c.DisciplinaID : c.DisciplinaID === p.disciplina));
    if (p && p.revisar) lista = Estudos.vencidos(lista, hoje).sort((a, b) => ((a.Proxima || '') < (b.Proxima || '') ? -1 : 1));
    return lista;
  },
  salvarFlashcard(p) {
    const frente = String(p.Frente || '').trim(), verso = String(p.Verso || '').trim();
    if (!frente || !verso) throw new Error('Preencha a pergunta e a resposta.');
    const reg = { Frente: frente, Verso: verso, DisciplinaID: p.DisciplinaID || '' };
    if (p.ID) return Db.update('EST_Cartoes', p.ID, reg);
    return Db.insert('EST_Cartoes', Object.assign({ Facilidade: 2.5, Intervalo: 0, Repeticoes: 0, Proxima: Db.today(), Ultima: '' }, reg));
  },
  /** Vários de uma vez: uma linha por cartão, "pergunta :: resposta" (ou separado por tab/ponto e vírgula). */
  importarFlashcards(p) {
    let n = 0;
    String(p.texto || '').split(/\r?\n/).forEach(l => {
      const m = l.split(/\s*(?:::|\t|;|\s=\s)\s*/);
      if (m.length >= 2 && m[0].trim() && m.slice(1).join(' ').trim()) { Svc.salvarFlashcard({ Frente: m[0], Verso: m.slice(1).join(' '), DisciplinaID: p.DisciplinaID || '' }); n++; }
    });
    if (!n) throw new Error('Nenhuma linha no formato "pergunta :: resposta".');
    return { criados: n };
  },
  revisarFlashcard(p) {
    const c = Db.all('EST_Cartoes').find(x => x.ID === p.ID);
    if (!c) throw new Error('Cartão não encontrado.');
    return Db.update('EST_Cartoes', c.ID, Estudos.revisar(c, p.resposta, Db.today()));
  },
  excluirFlashcard(p) { return Db.remove('EST_Cartoes', p.ID); },

  // ── foco ────────────────────────────────────────────────────
  /** Sessão de foco terminada: guarda, soma no curso e marca o hábito de estudar. */
  salvarSessaoEstudo(p) {
    const min = Math.round(U.num(p.Minutos));
    if (min < 1) throw new Error('Sessão muito curta.');
    const data = U.toIso(p.Data) || Db.today();
    const s = Db.insert('EST_Sessoes', { Data: data, Inicio: p.Inicio || '', Minutos: min, DisciplinaID: p.DisciplinaID || '', CursoID: p.CursoID || '', Obs: p.Obs || '' });
    if (p.CursoID) {
      const c = Db.all('EST_Cursos').find(x => x.ID === p.CursoID);
      if (c) Db.update('EST_Cursos', c.ID, { HorasFeitas: Math.round((U.num(c.HorasFeitas) + min / 60) * 100) / 100 });
    }
    let habito = null;
    if (min >= 10) {
      let h = Db.all('HAB_Habitos').find(x => x.ID === Db.cfg('estudosHabito', ''));
      if (!h) h = Db.all('HAB_Habitos').find(x => x.Ativo !== false && /estud/.test(U.fold(x.Nome)));
      if (!h) h = Svc.salvarHabito({ Nome: 'Estudar', Icone: '📚', MetaSemana: 5, Ordem: Db.all('HAB_Habitos').length + 1 });
      Db.setCfg('estudosHabito', h.ID);
      Svc.marcarHabito({ ID: h.ID, Data: data, feito: true });
      habito = h.Nome;
    }
    return { sessao: s, habito };
  },
  excluirSessaoEstudo(p) { return Db.remove('EST_Sessoes', p.ID); },

  /** IA: o que revisar e como, a partir das notas, entregas e do plano da semana. */
  estudosIa() {
    if (typeof Ai === 'undefined' || !Ai.chave || !Ai.chave()) throw new Error('Ligue a IA: adicione a sua chave GEMINI_API_KEY em Configurações do projeto → Propriedades do script, para receber sugestões escritas. As prioridades acima já valem sem ela.');
    const e = Svc.estudos({ plano: false });
    const ctx = {
      hoje: e.hoje,
      disciplinas: e.disciplinas.filter(d => d.Status !== 'concluida').map(d => ({ nome: d.Nome, media: d.media.media, precisa: d.media.precisa, situacao: d.media.situacao, faltas: d.freq.faltas, limiteFaltas: d.freq.limite, notas: d.avaliacoes.map(a => a.Nome + ': ' + (Estudos.temNota(a) ? a.Nota + '/' + (a.NotaMax || 10) : 'pendente') + (a.Peso ? ' (peso ' + a.Peso + ')' : '')) })),
      proximos: e.proximos.filter(x => x.Data >= e.hoje).slice(0, 12).map(x => x.Data + ' ' + x.Tipo + ': ' + x.Titulo),
      cursos: e.cursos.filter(c => c.Status !== 'concluido').map(c => c.Nome + ' ' + c.pct + '%' + (c.Prazo ? ' até ' + c.Prazo : '')),
      flashcardsHoje: e.cartoes.hoje, focoSemanaMin: e.foco.semanaMin
    };
    const texto = Ai.chamar('Você é um tutor de estudos prático para um estudante que trabalha. Considere o turno e o sono que vêm nos dados. Em português do Brasil e em Markdown curto: 1) o que revisar primeiro e por quê (no máximo 4 itens), 2) como estudar cada um em blocos de 50 minutos (técnicas concretas: questões, resumo ativo, flashcards), 3) um alerta se houver risco de reprovação por nota ou falta. Não invente notas nem datas.',
      JSON.stringify(ctx), 900);
    return { texto };
  }
});
