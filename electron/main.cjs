const {readAyaEnvironment,saveAyaConnection}=require("./aya-config.cjs");
const { LOGOS, updateDesktopIcon } = require("./desktop-brand.cjs");
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, safeStorage, screen, net } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const { showStartup } = require('./startup.cjs');
const { createDesktopServer } = require("./desktop-server.cjs");
const { readDesktopAccountConnection } = require("./account-connection.cjs");
const { createAccountTransport } = require("./account-transport.cjs");
const { createWindowLayouts } = require('./window-layout.cjs');
const { isCadDesignUrl } = require('./cad-route.cjs');
const { isScanStudioUrl } = require('./scan-route.cjs');
const scanDiscard = require('./scan-discard.json');
const { canAccessWorkspaceRoute, canProposeWorkspaceAction, routeRoot } = require('./workspace-policy.cjs');
const { createWorkspaceAuthority } = require('./workspace-authority.cjs');
const { AYA_MODULE_ACTION_IDS } = require('./aya/module-actions.cjs');

const LOCAL_PORT = 3210;
const DEV_URL = process.env.DENTAYA_URL || "http://localhost:3010";
const BASE_URL = app.isPackaged
  ? `http://127.0.0.1:${LOCAL_PORT}`
  : DEV_URL;

// Eski Electron cache kilitleriyle karışmaması için ayrı uygulama verisi.
const desktopUserData = app.commandLine.getSwitchValue("user-data-dir")
  ? path.resolve(app.commandLine.getSwitchValue("user-data-dir"))
  : path.join(app.getPath("appData"), "DentAYA-Desktop");
app.setPath("userData", desktopUserData);
const desktopAccountConnection = app.isPackaged
  ? readDesktopAccountConnection()
  : null;
app.commandLine.appendSwitch("disable-http-cache");

let mainWindow = null;
const studios = {
  cad: {route: '/design', title: 'DentAYA CAD', window: null},
  scan: {route: '/scan-studio', title: 'DentAYA SCAN', window: null},
};
let desktopServer = null;
let desktopServerLog = null;
let hubReady = false;
let finishStartup = () => {};
let lastHubUrl = `${BASE_URL}/workspace-entry`;
let hubNavigationRevision = 0;
let handleBoundStudioRoute = null;
const layouts = createWindowLayouts({directory:desktopUserData,screen});
const workspaceMinimum = {width:1024,height:680};
const studioMinimum = {width:1050,height:680};
const loginRoutes = new Set(['/login','/register','/auth','/workspace-entry','/invite']);
const isolatedRoutes = new Set(['/login','/register','/auth','/demo','/local-aya']);
function compactWindowSize(display, route) {
  const dimensions = route === '/login' ? {width:866,height:660} : {width:550,height:650};
  return {width:Math.min(dimensions.width,display?.workArea.width ?? dimensions.width),height:Math.min(dimensions.height,display?.workArea.height ?? dimensions.height)};
}
let desktopLocale = 'tr', desktopEntries = new Map(), languageActivation = 0;
const normalizeUi = source => source.trim().replace(/\s+/g,' ').toLocaleLowerCase('tr');
const menuText = source => desktopEntries.get(normalizeUi(source)) || source;
function syncApplicationMenu() {
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'DentAYA',submenu:[{label:menuText('Logo ve görünüm ayarları'),accelerator:'CmdOrCtrl+,',click:()=>{const win=BrowserWindow.getFocusedWindow();if(win&&isSameOrigin(win.webContents.getURL()))win.webContents.send('dentaya:preferences');}},{type:'separator'},{label:menuText('Demo ve eğitim'),click:()=>openHub(`${BASE_URL}/demo`)},{label:menuText('AYA yerel'),click:()=>openHub(`${BASE_URL}/local-aya`)},{type:'separator'},{role:'quit',label:menuText('Çıkış')}]},
  {label:menuText('Düzenle'),submenu:[{role:'undo',label:menuText('Geri al')},{role:'redo',label:menuText('Yinele')},{type:'separator'},{role:'cut',label:menuText('Kes')},{role:'copy',label:menuText('Kopyala')},{role:'paste',label:menuText('Yapıştır')},{role:'selectAll',label:menuText('Tümünü seç')}]},
  {label:menuText('Görünüm'),submenu:[{role:'resetZoom',label:menuText('Yakınlaştırmayı sıfırla')},{role:'zoomIn',label:menuText('Yakınlaştır')},{role:'zoomOut',label:menuText('Uzaklaştır')},{role:'togglefullscreen',label:menuText('Tam ekran')}]},
 ]));
}
async function activateDesktopLanguage(locale,persist=true) {
 const allowed=require('./aya/language-packs.cjs').LANGUAGES;
 if(typeof locale!=='string'||!Object.hasOwn(allowed,locale))return {ok:false,error:'INVALID_LOCALE'};
 const activation=++languageActivation,pack=locale==='tr'?null:await languagePacks.get(locale);if(activation!==languageActivation)return {ok:true};desktopLocale=locale;
 desktopEntries=new Map(Object.entries(pack?.entries||{}).map(([key,value])=>[normalizeUi(key),value]));syncApplicationMenu();
 if(persist)try{fs.mkdirSync(app.getPath('userData'),{recursive:true});fs.writeFileSync(path.join(app.getPath('userData'),'interface-language.json'),JSON.stringify({locale}),{mode:0o600});}catch{return {ok:false,error:'PACK_SAVE_FAILED'};}
 return {ok:true};
}
async function translationFor(locale) {
 const pack=locale==='tr'?null:await languagePacks.get(locale),entries=new Map(Object.entries(pack?.entries||{}).map(([key,value])=>[normalizeUi(key),value]));
 return source=>entries.get(normalizeUi(source))||source;
}

