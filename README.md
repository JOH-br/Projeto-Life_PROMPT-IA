# Projeto Life · PROMPT IA

Um lugar só para controlar a vida: dinheiro, salário e benefícios, investimentos, análise de mercado, planos (como comprar um apê), ideias com feedback, metas, hábitos, saúde, tarefas, estudos, compras, agenda, documentos e notas. Tudo com dicas e alertas tirados dos seus próprios dados.

Roda no **Google Apps Script** (web app pessoal, abre no celular e no PC) com uma **planilha do Google** como banco. Custo zero, sem servidor.

Projeto pessoal feito com **engenharia de prompt**: o código foi escrito em parceria com IA (Claude Code), a partir dos requisitos, das regras e das decisões do autor, e validado por testes automatizados e testes no navegador.

---

## Módulos

### 🏠 Início
- Saldo agora, menor saldo dos próximos 45 dias, contas do mês e salário previsto.
- **Saldo projetado** dia a dia (gráfico com tooltip).
- **Dicas e alertas**: contas vencendo, receita atrasada, carteira abaixo do CDI, documento vencendo, sequência de hábito em risco, meta atrás do ritmo, férias vencendo, sinal crítico ou boa hora no mercado…
- Resumo da carteira, hábitos de hoje (marca com um toque), metas, próximas contas e tarefas do dia.
- **Lançar por texto**: “paguei 120 de luz”, “gastei 35 no uber ontem”, “recebi 300 de freela”, “conta internet 99,90 dia 15”, “comprar: leite, pão”, “lembrar de renovar CNH sexta”, “peso 78,4”, “dormi 7h”, “bebi 2l”, “li hoje”, “ponto 21:50 06:57”, “ideia: …”, “nota: …”. Cada lançamento tem **desfazer**. O que não for lançamento vira pergunta para o assistente.

### 💰 Financeiro
- Contas a pagar com **pagamento parcial e adiantado** (vários pagamentos por conta, desfazer pagamento).
- **Fixas, assinaturas e parcelamentos** que geram as contas dos próximos meses (“4/10 pagas · falta R$ X”).
- Receitas previstas × recebidas, gastos do dia a dia, divisão por categoria.
- **Saldo agora**: informe uma vez; o app desconta pagamentos e gastos e soma o que recebe.
- **Dívidas** (aba do Financeiro), com valor original, valor com juros, proposta à vista e parcelada (dá para colar “Entrada: R$50,00+12xR$40,00”). Para cada uma:
  - os juros escondidos no parcelado, comparados com o CDI (decide entre à vista e parcelado);
  - a economia à vista;
  - a parcela como % da sobra mensal;
  - até quando vai o registro negativo (5 anos, CDC art. 43).

  O **plano de quitação** parcela as dívidas baratas e junta a sobra para pagar à vista as caras, da mais cara para a mais barata. **Fechar acordo** cria a conta (à vista) ou o parcelamento.
- **Crédito** (aba do Financeiro): empréstimos, financiamentos (Price ou SAC) e consórcios em andamento. Cada contrato gera as parcelas nas Contas, mostra saldo devedor, juros que faltam e quanto custa quitar hoje. Contrato antigo: informe a **parcela do contrato** (ela fica exata, e a diferença para o valor recebido aparece como IOF/seguro embutido, com o CET) e **quantas parcelas já pagou**. **Amortização extra** simula reduzir o prazo × reduzir a parcela e compara com deixar o dinheiro no CDI; no consórcio, lance livre ou embutido e “fui contemplado”.
- **Extrato do banco**: importe o OFX ou o CSV (inclusive a fatura do cartão). A prévia sugere o que é cada linha (gasto com categoria, receita, pagamento de uma conta em aberto de mesmo valor, receita prevista confirmada); nada é importado duas vezes, e o que é anterior ao saldo informado não mexe no saldo.
- **Cartões de crédito**: com fechamento e vencimento, cada compra (à vista ou parcelada) cai na fatura certa, e a fatura vira uma conta a pagar. A compra não sai do saldo no dia nem conta duas vezes no mês. Mostra limite usado e disponível. Com o **final do cartão** cadastrado, a compra avisada pelo banco cai sozinha no cartão certo.
- **Do banco (só leitura, sem custo, sem Open Finance)**: os avisos de compra, Pix, transferência, boleto e estorno chegam de três jeitos e param numa caixa **Para conferir**, já com a sugestão (gasto com categoria, compra no cartão, receita, pagamento de uma conta em aberto):
  - **notificações do celular** (app Android; você libera o acesso às notificações e só os apps de banco são lidos);
  - **e-mails do banco** no Gmail (só leitura: nada é apagado nem marcado);
  - **pasta “Life · extratos” no Drive**: o OFX/CSV colocado lá é importado sozinho e vai para “importados”.

  A mesma compra avisada pela notificação, pelo e-mail e depois pelo extrato **entra uma vez só**: a repetida fica marcada como “repetido”, e dá para reabrir se for outra compra igual. Avisos de compra recusada, código de segurança, oferta e fatura são ignorados.
