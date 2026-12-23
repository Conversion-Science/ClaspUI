'use strict';

(() => {
  const storedKey = 'mapperAiVault';
  const unlockedKey = 'mapperAiVaultSession';
  const encode = value => new TextEncoder().encode(value);
  const pack = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const unpack = value => Uint8Array.from(atob(value),character => character.charCodeAt(0));
  const makeIv = () => crypto.getRandomValues(new Uint8Array(12));

  function createVault(storage) {
    const read = async (area,key) => (await area.get(key))[key];
    const cipher = async (key, data, salt) => {
      const iv = makeIv();
      const bytes = await crypto.subtle.encrypt({ name:'AES-GCM',iv },key,encode(JSON.stringify(data)));
      return { version:1,salt,iv:pack(iv),data:pack(bytes) };
    };
    const importKey = bytes => crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
    async function open(envelope, rawKey) {
      if (envelope.version !== 1) throw new Error('This saved vault uses an unsupported format.');
      const key = await importKey(unpack(rawKey));
      const bytes = await crypto.subtle.decrypt({ name:'AES-GCM',iv:unpack(envelope.iv) },key,unpack(envelope.data));
      return { key, records:JSON.parse(new TextDecoder().decode(bytes)) };
    }
    async function unlocked() {
      const envelope = await read(storage.local,storedKey);
      const rawKey = await read(storage.session,unlockedKey);
      if (!envelope || !rawKey) throw new Error('Unlock saved AI keys before using them.');
      return { ...await open(envelope,rawKey),salt:envelope.salt };
    }
    return {
      async status() {
        const envelope = await read(storage.local,storedKey);
        const rawKey = await read(storage.session,unlockedKey);
        if (!envelope || !rawKey) return { available:true,locked:true,exists:Boolean(envelope),entries:[] };
        const { records } = await open(envelope,rawKey);
        return { available:true,locked:false,exists:true,entries:Object.values(records).map(({ provider,model }) => ({ provider,model })) };
      },
      async unlock(passphrase) {
        const envelope = await read(storage.local,storedKey);
        if (typeof passphrase !== 'string' || passphrase.length > 256 || passphrase.length < (envelope ? 1 : 12)) {
          throw new Error(envelope ? 'Enter your vault passphrase.' : 'Use a vault passphrase of at least 12 characters.');
        }
        const salt = envelope?.salt || pack(crypto.getRandomValues(new Uint8Array(16)));
        const material = await crypto.subtle.importKey('raw',encode(passphrase),'PBKDF2',false,['deriveBits']);
        const bits = await crypto.subtle.deriveBits({ name:'PBKDF2',hash:'SHA-256',salt:unpack(salt),iterations:600000 },material,256);
        const rawKey = pack(bits);
        if (envelope) {
          try { await open(envelope,rawKey); }
          catch { throw new Error('Could not unlock the saved keys. Check the passphrase.'); }
        } else {
          await storage.local.set({ [storedKey]:await cipher(await importKey(bits),{},salt) });
        }
        await storage.session.set({ [unlockedKey]:rawKey });
      },
      async lock() { await storage.session.remove(unlockedKey); },
      async load(provider) {
        const { records } = await unlocked();
        return records[provider];
      },
      async save({ provider, model, key }) {
        const vault = await unlocked();
        vault.records[provider] = { provider,model,key };
        await storage.local.set({ [storedKey]:await cipher(vault.key,vault.records,vault.salt) });
      },
      async remove(provider) {
        const vault = await unlocked();
        delete vault.records[provider];
        await storage.local.set({ [storedKey]:await cipher(vault.key,vault.records,vault.salt) });
      }
    };
  }

  const api = { createVault };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspMapperAIVault = api;
})();