function normalizeUrl(url) {
  try { return new URL(url, BASE_URL).toString(); }
  catch { return BASE_URL; }
}

function isSameOrigin(url) {
  try {
    const target = new URL(url);
    const base = new URL(BASE_URL);
    return target.origin === base.origin && target.protocol === base.protocol && !target.username && !target.password;
  }
  catch { return false; }
}

function openSafeExternal(url) {
  try {
    const target = new URL(url);
    if (target.username || target.password) return;
    if (target.protocol === "https:" || target.protocol === "http:") {
      void shell.openExternal(target.toString());
    }
  } catch {}
}

function browserPreferences() {
  return {
    preload: path.join(__dirname, "preload.cjs"),
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
  };
}

// Only packaged, allowlisted logos can change the window icon.
function syncWindowLogo(win) {
  const allowed = new Set(LOGOS);
  win.webContents.on("page-favicon-updated", (_event, urls) => {
    for (const value of urls) {
      try {
        const url = new URL(value);
        if (!isSameOrigin(url.href)) continue;
        const match = url.pathname.match(/^\/logos\/([a-z0-9_]+)_icon\.svg$/);
        if (!match || !allowed.has(match[1])) continue;
        const file = path.join(__dirname, "logos", `${match[1]}_icon.ico`);
        if (fs.existsSync(file) && !win.isDestroyed()) win.setIcon(file);
      } catch {}
    }
  });
}