- **Orçamento por categoria**: limite mensal por categoria (com a média dos últimos 3 meses como referência), barra com a marca do “hoje” do mês e aviso no Início a partir de 80% e ao estourar.

### ⏱️ Salário & benefícios
- **Ponto** dia a dia (ou colar várias linhas). A coluna **Horas** é a hora absoluta do dia: quando preenchida, vale ela e não as batidas (para corrigir erro do RH).
- HE 50%/100%, adicional noturno (% configurável) com hora reduzida, DSR sobre variáveis, banco de horas, intervalo automático, salário proporcional às horas, HE e noturno pagos no mês seguinte, histórico de salário, **INSS e IRRF 2026** (desconto simplificado + redução da Lei 15.270/2025).
- **Abono** paga a jornada do dia, mesmo sem batida (como no holerite); a coluna Horas, se preenchida, manda.
- INSS pela tabela com **parcela a deduzir** (`ROUND(base × alíquota − dedução; 2)`), igual às planilhas de folha.
- **Descontos e proventos do mês** (consignado CLT, coparticipação, farmácia, bônus, retroativo…), com parcelas: saem no líquido daquele mês. Desconto não mexe em INSS/IR, a não ser que você marque.
- **Comparação com o RH** por tipo: mensal (vale + salário), 13º 1ª e 2ª parcela e férias. O calculado é refeito a cada abertura.
- **Mudança de jornada com data** (Configuração → Mudanças de jornada, ex.: `01/03/2027; 7:30`): os dias antes da data seguem a jornada antiga, os seguintes a nova (horas a cumprir, banco e previsão).
- **Ajuste manual do banco de horas** (± Ajustar banco, ou “banco -0:45 motivo” na barra de texto): positivo ou negativo, conta só no mês escolhido e no saldo daí em diante; não mexe no ponto nem no salário.
- **Datas de pagamento configuráveis**: vale num dia fixo (ou no dia útil anterior) e salário no 5º dia útil, num dia fixo ou no último dia útil. Feriados municipais e estaduais entram no cálculo.
- O motor foi conferido ao centavo contra uma planilha de folha real. Esse teste roda só na máquina do autor: os dados reais não fazem parte do repositório.
- **13º**: avos por mês com 15 dias ou mais, média de HE/noturno/DSR, 1ª parcela até 30/11 sem descontos, 2ª até 20/12 com INSS e IRRF exclusivos. Botão para lançar as duas parcelas em Receitas.
- **Férias, quanto vou receber**: simulador com início, dias, venda de 10 dias (abono isento) e adiantamento do 13º. Calcula 1/3, INSS, IRRF e a data de pagamento (2 dias antes). Também mostra os períodos aquisitivos, o direito pelo art. 130 (faltas) e o limite para tirar. Avisa quando a data cai nos 2 dias antes de feriado ou domingo (art. 134 §3º). **Registrar** marca os dias como férias no ponto, tira esses dias do salário do mês e cria a receita prevista.
- **FGTS acumulado**: 8% de salário, variáveis, férias e 13º, depositado no dia 20 do mês seguinte e rendendo 3% a.a. + TR. Inclui gráfico mês a mês, multa de 40% e saldo inicial ajustável.
- **Espelho de ponto em PDF ou CSV**: o app lê as datas e as batidas (e folga, feriado, atestado, férias) e mostra para conferir antes de importar.
- **Se eu fizer horas extras**: escolhe as horas (50%, 100%, noturnas) e vê quanto sobra no líquido, com DSR, INSS e IR de verdade, por hora e em qual pagamento cai.
- **Simular saída**: demissão sem justa causa, pedido, acordo e justa causa. Calcula aviso de 30 dias + 3 por ano, saldo de salário, 13º e férias proporcionais, multa do FGTS e saque.

### 📈 Investimentos
- Ações, FIIs, ETFs, BDRs, exterior (convertido pelo dólar do dia), **cripto**, CDB/LCI/LCA (% do CDI, IPCA+, pré), Tesouro e poupança.
- **Lançamento com data passada**: sem preço, o app usa o fechamento daquele dia. “Investi R$ 500 em BTC” calcula a quantidade sozinho.
- Preço médio, resultado, realizado nas vendas, proventos (estimados pelos dividendos ou lançados), IR estimado da renda fixa (tabela regressiva).
- **Evolução desde o primeiro investimento** comparada com **“se fosse CDI”** e **“se fosse Ibovespa”** com os mesmos aportes nas mesmas datas. Mostra também a rentabilidade por cota (TWR) contra o CDI.
- **Foto diária** da carteira (patrimônio, resultado, CDI) e alocação por classe.
- **Nota de corretagem** (PDF ou texto, padrão SINACOR): compras e vendas viram lançamentos, com as taxas rateadas.
- **IR mensal de renda variável**: preço médio, isenção de R$ 20 mil em vendas de ações, ETF/BDR 15%, FII 20%, cripto (isenção de R$ 35 mil), compensação de prejuízo, IRRF de 0,005%, DARF mínima de R$ 10 e vencimento. **Lançar DARF** cria a conta.
- **Alocação-alvo**: diga o % de cada classe; o app distribui o próximo aporte para o que está abaixo do alvo, sem vender nada.

