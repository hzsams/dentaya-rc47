'use strict';
const path = require('node:path');
const {version} = require('../package.json');

// A local, unprivileged window can paint while the packaged server starts.
// Never wait for its renderer, a timer or an animation before showing the hub.
function showStartup({BrowserWindow, screen, locale, label}) {
  let splash;
  function finish() {
    const win = splash;
    splash = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
  try {
    const {width, height} = screen.getPrimaryDisplay().workArea;
    const scale = Math.min(1, width / 800, height / 440);
    splash = new BrowserWindow({
      title: 'DentAYA', width: Math.floor(800 * scale), height: Math.floor(440 * scale),
      frame: false, resizable: false, maximizable: false, minimizable: false,
      show: false, center: true, skipTaskbar: true, backgroundColor: '#081522',
      webPreferences: {nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true},
    });
    splash.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    splash.webContents.on('will-navigate', event => event.preventDefault());
    splash.webContents.once('render-process-gone', finish);
    splash.once('ready-to-show', () => {
      if (splash && !splash.isDestroyed()) splash.show();
    });
    void splash.loadFile(path.join(__dirname, 'startup', 'index.html'), {
      query: {locale, label, version},
    }).catch(finish);
  } catch {
    // An unavailable splash must not interrupt normal startup.
    finish();
  }
  return finish;
}
module.exports = {showStartup};
