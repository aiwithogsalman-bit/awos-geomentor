let activeVersion = "arcmap";
let voiceCoachEnabled = false;
let attachedImage = null; // { base64, mimeType, dataUrl }
let screenStream = null;
let groundedData = { errors: [], guides: [], sources: [] };

const $ = (id) => document.getElementById(id);

// Theme init
const savedTheme = localStorage.getItem("awos-theme") || "dark";
document.documentElement.setAttribute("data-theme", savedTheme);
$("themeToggle").textContent = savedTheme === "dark" ? "🌙" : "☀️";

$("themeToggle").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("awos-theme", next);
  $("themeToggle").textContent = next === "dark" ? "🌙" : "☀️";
});

// Version Toggle
document.querySelectorAll("#versionToggle .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#versionToggle .seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeVersion = btn.dataset.version;
    const isArcMap = activeVersion === "arcmap";
    $("activeVersionBadge").textContent = isArcMap ? "ArcMap 10.x (Python 2.7)" : "ArcGIS Pro (Python 3)";
    $("codeVersionLabel").textContent = isArcMap ? "Python 2.7 (ArcMap 10.x)" : "Python 3 (ArcGIS Pro)";
  });
});

// Load grounded Esri JSON data
async function loadData() {
  try {
    const [errors, guides, sources] = await Promise.all([
      fetch("data/esri_errors.json").then((r) => r.json()),
      fetch("data/arcmap_guides.json").then((r) => r.json()),
      fetch("data/data_sources.json").then((r) => r.json())
    ]);
    groundedData = { errors, guides, sources };
    renderSidebar();
  } catch (err) {
    console.warn("Could not load data/*.json yet:", err);
  }
}

function renderSidebar() {
  $("guidesList").innerHTML = groundedData.guides
    .map((g, i) => `<button class="sidebar-item" onclick="askPreset('guide', ${i})"><strong>${g.title}</strong><small>Step-by-step guide</small></button>`)
    .join("");

  $("errorsList").innerHTML = groundedData.errors
    .map((e, i) => `<button class="sidebar-item" onclick="askPreset('error', ${i})"><strong>${e.code}</strong><small>${e.title}</small></button>`)
    .join("");

  $("sourcesList").innerHTML = groundedData.sources
    .map((s) => `<a class="sidebar-item" href="${s.url}" target="_blank" rel="noopener noreferrer"><strong>${s.name}</strong><small>${s.type}</small></a>`)
    .join("");
}

window.askPreset = (type, index) => {
  if (type === "guide") {
    const g = groundedData.guides[index];
    $("userInput").value = `Show me how to do ${g.title} and give me an arcpy script for it.`;
  } else {
    const e = groundedData.errors[index];
    $("userInput").value = `How do I fix ${e.code} (${e.title})?`;
  }
  sendMessage();
};

// Build relevant context snippets
function getContextSnippets(query) {
  const q = query.toLowerCase();
  const hits = [];
  groundedData.errors.forEach((e) => {
    if (q.includes(e.code.toLowerCase()) || q.includes(e.title.toLowerCase().slice(0, 10))) {
      hits.push(`${e.code}: ${e.title} | Cause: ${e.cause} | Fix: ${activeVersion === "arcmap" ? e.arcmap : e.pro}`);
    }
  });
  groundedData.guides.forEach((g) => {
    if (q.includes(g.title.toLowerCase().split(" ")[0])) {
      hits.push(`${g.title}: ${activeVersion === "arcmap" ? g.arcmap : g.pro}`);
    }
  });
  return hits.join("\n");
}

// Screenshot Upload & Ctrl+V Paste
$("attachBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) readImageFile(file);
  e.target.value = "";
});

window.addEventListener("paste", (e) => {
  const items = e.clipboardData?.items || [];
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) readImageFile(file);
      break;
    }
  }
});

function readImageFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const [prefix, base64] = dataUrl.split(",");
    const mimeMatch = prefix.match(/data:(.*);base64/);
    attachedImage = { base64, mimeType: mimeMatch?.[1] || "image/jpeg", dataUrl };
    $("previewThumb").src = dataUrl;
    $("previewLabel").textContent = file.name || "Pasted screenshot";
    $("attachmentPreview").style.display = "flex";
  };
  reader.readAsDataURL(file);
}

$("removeAttachmentBtn").addEventListener("click", clearAttachment);
function clearAttachment() {
  attachedImage = null;
  $("attachmentPreview").style.display = "none";
}

// Live ArcMap Screen Share (In-Memory Only)
$("shareScreenBtn").addEventListener("click", async () => {
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: "always" },
      audio: false
    });
    $("screenVideo").srcObject = screenStream;
    $("pipBox").style.display = "block";
    screenStream.getVideoTracks()[0].onended = stopScreenShare;
  } catch (err) {
    console.warn("Screen share cancelled:", err);
  }
});

function stopScreenShare() {
  if (screenStream) {
    screenStream.getTracks().forEach((t) => t.stop());
    screenStream = null;
  }
  $("screenVideo").srcObject = null;
  $("pipBox").style.display = "none";
}