### 🔎 Mercado & análise
- Pesquisa por ticker ou nome (B3, EUA, índices, dólar, cripto).
- **Análise com 5 anos de cotações**:
  - preço com médias de 50 e 200 dias, **tendência por regressão (R²)** e **projeção com faixa de 95%**;
  - IFR, MACD, Bollinger, volatilidade, queda desde a máxima e beta com o índice;
  - **cenários de Monte Carlo** para 1 mês, 3 meses e 1 ano;
  - **notícias com sentimento** lido pelos títulos;
  - Selic, CDI e IPCA.
- **Score de −100 a +100** com 10 fatores e **pesos ajustáveis**: tendência, médias, momentum, IFR, MACD, Bollinger, risco, notícias, juros e os **seus acontecimentos**. Um acontecimento é um evento externo com peso de −3 a +3, para um ativo, uma classe ou todos. Sinal: crítico, atenção, neutro, favorável ou boa hora.
- **Backtest** do score no próprio ativo: o que aconteceu 20 pregões depois de cada sinal, com teste de significância.
- **Modelo que aprende com cada ativo**: regressão ridge treinada em 65% do histórico e testada nos 35% finais, sem espiar o futuro. Quando o teste não mostra vantagem estatística, o app diz isso em vez de fingir previsão.
- **Watchlist** com preço-alvo de compra e de venda, e **alertas**: sinal virou crítico ou boa hora, preço-alvo atingido.
- **Resumo das notícias pela IA** (a favor, riscos, o que acompanhar); sem a chave, a leitura automática do sentimento.
- **Comparar dois ativos**: base 100, retorno, volatilidade, maior queda, Sharpe contra o CDI, correlação e placar.
- **E se eu tivesse mantido?**: uma carteira de mentira (ou a sua watchlist) com o que você lembrar de cada ativo: preço pago e quantidade, o total pago, ou só a data (dia, mês ou ano). Mostra quanto valeria hoje, com desdobramentos, proventos, o mesmo dinheiro no CDI e, se vendeu, quanto deixou de ganhar (ou evitou perder).

### 🏠 Planos & simuladores
- **Comprar imóvel financiado**:
  - SAC × Price, com TR, seguros MIP (pela idade) e DFI, tarifa, amortização extra (reduzindo prazo ou parcela) e CET;
  - **“cabe no bolso?”** comparando com a sua renda real do ponto e as suas despesas (limite de 30% dos bancos);
  - quanto precisa ter na mão (entrada + ITBI + cartório + avaliação);
  - juros × amortização ano a ano;
  - **alugar e investir × comprar**.
- **Juntar dinheiro**: quanto guardar por mês para chegar a um valor, comparado com a sua sobra mensal. O resultado vira meta com um clique.
- **À vista × parcelado**: valor presente das parcelas e o desconto mínimo que vale a pena.
- **Consórcio × financiar × juntar** (carro ou imóvel): custo total de cada caminho, custo efetivo do consórcio pelo mês da carta e se a parcela cabe na sua renda.
- Planos salvos.

### 💡 Ideias
- Escreva a ideia e receba uma **avaliação franca** com os seus números. Critérios:
  - clareza;
  - **cabe no bolso**;
  - **retorno × CDI** (payback);
  - **tempo** (cruza com a sua jornada);
  - **risco** (dívida, promessa de ganho fácil, volatilidade).
- Cada avaliação traz alertas, perguntas para pensar e próximos passos.
- **Feedback escrito da IA** (Gemini) quando a chave está configurada.
- **Virar plano**: a ideia aprovada vira uma meta (com o custo e um prazo pela sua sobra), uma tarefa e os passos como subtarefas (escritos pela IA, se ligada).

### 🎓 Estudos

