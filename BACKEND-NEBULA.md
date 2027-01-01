# Backend Nebula — Simulador Drosophila 3D

## Estado da migração

A simulação autoritativa é executada no processo nativo compilado a partir de Nebula. O navegador não calcula física, fisiologia, rede neural, cérebro, recompensas ou evolução.

`Three.js (renderização) → HTTP → server.js (adaptador mínimo) → processo Nebula → snapshot`

- `server.js` mantém HTTP, validação de entrada, serialização do protocolo stdin/stdout e ciclo de vida do processo.
- `backend/servidor.nbx` é o processo persistente da simulação.
- `backend/simulacao.nbx` coordena organismo, cérebro, rede LIF, ambiente, fisiologia e telemetria.
- `src/remote.js` envia comandos, recebe snapshots e renderiza o estado recebido.
- `index.html` carrega exclusivamente `src/remote.js`; os módulos JavaScript antigos não são importados pelo cliente.
- O estado local do navegador contém somente controles, métricas de apresentação e dados necessários à renderização. Não existe segundo estado físico local.

## Módulos Nebula

| Módulo | Responsabilidade |
|---|---|
| `tipos.nbx` | Tipos do organismo, física e fisiologia |
| `matematica.nbx` | Limites, conversões e auxiliares de runtime |
| `fisica.nbx` | Integração 3D, gravidade, amortecimento, contato e limites |
| `fisiologia.nbx` | Idade, energia, hidratação, fadiga e descanso |
| `ambiente.nbx` | Limites, fontes de comida/água e ambiente |
| `corpo.nbx` | Saídas motoras, asas e impulso das pernas |
| `rede_neuronal.nbx` | Rede LIF esparsa, disparos, R-STDP e imitação |
| `cerebro.nbx` | Política ator-crítico com atualização PPO simplificada |
| `treinador.nbx` | Registro e atualização de transições PPO |
| `imitacao.nbx` | Imitação da política professora pela rede LIF |
| `memoria.nbx` | Crédito temporal de eventos integrado à recompensa |
| `evolucao.nbx` | Mutação e avaliação heurística de genomas |
| `telemetria.nbx` | Resumo usado na serialização de snapshots |
| `persistencia.nbx` | Serialização dos pesos PPO e LIF |
| `protocolo.nbx` | Envelope versionado validado no processo do servidor |
| `simulacao.nbx` | Ciclo integrado do organismo |
| `servidor.nbx` | Processo persistente e comandos do adaptador |

## Aprendizado

- Rede LIF: 150.000 neurônios e 1.189.760 conexões esparsas.
- A rede mantém listas de neurônios ativos e atualiza apenas os ativos no passo normal.
- R-STDP modifica pesos com elegibilidade e dopamina.
- A política PPO fornece ações professoras; a rede LIF recebe atualização de imitação nas conexões que chegam aos neurônios motores.
- A taxa de aprendizado escolhida na interface é aplicada à política PPO e à aprendizagem LIF.
- O sistema nervoso aplica fadiga aos canais motores; a memória temporal propaga crédito de eventos.
- A política é um ator-crítico com clipping simplificado. Não é uma implementação acadêmica completa de PPO/GAE.
- A evolução genética disponível continua sendo uma triagem heurística, não uma avaliação de genomas em episódios físicos.

## Simulação e ambiente

- Vida máxima: 120 segundos simulados.
- Fisiologia: energia, água, fadiga, necessidade de descanso e recuperação no solo. Água baixa gera necessidade de hidratação, não descanso; energia baixa ou fadiga alta provocam pouso e descanso até a recuperação.
- Recursos: reposicionamento de comida e água pelo adaptador.
- Ambiente: vento configurável e predador ativável.
- Física: integrador 3D próprio com gravidade, colisões com limites, contato com o solo, amortecimento linear `0.45` e angular `4.5`.
- O seletor de velocidade controla o tamanho dos lotes de passos enviados ao backend; não cria um relógio de simulação no navegador.

## Persistência

Os arquivos binários de pesos PPO e LIF são gerados pelo processo Nebula e enviados ao MongoDB Atlas em chunks de até 8 MiB. O MongoDB mantém um manifesto `latest` que aponta para a versão integralmente gravada. A limpeza de versões antigas ocorre somente depois da confirmação do novo manifesto; falhas de limpeza não invalidam a versão atual.

- A inicialização conecta ao MongoDB e restaura os pesos antes de marcar o núcleo como pronto.
- O autosave é executado a cada 60 segundos quando o estado está marcado como alterado.
- O botão de salvar força uma gravação; o encerramento gracioso também tenta salvar.
- O diretório local (`NEBULA_STATE_DIR`, padrão `/tmp/drosophila-state`) é apenas staging temporário. O estado durável fica no MongoDB, portanto não depende de Render Persistent Disk.
- O status é exposto em `/api/persistence/status`; o serviço só fica pronto depois de conectar o MongoDB quando a persistência está configurada.

## API e autoridade do estado

- `GET /healthz`: estado do processo e commit implantado.
- `GET /readyz`: prontidão do núcleo Nebula e da persistência.
- `GET /api/config`: taxa, blend e autoridade da simulação.
- `GET /api/simulation/snapshot`: snapshot autoritativo.
- `POST /api/simulation/step`: avança a simulação no processo Nebula.
- `POST /api/simulation/episode` e `/reset`: reinicia episódio ou organismo.
- `POST /api/simulation/blend` e `/config/learning-rate`: configura aprendizagem.
- `POST /api/environment/food`, `/water`, `/wind` e `/predator`: altera o ambiente.
- `POST /api/evolution/run` e `GET /api/evolution/best`: evolução heurística.
- `POST /api/simulation/save` e `/load`: salvamento e restauração explícitos.

Todas as operações que alteram ou consultam o processo aguardam a inicialização completa. O adaptador serializa os comandos para preservar a ordem do protocolo e encerra o processo se uma resposta exceder o timeout, evitando respostas fora de sequência.

## Validação automatizada

O workflow `.github/workflows/nebula-backend.yml`:
1. Executa testes dos módulos JavaScript e auditoria de dependências.
2. Instala a versão fixada do compilador Nebula e valida todos os módulos.
3. Compila o processo nativo e testa o protocolo stdin/stdout.
4. Testa a API HTTP real contra o processo Nebula compilado.
5. Executa smoke tests de rede, fisiologia e persistência.
6. Aguarda o deploy do commit exato no Render e verifica prontidão, snapshot e MongoDB.

## Limitações funcionais conhecidas

1. A física Nebula ainda não equivale ao Rapier3D anterior: é um integrador próprio simplificado, sem solver rígido completo.
2. A marcha ainda não é uma implementação biomecânica completa de seis pernas com ciclo tripod validado.
3. A evolução genética ainda usa avaliação heurística; não valida cada genoma em episódios físicos.
4. A memória de eventos e parte da telemetria ainda precisam de integração mais profunda ao ciclo de aprendizado.
5. PPO é uma variante simplificada e não deve ser apresentada como PPO acadêmico completo.
6. Os módulos JavaScript antigos permanecem no repositório como referência e para testes de regressão; não são carregados pela interface remota.

## Deploy

O serviço Render `drosophila-simulation-backend` usa `npm start`; o `postinstall` compila o processo Nebula. O diretório local é transitório, mas a persistência de treinamento é fornecida pelo MongoDB Atlas. A migração de execução só é considerada validada quando o workflow do commit atual está verde e o smoke test confirma que esse mesmo commit está pronto no Render.