function focusWindow(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function packagedStartupMessage(error, logPath) {
  return `DentAYA yerel sunucusu başlatılamadı.

${error.code || "DESKTOP_SERVER_UNAVAILABLE"}

Log:
${logPath}`;
}

async function startPackagedServer() {
  if (!app.isPackaged) return;

  const serverPath = path.join(process.resourcesPath, "app-next", "server.js");
  if (!fs.existsSync(serverPath)) {
    throw new Error(`DentAYA server.js bulunamadı:
${serverPath}`);
  }

  const logPath = path.join(app.getPath("userData"), "dentaya-server.log");
  fs.mkdirSync(path.dirname(logPath), {recursive: true});
  const logStream = fs.createWriteStream(logPath, {flags: "a"});
  desktopServerLog = logStream;
  logStream.on("error", () => { /* Startup can continue if the diagnostic log is unavailable. */ });
  const writeLog = line => {
    if (!logStream.destroyed && !logStream.writableEnded) logStream.write(line);
  };

  desktopServer = createDesktopServer({
    baseUrl: BASE_URL,
    log: event => writeLog(`
${event}
`),
    onRecoveryFailed(error) {
      // Keep open workspaces and CAD state available even when the local server stops.
      dialog.showErrorBox(menuText("DentAYA Başlatma Hatası"), packagedStartupMessage(error, logPath));
    },
    spawnServer({bootId}) {
      writeLog(`
--- DentAYA start ${new Date().toISOString()} ---
`);
      const child = spawn(process.execPath, [serverPath], {
        cwd: path.dirname(serverPath),
        env: {
          ...process.env,
          ...readAyaEnvironment({directory:app.getPath("userData"),safeStorage}),
          ELECTRON_RUN_AS_NODE: "1",
          NODE_ENV: "production",
          PORT: String(LOCAL_PORT),
          HOSTNAME: "127.0.0.1",
          DENTAYA_URL: "",
          DENTAYA_DESKTOP_BOOT_ID: bootId,
          DENTAYA_RUNTIME_SUPABASE_URL: desktopAccountConnection?.url ?? "",
          DENTAYA_RUNTIME_SUPABASE_PUBLISHABLE_KEY: desktopAccountConnection?.kind === "publishable" ? desktopAccountConnection.key : "",
          DENTAYA_RUNTIME_SUPABASE_ANON_KEY: desktopAccountConnection?.kind === "anon" ? desktopAccountConnection.key : "",
        },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout?.on("data", writeLog);
      child.stderr?.on("data", writeLog);
      child.on("exit", (code, signal) => writeLog(`
SERVER EXIT code=${code} signal=${signal}
`));
      return child;
    },
  });
  try {
    await desktopServer.start();
  } catch (error) {
    throw new Error(packagedStartupMessage(error, logPath), {cause: error});
  }
}

function studioFor(target) {
  if (isCadDesignUrl(target)) return 'cad';
  return isScanStudioUrl(target) ? 'scan' : null;
}

function ownsWindow(win) {
  return Boolean(win && !win.isDestroyed() &&
    (win === mainWindow || win === studios.cad.window || win === studios.scan.window));
}

function configureNavigation(win) {
  const source = win.webContents;
  source.setWindowOpenHandler(({url}) => {
    if (isSameOrigin(url)) {
      if (studioFor(url)) void openStudio(url, source);
      else openHub(url);
    } else {
      openSafeExternal(url);
    }
    return {action: 'deny'};
  });
  source.on('will-navigate', (event, fallbackUrl) => {
    const url = event.url ?? fallbackUrl;
    if (isSameOrigin(url)) return;
    event.preventDefault();
    openSafeExternal(url);
  });
  source.on('will-redirect', (event, fallbackUrl) => {
    if (!isSameOrigin(event.url ?? fallbackUrl)) event.preventDefault();
  });

  // In Electron the renderer can veto close and ordinary loadURL navigations.
  // Overriding that veto is permitted only after an explicit discard choice.
  source.on('will-prevent-unload', event => {
    if (!ownsWindow(win) || !isSameOrigin(source.getURL()) || !isScanStudioUrl(source.getURL())) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', title: 'DentAYA SCAN',
      message: scanDiscard[desktopLocale] || scanDiscard.en,
      buttons: desktopLocale === 'tr' ? ['Taramaya dön', 'Değişiklikleri sil']
        : desktopLocale === 'en' ? ['Keep editing', 'Discard changes'] : [menuText('İptal'), menuText('Sil')],
      defaultId: 0, cancelId: 0, noLink: true,
    });
    if (choice === 1) event.preventDefault();
  });
}

async function openStudio(url, source, stillRequested = () => true) {
  const target = normalizeUrl(url);
  const kind = studioFor(target);
  if (!kind || !source || source.isDestroyed() || !isSameOrigin(target)) return false;
  const studio = studios[kind];
  const sourceUrl = source.getURL();
  const sourceWindow = BrowserWindow.fromWebContents(source);
  if (!ownsWindow(sourceWindow) || !isSameOrigin(sourceUrl)) return false;
  if (isolatedRoutes.has(routeRoot(new URL(sourceUrl).pathname))) return false;
  const scope = await workspaceAuthority.verify(source.id);
  if (source.isDestroyed() || source.getURL() !== sourceUrl || !stillRequested() || !canAccessWorkspaceRoute(scope, studio.route)) return false;
  if (workspaceAuthority.isWindowScoped(source.id)) {
    if (source.getURL() !== target) void source.loadURL(target).catch(() => {});
    return 'current-window';
  }

  const existing = studio.window;
  if (existing && !existing.isDestroyed()) {
    // A plain SCAN launcher resumes the current patient. A different target
    // goes through beforeunload, never a renderer-side state replacement.
    const resume = kind === 'scan' && !new URL(target).search;
    if (!resume && existing.webContents.getURL() !== target) void existing.loadURL(target).catch(() => {});
    if (!existing.isFullScreen()) existing.setFullScreen(true);
    focusWindow(existing);
    return 'dedicated-window';
  }

  const placement = layouts.get(kind,{width:1720,height:1000},studioMinimum);
  const win = new BrowserWindow({
    icon: path.join(__dirname, "dentaya.ico"),
    ...placement.bounds,
    minWidth: studioMinimum.width,
    minHeight: studioMinimum.height,
    show: false,
    title: studio.title,
    backgroundColor: "#080b0f",
    autoHideMenuBar: true,
    fullscreen: true,
    webPreferences: browserPreferences(),
  });
  studio.window = win;

  syncWindowLogo(win);
  configureNavigation(win);
  win.once("ready-to-show", () => {
    if (win.isDestroyed() || studio.window !== win) return;
    if (!win.isFullScreen()) win.setFullScreen(true);
    focusWindow(win);
  });

  let transfer = null;
  let navigationRevision = 0;
  async function leaveStudio(nextUrl) {
    const revision = ++navigationRevision;
    if (win.isDestroyed() || studio.window !== win || !isSameOrigin(nextUrl)) return;
    const nextKind = studioFor(nextUrl);
    if (nextKind === kind) return;
    // Only committed top-level navigations transfer the window. In particular,
    // preserve the full CAD case/capture URL after a laboratory scan is saved.
    if (nextKind) {
      const stillRequested = () => revision === navigationRevision && !win.isDestroyed() && win.webContents.getURL() === nextUrl;
      const disposition = await openStudio(nextUrl, win.webContents, stillRequested);
      if (!stillRequested() || disposition !== 'dedicated-window') return;
      transfer = studios[nextKind].window;
    } else {
      openHub(nextUrl);
    }
    win.close();
  }
  win.webContents.on("did-navigate", (_event, nextUrl) => void leaveStudio(nextUrl));
  win.webContents.on("did-navigate-in-page", (_event, nextUrl, isMainFrame) => {
    if (isMainFrame) void leaveStudio(nextUrl);
  });

  win.on("close", () => layouts.remember(kind,win));
  win.on("closed", () => {
    if (studio.window === win) studio.window = null;
    if (!transfer || transfer.isDestroyed()) focusWindow(mainWindow);
  });
  void win.loadURL(target).catch(error => {
    if (error.code !== 'ERR_ABORTED' && !win.isDestroyed()) win.close();
  });
  return 'dedicated-window';
}

async function handleHubNavigation(url, source, onCurrentWindow) {
  const target = normalizeUrl(url);
  if (!isSameOrigin(target)) return;
  const revision = ++hubNavigationRevision;
  if (!studioFor(target)) {
    if (routeRoot(new URL(target).pathname) !== '/scan-studio') lastHubUrl = target;
    return;
  }
  const stillRequested = () => revision === hubNavigationRevision && !source.isDestroyed() && source.getURL() === target;
  const disposition = await openStudio(target, source, stillRequested);
  if (!stillRequested()) return;
  if (disposition === 'current-window') onCurrentWindow();
  if (disposition === 'dedicated-window') await source.loadURL(lastHubUrl).catch(() => {});
}

function openHub(url = `${BASE_URL}/workspace-entry`) {
  const target = normalizeUrl(url);
  if (!isSameOrigin(target) || isCadDesignUrl(target) || routeRoot(new URL(target).pathname) === '/scan-studio') return;
  lastHubUrl = target;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createHub(target);
    return;
  }
  if (mainWindow.webContents.getURL() !== target) {
    void mainWindow.loadURL(target).catch(() => {});
  }
  focusWindow(mainWindow);
}

