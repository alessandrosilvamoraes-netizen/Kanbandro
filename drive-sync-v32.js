"use strict";
/* =====================================================================
   Kanbandro PWA — sincronização com o Google Drive
   ---------------------------------------------------------------------
   COMO ATIVAR (uma vez só):
   1. No Google Cloud Console, crie um projeto e ative a "Google Drive API".
   2. Em "Credenciais", crie um "ID do cliente OAuth" do tipo
      "Aplicativo da Web".
   3. Em "Origens JavaScript autorizadas", adicione o endereço do site,
      ex.: https://SEU-USUARIO.github.io
   4. Cole o ID gerado na constante GOOGLE_CLIENT_ID abaixo.

   O client_id de aplicativo web é público (não é segredo): pode ficar
   no código. O acesso é só ao escopo drive.file — o Kanbandro enxerga
   apenas o arquivo que ele mesmo cria (kanbandro-dados.json), nunca o
   restante do seu Drive.
   ===================================================================== */
const GOOGLE_CLIENT_ID = "1028573410702-e6e8cik7f25cnbi920a3rp1ersnsbaet.apps.googleusercontent.com";
const DRIVE_FILE_NAME = "kanbandro-dados.json";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

const driveConfigured = () =>
  !!GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.startsWith("COLE_");

let tokenClient = null;
let accessToken = localStorage.getItem("kb-drive-token") || sessionStorage.getItem("kb-drive-token") || "";
let tokenExpiry = +localStorage.getItem("kb-drive-token-exp") || +sessionStorage.getItem("kb-drive-token-exp") || 0;
let driveWasConnected = localStorage.getItem("kb-drive-connected") === "1";
let renewTimer = null;
let driveFileId = localStorage.getItem("kb-drive-file-id") || "";
let baseUpdatedAt = +localStorage.getItem("kb-drive-base") || 0; // último carimbo sincronizado (ancestral comum)
if (!driveWasConnected && driveFileId) { // já conectou em versão anterior
  driveWasConnected = true;
  localStorage.setItem("kb-drive-connected", "1");
}
let driveTimer = null, driveBusy = false, driveDirty = false;
let deferredInstall = null;

window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault(); deferredInstall = e;
});

function setSyncStatus(text) {
  const el = document.querySelector("#syncstatus");
  if (el) el.textContent = text;
}
function driveConnected() {
  return !!accessToken && Date.now() < tokenExpiry;
}
function initialSyncStatus() {
  if (!driveConfigured()) setSyncStatus("☁ Drive: falta configurar");
  else if (driveConnected()) setSyncStatus("☁ Drive conectado");
  else if (driveFileId) setSyncStatus("☁ Drive: toque em ↻ p/ reconectar");
  else setSyncStatus("☁ Somente neste aparelho");
}

/* Chamado pelo persist() a cada alteração local. */
function scheduleDriveSync() {
  if (!driveConfigured() || !driveConnected()) return;
  driveDirty = true;
  if (!navigator.onLine) { setSyncStatus("☁ Offline — sincroniza ao voltar"); return; }
  clearTimeout(driveTimer);
  driveTimer = setTimeout(() => driveUpload(), 2000); // debounce de 2s
}
window.addEventListener("online", () => { if (driveDirty) scheduleDriveSync(); });
window.addEventListener("offline", () => {
  if (driveConnected()) setSyncStatus("☁ Offline — sincroniza ao voltar");
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && driveDirty && driveConnected())
    driveUpload();
});

async function driveFetch(url, opts = {}) {
  const r = await fetch(url, {
    ...opts,
    headers: { Authorization: "Bearer " + accessToken, ...(opts.headers || {}) }
  });
  if (r.status === 401) { // token vencido
    accessToken = ""; tokenExpiry = 0;
    localStorage.removeItem("kb-drive-token");
    localStorage.removeItem("kb-drive-token-exp");
    setSyncStatus("☁ Drive: toque em ↻ p/ reconectar");
    throw new Error("unauthorized");
  }
  if (!r.ok) throw new Error("Drive HTTP " + r.status);
  return r;
}

