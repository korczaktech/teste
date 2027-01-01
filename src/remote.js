const API_BASE = new URLSearchParams(location.search).get("api")
  || (location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? "http://localhost:10000"
    : "https://drosophila-simulation-backend.onrender.com");
const $ = id => document.getElementById(id);
const ui = {
  status: $("status"), statusDot: $("status-dot"), loading: $("loading"), viewport: $("viewport"),
  pause: $("pause"), reset: $("reset"), speed: $("speed"), ai: $("ai-connection"),
  blend: $("brain-blend"), blendValue: $("brain-blend-value"), learningRate: $("learning-rate"),
  train: $("train"), physicsTrain: $("physics-train"), evolutionStart: $("evolution-start"),
  evolutionExport: $("evolution-export"), save: $("save"), load: $("load"),
  addFood: $("add-food"), addWater: $("add-water"), wind: $("wind"), predator: $("predator"), windPower: $("wind-power"),
};
const state = {
  connected: false, running: true, speed: 1, brainBlend: 0, training: false,
  trainingKind: "", trainingStop: false, snapshot: null, bestAlive: 0,
  lastSpikeCount: 0, lastSpikeAt: performance.now(), rewardHistory: [],
  lastStepAt: performance.now(), lastRenderAt: performance.now(), frames: 0, fpsAt: performance.now(),
  lastRequestMs: 0, evolution: null, epoch: 0, epochs: 0, epochDuration: 120,
};

let THREE;
let scene, camera, renderer, fly, leftWing, rightWing, foodMesh, waterMesh, predatorMesh, legs = [];
let cameraRadius = 10, cameraTheta = Math.PI / 4, cameraPhi = 1.05;
let dragging = false, dragPointer = null, lastPointer = { x: 0, y: 0 };

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

function setStatus(message, kind = "ready") {
  ui.status.textContent = message;
  ui.status.parentElement.classList.remove("ready", "warning");
  ui.status.parentElement.classList.add(kind);
}

function createFly() {
  const group = new THREE.Group();
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x8d6946, roughness: 0.62, metalness: 0.05 });
  const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 16), bodyMaterial);
  thorax.scale.set(0.92, 0.9, 1.2);
  group.add(thorax);

  const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), new THREE.MeshStandardMaterial({ color: 0x46372d, roughness: 0.7 }));
  abdomen.scale.set(0.8, 0.78, 1.75);
  abdomen.position.z = -0.23;
  group.add(abdomen);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), bodyMaterial);
  head.position.z = 0.23;
  group.add(head);

  const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x8e2632, roughness: 0.3 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), eyeMaterial);
    eye.position.set(side * 0.078, 0.025, 0.255);
    group.add(eye);
  }

  const wingMaterial = new THREE.MeshStandardMaterial({ color: 0x9fb8bf, transparent: true, opacity: 0.54, side: THREE.DoubleSide, roughness: 0.35 });
  leftWing = new THREE.Group();
  rightWing = new THREE.Group();
  for (const [wing, side] of [[leftWing, -1], [rightWing, 1]]) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 12), wingMaterial);
    mesh.scale.set(1.15, 0.06, 0.48);
    mesh.position.set(side * 0.17, 0.09, 0.015);
    wing.add(mesh);
    wing.position.set(side * 0.08, 0.07, 0.02);
    group.add(wing);
  }

  const legMaterial = new THREE.MeshStandardMaterial({ color: 0xb39a72, roughness: 0.8 });
  legs = [];
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.22, 6), legMaterial);
    leg.position.set(side * 0.12, -0.14, 0.12 - row * 0.18);
    leg.rotation.z = side * 0.65;
    leg.rotation.x = row === 0 ? -0.45 : row === 2 ? 0.45 : 0;
    group.add(leg);
    legs.push(leg);
  }
  return group;
}

function initScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101a24);
  camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  ui.viewport.prepend(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xb9d5e8, 0x29333b, 1.7));
  const sun = new THREE.DirectionalLight(0xffe4bb, 2.1);
  sun.position.set(4, 8, 5);
  sun.castShadow = true;
  scene.add(sun);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.12, 10), new THREE.MeshStandardMaterial({ color: 0x293b42, roughness: 0.95 }));
  floor.position.y = -0.06;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(10, 20, 0x526b72, 0x344950);
  grid.position.y = 0.005;
  scene.add(grid);

  const bounds = new THREE.EdgesGeometry(new THREE.BoxGeometry(10, 3, 10));
  const cage = new THREE.LineSegments(bounds, new THREE.LineBasicMaterial({ color: 0x557080, transparent: true, opacity: 0.4 }));
  cage.position.y = 1.5;
  scene.add(cage);

  foodMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshStandardMaterial({ color: 0x83d58b, emissive: 0x163c1d }));
  waterMesh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshStandardMaterial({ color: 0x61b9ed, emissive: 0x102b45 }));
  predatorMesh = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), new THREE.MeshStandardMaterial({ color: 0xd45d58, emissive: 0x3b1010, roughness: 0.6 }));
  predatorMesh.visible = false;
  scene.add(foodMesh, waterMesh, predatorMesh);

  fly = createFly();
  fly.position.set(0, 1, 0);
  fly.traverse(node => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
  scene.add(fly);

  resizeScene();
  window.addEventListener("resize", resizeScene);
  ui.viewport.addEventListener("contextmenu", event => event.preventDefault());
  ui.viewport.addEventListener("pointerdown", event => {
    if (event.button === 2 || (event.button === 0 && event.ctrlKey && event.shiftKey)) {
      dragging = true;
      dragPointer = event.pointerId;
      lastPointer = { x: event.clientX, y: event.clientY };
      ui.viewport.setPointerCapture(event.pointerId);
    }
  });
  ui.viewport.addEventListener("pointermove", event => {
    if (!dragging || event.pointerId !== dragPointer) return;
    const dx = event.clientX - lastPointer.x;
    const dy = event.clientY - lastPointer.y;
    lastPointer = { x: event.clientX, y: event.clientY };
    cameraTheta -= dx * 0.006;
    cameraPhi = Math.max(0.2, Math.min(Math.PI - 0.2, cameraPhi + dy * 0.006));
    updateCamera();
  });
  const stopDrag = () => { dragging = false; dragPointer = null; };
  ui.viewport.addEventListener("pointerup", stopDrag);
  ui.viewport.addEventListener("pointercancel", stopDrag);
  ui.viewport.addEventListener("wheel", event => {
    cameraRadius = Math.max(4, Math.min(22, cameraRadius + event.deltaY * 0.008));
    updateCamera();
  }, { passive: true });
  updateCamera();
}