function createHub(initialUrl = `${BASE_URL}/workspace-entry`) {
  const target = normalizeUrl(initialUrl);
  const initialRoute = routeRoot(new URL(target).pathname);
  let compactRoute = loginRoutes.has(initialRoute) ? initialRoute : '/workspace-entry';
  mainWindow = new BrowserWindow({
    icon: path.join(__dirname, "dentaya.ico"),
    ...compactWindowSize(screen?.getPrimaryDisplay(), compactRoute),
    minWidth: 420,
    minHeight: 500,
    show: false,
    title: "DentAYA",
    backgroundColor: "#07131d",
    autoHideMenuBar: true,
    webPreferences: browserPreferences(),
  });

  syncApplicationMenu();
  lastHubUrl = target;

  syncWindowLogo(mainWindow);
  const win = mainWindow;
  win.once("ready-to-show", () => {
    focusWindow(win);
    finishStartup();
  });
  const source = win.webContents;
  let fullscreenBeforeStudio = null;
  function enterStudio() {
    if (win.isDestroyed() || fullscreenBeforeStudio !== null) return;
    fullscreenBeforeStudio = win.isFullScreen();
    if (!fullscreenBeforeStudio) win.setFullScreen(true);
  }
  function leaveStudio() {
    if (fullscreenBeforeStudio === null) return;
    const previous = fullscreenBeforeStudio;
    fullscreenBeforeStudio = null;
    if (win.isFullScreen() !== previous) win.setFullScreen(previous);
  }
  function updateWindowMode(url) {
    if (win.isDestroyed() || !isSameOrigin(url)) return;
    const route = routeRoot(new URL(url).pathname);
    const nextCompactRoute = loginRoutes.has(route) ? route : '';
    if (nextCompactRoute === compactRoute) return;
    const wasCompact = Boolean(compactRoute);
    compactRoute = nextCompactRoute;
    if (compactRoute) {
      if (!wasCompact) layouts.remember('workspace',win);
      if (win.isFullScreen()) win.setFullScreen(false);
      if (win.isMaximized()) win.unmaximize();
      win.setMinimumSize(420,500);
      const {width,height} = compactWindowSize(screen.getDisplayMatching(win.getBounds()), compactRoute);
      win.setSize(width,height);
      win.center();
    } else {
      const placement = layouts.get('workspace',{width:1440,height:900},workspaceMinimum);
      win.setMinimumSize(workspaceMinimum.width,workspaceMinimum.height);
      win.setBounds(placement.bounds);
      if (placement.maximized) win.maximize();
    }
  }
  configureNavigation(win);

  function onNavigation(nextUrl) {
    if (!isSameOrigin(nextUrl)) return;
    if (!studioFor(nextUrl)) leaveStudio();
    updateWindowMode(nextUrl);
    void handleHubNavigation(nextUrl, source, enterStudio);
  }
  handleBoundStudioRoute = contents => {
    // A refreshed document can restore its session after the first navigation event.
    if (contents === source && !source.isDestroyed() && studioFor(source.getURL())) onNavigation(source.getURL());
  };
  source.on("did-navigate-in-page", (_event, nextUrl, isMainFrame) => {
    if (isMainFrame) onNavigation(nextUrl);
  });
  source.on("did-navigate", (_event, nextUrl) => onNavigation(nextUrl));

  win.on("close", () => { if (!compactRoute) layouts.remember('workspace',win); });
  mainWindow.on("closed", () => {
    finishStartup();
    mainWindow = null;
    handleBoundStudioRoute = null;
    for (const {window} of Object.values(studios)) if (window && !window.isDestroyed()) window.close();
  });
  void win.loadURL(lastHubUrl).catch(error => {
    if (win.isDestroyed() || error.code === 'ERR_ABORTED') return;
    finishStartup();
    dialog.showErrorBox(menuText("DentAYA Başlatma Hatası"), error.code || 'DESKTOP_SERVER_UNAVAILABLE');
    win.close();
  });
}

