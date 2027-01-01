import { MongoClient } from "mongodb";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const CHUNK_BYTES = 8 * 1024 * 1024;
const FILES = {
  ppo: "drosophila-ppo.weights",
  lif: "drosophila-lif.weights",
};

export class MongoTrainingPersistence {
  constructor({ uri, database = "Drosophila", collection = "training_state", clientFactory }) {
    if (!uri) throw new Error("MONGODB_URI não configurada.");
    const clientOptions = {
      maxPoolSize: 2,
      serverSelectionTimeoutMS: 8000,
      retryWrites: true,
      promoteBuffers: true,
    };
    this.client = clientFactory ? clientFactory(uri, clientOptions) : new MongoClient(uri, clientOptions);
    this.databaseName = database;
    this.collectionName = collection;
    this.connected = false;
  }

  async connect() {
    await this.client.connect();
    this.collection = this.client.db(this.databaseName).collection(this.collectionName);
    await this.collection.createIndex({ savedAt: -1 });
    this.connected = true;
    return this;
  }

  async load(directory) {
    if (!this.connected) throw new Error("Persistência MongoDB não conectada.");
    const manifest = await this.collection.findOne({ _id: "latest" });
    if (!manifest) return null;
    const chunks = await this.collection.find({
      kind: "chunk",
      version: manifest.version,
    }).sort({ file: 1, index: 1 }).toArray();
    const files = { ppo: [], lif: [] };
    for (const chunk of chunks) {
      if (!files[chunk.file]) throw new Error("Chunk de persistência desconhecido.");
      files[chunk.file][chunk.index] = Buffer.from(chunk.data);
    }
    for (const key of ["ppo", "lif"]) {
      if (files[key].length !== manifest[ key + "Chunks" ] || files[key].some(part => !part)) {
        throw new Error(`Estado de treinamento incompleto no MongoDB (${key}).`);
      }
    }
    const ppoBuffer = Buffer.concat(files.ppo);
    const lifBuffer = Buffer.concat(files.lif);
    if ((Number.isFinite(manifest.ppoBytes) && ppoBuffer.length !== manifest.ppoBytes)
      || (Number.isFinite(manifest.lifBytes) && lifBuffer.length !== manifest.lifBytes)) {
      throw new Error("Tamanho dos pesos persistidos não corresponde ao manifesto MongoDB.");
    }
    await mkdir(directory, { recursive: true });
    await Promise.all([
      writeFile(path.join(directory, FILES.ppo), ppoBuffer),
      writeFile(path.join(directory, FILES.lif), lifBuffer),
    ]);
    return {
      learningRate: manifest.learningRate,
      brainBlend: manifest.brainBlend,
      savedAt: manifest.savedAt,
      version: manifest.version,
    };
  }

  async save(directory, metadata = {}) {
    if (!this.connected) throw new Error("Persistência MongoDB não conectada.");
    const [ppo, lif] = await Promise.all([
      readFile(path.join(directory, FILES.ppo)),
      readFile(path.join(directory, FILES.lif)),
    ]);
    const version = randomUUID();
    const documents = [];
    for (const [file, buffer] of [["ppo", ppo], ["lif", lif]]) {
      let index = 0;
      for (let offset = 0; offset < buffer.length; offset += CHUNK_BYTES) {
        documents.push({
          _id: `${version}:${file}:${index}`,
          kind: "chunk",
          version,
          file,
          index,
          data: buffer.subarray(offset, offset + CHUNK_BYTES),
        });
        index += 1;
      }
    }
    let committed = false;
    try {
      if (documents.length) await this.collection.insertMany(documents, { ordered: true });
      const savedAt = new Date();
      await this.collection.replaceOne({ _id: "latest" }, {
        _id: "latest",
        kind: "manifest",
        version,
        ppoChunks: documents.filter(item => item.file === "ppo").length,
        lifChunks: documents.filter(item => item.file === "lif").length,
        ppoBytes: ppo.length,
        lifBytes: lif.length,
        learningRate: metadata.learningRate,
        brainBlend: metadata.brainBlend,
        savedAt,
        schemaVersion: 1,
      }, { upsert: true });
      committed = true;
      await this.collection.deleteMany({ kind: "chunk", version: { $ne: version } }).catch(() => {});
      return { savedAt: savedAt.toISOString(), ppoBytes: ppo.length, lifBytes: lif.length };
    } catch (error) {
      if (!committed) await this.collection.deleteMany({ kind: "chunk", version }).catch(() => {});
      throw error;
    }
  }

  async close() {
    if (!this.connected) return;
    this.connected = false;
    await this.client.close();
  }
}

export function createMongoPersistence(options) {
  return new MongoTrainingPersistence(options);
}
