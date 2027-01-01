# Drosophila 3D — Núcleo Nebula

Simulador experimental de um organismo artificial inspirado em *Drosophila*. A física, a fisiologia, o sistema neural, o aprendizado e a evolução executam no backend compilado de Nebula. O navegador é responsável pela renderização Three.js e pelos controles da interface.

## Arquitetura atual

- src/remote.js: renderizador Three.js, HUD, controles e consumo de snapshots remotos. Não executa a física nem o cérebro.
- server.js: adaptador HTTP mínimo e ponte stdin/stdout entre Node e o processo Nebula.
- backend/servidor.nbx: processo persistente da simulação e protocolo de comandos.
- backend/fisica.nbx, fisiologia.nbx, ambiente.nbx, corpo.nbx: física, recursos, fisiologia e atuadores.
- backend/rede_neuronal.nbx: rede LIF esparsa com 150.000 neurônios e 1.189.760 sinapses, com plasticidade R-STDP modulada por dopamina.
- backend/cerebro.nbx: política ator-crítico experimental com atualização PPO-Clip simplificada.
- backend/sistema_nervoso.nbx, memoria.nbx, imitacao.nbx, treinador.nbx: canais motores, atribuição temporal de recompensa, imitação e treinamento.
- backend/evolucao.nbx: evolução genética por fitness heurístico.
- backend/persistencia.nbx: serialização dos pesos PPO e LIF.
- backend/telemetria.nbx, protocolo.nbx, simulacao.nbx: telemetria, contrato de mensagens e orquestração.

## Executar localmente

É necessário Node.js, um compilador C11 e acesso à internet para baixar o pacote Nebula.

~~~bash
npm install
npm start
~~~

O postinstall baixa o compilador Nebula definido em NEBULA_VERSION, valida o servidor, gera C11 e compila bin/nebula-backend. A API local usa PORT ou a porta 10000.

Para abrir a interface local apontando para o backend local, use:

    http://localhost:10000/

A página publicada no GitHub Pages usa o serviço Render configurado no cliente. O parâmetro de URL ?api=https://seu-backend permite apontar a interface para outro endpoint.

## Treinamento e comportamento

A simulação ao vivo e o treinamento usam o mesmo processo Nebula. O padrão é 1x. A velocidade altera a quantidade de passos físicos enviados por lote; cada passo usa timestep de 1/60 s e os lotes são limitados para não bloquear indefinidamente o processo.

O treinamento por episódios executa sequencialmente em uma arena física. Ao terminar um episódio, o organismo e os estados dinâmicos neurais são reiniciados, preservando os pesos aprendidos. A implementação atual não executa quatro arenas físicas paralelas.

A rede LIF tem 150.000 neurônios e 1.189.760 sinapses. O cérebro PPO é experimental e simplificado; não deve ser confundido com uma implementação de pesquisa completa de PPO com GAE. O aprendizado deve ser avaliado por mudanças comportamentais e testes físicos, não apenas por alterações de pesos.

Os controles ambientais permitem reposicionar glicose e água, configurar vento e ativar um predador. A fisiologia considera energia, hidratação, fadiga e limite de vida de 120 segundos. Quando a fadiga ou a energia atingem o limiar, o organismo mantém o estado de descanso até recuperar 100% de energia e 0% de fadiga; hidratação baixa é tratada como necessidade de beber, não como gatilho de descanso.

A evolução genética atual usa uma função heurística. O fitness não é uma medição física e os genomas ainda não passam por validação física automática.

## Persistência e limites operacionais

Os controles de salvar/carregar gravam e restauram pesos PPO e LIF em arquivos da instância Render. O diretório é configurável pela variável de ambiente DROSOPHILA_DATA_DIR; sem configuração, o padrão é /tmp e os arquivos são efêmeros. Para persistência durável entre deploys, configure essa variável para o caminho de um disco persistente montado no Render ou para um armazenamento externo.

O desempenho depende dos recursos do serviço Render. Não há garantia de uma quantidade fixa de episódios por segundo; o treinamento físico não deve ser apresentado como milhares de episódios reais por segundo.

## Testes e validação

~~~bash
node --test tests/*.test.js
bash scripts/build-nebula.sh
~~~

O workflow .github/workflows/nebula-backend.yml valida os módulos Nebula, compila o processo nativo, testa o protocolo stdin/stdout, exercita os endpoints do adaptador e executa testes de simulação e persistência.