function stopServer() {
  desktopServer?.stop();
  desktopServer = null;
  desktopServerLog?.end();
  desktopServerLog = null;
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => focusWindow(mainWindow));

  app.whenReady().then(async () => {
    try {
      try{const saved=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'interface-language.json'),'utf8'));await activateDesktopLanguage(saved.locale,false);}catch{}
      finishStartup = showStartup({BrowserWindow, screen, locale: desktopLocale, label: menuText("Yükleniyor…")});
      await startPackagedServer();
      hubReady = true;
      createHub();
    } catch (err) {
      finishStartup();
      dialog.showErrorBox(
        menuText("DentAYA Başlatma Hatası"),
        menuText(err instanceof Error ? err.message : String(err))
      );
      app.quit();
    }
  });

  app.on("activate", () => {
    if (!hubReady) return;
    if (BrowserWindow.getAllWindows().length === 0) createHub();
    else focusWindow(mainWindow);
  });

  // A studio can cancel beforeunload during quit. Keep services alive until it accepts.
  app.on("before-quit", () => finishStartup());
  app.on("will-quit", stopServer);

  app.on("window-all-closed", () => {
    if (!hubReady) return; // An optional splash renderer may have failed before the server was ready.
    if (process.platform !== "darwin") {
      stopServer();
      app.quit();
    }
  });
}

