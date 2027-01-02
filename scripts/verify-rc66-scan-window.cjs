'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { isScanStudioUrl } = require('../electron/scan-route.cjs');

const filename = path.resolve(__dirname, '../electron/main.cjs');
const realRequire = createRequire(filename);
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dentaya-scan-window-'));
const base = 'http://localhost:3010';
const history = base + '/scans';
const studio = base + '/scan-studio';
const id = n => 'feab0000-1111-4222-8333-' + String(n).padStart(12, '0');
const patient = studio + '?patient=' + id(1);
const caseUrl = studio + '?case=' + id(2);
const design = base + '/design?case=' + id(2) + '&capture=' + id(3) + ',' + id(4);
const windows = [], handlers = new Map(), prompts = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const display = {workArea: {x:0, y:0, width:1920, height:1080}};
let focusedId, discard = false, waitAuthority, denied = false;
const app = Object.assign(new EventEmitter(), {
  isPackaged:false, commandLine:{appendSwitch(){}, getSwitchValue:()=>directory},
  getPath:()=>directory, setPath(){}, requestSingleInstanceLock:()=>true, whenReady:()=>Promise.resolve(),
  quit(){}, relaunch(){},
});

// Exercise main.cjs and the actual URL, layout, role and binding policies.
// Only the Electron host, model process and membership network are simulated.
class Window extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.bounds = {x:0, y:0, width:options.width, height:options.height};
    this.fullscreen = options.fullscreen === true;
    this.webContents = Object.assign(new EventEmitter(), {
      id:windows.length + 1, mainFrame:{url:''}, getURL:()=>this.url,
      isDestroyed:()=>this.isDestroyed(), loadURL:url=>this.loadURL(url),
      setWindowOpenHandler:handler=>{this.open = url=>handler({url});},
    });
    windows.push(this);
    app.emit('web-contents-created', null, this.webContents);
  }
  static fromWebContents(source) {return windows.find(win => win.webContents === source);}
  static getAllWindows() {return windows.filter(win => !win.isDestroyed());}
  get url() {return this.webContents.mainFrame.url;}
  navigate(url, inPage=true) {
    this.webContents.mainFrame.url = url;
    this.webContents.emit(inPage ? 'did-navigate-in-page' : 'did-navigate', {}, url, true);
  }
  canUnload() {
    if (!this.dirty) return true;
    let override = false;
    this.webContents.emit('will-prevent-unload', {preventDefault:()=>{override=true;}});
    if (override) this.dirty = false;
    return override;
  }
  async loadURL(url) {
    if (!this.canUnload()) throw Object.assign(new Error('beforeunload'), {code:'ERR_ABORTED'});
    this.navigate(url, false);
  }
  close() {
    this.emit('close');
    if (!this.canUnload()) return;
    this.destroyed = true;
    this.webContents.emit('destroyed');
    this.emit('closed');
  }
  isDestroyed() {return !!this.destroyed;}
  isMinimized() {return false;}
  isFullScreen() {return this.fullscreen;}
  setFullScreen(value) {this.fullscreen=value;}
  isMaximized() {return false;}
  getNormalBounds() {return this.bounds;}
  getBounds() {return this.bounds;}
  setBounds(bounds) {Object.assign(this.bounds,bounds);}
  setSize(width,height) {this.setBounds({width,height});}
  setMinimumSize() {}
  center() {}
  show() {}
  focus() {focusedId=this.webContents.id;}
}

function requireMock(name) {
  if (name === './startup.cjs') return {showStartup: () => () => {}}; // covered by verify-desktop-language
  if (name === 'electron') return {
    app, BrowserWindow:Window, ipcMain:{handle:(channel, callback)=>handlers.set(channel,callback)},
    screen:{getPrimaryDisplay:()=>display, getDisplayMatching:()=>display},
    Menu:{buildFromTemplate:items=>items, setApplicationMenu(){}}, shell:{openExternal(){}},
    dialog:{
      showErrorBox(title, message){throw new Error(title+message);},
      showMessageBoxSync(win, options){prompts.push({win,options});return discard ? 1 : 0;},
    },
  };
  if (name === './workspace-authority.cjs') return {
    createWorkspaceAuthority:options=>realRequire(name).createWorkspaceAuthority({
      ...options, fetchImpl:async(url, request)=>{
        assert.equal(url.href, base + '/api/workspace/authority');
        await waitAuthority?.();
        if (denied) return new Response(null,{status:403});
        const type = request.headers.authorization.split('.')[1];
        return Response.json({id:request.headers['x-dentaya-organization'], userId:id(5), type, role:'owner'});
      },
    }),
  };
  if (name === './aya-local.cjs') return {createLocalAya:()=>({cancel(){},cancelDownload(){}})};
  return realRequire(name);
}