- **Faculdade**: disciplinas com professor, dias, horário, sala ou link; **notas com peso** (qualquer escala), média atual, o que já está garantido e **quanto precisa no que falta** para passar; **faltas** com o limite (75% de presença por padrão) e aviso quando está perto.
- **Moodle sem senha**: cole o link de *Exportar calendário* e as provas, entregas e aulas entram sozinhas na Agenda (todo dia, na rotina), já ligadas à disciplina; prova adiada ou cancelada se ajusta. Também aceita o arquivo .ics.
- **Notas do boletim**: cole o texto do boletim ou do e-mail, ou envie o PDF/print (com a IA); você confere antes de gravar. Se ligar em Financeiro → Do banco, os **e-mails de nota do Moodle** também chegam para conferir.
- **Cursos livres** com horas, prazo e progresso; concluído, o certificado vira um item em Documentos (com anexo).
- **Flashcards** com revisão espaçada (errei / difícil / bom / fácil), cartão que vira, teclado e vários de uma vez (`pergunta :: resposta`).
- **Cronômetro de foco** (15/25/50 min) que continua com a tela fechada, soma as horas no curso e marca o hábito *Estudar*.
- **Semana de estudo**: blocos nos horários livres, fora do turno (lido das batidas do ponto, inclusive o turno da noite), do trajeto, do sono depois do turno e das aulas; o que tem prova ou entrega perto, nota baixa ou flashcards vencidos vem primeiro. **Sugestões da IA** sobre o que revisar e como.

### 🎯 Metas · ❤️ Hábitos & saúde · ✅ Tarefas · 🛒 Compras · 📅 Agenda · 📄 Documentos · 📝 Notas · 🤖 Assistente
- **Metas** com prazo e ritmo (no ritmo, atrás, atrasada). Podem se atualizar sozinhas pelo saldo, pela carteira, pelo FGTS ou pelo patrimônio. **Revisão do mês** guiada (metas + 4 perguntas), salva como nota; o Início lembra no fim do mês.
- **Hábitos** com meta semanal, sequência, recorde e grade de 16 semanas. **Saúde**: peso, sono, água, treino, passos, humor e pressão, com tendência por semana. **Remédios** com horários (cada dose para marcar, aviso de atrasada) e **consultas** (na agenda e, se quiser, no Google Agenda). **Sono × turno da noite**: compara o sono depois de uma noite trabalhada (pelo ponto) com os outros dias.
- **Tarefas** com prioridade, data, repetição e **subtarefas** (concluir a tarefa conclui as filhas), em lista ou em **quadro (Kanban)**: A fazer / Fazendo / suas colunas / Feito, arrastar com o mouse ou segurando o dedo no celular (Shift+setas no teclado), ordem salva. **Projetos** agrupam tarefas com barra de progresso e podem mover uma **meta** (% concluído). **Compras** com preço por item e **histórico de preços** (último, mínimo, máximo, variação e gráfico); a compra feita **vira gasto** no Financeiro.
- **Agenda**: tudo que tem data numa linha do tempo, incluindo contas, salário e vale previstos, 13º, férias, tarefas, consultas, documentos, metas e o seu Google Agenda. **Cria eventos** no Google Agenda (com lembrete), também a partir de tarefas e consultas.
- **Documentos e validades** (CNH, seguro, garantia, IPVA…) com aviso antecipado e **anexo** (foto ou PDF) numa pasta `Life · anexos` do seu Drive. **Notas** em **Markdown com prévia**, busca, tags e fixar.
- **Assistente (Lumi)**: lança por texto ou responde perguntas com os seus dados (Gemini; se o Google aposentar o modelo, o app passa sozinho para o seguinte). Sem a chave, responde com as dicas automáticas. **Resumo da manhã** por e-mail e/ou Telegram (saldo, contas, agenda, remédios, tarefas, alertas). **Bot no Telegram**: mesmos lançamentos por mensagem, `/resumo`, `/saldo`, `/contas`, `/tarefas`; só o seu chat é atendido.