// Only our top-level, same-origin windows can request the narrowly scoped operation.
ipcMain.handle("dentaya:desktop-icon", (event, logo) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!ownsWindow(win) || event.senderFrame !== event.sender.mainFrame || !isSameOrigin(event.senderFrame.url)) return {ok:false,message:"İşlem bu pencereden yapılamıyor."};
  return updateDesktopIcon({app,shell,logo});
});

let ayaConfigBusy=false;
ipcMain.handle("dentaya:aya-connection",async(event,input)=>{const win=BrowserWindow.fromWebContents(event.sender);if(!ownsWindow(win)||event.senderFrame!==event.sender.mainFrame||!isSameOrigin(event.senderFrame.url))return {ok:false,message:"İşlem bu pencereden yapılamıyor."};if(!app.isPackaged)return {ok:false,message:"Bu ayar kurulu masaüstü sürümünde kullanılabilir."};if(ayaConfigBusy)return {ok:false,message:"Bağlantı kontrolü sürüyor."};ayaConfigBusy=true;try{const result=await saveAyaConnection({directory:app.getPath("userData"),safeStorage,key:input?.key,model:input?.model});if(result.ok)setTimeout(()=>{app.relaunch();app.quit();},700);return result;}finally{ayaConfigBusy=false;}});

const managedAya=require('./aya/managed-runtime.cjs').createManagedAya({directory:app.getPath('userData')});
const localAya = require('./aya-local.cjs').createLocalAya({managed:managedAya});
app.on('will-quit',()=>managedAya.dispose());
function trustedAyaSender(event){const win=BrowserWindow.fromWebContents(event.sender);return ownsWindow(win)&&event.senderFrame===event.sender.mainFrame&&isSameOrigin(event.senderFrame.url);}
const requestAccount = createAccountTransport(desktopAccountConnection, {fetchImpl: (url, init) => net.fetch(url, init)});
ipcMain.handle('dentaya:account-request', (event, input) => trustedAyaSender(event)
  ? requestAccount(input)
  : {ok:false, error:'ACCOUNT_INVALID_REQUEST'});

const pendingAyaStarts=new Set();
const workspaceAuthority = createWorkspaceAuthority({
 baseUrl: BASE_URL,
 onScopeExit(owner) {
  for (const start of pendingAyaStarts) if (start.owner === owner) start.cancelled = true;
  localAya.cancel(owner);
 },
});
ipcMain.handle('dentaya:workspace-bind', async (event, input) => {
 if (!trustedAyaSender(event) ||
  (input !== null && isolatedRoutes.has(routeRoot(new URL(event.senderFrame.url).pathname)))) return {ok:false};
 const result = await workspaceAuthority.bind(event.sender.id, input);
 if (input && result.ok && !event.sender.isDestroyed() && trustedAyaSender(event)) handleBoundStudioRoute?.(event.sender);
 return result;
});