$("stopShareBtn").addEventListener("click", stopScreenShare);
$("closePipBtn").addEventListener("click", stopScreenShare);

$("captureScreenBtn").addEventListener("click", () => {
  const video = $("screenVideo");
  if (!video.videoWidth) return;
  const scale = Math.min(1, 1280 / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
  attachedImage = { base64: dataUrl.split(",")[1], mimeType: "image/jpeg", dataUrl };
  $("previewThumb").src = dataUrl;
  $("previewLabel").textContent = "Live ArcMap capture";
  $("attachmentPreview").style.display = "flex";
  if (!$("userInput").value.trim()) {
    $("userInput").value = "Look at my current ArcMap screen and tell me the next step or fix the error shown.";
  }
  sendMessage();
});

// Voice Mode (SpeechRecognition + SpeechSynthesis)
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
if (SpeechRec) {
  recognition = new SpeechRec();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = () => $("micBtn").classList.add("listening");
  recognition.onend = () => {
    $("micBtn").classList.remove("listening");
    if ($("userInput").value.trim()) sendMessage();
  };
  recognition.onresult = (e) => {
    const transcript = Array.from(e.results).map((r) => r[0].transcript).join("");
    $("userInput").value = transcript;
  };
}

$("micBtn").addEventListener("click", () => {
  if (!recognition) return alert("Voice input requires Chrome or Edge.");
  try { recognition.start(); } catch {}
});

$("voiceCoachBtn").addEventListener("click", () => {
  voiceCoachEnabled = !voiceCoachEnabled;
  $("voiceCoachBtn").classList.toggle("active", voiceCoachEnabled);
  $("voiceCoachBtn").innerHTML = voiceCoachEnabled ? "🔊 <span>Voice Coach</span>" : "🔇 <span>Voice Coach</span>";
  if (!voiceCoachEnabled) stopSpeaking();
});

function speakText(rawText) {
  if (!voiceCoachEnabled || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const hasCode = /```/.test(rawText);
  let clean = rawText.replace(/```[\s\S]*?```/g, "").replace(/[*#`]/g, "").trim();
  if (hasCode) clean += " I have placed the script in the right panel.";
  const utter = new SpeechSynthesisUtterance(clean);
  utter.onstart = () => ($("stopSpeakBtn").style.display = "inline-flex");
  utter.onend = () => ($("stopSpeakBtn").style.display = "none");
  window.speechSynthesis.speak(utter);
}

function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  $("stopSpeakBtn").style.display = "none";
}
$("stopSpeakBtn").addEventListener("click", stopSpeaking);

// Send Message
$("sendBtn").addEventListener("click", sendMessage);
$("userInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

async function sendMessage() {
  const text = $("userInput").value.trim();
  if (!text && !attachedImage) return;

  addMessage("user", text || "Inspect attached screenshot", attachedImage?.dataUrl);
  const payload = {
    message: text,
    version: activeVersion,
    mode: $("modeSelect").value,
    contextSnippets: getContextSnippets(text),
    imageBase64: attachedImage?.base64 || null,
    imageMimeType: attachedImage?.mimeType || "image/jpeg"
  };

  $("userInput").value = "";
  clearAttachment();
  $("sendBtn").disabled = true;

  const loadingEl = addMessage("ai", "Thinking...");
  try {
    const res = await fetch("/.netlify/functions/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");

    const reply = data.reply || "No reply.";
    const codeMatch = reply.match(/```(?:python)?\s*([\s\S]*?)```/i);
    if (codeMatch) {
      $("codeOutput").textContent = codeMatch[1].trim();
    }
    loadingEl.querySelector(".msg-body").textContent = reply.replace(/```(?:python)?[\s\S]*?```/i, "\n[Script sent to right panel →]").trim();
    speakText(reply);
  } catch (err) {
    loadingEl.querySelector(".msg-body").textContent = "Error: " + err.message;
  } finally {
    $("sendBtn").disabled = false;
  }
}

function addMessage(role, text, imgUrl = null) {
  const div = document.createElement("div");
  div.className = `message ${role}`;
  const label = role === "ai" ? `AWOS GeoMentor • ${activeVersion === "arcmap" ? "ArcMap 10.x" : "ArcGIS Pro"}` : "You";
  div.innerHTML = `<div class="msg-meta">${label}</div><div class="msg-body"></div>`;
  div.querySelector(".msg-body").textContent = text;
  if (imgUrl) {
    const img = document.createElement("img");
    img.src = imgUrl;
    img.className = "chat-img";
    div.appendChild(img);
  }
  $("chatMessages").appendChild(div);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
  return div;
}

// Copy Code
$("copyCodeBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("codeOutput").textContent);
  $("copyCodeBtn").textContent = "Copied!";
  setTimeout(() => ($("copyCodeBtn").textContent = "Copy Code"), 1500);
});

// Founder Modal
$("openFounderBtn").addEventListener("click", () => ($("founderModal").style.display = "flex"));
$("closeFounderBtn").addEventListener("click", () => ($("founderModal").style.display = "none"));
$("founderModal").addEventListener("click", (e) => {
  if (e.target === $("founderModal")) $("founderModal").style.display = "none";
});

loadData();