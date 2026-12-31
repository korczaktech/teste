(() => {
"use strict";

const world = document.getElementById("world");
const ctx = world.getContext("2d");
const eeg = document.getElementById("eeg");
const ectx = eeg.getContext("2d");

const NEURONS = 2000;
const FANOUT = 20;
const EDGES = NEURONS * FANOUT;
const DT = 1;
const REST = -70;
const THRESHOLD = -55;
const RESET = -70;
const TAU = 20;
const REFRACTORY_MS = 2;
const EXCITATORY = 1600;
const MOTOR_LEFT_START = 1800;
const MOTOR_RIGHT_START = 1900;

let voltage;
let current;
let refractory;
let excitatory;
let lastSpike;
let preTrace;
let postTrace;
let targets;
let weights;
let incomingOffsets;
let incomingEdges;
let dopamine = 0;
let simTime = 0;
let spikeCount = 0;
let spikesInWindow = 0;
let rateWindowStart = 0;
let spikeRate = 0;
let recentSpikes = [];
let eegHistory = new Array(300).fill(0);
let motorLeft = 0;
let motorRight = 0;
let meanVoltage = REST;

const fly = { x: 375, y: 250, angle: Math.random() * Math.PI * 2, speed: 0 };
const pointer = { x: -1000, y: -1000 };
let foods = [];
let shockCurrent = 0;
let lastFrame = performance.now();
let accumulator = 0;
let frameSpikeCount = 0;

function randomFood() {
  foods = [];
  for (let i = 0; i < 12; i++) {
    foods.push({
      x: 35 + Math.random() * (world.width - 70),
      y: 35 + Math.random() * (world.height - 70)
    });
  }
}

function buildBrain() {
  voltage = new Float32Array(NEURONS).fill(REST);
  current = new Float32Array(NEURONS);
  refractory = new Uint8Array(NEURONS);
  excitatory = new Uint8Array(NEURONS);
  lastSpike = new Float32Array(NEURONS).fill(-100000);
  preTrace = new Float32Array(NEURONS);
  postTrace = new Float32Array(NEURONS);
  targets = new Int32Array(EDGES);
  weights = new Float32Array(EDGES);

  for (let n = 0; n < NEURONS; n++) {
    excitatory[n] = n < EXCITATORY ? 1 : 0;
    for (let s = 0; s < FANOUT; s++) {
      const edge = n * FANOUT + s;
      let target = Math.floor(Math.random() * NEURONS);
      if (n < 200) target = 200 + Math.floor(Math.random() * 1600);
      else if (n >= 200 && n < 1600 && Math.random() < 0.42) {
        target = 1800 + Math.floor(Math.random() * 200);
      }
      targets[edge] = target;
      weights[edge] = excitatory[n]
        ? 18 + Math.random() * 10
        : -(20 + Math.random() * 10);
    }
  }

  const counts = new Int32Array(NEURONS);
  for (let edge = 0; edge < EDGES; edge++) counts[targets[edge]]++;
  incomingOffsets = new Int32Array(NEURONS + 1);
  for (let n = 0; n < NEURONS; n++) {
    incomingOffsets[n + 1] = incomingOffsets[n] + counts[n];
  }
  incomingEdges = new Int32Array(EDGES);
  const cursor = incomingOffsets.slice(0, NEURONS);
  for (let edge = 0; edge < EDGES; edge++) {
    const target = targets[edge];
    incomingEdges[cursor[target]++] = edge;
  }

  dopamine = 0;
  simTime = 0;
  spikeCount = 0;
  spikesInWindow = 0;
  rateWindowStart = 0;
  spikeRate = 0;
  recentSpikes = [];
  eegHistory.fill(0);
  motorLeft = 0;
  motorRight = 0;
}

function reward(amount) {
  dopamine = Math.min(1, dopamine + amount);
}

function stimulateShock() {
  shockCurrent = 95;
  for (let n = 100; n < 150; n++) current[n] += 110;
}

function injectSensors() {
  let leftOdor = 0;
  let rightOdor = 0;
  for (let i = 0; i < foods.length; i++) {
    const food = foods[i];
    const dx = food.x - fly.x;
    const dy = food.y - fly.y;
    const distance = Math.hypot(dx, dy);
    const strength = Math.max(0, 1 - distance / 240) * 38;
    const relative = Math.atan2(dy, dx) - fly.angle;
    const side = Math.sin(relative);
    leftOdor += strength * Math.max(0, -side + 0.35);
    rightOdor += strength * Math.max(0, side + 0.35);
  }

  const pointerDistance = Math.hypot(pointer.x - fly.x, pointer.y - fly.y);
  const visual = Math.max(0, 1 - pointerDistance / 150) * 55;
  for (let n = 0; n < 50; n++) current[n] += Math.min(95, leftOdor);
  for (let n = 50; n < 100; n++) current[n] += Math.min(95, rightOdor);
  for (let n = 100; n < 150; n++) current[n] += visual + shockCurrent;
  for (let n = 150; n < 200; n++) {
    if (Math.random() < 0.12) current[n] += 48;
  }
  shockCurrent *= 0.94;
}

function propagate(source) {
  const base = source * FANOUT;
  for (let s = 0; s < FANOUT; s++) {
    const edge = base + s;
    current[targets[edge]] += weights[edge];
    if (excitatory[source]) {
      const post = postTrace[targets[edge]];
      if (post > 0) {
        weights[edge] = Math.max(0.25, weights[edge] - 0.012 * post * (0.2 + dopamine));
      }
    }
  }
}

function applyPostSpike(neuron) {
  const start = incomingOffsets[neuron];
  const end = incomingOffsets[neuron + 1];
  for (let p = start; p < end; p++) {
    const edge = incomingEdges[p];
    const source = Math.floor(edge / FANOUT);
    if (excitatory[source] && preTrace[source] > 0) {
      weights[edge] = Math.min(22, weights[edge] + 0.018 * preTrace[source] * (0.2 + dopamine));
    }
  }
}

function biologicalStep() {
  simTime += DT;
  injectSensors();

  for (let n = 0; n < NEURONS; n++) {
    preTrace[n] *= 0.985;
    postTrace[n] *= 0.985;
    if (refractory[n] > 0) {
      refractory[n]--;
      voltage[n] = RESET;
      current[n] = 0;
      continue;
    }

    const dv = ((REST - voltage[n]) + current[n] * 1.15) * (DT / TAU);
    voltage[n] += dv;
    current[n] *= 0.55;

    if (voltage[n] >= THRESHOLD) {
      voltage[n] = RESET;
      refractory[n] = REFRACTORY_MS;
      preTrace[n] += 1;
      postTrace[n] += 1;
      lastSpike[n] = simTime;
      spikeCount++;
      spikesInWindow++;
      frameSpikeCount++;
      recentSpikes.push([simTime, n]);
      propagate(n);
      applyPostSpike(n);
    }
  }

  dopamine = Math.max(0, dopamine - 0.0008);
}

function updateMotor() {
  motorLeft = 0;
  motorRight = 0;
  for (let n = MOTOR_LEFT_START; n < MOTOR_RIGHT_START; n++) {
    if (simTime - lastSpike[n] < 12) motorLeft++;
  }
  for (let n = MOTOR_RIGHT_START; n < NEURONS; n++) {
    if (simTime - lastSpike[n] < 12) motorRight++;
  }

  const left = motorLeft / 100;
  const right = motorRight / 100;
  const thrust = Math.min(1, (left + right) * 1.8);
  fly.angle += (right - left) * 0.12;
  fly.speed += (thrust * 2.2 - fly.speed) * 0.08;
  fly.speed *= 0.995;
  fly.x += Math.cos(fly.angle) * fly.speed;
  fly.y += Math.sin(fly.angle) * fly.speed;

  if (fly.x < 12 || fly.x > world.width - 12) {
    fly.angle = Math.PI - fly.angle;
    fly.x = Math.max(12, Math.min(world.width - 12, fly.x));
  }
  if (fly.y < 12 || fly.y > world.height - 12) {
    fly.angle = -fly.angle;
    fly.y = Math.max(12, Math.min(world.height - 12, fly.y));
  }

  for (let i = foods.length - 1; i >= 0; i--) {
    if (Math.hypot(foods[i].x - fly.x, foods[i].y - fly.y) < 13) {
      foods.splice(i, 1);
      reward(1);
      if (foods.length < 5) randomFood();
    }
  }
}

function drawWorld() {
  ctx.clearRect(0, 0, world.width, world.height);
  ctx.strokeStyle = "#202832";
  ctx.lineWidth = 1;
  for (let x = 0; x <= world.width; x += 50) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, world.height); ctx.stroke();
  }
  for (let y = 0; y <= world.height; y += 50) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(world.width, y); ctx.stroke();
  }

  for (const food of foods) {
    ctx.fillStyle = "rgba(63,185,80,.12)";
    ctx.beginPath(); ctx.arc(food.x, food.y, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3fb950";
    ctx.beginPath(); ctx.arc(food.x, food.y, 5, 0, Math.PI * 2); ctx.fill();
  }

  ctx.save();
  ctx.translate(fly.x, fly.y);
  ctx.rotate(fly.angle);
  ctx.fillStyle = "rgba(200,220,255,.55)";
  ctx.beginPath();
  ctx.ellipse(-2, -5, 8, 3, -0.45, 0, Math.PI * 2);
  ctx.ellipse(-2, 5, 8, 3, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#e3b341";
  ctx.beginPath(); ctx.ellipse(0, 0, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ff5555";
  ctx.beginPath(); ctx.arc(7, -2, 2, 0, Math.PI * 2); ctx.arc(7, 2, 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawEEG() {
  const cutoff = simTime - 300;
  while (recentSpikes.length && recentSpikes[0][0] < cutoff) recentSpikes.shift();

  ectx.clearRect(0, 0, eeg.width, eeg.height);
  ectx.fillStyle = "#0d1117";
  ectx.fillRect(0, 0, eeg.width, eeg.height);

  const rowHeight = eeg.height / 20;
  for (let n = 0; n < NEURONS; n++) {
    const age = simTime - lastSpike[n];
    if (age < 12) {
      ectx.fillStyle = n >= 1800 ? "#58a6ff" : (n >= 1600 ? "#f85149" : "#3fb950");
      const x = eeg.width - age * (eeg.width / 300);
      const y = Math.floor(n / 100) * rowHeight;
      ectx.fillRect(x, y, 3, Math.max(2, rowHeight - 2));
    }
  }

  ectx.strokeStyle = "#facc15";
  ectx.lineWidth = 1.5;
  ectx.beginPath();
  for (let i = 0; i < eegHistory.length; i++) {
    const x = i * (eeg.width / (eegHistory.length - 1));
    const y = eeg.height - 35 - Math.min(150, eegHistory[i] * 1.7);
    if (i === 0) ectx.moveTo(x, y);
    else ectx.lineTo(x, y);
  }
  ectx.stroke();

  ectx.fillStyle = "#8b949e";
  ectx.font = "11px system-ui";
  ectx.fillText("Raster de disparos (verde: excitatório · vermelho: inibitório · azul: motor)", 10, eeg.height - 12);
  ectx.fillText("Atividade agregada", 10, 14);
}

function updateHud(cpuMs) {
  if (simTime - rateWindowStart >= 1000) {
    spikeRate = spikesInWindow;
    spikesInWindow = 0;
    rateWindowStart = simTime;
  }
  let sum = 0;
  for (let n = 0; n < NEURONS; n++) sum += voltage[n];
  meanVoltage = sum / NEURONS;
  document.getElementById("spikes-sec").textContent = Math.round(spikeRate) + " Hz";
  document.getElementById("sim-time").textContent = Math.round(simTime) + " ms";
  document.getElementById("cpu-ms").textContent = cpuMs.toFixed(2) + " ms";
  document.getElementById("mean-v").textContent = meanVoltage.toFixed(1) + " mV";
  document.getElementById("dopamine").textContent = dopamine.toFixed(2);
  document.getElementById("motors").textContent = motorLeft + " / " + motorRight;
  document.getElementById("energy").textContent = Math.max(0, 100 - simTime * 0.0008).toFixed(0) + "%";
  document.getElementById("plasticity").textContent = dopamine > 0.05 ? "Reforçada" : "Ativa";
}

function frame(now) {
  const elapsed = Math.min(50, now - lastFrame);
  lastFrame = now;
  accumulator += elapsed;
  const started = performance.now();
  frameSpikeCount = 0;

  let steps = 0;
  while (accumulator >= DT && steps < 20) {
    biologicalStep();
    accumulator -= DT;
    steps++;
  }
  updateMotor();
  eegHistory.push(frameSpikeCount);
  eegHistory.shift();
  drawWorld();
  drawEEG();
  updateHud(performance.now() - started);
  requestAnimationFrame(frame);
}

world.addEventListener("pointermove", event => {
  const rect = world.getBoundingClientRect();
  pointer.x = (event.clientX - rect.left) * world.width / rect.width;
  pointer.y = (event.clientY - rect.top) * world.height / rect.height;
});
world.addEventListener("pointerleave", () => {
  pointer.x = -1000;
  pointer.y = -1000;
});
world.addEventListener("pointerdown", event => {
  const rect = world.getBoundingClientRect();
  foods.push({
    x: (event.clientX - rect.left) * world.width / rect.width,
    y: (event.clientY - rect.top) * world.height / rect.height
  });
});
document.getElementById("reward").addEventListener("click", () => reward(1));
document.getElementById("shock").addEventListener("click", stimulateShock);
document.getElementById("food").addEventListener("click", randomFood);
document.getElementById("reset").addEventListener("click", () => {
  buildBrain();
  fly.x = world.width / 2;
  fly.y = world.height / 2;
  fly.angle = Math.random() * Math.PI * 2;
  fly.speed = 0;
});

buildBrain();
randomFood();
requestAnimationFrame(frame);
})();