const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const myPeerIdEl = document.getElementById("myPeerId");
const connectedPeerEl = document.getElementById("connectedPeer");
const lanUrlEl = document.getElementById("lanUrl");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const progressWrap = document.getElementById("progressWrap");
const transferFileName = document.getElementById("transferFileName");
const transferStats = document.getElementById("transferStats");
const progressFill = document.getElementById("progressFill");
const receivedFiles = document.getElementById("receivedFiles");
const chatMessages = document.getElementById("chatMessages");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const sendBtn = document.getElementById("sendBtn");

const p2p = new VaultP2P({
  onStatus(text, isOnline) {
    statusText.textContent = text;
    const dot = statusBadge.querySelector(".dot");
    dot.className = `dot ${isOnline ? "online" : "offline"}`;
    sendBtn.disabled = !isOnline;
  },
  onPeerChange(peerText) {
    connectedPeerEl.textContent = peerText || "Waiting...";
  },
  onChatMessage(text, sender, senderId) {
    const div = document.createElement("div");
    div.className = `msg ${sender}`;
    div.textContent = sender === "me" ? text : `[${senderId}] ${text}`;
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  },
  onProgress(name, current, total, startTime) {
    progressWrap.classList.remove("hidden");
    const pct = Math.min(100, Math.round((current / total) * 100));
    const elapsed = Math.max(0.01, (Date.now() - startTime) / 1000);
    const mbps = (current / (1024 * 1024) / elapsed).toFixed(2);
    transferFileName.textContent = name;
    transferStats.textContent = `${pct}% • ${mbps} MB/s`;
    progressFill.style.width = `${pct}%`;
  },
  onFileReceived(name, blob) {
    const url = URL.createObjectURL(blob);
    const chip = document.createElement("div");
    chip.className = "file-chip";
    chip.innerHTML = `<span>📄 ${name}</span><a href="${url}" download="${name}">Download</a>`;
    receivedFiles.prepend(chip);
  },
});

myPeerIdEl.textContent = p2p.peerId;
p2p.connectSignaling();

// Smart QR Code: works on Local LAN, Cloudflare Tunnel, and Render
fetch("/api/info")
  .then((r) => r.json())
  .then((info) => {
    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    const shareUrl = isLocalhost ? info.url : window.location.origin;

    lanUrlEl.textContent = shareUrl;
    const qrContainer = document.getElementById("qrcode");
    qrContainer.innerHTML = "";
    if (window.QRCode) {
      new QRCode(qrContainer, {
        text: shareUrl,
        width: 180,
        height: 180,
      });
    }
  })
  .catch(() => {
    const shareUrl = window.location.origin;
    lanUrlEl.textContent = shareUrl;
  });

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  if (e.dataTransfer.files.length) p2p.sendFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener("change", () => {
  if (fileInput.files.length) p2p.sendFile(fileInput.files[0]);
});

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = chatInput.value.trim();
  if (!val) return;
  p2p.sendChat(val);
  chatInput.value = "";
});