### 🏡 Casa & carro · 👕 Guarda-roupa · 📚 Livros · 🧳 Lugares & viagens
- **Casa em 3D**: a planta desenhada no grid 2D (cômodos e móveis; 1 quadrado = 0,5 m) vira uma casa 3D. Em “Editar planta” você **toca numa parede** e escolhe porta, porta de correr, passagem, janela, janelão ou parede fechada (com largura, e arrasta pela parede); **pinta** cada cômodo (cor das paredes, parede de destaque, teto e piso: madeira, porcelanato, cimento ou carpete) e põe **decoração** (tapete, quadro, espelho, prateleira, cortina, luminária, planta). Dá para ver de cima e **entrar e andar dentro**, com o controle que estiver usando: **mouse e teclado** (o mouse vira a cabeça, WASD anda), **celular** (polegar esquerdo anda, o direito olha) ou **controle de Xbox** (analógicos, Ⓐ abre, Ⓑ sai). As portas abrem quando você chega perto; geladeira, armários e gavetas abrem quando você vê o que tem dentro; a cabeça balança no passo, a luz segue a hora do dia (de noite acendem as luzes da casa) e tem **sons** gerados no aparelho (passos diferentes por piso, porta, gaveta), com volume e sensibilidade em “Sons e controles”. Sem porta marcada, o app abre passagens entre cômodos vizinhos e uma entrada na sala.
- **Inventário com previsão**: cada item tem a quantidade em casa, o tamanho (g, ml, L, un.), o preço (com preço por kg/L), a validade e uma foto. “Abri” e “Acabou” medem quanto cada um dura (média das últimas 5 vezes); com isso o app prevê quando vai acabar e **põe na lista de compras antes de faltar**. Comprar pela lista soma no estoque sozinho. Também por texto: “acabou o leite”, “abri o shampoo”.
- **Guarda-roupa com fotos** (a miniatura é reduzida no navegador) e **look do dia**: “não sei o que vestir” → o Lumi pergunta para onde você vai e monta o look com as suas peças, pela ocasião, pelo clima da sua cidade e pelo que você usou há pouco; “Outro” troca as peças. Mostra as peças paradas há 6 meses.
- **Livros**: lendo, quero ler, lidos e emprestados; ritmo de leitura, previsão de término e meta do ano.
- **Carro e rodízio**: pela placa, aviso no dia (e na véspera à noite) no Início, na agenda, no resumo da manhã e no chat. Padrão: rodízio de São Paulo; para outra cidade, cadastre a regra dela (finais de placa por dia, horários e área). Sem rodízio em feriado.
- **Lugares e viagens**: favoritos, “quero conhecer” e “já fui”. Um lugar vira viagem com **distância e custo estimado** (combustível, pedágio, passagem, hospedagem, comida e passeios), **checklist** do que fazer antes (com prazo e aviso de atrasado) e do que levar, alerta de rodízio no dia da saída, **meta** para juntar o dinheiro e roteiro escrito pela IA.

### ✨ Interface
- Design próprio em CSS (tokens, claro/escuro, mobile com barra inferior), ícones SVG desenhados para o app, esqueletos de carregamento, barra de progresso, botões com carregando, gráficos animados e transição entre telas.
- **Ctrl+K**: busca de telas e lançamento rápido de qualquer lugar.
- **Lumi**, o mascote do app: personagem 3D (Three.js/WebGL, com versão SVG se o 3D não abrir) que acompanha o cursor, comemora, fica triste com erro, “pensa” enquanto carrega, dorme quando você some, dá uma dica por tela e abre a conversa num clique.

### 📱 App no PC e no celular
- **Windows (.exe) e Android (.apk)** feitos com Tauri 2, gerados de graça no GitHub Actions a cada mudança (aba Releases).
- **Local-first:** os dados ficam num SQLite no aparelho e o app funciona sem internet. O mesmo núcleo do Apps Script roda num Web Worker, então a tela nunca trava.
- **Sincronização com o seu servidor** (o Apps Script, que continua rodando sozinho a rotina diária, o resumo da manhã e o Telegram): a edição mais recente vence por linha, exclusões viram “lápides” e restaurar um backup faz os aparelhos baixarem tudo de novo. Linhas geradas sozinhas (contas fixas, parcelas, previsão de salário) têm ID fixo, então não duplicam.
- **Entrar sem senha:** um código de 6 dígitos chega no e-mail do dono do servidor; cada aparelho recebe um token (o servidor guarda só o hash) e pode ser desconectado na lista de aparelhos.
- Cotações, clima, IA e Google Agenda passam pelo servidor: o aparelho não guarda chave de nada.
- **Android lê os avisos do banco**: com a permissão de notificações, as compras e Pix dos apps de banco vão para Financeiro → Do banco (ficam guardados no aparelho até o Life abrir).

### ⏰ Rotina diária (gatilho do Apps Script)
Uma vez por dia (padrão 19h, depois do fechamento da B3) a rotina:
- gera as contas fixas;
- lê os e-mails do banco e do Moodle e a pasta de extratos (se ligados);
- atualiza as cotações e tira a foto da carteira;
- recalcula o score da watchlist e da carteira;
- cria alertas (sinal crítico ou boa hora, preço-alvo, documento vencendo);
- opcionalmente, manda um resumo por e-mail.

Liga em **Investimentos → Rotina diária** ou em **Módulos**.

---

## Fontes de dados (sem chave, sem custo)

| Dado | Fonte |
|---|---|
| Cotações B3, EUA, índices, dólar, BTC/ETH em US$ | Yahoo Finance (chart v8 e search v1) |
| Cripto (reserva e busca) | CoinGecko |
| CDI, Selic, meta Selic, IPCA | Banco Central (SGS: séries 12, 11, 432, 433) |
| Notícias | Google Notícias (RSS) |
| Clima e cidades (look do dia, viagens) | Open-Meteo (previsão e geocodificação) |
| IA (opcional) | Gemini, com a **sua** `GEMINI_API_KEY` nas propriedades do script (não existe chave padrão) |

As respostas ficam em cache (CacheService) para não repetir chamadas.

> Ferramenta de estudo. Score, tendência e modelo **não são recomendação de investimento**. Nos testes com ativos reais (PETR4, VALE3, ITUB4, HGLG11, IVVB11, AAPL, BTC), nenhum teve vantagem estatística comprovada, e o app mostra isso em cada análise.

