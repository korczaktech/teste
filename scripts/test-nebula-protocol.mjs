import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";

const binary = process.argv[2] ?? "/tmp/drosophila-server";
const child = spawn(binary, [], { stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: child.stdout });
const buffered = [];
const waiters = [];
let exited = false;
let exitDescription = "processo encerrou";

lines.on("line", (line) => {
  const waiter = waiters.shift();
  if (waiter) waiter.resolve(line);
  else buffered.push(line);
});
child.once("exit", (code, signal) => {
  exited = true;
  exitDescription = `processo encerrou (code=${code}, signal=${signal})`;
  while (waiters.length) waiters.shift().reject(new Error(exitDescription));
});

function nextLine(label, timeoutMs = 120_000) {
  if (buffered.length) return Promise.resolve(buffered.shift());
  if (exited) return Promise.reject(new Error(exitDescription));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = waiters.findIndex((item) => item.resolve === resolve);
      if (index >= 0) waiters.splice(index, 1);
      reject(new Error(`timeout aguardando resposta: ${label}`));
    }, timeoutMs);
    waiters.push({
      resolve: (line) => { clearTimeout(timer); resolve(line); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
  });
}

async function send(command, expectedPrefix, timeoutMs = 120_000) {
  console.log(`Enviando: ${command}`);
  child.stdin.write(`${command}\n`);
  const response = await nextLine(command, timeoutMs);
  if (!response.startsWith(expectedPrefix)) {
    throw new Error(`Resposta inesperada para ${command}: ${response}`);
  }
  console.log(`OK: ${command} -> ${response.slice(0, 100)}`);
}

try {
  console.log("Aguardando READY do backend Nebula...");
  const ready = await nextLine("READY", 600_000);
  if (ready !== "READY") throw new Error(`Handshake inesperado: ${ready}`);
  console.log("Handshake READY confirmado.");

  await send("PING", "PONG", 30_000);
  await send("SNAPSHOT", "SNAP|", 30_000);
  await send("RATE|0.001", "OK|RATE", 30_000);
  await send("INIT|0.0003|0.5", "SNAP|", 30_000);
  await send("BLEND|0.4", "OK|BLEND", 30_000);
  await send("FOOD", "SNAP|", 30_000);
  await send("WATER", "SNAP|", 30_000);
  await send("WIND|1|3", "SNAP|", 30_000);
  await send("PREDATOR|1", "SNAP|", 30_000);
  await send("STEP|2|0.0166666667", "SNAP|", 180_000);
  await send("EPISODE", "SNAP|", 180_000);
  await send("EVOLVE|1", "EVOLUTION|", 180_000);
  await send("STOP", "BYE");
  child.stdin.end();
  await Promise.race([
    once(child, "exit"),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  if (!exited) throw new Error("backend nao encerrou apos STOP");
  console.log("PROTOCOLO_NEBULA_OK");
} catch (error) {
  console.error(error);
  child.kill("SIGKILL");
  process.exitCode = 1;
} finally {
  lines.close();
  if (!exited) child.kill("SIGKILL");
}
