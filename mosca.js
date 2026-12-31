const canvas = document.getElementById("ambiente");
const ctx = canvas.getContext("2d");
const PX_POR_METRO = 75;
const TAMANHO_METROS = 10.0;
let ferramentaAtual = "comida";
function setFerramenta(f) {
  ferramentaAtual = f;
  document.querySelectorAll(".controles button").forEach(function(b) { b.classList.remove("ativo"); });
  document.getElementById("btn-" + f).classList.add("ativo");
}
function CerebroDrosophila() {
  this.total = 150000;
  this.v = new Float32Array(this.total);
  this.limiar = new Float32Array(this.total);
  for (let i = 0; i < this.total; i++) {
    this.limiar[i] = 0.65 + (Math.random() * 0.35);
  }
  this.energia = 0.80;
  this.agua    = 0.85;
  this.fadiga  = 0.05;
  this.medo    = 0.00;
  this.memoriasPerigo = [];
}
CerebroDrosophila.prototype.registrarTrauma = function(x, y) {
  this.medo = 1.0;
  this.memoriasPerigo.push({ x: x, y: y, intensidade: 1.0 });
  if (this.memoriasPerigo.length > 15) this.memoriasPerigo.shift();
};
CerebroDrosophila.prototype.cicloNeural = function(estimulos) {
  const t0 = performance.now();
  const sinalVisual = Math.min(1.0, estimulos.perigoMouse + (estimulos.obstaculoFrente ? 0.6 : 0));
  for (let i = 0; i < 90000; i++) {
    this.v[i] = sinalVisual * (0.7 + (i % 10) * 0.03);
  }
  const sinalOlfato = Math.max(estimulos.cheiroComida, estimulos.cheiroAgua);
  for (let i = 90000; i < 110000; i++) {
    this.v[i] = sinalOlfato * (0.75 + (i % 7) * 0.04);
  }
  let medoMemoria = 0;
  for (let i = 0; i < this.memoriasPerigo.length; i++) {
    const m = this.memoriasPerigo[i];
    const dist = Math.hypot(estimulos.x - m.x, estimulos.y - m.y);
    if (dist < 1.5) {
      medoMemoria = Math.max(medoMemoria, m.intensidade * (1 - dist / 1.5));
    }
    m.intensidade *= 0.9995;
  }
  this.memoriasPerigo = this.memoriasPerigo.filter(function(m) { return m.intensidade > 0.05; });
  if (estimulos.perigoMouse > 0.25) {
    this.medo = Math.min(1.0, this.medo + 0.35);
  } else {
    this.medo = Math.max(medoMemoria * 0.6, this.medo - 0.012);
  }
  const necessidadeFome = (1.0 - this.energia) * 1.3;
  const necessidadeSede = (1.0 - this.agua) * 1.6;
  let dispFuga = 0, dispComida = 0, dispAgua = 0, dispDescanso = 0;
  for (let i = 120000; i < 150000; i++) {
    if (this.medo > 0.45) {
      this.v[i] = this.medo * 1.2;
      if (this.v[i] > this.limiar[i]) dispFuga++;
    } else if (this.fadiga > 0.85) {
      this.v[i] = this.fadiga;
      if (this.v[i] > this.limiar[i]) dispDescanso++;
    } else if (necessidadeSede > necessidadeFome && estimulos.cheiroAgua > 0.05) {
      this.v[i] = estimulos.cheiroAgua * necessidadeSede;
      if (this.v[i] > this.limiar[i]) dispAgua++;
    } else if (estimulos.cheiroComida > 0.05 && this.energia < 0.92) {
      this.v[i] = estimulos.cheiroComida * necessidadeFome;
      if (this.v[i] > this.limiar[i]) dispComida++;
    } else {
      this.v[i] = 0.3;
    }
  }
  const cpuMs = (performance.now() - t0).toFixed(2);
  document.getElementById("cpu-ms").textContent = cpuMs + " ms";
  document.getElementById("lobo-visao").textContent = Math.round(sinalVisual * 100) + "%";
  document.getElementById("lobo-olfato").textContent = Math.round(sinalOlfato * 100) + "%";
  document.getElementById("lobo-memoria").textContent = this.memoriasPerigo.length + " zonas";
  if (dispFuga > 5000) return "FUGINDO";
  if (estimulos.sobreComida && this.energia < 0.96 && this.medo < 0.3) return "COMENDO";
  if (estimulos.sobreAgua && this.agua < 0.96 && this.medo < 0.3) return "BEBENDO";
  if (dispDescanso > 5000 || (this.fadiga > 0.65 && this.medo < 0.2)) return "DESCANSANDO";
  if (dispAgua > 2500) return "BUSCANDO_AGUA";
  if (dispComida > 2500) return "BUSCANDO_COMIDA";
  return "EXPLORANDO";
};
let cerebro = new CerebroDrosophila();
let mosca = {
  x: 5.0,
  y: 5.0,
  angulo: Math.random() * Math.PI * 2,
  velocidade: 1.5,
  voando: true
};
let vento = { angulo: 0.2, velocidade: 0.4 };
function mudarVento() {
  vento.angulo = Math.random() * Math.PI * 2;
  vento.velocidade = 0.2 + Math.random() * 0.8;
  const graus = Math.round((vento.angulo * 180) / Math.PI);
  document.getElementById("info-vento").textContent = graus + " graus (" + vento.velocidade.toFixed(1) + " m/s)";
}
const obstaculos = [
{ x: 2.2, y: 1.8, w: 0.4, h: 3.0 },
{ x: 6.8, y: 4.5, w: 0.4, h: 3.2 },
{ x: 3.5, y: 7.5, w: 2.5, h: 0.35 }
];
let fontesComida = [
{ x: 1.5, y: 1.5, quantidade: 100 },
{ x: 8.5, y: 2.2, quantidade: 100 }
];
let fontesAgua = [
{ x: 8.2, y: 8.2, quantidade: 100 },
{ x: 1.8, y: 8.0, quantidade: 100 }
];
let particulasOdor = [];
let mouse = { x: -10, y: -10, vx: 0, vy: 0, ultimoX: -10, ultimoY: -10 };
canvas.addEventListener("mousemove", function(e) {
  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) / PX_POR_METRO;
  const my = (e.clientY - rect.top) / PX_POR_METRO;
  mouse.vx = mx - mouse.ultimoX;
  mouse.vy = my - mouse.ultimoY;
  mouse.x = mx;
  mouse.y = my;
  mouse.ultimoX = mx;
  mouse.ultimoY = my;
});
canvas.addEventListener("mousedown", function(e) {
  const rect = canvas.getBoundingClientRect();
  const cx = (e.clientX - rect.left) / PX_POR_METRO;
  const cy = (e.clientY - rect.top) / PX_POR_METRO;
  if (ferramentaAtual === "comida") {
    fontesComida.push({ x: cx, y: cy, quantidade: 100 });
  } else if (ferramentaAtual === "agua") {
    fontesAgua.push({ x: cx, y: cy, quantidade: 100 });
  } else if (ferramentaAtual === "susto") {
    const d = Math.hypot(cx - mosca.x, cy - mosca.y);
    if (d < 1.2) {
      cerebro.registrarTrauma(cx, cy);
    }
  }
});
function resetarMosca() {
  cerebro = new CerebroDrosophila();
  mosca.x = 5.0;
  mosca.y = 5.0;
  mosca.voando = true;
}
function colideObstaculo(nx, ny) {
  if (nx < 0.15 || nx > 9.85 || ny < 0.15 || ny > 9.85) return true;
  for (let i = 0; i < obstaculos.length; i++) {
    const o = obstaculos[i];
    if (nx > o.x - 0.1 && nx < o.x + o.w + 0.1 && ny > o.y - 0.1 && ny < o.y + o.h + 0.1) {
      return true;
    }
  }
  return false;
}
let ultimoTempo = performance.now();
function simular(agora) {
  const dt = Math.min(0.05, (agora - ultimoTempo) / 1000);
  ultimoTempo = agora;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#1f242c";
  ctx.lineWidth = 1;
  for (let m = 0; m <= 10; m++) {
    const px = m * PX_POR_METRO;
    ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, canvas.height); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, px); ctx.lineTo(canvas.width, px); ctx.stroke();
  }
  if (Math.random() < 0.4) {
    for (let i = 0; i < fontesComida.length; i++) {
      particulasOdor.push({ x: fontesComida[i].x, y: fontesComida[i].y, tipo: "comida", vida: 1.0 });
    }
    for (let i = 0; i < fontesAgua.length; i++) {
      particulasOdor.push({ x: fontesAgua[i].x, y: fontesAgua[i].y, tipo: "agua", vida: 1.0 });
    }
  }
  let cheiroComidaMax = 0, anguloComida = 0;
  let cheiroAguaMax = 0, anguloAgua = 0;
  for (let i = particulasOdor.length - 1; i >= 0; i--) {
    const p = particulasOdor[i];
    p.x += (Math.cos(vento.angulo) * vento.velocidade + (Math.random() - 0.5) * 0.5) * dt;
    p.y += (Math.sin(vento.angulo) * vento.velocidade + (Math.random() - 0.5) * 0.5) * dt;
    p.vida -= dt * 0.14;
    if (p.vida <= 0 || p.x < 0 || p.x > 10 || p.y < 0 || p.y > 10) {
      particulasOdor.splice(i, 1);
      continue;
    }
    ctx.fillStyle = p.tipo === "comida" ? "rgba(63, 185, 80, " + (p.vida * 0.25) + ")" : "rgba(88, 166, 255, " + (p.vida * 0.25) + ")";
    ctx.beginPath();
    ctx.arc(p.x * PX_POR_METRO, p.y * PX_POR_METRO, 3, 0, Math.PI * 2);
    ctx.fill();
    const dist = Math.hypot(p.x - mosca.x, p.y - mosca.y);
    if (dist < 0.85) {
      const intensidade = p.vida * (1 - dist / 0.85);
      if (p.tipo === "comida" && intensidade > cheiroComidaMax) {
        cheiroComidaMax = intensidade;
        anguloComida = Math.atan2(p.y - mosca.y, p.x - mosca.x);
      }
      if (p.tipo === "agua" && intensidade > cheiroAguaMax) {
        cheiroAguaMax = intensidade;
        anguloAgua = Math.atan2(p.y - mosca.y, p.x - mosca.x);
      }
    }
  }
  ctx.fillStyle = "#30363d";
  for (let i = 0; i < obstaculos.length; i++) {
    const o = obstaculos[i];
    ctx.fillRect(o.x * PX_POR_METRO, o.y * PX_POR_METRO, o.w * PX_POR_METRO, o.h * PX_POR_METRO);
  }
  let sobreComida = null;
  for (let i = fontesComida.length - 1; i >= 0; i--) {
    const c = fontesComida[i];
    ctx.fillStyle = "#3fb950";
    ctx.beginPath();
    ctx.arc(c.x * PX_POR_METRO, c.y * PX_POR_METRO, 8 + (c.quantidade * 0.05), 0, Math.PI * 2);
    ctx.fill();
    if (Math.hypot(c.x - mosca.x, c.y - mosca.y) < 0.22) sobreComida = c;
    if (c.quantidade <= 0) fontesComida.splice(i, 1);
  }
  let sobreAgua = null;
  for (let i = fontesAgua.length - 1; i >= 0; i--) {
    const a = fontesAgua[i];
    ctx.fillStyle = "#58a6ff";
    ctx.beginPath();
    ctx.arc(a.x * PX_POR_METRO, a.y * PX_POR_METRO, 8 + (a.quantidade * 0.05), 0, Math.PI * 2);
    ctx.fill();
    if (Math.hypot(a.x - mosca.x, a.y - mosca.y) < 0.22) sobreAgua = a;
    if (a.quantidade <= 0) fontesAgua.splice(i, 1);
  }
  for (let i = 0; i < cerebro.memoriasPerigo.length; i++) {
    const m = cerebro.memoriasPerigo[i];
    ctx.strokeStyle = "rgba(248, 81, 73, " + (m.intensidade * 0.3) + ")";
    ctx.beginPath();
    ctx.arc(m.x * PX_POR_METRO, m.y * PX_POR_METRO, 1.5 * PX_POR_METRO, 0, Math.PI * 2);
    ctx.stroke();
  }
  const distMouse = Math.hypot(mouse.x - mosca.x, mouse.y - mosca.y);
  const velMouse = Math.hypot(mouse.vx, mouse.vy) * 60;
  const perigoMouse = distMouse < 1.4 ? Math.min(1.0, (1 - distMouse / 1.4) * (0.5 + velMouse * 0.2)) : 0;
  const anguloMouse = Math.atan2(mouse.y - mosca.y, mouse.x - mosca.x);
  const sensorFrenteX = mosca.x + Math.cos(mosca.angulo) * 0.35;
  const sensorFrenteY = mosca.y + Math.sin(mosca.angulo) * 0.35;
  const obstaculoFrente = colideObstaculo(sensorFrenteX, sensorFrenteY);
  const estado = cerebro.cicloNeural({
    x: mosca.x,
    y: mosca.y,
    perigoMouse: perigoMouse,
    cheiroComida: cheiroComidaMax,
    cheiroAgua: cheiroAguaMax,
    obstaculoFrente: obstaculoFrente,
    sobreComida: Boolean(sobreComida),
    sobreAgua: Boolean(sobreAgua)
});
  if (estado === "COMENDO" && sobreComida) {
    mosca.voando = false;
    mosca.velocidade = 0;
    cerebro.energia = Math.min(1.0, cerebro.energia + dt * 0.18);
    cerebro.fadiga = Math.max(0.0, cerebro.fadiga - dt * 0.12);
    sobreComida.quantidade -= dt * 8;
  } else if (estado === "BEBENDO" && sobreAgua) {
    mosca.voando = false;
    mosca.velocidade = 0;
    cerebro.agua = Math.min(1.0, cerebro.agua + dt * 0.25);
    cerebro.fadiga = Math.max(0.0, cerebro.fadiga - dt * 0.12);
    sobreAgua.quantidade -= dt * 8;
  } else if (estado === "DESCANSANDO") {
    mosca.voando = false;
    mosca.velocidade = 0.04;
    cerebro.fadiga = Math.max(0.0, cerebro.fadiga - dt * 0.18);
  } else {
    mosca.voando = true;
    if (estado === "FUGINDO") {
      mosca.velocidade = 2.8;
      mosca.angulo = anguloMouse + Math.PI + (Math.random() - 0.5) * 0.6;
      cerebro.fadiga = Math.min(1.0, cerebro.fadiga + dt * 0.14);
      cerebro.energia = Math.max(0.0, cerebro.energia - dt * 0.015);
    } else if (estado === "BUSCANDO_AGUA") {
      mosca.velocidade = 1.6;
      mosca.angulo = anguloAgua + (Math.random() - 0.5) * 0.45;
    } else if (estado === "BUSCANDO_COMIDA") {
      mosca.velocidade = 1.6;
      mosca.angulo = anguloComida + (Math.random() - 0.5) * 0.45;
    } else {
      mosca.velocidade = 1.3;
      if (Math.random() < 0.04) mosca.angulo += (Math.random() - 0.5) * 2.2;
      else mosca.angulo += (Math.random() - 0.5) * 0.25;
    }
  }
  if (mosca.voando) {
    cerebro.energia = Math.max(0.0, cerebro.energia - dt * 0.006);
    cerebro.agua    = Math.max(0.0, cerebro.agua - dt * 0.008);
    cerebro.fadiga  = Math.min(1.0, cerebro.fadiga + dt * 0.025);
  } else {
    cerebro.energia = Math.max(0.0, cerebro.energia - dt * 0.001);
    cerebro.agua    = Math.max(0.0, cerebro.agua - dt * 0.002);
  }
  if (obstaculoFrente && mosca.velocidade > 0) {
    mosca.angulo += 1.4;
  } else {
    const nx = mosca.x + Math.cos(mosca.angulo) * mosca.velocidade * dt;
    const ny = mosca.y + Math.sin(mosca.angulo) * mosca.velocidade * dt;
    if (!colideObstaculo(nx, ny)) {
      mosca.x = nx;
      mosca.y = ny;
    } else {
      mosca.angulo += Math.PI * 0.7;
    }
  }
  const pxX = mosca.x * PX_POR_METRO;
  const pxY = mosca.y * PX_POR_METRO;
  ctx.save();
  ctx.translate(pxX, pxY);
  ctx.rotate(mosca.angulo);
  const vibra = mosca.voando ? Math.sin(agora * 0.15) * 3 : 0;
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.beginPath();
  ctx.ellipse(-2, mosca.voando ? -5 - vibra : -2, 5, 2.2, mosca.voando ? -0.5 : -0.1, 0, Math.PI * 2);
  ctx.ellipse(-2, mosca.voando ? 5 + vibra : 2, 5, 2.2, mosca.voando ? 0.5 : 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = estado === "FUGINDO" ? "#f85149" : (mosca.voando ? "#e3b341" : "#8b949e");
  ctx.beginPath();
  ctx.ellipse(0, 0, 5.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ff4444";
  ctx.beginPath();
  ctx.arc(4.5, -1.8, 1.4, 0, Math.PI * 2);
  ctx.arc(4.5, 1.8, 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const elEstado = document.getElementById("estado");
  elEstado.textContent = estado;
  elEstado.style.background = estado === "FUGINDO" ? "#da3633" : (mosca.voando ? "#238636" : "#6e7681");
  document.getElementById("locomocao").textContent = mosca.voando ? "Voando (Asas ativas)" : "Pousada (Caminhando)";
  document.getElementById("pos-metros").textContent = mosca.x.toFixed(2) + "m, " + mosca.y.toFixed(2) + "m";
  document.getElementById("vel-real").textContent = mosca.velocidade.toFixed(2) + " m/s";
  document.getElementById("txt-energia").textContent = Math.round(cerebro.energia * 100) + "%";
  document.getElementById("bar-energia").style.width = (cerebro.energia * 100) + "%";
  document.getElementById("txt-agua").textContent = Math.round(cerebro.agua * 100) + "%";
  document.getElementById("bar-agua").style.width = (cerebro.agua * 100) + "%";
  document.getElementById("txt-fadiga").textContent = Math.round(cerebro.fadiga * 100) + "%";
  document.getElementById("bar-fadiga").style.width = (cerebro.fadiga * 100) + "%";
  document.getElementById("txt-medo").textContent = Math.round(cerebro.medo * 100) + "%";
  document.getElementById("bar-medo").style.width = (cerebro.medo * 100) + "%";
  requestAnimationFrame(simular);
}
requestAnimationFrame(simular);
