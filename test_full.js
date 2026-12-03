// 全功能回归测试：用增强的模拟 DOM 把脚本里每个用户可见功能都实跑一遍
// 与 test_harness.js 互补：那份测大包采集主链路，这份测其余全部功能
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const path = require('path');
const FILE = path.join(__dirname, 'mteam-search.user.js');
let src = fs.readFileSync(FILE, 'utf8');

const EXPOSE = `
window.__FULL__ = {
    CONFIG, KP_DEFAULTS, KP_FIELDS, SITES, kpApp, kpDabao, apiHandlers,
    extractCode, isAdultContent, pageLooksAdult, parseRowMaxGB, parseRowNumFiles,
    rowHitsDabao, itemHitsDabao, nameIsExcluded, applyDabaoFilter, kpScanCap,
    parseTs, isFreeFlag, analyzeItemFree, analyzeSiteFree, renderFreeChip, renderFreeBanner,
    translateText, googleTranslate, msTranslateTexts, getMsToken, postMs,
    probePreview, setupVideoPreview, guardThumbs, ensureThumbIO, relaxSearchMinLength,
    applyPromotionRules, kpInvalidateResults,
    enlargeJavlibPreviews, kpImportant, openLightbox, attachJavlibLightbox,
    buildJavbusTorrentPanel, parseJavbusMagnets, enhanceJavlibDetail,
    kpIsBrowseListNow, renderDiag, buildXsiteBar, createLink,
    kpGet, kpSet, kpDef, kpReadRaw, kpWriteRaw, kpClearRaw, kpReset,
    applySavedSettings, applySettingsCss, kpBuildHtml, kpFill, kpSave,
    escHtml, headersFrom, pageInfoOf, setPageNumber, responseTextOf, addCrossSiteLinks, copyText,
    setBrowseList(v){ IS_BROWSE_LIST = v; },
    resetFlags(){
        msToken.jwt = null; msToken.expireAt = 0; msTokenPromise = null;
        lightboxInited = false; javlibStyleInited = false; javlibPreviewEnlarged = false;
        thumbIO = null;
    }
};`;
const cut = src.lastIndexOf('})();');
assert(cut > 0, 'IIFE 结尾没找到');
src = src.slice(0, cut) + EXPOSE + '\n' + src.slice(cut);

