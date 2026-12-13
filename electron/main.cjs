const {readAyaEnvironment,saveAyaConnection}=require("./aya-config.cjs");
const { LOGOS, updateDesktopIcon } = require("./desktop-brand.cjs");
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, safeStorage, screen, net } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const { createDesktopServer } = require("./desktop-server.cjs");
const { readDesktopAccountConnection } = require("./account-connection.cjs");
const { createAccountTransport } = require("./account-transport.cjs");
const { createWindowLayouts } = require('./window-layout.cjs');
const { isCadDesignUrl } = require('./cad-route.cjs');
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
let cadWindow = null;
let desktopServer = null;
let desktopServerLog = null;
let hubReady = false;
let lastHubUrl = `${BASE_URL}/workspace-entry`;
let hubNavigationRevision = 0;
let handleBoundCadRoute = null;
const layouts = createWindowLayouts({directory:desktopUserData,screen});
const workspaceMinimum = {width:1024,height:680};
const cadMinimum = {width:1050,height:680};
const loginRoutes = new Set(['/login','/register','/auth','/workspace-entry','/invite']);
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
  try { return new URL(url, BASE_URL).origin === new URL(BASE_URL).origin; }
  catch { return false; }
}

function openSafeExternal(url) {
  try {
    const target = new URL(url);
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

async function openCad(url, source, stillRequested = () => true) {
  const target = normalizeUrl(url);
  if (!source || source.isDestroyed() || !isSameOrigin(target) || !isCadDesignUrl(target)) return false;
  const sourceUrl = source.getURL();
  const sourceWindow = BrowserWindow.fromWebContents(source);
  if (!sourceWindow || ![mainWindow, cadWindow].includes(sourceWindow) || !isSameOrigin(sourceUrl)) return false;
  const scope = await workspaceAuthority.verify(source.id);
  if (source.isDestroyed() || source.getURL() !== sourceUrl || !stillRequested() || !canAccessWorkspaceRoute(scope, '/design')) return false;
  if (workspaceAuthority.isWindowScoped(source.id)) {
    if (source.getURL() !== target) void source.loadURL(target).catch(() => {});
    return 'current-window';
  }

  if (cadWindow && !cadWindow.isDestroyed()) {
    // Electron's normal navigation honors the live CAD document's beforeunload guard.
    if (cadWindow.webContents.getURL() !== target) void cadWindow.loadURL(target).catch(() => {});
    if (!cadWindow.isFullScreen()) cadWindow.setFullScreen(true);
    focusWindow(cadWindow);
    return 'dedicated-window';
  }

  const placement = layouts.get('cad',{width:1720,height:1000},cadMinimum);
  const win = new BrowserWindow({
    icon: path.join(__dirname, "dentaya.ico"),
    ...placement.bounds,
    minWidth: cadMinimum.width,
    minHeight: cadMinimum.height,
    show: false,
    title: "DentAYA CAD",
    backgroundColor: "#080b0f",
    autoHideMenuBar: true,
    fullscreen: true,
    webPreferences: browserPreferences(),
  });
  cadWindow = win;

  syncWindowLogo(win);
  win.once("ready-to-show", () => {
    if (win.isDestroyed() || cadWindow !== win) return;
    if (!win.isFullScreen()) win.setFullScreen(true);
    focusWindow(win);
  });

  win.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
    if (isSameOrigin(nextUrl) && isCadDesignUrl(nextUrl)) {
      void openCad(nextUrl, win.webContents);
      return { action: "deny" };
    }

    if (isSameOrigin(nextUrl)) {
      openHub(nextUrl);
      return { action: "deny" };
    }

    openSafeExternal(nextUrl);
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, nextUrl) => {
    if (isSameOrigin(nextUrl)) return;
    event.preventDefault();
    openSafeExternal(nextUrl);
  });

  function returnFromCad(nextUrl) {
    if (win.isDestroyed() || cadWindow !== win || !isSameOrigin(nextUrl) || isCadDesignUrl(nextUrl)) return;
    // Only a committed renderer navigation can transfer the CAD window back to the hub.
    openHub(nextUrl);
    win.close();
  }
  win.webContents.on("did-navigate", (_event, nextUrl) => returnFromCad(nextUrl));
  win.webContents.on("did-navigate-in-page", (_event, nextUrl, isMainFrame) => {
    if (isMainFrame) returnFromCad(nextUrl);
  });

  win.on("close", () => layouts.remember('cad',win));
  win.on("closed", () => {
    if (cadWindow === win) cadWindow = null;
    focusWindow(mainWindow);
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
  if (!isCadDesignUrl(target)) {
    lastHubUrl = target;
    return;
  }
  const stillRequested = () => revision === hubNavigationRevision && !source.isDestroyed() && source.getURL() === target;
  const disposition = await openCad(target, source, stillRequested);
  if (!stillRequested()) return;
  if (disposition === 'current-window') onCurrentWindow();
  if (disposition === 'dedicated-window') await source.loadURL(lastHubUrl).catch(() => {});
}

function openHub(url = `${BASE_URL}/workspace-entry`) {
  const target = normalizeUrl(url);
  if (!isSameOrigin(target) || isCadDesignUrl(target)) return;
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
  mainWindow.once("ready-to-show", () => {
    focusWindow(mainWindow);
  });

  const win = mainWindow;
  const source = win.webContents;
  let fullscreenBeforeCad = null;
  function enterCad() {
    if (win.isDestroyed() || fullscreenBeforeCad !== null) return;
    fullscreenBeforeCad = win.isFullScreen();
    if (!fullscreenBeforeCad) win.setFullScreen(true);
  }
  function leaveCad() {
    if (fullscreenBeforeCad === null) return;
    const previous = fullscreenBeforeCad;
    fullscreenBeforeCad = null;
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
  source.setWindowOpenHandler(({ url: nextUrl }) => {
    if (isSameOrigin(nextUrl) && isCadDesignUrl(nextUrl)) {
      void openCad(nextUrl, source);
      return { action: "deny" };
    }

    if (isSameOrigin(nextUrl)) {
      openHub(nextUrl);
      return { action: "deny" };
    }

    openSafeExternal(nextUrl);
    return { action: "deny" };
  });

  source.on("will-navigate", (event, nextUrl) => {
    if (!isSameOrigin(nextUrl)) {
      event.preventDefault();
      openSafeExternal(nextUrl);
    }
  });

  function onNavigation(nextUrl) {
    if (!isSameOrigin(nextUrl)) return;
    if (!isCadDesignUrl(nextUrl)) leaveCad();
    updateWindowMode(nextUrl);
    void handleHubNavigation(nextUrl, source, enterCad);
  }
  handleBoundCadRoute = contents => {
    // A refreshed document can restore its session after the first navigation event.
    if (contents === source && !source.isDestroyed() && isCadDesignUrl(source.getURL())) onNavigation(source.getURL());
  };
  source.on("did-navigate-in-page", (_event, nextUrl, isMainFrame) => {
    if (isMainFrame) onNavigation(nextUrl);
  });
  source.on("did-navigate", (_event, nextUrl) => onNavigation(nextUrl));

  win.on("close", () => { if (!compactRoute) layouts.remember('workspace',win); });
  mainWindow.on("closed", () => {
    mainWindow = null;
    handleBoundCadRoute = null;
    if (cadWindow && !cadWindow.isDestroyed()) cadWindow.close();
  });
  void win.loadURL(lastHubUrl).catch(() => {});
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
      await startPackagedServer();
      hubReady = true;
      createHub();
    } catch (err) {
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

  app.on("before-quit", stopServer);

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      stopServer();
      app.quit();
    }
  });
}

