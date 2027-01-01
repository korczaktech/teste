# Backend Nebula — Simulador Drosophila 3D

## Arquitetura ativa

O navegador não executa o cérebro, a fisiologia nem a simulação física. O fluxo ativo é:

`Three.js (renderização) → HTTP → server.js (adaptador mínimo) → processo Nebula → snapshot`

- `server.js` mantém HTTP, validação de entrada, protocolo stdin/stdout e ciclo de vida do processo.
- `backend/servidor.nbx` é o processo persistente da simulação.
- `backend/simulacao.nbx` coordena organismo, cérebro, rede LIF, ambiente, fisiologia e telemetria.
- `src/remote.js` apenas solicita estado e desenha os snapshots no Three.js.
- O cliente não importa TensorFlow.js, Rapier ou os módulos JavaScript antigos da simulação.

## Módulos Nebula

| Módulo | Responsabilidade atual |
|---|---|
| `tipos.nbx` | Tipos do organismo, física e fisiologia |
| `matematica.nbx` | Limites, conversões e auxiliares de runtime |
| `fisica.nbx` | Integração 3D, gravidade, amortecimento, contato e limites |
| `fisiologia.nbx` | Idade, energia, hidratação, fadiga e descanso |
| `ambiente.nbx` | Limites, fontes de comida/água e ambiente |
| `corpo.nbx` | Saídas motoras, asas e impulso das pernas |
| `rede_neuronal.nbx` | Rede LIF esparsa, disparos, R-STDP e imitação |
| `cerebro.nbx` | Política ator-crítico com atualização PPO simplificada |
| `treinador.nbx` | Registro e atualização de transições PPO integrado |
| `imitacao.nbx` | Imitação do professor PPO para a rede LIF |
| `memoria.nbx` | Crédito temporal de eventos integrado à recompensa |
| `evolucao.nbx` | Mutação e avaliação heurística de genomas |
| `telemetria.nbx` | Resumo usado na serialização de snapshots |
| `persistencia.nbx` | Persistência de pesos PPO e LIF |
| `protocolo.nbx` | Envelope versionado validado no processo do servidor |
| `simulacao.nbx` | Ciclo integrado do organismo |
| `servidor.nbx` | Processo persistente e comandos do adaptador |

## Aprendizado

- Rede LIF: 150.000 neurônios, com 1.189.760 conexões esparsas.
- A rede mantém listas de neurônios ativos e atualiza apenas os ativos no passo normal.
- R-STDP modifica pesos com elegibilidade e dopamina.
- A política PPO fornece ações professoras; a rede LIF recebe atualização de imitação nas conexões que chegam aos neurônios motores.
- A taxa escolhida na interface é aplicada à política PPO e à aprendizagem LIF.
- O módulo de sistema nervoso aplica fadiga aos canais motores; a memória temporal propaga crédito de eventos.
- A política é um ator-crítico com clipping simplificado. Não deve ser descrita como implementação acadêmica completa de PPO/GAE.

## Simulação e ambiente

- Vida máxima: 120 segundos simulados.
- Fisiologia: energia, água, fadiga, necessidade de descanso e recuperação no solo. Água baixa gera necessidade de hidratação, não descanso; energia baixa ou fadiga alta provocam pouso e descanso até a recuperação.
- Recursos: reposicionamento de comida e água pelo adaptador.
- Ambiente: vento configurável e predador ativável.
- Física: integrador 3D próprio com gravidade, colisões com limites, contato com o solo, amortecimento linear `0.45` e angular `4.5`.

## Persistência

Os pesos da política PPO e da rede LIF são serializados pelo backend Nebula no diretório definido por `NEBULA_STATE_DIR` (padrão: `/tmp/drosophila-state`). O padrão é efêmero. Para persistência de produção, anexar um Render Persistent Disk em `/var/data`, definir `NEBULA_STATE_DIR=/var/data` e validar salvamento, reinicialização e recuperação.

## Validação automatizada

O workflow `.github/workflows/nebula-backend.yml` deve:
1. Instalar a versão fixada do compilador Nebula.
2. Executar `nebula check` em todos os módulos.
3. Gerar C11 e compilar o backend nativo.
4. Executar o smoke test do núcleo.
5. Executar o teste da rede LIF de 150 mil neurônios.
6. Executar a simulação autônoma integrada, incluindo disparos LIF e atualizações de imitação.
7. Salvar e recarregar pesos PPO e LIF.

A migração só pode ser considerada validada quando esse workflow estiver verde no commit atual e o processo de servidor passar pelos testes HTTP.

## Limitações conhecidas

1. A física Nebula ainda não equivale ao Rapier3D anterior: é um integrador próprio simplificado, sem solver rígido completo.
2. A marcha ainda não é uma implementação biomecânica completa de seis pernas com ciclo tripod validado.
3. A evolução genética ainda usa avaliação heurística; não valida cada genoma em episódios físicos.
4. A memória de eventos e parte da telemetria ainda precisam de integração mais profunda ao ciclo de aprendizado.
5. A persistência atual é temporária em `/tmp`.
6. Os módulos JavaScript antigos permanecem no repositório como referência e para testes de regressão; não são carregados pela interface remota.

## Deploy

O serviço Node deve iniciar com `npm start`; o script `postinstall` compila o processo Nebula. Configure o health check em `/healthz`. Para estado durável, anexar um disco ao serviço web pago em `/var/data` e definir `NEBULA_STATE_DIR=/var/data`. O disco é single-instance e elimina deploy sem downtime; planejar a breve interrupção.

O deploy do serviço Render ainda precisa ser verificado no workspace correto. Não considerar o backend em produção até confirmar o serviço, concluir um deploy saudável e verificar `/healthz`, `/api/config` e o fluxo real de snapshots.
