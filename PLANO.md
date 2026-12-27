# Plano do Life — o que falta fazer

Lista de trabalho: cada item é marcado `[x]` quando está pronto **e testado**.
Ordem combinada: Casa → Kanban → Estudos (Moodle) → Bancos → ideias menores.
Regras de sempre: núcleo puro testado em Node; nada de dado real nos arquivos; depois de cada bloco
`npm test`, `clasp push`, varreduras em 0, commit e push.

## 1. Casa 3D — edição, decoração, controles, animação e som

### 1.1 Portas e janelas
- [x] Em "Editar planta", tocar numa parede (entre cômodos ou na borda da casa) abre o menu da parede
- [x] Tipos de abertura: porta, porta de correr, janela, janelão, passagem (sem porta), parede fechada
- [x] Posição ao longo da parede e largura editáveis (arrastar no 2D)
- [x] O 3D segue as aberturas marcadas; a regra automática só vale onde não há nada marcado
- [x] Compatível com as portas/janelas antigas (móvel em cima da linha)
- [x] Testes do núcleo (abertura na parede certa, largura, todos os cômodos alcançáveis)

### 1.2 Pintura e acabamento
- [x] Por cômodo: cor das paredes, piso (madeira, porcelanato, cimento, carpete), cor do teto
- [x] Parede de destaque: cor de uma parede só
- [x] Paleta pronta + cor livre

### 1.3 Decoração
- [x] Tapete, quadro, luminária, cortina, planta, prateleira, espelho (com cor)
- [x] Quadro/espelho/prateleira presos na parede; cortina na janela; tapete no chão (sem colisão)
- [x] Decoração não entra em "onde guardar" nem conta como móvel de inventário

### 1.4 Controles (troca sozinho pelo último usado)
- [x] Mouse + teclado: mouse vira a cabeça (pointer lock), WASD anda, Shift corre, Esc solta o mouse
- [x] Celular: polegar esquerdo anda (joystick), arrastar o lado direito vira a cabeça
- [x] Controle (Xbox/genérico, Gamepad API): analógico esquerdo anda, direito olha, A abre, B sai, gatilho corre
- [x] Olhar para cima/baixo com limite; sensibilidade ajustável
- [x] Mira no centro: o móvel olhado fica destacado e abre com clique/A/toque
- [ ] Testar controle de verdade no PC (navegador e app) e no Android (no teste automático foi simulado)

### 1.5 Animações
- [x] Portas abrem ao chegar perto e fecham depois; porta de correr desliza
- [x] Gavetas/portas do móvel abrem ao ver o que tem dentro
- [x] Transição suave entre vista de cima e andar (câmera voa até a porta)
- [x] Passo com leve balanço da câmera; luz do dia/noite pela hora
- [x] Respeitar "reduzir movimento" do sistema

### 1.6 Sons (gerados no aparelho, sem arquivos externos)
- [x] Passos (piso de madeira ≠ porcelanato), porta abrindo/fechando, gaveta, clique de interface
- [x] Liga/desliga e volume em Configurações (padrão: ligado, volume baixo)
- [x] Sons leves também no resto do app (concluir tarefa, salvar, alerta) — opcional na mesma chave

## 2. Kanban e projetos
- [x] Visão em quadro das Tarefas: A fazer / Fazendo / Feito + colunas próprias
- [x] Arrastar cartões entre colunas (mouse e toque), ordem salva
- [x] Projetos agrupando tarefas, com progresso; projeto ligado a meta move a meta
- [x] Animação ao mover/concluir

## 3. Estudos
### 3.1 Faculdade (Moodle)
- [x] Disciplinas, professor, horário, sala/link
- [x] Calendário do Moodle por link iCal (exportar calendário) → provas e entregas na Agenda, sem senha
- [x] Notas por avaliação com peso; média atual e "quanto preciso na próxima para passar"
- [x] Frequência com aviso perto do limite de faltas
- [x] Notas vindas de e-mail do Moodle ou importação do boletim (PDF/print → IA) — feito: colar texto/e-mail ou enviar PDF/print; leitura automática do Gmail entra com o bloco 4 (mesma permissão)
### 3.2 Cursos livres
- [x] Curso com progresso, horas, prazo e certificado (anexo em Documentos)
### 3.3 Recomendações de estudo
- [x] Plano semanal que respeita jornada e turno da noite
- [x] Revisão espaçada (flashcards com repetição no dia certo)
- [x] Cronômetro de foco que conta como hábito
- [x] IA sugere o que revisar a partir das notas baixas e das entregas próximas

## 4. Bancos (só leitura, sem custo)
- [ ] Android: ler notificações do banco ("compra aprovada R$ X em Y") e lançar como gasto (permissão ligada pelo usuário) — feito e compilando no CI; falta testar num celular de verdade
- [x] Servidor: ler e-mails de compra/Pix do Gmail e lançar (com conferência)
- [x] Gmail: ler também os e-mails de nota do Moodle e mandar para "Conferir notas" (Estudos)
- [x] Pasta do Drive: OFX colocado lá é importado sozinho
- [x] Evitar duplicata entre notificação, e-mail e extrato

## 5. Ideias menores
- [ ] Assinaturas: detectar cobranças que se repetem e somar no ano
- [ ] Manutenção do carro (óleo/revisão por km ou data) e da casa (filtro, gás, dedetização)
- [ ] Pessoas: aniversários, presentes já dados, "faz tempo que não fala com…"
- [ ] Imposto de renda: rascunho da declaração com o que o Life já sabe
- [ ] Diário e humor (uma linha por dia) cruzado com sono, turno e gastos

## 6. Pendências antigas
- [ ] "Criar meu servidor" sozinho num aparelho novo (Apps Script API)
- [ ] Cartão "Aparelhos" na versão web
- [ ] Atualizar MODULOS (01_Schema.js) e os dois READMEs a cada módulo novo
