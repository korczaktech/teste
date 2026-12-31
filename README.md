# Drosophila 3D — Aprendizado ao Vivo

Simulador experimental de um organismo artificial inspirado em Drosophila. Executa no navegador via GitHub Pages, sem servidor de aplicação.

## Módulos

- `src/main.js`: inicialização, loop fixo de física, integração dos módulos e HUD.
- `src/cerebro_ia.js`: política ator-crítico em TensorFlow.js, exploração contínua e atualização online com objetivo PPO recortado.
- `src/rede_neuronal.js`: 150.000 neurônios LIF individuais em repouso, com limiar, potencial de ação, período refratário e conectividade sináptica esparsa em quatro camadas ocultas.
- `src/sistema_nervoso.js`: dez canais periféricos que recebem apenas a saída motora da rede neuronal, com latência, fadiga e bloqueio individual.
- `src/corpo_3d.js`: corpo visual articulado, sensores, atuadores e corpo rígido Rapier.
- `src/ambiente_3d.js`: sala, fontes de glicose/água, gradientes de odor, vento e predador.
- `src/telemetria.js`: histórico de recompensa e gráfico de aprendizado.

## Executar

Abra a página publicada pelo GitHub Pages. O navegador precisa permitir módulos ES, WebGL e acesso aos CDNs de Three.js, Rapier e TensorFlow.js.

## Controles

- **Pausar / Continuar**: interrompe ou retoma a simulação.
- **1× / 5× / 20×**: altera a velocidade simulada.
- **Novo cérebro**: cria uma política aleatória nova e reinicia corpo, metabolismo e telemetria.
- **Bloqueios nervosos**: desmarque um canal para impedir a condução dos pulsos.
- **Glicose / água**: adiciona fontes ao ambiente.
- **Vento**: liga/desliga correntes de ar; o controle deslizante altera a intensidade.
- **Predador**: introduz uma ameaça móvel.
- **Salvar / carregar cérebro**: exporta ou importa pesos, contador de treino e histórico em `cerebro_salvo.json`.

## Contrato sensorial

18 entradas: antenas de alimento (2), antenas de água (2), seis raios de distância, ameaça/luz (1), orientação/velocidade angular (3), contato tarsal (1), energia, hidratação e fadiga (3).

10 saídas motoras: frequência de asa esquerda/direita, ângulo de asa esquerda/direita, leme abdominal, pernas dianteiras/médias/traseiras, probóscide e pescoço. O fluxo é IA (comandos) → rede LIF (pulsos) → nervos periféricos → corpo físico.

## Limitações experimentais

O cérebro começa com pesos aleatórios e atualiza uma política online a partir de recompensas observadas. O treinamento PPO aqui é uma implementação compacta de laboratório, não um pipeline de pesquisa com rollout buffer extenso, GAE completo, múltiplas épocas e validação estatística. O corpo possui dinâmica rígida para o tronco; asas e pernas são apêndices visuais articulados, não um modelo completo de músculos, aerodinâmica de asas ou articulações rígidas independentes. A sala usa unidades métricas aproximadas.

A rede neuronal é uma simulação numérica LIF bioinspirada. As sinapses são conexões esparsas artificiais e os parâmetros não constituem uma reconstrução anatômica ou fisiológica validada de Drosophila. Não são neurônios biológicos reais.


## Testes automatizados

Execute localmente com Node.js 20 ou superior:

\`\`\`bash
npm test
\`\`\`

A suíte de regressão cobre contrato 18→10, latência e bloqueio nervoso, fadiga e recuperação, configuração CCD do Rapier, sensores, ambiente, telemetria, normalização e persistência do cérebro, topologia de 150.000 neurônios, repouso silencioso, disparo e propagação em camadas, saídas motoras e integração IA → rede → nervos. O workflow do GitHub Actions executa os testes antes de publicar; uma falha impede o deploy. O workflow do GitHub Actions executa os testes antes de publicar; uma falha impede o deploy.