function resizeScene() {
  if (!renderer || !camera) return;
  const width = Math.max(1, ui.viewport.clientWidth);
  const height = Math.max(1, ui.viewport.clientHeight);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

function updateCamera() {
  if (!camera) return;
  camera.position.set(
    cameraRadius * Math.sin(cameraPhi) * Math.cos(cameraTheta),
    cameraRadius * Math.cos(cameraPhi),
    cameraRadius * Math.sin(cameraPhi) * Math.sin(cameraTheta),
  );
  camera.lookAt(0, 1, 0);
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function setBar(id, value, color) {
  const element = $(id);
  if (!element) return;
  element.style.width = `${Math.max(0, Math.min(1, value)) * 100}%`;
  if (color) element.style.background = color;
}

function updateNerves(motors = []) {
  const container = $("nerves");
  if (!container) return;
  if (!container.childElementCount) {
    const names = ["Asa E", "Asa D", "Cabeça", "Probóscide", "Marcha F", "Marcha M", "Marcha T", "Giro", "Postura", "Reserva"];
    names.forEach((name, index) => {
      const row = document.createElement("div");
      row.className = "nerve";
      row.innerHTML = `<label>${name}</label><output id="motor-${index}">0.00</output>`;
      container.append(row);
    });
  }
  motors.forEach((value, index) => {
    const output = $(`motor-${index}`);
    if (output) output.textContent = Number(value).toFixed(2);
  });
}

function drawRewardChart() {
  const canvas = $("learning-chart");
  if (!canvas) return;
  const context = canvas.getContext("2d");
  const width = canvas.width, height = canvas.height;
  context.clearRect(0, 0, width, height);
  context.strokeStyle = "#273a48";
  context.lineWidth = 1;
  for (let y = 1; y < 4; y++) {
    context.beginPath(); context.moveTo(0, y * height / 4); context.lineTo(width, y * height / 4); context.stroke();
  }
  if (state.rewardHistory.length < 2) return;
  const min = Math.min(-1, ...state.rewardHistory);
  const max = Math.max(1, ...state.rewardHistory);
  context.strokeStyle = "#65c8bd";
  context.lineWidth = 2;
  context.beginPath();
  state.rewardHistory.forEach((value, index) => {
    const x = index / (state.rewardHistory.length - 1) * width;
    const y = height - (value - min) / (max - min || 1) * height;
    if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
  });
  context.stroke();
}

function updateSnapshot(snapshot) {
  state.snapshot = snapshot;
  const age = snapshot.age;
  const life = snapshot.alive ? Math.max(0, 1 - age / 120) : 0;
  setText("sim-clock", `${age.toFixed(1)} s simulados`);
  setText("position", `x ${snapshot.position.x.toFixed(2)} · y ${snapshot.position.y.toFixed(2)} · z ${snapshot.position.z.toFixed(2)}`);
  setText("life", `${(life * 100).toFixed(1)}%`);
  setBar("life-bar", life, "#df7777");
  setText("energy", `${(snapshot.energy * 100).toFixed(1)}%`);
  setBar("energy-bar", snapshot.energy);
  setText("hydration", `${(snapshot.hydration * 100).toFixed(1)}%`);
  setBar("hydration-bar", snapshot.hydration, "#62b8eb");
  setText("fatigue", `${(snapshot.fatigue * 100).toFixed(1)}%`);
  setBar("fatigue-bar", snapshot.fatigue, "#d5a35e");
  setText("dopamine", snapshot.dopamine.toFixed(3));
  setBar("dopamine-bar", (snapshot.dopamine + 1) / 2, "#c68be8");
  setText("generation", snapshot.ppoUpdates.toLocaleString("pt-BR"));
  setText("alive-time", `${age.toFixed(1)} s`);
  state.bestAlive = Math.max(state.bestAlive, age);
  setText("best-alive", `${state.bestAlive.toFixed(1)} s`);
  setText("reward-total", snapshot.totalReward.toFixed(3));
  setText("last-reward", snapshot.reward.toFixed(3));
  setText("collisions", snapshot.collisions.toLocaleString("pt-BR"));
  setText("event-count", snapshot.collisions.toLocaleString("pt-BR"));
  setText("last-event", snapshot.reward > 0.5 ? "Recurso / recompensa" : "Transição física");
  setText("updates", snapshot.ppoUpdates.toLocaleString("pt-BR"));
  setText("altitude", `${snapshot.position.y.toFixed(2)} m`);
  setText("neuron-count", "150.000");
  setText("neuron-active", snapshot.activeNeurons.toLocaleString("pt-BR"));
  setText("neuron-spikes", snapshot.lifSpikes.toLocaleString("pt-BR"));
  const now = performance.now();
  const delta = (now - state.lastSpikeAt) / 1000;
  if (delta > 0) setText("neuron-hz", `${Math.max(0, (snapshot.lifSpikes - state.lastSpikeCount) / delta).toFixed(0)} Hz`);
  state.lastSpikeCount = snapshot.lifSpikes;
  state.lastSpikeAt = now;
  setText("neuron-traces", "R-STDP");
  setText("neuron-changes", snapshot.synapseChanges.toLocaleString("pt-BR"));
  setText("neuron-step-ms", `${state.lastRequestMs.toFixed(1)} ms`);
  setText("physics-progress", `${snapshot.ppoUpdates} atualizações`);
  setText("physics-rate", "1 arena · online");
  setText("physics-reward", snapshot.totalReward.toFixed(3));
  setText("physics-updates", snapshot.ppoUpdates.toLocaleString("pt-BR"));
  setText("physics-samples", snapshot.steps.toLocaleString("pt-BR"));
  setText("physics-teacher-error", snapshot.imitationError.toFixed(3));
  setText("physics-lif-updates", snapshot.imitationUpdates.toLocaleString("pt-BR"));
  setText("backend", "Nebula C11 · Render");
  if (fly) {
    fly.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    fly.rotation.set(snapshot.rotation.x, snapshot.rotation.y, snapshot.rotation.z);
  }
  if (foodMesh) foodMesh.position.set(snapshot.food.x, Math.max(0.1, snapshot.food.y), snapshot.food.z);
  if (waterMesh) waterMesh.position.set(snapshot.water.x, Math.max(0.1, snapshot.water.y), snapshot.water.z);
  if (predatorMesh) { predatorMesh.visible = snapshot.predator.active; predatorMesh.position.set(snapshot.predator.x, 0.4, snapshot.predator.z); }
  if (ui.wind) ui.wind.textContent = snapshot.wind.active ? `Vento: ligado (${snapshot.wind.power.toFixed(1)})` : "Vento: desligado";
  if (ui.windPower) ui.windPower.value = String(snapshot.wind.power);
  setText("rest-state", snapshot.resting ? "Descansando" : snapshot.needsRest ? "Pousando" : snapshot.needsWater ? "Procurando água" : "Ativa");
  if (ui.predator) ui.predator.textContent = snapshot.predator.active ? "Predador: ativo" : "Predador: inativo";
  updateNerves(snapshot.motors);
  state.rewardHistory.push(snapshot.reward);
  if (state.rewardHistory.length > 120) state.rewardHistory.shift();
  drawRewardChart();
  setStatus(snapshot.alive ? "Núcleo Nebula ativo" : "Organismo encerrou o ciclo de vida", snapshot.alive ? "ready" : "warning");
  if (ui.loading) ui.loading.style.display = "none";
}

async function requestSnapshot() {
  const start = performance.now();
  const snapshot = await api("/api/simulation/snapshot");
  state.lastRequestMs = performance.now() - start;
  updateSnapshot(snapshot);
}

async function stepBatch(steps) {
  const start = performance.now();
  const snapshot = await api("/api/simulation/step", { method: "POST", body: JSON.stringify({ steps }) });
  state.lastRequestMs = performance.now() - start;
  updateSnapshot(snapshot);
  return snapshot;
}

async function simulationLoop() {
  if (!state.running || state.training || !state.connected) {
    setTimeout(simulationLoop, 100);
    return;
  }
  const now = performance.now();
  const elapsed = Math.max(1 / 60, (now - state.lastStepAt) / 1000);
  state.lastStepAt = now;
  const maxBatch = Math.max(4, Math.min(60, Math.round(state.speed * 4)));
  const steps = Math.max(1, Math.min(maxBatch, Math.round(elapsed * 60 * state.speed)));
  try {
    const snapshot = await stepBatch(steps);\n    if (!snapshot.alive && state.running && !state.training) {\n      setStatus("Ciclo de vida encerrado; iniciando nova geração com os pesos aprendidos.", "ready");\n      const nextGeneration = await api("/api/simulation/episode", { method: "POST", body: "{}" });\n      updateSnapshot(nextGeneration);\n      state.lastStepAt = performance.now();\n    }
  } catch (error) {
    setStatus(`Falha no passo Nebula: ${error.message}`, "warning");
  }
  setTimeout(simulationLoop, 25);
}

function renderLoop(now) {
  if (renderer && scene && camera) {
    const seconds = state.snapshot?.age ?? now / 1000;
    const motor = state.snapshot?.motors ?? [];
    const flap = Math.sin(seconds * Math.PI * 48) * 0.9;
    if (leftWing) leftWing.rotation.z = -0.2 + flap * (0.8 + Math.abs(motor[0] || 0) * 0.15);
    if (rightWing) rightWing.rotation.z = 0.2 - flap * (0.8 + Math.abs(motor[1] || 0) * 0.15);
    legs.forEach((leg, index) => { leg.rotation.z += Math.sin(seconds * 8 + index) * 0.0008; });
    renderer.render(scene, camera);
  }
  state.frames++;
  if (now - state.fpsAt >= 1000) {
    setText("fps", `${state.frames} FPS`);
    state.frames = 0;
    state.fpsAt = now;
  }
  requestAnimationFrame(renderLoop);
}

async function setBrainBlend(value) {
  const blend = Math.max(0, Math.min(1, Number(value)));
  const result = await api("/api/simulation/blend", { method: "POST", body: JSON.stringify({ brainBlend: blend }) });
  state.brainBlend = result.brainBlend;
  ui.blend.value = String(Math.round(blend * 100));
  ui.blendValue.textContent = `${Math.round(blend * 100)}%`;
  ui.ai.textContent = blend > 0 ? `PPO + LIF: ${Math.round(blend * 100)}%` : "PPO → corpo: 100%";
}

async function trainEpochs(kind = "epochs") {
  if (state.training) {
    state.trainingStop = true;
    return;
  }
  const epochs = kind === "physics" ? Math.max(1, Math.min(100, Number($("physics-episodes").value) || 1)) : Math.max(1, Math.min(1000, Number($("epoch-count").value) || 1));
  const duration = kind === "physics" ? 120 : Math.max(1, Math.min(120, Number($("epoch-duration").value) || 120));
  state.training = true;
  state.trainingKind = kind;
  state.trainingStop = false;
  state.epochs = epochs;
  state.epoch = 0;
  if (kind === "physics") ui.physicsTrain.textContent = "Parar treinamento físico";
  else ui.train.textContent = "Parar treinamento";
  try {
    for (let epoch = 0; epoch < epochs && !state.trainingStop; epoch++) {
      let remaining = Math.round(duration * 60);
      let completed = 0;
      let lastStepCount = state.snapshot?.steps ?? 0;
      while (remaining > 0 && !state.trainingStop) {
        while (!state.running && !state.trainingStop) await new Promise(resolve => setTimeout(resolve, 100));
        const batch = Math.min(2, remaining);
        const previousAge = state.snapshot?.age ?? 0;
        const snapshot = await stepBatch(batch);
        const advanced = Math.max(0, Math.min(batch, Math.round((snapshot.age - previousAge) * 60)));
        completed += advanced;
        remaining -= Math.max(advanced, snapshot.alive ? batch : 0);
        if (!snapshot.alive || advanced === 0) break;
        if (kind === "epochs") {
          setText("epoch-progress", `${epoch} / ${epochs}`);
          setText("epoch-time", `${(completed / 60).toFixed(1)} / ${duration} s`);
        } else {
          setText("physics-progress", `${epoch} / ${epochs}`);
          setText("physics-reward", snapshot.totalReward.toFixed(3));
        }
      }
      if (!state.trainingStop) {
        await api("/api/simulation/episode", { method: "POST", body: "{}" }).then(updateSnapshot);
        state.epoch = epoch + 1;
      }
    }
    setText("epoch-progress", `${state.epoch} / ${epochs}`);
    setStatus(state.trainingStop ? "Treinamento interrompido" : "Treinamento por episódios concluído", "ready");
  } catch (error) {
    setStatus(`Falha no treinamento: ${error.message}`, "warning");
  } finally {
    state.training = false;
    state.trainingKind = "";
    ui.train.textContent = "Iniciar treinamento";
    ui.physicsTrain.textContent = "Iniciar treino físico por episódios";
    state.lastStepAt = performance.now();
  }
}

async function runEvolution() {
  if (state.training) return;
  const generations = Math.max(1, Math.min(1000000, Number($("evolution-generations").value) || 1));
  ui.evolutionStart.disabled = true;
  ui.evolutionStart.textContent = "Executando heurística…";
  setStatus("Triagem genética heurística em execução", "ready");
  try {
    const result = await api("/api/evolution/run", { method: "POST", body: JSON.stringify({ generations }) });
    state.evolution = result;
    setText("evolution-progress", result.generation.toLocaleString("pt-BR"));
    setText("evolution-fitness", result.fitness.toFixed(4));
    setText("evolution-survival", result.estimates.survival.toFixed(3));
    setText("evolution-food-estimate", result.estimates.food.toFixed(3));
    setText("evolution-water-estimate", result.estimates.water.toFixed(3));
    setText("evolution-flight", result.estimates.flight.toFixed(3));
    setText("evolution-status", "Heurística concluída · sem teste físico");
    setText("evolution-test-status", "Não validado fisicamente");
    setStatus("Triagem heurística concluída; comportamento não validado", "ready");
  } catch (error) {
    setStatus(`Falha na evolução: ${error.message}`, "warning");
  } finally {
    ui.evolutionStart.disabled = false;
    ui.evolutionStart.textContent = "Executar triagem heurística";
  }
}

async function exportBestGenome() {
  try {
    const best = await api("/api/evolution/best");
    const blob = new Blob([JSON.stringify(best, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "drosophila-genoma-heuristico.json";
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    setStatus(`Falha ao exportar genoma: ${error.message}`, "warning");
  }
}

async function sendEnvironmentCommand(path, payload = {}) {
  const snapshot = await api(path, { method: "POST", body: JSON.stringify(payload) });
  updateSnapshot(snapshot);
  return snapshot;
}

function wireControls() {
  ui.pause.addEventListener("click", () => {
    state.running = !state.running;
    ui.pause.textContent = state.running ? "Pausar" : "Retomar";
    state.lastStepAt = performance.now();
  });
  ui.speed.addEventListener("change", () => {
    state.speed = Number(ui.speed.value) || 1;
    state.lastStepAt = performance.now();
  });
  ui.reset.addEventListener("click", async () => {
    try {
      const snapshot = await api("/api/simulation/reset", { method: "POST", body: "{}" });
      state.bestAlive = 0;
      state.rewardHistory = [];
      updateSnapshot(snapshot);
    } catch (error) { setStatus(`Falha ao reiniciar: ${error.message}`, "warning"); }
  });
  ui.ai.addEventListener("click", async () => {
    try { await setBrainBlend(state.brainBlend > 0 ? 0 : 1); }
    catch (error) { setStatus(error.message, "warning"); }
  });
  ui.blend.addEventListener("input", () => {
    const value = Number(ui.blend.value) / 100;
    ui.blendValue.textContent = `${ui.blend.value}%`;
    setBrainBlend(value).catch(error => setStatus(error.message, "warning"));
  });
  ui.learningRate.addEventListener("change", async () => {
    try {
      const value = Number(ui.learningRate.value);
      const result = await api("/api/config/learning-rate", { method: "POST", body: JSON.stringify({ learningRate: value }) });
      ui.learningRate.value = String(result.learningRate);
      setStatus(`Taxa de aprendizado: ${result.learningRate}`, "ready");
    } catch (error) { setStatus(error.message, "warning"); }
  });
  ui.train.addEventListener("click", () => trainEpochs("epochs"));
  ui.physicsTrain.addEventListener("click", () => trainEpochs("physics"));
  ui.evolutionStart.addEventListener("click", runEvolution);
  ui.evolutionExport.addEventListener("click", exportBestGenome);
  ui.addFood.addEventListener("click", async () => {
    try { await sendEnvironmentCommand("/api/environment/food"); setStatus("Fonte de glicose reposicionada", "ready"); }
    catch (error) { setStatus(`Falha ao adicionar glicose: ${error.message}`, "warning"); }
  });
  ui.addWater.addEventListener("click", async () => {
    try { await sendEnvironmentCommand("/api/environment/water"); setStatus("Fonte de água reposicionada", "ready"); }
    catch (error) { setStatus(`Falha ao adicionar água: ${error.message}`, "warning"); }
  });
  ui.wind.addEventListener("click", async () => {
    try { await sendEnvironmentCommand("/api/environment/wind", { active: !state.snapshot?.wind.active, power: Number(ui.windPower.value) }); }
    catch (error) { setStatus(`Falha ao configurar vento: ${error.message}`, "warning"); }
  });
  ui.windPower.addEventListener("change", async () => {
    if (!state.snapshot?.wind.active) return;
    try { await sendEnvironmentCommand("/api/environment/wind", { active: true, power: Number(ui.windPower.value) }); }
    catch (error) { setStatus(`Falha ao ajustar vento: ${error.message}`, "warning"); }
  });
  ui.predator.addEventListener("click", async () => {
    try { await sendEnvironmentCommand("/api/environment/predator", { active: !state.snapshot?.predator.active }); }
    catch (error) { setStatus(`Falha ao configurar predador: ${error.message}`, "warning"); }
  });
  ui.save.addEventListener("click", async () => {
    try { const result = await api("/api/simulation/save", { method: "POST", body: "{}" }); setStatus(result.durable ? "Pesos PPO e LIF salvos automaticamente no MongoDB Atlas" : "Pesos salvos apenas no armazenamento local", result.durable ? "ready" : "warning"); }
    catch (error) { setStatus(`Falha ao salvar: ${error.message}`, "warning"); }
  });
  ui.load.addEventListener("click", async () => {
    try { const result = await api("/api/simulation/load", { method: "POST", body: "{}" }); await requestSnapshot(); setStatus(result.durable ? "Pesos PPO e LIF restaurados do MongoDB Atlas" : "Pesos PPO e LIF carregados do armazenamento local", "ready"); }
    catch (error) { setStatus(`Falha ao carregar: ${error.message}`, "warning"); }
  });
}

async function waitForBackend() {
  const deadline = Date.now() + 900000;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const health = await api("/healthz");
      if (health.simulationAuthority === "nebula") return health;
      if (health.mode === "nebula-not-built" || health.mode === "nebula-failed") {
        throw new Error("O processo Nebula não está disponível no serviço.");
      }
      setStatus("Inicializando a rede neural de 150 mil neurônios no backend…", "ready");
    } catch (error) {
      lastError = error;
      if (/não está disponível/.test(error.message)) throw error;
      setStatus("Aguardando o backend Render iniciar…", "ready");
    }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error(lastError?.message || "Tempo limite aguardando o núcleo Nebula.");
}

async function boot() {
  document.addEventListener("visibilitychange", () => {
    state.lastStepAt = performance.now();
  });

  // Bind controls before optional graphics initialization. A WebGL failure
  // must never prevent the backend controls from becoming interactive.
  wireControls();
  updateNerves();

  let graphicsError = null;
  try {
    // Load graphics only after the controls are bound. A CDN outage must not
    // prevent the backend simulation or its controls from starting.
    THREE = await import("https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js");
    initScene();
  } catch (error) {
    graphicsError = error;
    console.error("Falha ao iniciar visualização 3D; mantendo os controles do backend ativos:", error);
    const canvas = renderer?.domElement;
    canvas?.remove();
    renderer?.dispose?.();
    renderer = null;
    if (ui.loading) {
      ui.loading.textContent = "Visualização 3D indisponível neste navegador. Os controles do backend continuam ativos.";
      ui.loading.style.display = "grid";
    }
  }

  try {
    await waitForBackend();
    await requestSnapshot();
    state.lastStepAt = performance.now();
    state.connected = true;
    setStatus(
      graphicsError ? "Backend Nebula conectado · visualização 3D indisponível" : "Núcleo Nebula conectado",
      graphicsError ? "warning" : "ready",
    );
    if (!graphicsError && ui.loading) ui.loading.style.display = "none";
    simulationLoop();
  } catch (error) {
    setStatus(`Backend Nebula indisponível: ${error.message}`, "warning");
    if (ui.loading) {
      ui.loading.textContent = "Backend Nebula indisponível. A simulação local foi desativada para evitar dois estados divergentes.";
      ui.loading.style.display = "grid";
    }
  }
  requestAnimationFrame(renderLoop);
}

window.addEventListener("error", event => {
  console.error("Erro não tratado na interface:", event.error || event.message);
  setStatus(`Erro na interface: ${event.message || "verifique o console"}`, "warning");
});
window.addEventListener("unhandledrejection", event => {
  const message = event.reason?.message || String(event.reason || "erro assíncrono");
  console.error("Falha assíncrona na interface:", event.reason);
  setStatus(`Falha assíncrona: ${message}`, "warning");
});

boot().catch(error => {
  console.error("Falha crítica ao iniciar interface:", error);
  setStatus(`Falha ao iniciar interface: ${error.message}`, "warning");
});
