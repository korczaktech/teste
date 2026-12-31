# Backend Drosophila em Nebula

## Objetivo

Migrar a autoridade da simulacao para o backend: fisica, estado fisiologico, sensores, sistema nervoso, inferencia neural, PPO, R-STDP, evolucao, memoria de eventos, demonstracoes por imitacao e telemetria. O navegador permanece responsavel por Three.js, camera, controles visuais e apresentacao dos snapshots.

## Regra de autoridade

O servidor e a unica fonte de verdade do estado da mosca. O cliente nao calcula fisica, sensores, decisoes neurais, recompensas ou atualizacao de pesos. O cliente envia comandos administrativos e recebe snapshots versionados.

## Linguagem e transporte

A logica de dominio e os algoritmos devem ser implementados em Nebula (.nbx), compilados para codigo nativo pelo compilador Nebula.

O compilador/runtime atual nao expoe uma API de HTTP/WebSocket em Nebula. Portanto, o transporte sera um adaptador minimo, sem logica biologica ou de simulacao, responsavel apenas por HTTP/WebSocket, validacao de envelope, limites de tamanho e encaminhamento de mensagens para o processo Nebula. Esse adaptador nao pode atualizar estado da mosca nem calcular recompensas.

## Modulos Nebula planejados

| Modulo | Responsabilidade |
| --- | --- |
| `tipos.nbx` | Tipos compartilhados, vetores, configuracoes e estado serializavel |
| `matematica.nbx` | Vetores, matrizes pequenas, limites, RNG deterministico e funcoes numericas |
| `fisica.nbx` | Integracao temporal, gravidade, arrasto, colisao, contatos e aderencia passiva |
| `corpo.nbx` | Estado corporal, asas, seis pernas, motores e limites mecanicos |
| `ambiente.nbx` | Sala, paredes, comida, agua, vento, predadores e sensores ambientais |
| `fisiologia.nbx` | Energia, hidratacao, fadiga, saude, fome, sede, alimentacao, descanso e vida maxima |
| `sistema_nervoso.nbx` | Canais motores, atrasos, fadiga neural e bloqueios |
| `rede_neuronal.nbx` | Neuronios LIF, conectividade esparsa, traces e R-STDP |
| `cerebro.nbx` | Politica PPO, critico, amostragem, buffer, otimizador e taxa de aprendizado configuravel |
| `memoria.nbx` | Eventos, trajetorias, atribuicao temporal de credito e historico |
| `evolucao.nbx` | Populacao, genes, mutacao, selecao e avaliacao; avaliacao heuristica deve ser identificada como tal |
| `treinador.nbx` | Episodios fisicos paralelos, professores, coleta de experiencia e atualizacao |
| `imitacao.nbx` | Gravacao de demonstracoes, dataset observacao-acao e treino supervisionado |
| `telemetria.nbx` | Metricas, eventos, desempenho e snapshots |
| `persistencia.nbx` | Salvamento atomico e versionado de parametros, pesos, genomas e demonstracoes |
| `simulacao.nbx` | Orquestracao do tick, ciclo de vida e estado autoritativo |
| `protocolo.nbx` | Mensagens de entrada/saida entre transporte e nucleo |
| `main.nbx` | Inicializacao do processo e loop principal |

## Mapeamento dos modulos JavaScript atuais

- `src/ambiente_3d.js`: separar dados e regras ambientais para `ambiente.nbx`; geometria Three.js permanece no cliente.
- `src/cerebro_ia.js`: portar para `cerebro.nbx`; remover TensorFlow.js do navegador.
- `src/corpo_3d.js`: separar dinamica corporal em `corpo.nbx`; malhas e animacao visual permanecem no cliente.
- `src/evolucao.js`: portar algoritmo para `evolucao.nbx`, preservando a rotulagem da avaliacao heuristica.
- `src/main.js`: separar orquestracao para `simulacao.nbx`; inicializacao Three.js, camera e UI permanecem no cliente.
- `src/memoria_eventos.js`: portar para `memoria.nbx`.
- `src/rede_neuronal.js`: portar para `rede_neuronal.nbx`.
- `src/sistema_nervoso.js`: portar para `sistema_nervoso.nbx`.
- `src/telemetria.js`: calculo e agregacao vao para `telemetria.nbx`; desenho do grafico permanece no cliente.
- `src/treinador_fisico.js`: portar para `treinador.nbx`.
- `mosca.js`: auditar separadamente; nao deve continuar executando uma segunda simulacao paralela no navegador.

## Contrato do cliente

O cliente recebe snapshots com:
- identificador e sequencia do tick;
- tempo simulado e estado de vida;
- posicao, orientacao e velocidade;
- angulos/fases de asas e articulacoes das pernas;
- energia, hidratacao, fadiga e saude;
- recursos e objetos do ambiente;
- motores, sensores resumidos, recompensas e eventos;
- versao do modelo e estado do treinamento.

O cliente pode enviar apenas comandos explicitos: pausar/retomar, velocidade de exibicao, configurar taxa de aprendizado, configurar treino, iniciar/parar demonstracao, enviar controles durante demonstracao e solicitar snapshot. Comandos nao podem alterar diretamente posicao, velocidade, recompensa ou pesos.

## Requisitos preservados

- Arrasto linear 0.45 e angular 4.5, sem alteracao silenciosa.
- Taxa de aprendizado configuravel pela interface, validada no servidor.
- Velocidade padrao da simulacao 1x; velocidade de exibicao nao altera a dinamica do servidor.
- Vida maxima de 120 segundos simulados.
- Descanso voluntario somente quando as condicoes fisiologicas exigirem; recuperacao ate energia 100% e fadiga 0%.
- Aderencia passiva dos pes quando houver contato e carga/forca de asa baixa; nao e reflexo nem decisao neural.
- Nenhum comportamento de desvio de obstaculo deve ser introduzido como reflexo oculto.
- Demonstracoes humanas devem registrar observacoes e acoes sincronizadas, sem substituir o aprendizado autonomo posterior.

## Criterios de aceite

1. O navegador nao importa TensorFlow.js nem Rapier e nao executa ciclos de fisica ou aprendizado.
2. O backend Nebula e dono do estado e avanca ticks independentemente da taxa de quadros do navegador.
3. Reconexao do cliente recupera snapshot sem reiniciar a simulacao.
4. A taxa de aprendizado e escolhida no site, persistida e aplicada pelo backend.
5. Testes numericos cobrem integracao fisica, contatos, fisiologia, sensores, PPO, R-STDP, memoria, evolucao e serializacao.
6. Testes de protocolo cobrem mensagens invalidas, limites, reconexao e multiplos clientes.
7. Testes comportamentais verificam deslocamento, voo, pouso, alimentacao, hidratacao e descanso; alteracao de pesos isolada nao conta como prova de aprendizado.
8. O deploy so e considerado completo quando o health check, os testes e um teste de ponta a ponta com o cliente estiverem verdes.

## Ordem de migracao

1. Fixar contratos, tipos, protocolo e testes de referencia do comportamento JavaScript atual.
2. Implementar e testar matematica, fisica, ambiente, corpo e fisiologia em Nebula.
3. Portar sistema nervoso, LIF/R-STDP, PPO, memoria e evolucao.
4. Portar treinador e aprendizado por imitacao.
5. Implementar persistencia, loop autoritativo e snapshots.
6. Ligar o adaptador de transporte e trocar o cliente para renderizacao remota.
7. Rodar testes de regressao, carga, reconexao e comportamento antes de ativar a migracao em producao.
