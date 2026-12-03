// 后台离线测试：不启动浏览器、不抢前台，用模拟页面把脚本真跑一遍
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const path = require('path');
const FILE = path.join(__dirname, 'mteam-search.user.js');
let src = fs.readFileSync(FILE, 'utf8');

// 只在内存里把内部函数暴露出来，磁盘上的脚本不变
const EXPOSE = `
window.__KP_TEST__ = {
    CONFIG, kpApp, kpDabao, apiHandlers,
    setPageNumber, extractItems, pageInfoOf, itemHitsDabao, rowHitsDabao,
    responseTextOf, dispatchApi, captureSearchTemplate, needsIntercept,
    fetchSearchPage, collectNextServerPage, renderKpPage, restoreNativeList,
    syncKpMode, processListPage, applyDabaoFilter, isAdultContent, escHtml,
    headersFrom, onListRefreshed,
    saveKpState, loadKpState, clearKpState, kpRowHtml, copyText,
    KP_FIELDS, kpBuildHtml, kpSave, kpFill, kpGet, kpSet, kpReadRaw,
    applySavedSettings, applySettingsCss, addCrossSiteLinks, mountSettingsUI,
    relaxSearchMinLength, parseJavbusMagnets,
    showWelcomeOnce, kpWelcomeShown, kpMarkWelcome,
    setBrowseList(v) { IS_BROWSE_LIST = v; }
};`;
const cut = src.lastIndexOf('})();');
assert(cut > 0, 'IIFE 结尾没找到');
src = src.slice(0, cut) + EXPOSE + '\n' + src.slice(cut);

function mkEl(tag) {
    const e = {
        tagName: tag, style: {}, children: [], className: '', textContent: '', innerText: '',
        title: '', parentNode: null, firstChild: null, _attrs: {}, _html: '', removed: false,
        classList: { _s: new Set(), contains(k) { return this._s.has(k); }, add(k) { this._s.add(k); }, remove(k) { this._s.delete(k); }, toggle(k) { this._s.has(k) ? this._s.delete(k) : this._s.add(k); } },
        setAttribute(k, v) { this._attrs[k] = v; if (k === 'type') this.type = v; },
        getAttribute(k) { return this._attrs[k] === undefined ? null : this._attrs[k]; },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
        removeAttribute(k) { delete this._attrs[k]; },
        appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
        insertBefore(c) { this.children.push(c); c.parentNode = this; return c; },
        remove() { this.removed = true; },
        contains() { return false; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener() {}, removeEventListener() {},
        closest() { return null; },
        getBoundingClientRect() { return { top: 0 }; },
        replaceChildren() {}, cloneNode() { return mkEl(tag); },
        play() { return Promise.resolve(); }, pause() {}
    };
    Object.defineProperty(e, 'innerHTML', {
        get() { return this._html; }, set(v) { this._html = String(v); }
    });
    return e;
}

let restoreEls = [mkEl('div'), mkEl('ul')];
restoreEls.forEach(e => { e.style.display = 'none'; });
const kpBox = mkEl('div');
const bodyEl = mkEl('body');

let fetchCalls = [];
let failFetch = false;
let failMsg = 'simulated 403';
let spyHits = 0;

const memStore = {};
const fakeSessionStorage = {
    setItem(k, v) { memStore[k] = String(v); },
    getItem(k) { return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null; },
    removeItem(k) { delete memStore[k]; }
};

function mkResp(obj) {
    return {
        status: 200, ok: true,
        clone() { return { text: async () => JSON.stringify(obj) }; },
        json: async () => obj
    };
}

const SITE_SEARCH = 'https://kp.m-team.cc/api/torrent/search';

async function baseFetch(url, init) {
    fetchCalls.push({ url, init });
    if (failFetch) throw new Error(failMsg);
    return mkResp({ code: '0', data: { pageSize: 0, total: 0, data: [] } });
}

class FakeXHR {
    open() {} send() {} setRequestHeader() {} addEventListener() {}
}

const loc = {
    host: 'kp.m-team.cc', pathname: '/', href: 'https://kp.m-team.cc/',
    origin: 'https://kp.m-team.cc', search: ''
};

const ctx = {
    console, URL, URLSearchParams, Math, Date, JSON, Promise,
    setTimeout, clearTimeout, setInterval, clearInterval,
    parseInt, parseFloat, isNaN, Number, String, Array, Object, RegExp, Error,
    encodeURIComponent, decodeURIComponent,
    GM_addStyle() {}, GM_xmlhttpRequest() {},
    location: loc,
    history: { pushState() {}, replaceState() {} },
    document: {
        body: bodyEl, title: '',
        querySelector() { return null; },
        querySelectorAll(sel) {
            if (sel.indexOf('ant-spin-container, .ant-pagination') !== -1) return restoreEls;
            if (sel === '.ant-menu-submenu-title') return [];
            return [];
        },
        getElementById(id) { return id === 'kp-dabao-page' ? kpBox : null; },
        createElement(tag) { return mkEl(tag); },
        createTextNode(t) { return { textContent: String(t) }; },
        contains() { return false; },
        addEventListener() {}
    },
    fetch: baseFetch,
    XMLHttpRequest: FakeXHR,
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} },
    IntersectionObserver: class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} },
    Notification: undefined,
    sessionStorage: fakeSessionStorage,
    localStorage: { _d: {}, getItem(k) { return this._d[k] || null; },
        setItem(k, v) { this._d[k] = String(v); },
        removeItem(k) { delete this._d[k]; } },
    open() {}, addEventListener() {}, removeEventListener() {},
    innerHeight: 900
};
ctx.window = ctx;
ctx.unsafeWindow = undefined;

