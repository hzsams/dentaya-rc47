'use strict';

const workflows = require('./module-workflows.json');
const AYA_NEW_APPOINTMENT_DRAFT = 'new-appointment-draft';
const AYA_MODULE_ACTION_IDS = Object.freeze(['workspace', 'design', ...Object.keys(workflows), AYA_NEW_APPOINTMENT_DRAFT]);
const allowed = new Set(AYA_MODULE_ACTION_IDS);
const prefix = '[[AYA_OPEN_MODULE:';
const actionLine = /^\[\[AYA_OPEN_MODULE:([a-z][a-z0-9-]*)\]\]$/;

function isAyaModuleActionId(value) {
    return typeof value === 'string' && allowed.has(value);
}

function allowsAyaModuleActions(input) {
    return input?.allowModuleActions === true && input.agent !== true && input.task === undefined && !input.cadContext;
}

// Narrow the model's existing permission list using only the latest request.
// Matching never creates a proposal. A model marker, click and fresh host
// authorization are still required. Unknown languages retain the host list.
function requestedModuleActions(input) {
    if (!allowsAyaModuleActions(input)) return [];
    const permitted = Array.isArray(input.allowedModuleActions)
        ? AYA_MODULE_ACTION_IDS.filter(id => input.allowedModuleActions.includes(id)) : AYA_MODULE_ACTION_IDS;
    if (!['tr','en'].includes(input.locale)) return permitted;
    if (typeof input.prompt !== 'string') return [];
    const text = input.prompt.toLocaleLowerCase(input.locale).normalize('NFKD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i');
    if (/[\[“”"«»]/u.test(text) || /(?:^|\s)'[^']+'/u.test(text)) return [];
    // Discussion, cancellation, quoted examples and negative requests must
    // not turn into navigation even if the model returns a valid marker.
    if (/\b(?:nasil|nereden|ne ise|nedir|anlat\w*|acikla\w*|istemiyor\w*|vazgec\w*|acilmasin|acma(?!k)\w*|gecme(?!k)\w*|gitme(?!k)\w*|baslatma(?!k)\w*|olusturma(?!k)\w*|gosterme(?!k)\w*|how|where|explain|describe|without|never|not|don't|dont|do not)\b/u.test(text)) return [];
    const draft = /\b(?:yeni|new)\b/.test(text) && /\b(?:randevu|appointment)/.test(text);
    if (!/\b(?:ac|acin|acar|acarim|acabilir\w*|acmak|gec|gecelim|gecer|git|gidelim|getir|yonlendir|goster|baslat\w*|olustur\w*|open|show|go|start|create|take|switch)\b/.test(text)) return [];
    const studio = /\b(?:tarama|scan)/.test(text) && /\b(?:studio|studyo)/.test(text);
    const library = /\b(?:kutuphane|library)/.test(text);
    const targets = [
        ['workspace', /\b(?:workspace|calisma alani|ana ekran|ana menu)/],
        ['clinic', /\b(?:clinic|klinik)/], [studio ? 'scan-studio' : 'scans', /\b(?:tarama|scan)/],
        ['lab', /\b(?:is yoneticisi|job manager)/], ['labs', /\b(?:laboratuvarlar|laboratories)/],
        ['twin', /\b(?:ikiz|twin)/], ['ops-health', /\b(?:sistem sagligi|system health)/],
        ['pilot-flow', /\b(?:pilot akis|pilot flow)/], ['pilot-check', /\b(?:pilot kontrol|pilot check)/],
        ['release-check', /\b(?:surum kontrol|release check)/],
        [library ? 'cad-library' : 'design', /\b(?:cad|design|tasarim|kutuphane|library)/],
        ['appointments', /\b(?:randevu|takvim|appointment|calendar)/],
        ['patients', /\b(?:hasta|patient)/], ['cases', /\b(?:vaka|case)/],
        ['logistics', /\b(?:kurye|lojistik|logistics|courier)/],
        ['settings', /\b(?:ayar|settings)/], ['messages', /\b(?:mesaj|message)/],
        ['notifications', /\b(?:bildirim|notification)/],
        ['finance', /\b(?:finans|finance)/], ['operations', /\b(?:operasyon|operation)/],
        ['team', /\b(?:ekip|ekib|team)/], ['training', /\b(?:egitim|training)/],
        ['community', /\b(?:forum|topluluk|community)/],
    ];
    const matches = targets.filter(([,pattern]) => pattern.test(text)).map(([id]) => id);
    // A later sentence about the patient is part of completing an appointment,
    // but a second navigation target in the same instruction is ambiguous.
    if (draft && matches.includes('appointments')) {
        const firstClause = text.split(/[.!?]/u, 1)[0];
        const other = targets.some(([id,pattern])=>id!=='appointments' && pattern.test(firstClause));
        if (other || matches.some(id=>id!=='appointments' && id!=='patients')) return [];
        return permitted.filter(id=>id===AYA_NEW_APPOINTMENT_DRAFT);
    }
    return matches.length === 1 ? permitted.filter(id => matches.includes(id)) : [];
}

function parseModuleActionReply(output) {
    if (!output.includes(prefix)) return { output };
    const first = output.indexOf(prefix);
    const marker = output.slice(first).trimEnd();
    const destination = actionLine.exec(marker)?.[1];
    const visible = output.replace(/\[\[AYA_OPEN_MODULE:[^\r\n]*?(?:\]\]|$)/gm, '').trimEnd();
    // Small models sometimes use a space instead of a newline. Only a
    // single final marker separated from actual prose can be proposed.
    if (visible.trim() && /\s/.test(output[first - 1]) && isAyaModuleActionId(destination)) {
        return { output: visible, openModuleId: destination };
    }
    return { output: visible };
}

function moduleActionStreamText(output) {
    // Never stream an incomplete marker, even in the middle of a line.
    const start = output.endsWith('[') ? output.length - 1 : output.lastIndexOf('[[');
    if (start >= 0 && prefix.startsWith(output.slice(start))) {
        const cut = output[start - 1] === '[' ? start - 1 : start;
        return parseModuleActionReply(output.slice(0, cut)).output.trimEnd();
    }
    return parseModuleActionReply(output).output;
}

module.exports = { requestedModuleActions, AYA_MODULE_ACTION_IDS, AYA_NEW_APPOINTMENT_DRAFT, isAyaModuleActionId, allowsAyaModuleActions, parseModuleActionReply, moduleActionStreamText };
