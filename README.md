# Drosophila 3D — Aprendizado ao Vivo

Simulador experimental de um organismo artificial inspirado em Drosophila. Executa no navegador via GitHub Pages, sem servidor de aplicação.

## Módulos

- `src/main.js`: inicialização, física ao vivo, integração e HUD.
- `src/cerebro_ia.js`: política ator-crítico TensorFlow.js, amostragem gaussiana e atualização PPO.
- `src/treinador_fisico.js`: treinamento headless em quatro arenas Rapier paralelas, cada uma com sua própria rede LIF para imitação guiada pelo PPO.
- `src/rede_neuronal.js`: 150.000 neurônios LIF com CSR, fila de neurônios ativos, sinal de Dale por origem e plasticidade R-STDP esparsa.
- `src/sistema_nervoso.js`: dez canais periféricos com latência, fadiga e bloqueio experimental.
- `src/corpo_3d.js`: corpo visual, sensores proprioceptivos, corpo rígido Rapier e CPG torácico rítmico para as asas.
- `src/ambiente_3d.js`: sala, fontes de glicose/água, gradientes, vento e predador.
- `src/telemetria.js`: histórico de recompensa e gráfico de aprendizado.

## Executar

Abra a página publicada pelo GitHub Pages. O navegador precisa permitir módulos ES, WebGL e acesso aos CDNs de Three.js, Rapier e TensorFlow.js.

## Treinamento físico

O painel **Treinamento físico acelerado** executa quatro mundos Rapier sem renderização. Cada arena possui gravidade, colisões, corpo rígido, sensores e um alvo de alimento ou água. O PPO recebe as observações, escolhe ações motoras, aplica essas ações ao corpo físico e recebe recompensas por estabilidade, deslocamento até o alvo, consumo e sobrevivência. As experiências são coletadas em lote e usadas em atualizações PPO.

O treinamento pausa a simulação visível e retoma seu estado anterior ao terminar. É possível pausar e continuar o treinamento. O valor configurado representa episódios por arena; quatro arenas e quatro redes LIF independentes executam em paralelo.

O PPO pilota as arenas físicas e atua como professor da rede LIF: as ações motoras do PPO são convertidas em disparos-alvo na camada de saída, enquanto cada rede aprende por R-STDP com dopamina derivada da recompensa física, incluindo punição contínua por contato com teto e paredes. As quatro redes de arena começam com uma cópia dos pesos atuais da rede LIF ativa, preservando o aprendizado de sessões anteriores. Ao fim do treinamento, os pesos das quatro redes são combinados e incorporados de volta à rede ativa; portanto, o aprendizado sináptico das arenas não é descartado. Cada arena mantém uma rede LIF independente de 150.000 neurônios. Na simulação ao vivo, com o slider em 0%, o PPO também ensina a rede; acima de 0%, o teacher forcing é suspenso para permitir avaliar as saídas LIF sem injetar os alvos. Os dez comandos LIF passam pelos dez nervos periféricos e podem ser misturados com PPO de 0% a 100%. O CPG torácico gera o ritmo base das asas.

## Rede LIF, CSR e plasticidade

A topologia usa 150.000 neurônios e oito conexões por neurônio de origem não motor (1.189.760 sinapses nesta versão). O grafo é armazenado em CSR: `rowPtr` e `colIdx` são `Uint32Array`, a intensidade é `Uint8Array`, e o sinal excitatório/inibitório é armazenado uma vez por neurônio em `neuronSign` (Lei de Dale). Os quatro arrays do grafo ocupam aproximadamente 6,7 MB. O buffer circular de elegibilidade usa três TypedArrays pré-alocados e ocupa 1,2 MB por rede.

A integração LIF percorre uma fila de neurônios ativos e propaga eventos apenas pelas arestas dos neurônios que dispararam. A plasticidade R-STDP mantém até 100.000 eventos de elegibilidade em um buffer circular de TypedArrays, com janela de aproximadamente 100 ms e sem Map ou objetos por sinapse. O sinal dopaminérgico, o erro motor entre PPO e LIF e os eventos de colisão modulam a atualização das intensidades sinápticas. A interface contabiliza quantas sinapses foram efetivamente modificadas por plasticidade, herança ou mutação. Isso é uma aproximação computacional experimental, não um modelo biológico validado. O processamento ainda ocorre em JavaScript/TypedArrays; não foi migrado para WebGPU ou WASM.

O controle motor possui um CPG senoidal no tórax (24 Hz de referência) para gerar o batimento base das asas. O slider de participação LIF permite comparar o controlador PPO com a rede LIF e testar a transição gradualmente. O treinamento headless atualiza PPO e ensina as quatro redes LIF por R-STDP. A interface exibe erro de imitação, frequência média, número de traços ativos e custo médio por passo LIF.

## Sensores e atuadores

21 entradas: antenas de odor/alimento (2), antenas de água (2), seis raios de distância, ameaça (1), orientação e velocidade angular (3), contato tarsal (1), energia, hidratação e fadiga (3), velocidade local para frente/lateral/vertical (3).

10 saídas motoras: frequência de asa esquerda/direita, ângulo de asa esquerda/direita, leme abdominal, pernas dianteiras/médias/traseiras, probóscide e pescoço. A física de asas converte os dois primeiros canais em sustentação e propulsão; os demais canais controlam atitude e apêndices visuais.

## Controles

- **Pausar / Continuar**: interrompe ou retoma a simulação.
- **1× / 5× / 20×**: altera a velocidade simulada.
- **Novo cérebro**: cria uma política aleatória e reinicia corpo, metabolismo e telemetria.
- **Treinamento físico acelerado**: executa episódios headless em Rapier, atualiza PPO e ensina as quatro redes LIF.
- **Treinamento por épocas**: coleta experiência na simulação visível.
- **Bloqueios nervosos**: desmarque um canal para interromper a condução de pulsos no modelo neural.
- **Glicose / água**: adiciona fontes ao ambiente.
- **Vento**: liga/desliga correntes de ar e altera a intensidade.
- **Predador**: introduz uma ameaça móvel.
- **Salvar / carregar cérebro**: exporta ou importa pesos, contador de treino e histórico em `cerebro_salvo.json`.

## Limitações experimentais

O PPO é uma implementação compacta de laboratório com atualização por retorno TD de um passo; não é um pipeline de pesquisa com GAE completo, múltiplas épocas por rollout ou validação estatística. O corpo possui dinâmica rígida para o tronco; asas e pernas são apêndices visuais, não um modelo aerodinâmico completo nem articulações independentes. A arena e os parâmetros físicos são aproximações.

A rede neuronal é uma simulação numérica LIF bioinspirada. As sinapses são conexões artificiais e os parâmetros não constituem uma reconstrução anatômica ou fisiológica validada de Drosophila. Não são neurônios biológicos reais.