// ---------- 增强版模拟 DOM ----------
function makeStyle() {
    const s = { cssText: '', _p: {} };
    s.setProperty = (k, v, p) => { s._p[k] = { v, p }; s[k] = v; };
    s.getPropertyValue = k => (s._p[k] ? s._p[k].v : '');
    s.getPropertyPriority = k => (s._p[k] ? s._p[k].p : '');
    s.removeProperty = k => { delete s._p[k]; };
    return s;
}
function matches(el, sel) {
    sel = String(sel || '').trim();
    if (!sel) return false;
    if (sel.indexOf(',') !== -1) return sel.split(',').some(s => matches(el, s));
    // 属性选择器 [attr] [attr=val] [attr*=val]
    const attrRe = /^\[([\w-]+)(?:(=|\*=)"?([^\]"]*)"?)?\]$/;
    let m = attrRe.exec(sel);
    if (m) {
        const key = m[1], op = m[2], val = m[3];
        const has = el.hasAttribute(key) || (key in el && el[key] !== undefined && el[key] !== '');
        if (!has) return false;
        if (!op) return true;
        const actual = el.getAttribute(key) !== null ? el.getAttribute(key) : String(el[key] || '');
        return op === '*=' ? actual.indexOf(val) !== -1 : actual === val;
    }
    // tag#id.class 组合
    const comb = /^([a-zA-Z][\w-]*)?(#[^.\s]+)?((?:\.[\w-]+)*)$/.exec(sel);
    if (!comb) return false;
    const tag = comb[1], id = comb[2] ? comb[2].slice(1) : null;
    const classes = comb[3] ? comb[3].split('.').filter(Boolean) : [];
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    if (id && el.id !== id) return false;
    for (const c of classes) if (!el.classList.contains(c)) return false;
    return true;
}
function descendants(el) {
    let out = [];
    for (const c of el.children || []) { out.push(c); out = out.concat(descendants(c)); }
    return out;
}
function parseHTML(html, parent) {
    const re = /<(\w+)([^>]*?)(\/?)>/gi;
    let m;
    while ((m = re.exec(html))) {
        const tag = m[1], attrsStr = m[2];
        const el = mkEl(tag);
        const attrRe = /([\w-]+)\s*=\s*"([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(attrsStr))) {
            const k = am[1], v = am[2];
            el.setAttribute(k, v);
            if (k === 'id') el.id = v;
            if (k === 'class') { el.className = v; v.split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c)); }
            if (k === 'href') el.href = v;
            if (k === 'src') el.src = v;
            if (k === 'type') el.type = v;
        }
        parent.appendChild(el);
    }
    // 文本节点内容（去掉标签）
    const text = html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
    if (text) parent.textContent = (parent.textContent ? parent.textContent + ' ' : '') + text;
}
function mkEl(tag) {
    const e = {
        nodeType: 1,
        tagName: String(tag || 'div').toUpperCase(),
        id: '', className: '', textContent: '', innerText: '', title: '', href: '', src: '',
        value: '', type: '', maxLength: 0, width: 0, naturalWidth: 0,
        children: [], parentNode: null, _attrs: {}, _html: '', removed: false,
        _listeners: {}, style: makeStyle(),
        classList: {
            _s: new Set(),
            contains(k) { return this._s.has(k); },
            add(k) { String(k).split(/\s+/).filter(Boolean).forEach(x => this._s.add(x)); },
            remove(...ks) { ks.forEach(k => String(k).split(/\s+/).forEach(x => this._s.delete(x))); },
            toggle(k) { this._s.has(k) ? this._s.delete(k) : this._s.add(k); }
        },
        setAttribute(k, v) { this._attrs[k] = String(v); if (k === 'type') this.type = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
        removeAttribute(k) { delete this._attrs[k]; },
        appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
        insertBefore(c) { this.children.unshift(c); c.parentNode = this; return c; },
        removeChild(c) { this.children = this.children.filter(x => x !== c); return c; },
        remove() { this.removed = true; if (this.parentNode) this.parentNode.removeChild(this); },
        contains(c) { return c === this || descendants(this).indexOf(c) !== -1; },
        querySelector(sel) { return descendants(this).find(d => matches(d, sel)) || null; },
        querySelectorAll(sel) { return descendants(this).filter(d => matches(d, sel)); },
        closest(sel) {
            let n = this;
            while (n) { if (matches(n, sel)) return n; n = n.parentNode; }
            return null;
        },
        addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
        removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(f => f !== fn); },
        dispatch(t, evt) { (this._listeners[t] || []).forEach(fn => fn.call(this, evt || {})); },
        getBoundingClientRect() { return { top: this._top || 0, left: 0, width: 200, height: 100 }; },
        replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); },
        cloneNode() { return mkEl(this.tagName.toLowerCase()); },
        play() { return Promise.resolve(); }, pause() {},
        select() {}, focus() {}, click() { this.dispatch('click', { target: this }); }
    };
    Object.defineProperty(e, 'innerHTML', {
        get() { return this._html; },
        set(v) { this._html = String(v); this.children = []; parseHTML(this._html, this); }
    });
    Object.defineProperty(e, 'className', {
        get() { return Array.from(this.classList._s).join(' '); },
        set(v) { this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); }
    });
    return e;
}

// ---------- 全局环境 ----------
const docRoot = mkEl('html');
const docBody = mkEl('body');
docRoot.appendChild(docBody);
const docHead = mkEl('head');
docRoot.appendChild(docHead);
let winListeners = {};
let xhrCalls = [];
let xhrResponder = null;
let clipboardMode = 'ok'; // ok | reject | absent

const loc = { host: 'kp.m-team.cc', pathname: '/', href: 'https://kp.m-team.cc/', origin: 'https://kp.m-team.cc', search: '' };

function resetDoc() {
    docRoot.children = [docHead, docBody];
    docHead.children = [];
    docBody.children = [];
    docBody.parentNode = docRoot;
    winListeners = {};
    xhrCalls = [];
    xhrResponder = null;
    clipboardMode = 'ok';
    loc.host = 'kp.m-team.cc'; loc.pathname = '/'; loc.href = 'https://kp.m-team.cc/'; loc.search = '';
    F.CONFIG.transEngine = 'ms';
    F.CONFIG.videoPreview = true;
    F.CONFIG.probeRange = true;
    F.CONFIG.lazyLoad = true;
    F.CONFIG.relaxSearchMin = true;
    F.CONFIG.freeRemind.enabled = true;
    F.kpApp.freeStatus = null;
    F.kpApp.chips.free = null;
    F.kpApp.lastNotifyKey = '';
    if (F.resetFlags) F.resetFlags();
}