const event = win => ({sender:win.webContents, senderFrame:win.webContents.mainFrame});
const binding = (type, windowScoped=false) => ({organizationId:id(6), accessToken:'test-session.'+type+'.synthetic', windowScoped});

async function verify() {
  const promptsByLocale = require('../electron/scan-discard.json');
  for (const locale of Object.keys(require('../electron/aya/language-packs.cjs').LANGUAGES)) {
    assert.ok(promptsByLocale[locale]?.trim(), 'Missing SCAN discard question for ' + locale);
    if (locale === 'tr') continue;
    const {entries} = require('../electron/aya/packs/' + locale + '.json');
    for (const text of ['Yükleniyor…', 'İptal', 'Sil']) assert.ok(entries[text]?.trim(), locale + ' ' + text);
  }
  const invalid = [history, studio+'/other', studio+'?patient=', studio+'?case=%2F', patient+'&patient='+id(1), caseUrl+'&case='+id(9), studio+'?next=/login'];
  for (const url of invalid) assert.equal(isScanStudioUrl(url), false, url);
  for (const url of [studio, patient, caseUrl, patient+'&case='+id(2)]) assert.equal(isScanStudioUrl(url), true, url);
  vm.runInNewContext(fs.readFileSync(filename,'utf8'), {
    __dirname:path.dirname(filename), require:requireMock, process:{...process,env:{DENTAYA_URL:base}}, console, URL, setTimeout, clearTimeout,
  }, {filename});
  await tick();
  const [hub] = windows;
  const bind = handlers.get('dentaya:workspace-bind');
  hub.navigate(history);
  assert.equal(hub.open(studio).action,'deny');
  await tick();
  assert.equal(windows.length,1,'An unbound opener cannot create SCAN');
  for (const type of ['academic','courier']) {
    assert.ok((await bind(event(hub),binding(type))).ok);
    hub.open(patient);
    await tick();
    assert.equal(windows.length,1,'No SCAN child for '+type);
  }
  assert.ok((await bind(event(hub),binding('clinic'))).ok);
  for (const url of [...invalid, 'https://remote.invalid/scan-studio', 'http://localhost:3011/scan-studio']) hub.open(url);
  await tick();
  assert.equal(windows.length,1);
  assert.equal(hub.url,history);
  hub.navigate(base + '/login');
  hub.open(patient);
  await tick();
  assert.equal(windows.length,1,'The sign-in screen cannot reuse a previous binding');
  hub.navigate(history);
  denied = true;
  hub.open(studio);
  await tick();
  assert.equal(windows.length,1,'A revoked membership cannot rely on cached authority');
  denied = false;
  assert.ok((await bind(event(hub),binding('clinic'))).ok);
  let release;
  waitAuthority = () => new Promise(resolve=>{release=resolve;});
  hub.navigate(patient);
  hub.navigate(history);
  release();
  await tick();
  waitAuthority = null;
  assert.equal(windows.length,1,'Delayed verification must not revive an abandoned request');

  hub.navigate(patient);
  await tick();
  assert.equal(windows.length,2);
  const scan = windows[1];
  scan.emit('ready-to-show');
  assert.equal(scan.options.title,'DentAYA SCAN');
  assert.equal(scan.url,patient);
  assert.equal(hub.url,history);
  assert.equal(scan.isFullScreen(),true);
  assert.equal(focusedId,scan.webContents.id);
  const prefs = scan.options.webPreferences;
  assert.ok(prefs.sandbox && prefs.contextIsolation && prefs.webSecurity && !prefs.nodeIntegration);
  assert.equal((await bind({...event(scan),senderFrame:{url:patient}},binding('clinic'))).ok,false);
  assert.equal((await bind(event(scan),binding('clinic'))).ok,true);
  scan.open(design);
  await tick();
  assert.equal(windows.length,2,'Opening SCAN does not grant CAD access to clinic users');
  for (const name of ['will-navigate','will-redirect']) {
    let blocked=false;
    scan.webContents.emit(name,{preventDefault:()=>{blocked=true;}},'https://remote.invalid/scan-studio');
    assert.equal(blocked,true);
  }
  scan.webContents.emit('did-navigate-in-page',{},history,false);
  assert.equal(scan.isDestroyed(),false,'Subframe navigation must not close SCAN');

  scan.dirty=true;
  hub.open(studio);
  hub.open(patient);
  await tick();
  assert.equal(prompts.length,0,'Resuming an existing scan never reloads the document');
  assert.equal(scan.url,patient);
  hub.open(caseUrl);
  await tick();
  assert.equal(prompts.length,1);
  assert.equal(prompts[0].options.cancelId,0);
  assert.equal(prompts[0].options.defaultId,0);
  assert.equal(prompts[0].win,scan);
  assert.equal(scan.url,patient,'A different case cannot silently replace a dirty scan');
  scan.close();
  assert.equal(scan.isDestroyed(),false,'A canceled close protects pending work');
  discard=true;
  hub.open(caseUrl);
  await tick();
  discard=false;
  assert.equal(scan.url,caseUrl,'An explicit discard allows a clean retarget');
  assert.equal(windows.length,2);
  scan.setBounds({x:25,y:45,width:1300,height:750});
  scan.navigate(history);
  assert.equal(scan.isDestroyed(),true);
  assert.equal(focusedId,hub.webContents.id);
  assert.equal(hub.url,history);

  assert.ok((await bind(event(hub),binding('laboratory'))).ok);
  hub.open(caseUrl);
  await tick();
  const lab = windows.at(-1);
  assert.equal(lab.options.width,1300,'SCAN geometry is restored independently');
  assert.ok((await bind(event(lab),binding('laboratory'))).ok);
  lab.navigate(design);
  await tick();
  const cad = windows.at(-1);
  cad.emit('ready-to-show');
  assert.equal(lab.isDestroyed(),true);
  assert.equal(cad.url,design,'Laboratory handoff retains case and capture IDs');
  assert.equal(cad.options.width,1720);
  assert.equal(focusedId,cad.webContents.id);
  assert.equal(hub.url,history);
  assert.ok((await bind(event(cad),binding('laboratory'))).ok);
  cad.open(studio);
  await tick();
  const other = windows.at(-1);
  assert.equal(other.url,studio);
  assert.equal(cad.url,design);
  assert.equal(Window.getAllWindows().length,3,'CAD and SCAN coexist');
  other.close();
  cad.close();

  const count = windows.length;
  await bind(event(hub),null);
  hub.navigate(patient,false);
  await tick();
  assert.equal(hub.isFullScreen(),false,'A cold route waits for restored authority');
  assert.ok((await bind(event(hub),binding('clinic',true))).ok);
  await tick();
  assert.equal(hub.url,patient);
  assert.equal(hub.isFullScreen(),true);
  hub.dirty=true;
  hub.open(caseUrl);
  await tick();
  assert.equal(hub.url,patient,'Scoped fallback also protects drafts');
  hub.dirty=false;
  hub.open(caseUrl);
  await tick();
  assert.equal(hub.url,caseUrl);
  assert.equal(windows.length,count,'Window-scoped sessions never spawn another browser');
  hub.navigate(history);
  assert.equal(hub.isFullScreen(),false,'Leaving SCAN restores the previous window mode');
  console.log('PASS RC66 SCAN window: route validation, authorization, stale navigation, isolated IPC, fullscreen, layout, draft veto, CAD capture handoff, scoped fallback. Mocked Electron host and membership service.');
}

verify().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>fs.rmSync(directory,{recursive:true,force:true}));
