(() => {
  const arena = document.querySelector("#arena");
  const mosca = document.querySelector("#mosca");
  const status = document.querySelector("#status");

  if (!arena || !mosca || !status) return;

  let clicks = 0;
  let x = 0;
  let y = 0;
  let targetX = 0;
  let targetY = 0;
  let lastMove = 0;

  function chooseTarget() {
    const maxX = Math.max(0, arena.clientWidth - mosca.offsetWidth);
    const maxY = Math.max(0, arena.clientHeight - mosca.offsetHeight);
    targetX = Math.random() * maxX;
    targetY = Math.random() * maxY;
  }

  function animate(time) {
    if (time - lastMove > 850) {
      chooseTarget();
      lastMove = time;
    }

    x += (targetX - x) * 0.045;
    y += (targetY - y) * 0.045;
    mosca.style.transform = `translate(${x}px, ${y}px) rotate(${Math.sin(time / 100) * 12}deg)`;
    requestAnimationFrame(animate);
  }

  function catchFly() {
    clicks += 1;
    status.textContent = `Cliques: ${clicks} — ${clicks >= 10 ? "Você conseguiu!" : "Ela continua voando."}`;
    chooseTarget();
  }

  mosca.addEventListener("click", catchFly);
  mosca.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      catchFly();
    }
  });

  chooseTarget();
  requestAnimationFrame(animate);
})();