vm.createContext(ctx);
try {
    vm.runInContext(src, ctx, { filename: 'mteam-search.user.js' });
} catch (e) {
    console.error('脚本加载就报错：', e.stack);
    process.exit(1);
}

const t = ctx.window.__KP_TEST__;
const results = [];
function check(name, fn) {
    try { fn(); results.push(['PASS', name]); }
    catch (e) { results.push(['FAIL', name, e.message]); }
}
async function acheck(name, fn) {
    try { await fn(); results.push(['PASS', name]); }
    catch (e) { results.push(['FAIL', name, e.message]); }
}

(async function () {
    // 1. 站点改用 fetch 时，搜索模板照样能捕获
    await acheck('fetch 通道捕获搜索模板', async () => {
        const body = JSON.stringify({ searchParams: JSON.stringify({ pageNumber: 1 }), pageSize: 100 });
        await ctx.fetch(SITE_SEARCH, { method: 'POST', body, headers: { 'x-token': 'abc' } });
        assert(t.kpApp.searchTemplate, '模板为空');
        assert.strictEqual(t.kpApp.searchTemplate.body, body);
        assert.strictEqual(t.kpApp.searchTemplate.headers['x-token'], 'abc');
    });

    // 2. responseType=json 时也能拿到可 parse 的文本
    check('XHR 响应为对象时转成字符串', () => {
        const x = new FakeXHR();
        x.responseType = 'json';
        x.response = { code: '0', data: { total: 0 } };
        const s = t.responseTextOf(x);
        assert.strictEqual(typeof s, 'string');
        assert.strictEqual(JSON.parse(s).code, '0');
    });

    // 3. handler 收到的永远是字符串，不是对象
    check('接口分发统一传字符串', () => {
        let got = null;
        t.apiHandlers['/__kp_test_spy'] = v => { got = v; };
        t.dispatchApi('https://kp.m-team.cc/__kp_test_spy', '{"ok":1}');
        delete t.apiHandlers['/__kp_test_spy'];
        assert.strictEqual(got, '{"ok":1}');
    });

    // 4. 页码写进所有可能的位置
    check('翻页参数覆盖三种结构', () => {
        const a = { pageNumber: 1, searchParams: JSON.stringify({ pageNumber: 1, kw: 'x' }) };
        t.setPageNumber(a, 7);
        assert.strictEqual(a.pageNumber, 7);
        assert.strictEqual(JSON.parse(a.searchParams).pageNumber, 7);

        const b = { searchParams: { pageNumber: 1 } };
        t.setPageNumber(b, 9);
        assert.strictEqual(b.searchParams.pageNumber, 9);
        assert.strictEqual(b.pageNumber, 9);

        const c = { params: { pageNumber: 1 } };
        t.setPageNumber(c, 12);
        assert.strictEqual(c.params.pageNumber, 12);
    });

    // 5. 本地行过滤与接口数据口径一致：单片大容量不算大包
    check('smart 模式滤掉单片大容量', () => {
        const it = { name: '普通单片 4K 原盘', size: 20 * 1073741824, numfiles: 1 };
        assert.strictEqual(t.itemHitsDabao(it), false);
        const row = { textContent: '普通单片 4K 原盘 20.00 GB 1 文件' };
        assert.strictEqual(t.rowHitsDabao(row), false);
        const kw = { name: '某某打包合集', size: 1, numfiles: 1 };
        assert.strictEqual(t.itemHitsDabao(kw), true);
    });

    // 5b. 排除词：标题命中任一排除词就剔除，且优先于关键词
    check('排除词过滤命中即剔除', () => {
        const old = t.CONFIG.dabao.excludeKeywords.slice();
        try {
            t.CONFIG.dabao.excludeKeywords = ['枪版', ' DSLR '];
            const it = { name: '超清打包合集 枪版', size: 9 * 1073741824, numfiles: 20 };
            assert.strictEqual(t.itemHitsDabao(it), false, '接口数据命中排除词没剔除');
            const row = { textContent: '超清全集 枪版 9GB 20 文件' };
            assert.strictEqual(t.rowHitsDabao(row), false, '行缓存判定没剔除');
            const ok = { name: '干净打包合集', size: 9 * 1073741824, numfiles: 20 };
            assert.strictEqual(t.itemHitsDabao(ok), true, '没命中排除词被误杀');
            t.CONFIG.dabao.excludeKeywords = [];
            assert.strictEqual(t.itemHitsDabao(it), true, '排除词清空后应恢复');
        } finally {
            t.CONFIG.dabao.excludeKeywords = old;
        }
    });

    // 6. 空结果不白等 15 秒
    await acheck('空搜索立即放行', async () => {
        const t0 = Date.now();
        await t.processListPage(JSON.stringify({ code: '0', data: { pageSize: 20, total: 0, data: [] } }));
        assert(Date.now() - t0 < 1000, '耗时 ' + (Date.now() - t0) + 'ms');
    });

    // 7. 连续失败自动停 + 页码不推进
    await acheck('采集失败不推进页码且达阈值停机', async () => {
        failFetch = true;
        t.kpApp.searchTemplate = {
            url: SITE_SEARCH,
            body: JSON.stringify({ pageNumber: 1 }),
            headers: {}
        };
        t.kpDabao.halted = false;
        t.kpDabao.consecFails = 0;
        t.kpDabao.scannedUpTo = 0;
        t.kpDabao.busy = false;
        for (let i = 0; i < 3; i++) await t.collectNextServerPage();
        failFetch = false;
        assert.strictEqual(t.kpDabao.scannedUpTo, 0, '失败却推进了页码');
        assert.strictEqual(t.kpDabao.halted, true, '没触发自动停');
        assert(t.kpDabao.consecFails >= 3, '连续失败数没累计');
    });

    // 8. 退出大包页后原生列表恢复，不会白屏
    check('SPA 退出恢复原生列表', () => {
        restoreEls.forEach(e => { e.style.display = 'none'; });
        kpBox.removed = false;
        t.restoreNativeList();
        assert(restoreEls.every(e => e.style.display === ''), '列表还藏着');
        assert.strictEqual(kpBox.removed, true, '大包容器没移除');
    });

    // 9. 翻译结果不把外部文本当 HTML
    check('翻译结果转义', () => {
        const s = t.escHtml('<img src=x onerror=alert(1)>');
        assert(s.indexOf('<img') === -1);
        assert(s.indexOf('&lt;img') !== -1);
    });

    // 10. IV 不再误判普通英文单词
    check('IV 不再误判', () => {
        assert.strictEqual(t.isAdultContent('LIVE GIVE'), false);
        assert.strictEqual(t.isAdultContent('Censored'), true);
    });

    // 11. 脚本自己发的请求不再被当成站点请求处理
    await acheck('内部请求不打回接口处理器', async () => {
        spyHits = 0;
        t.apiHandlers['/__kp_internal_spy'] = () => { spyHits++; };
        await ctx.fetch(SITE_SEARCH + '/__kp_internal_spy', {
            method: 'POST', body: '{}', __kpInternal: true
        });
        delete t.apiHandlers['/__kp_internal_spy'];
        assert.strictEqual(spyHits, 0, '内部请求触发了接口分发');
    });

    // 12. 登录失效不该继续撞
    await acheck('401/403 一次就停且不重试', async () => {
        failFetch = true; failMsg = 'http 403';
        t.kpApp.searchTemplate = { url: SITE_SEARCH, body: JSON.stringify({ pageNumber: 1 }), headers: {} };
        t.kpDabao.halted = false; t.kpDabao.consecFails = 0;
        t.kpDabao.scannedUpTo = 0; t.kpDabao.busy = false; t.kpDabao.authFailed = false;
        const before = fetchCalls.length;
        await t.collectNextServerPage();
        const used = fetchCalls.length - before;
        failFetch = false; failMsg = 'simulated 403';
        assert.strictEqual(t.kpDabao.authFailed, true, '没识别成登录失效');
        assert.strictEqual(t.kpDabao.halted, true, '没立即停');
        assert.strictEqual(used, 1, '403 还重试了，共请求 ' + used + ' 次');
        assert.strictEqual(t.kpDabao.scannedUpTo, 0);
    });

    // 13. 断点续采
    check('断点续采保存 / 恢复 / 清空', () => {
        t.clearKpState();
        t.kpDabao.scannedUpTo = 5;
        t.kpDabao.seedCount = 500;
        t.kpDabao.seen['abc'] = 1;
        t.kpDabao.results = [{ id: 'abc', name: '打包合集', size: 1, numfiles: 20 }];
        t.saveKpState();
        t.kpDabao.scannedUpTo = 0; t.kpDabao.seedCount = 0;
        t.kpDabao.seen = {}; t.kpDabao.results = []; t.kpDabao.resumed = false;
        assert.strictEqual(t.loadKpState(), true, '没恢复到进度');
        assert.strictEqual(t.kpDabao.scannedUpTo, 5);
        assert.strictEqual(t.kpDabao.seedCount, 500);
        assert.strictEqual(t.kpDabao.results.length, 1);
        assert.strictEqual(t.kpDabao.seen['abc'], 1);
        t.clearKpState();
        assert.strictEqual(t.kpDabao.scannedUpTo, 0);
        assert.strictEqual(t.loadKpState(), false, '清空后还读到旧进度');
    });

    // 14. 筛选只翻本地数据
    check('结果筛选不触发采集', () => {
        t.clearKpState();
        t.kpDabao.results = [
            { id: '1', name: '某某打包合集A', size: 1, numfiles: 20 },
            { id: '2', name: '另一个系列全集B', size: 1, numfiles: 20 }
        ];
        t.kpDabao.scannedUpTo = 20;
        t.kpDabao.page = 1;
        t.kpDabao.busy = false;
        t.kpDabao.halted = false;
        t.kpDabao.sortDirty = true;
        t.kpDabao.filter = '系列';
        const before = fetchCalls.length;
        t.renderKpPage();
        t.kpDabao.filter = '';
        assert.strictEqual(fetchCalls.length, before, '筛选触发了网络请求');
        assert(kpBox.innerHTML.indexOf('另一个系列全集B') !== -1, '匹配项没显示');
        assert(kpBox.innerHTML.indexOf('某某打包合集A') === -1, '不匹配项还显示着');
    });

    // 14b. 扫满默认上限仍不够下一页时，必须自动放宽并续采（第3页起的关键路径）
    await acheck('扫满上限自动续采不再手点', async () => {
        t.clearKpState();
        t.kpApp.searchTemplate = { url: SITE_SEARCH, body: JSON.stringify({ pageNumber: 1 }), headers: {} };
        // 造 21 条大包：第2页(每页20)已满，第3页不够；scannedUpTo 已到默认上限20
        t.kpDabao.results = Array.from({ length: 21 }, (_, i) => ({
            id: String(i), name: '打包合集' + i, size: 9 * 1073741824, numfiles: 20
        }));
        t.kpDabao.scannedUpTo = 20;
        t.kpDabao.runtimeCap = 0;
        t.kpDabao.page = 3;
        t.kpDabao.busy = false;
        t.kpDabao.halted = false;
        t.kpDabao.sortDirty = true;
        const callsBefore = fetchCalls.length;
        t.renderKpPage();
        // 自动采集是异步 IIFE，给微任务一次机会跑到 await
        await new Promise(r => setTimeout(r, 10));
        assert(fetchCalls.length > callsBefore, '扫满上限后没自动发续采请求');
        assert(t.kpDabao.runtimeCap > 20, '上限没自动放宽');
        t.kpDabao.busy = false;
    });

    // 14c. 限免：默认开启，规则接口触发后记录状态且取最早截止时间
    check('限免规则识别并默认开启', () => {
        assert.strictEqual(t.CONFIG.freeRemind.enabled, true, '限免提醒默认没开');
        const end = Date.now() + 2 * 3600000;
        t.apiHandlers['/api/system/promotion/rules'](JSON.stringify({
            data: [
                { promotionEndTime: end, title: 'a' },
                { promotionEndTime: end + 3600000, title: 'b' }
            ]
        }));
        assert(t.kpApp.freeStatus && t.kpApp.freeStatus.on, '限免状态没置为进行中');
        assert.strictEqual(t.kpApp.freeStatus.endTs, end, '没取最早截止时间');
        assert.strictEqual(t.kpApp.freeStatus.fromRules, true, '没标记来自规则接口');
    });

    // 14d. 点下一页一路自动采到够，不再冒出"继续采集 +20 页"手点按钮
    check('不再需要手点继续采集', () => {
        t.clearKpState();
        t.kpDabao.results = Array.from({ length: 41 }, (_, i) => ({
            id: String(i), name: '打包合集' + i, size: 9 * 1073741824, numfiles: 20
        }));
        t.kpDabao.scannedUpTo = 20;
        t.kpDabao.runtimeCap = 20;
        t.kpDabao.page = 3;
        t.kpDabao.busy = false;
        t.kpDabao.halted = false;
        t.renderKpPage(undefined, true);   // noAuto：只看渲染出的按钮，不触发采集
        assert(kpBox.innerHTML.indexOf('继续采集 +20') === -1, '还显示手点续采按钮');
        assert(kpBox.innerHTML.indexOf('下一页') !== -1, '下一页按钮没了');
    });

    // 14e. 站点到头（连续空页）要停下并提示，而不是一路采到硬上限
    await acheck('连续空页判定采到站点末尾', async () => {
        t.clearKpState();
        t.kpApp.searchTemplate = { url: SITE_SEARCH, body: JSON.stringify({ pageNumber: 1 }), headers: {} };
        t.kpDabao.halted = false; t.kpDabao.exhausted = false; t.kpDabao.emptyPages = 0;
        for (let i = 0; i < 3; i++) await t.collectNextServerPage();
        assert.strictEqual(t.kpDabao.emptyPages, 3, '空页计数没累计');
        assert.strictEqual(t.kpDabao.exhausted, true, '没判定到站点末尾');
        assert.strictEqual(t.kpDabao.halted, true, '到末尾后没停');
        t.renderKpPage(undefined, true);
        assert(kpBox.innerHTML.indexOf('已采到站点末尾') !== -1, '没显示到末尾提示');
        assert(kpBox.innerHTML.indexOf('继续采集（已重新登录）') === -1, '到末尾还提示重新登录');
    });

    // 14f. 单字搜索：放宽前端 minlength（后端是否接受由站点决定）
    check('放宽搜索框最小字数', () => {
        const input = mkEl('input');
        input.type = 'text';
        input.setAttribute('placeholder', '搜索种子');
        input.setAttribute('minlength', '2');
        const origQSA = ctx.document.querySelectorAll;
        ctx.document.querySelectorAll = (sel) => sel.indexOf('minlength') !== -1 ? [input] : origQSA(sel);
        try {
            t.CONFIG.relaxSearchMin = true;
            t.relaxSearchMinLength();
            assert.strictEqual(input.getAttribute('minlength'), null, 'minlength 没移除');
            // 关掉后不再处理新的输入框
            const input2 = mkEl('input');
            input2.type = 'text';
            input2.setAttribute('placeholder', '搜索');
            input2.setAttribute('minlength', '3');
            ctx.document.querySelectorAll = () => [input2];
            t.CONFIG.relaxSearchMin = false;
            t.relaxSearchMinLength();
            assert.strictEqual(input2.getAttribute('minlength'), '3', '关掉后还动输入框');
            t.CONFIG.relaxSearchMin = true;
        } finally {
            ctx.document.querySelectorAll = origQSA;
        }
    });

    // 15. 结果行转义
    check('结果行标题 / 链接 / 图片地址都转义', () => {
        const h = t.kpRowHtml({
            id: '1" onmouseover="x', name: '<b>标题</b>',
            imageList: ['http://x/a" onerror="y'], size: 1, numfiles: 20
        });
        assert(h.indexOf('&lt;b&gt;标题&lt;/b&gt;') !== -1, '标题没转义');
        assert(h.indexOf('&quot;') !== -1, '引号没转义');
        assert(h.indexOf('src="http://x/a" onerror') === -1, '图片地址没转义');
    });

    // 16. 设置面板：字段齐全 + 入口已迁到左下角 KP-READY 角标、不再有右上角独立按钮
    check('设置面板字段齐全且入口迁到左下角', () => {
        const html = t.kpBuildHtml();
        t.KP_FIELDS.forEach(f => {
            assert(html.indexOf('data-kp-field="' + f.k + '"') !== -1, f.k + ' 缺字段');
        });
        assert(src.indexOf('#kp-settings-panel{position:fixed;bottom:46px;left:12px') !== -1,
            '设置面板没挪到左下角（KP-READY 角标旁）');
        assert(src.indexOf('#kp-settings-btn') === -1,
            '右上角独立设置按钮还没移除');
    });

    // 17. 设置面板：保存能改配置并写进存档
    check('设置面板保存能改配置并写入存档', () => {
        const fieldEls = {}, msgEl = { textContent: '' };
        t.KP_FIELDS.forEach(f => { fieldEls[f.k] = { value: '', checked: false }; });
        const panel = {
            style: { display: 'block' },
            querySelector(sel) {
                const m = /^\[data-kp-field="(.+)"\]$/.exec(sel);
                if (m) return fieldEls[m[1]] || null;
                if (sel === '[data-kp-msg]') return msgEl;
                return null;
            }
        };
        t.kpFill(panel);
        fieldEls['dabao.kpPageSize'].value = '37';
        fieldEls['dabao.keywords'].value = '合集, 全集';
        fieldEls['dabao.excludeKeywords'].value = '枪版, 测试';
        fieldEls['diag'].checked = false;
        t.kpSave(panel);
        assert.strictEqual(t.CONFIG.dabao.kpPageSize, 37, '每页条数没改');
        assert.strictEqual(t.CONFIG.dabao.keywords.join(','), '合集,全集', '关键词没解析');
        assert.strictEqual(t.CONFIG.dabao.excludeKeywords.join(','), '枪版,测试', '排除词没解析');
        // 排除词清空必须保持空，不能被当成关键词回退默认值
        fieldEls['dabao.excludeKeywords'].value = '';
        t.kpSave(panel);
        assert.strictEqual(t.CONFIG.dabao.excludeKeywords.length, 0, '排除词清空却回退了默认值');
        assert.strictEqual(t.CONFIG.diag, false, '自检开关没改');
        const raw = t.kpReadRaw();
        assert(raw && JSON.parse(raw).dabao.kpPageSize === 37, '没写进本地存档');
        ctx.localStorage.removeItem('kp_settings_v1');
    });

    // 18. 存档损坏时能兜底回合法值
    check('存档损坏时配置能兜底回合法值', () => {
        ctx.localStorage.setItem('kp_settings_v1',
            JSON.stringify({ dabao: { keywords: '坏掉了', kpPageSize: 'abc' } }));
        t.applySavedSettings();
        assert(Array.isArray(t.CONFIG.dabao.keywords), '关键词没兜底成数组');
        assert(t.CONFIG.dabao.keywords.length > 0, '关键词兜底成空的了');
        assert(t.CONFIG.dabao.kpPageSize >= 1 && t.CONFIG.dabao.kpPageSize <= 100,
            '数字字段没兜底到合法范围');
        ctx.localStorage.removeItem('kp_settings_v1');
    });

    // 19. Javlibrary 详情页补 Javbus 直链
    check('Javlibrary 详情页生成 M-Team 同款 Javbus搜索按钮', () => {
        const oldHref = loc.href, oldHost = loc.host, oldQS = ctx.document.querySelector;
        const cell = mkEl('td'); cell.innerText = ' ABC-123 ';
        const target = mkEl('div');
        target.classList = { _s: {}, contains(k) { return !!this._s[k]; }, add(k) { this._s[k] = 1; } };
        target.querySelectorAll = (sel) => sel === 'td' ? [mkEl('td'), cell] : [];
        let captured = null;
        target.insertBefore = (c) => { captured = c; return c; };
        ctx.document.querySelector = (sel) => sel === '#video_id' ? target : null;
        loc.href = 'https://www.javlibrary.com/cn/?v=javliabc123';
        loc.host = 'www.javlibrary.com';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelector = oldQS;
            loc.href = oldHref;
            loc.host = oldHost;
            t.setBrowseList(true);
        }
        assert(captured, '没插入链接容器');
        const hrefs = captured.children.map(c => c.href || '');
        assert(hrefs.indexOf('https://www.javbus.com/ABC-123') !== -1,
            'Javbus 链接不对：' + JSON.stringify(hrefs));
        assert(hrefs.some(h => h.indexOf('jable.tv/videos/ABC-123') !== -1), 'Jable 链接丢了');
        assert(hrefs.some(h => h.indexOf('m-team.cc/browse/adult?keyword=ABC-123') !== -1),
            'PT搜索链接丢了');
        assert(captured.children.some(c => c.textContent === 'Javbus搜索'),
            '按钮没叫 Javbus搜索（应与 M-Team 同名）');
        assert(captured.children.some(c => c.textContent === ' ['),
            '详情页没用 M-Team 同款方括号分组');
    });

    // 20. Javlibrary 列表页也补 Javbus 直链
    check('Javlibrary 列表页生成 Javbus搜索按钮', () => {
        const oldHref = loc.href, oldHost = loc.host, oldQSA = ctx.document.querySelectorAll;
        const idEl = mkEl('span'); idEl.innerText = 'ABC-123';
        const toolbar = mkEl('div');
        toolbar.classList = { _s: {}, contains(k) { return !!this._s[k]; }, add(k) { this._s[k] = 1; } };
        const row = mkEl('div');
        row.querySelector = (sel) => sel === '.id' ? idEl : (sel === '.toolbar' ? toolbar : null);
        ctx.document.querySelectorAll = (sel) => sel === '.video' ? [row] : [];
        loc.href = 'https://www.javlibrary.com/cn/vl_searchbyid.php?keyword=ABC-123';
        loc.host = 'www.javlibrary.com';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelectorAll = oldQSA;
            loc.href = oldHref;
            loc.host = oldHost;
            t.setBrowseList(true);
        }
        assert(toolbar.children.length > 0, '没往工具栏插链接容器');
        const hrefs = toolbar.children[0].children.map(c => c.href || '');
        assert(hrefs.indexOf('https://www.javbus.com/ABC-123') !== -1,
            '列表页 Javbus 链接不对：' + JSON.stringify(hrefs));
        assert(hrefs.some(h => h.indexOf('jable.tv/videos/ABC-123') !== -1), '列表页 Jable 链接丢了');
        assert(toolbar.children[0].children.some(c => String(c.textContent || '').indexOf('Javbus搜索') !== -1),
            '列表页按钮没叫 Javbus搜索');
    });

    // 21. 裸域名 javlibrary.com（不带 www）详情页也要能生成按钮——这正是用户看不到按钮的根因
    check('Javlibrary 裸域名详情页也生成 Javbus搜索按钮', () => {
        const oldHref = loc.href, oldHost = loc.host, oldQS = ctx.document.querySelector;
        const cell = mkEl('td'); cell.innerText = ' ABC-123 ';
        const target = mkEl('div');
        target.classList = { _s: {}, contains(k) { return !!this._s[k]; }, add(k) { this._s[k] = 1; } };
        target.querySelectorAll = (sel) => sel === 'td' ? [mkEl('td'), cell] : [];
        let captured = null;
        target.insertBefore = (c) => { captured = c; return c; };
        ctx.document.querySelector = (sel) => sel === '#video_id' ? target : null;
        loc.href = 'https://javlibrary.com/cn/?v=javliabc123';
        loc.host = 'javlibrary.com';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelector = oldQS;
            loc.href = oldHref;
            loc.host = oldHost;
            t.setBrowseList(true);
        }
        assert(captured, '裸域名详情页没插入链接容器');
        const hrefs = captured.children.map(c => c.href || '');
        assert(hrefs.indexOf('https://www.javbus.com/ABC-123') !== -1,
            '裸域名 Javbus 链接不对：' + JSON.stringify(hrefs));
        assert(captured.children.some(c => c.textContent === 'Javbus搜索'),
            '裸域名按钮没叫 Javbus搜索');
    });

    // 22. 裸域名 javlibrary.com 列表页也要能生成按钮（且没有 .toolbar 时挂到 .video 上）
    check('Javlibrary 裸域名列表页也生成 Javbus搜索按钮', () => {
        const oldHref = loc.href, oldHost = loc.host, oldQSA = ctx.document.querySelectorAll;
        const idEl = mkEl('span'); idEl.innerText = 'ABC-123';
        const row = mkEl('div');
        // 故意不提供 .toolbar，验证降级逻辑
        row.querySelector = (sel) => sel === '.id' ? idEl : null;
        ctx.document.querySelectorAll = (sel) => sel === '.video' ? [row] : [];
        loc.href = 'https://javlibrary.com/cn/vl_searchbyid.php?keyword=ABC-123';
        loc.host = 'javlibrary.com';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelectorAll = oldQSA;
            loc.href = oldHref;
            loc.host = oldHost;
            t.setBrowseList(true);
        }
        assert(row.children.length > 0, '裸域名列表页没往 .video 挂链接容器');
        const hrefs = row.children[0].children.map(c => c.href || '');
        assert(hrefs.indexOf('https://www.javbus.com/ABC-123') !== -1,
            '裸域名列表页 Javbus 链接不对：' + JSON.stringify(hrefs));
        assert(row.children[0].children.some(c => String(c.textContent || '').indexOf('Javbus搜索') !== -1),
            '裸域名列表页按钮没叫 Javbus搜索');
    });

    // 23. 真实详情页 URL 是 /cn/<id>.html（不带 /?v=），必须也能生成按钮——这是用户看不到按钮的真正根因
    check('Javlibrary 真实 /cn/<id>.html 详情页也生成 Javbus搜索按钮', () => {
        const oldHref = loc.href, oldHost = loc.host, oldQS = ctx.document.querySelector;
        const cell = mkEl('td'); cell.innerText = ' PRIN-061 ';
        const target = mkEl('div');
        target.classList = { _s: {}, contains(k) { return !!this._s[k]; }, add(k) { this._s[k] = 1; } };
        target.querySelectorAll = (sel) => sel === 'td' ? [mkEl('td'), cell] : [];
        let captured = null;
        target.insertBefore = (c) => { captured = c; return c; };
        ctx.document.querySelector = (sel) => sel === '#video_id' ? target : null;
        loc.href = 'https://www.javlibrary.com/cn/javmefjgre.html';
        loc.host = 'www.javlibrary.com';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelector = oldQS;
            loc.href = oldHref;
            loc.host = oldHost;
            t.setBrowseList(true);
        }
        assert(captured, '真实详情页 URL 没插入链接容器');
        const hrefs = captured.children.map(c => c.href || '');
        assert(hrefs.indexOf('https://www.javbus.com/PRIN-061') !== -1,
            '真实详情页 Javbus 链接不对：' + JSON.stringify(hrefs));
        assert(captured.children.some(c => c.textContent === 'Javbus搜索'),
            '真实详情页按钮没叫 Javbus搜索');
    });

    // 24. JavBus 详情页生成反向链接栏（含 Javlibrary搜索）
    check('JavBus 详情页生成反向链接栏（含 Javlibrary搜索）', () => {
        const oldHref = loc.href, oldHost = loc.host, oldPath = loc.pathname, oldQS = ctx.document.querySelector;
        const head = mkEl('h1');
        const parent = mkEl('div');
        let captured = null;
        parent.insertBefore = (c) => { captured = c; return c; };
        head.parentNode = parent;
        ctx.document.querySelector = (sel) => {
            if (sel === '[data-kp-xsite-bar]') return null;
            if (sel === 'h1, h2, h3') return head;
            return null;
        };
        loc.href = 'https://www.javbus.com/ABCD-123';
        loc.host = 'www.javbus.com';
        loc.pathname = '/ABCD-123';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelector = oldQS;
            loc.href = oldHref; loc.host = oldHost; loc.pathname = oldPath; t.setBrowseList(true);
        }
        assert(captured, 'JavBus 详情页没注入链接栏');
        const hrefs = captured.children.map(c => c.href || '');
        assert(hrefs.indexOf('https://www.javlibrary.com/cn/vl_searchbyid.php?keyword=ABCD-123') !== -1,
            'JavBus 详情页 Javlibrary搜索 链接不对：' + JSON.stringify(hrefs));
        assert(captured.children.some(c => String(c.textContent || '').indexOf('Javlibrary搜索') !== -1),
            'JavBus 详情页按钮没叫 Javlibrary搜索');
    });

    // 25. JavBus 列表页（首页/分类/搜索）给每张影片卡加 Javlibrary 链接，且幂等
    check('JavBus 列表页给影片卡加 Javlibrary 链接', () => {
        const oldHref = loc.href, oldHost = loc.host, oldPath = loc.pathname, oldQSA = ctx.document.querySelectorAll;
        const mkItem = (code) => {
            const a = mkEl('a');
            a.getAttribute = () => 'https://www.javbus.com/' + code;
            const item = mkEl('div');
            item.querySelector = () => null;
            a.parentNode = item;
            return a;
        };
        const items = [mkItem('ABCD-123'), mkItem('HZGB-078')];
        ctx.document.querySelectorAll = (sel) => sel === 'a.movie-box' ? items : [];
        loc.href = 'https://www.javbus.com/genre/2x';
        loc.host = 'www.javbus.com';
        loc.pathname = '/genre/2x';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelectorAll = oldQSA;
            loc.href = oldHref; loc.host = oldHost; loc.pathname = oldPath; t.setBrowseList(true);
        }
        items.forEach((a, i) => {
            const code = ['ABCD-123', 'HZGB-078'][i];
            assert(a.parentNode.children.length > 0, '影片卡没挂链接容器（' + code + '）');
            const hrefs = a.parentNode.children[0].children.map(c => c.href || '');
            assert(hrefs.indexOf('https://www.javlibrary.com/cn/vl_searchbyid.php?keyword=' + code) !== -1,
                'JavBus 列表页 Javlibrary 链接不对（' + code + '）：' + JSON.stringify(hrefs));
        });
        // 幂等：已 modified 不重复注入
        ctx.document.querySelectorAll = (sel) => sel === 'a.movie-box' ? items : [];
        loc.href = 'https://www.javbus.com/genre/2x'; loc.host = 'www.javbus.com'; loc.pathname = '/genre/2x';
        t.setBrowseList(false);
        try { t.addCrossSiteLinks(); }
        finally {
            ctx.document.querySelectorAll = oldQSA;
            loc.href = oldHref; loc.host = oldHost; loc.pathname = oldPath; t.setBrowseList(true);
        }
        assert(items[0].parentNode.children.length === 1, 'JavBus 列表页重复注入了多个 bar');
    });

    // 26. 一次性欢迎弹窗：看过就不再弹（跨站点共享，存 localStorage）
    check('欢迎弹窗只弹一次', () => {
        // 初始未标记
        assert(t.kpWelcomeShown() === false, '初始应判定为未弹过');
        // 标记后判定翻转
        t.kpMarkWelcome();
        assert(ctx.localStorage.getItem('kp_welcome_shown') === '1', '标记没写进 localStorage');
        assert(t.kpWelcomeShown() === true, '标记后应判定为已弹过');
        // 已标记时再调用不应创建新节点（首屏加载期已弹过一次）
        const before = ctx.document.body.children.length;
        t.showWelcomeOnce();
        assert(ctx.document.body.children.length === before, '已标记后不应再弹窗');
    });

    // 27. JavBus 种子解析：按 <tr> 行去重，体积/日期取自同 row 的 <td>
    check('JavBus 种子 HTML 解析正确去重', () => {
        const sample = '<table><tr>' +
            '<td>FNEW-006</td>' +
            '<td><a href="magnet:?xt=urn:btih:2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C&amp;dn=FNEW-006" title="x">FNEW-006</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C&amp;dn=FNEW-006" title="x">1.66GB</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C&amp;dn=FNEW-006" title="x">2026-02-25</a></td>' +
            '</tr>' +
            // 第二个不同种子
            '<tr>' +
            '<td>ABC-123</td>' +
            '<td><a href="magnet:?xt=urn:btih:AAAA&dn=ABC-123">ABC-123</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:AAAA&dn=ABC-123">900MB</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:AAAA&dn=ABC-123">2025-11-01</a></td>' +
            '</tr>' +
            // 同一 magnet 在同一 row 重复出现（番号/体积/日期三格都包同一个链接）应只算一个
            '<tr>' +
            '<td>ABC-123</td>' +
            '<td><a href="magnet:?xt=urn:btih:2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C&amp;dn=FNEW-006">FNEW-006</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C&amp;dn=FNEW-006">1.66GB</a></td>' +
            '<td><a href="magnet:?xt=urn:btih:2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C&amp;dn=FNEW-006">2026-02-25</a></td>' +
            '</tr></table>';
        const mags = t.parseJavbusMagnets(sample);
        assert(mags.length === 2, '应解析去重为 2 个，实际 ' + mags.length);
        const fnew = mags.find(m => m.magnet.indexOf('2B8523BB215A5C2B07FB2F21FBD43E2113BDF45C') !== -1);
        assert(fnew, 'FNEW-006 种子丢失');
        assert(fnew.magnet.indexOf('&dn=FNEW-006') !== -1, 'magnet 的 &amp; 未还原成 &');
        assert(fnew.size === '1.66GB', '体积解析错: ' + fnew.size);
        assert(fnew.date === '2026-02-25', '日期解析错: ' + fnew.date);
        const abc = mags.find(m => m.magnet.indexOf('AAAA') !== -1);
        assert(abc && abc.size === '900MB' && abc.date === '2025-11-01', 'ABC-123 解析错');
    });

    const fail = results.filter(r => r[0] === 'FAIL');
    results.forEach(r => console.log(r[0] + '  ' + r[1] + (r[2] ? '  -> ' + r[2] : '')));
    console.log('\n合计 ' + results.length + ' 项，通过 ' + (results.length - fail.length) + '，失败 ' + fail.length);
    process.exit(fail.length ? 1 : 0);
})();
