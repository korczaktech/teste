import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MongoTrainingPersistence } from "../mongo-persistence.js";

const CHUNK_BYTES = 8 * 1024 * 1024;

function createFakeMongo() {
  const documents = [];
  const matches = (document, query) => Object.entries(query).every(([key, value]) => {
    if (value && typeof value === "object" && "$ne" in value) return document[key] !== value.$ne;
    return document[key] === value;
  });
  const collection = {
    async createIndex() {},
    async findOne(query) {
      return documents.find(document => matches(document, query)) ?? null;
    },
    find(query) {
      return {
        sort() {
          return {
            async toArray() {
              return documents.filter(document => matches(document, query))
                .sort((a, b) => a.file.localeCompare(b.file) || a.index - b.index);
            },
          };
        },
      };
    },
    async insertMany(items) {
      documents.push(...items);
    },
    async replaceOne(filter, replacement) {
      const index = documents.findIndex(document => matches(document, filter));
      if (index >= 0) documents[index] = replacement;
      else documents.push(replacement);
    },
    async deleteMany(query) {
      for (let index = documents.length - 1; index >= 0; index -= 1) {
        if (matches(documents[index], query)) documents.splice(index, 1);
      }
    },
  };
  const client = {
    async connect() {},
    db() {
      return { collection: () => collection };
    },
    async close() {},
  };
  return { client, documents, collection };
}

test("MongoTrainingPersistence grava chunks e restaura PPO/LIF sem perda", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nebula-mongo-persistence-"));
  const fake = createFakeMongo();
  const ppo = Buffer.alloc(CHUNK_BYTES + 257, 0x5a);
  const lif = Buffer.from([0, 1, 2, 3, 127, 128, 254, 255]);
  try {
    await writeFile(path.join(directory, "drosophila-ppo.weights"), ppo);
    await writeFile(path.join(directory, "drosophila-lif.weights"), lif);
    const persistence = new MongoTrainingPersistence({
      uri: "mongodb://unit-test",
      clientFactory: () => fake.client,
    });
    await persistence.connect();
    const saved = await persistence.save(directory, { learningRate: 0.0003, brainBlend: 0.5 });
    assert.equal(saved.ppoBytes, ppo.length);
    assert.equal(saved.lifBytes, lif.length);
    const manifest = fake.documents.find(document => document._id === "latest");
    assert.equal(manifest.ppoChunks, 2);
    assert.equal(manifest.lifChunks, 1);
    assert.equal(manifest.learningRate, 0.0003);
    assert.equal(manifest.brainBlend, 0.5);

    await writeFile(path.join(directory, "drosophila-ppo.weights"), Buffer.from("overwritten"));
    await writeFile(path.join(directory, "drosophila-lif.weights"), Buffer.from("overwritten"));
    const restored = await persistence.load(directory);
    assert.equal(restored.learningRate, 0.0003);
    assert.equal(restored.brainBlend, 0.5);
    assert.deepEqual(await readFile(path.join(directory, "drosophila-ppo.weights")), ppo);
    assert.deepEqual(await readFile(path.join(directory, "drosophila-lif.weights")), lif);
    await persistence.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("MongoTrainingPersistence rejeita estado com chunks ausentes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nebula-mongo-incomplete-"));
  const fake = createFakeMongo();
  try {
    await writeFile(path.join(directory, "drosophila-ppo.weights"), Buffer.alloc(CHUNK_BYTES + 1, 0x31));
    await writeFile(path.join(directory, "drosophila-lif.weights"), Buffer.from("lif"));
    const persistence = new MongoTrainingPersistence({
      uri: "mongodb://unit-test",
      clientFactory: () => fake.client,
    });
    await persistence.connect();
    await persistence.save(directory);
    const missing = fake.documents.findIndex(document => document.kind === "chunk" && document.file === "ppo" && document.index === 1);
    fake.documents.splice(missing, 1);
    await assert.rejects(() => persistence.load(directory), /Estado de treinamento incompleto no MongoDB \(ppo\)/);
    await persistence.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("falha ao limpar chunks antigos não corrompe a versão atual confirmada", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nebula-mongo-cleanup-"));
  const fake = createFakeMongo();
  const deleteMany = fake.collection.deleteMany.bind(fake.collection);
  fake.collection.deleteMany = async query => {
    if (query.kind === "chunk" && query.version?.$ne) throw new Error("cleanup temporarily unavailable");
    return deleteMany(query);
  };
  const ppo = Buffer.from("ppo-current-version");
  const lif = Buffer.from("lif-current-version");
  try {
    await writeFile(path.join(directory, "drosophila-ppo.weights"), ppo);
    await writeFile(path.join(directory, "drosophila-lif.weights"), lif);
    const persistence = new MongoTrainingPersistence({ uri: "mongodb://unit-test", clientFactory: () => fake.client });
    await persistence.connect();
    await persistence.save(directory, { learningRate: 0.0007, brainBlend: 0.4 });
    await writeFile(path.join(directory, "drosophila-ppo.weights"), Buffer.from("overwritten"));
    await writeFile(path.join(directory, "drosophila-lif.weights"), Buffer.from("overwritten"));
    await persistence.load(directory);
    assert.deepEqual(await readFile(path.join(directory, "drosophila-ppo.weights")), ppo);
    assert.deepEqual(await readFile(path.join(directory, "drosophila-lif.weights")), lif);
    await persistence.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