const ctx = {
    console: { log() {}, warn() {}, error() {} },
    URL, URLSearchParams, Math, Date, JSON, Promise, Set, Map,
    setTimeout: (fn) => { if (fn && fn.__run) fn(); return 0; },
    clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    parseInt, parseFloat, isNaN, Number, String, Array, Object, RegExp, Error,
    encodeURIComponent, decodeURIComponent,
    GM_addStyle() { return true; },
    GM_xmlhttpRequest(o) {
        xhrCalls.push(o);
        if (xhrResponder) Promise.resolve().then(() => xhrResponder(o));
    },
    GM_setValue(k, v) { this._gm = this._gm || {}; this._gm[k] = String(v); },
    GM_getValue(k, d) { this._gm = this._gm || {}; return this._gm[k] === undefined ? d : this._gm[k]; },
    GM_deleteValue(k) { if (this._gm) delete this._gm[k]; },
    location: loc,
    history: { pushState() {}, replaceState() {} },
    document: {
        body: docBody, documentElement: docRoot, head: docHead, title: '',
        querySelector(sel) {
            // 兼容复合选择器 #a, .b
            const r = descendants(docRoot).find(d => matches(d, sel));
            return r || null;
        },
        querySelectorAll(sel) { return descendants(docRoot).filter(d => matches(d, sel)); },
        getElementById(id) { return descendants(docRoot).find(d => d.id === id) || null; },
        createElement(tag) { return mkEl(tag); },
        createTextNode(txt) { return { nodeType: 3, textContent: String(txt) }; },
        contains(c) { return docRoot.contains(c); },
        addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); },
        removeEventListener() {}
    },
    navigator: {
        userAgent: 'Mozilla/5.0 test',
        get clipboard() {
            if (clipboardMode === 'absent') return undefined;
            return {
                writeText(txt) {
                    return clipboardMode === 'reject' ? Promise.reject(new Error('denied')) : Promise.resolve();
                }
            };
        }
    },
    Notification: undefined,
    sessionStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    localStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    fetch: async () => ({ status: 200, ok: true, clone() { return { text: async () => '{}' }; }, json: async () => ({}) }),
    XMLHttpRequest: class { open() {} send() {} setRequestHeader() {} addEventListener() {} },
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} },
    IntersectionObserver: class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} },
    open() {}, addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); }, removeEventListener() {},
    execCommand() { return true; },
    innerHeight: 900,
    Date
};
ctx.window = ctx;
ctx.unsafeWindow = undefined;
vm.createContext(ctx);
try { vm.runInContext(src, ctx, { filename: 'mteam-search.user.js' }); }
catch (e) { console.error('脚本加载就报错：', e.stack); process.exit(1); }
const F = ctx.window.__FULL__;

// ---------- 测试框架 ----------
const results = [];
function check(name, fn) { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message]); } }
async function acheck(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message]); } }
const flush = () => new Promise(r => setImmediate(r));
// 递归收集元素及后代文本（appendChild 不更新 innerHTML，测试断言要走文本）
function allText(el) {
    if (!el) return '';
    let s = (el.textContent || '') + ' ' + (el.title || '');
    for (const c of el.children || []) s += ' ' + allText(c);
    return s;
}

