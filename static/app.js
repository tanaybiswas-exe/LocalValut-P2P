const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const myDeviceNameEl = document.getElementById("myDeviceName");
const connectedPeerEl = document.getElementById("connectedPeer");
const lanUrlEl = document.getElementById("lanUrl");
const roomInput = document.getElementById("roomInput");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const syncClipboardBtn = document.getElementById("syncClipboardBtn");
const burnToggle = document.getElementById("burnToggle");
const progressWrap = document.getElementById("progressWrap");
const transferFileName = document.getElementById("transferFileName");
const transferStats = document.getElementById("transferStats");
const progressFill = document.getElementById("progressFill");
const receivedFiles = document.getElementById("receivedFiles");
const chatMessages = document.getElementById("chatMessages");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const sendBtn = document.getElementById("sendBtn");

let baseShareOrigin = window.location.origin;
let p2p = null;

function generateRoomCode() {
  return "V" + Math.floor(1000 + Math.random() * 9000);
}

const urlParams = new URLSearchParams(window.location.search);
let currentRoom = (urlParams.get("room") || generateRoomCode()).toUpperCase();
roomInput.value = currentRoom;

function updateQR() {
  const fullUrl = `${baseShareOrigin}/?room=${encodeURIComponent(currentRoom)}`;
  lanUrlEl.textContent = fullUrl;
  const qrContainer = document.getElementById("qrcode");
  qrContainer.innerHTML = "";
  if (window.QRCode) {
    new QRCode(qrContainer, { text: fullUrl, width: 180, height: 180 });
  }
}

function initP2P(roomCode) {
  if (p2p) p2p.disconnect();
  currentRoom = roomCode.toUpperCase().trim() || generateRoomCode();
  roomInput.value = currentRoom;

  p2p = new VaultP2P(currentRoom, {
    onStatus(text, isOnline) {
      statusText.textContent = text;
      const dot = statusBadge.querySelector(".dot");
      dot.className = `dot ${isOnline ? "online" : "offline"}`;
      sendBtn.disabled = !isOnline;
    },
    onPeerChange(peerText) {
      connectedPeerEl.textContent = peerText || "Waiting...";
    },
    onChatMessage(text, sender, senderName, burn) {
      const div = document.createElement("div");
      div.className = `msg ${sender} ${burn ? "burn" : ""}`;

      const body = document.createElement("div");
      body.textContent = text;

      const meta = document.createElement("div");
      meta.className = "msg-meta";
      const label = document.createElement("span");
      label.textContent = `${sender === "me" ? "You" : senderName}${burn ? " • 🔥 5s" : ""}`;

      const copyBtn = document.createElement("button");
      copyBtn.className = "copy-btn";
      copyBtn.type = "button";
      copyBtn.textContent = "Copy";
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text);
          copyBtn.textContent = "Copied!";
          setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
          if (burn && sender === "peer") {
            setTimeout(() => div.remove(), 5000);
          }
        } catch {
          copyBtn.textContent = "Error";
        }
      };

      meta.appendChild(label);
      meta.appendChild(copyBtn);
      div.appendChild(body);
      div.appendChild(meta);
      chatMessages.appendChild(div);
      chatMessages.scrollTop = chatMessages.scrollHeight;

      if (burn && sender === "peer") {
        setTimeout(() => {
          if (div.parentNode) div.remove();
        }, 5000);
      }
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
    onFileReceived(name, mime, blob) {
      const url = URL.createObjectURL(blob);
      const chip = document.createElement("div");
      chip.className = "file-chip";

      const top = document.createElement("div");
      top.className = "file-chip-top";
      top.innerHTML = `<span>📄 ${name}</span><a href="${url}" download="${name}">Download</a>`;
      chip.appendChild(top);

      if (mime && mime.startsWith("image/")) {
        const img = document.createElement("img");
        img.src = url;
        img.className = "file-preview";
        chip.appendChild(img);
      }

      receivedFiles.prepend(chip);
    },
  });

  myDeviceNameEl.textContent = p2p.deviceName;
  p2p.connectSignaling();
  updateQR();
}

// Fetch LAN URL for smart QR
fetch("/api/info")
  .then((r) => r.json())
  .then((info) => {
    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    baseShareOrigin = isLocalhost ? info.url : window.location.origin;
    initP2P(currentRoom);
  })
  .catch(() => {
    initP2P(currentRoom);
  });

// Join Room button
joinRoomBtn.addEventListener("click", () => {
  const code = roomInput.value.trim().toUpperCase();
  if (code) {
    window.history.replaceState({}, "", `/?room=${encodeURIComponent(code)}`);
    initP2P(code);
  }
});

// One-Click Clipboard Sync
syncClipboardBtn.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) return;
    p2p.sendChat(text, burnToggle.checked);
  } catch {
    alert("Clipboard permission denied. Paste manually in the chat box.");
  }
});

// Multi-file Drag & Drop
dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  if (e.dataTransfer.files.length) p2p.sendFiles(e.dataTransfer.files);
});
fileInput.addEventListener("change", () => {
  if (fileInput.files.length) p2p.sendFiles(fileInput.files);
});

// Chat Submit
chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = chatInput.value.trim();
  if (!val) return;
  p2p.sendChat(val, burnToggle.checked);
  chatInput.value = "";
});
