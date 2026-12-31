// Stand-ins for the phone-only modules, so the app's real data code runs in Node.
const mem = new Map();
const AsyncStorage = {
  getItem: async k => mem.get(k) ?? null, setItem: async (k, v) => { mem.set(k, v); }, removeItem: async k => { mem.delete(k); },
  multiGet: async ks => ks.map(k => [k, mem.get(k) ?? null]), multiSet: async kv => { kv.forEach(([k, v]) => mem.set(k, v)); },
  multiRemove: async ks => { ks.forEach(k => mem.delete(k)); },
};
const nodeCrypto = require('crypto');
module.exports = {
  default: AsyncStorage, __esModule: true,
  AppState: { addEventListener: () => ({ remove() {} }) },
  CryptoDigestAlgorithm: { SHA256: 'sha256' },
  digestStringAsync: async (alg, s) => nodeCrypto.createHash(alg).update(s).digest('hex'),
  getRandomBytes: n => new Uint8Array(nodeCrypto.randomBytes(n)),
  documentDirectory: '/nowhere/', getInfoAsync: async () => ({ exists: true }),
};
