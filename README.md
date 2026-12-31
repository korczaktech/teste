# Drosophila 3D — Aprendizado ao Vivo

Simulador experimental de um organismo artificial inspirado em Drosophila. Executa no navegador via GitHub Pages, sem servidor de aplicação.

## Módulos

- `src/main.js`: inicialização, física ao vivo, integração e HUD.
- `src/cerebro_ia.js`: política ator-crítico TensorFlow.js, amostragem gaussiana e atualização PPO.
- `src/treinador_fisico.js`: treinamento headless em quatro arenas Rapier paralelas, com episódios físicos, sensores e recompensas.
- `src/rede_neuronal.js`: 150.000 neurônios LIF simulados, com potenciais, período refratário e conectividade artificial esparsa.
- `src/sistema_nervoso.js`: dez canais periféricos com latência, fadiga e bloqueio experimental.
- `src/corpo_3d.js`: corpo visual, sensores proprioceptivos, atuadores e corpo rígido Rapier.
- `src/ambiente_3d.js`: sala, fontes de glicose/água, gradientes, vento e predador.
- `src/telemetria.js`: histórico de recompensa e gráfico de aprendizado.

## Executar

Abra a página publicada pelo GitHub Pages. O navegador precisa permitir módulos ES, WebGL e acesso aos CDNs de Three.js, Rapier e TensorFlow.js.

## Treinamento físico

O painel **Treinamento físico acelerado** executa quatro mundos Rapier sem renderização. Cada arena possui gravidade, colisões, corpo rígido, sensores e um alvo de alimento ou água. O PPO recebe as observações, escolhe ações motoras, aplica essas ações ao corpo físico e recebe recompensas por estabilidade, deslocamento até o alvo, consumo e sobrevivência. As experiências são coletadas em lote e usadas em atualizações PPO.

O treinamento pausa a simulação visível e retoma seu estado anterior ao terminar. É possível pausar e continuar o treinamento. O valor configurado representa episódios por arena; quatro arenas executam em paralelo.

A política PPO controla diretamente os atuadores físicos tanto no treinamento quanto na simulação ao vivo. A rede LIF e os nervos continuam simulados e exibidos no HUD como instrumentação experimental paralela; ainda não são o caminho motor que aplica força ao corpo. Essa separação evita treinar uma política com um atuador e executá-la com outro.

## Sensores e atuadores

21 entradas: antenas de odor/alimento (2), antenas de água (2), seis raios de distância, ameaça (1), orientação e velocidade angular (3), contato tarsal (1), energia, hidratação e fadiga (3), velocidade local para frente/lateral/vertical (3).

10 saídas motoras: frequência de asa esquerda/direita, ângulo de asa esquerda/direita, leme abdominal, pernas dianteiras/médias/traseiras, probóscide e pescoço. A física de asas converte os dois primeiros canais em sustentação e propulsão; os demais canais controlam atitude e apêndices visuais.

## Controles

- **Pausar / Continuar**: interrompe ou retoma a simulação.
- **1× / 5× / 20×**: altera a velocidade simulada.
- **Novo cérebro**: cria uma política aleatória e reinicia corpo, metabolismo e telemetria.
- **Treinamento físico acelerado**: executa episódios headless em Rapier e atualiza a política PPO.
- **Treinamento por épocas**: coleta experiência na simulação visível.
- **Bloqueios nervosos**: desmarque um canal para interromper a condução de pulsos no modelo neural.
- **Glicose / água**: adiciona fontes ao ambiente.
- **Vento**: liga/desliga correntes de ar e altera a intensidade.
- **Predador**: introduz uma ameaça móvel.
- **Salvar / carregar cérebro**: exporta ou importa pesos, contador de treino e histórico em `cerebro_salvo.json`.

## Limitações experimentais

O PPO é uma implementação compacta de laboratório com atualização por retorno TD de um passo; não é um pipeline de pesquisa com GAE completo, múltiplas épocas por rollout ou validação estatística. O corpo possui dinâmica rígida para o tronco; asas e pernas são apêndices visuais, não um modelo aerodinâmico completo nem articulações independentes. A arena e os parâmetros físicos são aproximações.

A rede neuronal é uma simulação numérica LIF bioinspirada. As sinapses são conexões artificiais e os parâmetros não constituem uma reconstrução anatômica ou fisiológica validada de Drosophila. Não são neurônios biológicos reais.
