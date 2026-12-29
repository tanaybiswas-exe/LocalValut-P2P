class VaultP2P {
  constructor(callbacks) {
    this.cb = callbacks;
    this.peerId = Math.random().toString(36).substring(2, 8).toUpperCase();
    this.remotePeerId = null;
    this.ws = null;
    this.pc = null;
    this.dc = null;
    this.sharedKey = null;
    this.incomingFile = null;
    this.CHUNK_SIZE = 64 * 1024; // 64KB chunks
  }

  connectSignaling() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/ws/${this.peerId}`);

    this.ws.onopen = () => this.cb.onStatus("Waiting for peer...", false);

    this.ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "peers-list" && msg.peers.length > 0) {
        this.remotePeerId = msg.peers[0];
        await this.createOffer();
      } else if (msg.type === "peer-joined") {
        this.remotePeerId = msg.peerId;
      } else if (msg.type === "offer") {
        this.remotePeerId = msg.from;
        await this.handleOffer(msg.sdp);
      } else if (msg.type === "answer") {
        await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      } else if (msg.type === "ice") {
        if (this.pc && msg.candidate) {
          await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        }
      } else if (msg.type === "peer-left" && msg.peerId === this.remotePeerId) {
        this.remotePeerId = null;
        this.cb.onStatus("Peer disconnected", false);
        this.cb.onPeerChange(null);
      }
    };
  }

  setupPeerConnection() {
    this.pc = new RTCPeerConnection({ iceServers: [] }); // 100% LAN, no external STUN
    this.pc.onicecandidate = (e) => {
      if (e.candidate && this.remotePeerId) {
        this.ws.send(JSON.stringify({ type: "ice", target: this.remotePeerId, candidate: e.candidate }));
      }
    };
    this.pc.ondatachannel = (e) => {
      this.dc = e.channel;
      this.setupDataChannel();
    };
  }

  async createOffer() {
    this.setupPeerConnection();
    this.dc = this.pc.createDataChannel("vault", { ordered: true });
    this.setupDataChannel();

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.ws.send(JSON.stringify({ type: "offer", target: this.remotePeerId, sdp: offer }));
  }

  async handleOffer(sdp) {
    this.setupPeerConnection();
    await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this.ws.send(JSON.stringify({ type: "answer", target: this.remotePeerId, sdp: answer }));
  }

  setupDataChannel() {
    this.dc.binaryType = "arraybuffer";
    this.dc.onopen = async () => {
      this.cb.onStatus("P2P Encrypted Connected", true);
      this.cb.onPeerChange(this.remotePeerId);
      // Key exchange
      if (!this.sharedKey) {
        this.sharedKey = await VaultCrypto.generateKey();
        const exported = await VaultCrypto.exportKey(this.sharedKey);
        this.dc.send(JSON.stringify({ type: "key-exchange", key: exported }));
      }
    };

    this.dc.onmessage = async (e) => {
      if (typeof e.data === "string") {
        const msg = JSON.parse(e.data);
        if (msg.type === "key-exchange") {
          this.sharedKey = await VaultCrypto.importKey(msg.key);
        } else if (msg.type === "chat") {
          const text = await VaultCrypto.decryptText(this.sharedKey, msg.payload);
          this.cb.onChatMessage(text, "peer");
        } else if (msg.type === "file-meta") {
          this.incomingFile = {
            name: msg.name,
            size: msg.size,
            mime: msg.mime,
            received: 0,
            chunks: [],
            startTime: Date.now(),
          };
        } else if (msg.type === "file-end" && this.incomingFile) {
          const blob = new Blob(this.incomingFile.chunks, { type: this.incomingFile.mime });
          this.cb.onFileReceived(this.incomingFile.name, blob);
          this.incomingFile = null;
        }
      } else if (this.incomingFile) {
        const decrypted = await VaultCrypto.decryptBuffer(this.sharedKey, e.data);
        this.incomingFile.chunks.push(decrypted);
        this.incomingFile.received += decrypted.byteLength;
        this.cb.onProgress(this.incomingFile.name, this.incomingFile.received, this.incomingFile.size, this.incomingFile.startTime);
      }
    };
  }

  async sendChat(text) {
    if (!this.dc || this.dc.readyState !== "open" || !this.sharedKey) return;
    const encrypted = await VaultCrypto.encryptText(this.sharedKey, text);
    this.dc.send(JSON.stringify({ type: "chat", payload: encrypted }));
    this.cb.onChatMessage(text, "me");
  }

  async sendFile(file) {
    if (!this.dc || this.dc.readyState !== "open" || !this.sharedKey) return;
    this.dc.send(JSON.stringify({ type: "file-meta", name: file.name, size: file.size, mime: file.type }));

    let offset = 0;
    const startTime = Date.now();

    while (offset < file.size) {
      const slice = file.slice(offset, offset + this.CHUNK_SIZE);
      const buf = await slice.arrayBuffer();
      const encrypted = await VaultCrypto.encryptBuffer(this.sharedKey, buf);

      while (this.dc.bufferedAmount > 1024 * 1024 * 4) {
        await new Promise((r) => setTimeout(r, 20));
      }

      this.dc.send(encrypted);
      offset += buf.byteLength;
      this.cb.onProgress(file.name, offset, file.size, startTime);
    }

    this.dc.send(JSON.stringify({ type: "file-end" }));
  }
}