for(const [channel,method] of [['status','status'],['guide','guide'],['chat','chat'],['cancel','cancel'],['download','startDownload'],['cancel-download','cancelDownload']]){
 ipcMain.handle('dentaya:aya-local-'+channel,async(event,input)=>{
  if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};
  if((method==='chat'||method==='startDownload')&&(languagePacks.isBusy()||ayaImportBusy))return {ok:false,error:'LOCAL_BUSY'};
  if(method==='guide')return localAya.guide(input?.prompt,await translationFor(input?.locale||'tr'));
  if(method==='chat'){
   const sender=event.sender,start={owner:sender.id,requestId:input?.requestId,cancelled:false};
   pendingAyaStarts.add(start);
   try{
    const translate=input?.task==='memory'?undefined:await translationFor(input?.locale||'tr');
    const canReadSummary = !input?.agent && !input?.task &&
     (input?.moduleId === 'appointments' || input?.moduleId === 'logistics');
    const date = new Date();
    const today = new Date(date.getFullYear(),date.getMonth(),date.getDate());
    const tomorrow = new Date(date.getFullYear(),date.getMonth(),date.getDate()+1);
    const wantsTools = Boolean(input?.cadContext || input?.moduleId || input?.allowModuleActions);
    const authority = wantsTools ? await workspaceAuthority.verify(sender.id,
     canReadSummary ? {start:today.toISOString(),end:tomorrow.toISOString()} : undefined) : null;
    if (input?.cadContext && (!canAccessWorkspaceRoute(authority, '/design') || !isCadDesignUrl(event.senderFrame?.url))) {
     return {ok:false,error:'WORKSPACE_ACCESS_DENIED'};
    }
    const allowedModuleActions = AYA_MODULE_ACTION_IDS.filter(action => canProposeWorkspaceAction(authority, action));
    const scopedInput = {...input, moduleId:canProposeWorkspaceAction(authority, input?.moduleId) ? input.moduleId : undefined,
      workspaceSummary:canReadSummary ? authority?.summary : undefined,
      allowedModuleActions, allowModuleActions:input?.allowModuleActions === true && allowedModuleActions.length > 0};
    if(start.cancelled||sender.isDestroyed())return {ok:false,error:'LOCAL_CANCELLED'};
    if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};
    if(languagePacks.isBusy()||ayaImportBusy)return {ok:false,error:'LOCAL_BUSY'};
    return await localAya.chat(scopedInput,start.owner,translate,output=>{
     if(!start.cancelled&&typeof start.requestId==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(start.requestId)&&!sender.isDestroyed())sender.send('dentaya:aya-local-token',{requestId:start.requestId,output});
    });
   }finally{pendingAyaStarts.delete(start);}
  }
  if(method==='cancel'){
   const owner=event.sender.id;
   for(const start of pendingAyaStarts){
    if(start.owner===owner&&(input===undefined||input===start.requestId))start.cancelled=true;
   }
   return localAya.cancel(owner,input);
  }
  return method==='status'?localAya.status():localAya[method](event.sender.id);
 });
}
app.on('web-contents-created',(_event,contents)=>{const owner=contents.id;contents.once('destroyed',()=>{workspaceAuthority.clear(owner);localAya.cancel(owner);localAya.cancelDownload(owner);managedAya.cancelInstall(owner);});});

let ayaImportBusy=false;
ipcMain.handle('dentaya:aya-managed-install',(event)=>{if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};if(localAya.isBusy()||languagePacks.isBusy()||ayaImportBusy)return {ok:false,error:'LOCAL_BUSY'};return managedAya.installAll(event.sender.id);});
ipcMain.handle('dentaya:aya-managed-cancel',(event)=>trustedAyaSender(event)?managedAya.cancelInstall(event.sender.id):{ok:false,error:'UNTRUSTED_WINDOW'});
ipcMain.handle('dentaya:aya-managed-stop',(event)=>{if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};if(localAya.isBusy())return {ok:false,error:'LOCAL_BUSY'};managedAya.stop();return {ok:true};});
ipcMain.handle('dentaya:aya-model-import',async(event)=>{if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};if(localAya.isBusy()||languagePacks.isBusy()||ayaImportBusy)return {ok:false,error:'LOCAL_BUSY'};ayaImportBusy=true;try{const choice=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{properties:['openFile'],filters:[{name:'GGUF',extensions:['gguf']}]});if(choice.canceled)return {ok:false,error:'LOCAL_CANCELLED'};if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};return await managedAya.importModel(choice.filePaths[0]);}finally{ayaImportBusy=false;}});

const languagePacks=require('./aya/language-packs.cjs').createLanguagePacks({directory:()=>app.getPath('userData'),busy:()=>localAya.isBusy()||ayaImportBusy});
for(const method of ['get','start','status','cancel'])ipcMain.handle('dentaya:language-'+method,(event,input)=>{if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};return method==='get'?languagePacks.get(input?.locale):method==='start'?languagePacks.start(input,event.sender.id):method==='cancel'?languagePacks.cancel(event.sender.id):languagePacks.status();});
ipcMain.handle('dentaya:language-activate',(event,input)=>trustedAyaSender(event)?activateDesktopLanguage(input?.locale):{ok:false,error:'UNTRUSTED_WINDOW'});
ipcMain.handle('dentaya:language-import',async(event,input)=>{if(!trustedAyaSender(event))return {ok:false,error:'UNTRUSTED_WINDOW'};const result=await languagePacks.importPack(input);if(result.ok&&input.locale===desktopLocale)await activateDesktopLanguage(desktopLocale,false);return result;});
app.on('web-contents-created',(_event,contents)=>contents.once('destroyed',()=>languagePacks.cancel(contents.id)));
