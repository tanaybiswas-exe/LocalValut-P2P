const VaultCrypto = {
  async generateKey() {
    return await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  },

  async exportKey(key) {
    const raw = await crypto.subtle.exportKey("raw", key);
    return btoa(String.fromCharCode(...new Uint8Array(raw)));
  },

  async importKey(base64) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    return await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, true, [
      "encrypt",
      "decrypt",
    ]);
  },

  async encryptBuffer(key, arrayBuffer) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, arrayBuffer);
    const out = new Uint8Array(iv.byteLength + encrypted.byteLength);
    out.set(iv, 0);
    out.set(new Uint8Array(encrypted), iv.byteLength);
    return out.buffer;
  },

  async decryptBuffer(key, arrayBuffer) {
    const data = new Uint8Array(arrayBuffer);
    const iv = data.slice(0, 12);
    const ciphertext = data.slice(12);
    return await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  },

  async encryptText(key, text) {
    const encoded = new TextEncoder().encode(text);
    const buf = await this.encryptBuffer(key, encoded);
    return btoa(String.fromCharCode(...new Uint8Array(buf)));
  },

  async decryptText(key, base64) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const dec = await this.decryptBuffer(key, bytes.buffer);
    return new TextDecoder().decode(dec);
  },
};