---

## Arquitetura

```
Projeto-Life_PROMPT-IA/
├── .clasp.json.example copie para .clasp.json com o seu scriptId (rootDir = src)
├── package.json         npm test · npm run importar · npm run preview · npm run push
├── src/                 ← código do Apps Script
│   ├── 00_Util.js       datas, dias úteis, dinheiro, feriados (puro)
│   ├── 01_Schema.js     tabelas, categorias e mapa de módulos
│   ├── 10_Payroll.js    motor do salário (puro)
│   ├── 11_Finance.js    regras do financeiro (puro)
│   ├── 12_Insights.js   dicas e alertas (puro)
│   ├── 13_Beneficios.js FGTS, 13º, férias, rescisão (puro)
│   ├── 14_Quant.js      indicadores, regressão, Monte Carlo, sentimento, score, backtest, modelo (puro)
│   ├── 15_Invest.js     posições, renda fixa, IR, histórico × CDI/Ibovespa (puro)
│   ├── 16_Planos.js     financiamento, alugar × comprar, metas, avaliação de ideias (puro)
│   ├── 17_Vida.js       hábitos, saúde, metas, documentos, agenda, lançamento por texto (puro)
│   ├── 18_Mercado.js    fontes de dados (URLs + parsers + cache), usa Http e Kv
│   ├── 19_Credito.js    empréstimo, financiamento, consórcio, amortização (puro)
│   ├── 23_Extras.js     extrato, cartão, orçamento, espelho, nota, IR, rebalanceamento, comparar, sono × turno, preços (puro)
│   ├── 20_Services.js   casos de uso do financeiro, salário, itens, painel
│   ├── 21_SvcMais.js    casos de uso dos demais módulos + rotina diária
│   ├── 22_SvcCredito.js casos de uso do crédito
│   ├── 24_SvcExtras.js  casos de uso das funções novas + resumo da manhã
│   ├── 25_Casa.js       estoque e previsão de consumo, look, rodízio, custo/checklist de viagem, ritmo de leitura (puro)
│   ├── 26_SvcCasa.js    casos de uso de casa, roupas, livros, carro, lugares e viagens; fotos e clima
│   ├── 27_Sync.js       sincronização entre aparelhos e servidor (a mais recente vence, lápides, época) (puro)
│   ├── 28_Quadro.js     quadro (Kanban): colunas, ordem, progresso dos projetos (puro)
│   ├── 29_SvcQuadro.js  casos de uso do quadro e dos projetos
│   ├── 29a_Estudos.js   notas, faltas, Moodle (.ics), revisão espaçada, semana de estudo (puro)
│   ├── 29b_SvcEstudos.js casos de uso dos estudos
│   ├── 29c_Bancos.js    leitura dos avisos do banco (valor, tipo, cartão, data) e duplicatas (puro)
│   ├── 29d_SvcBancos.js caixa “Para conferir”, lançar, pasta de extratos, notas por e-mail
│   ├── 30_Api.js        Api.call(acao, payload): única porta da interface
│   ├── 90_WebApp.js     doGet (template + include) e api() com LockService   ┐
│   ├── 91_DbSheets.js   Db sobre Google Sheets                                │
│   ├── 92_Setup.js      setupLife(): cria a planilha                          │ só no
│   ├── 93_Ai.js         assistente e feedback de ideias (Gemini)              │ servidor
│   ├── 94_Servidor.js   Http (UrlFetchApp.fetchAll), Kv (CacheService),       │
│   │                    Google Agenda, anexos no Drive, rotina diária,        │
│   │                    resumo da manhã e bot do Telegram                     │
│   ├── 95_Remoto.js     doPost dos apps: login por código, token, sync, proxy  │
│   ├── 96_Gmail.js      e-mails do banco e do Moodle (só leitura), pasta de    │
│   │                    extratos no Drive                                      ┘
│   ├── Index.html       casca da página (inclui os arquivos abaixo)
│   ├── ui_css.html      design system (tokens, claro/escuro, mobile-first, animações)
│   ├── ui_icons.html    ícones SVG do app
│   ├── ui_base.html     infraestrutura, navegação, Ctrl+K e gráficos SVG (tooltip, teclado, tabela)
│   ├── ui_fin.html      Início e Financeiro
│   ├── ui_credito.html  aba Crédito
│   ├── ui_sal.html      Salário, ponto e benefícios
│   ├── ui_invest.html   Investimentos e Mercado
│   ├── ui_planos.html   Planos e Ideias
│   ├── ui_vida.html     Metas, Hábitos, Tarefas, Compras, Agenda, Documentos, Notas, Assistente, Módulos
│   ├── ui_quadro.html   quadro (Kanban) das tarefas e projetos
│   ├── ui_estudos.html  estudos: semana, faculdade, cursos, flashcards e foco
│   ├── ui_bancos.html   Financeiro → Do banco: caixa “Para conferir” e as fontes
│   ├── ui_extras.html   telas das funções novas (extrato, cartões, orçamento, HE, IR, comparar, revisão…)
│   ├── ui_casa.html     mapa da casa, inventário, carro, guarda-roupa, livros, lugares e viagens
│   ├── ui_casa3d.html   a casa em 3D (Three.js): ver de cima e andar dentro (mouse, toque, controle)
│   ├── ui_som.html      sons gerados no aparelho (Web Audio) e ajustes de som e controle
│   ├── ui_app.html      tela “Servidor & sincronização” (só no app do PC e do celular)
│   └── ui_lumi.html     o mascote Lumi (3D + SVG) e o chat flutuante
├── app/                 app do PC e do celular: web/ (núcleo no Worker + SQLite), src-tauri/ (Tauri 2), android/ (tela cheia e leitura das notificações do banco), ícone
├── .github/workflows/   apps.yml: testes → .exe e .apk → release
├── dev/                 Db em memória, Http gravado/real, seed (dados fictícios), preview, build do app, importadores de planilha
├── dados/               backups gerados e cotações gravadas (só no PC, fora do Git)
└── tests/               testes em Node (node:test)
```