// Only our top-level, same-origin windows can request the narrowly scoped operation.
ipcMain.handle("dentaya:desktop-icon", (event, logo) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || ![mainWindow,cadWindow].includes(win) || event.senderFrame !== event.sender.mainFrame || !isSameOrigin(event.senderFrame.url)) return {ok:false,message:"İşlem bu pencereden yapılamıyor."};
  return updateDesktopIcon({app,shell,logo});
});

let ayaConfigBusy=false;
ipcMain.handle("dentaya:aya-connection",async(event,input)=>{const win=BrowserWindow.fromWebContents(event.sender);if(!win||![mainWindow,cadWindow].includes(win)||event.senderFrame!==event.sender.mainFrame||!isSameOrigin(event.senderFrame.url))return {ok:false,message:"İşlem bu pencereden yapılamıyor."};if(!app.isPackaged)return {ok:false,message:"Bu ayar kurulu masaüstü sürümünde kullanılabilir."};if(ayaConfigBusy)return {ok:false,message:"Bağlantı kontrolü sürüyor."};ayaConfigBusy=true;try{const result=await saveAyaConnection({directory:app.getPath("userData"),safeStorage,key:input?.key,model:input?.model});if(result.ok)setTimeout(()=>{app.relaunch();app.quit();},700);return result;}finally{ayaConfigBusy=false;}});

const managedAya=require('./aya/managed-runtime.cjs').createManagedAya({directory:app.getPath('userData')});
const localAya = require('./aya-local.cjs').createLocalAya({managed:managedAya});
app.on('before-quit',()=>managedAya.dispose());
function trustedAyaSender(event){const win=BrowserWindow.fromWebContents(event.sender);return win&&[mainWindow,cadWindow].includes(win)&&event.senderFrame===event.sender.mainFrame&&isSameOrigin(event.senderFrame.url);}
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
  (input !== null && ['/login','/register','/auth','/demo','/local-aya'].includes(routeRoot(new URL(event.senderFrame.url).pathname)))) return {ok:false};
 const result = await workspaceAuthority.bind(event.sender.id, input);
 if (input && result.ok && !event.sender.isDestroyed() && trustedAyaSender(event)) handleBoundCadRoute?.(event.sender);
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
