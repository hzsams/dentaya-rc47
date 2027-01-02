'use strict';

const fs = require('node:fs');
const path = require('node:path');

function createWindowLayouts({directory, screen}) {
    const filename = path.join(directory,'window-layout.json');
    let saved = {};
    try {
        const parsed = JSON.parse(fs.readFileSync(filename,'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed;
    } catch {}
    const slots = new Set(['workspace','cad','scan']);
    let sequence = 0;

    function get(slot, fallback, minimum) {
        const state = saved[slot];
        const value = state?.bounds;
        if (!value || ![value.x,value.y,value.width,value.height].every(Number.isSafeInteger)) {
            const area = screen?.getPrimaryDisplay().workArea;
            const bounds = area ? {width:Math.min(fallback.width,area.width),height:Math.min(fallback.height,area.height)} : fallback;
            return {bounds,maximized:slot==='cad'||slot==='scan'};
        }
        const area = screen.getDisplayMatching(value).workArea;
        const width = Math.min(area.width,Math.max(minimum.width,value.width));
        const height = Math.min(area.height,Math.max(minimum.height,value.height));
        const x = Math.min(area.x+area.width-width,Math.max(area.x,value.x));
        const y = Math.min(area.y+area.height-height,Math.max(area.y,value.y));
        return {bounds:{x,y,width,height},maximized:state.maximized===true};
    }

    function remember(slot, window) {
        if (!slots.has(slot) || window.isDestroyed() || window.isMinimized()) return;
        saved[slot] = {bounds:window.getNormalBounds(),maximized:window.isMaximized()};
        const temp = `${filename}.${process.pid}.${++sequence}.tmp`;
        try {
            fs.mkdirSync(directory,{recursive:true});
            fs.writeFileSync(temp,JSON.stringify(saved),{mode:0o600});
            fs.renameSync(temp,filename);
        } catch { try { fs.unlinkSync(temp); } catch {} }
    }

    return {get,remember};
}

module.exports = {createWindowLayouts};