**Velocidade:**
- **No navegador:** cada tela guarda o que recebeu. Ao voltar, ela abre na hora e confere com o servidor em segundo plano, redesenhando só se algo mudou (nunca com modal aberto ou campo em edição). Depois que o app abre, os outros módulos são pré-carregados.
- **No servidor:** as leituras que não gravam rodam sem lock, e as respostas ficam no CacheService com a versão dos dados (`LIFE_VERSAO`). Qualquer gravação muda a versão, então o cache nunca devolve dado velho.

**Ideia central:** as regras e os serviços **não usam nenhuma API do Google**. Eles conversam com três objetos:

| Objeto | No Apps Script | Nos testes e no preview |
|---|---|---|
| `Db` (dados) | planilha do Google | memória ou localStorage |
| `Http` (internet) | `UrlFetchApp` | respostas gravadas |
| `Kv` (cache) | `CacheService` | memória |

Por isso o mesmo código roda no Apps Script, nos testes em Node, no navegador (preview) e no app do PC e do celular (Db em memória gravando no SQLite, Http pelo servidor).

**Banco** (planilha `DB_Life`, uma aba por tabela):
- `CFG`;
- financeiro: `FIN_Contas`, `FIN_Pagamentos`, `FIN_Recorrencias`, `FIN_Receitas`, `FIN_Gastos`, `FIN_Dividas`, `FIN_Contratos`, `FIN_Cartoes` (com o final do cartão), `BANCO_Entrada` (avisos do banco para conferir);
- salário: `PONTO_Dias`, `SAL_Historico`, `FERIAS`;
- investimentos e mercado: `INV_Ativos`, `INV_Movimentos`, `INV_Snapshots`, `MKT_Watchlist`, `MKT_Alertas`, `MKT_Eventos`;
- planos e ideias: `PLAN_Planos`, `IDEIAS`;
- vida: `METAS`, `HAB_Habitos`, `HAB_Registros`, `SAU_Medidas`, `DOC_Itens`, `NOTAS`, `LIFE_Itens` (tarefas, compras, remédios, consultas), `COMP_Precos`, `QUADRO_Colunas`, `PROJETOS`;
- estudos: `EST_Disciplinas`, `EST_Avaliacoes`, `EST_Faltas`, `EST_Eventos` (Moodle e manuais), `EST_Cursos`, `EST_Cartoes`, `EST_Sessoes`;
- casa: `CASA_Locais` (cômodos e móveis do mapa), `CASA_Itens`, `CASA_Eventos` (abriu, acabou, entrou), `ROUPAS`, `LIVROS`, `LUGARES`, `VIAGENS`, `FOTOS` (miniaturas);
- `AI_Log`;
- sincronização: toda tabela tem `SyncEm` (quando e de qual aparelho veio a edição) e `SyncSeq` (ordem no servidor); `SYNC_Excluidos` guarda as exclusões por 60 dias.

As colunas estão em [`src/01_Schema.js`](src/01_Schema.js) e são lidas pelo nome do cabeçalho. Aba ou coluna nova no schema é criada sozinha na primeira leitura (`setupLife()` faz o mesmo e formata).

---

## Como usar

