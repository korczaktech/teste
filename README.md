# Drosophila 3D — Aprendizado ao Vivo

Simulador experimental de um organismo artificial inspirado em Drosophila. Executa no navegador via GitHub Pages, sem servidor de aplicação.

## Módulos

- `src/main.js`: inicialização, loop fixo de física, integração dos módulos e HUD.
- `src/cerebro_ia.js`: política ator-crítico em TensorFlow.js, exploração contínua e atualização online com objetivo PPO recortado.
- `src/sistema_nervoso.js`: dez canais periféricos com latência, fadiga e bloqueio individual.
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

10 saídas motoras: frequência de asa esquerda/direita, ângulo de asa esquerda/direita, leme abdominal, pernas dianteiras/médias/traseiras, probóscide e pescoço.

## Limitações experimentais

O cérebro começa com pesos aleatórios e atualiza uma política online a partir de recompensas observadas. O treinamento PPO aqui é uma implementação compacta de laboratório, não um pipeline de pesquisa com rollout buffer extenso, GAE completo, múltiplas épocas e validação estatística. O corpo possui dinâmica rígida para o tronco; asas e pernas são apêndices visuais articulados, não um modelo completo de músculos, aerodinâmica de asas ou articulações rígidas independentes. A sala usa unidades métricas aproximadas.

O sistema é bioinspirado, não é um cérebro de mosca real e não deve ser interpretado como uma simulação fisiológica validada.


## Testes automatizados

Execute localmente com Node.js 20 ou superior:

\`\`\`bash
npm test
\`\`\`

A suíte de regressão cobre contrato 18→10, latência e bloqueio nervoso, fadiga e recuperação, configuração CCD do Rapier, dimensão e finitude dos sensores, gradientes e consumo de fontes, vento, ameaças, telemetria, normalização do cérebro, formato de persistência, passo fixo de física, imports e referências DOM. O workflow do GitHub Actions executa os testes antes de publicar; uma falha impede o deploy.
