/**
 * 26_SvcCasa.js — casos de uso de casa (mapa e inventário), guarda-roupa, livros, carro, lugares e viagens.
 * Fotos: miniatura (data URL ~ 10–40 KB) na tabela FOTOS, carregada sob demanda (foto.ver).
 * Clima: Open-Meteo (sem chave), pela cidade em CFG 'local'.
 */
Object.assign(Svc, {
  // ── Fotos ──────────────────────────────────────────────────
  salvarFoto(p) {
    const d = String(p.dados || '');
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(d)) throw new Error('Foto inválida.');
    if (d.length > 48000) throw new Error('Foto grande demais (a miniatura passa de 48 KB).');
    return { ID: Db.insert('FOTOS', { Dados: d }).ID };
  },
  verFotos(p) {
    const ids = {};
    (p.ids || []).forEach(i => { ids[i] = true; });
    const out = {};
    Db.all('FOTOS').forEach(f => { if (ids[f.ID]) out[f.ID] = f.Dados; });
    return out;
  },
  removerFoto(id) { if (id) { try { Db.remove('FOTOS', id); } catch (e) { /* já foi */ } } },

  // ── Clima (Open-Meteo) ────────────────────────────────────
  localCasa() { return Db.cfg('local', {}) || {}; },
  salvarCidade(p) {
    const nome = String(p.cidade || '').trim();
    if (!nome) { Db.setCfg('local', {}); return {}; }
    const g = Svc.geocodificar(nome);
    if (!g) throw new Error('Não achei a cidade “' + nome + '”.');
    Db.setCfg('local', g);
    return g;
  },
  geocodificar(nome) {
    return Mercado.cache('geo:' + U.fold(nome), 86400, () => {
      const [r] = Http.getAll(['https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(String(nome).split(',')[0].trim()) + '&count=1&language=pt&format=json']);
      if (!r || r.code !== 200) return null;
      const j = JSON.parse(r.text || '{}'), x = (j.results || [])[0];
      return x ? { cidade: x.name + (x.admin1 ? ', ' + x.admin1 : '') + (x.country_code && x.country_code !== 'BR' ? ' (' + x.country_code + ')' : ''), lat: x.latitude, lon: x.longitude, pais: x.country_code || '' } : null;
    });
  },
  /** Previsão diária (até 16 dias) do lugar: [{data, max, min, chuva}]. */
  previsao(lugar) {
    if (!lugar || lugar.lat === undefined) return null;
    return Mercado.cache('clima:' + lugar.lat + ',' + lugar.lon + ':' + Db.today(), 10800, () => {
      const [r] = Http.getAll(['https://api.open-meteo.com/v1/forecast?latitude=' + lugar.lat + '&longitude=' + lugar.lon + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16']);
      if (!r || r.code !== 200) return null;
      const d = (JSON.parse(r.text || '{}').daily) || {};
      return (d.time || []).map((t, i) => ({ data: t, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], chuva: (d.precipitation_probability_max || [])[i] }));
    });
  },
  climaHoje() {
    try { const p = Svc.previsao(Svc.localCasa()); return p ? p.find(x => x.data === Db.today()) || p[0] : null; } catch (e) { return null; }
  },

  // ── Casa: mapa e inventário ────────────────────────────────
  casa() {
    const hoje = Db.today();
    const locais = Db.all('CASA_Locais').sort((a, b) => U.num(a.Ordem) - U.num(b.Ordem));
    const nomeLocal = {};
    locais.forEach(l => { nomeLocal[l.ID] = l.Nome; });
    const evs = Db.all('CASA_Eventos');
    const naLista = {};
    Db.all('LIFE_Itens').filter(i => i.Modulo === 'compras' && !i.Feito && i.CasaID).forEach(i => { naLista[i.CasaID] = i.ID; });
    const itens = Db.all('CASA_Itens').filter(i => i.Ativo !== false).map(i => Object.assign({}, i, {
      sit: Casa.situacao(i, evs, hoje), local: nomeLocal[i.LocalID] || '', medida: Casa.medida(i), naLista: !!naLista[i.ID],
      porUnidade: Casa.precoPorUnidade(i.Preco, i.Tamanho, i.Unidade),
      eventos: evs.filter(e => e.ItemID === i.ID).sort((a, b) => (a.Data < b.Data ? 1 : -1)).slice(0, 6)
    })).sort((a, b) => (a.sit.comprar === b.sit.comprar ? String(a.Nome).localeCompare(String(b.Nome)) : a.sit.comprar ? -1 : 1));
    const contagem = {};
    itens.forEach(i => { contagem[i.LocalID] = (contagem[i.LocalID] || 0) + 1; });
    Db.all('ROUPAS').filter(r => r.Ativo !== false && r.LocalID).forEach(r => { contagem[r.LocalID] = (contagem[r.LocalID] || 0) + 1; });
    Db.all('LIVROS').filter(l => l.LocalID).forEach(l => { contagem[l.LocalID] = (contagem[l.LocalID] || 0) + 1; });
    return {
      hoje, locais: locais.map(l => Object.assign({}, l, { qtd: contagem[l.ID] || 0, alerta: itens.some(i => i.LocalID === l.ID && i.sit.status !== 'ok') })),
      itens, tiposMovel: TIPOS_MOVEL, pisos: PISOS_CASA, unidades: UNIDADES_CASA, categorias: CATEGORIAS_CASA, planta: Casa.planta3d(locais),
      resumo: { total: itens.length, acabando: itens.filter(i => i.sit.comprar).length, vencendo: itens.filter(i => i.sit.status === 'vencendo').length, foraDaLista: itens.filter(i => i.sit.comprar && !i.naLista).length }
    };
  },

  salvarLocal(p) {
    const tipo = p.Tipo === 'movel' ? 'movel' : 'comodo';
    // editando: só muda o que veio (pintar não pode renomear nem tirar do cômodo)
    const atual = p.ID ? Db.all('CASA_Locais').find(l => l.ID === p.ID) || null : null;
    const reg = { Tipo: tipo };
    if (!atual || p.Movel !== undefined) reg.Movel = tipo === 'movel' ? (TIPOS_MOVEL[p.Movel] ? p.Movel : 'outro') : '';
    if (!atual || p.Nome !== undefined) reg.Nome = String(p.Nome || (tipo === 'movel' ? (TIPOS_MOVEL[reg.Movel || (atual || {}).Movel] || TIPOS_MOVEL.outro).nome : 'Cômodo')).trim();
    if (!atual || p.Pai !== undefined) reg.Pai = tipo === 'movel' ? (p.Pai || '') : '';
    // abertura na parede pode ser fina (L ou A = 0: fica só em cima da linha)
    const fina = tipo === 'movel' && (TIPOS_MOVEL[reg.Movel !== undefined ? reg.Movel : (atual || {}).Movel] || {}).estrutura;
    ['X', 'Y', 'L', 'A'].forEach(k => { if (p[k] !== undefined && p[k] !== '') reg[k] = Math.max(k === 'L' || k === 'A' ? (fina ? 0 : 1) : 0, Math.round(U.num(p[k]))); });
    if (p.Cor !== undefined) reg.Cor = p.Cor;
    // acabamento do cômodo no 3D: piso, cor das paredes, do teto e a parede de destaque ("n:#cor")
    if (tipo === 'comodo') {
      if (p.Piso !== undefined) reg.Piso = PISOS_CASA[p.Piso] ? p.Piso : '';
      ['Parede', 'Teto'].forEach(k => { if (p[k] !== undefined) reg[k] = /^#[0-9a-f]{6}$/i.test(String(p[k])) ? String(p[k]) : ''; });
      if (p.Destaque !== undefined) reg.Destaque = /^[nslo]:#[0-9a-f]{6}$/i.test(String(p.Destaque)) ? String(p.Destaque) : '';
    }
    if (p.Obs !== undefined) reg.Obs = p.Obs;
    if (p.ID) return Db.update('CASA_Locais', p.ID, reg);
    return Db.insert('CASA_Locais', Object.assign({ X: 0, Y: 0, L: tipo === 'movel' ? 2 : 6, A: tipo === 'movel' ? 2 : 5, Ordem: Db.all('CASA_Locais').length }, reg));
  },
  /** Vários de uma vez (arrastar no mapa). */
  moverLocais(p) {
    const atuais = {}; Db.all('CASA_Locais').forEach(l => { atuais[l.ID] = l; });
    (p.locais || []).forEach(l => {
      const min = (TIPOS_MOVEL[(atuais[l.ID] || {}).Movel] || {}).estrutura ? 0 : 1;   // abertura pode ser fina
      const o = { X: Math.round(U.num(l.X)), Y: Math.round(U.num(l.Y)), L: Math.max(min, Math.round(U.num(l.L))), A: Math.max(min, Math.round(U.num(l.A))) };
      if (!o.L && !o.A) o.A = 1;
      if (l.Pai !== undefined) o.Pai = l.Pai;
      Db.update('CASA_Locais', l.ID, o);
    });
    return { ok: true };
  },
  excluirLocal(p) {
    const filhos = Db.all('CASA_Locais').filter(l => l.Pai === p.ID).map(l => l.ID);
    const ids = [p.ID].concat(filhos);
    ['CASA_Itens', 'ROUPAS', 'LIVROS'].forEach(t => Db.all(t).filter(x => ids.indexOf(x.LocalID) >= 0).forEach(x => Db.update(t, x.ID, { LocalID: '' })));
    Db.removeWhere('CASA_Locais', l => ids.indexOf(l.ID) >= 0);
    return { removidos: ids.length };
  },
  plantaInicial() {
    if (Db.all('CASA_Locais').length) throw new Error('A casa já tem cômodos. Edite no mapa.');
    const ids = {};
    Casa.plantaInicial().forEach((x, i) => {
      const reg = Db.insert('CASA_Locais', { Nome: x.Nome, Tipo: x.Tipo, Movel: x.Movel || '', Pai: x.pai ? ids[x.pai] : '', X: x.X, Y: x.Y, L: x.L, A: x.A, Cor: x.Cor || '', Ordem: i });
      if (x.ref) ids[x.ref] = reg.ID;
    });
    return Svc.casa();
  },

  salvarItemCasa(p) {
    const nome = String(p.Nome || '').trim();
    if (!nome) throw new Error('Informe o nome do item.');
    const reg = {
      Nome: nome, Categoria: p.Categoria || 'Outros', LocalID: p.LocalID || '', Unidade: UNIDADES_CASA[p.Unidade] ? p.Unidade : 'un',
      Tamanho: U.num(p.Tamanho) || '', Minimo: U.num(p.Minimo) || 0, Antecedencia: U.num(p.Antecedencia) || 5, DuracaoDias: U.num(p.DuracaoDias) || '',
      Validade: U.toIso(p.Validade) || '', Preco: U.round2(U.num(p.Preco)) || '', Marca: p.Marca || '', Obs: p.Obs || '', AutoLista: p.AutoLista !== false, Ativo: true
    };
    if (p.FotoID !== undefined) reg.FotoID = p.FotoID;
    const ant = p.ID ? Db.all('CASA_Itens').find(i => i.ID === p.ID) : null;
    if (!ant || (p.Quantidade !== undefined && U.num(p.Quantidade) !== Casa.situacao(ant, Db.all('CASA_Eventos'), Db.today()).estoque)) {
      reg.Quantidade = Math.max(0, U.num(p.Quantidade));
      reg.AjusteEm = Db.now();
    }
    if (ant && ant.FotoID && p.FotoID !== undefined && p.FotoID !== ant.FotoID) Svc.removerFoto(ant.FotoID);
    const it = ant ? Db.update('CASA_Itens', ant.ID, reg) : Db.insert('CASA_Itens', reg);
    Svc.conferirLista(it);
    return it;
  },
  excluirItemCasa(p) {
    const it = Db.all('CASA_Itens').find(i => i.ID === p.ID);
    if (it) Svc.removerFoto(it.FotoID);
    Db.removeWhere('CASA_Eventos', e => e.ItemID === p.ID);
    return Db.remove('CASA_Itens', p.ID);
  },

  /** abriu / acabou / entrou. Acabou e o estoque baixou: vai para a lista (se o item deixa). */
  eventoCasa(p) {
    const it = Db.all('CASA_Itens').find(i => i.ID === p.ID);
    if (!it) throw new Error('Item não encontrado.');
    const tipo = ['abriu', 'acabou', 'entrou'].indexOf(p.Tipo) >= 0 ? p.Tipo : 'acabou';
    const ev = Db.insert('CASA_Eventos', { ItemID: it.ID, Data: U.toIso(p.Data) || Db.today(), Tipo: tipo, Qtd: U.num(p.Qtd) || 1, Obs: p.Obs || '' });
    const sit = Casa.situacao(it, Db.all('CASA_Eventos'), Db.today());
    const lista = Svc.conferirLista(it, sit);
    return { evento: ev, sit, foiParaLista: lista };
  },
  excluirEventoCasa(p) { return Db.remove('CASA_Eventos', p.ID); },

  /** Item que vai acabar entra na lista de compras (uma vez: não duplica enquanto estiver aberto). */
  conferirLista(it, sit) {
    if (!it || it.AutoLista === false) return false;
    sit = sit || Casa.situacao(it, Db.all('CASA_Eventos'), Db.today());
    if (!sit.comprar) return false;
    if (Db.all('LIFE_Itens').some(i => i.Modulo === 'compras' && !i.Feito && i.CasaID === it.ID)) return false;
    Svc.salvarItem({ Modulo: 'compras', Titulo: it.Nome + (Casa.medida(it) ? ' ' + Casa.medida(it) : ''), Valor: U.num(it.Preco) || '', CasaID: it.ID, Detalhe: sit.status === 'acabou' ? 'acabou em casa' : 'acaba em ~' + sit.diasParaAcabar + ' dia(s)' });
    return true;
  },
  listaCasa() {
    let n = 0;
    Db.all('CASA_Itens').filter(i => i.Ativo !== false).forEach(i => { if (Svc.conferirLista(i)) n++; });
    return { adicionados: n };
  },
  /** Compra marcada com CasaID: entra no estoque (desmarcar desfaz). */
  compraParaCasa(compra, feito) {
    if (!compra || !compra.CasaID) return;
    const id = 'ent|' + compra.ID;
    const ex = Db.all('CASA_Eventos').find(e => e.ID === id);
    if (feito && !ex) Db.insert('CASA_Eventos', { ID: id, ItemID: compra.CasaID, Data: Db.today(), Tipo: 'entrou', Qtd: 1, Obs: 'comprado (lista)' });
    if (!feito && ex) Db.remove('CASA_Eventos', id);
    if (feito && U.num(compra.Valor) > 0) { try { Db.update('CASA_Itens', compra.CasaID, { Preco: U.round2(U.num(compra.Valor)) }); } catch (e) { /* item apagado */ } }
  },
  /** Acha o item pelo nome (texto livre). */
  acharItemCasa(nome) {
    const n = U.fold(nome).replace(/\b(o|a|os|as|de|da|do|meu|minha)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!n) return null;
    const itens = Db.all('CASA_Itens').filter(i => i.Ativo !== false);
    return itens.find(i => U.fold(i.Nome) === n) || itens.find(i => U.fold(i.Nome).indexOf(n) === 0) || itens.find(i => U.fold(i.Nome).indexOf(n) >= 0) || itens.find(i => n.indexOf(U.fold(i.Nome)) >= 0) || null;
  },

  // ── Guarda-roupa ───────────────────────────────────────────
  roupas() {
    const hoje = Db.today();
    const pecas = Db.all('ROUPAS').filter(r => r.Ativo !== false).map(r => Object.assign({}, r, { grupo: Look.grupo(r.Tipo) }));
    const porGrupo = {};
    pecas.forEach(p => { porGrupo[p.grupo] = (porGrupo[p.grupo] || 0) + (U.num(p.Quantidade) || 1); });
    return { pecas, porGrupo, paradas: Look.paradas(pecas, hoje).map(p => p.ID), ocasioes: OCASIOES, looks: (Db.cfg('looks', []) || []).slice(-10).reverse(), clima: Svc.climaHoje(), local: Svc.localCasa() };
  },
  salvarRoupa(p) {
    const tipo = String(p.Tipo || '').trim();
    if (!tipo) throw new Error('Informe o tipo (camiseta, calça, tênis…).');
    const reg = { Nome: String(p.Nome || '').trim() || (tipo + (p.Cor ? ' ' + p.Cor : '')), Tipo: tipo, Cor: p.Cor || '', Estilo: p.Estilo || 'casual', Estacao: p.Estacao || 'todas', Quantidade: Math.max(1, U.num(p.Quantidade) || 1), Tamanho: p.Tamanho || '', Marca: p.Marca || '', LocalID: p.LocalID || '', Obs: p.Obs || '', Ativo: true };
    if (p.FotoID !== undefined) reg.FotoID = p.FotoID;
    if (p.ID) {
      const ant = Db.all('ROUPAS').find(r => r.ID === p.ID);
      if (ant && ant.FotoID && p.FotoID !== undefined && p.FotoID !== ant.FotoID) Svc.removerFoto(ant.FotoID);
      return Db.update('ROUPAS', p.ID, reg);
    }
    return Db.insert('ROUPAS', Object.assign({ Usos: 0 }, reg));
  },
  excluirRoupa(p) {
    const r = Db.all('ROUPAS').find(x => x.ID === p.ID);
    if (r) Svc.removerFoto(r.FotoID);
    return Db.remove('ROUPAS', p.ID);
  },

  /** Look do dia: regras (ocasião, clima, rodízio de peças) e, com a IA ligada, a escolha dela entre as peças. */
  sugerirLook(p) {
    p = p || {};
    const pecas = Db.all('ROUPAS').filter(r => r.Ativo !== false);
    if (!pecas.length) throw new Error('Cadastre as suas roupas em Guarda-roupa para eu montar o look.');
    const clima = Svc.climaHoje();
    const ctx = { ocasiao: OCASIOES[p.ocasiao] ? p.ocasiao : 'casual', tempMax: clima ? clima.max : null, chuva: clima ? clima.chuva : null, hoje: Db.today(), evitar: p.evitar || [] };
    const r = Look.sugerir(pecas, ctx);
    let fonte = 'regras', texto = '';
    if (p.ia !== false && typeof Ai !== 'undefined' && Ai.chave && Ai.chave()) {
      try {
        const lista = pecas.filter(x => (p.evitar || []).indexOf(x.ID) < 0).map(x => ({ id: x.ID, tipo: x.Tipo, nome: x.Nome, cor: x.Cor, estilo: x.Estilo, estacao: x.Estacao, ultimoUso: x.UltimoUso || 'nunca' }));
        const resp = Ai.chamar('Você é um personal stylist prático. Escolha UM look só com as peças da lista (pelos ids). Responda APENAS um JSON: {"ids":["..."],"texto":"uma ou duas frases dizendo por que combina"}. Considere a ocasião, o clima e evite repetir peças usadas ontem.',
          'OCASIÃO: ' + OCASIOES[ctx.ocasiao].nome + (p.detalhe ? ' (' + p.detalhe + ')' : '') + '\nCLIMA: ' + (clima ? 'máx ' + clima.max + '°C, mín ' + clima.min + '°C, chuva ' + clima.chuva + '%' : 'desconhecido') + '\nPEÇAS: ' + JSON.stringify(lista), 500);
        const j = JSON.parse(String(resp).replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
        const escolhidas = (j.ids || []).map(id => pecas.find(x => x.ID === id)).filter(Boolean);
        if (escolhidas.length >= 2) { r.pecas = escolhidas; r.ids = escolhidas.map(x => x.ID); texto = j.texto || ''; fonte = 'ia'; }
      } catch (e) { /* fica com as regras */ }
    }
    return Object.assign(r, { clima, fonte, texto, ocasiaoId: ctx.ocasiao });
  },
  usarLook(p) {
    const hoje = Db.today();
    (p.ids || []).forEach(id => { const r = Db.all('ROUPAS').find(x => x.ID === id); if (r) Db.update('ROUPAS', id, { UltimoUso: hoje, Usos: U.num(r.Usos) + 1 }); });
    const looks = (Db.cfg('looks', []) || []).concat([{ data: hoje, ids: p.ids || [], ocasiao: p.ocasiao || '' }]).slice(-60);
    Db.setCfg('looks', looks);
    return { ok: true };
  },

  // ── Livros ─────────────────────────────────────────────────
  livros() {
    const hoje = Db.today();
    const lista = Db.all('LIVROS').map(l => Object.assign({}, l, { ritmo: Livros.ritmo(l, hoje) }))
      .sort((a, b) => ({ lendo: 0, quero: 1, emprestado: 2, lido: 3 }[a.Status] || 9) - ({ lendo: 0, quero: 1, emprestado: 2, lido: 3 }[b.Status] || 9) || String(b.Fim || '').localeCompare(String(a.Fim || '')));
    const ano = Number(hoje.slice(0, 4));
    return { lista, ano: Livros.resumoAno(lista, ano), metaAno: U.num(Db.cfg('metaLivros', 0)) };
  },
  salvarLivro(p) {
    const titulo = String(p.Titulo || '').trim();
    if (!titulo) throw new Error('Informe o título.');
    const status = ['quero', 'lendo', 'lido', 'emprestado'].indexOf(p.Status) >= 0 ? p.Status : 'quero';
    const hoje = Db.today();
    const reg = { Titulo: titulo, Autor: p.Autor || '', Status: status, Paginas: U.num(p.Paginas) || '', PaginaAtual: U.num(p.PaginaAtual) || 0, Genero: p.Genero || '', LocalID: p.LocalID || '', Emprestado: p.Emprestado || '', Nota: U.num(p.Nota) || '', Obs: p.Obs || '', AtualizadoEm: hoje };
    reg.Inicio = U.toIso(p.Inicio) || (status === 'lendo' || status === 'lido' ? hoje : '');
    reg.Fim = U.toIso(p.Fim) || (status === 'lido' ? hoje : '');
    if (status === 'lido' && reg.Paginas) reg.PaginaAtual = reg.Paginas;
    if (p.FotoID !== undefined) reg.FotoID = p.FotoID;
    return p.ID ? Db.update('LIVROS', p.ID, reg) : Db.insert('LIVROS', reg);
  },
  progressoLivro(p) {
    const l = Db.all('LIVROS').find(x => x.ID === p.ID);
    if (!l) throw new Error('Livro não encontrado.');
    const hoje = Db.today(), pag = Math.max(0, U.num(p.PaginaAtual));
    const upd = { PaginaAtual: pag, AtualizadoEm: hoje, Status: l.Status === 'quero' ? 'lendo' : l.Status, Inicio: l.Inicio || hoje };
    if (U.num(l.Paginas) && pag >= U.num(l.Paginas)) Object.assign(upd, { Status: 'lido', Fim: hoje, PaginaAtual: U.num(l.Paginas) });
    const out = Db.update('LIVROS', l.ID, upd);
    // leu hoje: marca o hábito de leitura (se existir um hábito "ler"/"leitura")
    if (pag > U.num(l.PaginaAtual)) {
      const h = Db.all('HAB_Habitos').find(x => /\b(ler|leitura|livros?)\b/.test(U.fold(x.Nome)));
      if (h) { Svc.marcarHabito({ ID: h.ID, Data: hoje, feito: true }); out.habito = h.Nome; }
    }
    return out;
  },
  excluirLivro(p) {
    const l = Db.all('LIVROS').find(x => x.ID === p.ID);
    if (l) Svc.removerFoto(l.FotoID);
    return Db.remove('LIVROS', p.ID);
  },
  salvarMetaLivros(p) { Db.setCfg('metaLivros', Math.max(0, Math.round(U.num(p.meta)))); return Svc.livros(); },

  // ── Carro e rodízio ───────────────────────────────────────
  feriadosMapa(de, ate) {
    const fer = {};
    for (let a = Number(de.slice(0, 4)); a <= Number(ate.slice(0, 4)); a++) U.feriadosNacionais(a).forEach(d => { fer[d] = true; });
    try { (Svc.payrollConfig().feriadosExtras || []).forEach(d => { fer[d] = true; }); } catch (e) { /* sem salário */ }
    return fer;
  },
  carros() {
    const hoje = Db.today(), fer = Svc.feriadosMapa(hoje, U.addDays(hoje, 30));
    const lista = (Db.cfg('carros', []) || []).map(c => Object.assign({}, c, { regraTexto: (Rodizio.regra(c).cidade || '') + ': ' + Rodizio.descrever(c.regra), hojeRodizio: Rodizio.dia(c, hoje, fer), amanha: Rodizio.dia(c, U.addDays(hoje, 1), fer), proximos: Rodizio.proximos(c, hoje, 14, fer) }));
    return { lista, regraPadrao: RODIZIO_SP, local: Svc.localCasa() };
  },
  salvarCarro(p) {
    const lista = (Db.cfg('carros', []) || []).slice();
    const placa = String(p.placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!placa) throw new Error('Informe a placa.');
    // tipo: 'sp' (padrão de São Paulo) | 'propria' (regra da sua cidade) | 'nao' (sem rodízio); p.rodizio (antigo) ainda vale
    const tipo = p.tipo || (p.rodizio === false ? 'nao' : 'sp');
    const c = { id: p.id || 'car' + Date.now().toString(36), apelido: String(p.apelido || '').trim() || 'Carro', placa, rodizio: tipo !== 'nao',
      regra: tipo === 'propria' ? Rodizio.montarRegra(p) : null, consumo: U.num(p.consumo) || '', litro: U.num(p.litro) || '' };
    const i = lista.findIndex(x => x.id === c.id);
    if (i >= 0) lista[i] = Object.assign({}, lista[i], c); else lista.push(c);
    Db.setCfg('carros', lista);
    return Svc.carros();
  },
  excluirCarro(p) { Db.setCfg('carros', (Db.cfg('carros', []) || []).filter(c => c.id !== p.id)); return Svc.carros(); },

  // ── Lugares e viagens ─────────────────────────────────────
  lugares() {
    const hoje = Db.today();
    const casa = Svc.localCasa();
    const carro = (Db.cfg('carros', []) || [])[0] || null;
    const fer = Svc.feriadosMapa(hoje, U.addDays(hoje, 400));
    const viagens = Db.all('VIAGENS').map(v => {
      const p = v.Params && typeof v.Params === 'object' ? v.Params : {};
      const km = p.lat !== undefined && casa.lat !== undefined ? Viagem.distancia(casa, p) : null;
      const out = Object.assign({}, v, { km, custo: Viagem.custo(v, { km, carro }), pendencias: Viagem.pendencias(v, hoje), faltam: v.Ida ? U.diffDays(hoje, v.Ida) : null });
      if (carro && v.Transporte === 'carro' && v.Ida) { const r = Rodizio.dia(carro, v.Ida, fer); if (r.restrito) out.rodizioNaIda = r.texto; }
      const lista = Array.isArray(v.Checklist) ? v.Checklist : [];
      out.progresso = lista.length ? Math.round(lista.filter(c => c.feito).length / lista.length * 100) : 0;
      return out;
    }).sort((a, b) => ((a.Status === 'feita') - (b.Status === 'feita')) || String(a.Ida || '9').localeCompare(String(b.Ida || '9')));
    return { lugares: Db.all('LUGARES').sort((a, b) => String(a.Status).localeCompare(String(b.Status)) || String(a.Nome).localeCompare(String(b.Nome))), viagens, casa, carro };
  },
  salvarLugar(p) {
    const nome = String(p.Nome || '').trim();
    if (!nome) throw new Error('Informe o nome do lugar.');
    const reg = { Nome: nome, Tipo: p.Tipo || 'passeio', Status: ['favorito', 'quero', 'visitado'].indexOf(p.Status) >= 0 ? p.Status : 'quero', Cidade: p.Cidade || '', Endereco: p.Endereco || '', Nota: U.num(p.Nota) || '', Custo: U.round2(U.num(p.Custo)) || '', Obs: p.Obs || '' };
    return p.ID ? Db.update('LUGARES', p.ID, reg) : Db.insert('LUGARES', reg);
  },
  excluirLugar(p) { return Db.remove('LUGARES', p.ID); },

  salvarViagem(p) {
    const destino = String(p.Destino || '').trim();
    if (!destino) throw new Error('Para onde é a viagem?');
    const ant = p.ID ? Db.all('VIAGENS').find(v => v.ID === p.ID) : null;
    const params = Object.assign({}, ant && typeof ant.Params === 'object' ? ant.Params : {});
    ['consumo', 'litro', 'pedagio', 'passagem', 'diaria', 'comida', 'passeios', 'km'].forEach(k => { if (p[k] !== undefined && p[k] !== '') params[k] = U.num(p[k]); });
    ['internacional', 'praia', 'frio', 'chuva', 'criancas', 'pet'].forEach(k => { if (p[k] !== undefined) params[k] = !!p[k]; });
    if (!ant || U.fold(ant.Destino) !== U.fold(destino) || params.lat === undefined) {
      try { const g = Svc.geocodificar(p.Cidade || destino); if (g) Object.assign(params, { lat: g.lat, lon: g.lon, lugar: g.cidade, pais: g.pais }); } catch (e) { /* sem internet */ }
      const casa = Svc.localCasa();
      if (params.pais && casa.pais && params.pais !== casa.pais && p.internacional === undefined) params.internacional = true;
    }
    const reg = { Destino: destino, LugarID: p.LugarID || '', Ida: U.toIso(p.Ida) || '', Volta: U.toIso(p.Volta) || '', Pessoas: Math.max(1, U.num(p.Pessoas) || 1), Transporte: ['carro', 'aviao', 'onibus', 'outro'].indexOf(p.Transporte) >= 0 ? p.Transporte : 'carro', Status: p.Status || (ant ? ant.Status : 'planejando'), Params: params, Obs: p.Obs || '' };
    if (!ant || p.refazerChecklist) {
      const dias = reg.Ida && reg.Volta ? U.diffDays(reg.Ida, reg.Volta) + 1 : 1;
      reg.Checklist = Viagem.checklist(Object.assign({ dias, transporte: reg.Transporte, temCarro: !!(Db.cfg('carros', []) || []).length }, params));
    }
    return ant ? Db.update('VIAGENS', ant.ID, reg) : Db.insert('VIAGENS', Object.assign({ Roteiro: '', MetaID: '' }, reg));
  },
  excluirViagem(p) { return Db.remove('VIAGENS', p.ID); },
  checklistViagem(p) {
    const v = Db.all('VIAGENS').find(x => x.ID === p.ID);
    if (!v) throw new Error('Viagem não encontrada.');
    let lista = Array.isArray(v.Checklist) ? v.Checklist.slice() : [];
    if (p.novo) lista.push({ id: 'u' + Date.now().toString(36), grupo: p.grupo === 'antes' ? 'antes' : 'levar', texto: String(p.novo).trim(), diasAntes: U.num(p.diasAntes) || 0, feito: false });
    if (p.item) lista = lista.map(c => (c.id === p.item ? Object.assign({}, c, { feito: p.feito !== undefined ? !!p.feito : !c.feito }) : c));
    if (p.remover) lista = lista.filter(c => c.id !== p.remover);
    return Db.update('VIAGENS', v.ID, { Checklist: lista });
  },
  /** Meta "Viagem para X" com o custo estimado e prazo na ida. */
  metaViagem(p) {
    const l = Svc.lugares(), v = l.viagens.find(x => x.ID === p.ID);
    if (!v) throw new Error('Viagem não encontrada.');
    if (!v.custo.total) throw new Error('Preencha os custos (hospedagem, comida, combustível ou passagem) para a meta ter valor.');
    const m = Svc.salvarMeta({ Titulo: 'Viagem: ' + v.Destino, Tipo: 'financeira', Alvo: v.custo.total, Unidade: 'R$', Prazo: v.Ida || '' });
    Db.update('VIAGENS', v.ID, { MetaID: m.ID });
    return m;
  },
  roteiroViagem(p) {
    const v = Db.all('VIAGENS').find(x => x.ID === p.ID);
    if (!v) throw new Error('Viagem não encontrada.');
    if (typeof Ai === 'undefined' || !Ai.chave || !Ai.chave()) throw new Error('Ligue a IA: adicione a sua chave GEMINI_API_KEY em Configurações do projeto → Propriedades do script, para eu escrever o roteiro.');
    const dias = v.Ida && v.Volta ? U.diffDays(v.Ida, v.Volta) + 1 : 2;
    const prev = (() => { try { const pr = Svc.previsao(v.Params); return pr ? pr.filter(d => d.data >= v.Ida && d.data <= (v.Volta || v.Ida)) : null; } catch (e) { return null; } })();
    const texto = Ai.chamar('Você é um planejador de viagens econômico e prático. Responda em português do Brasil, em Markdown curto: um roteiro dia a dia (manhã/tarde/noite), dicas de economia e o que não esquecer. Sem inventar preços exatos.',
      'DESTINO: ' + v.Destino + '\nDIAS: ' + dias + '\nPESSOAS: ' + v.Pessoas + '\nTRANSPORTE: ' + v.Transporte + (prev && prev.length ? '\nPREVISÃO: ' + JSON.stringify(prev) : '') + (v.Obs ? '\nOBS: ' + v.Obs : ''), 1600);
    Db.update('VIAGENS', v.ID, { Roteiro: texto.slice(0, 45000) });
    return { roteiro: texto };
  },

  /** Contexto da casa para dicas, agenda, resumo e IA. */
  contextoCasa(hoje) {
    const out = {};
    try {
      const evs = Db.all('CASA_Eventos');
      const itens = Db.all('CASA_Itens').filter(i => i.Ativo !== false).map(i => Object.assign({ Nome: i.Nome, ID: i.ID }, { sit: Casa.situacao(i, evs, hoje) }));
      out.casaAcabando = itens.filter(i => i.sit.comprar).map(i => ({ nome: i.Nome, status: i.sit.status, dias: i.sit.diasParaAcabar }));
      out.casaVencendo = itens.filter(i => i.sit.venceEm !== null && i.sit.venceEm <= 3 && i.sit.estoque > 0).map(i => ({ nome: i.Nome, dias: i.sit.venceEm }));
      out.casaPrevisoes = itens.filter(i => i.sit.acabaEstoque).map(i => ({ nome: i.Nome, data: i.sit.acabaEstoque }));
    } catch (e) { /* tabelas novas */ }
    try {
      const carros = Db.cfg('carros', []) || [];
      if (carros.length) {
        const fer = Svc.feriadosMapa(hoje, U.addDays(hoje, 2));
        out.rodizioHoje = carros.map(c => Rodizio.dia(c, hoje, fer)).filter(r => r.restrito).map(r => r.texto);
        out.rodizioAmanha = carros.map(c => Rodizio.dia(c, U.addDays(hoje, 1), fer)).filter(r => r.restrito).map(r => r.texto);
      }
    } catch (e) { /* */ }
    try {
      out.viagens = Db.all('VIAGENS').filter(v => v.Ida && v.Ida >= hoje && v.Status !== 'feita' && U.diffDays(hoje, v.Ida) <= 30)
        .map(v => ({ destino: v.Destino, ida: v.Ida, faltam: U.diffDays(hoje, v.Ida), atrasados: Viagem.pendencias(v, hoje).filter(c => c.atrasado).map(c => c.texto) }));
    } catch (e) { /* */ }
    try { out.lendo = Db.all('LIVROS').filter(l => l.Status === 'lendo').map(l => ({ titulo: l.Titulo, ritmo: Livros.ritmo(l, hoje) })); } catch (e) { /* */ }
    return out;
  }
});