### Desenvolver no PC
```bash
cd Projeto-Life_PROMPT-IA
npm test              # 138 testes: salário, impostos, benefícios, quant, carteira, crédito, extrato, cartão, IR, casa, casa 3D, quadro, estudos (notas, Moodle, turno da noite), avisos do banco (leitura, duplicatas entre notificação, e-mail e extrato), look, rodízio, viagens, sincronização, login, comandos…
npm run importar      # converte uma planilha de folha (.xlsx) num backup do Life em dados/
npm run importar:contas  # converte uma planilha de contas (.xlsx) num backup em dados/ (modo mesclar)
npm run preview       # gera dist/preview.html: abra no navegador
node dev/build-app.js # gera app/dist/index.html (a tela do app; o .exe e o .apk saem no GitHub Actions)
```
O preview roda o app inteiro no navegador:
- sem backup em `dados/`, tudo vem de **exemplos fictícios** (`dev/seed.js`);
- com `dados/dados-reais.json`, o ponto e o salário passam a ser os seus;
- as cotações, notícias e juros são buscados uma vez no build e gravados em `dados/mkt-gravado.json` (válidos por 12 h). Por isso o preview funciona offline. Para não acessar a internet, use `node dev/build-preview.js --offline`.

Testes que usam dados reais ficam em arquivos `*.local.test.js`, que o Git ignora.

### Publicar no Google
1. Copie `.clasp.json.example` para `.clasp.json` e coloque o ID do seu projeto do Apps Script. `npm run push` roda os testes e faz `clasp push` de `src/`.
2. No editor do Apps Script, execute **`setupLife`** uma vez e autorize as permissões:
   - planilha e Drive (o banco);
   - acesso externo (cotações, Banco Central, notícias);
   - gatilhos (rotina diária);
   - e-mail (resumo);
   - Agenda (ver e **criar** eventos).

   Ao publicar uma versão que pede permissão nova (como a Agenda com criação de eventos), o Google pede para autorizar de novo na primeira abertura.

   A função cria a pasta `Life` e a planilha `DB_Life`. Se ela já existe, só acrescenta as abas novas.
3. **Implantar → Nova implantação → App da Web** (executar como você, acesso **Qualquer pessoa**, para os apps do PC e do celular chegarem nele). Os dados continuam protegidos: cada navegador ou aparelho entra uma vez com um código de 6 dígitos enviado ao seu e-mail, e as funções de manutenção (`setupLife`, `resetarDadosLife`) só rodam pelo editor. Salve o link na tela inicial do celular.
4. (Opcional) **Configure a sua chave de IA**: cada pessoa usa a **própria** chave do Gemini (Google AI Studio). Em **Configurações do projeto → Propriedades do script**, crie `GEMINI_API_KEY` com a sua chave. Sem ela a IA fica desligada e o app usa as dicas automáticas. A chave **nunca** vai para o código nem para o repositório: ela fica só nas propriedades do seu projeto.
5. No app, em **Investimentos → Rotina diária → Ligar**, escolha o horário e se quer o e-mail.
6. (Opcional) **Assistente → Resumo da manhã**: ligue, escolha a hora e se vai por e-mail e/ou Telegram.
7. (Opcional) **Assistente → Telegram**: crie um bot no @BotFather, cole o token e mande `/start CÓDIGO` para o bot. O token fica nas propriedades do script; um gatilho busca as mensagens a cada 1–30 min (o app é só seu, então não há webhook).

### App no PC e no celular
1. Publique o web app com acesso **Qualquer pessoa** (os dados continuam protegidos: sem o código do e-mail, ninguém entra).
2. Baixe na aba **Releases** do GitHub: `Life-android.apk` no celular (permita instalar de fontes desconhecidas) e `Life-instalador-windows.exe` ou `Life-portatil-windows.exe` no PC.
3. No app, **Conectar ao meu servidor**: cole o link que termina em `/exec` e digite o código que chega no seu e-mail. O app baixa tudo e passa a sincronizar sozinho.

### Primeiro uso
1. **Módulos → Backup → Importar arquivo…**: escolha `dados/dados-reais.json` (modo substituir). Entram o ponto e toda a configuração do salário.
   Depois importe `dados/contas-reais.json`, que já vem no modo **mesclar** (não apaga nada; importar de novo atualiza em vez de duplicar).
2. **Início → ajustar**: informe o saldo atual da conta.
3. **Financeiro → Fixas & parcelamentos**: aluguel, internet, assinaturas, parcelas.
4. **Salário & benefícios → FGTS → Saldo inicial e taxas**: se quiser, ajuste pelo saldo do app FGTS.
5. **Investimentos → + Lançar investimento**: o que você já tem, com a data em que comprou.
6. **Mercado**: adicione à watchlist o que quer acompanhar, com preço-alvo.

---

## Privacidade

O repositório tem só o código. Ficam fora dele, pelo `.gitignore` em modo lista de permissão:
- as planilhas (`.xlsx`), os backups e os dados gerados (`dados/`);
- o preview gerado (`dist/`), que embute os dados de quem o gerou;
- o `.clasp.json` (ID do projeto) e os testes `*.local.test.js`.

Valores de salário, datas e contas nos testes e nos exemplos são fictícios.