async function driveFindFile() {
  const q = encodeURIComponent(
    `name='${DRIVE_FILE_NAME}' and trashed=false`);
  const r = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}` +
    `&fields=files(id,name,modifiedTime)&spaces=drive`);
  const data = await r.json();
  return (data.files && data.files[0]) || null;
}
async function driveCreateFile() {
  const r = await driveFetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: DRIVE_FILE_NAME, mimeType: "application/json" })
  });
  const f = await r.json();
  driveFileId = f.id;
  localStorage.setItem("kb-drive-file-id", driveFileId);
  return f;
}
async function driveDownload() {
  const r = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`);
  return r.json();
}
async function driveUpload() {
  if (driveBusy || !driveConnected()) return;
  if (!navigator.onLine) { setSyncStatus("☁ Offline — sincroniza ao voltar"); return; }
  driveBusy = true;
  setSyncStatus("☁ Sincronizando…");
  try {
    if (!driveFileId) {
      const found = await driveFindFile();
      if (found) {
        driveFileId = found.id;
        localStorage.setItem("kb-drive-file-id", driveFileId);
      } else await driveCreateFile();
    }
    await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${driveFileId}?uploadType=media`,
      { method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state) });
    baseUpdatedAt = state.updatedAt || Date.now();
    localStorage.setItem("kb-drive-base", String(baseUpdatedAt));
    driveDirty = false;
    setSyncStatus("☁ Sincronizado ✓ " +
      new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  } catch (e) {
    if (e.message !== "unauthorized")
      setSyncStatus("⚠ Erro ao sincronizar — toque em ↻");
  } finally { driveBusy = false; }
}

/* Regra de conflito: compara o carimbo (updatedAt) local e do Drive com
   o último carimbo sincronizado (ancestral comum).
   - Só um lado mudou  -> vale o lado que mudou.
   - Os dois mudaram   -> pergunta ao usuário; nunca sobrescreve em silêncio.
   - Primeira conexão com arquivo já existente e diferente -> pergunta. */
async function driveSyncNow() {
  if (!driveConnected()) return;
  if (!navigator.onLine) { setSyncStatus("☁ Offline — sincroniza ao voltar"); return; }
  setSyncStatus("☁ Sincronizando…");
  try {
    const found = await driveFindFile();
    if (!found) {           // ainda não há arquivo: cria com os dados locais
      driveFileId = "";
      await driveCreateFile();
      await driveUpload();
      toast("Arquivo criado no seu Google Drive ✓");
      return;
    }
    driveFileId = found.id;
    localStorage.setItem("kb-drive-file-id", driveFileId);
    const remote = normalizeData(await driveDownload());
    const localAt = state.updatedAt || 0;
    const remoteAt = remote.updatedAt || 0;
    const fmt = t => t ? new Date(t).toLocaleString("pt-BR") : "sem data";
    const sameContent =
      JSON.stringify({ c: state.cards, k: state.columns }) ===
      JSON.stringify({ c: remote.cards, k: remote.columns });

    if (sameContent) {
      baseUpdatedAt = Math.max(localAt, remoteAt);
      localStorage.setItem("kb-drive-base", String(baseUpdatedAt));
      setSyncStatus("☁ Sincronizado ✓");
      return;
    }
    const localChanged = localAt > baseUpdatedAt;
    const remoteChanged = remoteAt > baseUpdatedAt;
    let useRemote;
    if (baseUpdatedAt && localChanged && !remoteChanged) useRemote = false;
    else if (baseUpdatedAt && remoteChanged && !localChanged) useRemote = true;
    else {
      // os dois lados mudaram (ou primeira conexão com dados diferentes)
      useRemote = confirm(
        "Há dados diferentes neste aparelho e no Google Drive.\n\n" +
        "• Neste aparelho: " + state.cards.length + " cartões, alterado em " + fmt(localAt) + "\n" +
        "• No Google Drive: " + remote.cards.length + " cartões, alterado em " + fmt(remoteAt) + "\n\n" +
        "OK = usar os dados do Google Drive (substitui os deste aparelho)\n" +
        "Cancelar = manter os deste aparelho (substitui os do Drive)");
    }
    if (useRemote) {
      state = remote;
      normalizeState();
      baseUpdatedAt = remoteAt;
      localStorage.setItem("kb-drive-base", String(baseUpdatedAt));
      try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {}
      driveDirty = false;
      render();
      setSyncStatus("☁ Sincronizado ✓");
      toast("Dados do Google Drive carregados ✓");
    } else {
      await driveUpload();
    }
  } catch (e) {
    if (e.message !== "unauthorized") {
      setSyncStatus("⚠ Erro ao sincronizar — toque em ↻");
      toast("Não consegui sincronizar com o Drive agora.");
    }
  }
}

function saveToken(resp) {
  accessToken = resp.access_token;
  tokenExpiry = Date.now() + (resp.expires_in || 3600) * 1000 - 60000;
  localStorage.setItem("kb-drive-token", accessToken);
  localStorage.setItem("kb-drive-token-exp", String(tokenExpiry));
  localStorage.setItem("kb-drive-connected", "1");
  driveWasConnected = true;
  clearTimeout(renewTimer);
  // Renova sozinho um pouco antes de vencer, enquanto o app estiver aberto.
  renewTimer = setTimeout(() => driveConnect(true),
    Math.max(30000, tokenExpiry - Date.now() - 5 * 60000));
}
function ensureTokenClient(silent) {
  if (tokenClient) return true;
  if (!window.google || !google.accounts || !google.accounts.oauth2) return false;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: DRIVE_SCOPE,
    callback: resp => {
      if (resp.error) {
        if (!silent) toast("Autorização cancelada.");
        else initialSyncStatus();
        return;
      }
      saveToken(resp);
      closeSheet();
      driveSyncNow();
    },
    error_callback: () => { if (!silent) toast("Não consegui abrir o login do Google."); else initialSyncStatus(); }
  });
  return true;
}
function driveConnect(silent) {
  if (!driveConfigured()) {
    if (!silent) toast("Falta colar o GOOGLE_CLIENT_ID no código (veja o README).");
    return;
  }
  if (!ensureTokenClient(silent)) {
    if (!silent) toast("O login do Google ainda está carregando — tente de novo em instantes.");
    return;
  }
  // Silencioso: sem tela, reaproveita a autorização já dada.
  tokenClient.requestAccessToken({ prompt: silent || driveFileId ? "" : "consent" });
}
function driveDisconnect() {
  if (accessToken && window.google && google.accounts)
    google.accounts.oauth2.revoke(accessToken, () => {});
  accessToken = ""; tokenExpiry = 0;
  clearTimeout(renewTimer);
  localStorage.removeItem("kb-drive-token");
  localStorage.removeItem("kb-drive-token-exp");
  localStorage.removeItem("kb-drive-connected");
  driveWasConnected = false;
  initialSyncStatus();
  toast("Google Drive desconectado. Os dados locais continuam aqui.");
}

/* ===== Tela de sincronização / configurações (botão ↻) ===== */
function openSync() {
  const configured = driveConfigured();
  const connected = driveConnected();
  sheet.innerHTML = `<button class="x" onclick="closeSheet()">✕</button>
   <h2>Sincronização e configurações</h2><p class="hint">Versão 32</p>
   <p class="hint">Os dados ficam salvos neste aparelho (funciona offline) e,
   se você conectar, sincronizam automaticamente com o arquivo
   <b>${DRIVE_FILE_NAME}</b> no seu Google Drive — ao abrir o app e a cada
   alteração. O Kanbandro só enxerga esse arquivo, nada mais do seu Drive.</p>
   ${configured ? "" : `<p class="hint"><b>Falta configurar:</b> cole o seu
   GOOGLE_CLIENT_ID no arquivo <b>drive-sync.js</b> (passo a passo no README).
   Enquanto isso, o app funciona 100% local.</p>`}
   <p class="hint" id="sync-now">${connected
     ? "Google Drive conectado."
     : configured ? "Google Drive não conectado."
     : "Conexão com o Drive indisponível até configurar o CLIENT_ID."}</p>
   <div class="row">
    ${connected
      ? `<button class="btn gold small" id="s-now">Sincronizar agora</button>
         <button class="btn ghost small" id="s-disconnect">Desconectar Drive</button>`
      : `<button class="btn gold small" id="s-connect" ${configured ? "" : "disabled"}>
           Conectar Google Drive</button>`}
   </div>
   <div class="row">
    <button class="btn ghost small" id="s-export">Exportar JSON (reserva)</button>
    <button class="btn ghost small" id="s-import">Importar JSON (reserva)</button>
    ${deferredInstall
      ? `<button class="btn ghost small" id="s-install">Instalar aplicativo</button>` : ""}
   </div>
   <p class="hint">Exportar/importar JSON é a reserva manual: guarde o arquivo
   onde quiser e importe em outro aparelho, se precisar.</p>`;
  ov.classList.remove("above");ov.classList.add("open");sheetOpenedAt=Date.now();ovDownOnBackdrop=false;
  const on = (id, fn) => { const el = document.querySelector(id); if (el) el.onclick = fn; };
  on("#s-connect", driveConnect);
  on("#s-now", () => { closeSheet(); driveSyncNow(); });
  on("#s-disconnect", () => { driveDisconnect(); openSync(); });
  on("#s-export", () => download(DRIVE_FILE_NAME,
    new Blob([JSON.stringify(state, null, 2)], { type: "application/json" })));
  on("#s-import", () => document.querySelector("#importfile").click());
  on("#s-install", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    closeSheet();
  });
}
document.querySelector("#importfile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.cards) || !Array.isArray(data.columns))
      throw new Error("formato");
    if (!confirm("Importar substitui os dados atuais deste aparelho. Continuar?")) return;
    state = normalizeData(data);
    normalizeState();
    persist(); render(); closeSheet();
    toast("JSON importado ✓");
  } catch (_) { toast("Arquivo inválido: não é um JSON do Kanbandro."); }
};

/* Ao abrir: se já houver token válido nesta sessão, sincroniza. */
initialSyncStatus();
if (driveConfigured() && driveConnected()) {
  saveToken({ access_token: accessToken, expires_in: Math.max(60, (tokenExpiry - Date.now()) / 1000 + 60) });
  driveSyncNow();
} else if (driveConfigured() && driveWasConnected && navigator.onLine) {
  // Já conectou antes neste aparelho: tenta reconectar sozinho, sem tela.
  setSyncStatus("☁ Reconectando ao Drive…");
  let tries = 0;
  const waitGis = setInterval(() => {
    if (window.google && google.accounts && google.accounts.oauth2) {
      clearInterval(waitGis); driveConnect(true);
    } else if (++tries > 25) { clearInterval(waitGis); initialSyncStatus(); }
  }, 200);
}

/* O navegador pode bloquear a reconexão automática sem toque do usuário.
   Nesse caso, o primeiro toque na tela (qualquer lugar) reconecta sozinho,
   sem precisar abrir a tela de sincronização. Só uma tentativa por abertura. */
if (driveConfigured() && driveWasConnected && !driveConnected()) {
  const retryOnTap = () => {
    document.removeEventListener("pointerdown", retryOnTap, true);
    if (!driveConnected() && navigator.onLine) driveConnect(true);
  };
  document.addEventListener("pointerdown", retryOnTap, true);
}