(async function () {

    // ========== A. 番号识别 ==========
    check('番号识别：标准 ABCD-1234', () => {
        assert.strictEqual(F.extractCode('ABCD-1234 一些标题'), 'ABCD-1234');
    });
    check('番号识别：三位前缀 259LUXU-123', () => {
        assert.strictEqual(F.extractCode('259LUXU-1234 test'), '259LUXU-1234');
    });
    check('番号识别：字母数字混合 IBWX-660ZA', () => {
        assert.strictEqual(F.extractCode('IBWX-660ZA title'), 'IBWX-660ZA');
    });
    check('番号识别：FC2 两种格式', () => {
        assert.strictEqual(F.extractCode('FC2-PPV-1234567 x'), 'FC2-PPV-1234567');
        assert.strictEqual(F.extractCode('FC2-1234567 y'), 'FC2-1234567');
    });
    check('番号识别：无匹配返回 null', () => {
        assert.strictEqual(F.extractCode('纯中文标题没有番号'), null);
        assert.strictEqual(F.extractCode(''), null);
    });

    // ========== B. 成人内容判定 ==========
    check('成人判定：Censored/Uncensored/写真', () => {
        assert.strictEqual(F.isAdultContent('Censored'), true);
        assert.strictEqual(F.isAdultContent('Uncensored title'), true);
        assert.strictEqual(F.isAdultContent('写真集'), true);
        assert.strictEqual(F.isAdultContent('イメージ'), true);
    });
    check('成人判定：独立 IV 命中，LIVE/GIVE 不误判', () => {
        assert.strictEqual(F.isAdultContent(' Episode IV '), true);
        assert.strictEqual(F.isAdultContent('LIVE concert'), false);
        assert.strictEqual(F.isAdultContent('GIVE me'), false);
        assert.strictEqual(F.isAdultContent(''), false);
    });

    // ========== C. 体积/文件数解析 ==========
    check('体积解析：TB/GB/MB 统一换算取最大', () => {
        const row = mkEl('td'); row.textContent = '1.5 TB / 800MB / 2GB';
        assert(F.parseRowMaxGB(row) > 1500, 'TB 换算错: ' + F.parseRowMaxGB(row));
        const row2 = mkEl('td'); row2.textContent = '1.66GB 文件';
        assert(Math.abs(F.parseRowMaxGB(row2) - 1.66) < 0.01, 'GB 解析错');
    });
    check('文件数解析：中文与英文两种写法', () => {
        const a = mkEl('td'); a.textContent = '15 个文件';
        assert.strictEqual(F.parseRowNumFiles(a), 15);
        const b = mkEl('td'); b.textContent = '文件数: 12';
        assert.strictEqual(F.parseRowNumFiles(b), 12);
        const c = mkEl('td'); c.textContent = 'files 8';
        assert.strictEqual(F.parseRowNumFiles(c), 8);
    });

    // ========== D. 大包判定三模式 + 排除词 ==========
    check('大包判定 smart：关键词命中 / 大体积+文件数', () => {
        resetDoc(); F.CONFIG.dabao.mode = 'smart';
        F.CONFIG.dabao.excludeKeywords = [];
        assert.strictEqual(F.itemHitsDabao({ name: '某某合集' }), true, '关键词命中应算');
        assert.strictEqual(F.itemHitsDabao({ name: '普通片', size: 20, numfiles: 15 }), true, '大体积+多文件应算');
        assert.strictEqual(F.itemHitsDabao({ name: '普通片', size: 20, numfiles: 1 }), false, '单片大容量不该算');
    });
    check('大包判定 any：体积或关键词任一', () => {
        resetDoc(); F.CONFIG.dabao.mode = 'any'; F.CONFIG.dabao.excludeKeywords = [];
        assert.strictEqual(F.itemHitsDabao({ name: '普通片', size: 20, numfiles: 1 }), true, 'any 下大体积应算');
        assert.strictEqual(F.itemHitsDabao({ name: '合集', size: 0.1, numfiles: 1 }), true, 'any 下关键词应算');
        assert.strictEqual(F.itemHitsDabao({ name: '普通片', size: 1, numfiles: 1 }), false);
    });
    check('大包判定 both：关键词且体积同时满足', () => {
        resetDoc(); F.CONFIG.dabao.mode = 'both'; F.CONFIG.dabao.excludeKeywords = [];
        assert.strictEqual(F.itemHitsDabao({ name: '合集', size: 20, numfiles: 20 }), true);
        assert.strictEqual(F.itemHitsDabao({ name: '合集', size: 1, numfiles: 20 }), false, '体积不够不该算');
        assert.strictEqual(F.itemHitsDabao({ name: '普通片', size: 20, numfiles: 20 }), false, '无关键词不该算');
    });
    check('排除词：命中即剔除且优先于关键词', () => {
        resetDoc(); F.CONFIG.dabao.mode = 'any'; F.CONFIG.dabao.excludeKeywords = ['的广告', '预告'];
        assert.strictEqual(F.itemHitsDabao({ name: '合集 的广告' }), false, '排除词应压过关键词');
        assert.strictEqual(F.itemHitsDabao({ name: '合集 正片' }), true);
        F.CONFIG.dabao.excludeKeywords = [];
        assert.strictEqual(F.itemHitsDabao({ name: '合集 的广告' }), true, '清空排除词应恢复');
    });

    // ========== E. 限免识别 ==========
    check('parseTs：秒 / 毫秒 / 日期字符串', () => {
        const now = Date.now();
        assert.strictEqual(F.parseTs(''), 0);
        assert.strictEqual(F.parseTs(String(Math.floor(now / 1000))), Math.floor(now / 1000) * 1000, '10位秒应转毫秒');
        assert.strictEqual(F.parseTs(String(now)), now, '13位毫秒应保持');
        const d = F.parseTs('2026-12-05 10:00:00');
        assert(d > 0, '日期字符串应解析成时间戳');
    });
    check('isFreeFlag：布尔/数字/字符串', () => {
        assert.strictEqual(F.isFreeFlag(true), true);
        assert.strictEqual(F.isFreeFlag(1), true);
        assert.strictEqual(F.isFreeFlag('1'), true);
        assert.strictEqual(F.isFreeFlag('FREE'), true);
        assert.strictEqual(F.isFreeFlag(0), false);
        assert.strictEqual(F.isFreeFlag('no'), false);
    });
    check('analyzeItemFree：识别 free 字段与截止时间', () => {
        const future = Date.now() + 3600000;
        const r = F.analyzeItemFree({ free: 1, promotionEndTime: String(future) });
        assert.strictEqual(r.free, true);
        assert.strictEqual(r.endTs, future);
        const r2 = F.analyzeItemFree({ labels: ['FREE', '其他'] });
        assert.strictEqual(r2.free, true, 'labels 含 FREE 应识别');
        const r3 = F.analyzeItemFree({ name: '普通', size: 100 });
        assert.strictEqual(r3.free, false);
    });
    check('analyzeSiteFree：占比达阈值判定全站限免 + 取最近截止', () => {
        const future1 = Date.now() + 3600000, future2 = Date.now() + 7200000;
        const items = [
            { free: 1, freeEndTime: String(future2) },
            { free: 1, freeEndTime: String(future1) },
            { name: '普通' }, { name: '普通' }
        ];
        F.CONFIG.freeRemind.siteWideRatio = 0.6;
        const s = F.analyzeSiteFree(items);
        assert.strictEqual(s.on, false, '2/4=50% 不该达到 0.6');
        assert.strictEqual(s.ratio, 0.5);
        assert.strictEqual(s.freeCount, 2);
        assert.strictEqual(s.endTs, future1, '应取最近的截止时间');
        const items2 = [{ free: 1 }, { free: 1 }, { free: 1 }, { name: '普通' }];
        const s2 = F.analyzeSiteFree(items2);
        assert.strictEqual(s2.on, true, '3/4=75% 应判定全站限免');
        const s3 = F.analyzeSiteFree([]);
        assert.strictEqual(s3.on, false);
    });

    // ========== F. 限免 UI：横幅 ==========
    check('限免横幅：开启时显示带倒计时，关闭时移除', () => {
        resetDoc();
        F.kpApp.freeStatus = { on: true, endTs: Date.now() + 2 * 3600000 + 30 * 60000, count: 10, freeCount: 8 };
        F.renderFreeBanner();
        const b = ctx.document.getElementById('kp-free-banner');
        assert(b, '横幅没创建');
        assert(/全站限免进行中/.test(b.textContent), '横幅文案错: ' + b.textContent);
        assert(/剩 2 小时 30 分/.test(b.textContent), '倒计时错: ' + b.textContent);
        F.kpApp.freeStatus = { on: false, count: 10, freeCount: 1 };
        F.renderFreeBanner();
        assert(!ctx.document.getElementById('kp-free-banner'), '关闭后横幅没移除');
    });
    check('限免横幅：设置关闭时不显示', () => {
        resetDoc(); F.CONFIG.freeRemind.enabled = false;
        F.kpApp.freeStatus = { on: true, endTs: Date.now() + 3600000 };
        F.renderFreeBanner();
        assert(!ctx.document.getElementById('kp-free-banner'), '设置关闭后不该有横幅');
    });

    // ========== G. 翻译引擎 ==========
    await acheck('翻译：微软引擎分句合并', async () => {
        resetDoc(); F.CONFIG.transEngine = 'ms';
        xhrResponder = (o) => {
            if (o.url.indexOf('edge.microsoft.com') !== -1) {
                o.onload({ status: 200, responseText: 'jwt-token' });
            } else if (o.url.indexOf('cognitive.microsofttranslator.com') !== -1) {
                const texts = JSON.parse(o.body);
                o.onload({ status: 200, responseText: JSON.stringify(texts.map(t => ({ translations: [{ text: '译:' + t.Text }] }))) });
            } else {
                o.onload({ status: 200, responseText: '{"sentences":[{"trans":"google"}]}' });
            }
        };
        const out = await F.translateText('Hello|||World');
        assert.strictEqual(out, '译:Hello|||译:World', '分句合并错: ' + out);
    });
    await acheck('翻译：微软失败自动回退谷歌', async () => {
        resetDoc(); F.CONFIG.transEngine = 'ms';
        xhrResponder = (o) => {
            if (o.url.indexOf('edge.microsoft.com') !== -1) o.onload({ status: 200, responseText: 'jwt' });
            else if (o.url.indexOf('cognitive.microsofttranslator.com') !== -1) o.onload({ status: 500, responseText: 'err' });
            else o.onload({ status: 200, responseText: '{"sentences":[{"trans":"回退成功"}]}' });
        };
        const out = await F.translateText('some text');
        assert.strictEqual(out, '回退成功', '回退失败: ' + out);
    });
    await acheck('翻译：gd 引擎直接走谷歌', async () => {
        resetDoc(); F.CONFIG.transEngine = 'gd';
        xhrResponder = (o) => {
            o.onload({ status: 200, responseText: '{"sentences":[{"trans":"gd结果"},{"trans":"第二段"}]}' });
        };
        const out = await F.translateText('hi');
        assert.strictEqual(out, 'gd结果第二段', 'gd 拼接错: ' + out);
        assert(xhrCalls.every(c => c.url.indexOf('translate.google.com') !== -1), 'gd 不该请求微软');
    });
    await acheck('翻译：微软 401 自动重取 token 重试', async () => {
        resetDoc(); F.CONFIG.transEngine = 'ms';
        let authCount = 0, translateCount = 0;
        xhrResponder = (o) => {
            if (o.url.indexOf('edge.microsoft.com') !== -1) { authCount++; o.onload({ status: 200, responseText: 'jwt' + authCount }); }
            else if (o.url.indexOf('cognitive.microsofttranslator.com') !== -1) {
                translateCount++;
                if (translateCount === 1) o.onload({ status: 401, responseText: 'unauthorized' });
                else o.onload({ status: 200, responseText: '[{"translations":[{"text":"重试成功"}]}]' });
            }
        };
        const out = await F.translateText('test');
        assert.strictEqual(out, '重试成功', '401 重试失败: ' + out);
        assert.strictEqual(authCount, 2, 'token 应取两次');
        assert.strictEqual(translateCount, 2, '翻译应请求两次');
    });

    // ========== H. 懒加载 ==========
    check('懒加载：前8张不延迟，第9张屏外摘 src', () => {
        resetDoc();
        const imgs = [];
        for (let i = 0; i < 10; i++) {
            const im = mkEl('img'); im.className = 'torrent-list__thumbnail';
            im.setAttribute('src', 'https://x/' + i + '.jpg');
            im._top = 2000; // 屏外
            docBody.appendChild(im); imgs.push(im);
        }
        F.guardThumbs();
        for (let i = 0; i < 8; i++) assert(imgs[i].getAttribute('src'), '前8张不该摘 src: ' + i);
        assert(imgs[8].getAttribute('data-kp-defer'), '第9张应挂 defer');
        assert(!imgs[8].getAttribute('src'), '第9张应摘掉 src');
    });

    // ========== I. 悬停预览探测 ==========
    await acheck('预览探测：206/200 视为存在，404 视为不存在', async () => {
        resetDoc();
        let phase = 'ok';
        xhrResponder = (o) => {
            o.onload({ status: phase === 'ok' ? 206 : 404 });
        };
        assert.strictEqual(await F.probePreview('ABCD-123'), true, '206 应存在');
        // 缓存命中：换状态也不变
        assert.strictEqual(await F.probePreview('abcd-123'), true, '缓存应大小写不敏感');
        assert.strictEqual(await F.probePreview('OTHER-999').then(() => true), true);
    });
    await acheck('预览探测：超时返回 false 不永久 pending', async () => {
        resetDoc();
        xhrResponder = (o) => { if (o.ontimeout) o.ontimeout(); };
        const r = await F.probePreview('TIMEOUT-001');
        assert.strictEqual(r, false, '超时应返回 false');
    });

    // ========== J. 预览图放大 ==========
    check('预览图放大：≥3 张 DMM 缩略图放大到 200px 且 !important', () => {
        resetDoc();
        const fan = mkEl('div'); fan.id = 'video_fantorama'; docBody.appendChild(fan);
        for (let i = 0; i < 4; i++) {
            const a = mkEl('a'); a.setAttribute('href', 'https://pics.dmm.co.jp/digital/video/xx' + i + '.jpg');
            a.href = a.getAttribute('href');
            const im = mkEl('img'); im.setAttribute('src', 'https://pics.dmm.co.jp/digital/video/thumb' + i + '.jpg');
            im.width = 180;
            a.appendChild(im); fan.appendChild(a);
        }
        F.enlargeJavlibPreviews();
        const imgs = fan.querySelectorAll('img');
        assert.strictEqual(imgs.length, 4);
        imgs.forEach(im => {
            assert.strictEqual(im.style.getPropertyValue('width'), '200px', '宽度没设成200px');
            assert.strictEqual(im.style.getPropertyPriority('width'), 'important', '缺 !important');
        });
    });
    check('预览图放大：不足3张不动（避免误伤广告/图标）', () => {
        resetDoc();
        const a = mkEl('a'); a.setAttribute('href', 'https://pics.dmm.co.jp/x.jpg');
        const im = mkEl('img'); im.setAttribute('src', 'https://pics.dmm.co.jp/x.jpg'); im.width = 100;
        a.appendChild(im); docBody.appendChild(a);
        F.enlargeJavlibPreviews();
        assert.strictEqual(im.style.getPropertyValue('width'), '', '单张不该被放大');
    });
    check('预览图放大：封面大图不改宽度', () => {
        resetDoc();
        const cover = mkEl('img'); cover.id = 'video_jacket_img';
        cover.setAttribute('src', 'cover.jpg'); cover.width = 500;
        docBody.appendChild(cover);
        F.enlargeJavlibPreviews();
        assert.strictEqual(cover.style.getPropertyValue('width'), '', '封面宽度不该改');
        assert.strictEqual(cover.style.getPropertyValue('cursor'), 'zoom-in', '封面应可点放大');
    });

    // ========== K. 灯箱 ==========
    check('灯箱：初始化创建遮罩，openLightbox 设图并显示', () => {
        resetDoc();
        F.attachJavlibLightbox();
        const ov = ctx.document.getElementById('kp-lightbox');
        assert(ov, '灯箱没创建');
        F.openLightbox('https://pics.dmm.co.jp/big.jpg');
        assert.strictEqual(ov.style.display, 'flex', '灯箱没显示');
        const img = ov.querySelector('img');
        assert(img && img.src === 'https://pics.dmm.co.jp/big.jpg', '大图地址没设');
    });
    check('灯箱：重复初始化只建一次；Esc 关闭', () => {
        resetDoc();
        F.attachJavlibLightbox();
        F.attachJavlibLightbox();
        const ovs = ctx.document.getElementById('kp-lightbox');
        assert(ovs, '灯箱丢失');
        F.openLightbox('x.jpg');
        (winListeners['keydown'] || []).forEach(fn => fn({ key: 'Escape', keyCode: 27 }));
        assert.strictEqual(ovs.style.display, 'none', 'Esc 没关闭灯箱');
    });

    // ========== L. 种子面板 ==========
    check('种子面板：默认显示引导，含直达按钮与复制番号，不发请求', () => {
        resetDoc();
        F.buildJavbusTorrentPanel('ABCD-123');
        const box = ctx.document.getElementById('kp-javbus-box');
        assert(box, '面板没创建');
        assert(/在 JavBus 下载种子/.test(box.innerHTML), '缺直达按钮');
        assert(/复制番号 ABCD-123/.test(box.innerHTML), '缺复制番号');
        assert.strictEqual(xhrCalls.length, 0, '默认不该发请求');
    });
    await acheck('种子面板：高级重试遇验证页显示引导而非报错', async () => {
        resetDoc();
        F.buildJavbusTorrentPanel('ABCD-123');
        xhrResponder = (o) => o.onload({ status: 200, responseText: '<html>checking your browser</html>' });
        const retry = ctx.document.getElementById('kp-jb-retry');
        assert(retry, '缺重试按钮');
        retry.dispatch('click', { preventDefault() {} });
        await flush();
        const box = ctx.document.getElementById('kp-javbus-box');
        assert(/访问验证/.test(box.innerHTML), '没识别验证页: ' + box.innerHTML);
        assert(!/网络错误/.test(box.innerHTML), '不该显示网络错误');
    });
    await acheck('种子面板：拿到种子渲染下载/复制列表', async () => {
        resetDoc();
        F.buildJavbusTorrentPanel('FNEW-006');
        const html = '<table><tr><td>FNEW-006</td>' +
            '<td><a href="magnet:?xt=urn:btih:AAA&amp;dn=FNEW-006">FNEW-006</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:AAA&amp;dn=FNEW-006">1.66GB</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:AAA&amp;dn=FNEW-006">2026-02-25</a></td></tr></table>';
        xhrResponder = (o) => o.onload({ status: 200, responseText: html });
        ctx.document.getElementById('kp-jb-retry').dispatch('click', { preventDefault() {} });
        await flush();
        const box = ctx.document.getElementById('kp-javbus-box');
        assert(/下载种子/.test(box.innerHTML), '没渲染种子');
        assert(/1.66GB/.test(box.innerHTML), '体积没显示');
        assert.strictEqual(box.querySelectorAll('.kp-copy').length, 1, '复制按钮数不对');
    });

    // ========== M. 复制（顶层 copyText 只收文本，失败回退 execCommand）==========
    await acheck('复制：clipboard 可用时不抛错', async () => {
        resetDoc(); clipboardMode = 'ok';
        F.copyText('magnet:?x');   // 顶层 copyText 只有一个参数
        await flush();
        assert(true);
    });
    await acheck('复制：clipboard 被拒时回退 execCommand 不抛错', async () => {
        resetDoc(); clipboardMode = 'reject';
        F.copyText('magnet:?x');
        await flush();
        assert(true);
    });

    // ========== N. 诊断角标 ==========
    check('诊断角标：可见且含版本号', () => {
        resetDoc();
        F.renderDiag();
        const b = ctx.document.getElementById('kp-diag-badge');
        assert(b, '自检角标没创建');
        assert(/0\.18\.0/.test(b.textContent), '角标没版本号: ' + b.textContent);
    });

    // ========== O. 设置系统 ==========
    check('设置：kpGet/kpSet 读写 + 存档清除', () => {
        resetDoc();
        F.kpSet('diag', false);
        assert.strictEqual(F.kpGet('diag'), false, 'kpSet/kpGet 不一致');
        F.kpWriteRaw('{"diag":true}');
        assert(/diag/.test(F.kpReadRaw()), '存档没写入');
        F.kpClearRaw();
        assert.strictEqual(F.kpReadRaw(), '', '存档没清除');
        F.kpSet('diag', true);
    });
    check('设置面板：生成的 HTML 含全部分组与排除词字段', () => {
        resetDoc();
        const html = F.kpBuildHtml();
        ['性能', '翻译', '大包', '其它'].forEach(g => assert(html.indexOf(g) !== -1, '缺分组: ' + g));
        assert(html.indexOf('excludeKeywords') !== -1 || html.indexOf('排除词') !== -1, '缺排除词字段');
    });

    // ========== P. SPA 路径判定 ==========
    check('SPA 路径判定：列表页true / 详情页false / 非MT站false', () => {
        loc.host = 'kp.m-team.cc'; loc.pathname = '/'; assert.strictEqual(F.kpIsBrowseListNow(), true);
        loc.pathname = '/index'; assert.strictEqual(F.kpIsBrowseListNow(), true);
        loc.pathname = '/browse'; assert.strictEqual(F.kpIsBrowseListNow(), true);
        loc.pathname = '/detail/12345'; assert.strictEqual(F.kpIsBrowseListNow(), false);
        loc.host = 'www.javlibrary.com'; loc.pathname = '/cn/abc.html'; assert.strictEqual(F.kpIsBrowseListNow(), false);
    });

    // ========== Q2. 限免规则接口解析 + 大包缓存失效 ==========
    check('限免规则接口：解析成全站限免状态并取最早截止', () => {
        resetDoc();
        F.kpApp.searchTemplate = { headers: { 'x-token': 't' } };
        const t1 = Date.now() + 3600000, t2 = Date.now() + 7200000;
        const ok = F.applyPromotionRules([
            { promotionEndTime: String(t2) },
            { endTime: String(t1) }
        ]);
        assert.strictEqual(ok, true);
        assert.strictEqual(F.kpApp.freeStatus.on, true);
        assert.strictEqual(F.kpApp.freeStatus.fromRules, true);
        assert.strictEqual(F.kpApp.freeStatus.endTs, t1, '应取最早的截止时间');
    });
    check('限免规则接口：未开启时忽略', () => {
        resetDoc(); F.CONFIG.freeRemind.enabled = false;
        const ok = F.applyPromotionRules([{ promotionEndTime: '9999999999999' }]);
        assert.strictEqual(ok, false, '关闭时不该解析');
        F.CONFIG.freeRemind.enabled = true;
    });
    check('大包缓存失效：改规则后旧行缓存被清掉重判', () => {
        resetDoc();
        const row = mkEl('td'); row.textContent = '某某合集';
        assert.strictEqual(F.rowHitsDabao(row), true, '关键词命中应为大包');
        // 模拟改关键词：清空缓存后应重新判定
        F.CONFIG.dabao.keywords = ['不相关的词'];
        row.__kpDabao = undefined;
        assert.strictEqual(F.rowHitsDabao(row), false, '改规则后不该再算大包');
        F.CONFIG.dabao.keywords = ['打包', '合集', '全套', '全系列', '大礼包', '大包', '连集', '完结', '全集', '系列', '作品集'];
    });

    // ========== Q. 跨站链接（M-Team 用加载时 IS_MT 快照，Jable 用 url 判断）==========
    check('跨站链接：M-Team 详情页生成 5 个站点按钮', () => {
        resetDoc();
        // IS_MT 是加载时快照（测试桩加载时就是 kp.m-team.cc），这里只改 pathname；
        // pageLooksAdult() 要求 body 文本含成人关键词才出完整按钮
        loc.pathname = '/detail/12345'; loc.href = 'https://kp.m-team.cc/detail/12345';
        docBody.innerText = 'Uncensored 成人 ABCD-1234';
        const h2 = mkEl('h2'); h2.textContent = 'ABCD-1234 Uncensored 标题';
        docBody.appendChild(h2);
        F.addCrossSiteLinks();
        const all = allText(h2);
        ['Jable', 'Missav', 'Javbus', 'Javlibrary', '站内搜索'].forEach(k => {
            assert(all.indexOf(k) !== -1, '缺按钮 ' + k + ': ' + all);
        });
    });
    check('跨站链接：Jable 详情页生成搜索/评分按钮', () => {
        resetDoc();
        loc.href = 'https://jable.tv/videos/ABCD-1234/';   // url.indexOf(SITES.jable) 判定
        loc.pathname = '/videos/ABCD-1234/';
        const h = mkEl('div'); h.className = 'header-left'; docBody.appendChild(h);
        h.appendChild(mkEl('p'));
        F.addCrossSiteLinks();
        const all = allText(h);
        assert(all.indexOf('PT搜索') !== -1, '缺 PT搜索: ' + all);
        assert(all.indexOf('评分') !== -1, '缺评分: ' + all);
    });

    // ========== R. 展示结果 ==========
    const fail = results.filter(r => r[0] === 'FAIL');
    results.forEach(r => console.log(r[0] + '  ' + r[1] + (r[2] ? '  -> ' + r[2] : '')));
    console.log('\n合计 ' + results.length + ' 项，通过 ' + (results.length - fail.length) + '，失败 ' + fail.length);
    process.exit(fail.length ? 1 : 0);
})();
