// ==UserScript==
// @name        馒头站外搜索器 - JAVBUS
// @version     0.18.0
// @author      514475844
// @license     GPL-3.0-or-later
// @description 馒头只是个瀑布流。性能优化：离屏行不渲染、离屏大图不发请求、悬停预览延时+缓存；微软翻译（异常回退Google）；大包=成人二级菜单+独立页（增量采集、串行限速+熔断+断点续采+结果筛选/复制）；右上角半透明设置按钮，所有开关可视化修改并存本地；Javlibrary / JavBus 双向互联按钮（显眼胶囊样式、全站可见）；全站右上角设置按钮与自检角标；限免提醒预留。
// @include     *://jable.tv/*
// @include     *://www.javbus.com/*
// @include     *://javbus.com/*
// @include     *://www.javlibrary.com/*
// @include     *://javlibrary.com/*
// @include     *://kp.m-team.cc/*
// @include     *://ob.m-team.cc/*
// @include     *://missav.ai/*
// @include     *://missav.com/*
// @connect     translate.google.com
// @connect     fourhoi.com
// @connect     edge.microsoft.com
// @connect     api.cognitive.microsofttranslator.com
// @connect     www.javbus.com
// @connect     javbus.com
// @grant       GM_addStyle
// @grant       GM_xmlhttpRequest
// @grant       GM_setValue
// @grant       GM_getValue
// @grant       GM_deleteValue
// @grant       unsafeWindow
// @namespace mteam-searcher- JAVBUS
// @noframes
// 说明：故意去掉 @downloadURL / @updateURL。原来指向 sleazyfork 官方 387206，
// 油猴自动更新会把本地定制版整份覆盖回官方原版，导致所有自加功能一次性消失。
// 本版由桌面 TXT 手工维护，不要开启自动更新；@name/@namespace 保持原样，覆盖粘贴即可。
// ==/UserScript==
/*
 * Copyright (C) 2026 514475844
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details:
 * <https://www.gnu.org/licenses/gpl-3.0.html>
 */

(function() {
    'use strict';

    // 最早探针：只要脚本被注入就显示 KP-BOOT；跑完整段会在末尾改成 KP-READY。
    // 不依赖后面任何变量，用来一次分清「没注入」还是「中途抛错」。
    (function bootBadge() {
        try {
            var b = document.createElement('a');
            b.id = 'kp-boot-badge';
            b.setAttribute('href', '#');
            b.textContent = 'KP-BOOT 0.18.0 ▸设置';
            b.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;' +
                'padding:3px 7px;border-radius:5px;background:#003;color:#0ff;font:11px monospace;text-decoration:none;';
            (document.documentElement || document.body).appendChild(b);
        } catch (e) {}
    })();

    // ============================================================
    // 0. CONFIG 开关组（不想要哪项优化，把对应项改 false / 换值即可恢复）
    // ============================================================
    var CONFIG = {
        thumbMaxHeight: 600,       // 列表缩略图最大高度(px)
        lazyLoad: true,            // 屏外缩略图不发请求，滚到附近才加载（治卡顿核心1）
        lazyMargin: 800,           // 距视口多少px时提前加载
        skipOffscreenRender: true, // 屏外表格行跳过布局/绘制（治卡顿核心2）
        rowIntrinsicHeight: 700,   // 离屏行的预估高度(px)，滚动条跳动的折中值
        videoPreview: true,        // 悬停预览视频总开关
        hoverDelay: 400,           // 悬停多少ms后才开始探测（鼠标快速划过=零请求）
        probeRange: true,          // 用 Range 首字节探测预览是否存在（false 回退旧版整段GET）
        observerDebounce: 400,     // 跨站链接检查的防抖间隔(ms)
        transEngine: 'ms',         // 翻译引擎：'ms'=微软（默认），'gd'=谷歌旧通道
        relaxSearchMin: true,      // 放宽站内搜索框的最小字数限制，允许单字搜索（仅前端，后端若仍拒绝则无效）
        diag: true,                // 真机自检角标（右下角），确认脚本是否真的在页面里跑；验完可改 false

        // ---- v0.16 新功能配置 ----
        dabao: {
            enabled: true,
            mode: 'smart',          // 'smart'=关键词命中 或 (体积达标 且 文件数够多)；'any'=大小或关键词任一；'both'=关键词且大小
            keywords: ['打包', '合集', '全套', '全系列', '大礼包', '大包', '连集', '完结', '全集', '系列', '作品集'],
            excludeKeywords: [],   // 排除关键词：标题命中任一词就一律剔除（留空=不排除）
            minSizeGB: 8,           // 体积阈值(GB)
            minNumFiles: 10,        // smart模式：文件数≥该值才算"打包"，滤掉单片大容量(4K原盘等)
            showOrigCatTab: true,   // 站点分类数据里若还藏着"大包"，额外挂一个"大包·原分类"入口
            mountUnderAdult: false, // v3.0：顶部克隆按钮方案下线（改走二级菜单注入）
            popupMenu: true,        // v3.0：把"大包"注入"成人"下拉（与 動畫/遊戲/漫畫 同款二级条目），点击进入 ?kp=dabao 独立页面
            preferNative: false,    // 显式声明：不再尝试驱动站点原生分类控件（以前漏配，等于永远关闭）
            pageMenu: [],           // 显式声明：顶部克隆方案的下拉子菜单为空，避免读到 undefined
            kpPageSize: 20,        // v4.2：每页固定显示的大包条数（想每页50就改成50）
            scanPages: 20,         // v4.3：服务器页总上限（防风控从40降到20；每页100条种子）
            pageDelay: 2500,       // 批量扫描：每批之间等待(ms)，现已真正生效
            kpDelay: 700,          // 独立页增量采集：每页之间等待(ms)，比批量扫描短，避免点一下干等
            pageJitter: 1200,      // 随机抖动上限(ms)，避免固定节奏
            maxConcurrent: 2,      // 批量扫描每批最多并发几个请求（不再一次打满20页）
            failThreshold: 3,      // 连续失败多少次后自动停采
            pageUrl: ''            // 若发现"大包"原生cat ID，填这里可直跳官方页
        },
        freeRemind: {
            enabled: true,          // 站点已开全站限免，默认开启提醒；不想用可在设置里关
            siteWideRatio: 0.6,     // 本页限免种子占比达到该值即判定"全站限免中"
            notifyNearExpireMin: 60 // 剩余时间不足该分钟数时发桌面通知（0=不通知）
        }
    };

    // ============================================================
    // 1. 站点配置
    // ============================================================
    var SITES = {
        jable: 'https://jable.tv',
        javlib: 'https://www.javlibrary.com',
        mteam: 'https://kp.m-team.cc',
        missav: 'https://missav.ai',
        javbus: 'https://www.javbus.com'
    };

    var CURRENT_HOST = window.location.host;
    var IS_MT = /m-team\.cc$/.test(CURRENT_HOST);
    var PATH_NAME = window.location.pathname;
    var IS_DETAIL = /\/detail\//.test(PATH_NAME);
    // 站点列表页可能挂在根路径，别只认 /browse/
    // 真机核对：首页是 /index，綜合页是 /browse（无尾斜杠），旧判断两者都会漏
    var IS_BROWSE_LIST = IS_MT && !IS_DETAIL && (
        PATH_NAME === '/' || PATH_NAME === '/index' ||
        /\/browse(\/|$)/.test(PATH_NAME) || /\/showcase/.test(PATH_NAME)
    );

    // ============================================================
    // 2. 样式注入（统一 CSS，取代旧的逐行内联样式写法）
    // ============================================================
    // 安全注入：GM_addStyle 在某些管理器/沙箱里不可用或会抛错，
    // 原来裸调会直接中断整个 IIFE（只剩 KP-BOOT，后面全废）。这里回退到原生 <style>
    function kpStyle(css) {
        try {
            if (typeof GM_addStyle === 'function') { GM_addStyle(css); return true; }
        } catch (e) {}
        try {
            var st = document.createElement('style');
            st.setAttribute('data-kp-style', '1');
            st.textContent = css;
            (document.head || document.documentElement || document.body).appendChild(st);
            return true;
        } catch (e) { return false; }
    }

    (function initStyles() {
        kpStyle(`
            .ant-spin-container .torrent-list__thumbnail {
                height: auto !important;
                max-height: ${CONFIG.thumbMaxHeight}px !important;
                width: 100% !important;
                max-width: ${CONFIG.thumbMaxHeight}px !important;
                object-fit: contain !important;
                display: block !important;
            }
            .ant-spin-container .ant-image {
                width: 100% !important;
                height: auto !important;
                display: block !important;
                max-width: ${CONFIG.thumbMaxHeight}px !important;
            }
            .ant-spin-container .ant-image-img {
                max-height: ${CONFIG.thumbMaxHeight}px !important;
                max-width: ${CONFIG.thumbMaxHeight}px !important;
                object-fit: contain !important;
            }
            img[data-kp-defer] {
                min-height: 320px;
                background: rgba(128, 128, 128, 0.12);
            }
            /* v0.16 chips */
            .kp-chip {
                cursor: pointer;
                padding: 6px 12px;
                border-radius: 6px;
                user-select: none;
                white-space: nowrap;
            }
            .kp-chip-on {
                color: #00f3ff !important;
                background: rgba(0, 243, 255, 0.12);
            }
            .kp-chip-blink { animation: kpblink 1s step-end infinite; }
            @keyframes kpblink { 50% { opacity: 0.35; } }
            /* 大包采集进度：转圈 + 进度条，让用户看清在动、还差多少 */
            .kp-collect-box{display:flex;align-items:center;gap:10px;padding:12px 14px;margin:6px 0;
                border:1px solid rgba(0,243,255,.25);border-radius:8px;background:rgba(0,243,255,.05);color:#8a8a8a;}
            .kp-spin{width:16px;height:16px;flex:0 0 16px;border:2px solid rgba(0,243,255,.25);
                border-top-color:#00f3ff;border-radius:50%;animation:kpspin .8s linear infinite;}
            @keyframes kpspin{to{transform:rotate(360deg)}}
            .kp-progress{flex:1;min-width:80px;height:6px;border-radius:3px;background:rgba(128,128,128,.2);overflow:hidden;}
            .kp-progress i{display:block;height:100%;background:linear-gradient(90deg,#00f3ff,#4f8cff);transition:width .3s;}
            .kp-collect-done{color:#3ddc97;}
        `);
        if (IS_BROWSE_LIST && CONFIG.skipOffscreenRender) {
            kpStyle(`
                .ant-spin-container table tbody tr {
                    content-visibility: auto;
                    contain-intrinsic-size: 0 ${CONFIG.rowIntrinsicHeight}px;
                }
            `);
        }
    })();

    // ============================================================
    // 3. 工具函数
    // ============================================================
    function wait(ms) {
        return new Promise(function(resolve) { setTimeout(resolve, ms); });
    }

    // 带随机抖动的等待：固定间隔太规整，反而像脚本
    function jitterWait(base, jitter) {
        var ms = Math.max(0, (base || 0) + Math.floor(Math.random() * (jitter || 0)));
        return wait(ms);
    }

    async function waitUntil(cond, timeoutMs) {
        var start = Date.now();
        while (Date.now() - start < (timeoutMs || 15000)) {
            if (cond()) return true;
            await wait(250);
        }
        return false;
    }

    function pad2(n) { return (n < 10 ? '0' : '') + n; }

    function extractCode(title) {
        if (!title) return null;
        var patterns = [
            /^([A-Z]{2,5}-\d{2,5})(?:-[A-Za-z])?(?:\s|$)/i,
            /(259LUXU-\d{3,4})/i,
            /(\d{3}[A-Z]{3,4}-\d{3,4})/i,
            /(\d{5,6}[-_]\d{2,3})/,
            /\b([A-Z]{2,6}-\d{2,5})\b/i,
            /\b([A-Z]{2,6}-\d{2,5}[A-Z]{1,2})\b/i,
        /(FC2-PPV-\d{6,8})/i,
        /(FC2-\d{6,8})/i,
        /([A-Z]{2,6}-\d{2,5})(?=\s|$)/i,
        ];
        for (var i = 0; i < patterns.length; i++) {
            var match = patterns[i].exec(title);
            if (match) {
                return match[1].replace('_', '-').toUpperCase();
            }
        }
        return null;
    }

    function isAdultContent(text) {
        if (!text) return false;
        var keywords = ['Censored', 'Uncensored', '写真', 'Image', 'イメージ'];
        for (var i = 0; i < keywords.length; i++) {
            if (text.indexOf(keywords[i]) !== -1) {
                return true;
            }
        }
        // IV 太短，LIVE/GIVE 之类也会命中旧版的 indexOf('IV')
        return /\bIV\b/i.test(text);
    }

    function pageLooksAdult() {
        var h2 = document.querySelector('h2');
        var sample = (h2 ? h2.textContent : '') + ' ' +
            (document.body ? document.body.innerText.slice(0, 6000) : '');
        return isAdultContent(sample);
    }

    // ============================================================
    // 4. 缩略图延迟加载（屏外大图不发请求，进入附近视口才加载）
    // ============================================================
    var thumbIO = null;
    function ensureThumbIO() {
        if (thumbIO || !CONFIG.lazyLoad) return;
        thumbIO = new IntersectionObserver(function(entries) {
            entries.forEach(function(en) {
                if (!en.isIntersecting) return;
                var img = en.target;
                var deferred = img.getAttribute('data-kp-defer');
                if (deferred) {
                    img.removeAttribute('data-kp-defer');
                    img.src = deferred;
                }
                thumbIO.unobserve(img);
            });
        }, { rootMargin: CONFIG.lazyMargin + 'px 0px' });
    }

    // 放宽站内搜索框最小字数：不少 PT 站只是前端 minlength 拦单字，后端其实接受。
    // 只改 DOM 属性，不动请求体；后端若仍拒绝，脚本无能为力（服务端规则）。
    function relaxSearchMinLength() {
        if (!CONFIG.relaxSearchMin) return;
        try {
            var inputs = document.querySelectorAll(
                'input[type=text][minlength], input[type=search][minlength], ' +
                'input[placeholder*="搜索"], input[placeholder*="关键字"], input[placeholder*="关键词"]');
            for (var i = 0; i < inputs.length; i++) {
                var el = inputs[i];
                // 只碰搜索相关输入框，别影响登录/密码/其他表单
                var ph = String(el.getAttribute('placeholder') || '');
                var isSearch = el.type === 'search' || el.hasAttribute('minlength') ||
                    /搜索|关键字|关键词|search|keyword/i.test(ph);
                if (!isSearch) continue;
                if (el.hasAttribute('minlength')) { el.__kpMinLen = el.getAttribute('minlength'); el.removeAttribute('minlength'); }
                if (el.maxLength > 0 && el.maxLength < 2) el.maxLength = 100;
                el.setAttribute('data-kp-relax-search', '1');
            }
        } catch (e) {}
    }

    function guardThumbs() {
        if (!CONFIG.lazyLoad) return;
        ensureThumbIO();
        var imgs = document.querySelectorAll('img.torrent-list__thumbnail');
        for (var i = 0; i < imgs.length; i++) {
            var img = imgs[i];
            if (img.__kpLazy) continue;
            img.__kpLazy = true;
            img.setAttribute('loading', 'lazy');
            img.setAttribute('decoding', 'async');
            if (i < 8) continue;
            var src = img.getAttribute('src');
            if (!src) continue;
            var rect = img.getBoundingClientRect();
            if (rect.top > window.innerHeight * 1.5) {
                img.setAttribute('data-kp-defer', src);
                img.removeAttribute('src');
            }
            thumbIO.observe(img);
        }
    }

    // ============================================================
    // 5. 翻译功能（默认微软引擎，失败自动回退 Google 旧通道）
    // ============================================================
    function httpRequest(opts) {
        return new Promise(function(resolve, reject) {
            GM_xmlhttpRequest({
                method: opts.method,
                url: opts.url,
                headers: opts.headers || {},
                body: opts.body || null,
                timeout: opts.timeout || 15000,
                onload: resolve,
                onerror: function() { reject(new Error('network')); },
                ontimeout: function() { reject(new Error('timeout')); }
            });
        });
    }

    async function googleTranslate(clean) {
        var res = await httpRequest({
            method: 'GET',
            url: 'https://translate.google.com/translate_a/single' +
                '?client=gtx&dt=t&dt=bd&dj=1&source=input&hl=zh-CN&sl=auto&tl=zh-CN&q=' +
                encodeURIComponent(clean),
            headers: { cookie: '' }
        });
        var data = JSON.parse(res.responseText);
        var result = '';
        for (var i = 0; i < data.sentences.length; i++) {
            result += data.sentences[i].trans;
        }
        return result;
    }

    var MS_AUTH_URL = 'https://edge.microsoft.com/translate/auth';
    var MS_API_BASE = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hans';
    var msToken = { jwt: null, expireAt: 0 };
    var msTokenPromise = null;

    function getMsToken(force) {
        var now = Date.now();
        if (!force && msToken.jwt && now < msToken.expireAt - 60000) {
            return Promise.resolve(msToken.jwt);
        }
        if (!force && msTokenPromise) return msTokenPromise;
        msTokenPromise = httpRequest({
            method: 'GET', url: MS_AUTH_URL, headers: { cookie: '' }
        }).then(function(res) {
            if (res.status !== 200 || !res.responseText.trim()) {
                throw new Error('ms auth failed: ' + res.status);
            }
            msToken.jwt = res.responseText.trim();
            msToken.expireAt = Date.now() + 9 * 60 * 1000;
            msTokenPromise = null;
            return msToken.jwt;
        }).catch(function(e) {
            msTokenPromise = null;
            throw e;
        });
        return msTokenPromise;
    }

    async function msTranslateTexts(texts) {
        var body = JSON.stringify(texts.map(function(t) { return { Text: t }; }));
        var jwt = await getMsToken(false);
        var res = await postMs(body, jwt);
        if (res.status === 401) {
            jwt = await getMsToken(true);
            res = await postMs(body, jwt);
        }
        if (res.status !== 200) throw new Error('ms http ' + res.status);
        var arr = JSON.parse(res.responseText);
        return arr.map(function(item) {
            return (item.translations && item.translations[0]) ? item.translations[0].text : '';
        });
    }

    function postMs(body, jwt) {
        return httpRequest({
            method: 'POST',
            url: MS_API_BASE,
            headers: {
                'cookie': '',
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + jwt
            },
            body: body
        });
    }

    function translateText(text) {
        var clean = text.replace('#', '');
        if (CONFIG.transEngine === 'gd') {
            return googleTranslate(clean).catch(function() { return '翻译失败'; });
        }
        var segments = clean.split('|||').map(function(s) { return s.trim(); });
        return msTranslateTexts(segments)
            .then(function(out) { return out.join('|||'); })
            .catch(async function() {
                try { return await googleTranslate(clean); }
                catch (e) { return '翻译失败'; }
            });
    }

    // ============================================================
    // 6. 预览视频（悬停延时 + 探测缓存 + video 元素复用）
    // ============================================================
    var previewCache = {};

    function probePreview(code) {
        var key = code.toUpperCase();
        if (previewCache[key]) return previewCache[key];
        var url = 'https://fourhoi.com/' + code.toLowerCase() + '/preview.mp4';
        previewCache[key] = new Promise(function(resolve) {
            function finish(v) { previewCache[key] = Promise.resolve(v); resolve(v); }
            if (CONFIG.probeRange) {
                GM_xmlhttpRequest({
                    method: 'GET', url: url,
                    headers: { 'Range': 'bytes=0-0' },
                    timeout: 8000,
                    onload: function(r) { finish(r.status === 200 || r.status === 206); },
                    onerror: function() { finish(false); },
                    ontimeout: function() { finish(false); }
                });
            } else {
                GM_xmlhttpRequest({
                    method: 'GET', url: url,
                    timeout: 8000,
                    onload: function(r) { finish(r.status === 200); },
                    onerror: function() { finish(false); },
                    ontimeout: function() { finish(false); }   // 否则该番号永久 pending，预览再也不出
                });
            }
        });
        return previewCache[key];
    }

    function setupVideoPreview(titleEl, imgEl) {
        var code = extractCode(titleEl && titleEl.innerText);
        if (!code) return;
        var container = imgEl.closest('div');
        if (!container) return;
        // 关掉视频预览时别再绑点击：enhanceRow 已统一用种子 ID 打开详情，
        // 这里旧版用番号拼 /detail/ 是 404，还会和它重复绑定
        if (!CONFIG.videoPreview) return;

        var hoverTimer = null;
        var previewEl = null;
        var building = false;
        var hovered = false;

        async function showPreview() {
            if (building) return;
            building = true;
            var exists;
            try { exists = await probePreview(code); }
            catch (e) { exists = false; }
            finally { building = false; }
            // 探测期间鼠标已离开就不显示，避免离开后预览突然出现卡住
            if (!exists || !hovered || !document.contains(container)) return;

            if (!previewEl) {
                previewEl = document.createElement('div');
                previewEl.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);' +
                    'width:100%;max-width:' + CONFIG.thumbMaxHeight + 'px;z-index:100;display:none;';
                imgEl.parentNode.appendChild(previewEl);
            }
            if (!previewEl.firstChild) {
                var video = document.createElement('video');
                video.muted = true;
                video.loop = true;
                video.autoplay = true;
                video.setAttribute('playsinline', '');
                video.src = 'https://fourhoi.com/' + code.toLowerCase() + '/preview.mp4';
                video.style.cssText = 'width:100%;height:100%;';
                previewEl.appendChild(video);
            }
            previewEl.style.display = 'block';
            imgEl.style.visibility = 'hidden';
            var v = previewEl.querySelector('video');
            if (v) v.play().catch(function() {});
        }

        function hidePreview() {
            hovered = false;
            clearTimeout(hoverTimer);
            if (previewEl) {
                previewEl.style.display = 'none';
                var v = previewEl.querySelector('video');
                if (v) v.pause();
            }
            imgEl.style.visibility = 'visible';
        }

        container.addEventListener('mouseenter', function(e) {
            e.stopPropagation();
            hovered = true;
            clearTimeout(hoverTimer);
            hoverTimer = setTimeout(showPreview, CONFIG.hoverDelay);
        });
        container.addEventListener('mouseleave', hidePreview);
    }

    // ============================================================
    // 6.5 v0.16 新增：大包分类 & 全站限免提醒
    // ============================================================
    var kpApp = {
        items: [],
        dabaoActive: false,
        panelEl: null,
        searchTemplate: null,
        nativeEngaged: false,
        freeStatus: null,
        origCatPath: null,
        origCatName: '大包',
        catProbed: false,
        dabaoScanned: 0,
        chips: { host: null, dabao: null, free: null, orig: null, dabaoNav: false },
        freeTicker: null,
        lastNotifyKey: ''
    };

    function parseRowMaxGB(row) {
        var text = row.textContent || '';
        var re = /(\d+(?:[.,]\d+)?)\s?(TB|GB|MB|KiB|KB|GiB|B)(?![-\w])/gi;
        var m, best = 0;
        while ((m = re.exec(text))) {
            var n = parseFloat(m[1].replace(',', '.'));
            if (isNaN(n)) continue;
            var unit = m[2].toUpperCase().replace('KIB', 'KB').replace('GIB', 'GB');
            var gb = unit === 'TB' ? n * 1024 :
                     unit === 'GB' ? n :
                     unit === 'MB' ? n / 1024 :
                     unit === 'KB' ? n / 1048576 :
                     n / 1073741824;
            if (gb > best) best = gb;
        }
        return best;
    }

    // 行内文件数：解析不到就返回0（此时不拿文件数当门槛，避免兜底模式全空）
    function parseRowNumFiles(row) {
        var text = row.textContent || '';
        var m = text.match(/(\d{1,5})\s*(?:个)?\s*文件/) ||
                text.match(/(?:文件数|文件|files?)\s*[:：]?\s*(\d{1,5})/i);
        return m ? parseInt(m[1], 10) : 0;
    }

    function rowHitsDabao(row) {
        if (row.__kpDabao !== undefined) return row.__kpDabao;
        var cfg = CONFIG.dabao;
        var name = (row.textContent || '');
        if (nameIsExcluded(name)) { row.__kpDabao = false; return false; }
        var kw = false;
        for (var i = 0; i < cfg.keywords.length; i++) {
            if (name.indexOf(cfg.keywords[i]) !== -1) { kw = true; break; }
        }
        var big = parseRowMaxGB(row) >= cfg.minSizeGB;
        var nf = parseRowNumFiles(row);
        // 与接口数据口径一致：解析不到文件数(nf=0)不算"文件多"，避免同一种子两处判定不同
        var many = nf >= cfg.minNumFiles;
        row.__kpDabao = cfg.mode === 'both' ? (kw && big) :
                        cfg.mode === 'smart' ? (kw || (big && many)) : (kw || big);
        return row.__kpDabao;
    }

    function applyDabaoFilter() {
        if (!CONFIG.dabao.enabled) return;
        // 没开过滤就别每次刷新都遍历所有行重写 display（白做 DOM 写入）
        if (!kpApp.dabaoActive) return;
        var rows = document.querySelectorAll('div.ant-spin-container table tbody tr');
        var total = rows.length, hit = 0;
        rows.forEach(function(row) {
            var isD = rowHitsDabao(row);
            if (isD) hit++;
            row.style.display = isD ? '' : 'none';
        });
        if (kpApp.chips.dabao) {
            kpApp.chips.dabao.querySelector('.kp-chip-label').textContent = '大包 ' + hit + '/' + total;
            kpApp.chips.dabao.classList.add('kp-chip-on');
        }
    }
    // ---- 限免探测：从种子对象里泛化识别 free / promotion 字段 ----
    function parseTs(v) {
        if (!v) return 0;
        var n = Number(v);
        if (!isNaN(n) && typeof v !== 'object' && String(v).match(/^\d+$/)) {
            if (n > 1e11) return n;
            if (n > 1e8) return n * 1000;
            return 0;
        }
        var d = Date.parse(String(v).replace(' ', 'T'));
        return isNaN(d) ? 0 : d;
    }

    function isFreeFlag(v) {
        if (v === true || v === 1 || v === '1') return true;
        if (typeof v === 'string' && /free/i.test(v)) return true;
        return false;
    }

    function analyzeItemFree(item) {
        var free = false, endTs = 0;
        for (var k in item) {
            if (!Object.prototype.hasOwnProperty.call(item, k)) continue;
            var v = item[k];
            var lk = k.toLowerCase();
            if (/free/.test(lk) && isFreeFlag(v)) free = true;
            if (/label|tag|badge/.test(lk)) {
                var joined = Array.isArray(v) ? v.join(' ') : String(v || '');
                if (/限免|限时免费|免费|free/i.test(joined)) free = true;
            }
            if (/promo/.test(lk) && typeof v === 'object' && v) {
                for (var pk in v) {
                    var pv = v[pk];
                    if (/type|status/.test(pk) && isFreeFlag(pv)) free = true;
                    var t = parseTs(pv);
                    if (t && /end|expir/i.test(pk) && t > endTs) endTs = t;
                }
            } else {
                var t2 = parseTs(v);
                if (t2 && /free.*(time|end)|end.*free|expire|promo.*(end|time)/.test(lk) && t2 > endTs) endTs = t2;
            }
        }
        return { free: free, endTs: endTs };
    }

    function analyzeSiteFree(items) {
        items = items || [];
        var freeN = 0, ends = [];
        items.forEach(function(it) {
            var r = analyzeItemFree(it);
            if (r.free) freeN++;
            if (r.endTs && r.endTs > Date.now()) ends.push(r.endTs);
        });
        ends.sort(function(a, b) { return a - b; });
        var ratio = items.length ? freeN / items.length : 0;
        return {
            on: items.length > 0 && ratio >= CONFIG.freeRemind.siteWideRatio,
            ratio: ratio,
            endTs: ends[0] || 0,
            count: items.length,
            freeCount: freeN,
            sample: items[0] || null
        };
    }

    function renderFreeChip() {
        renderFreeBanner();
        var chip = kpApp.chips.free;
        if (!chip || !kpApp.freeStatus) return;
        var label = chip.querySelector('.kp-chip-label');
        if (!label) return;   // chip 被站点重渲染替换过，等下次挂载
        var s = kpApp.freeStatus;
        if (!s.on) {
            label.textContent = '限免·未开';
            chip.title = '本页识别: ' + s.freeCount + '/' + s.count + ' 为限免';
            chip.classList.remove('kp-chip-on', 'kp-chip-blink');
            return;
        }
        chip.classList.add('kp-chip-on');
        if (!s.endTs) {
            label.textContent = '限免·进行中';
            chip.title = '全站限免进行中（未探测到截止时间）';
            chip.classList.add('kp-chip-blink');
            return;
        }
        var left = s.endTs - Date.now();
        if (left <= 0) {
            label.textContent = '限免·刚结束';
            chip.classList.remove('kp-chip-blink');
            return;
        }
        var h = Math.floor(left / 3600000);
        var m = Math.floor((left % 3600000) / 60000);
        var sec = Math.floor((left % 60000) / 1000);
        label.textContent = '限免剩 ' + h + ':' + pad2(m) + ':' + pad2(sec);
        chip.title = '限免截止：' + new Date(s.endTs).toLocaleString();
        var nearMs = CONFIG.freeRemind.notifyNearExpireMin * 60000;
        if (CONFIG.freeRemind.notifyNearExpireMin > 0 && left < nearMs) {
            chip.classList.add('kp-chip-blink');
            var nk = String(s.endTs);
            if (kpApp.lastNotifyKey !== nk) {
                kpApp.lastNotifyKey = nk;
                try {
                    if (window.Notification && Notification.permission === 'granted') {
                        new Notification('馒头限免提醒', {
                            body: '限免将在 ' + h + ' 小时 ' + m + ' 分后结束',
                            tag: 'kp-freeleech'
                        });
                    }
                } catch (e) {}
            }
        } else {
            chip.classList.remove('kp-chip-blink');
        }
    }

    // 限免横幅：比小 chip 醒目，用户一进列表就能看到还剩多久
    function renderFreeBanner() {
        var s = kpApp.freeStatus;
        if (!CONFIG.freeRemind.enabled || !s || !s.on) {
            var old = document.getElementById('kp-free-banner');
            if (old) old.remove();
            return;
        }
        var banner = document.getElementById('kp-free-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'kp-free-banner';
            banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:100001;' +
                'padding:9px 16px;text-align:center;font:600 14px/1.4 sans-serif;' +
                'background:linear-gradient(90deg,#7c3aed,#2563eb);color:#fff;' +
                'box-shadow:0 2px 12px rgba(0,0,0,.35);cursor:pointer;';
            banner.addEventListener('click', function () { banner.style.display = 'none'; });
            (document.body || document.documentElement).appendChild(banner);
        }
        var txt = '🎉 全站限免进行中';
        if (s.endTs) {
            var left = s.endTs - Date.now();
            if (left <= 0) txt = '限免已结束';
            else {
                var h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000);
                txt += ' · 剩 ' + h + ' 小时 ' + m + ' 分';
            }
        }
        banner.textContent = txt + '（点击关闭）';
    }

    function startFreeTicker() {
        if (kpApp.freeTicker) return;
        kpApp.freeTicker = setInterval(function() {
            if (kpApp.freeStatus && kpApp.freeStatus.on) {
                renderFreeChip();
                renderFreeBanner();
            }
        }, 1000);
        renderFreeBanner();
    }

    function dumpFreeSample() {
        var s = kpApp.freeStatus;
        if (!s) { console.log('[馒头脚本] 还没拿到列表数据'); return; }
        console.log('[馒头脚本] 限免识别汇总：free ' + s.freeCount + '/' + s.count +
            ' (>' + Math.round(CONFIG.freeRemind.siteWideRatio * 100) + '% 判定全站限免)，最近截止：',
            s.endTs ? new Date(s.endTs).toLocaleString() : '未探测到');
        console.log('[馒头脚本] 首个种子原始字段样本（供校准）：', JSON.parse(JSON.stringify(s.sample || {})));
    }

    // ---- 站点原"大包"分类探测 ----
    function deepFindLabel(obj, label, path) {
        path = path || [];
        if (!obj || typeof obj !== 'object') return null;
        if (Array.isArray(obj)) {
            for (var i = 0; i < obj.length; i++) {
                var r = deepFindLabel(obj[i], label, path);
                if (r) return r;
            }
            return null;
        }
        for (var k in obj) {
            var v = obj[k];
            if (typeof v === 'string' && v.indexOf(label) !== -1 && /^(name|label|title|category)$/i.test(k)) {
                return path.concat([{ key: k, value: v }]);
            }
            var r2 = deepFindLabel(v, label, path.concat([k]));
            if (r2) return r2;
        }
        return null;
    }

    function findNavHost() {
        var sels = [
            '.ant-layout-header .ant-tabs-nav-list',
            'header .ant-tabs-nav-list',
            '.ant-tabs-nav .ant-tabs-nav-list',
            'header .ant-menu',
            'nav [role="tablist"]',
            '.ant-tabs-nav-list'
        ];
        for (var i = 0; i < sels.length; i++) {
            var el = document.querySelector(sels[i]);
            if (el && el.children && el.children.length >= 1) return el;
        }
        return null;
    }

    function findCategoryHost() {
        var sels = '.ant-radio-button-wrapper, .ant-tabs-tab, .ant-menu-item, .ant-btn, [role="tab"]';
        var nodes = document.querySelectorAll(sels);
        for (var i = 0; i < nodes.length; i++) {
            var txt = (nodes[i].textContent || '').trim();
            if (txt === '成人' || txt === 'Adult') {
                var p = nodes[i].parentElement;
                if (p && p.children.length >= 1) return p;
            }
        }
        return null;
    }

    function findAdultNavItem() {
        var all = document.querySelectorAll('a, li, span, div');
        var best = null;
        for (var i = 0; i < all.length; i++) {
            var el = all[i];
            if ((el.textContent || '').trim() !== '成人') continue;
            if (!best || best.contains(el)) best = el;
        }
        return best;
    }

    function mountNavDabao() {
        if (document.querySelector('[data-kp-nav-dabao]')) return true;
        scanDomForDabaoCat();
        var adult = findAdultNavItem();
        if (!adult) return false;
        var anchor = adult.closest('li') || adult.closest('a') || adult.parentElement;
        if (!anchor || !anchor.parentNode) return false;
        var nav = anchor.cloneNode(true);
        nav.removeAttribute('id');
        nav.setAttribute('data-kp-nav-dabao', '1');
        var lab = document.createElement('span');
        lab.className = 'kp-chip-label';
        lab.textContent = '大包';
        var firstA = nav.querySelector('a');
        if (firstA) {
            Array.prototype.slice.call(nav.children).forEach(function (c) {
                if (c !== firstA) c.remove();
            });
            firstA.replaceChildren(lab);
        } else {
            nav.replaceChildren(lab);
        }
        var link = firstA || nav;
        link.style.cursor = 'pointer';
        var subUl = nav.querySelector('ul ul') || nav.querySelector('ul');
        var menu = CONFIG.dabao.pageMenu || [];
        if (subUl && menu.length) {
            var itemTpl = subUl.querySelector('li') || subUl.firstElementChild;
            if (itemTpl) {
                Array.prototype.slice.call(subUl.children).forEach(function (c) { c.remove(); });
                menu.forEach(function (mi) {
                    var li = itemTpl.cloneNode(true);
                    var a = li.querySelector('a') || li;
                    a.textContent = mi.label;
                    if (mi.panel) {
                        a.removeAttribute('href');
                        a.style.cursor = 'pointer';
                        a.addEventListener('click', function (e) {
                            e.preventDefault(); e.stopPropagation();
                            toggleDabao();
                        });
                    } else {
                        a.setAttribute('href', '/browse/adult?keyword=' + encodeURIComponent(mi.keyword));
                    }
                    subUl.appendChild(li);
                });
                itemTpl.remove();
                console.log('[馒头脚本] "大包"已做成下拉菜单：' + menu.map(function (m) { return m.label; }).join('/'));
            }
        }
        if (CONFIG.dabao.pageUrl) {
            link.setAttribute('href', CONFIG.dabao.pageUrl);
            link.title = '大包分类页（站点原生渲染）';
        } else {
            link.removeAttribute('href');
            link.title = '大包分类：回放站点搜索参数汇总多页，结果显示在列表上方';
            link.addEventListener('click', function (e) {
                e.preventDefault(); e.stopPropagation();
                toggleDabao();
            });
        }
        anchor.parentNode.insertBefore(nav, anchor.nextSibling);
        kpApp.chips.dabao = nav;
        kpApp.chips.dabaoNav = true;
        console.log('[馒头脚本] "大包"已克隆挂在"成人"分类旁边');
        return true;
    }

    function trySetDabaoPageUrl(catId, src) {
        if (CONFIG.dabao.pageUrl) return;
        CONFIG.dabao.pageUrl = window.location.origin + '/browse/adult?cat=' + catId;
        console.log('[馒头脚本] 发现"大包"分类ID（来源：' + src + '）cat=' + catId + '，按钮已升级为原生独立页面');
        var nav = document.querySelector('[data-kp-nav-dabao]');
        if (nav) { nav.remove(); kpApp.chips.dabaoNav = false; ensureChipsMounted(); }
    }

    function scanDomForDabaoCat() {
        if (CONFIG.dabao.pageUrl) return;
        var as = document.querySelectorAll('a[href*="cat="]');
        for (var i = 0; i < as.length; i++) {
            var t = (as[i].textContent || '').trim();
            if (t === '大包' || t === '大包区') {
                var m = (as[i].getAttribute('href') || '').match(/cat=(\d+)/);
                if (m) trySetDabaoPageUrl(m[1], 'DOM分类链接');
                return;
            }
        }
    }

    function findCatIdNearLabel(obj, label, depth) {
        depth = depth || 0;
        if (!obj || typeof obj !== 'object' || depth > 8) return null;
        if (Array.isArray(obj)) {
            for (var i = 0; i < obj.length; i++) {
                var r = findCatIdNearLabel(obj[i], label, depth + 1);
                if (r) return r;
            }
            return null;
        }
        var named = false;
        for (var k in obj) {
            var v = obj[k];
            if (typeof v === 'string' && /^(name|label|title|category|cn|tw|chineseName)$/i.test(k) &&
                (v === label || v === label + '区')) { named = true; break; }
        }
        if (named) {
            for (var k2 in obj) {
                if (/^(id|cat|catId|categoryId|value|key)$/i.test(k2)) {
                    var iv = parseInt(obj[k2], 10);
                    if (!isNaN(iv)) return iv;
                }
            }
        }
        for (var k3 in obj) {
            var r2 = findCatIdNearLabel(obj[k3], label, depth + 1);
            if (r2) return r2;
        }
        return null;
    }

    function sniffResponseForDabao(url, txt) {
        if (CONFIG.dabao.pageUrl || kpApp.dabaoScanned > 60) return;
        if (!txt || txt.indexOf('大包') === -1) return;
        if (url && url.indexOf('/api/torrent/search') !== -1) return;
        kpApp.dabaoScanned++;
        console.log('[馒头脚本] 接口响应含"大包"字样：', url);
        try {
            var j = JSON.parse(txt);
            var id = findCatIdNearLabel(j, '大包');
            if (id) trySetDabaoPageUrl(id, '接口 ' + url);
            else console.log('[馒头脚本] 含"大包"但没提取到ID，请把这条日志展开发我：', j);
        } catch (e) {
            console.log('[馒头脚本] 含"大包"的响应不是JSON，原始片段：', txt.slice(Math.max(0, txt.indexOf('大包') - 120), txt.indexOf('大包') + 120));
        }
    }

    function makeChip(text, onClick, title) {
        var el = document.createElement('li');
        el.className = 'kp-chip';
        el.setAttribute('data-kp-chip', '1');   // 与 ensureChipsMounted 的清理选择器配套，避免重挂残留
        el.setAttribute('role', 'tab');
        el.style.listStyle = 'none';
        el.style.marginLeft = '6px';
        var span = document.createElement('span');
        span.className = 'kp-chip-label';
        span.textContent = text;
        el.appendChild(span);
        el.title = title || '';
        el.addEventListener('click', onClick);
        return el;
    }

    function ensureChipsMounted() {
        if (!CONFIG.dabao.enabled && !CONFIG.freeRemind.enabled) return;
        scanDomForDabaoCat();
        if (CONFIG.dabao.enabled && CONFIG.dabao.popupMenu) {
            mountPopupDabao();
            if (!CONFIG.freeRemind.enabled) return;
        }
        if (CONFIG.dabao.enabled && CONFIG.dabao.mountUnderAdult) {
            if (kpApp.chips.dabaoNav && !document.querySelector('[data-kp-nav-dabao]')) {
                kpApp.chips.dabaoNav = false;
            }
            if (mountNavDabao() && !CONFIG.freeRemind.enabled) return;
        }
        var host = findCategoryHost() || findNavHost();
        if (host && host.__kpChips) {
            if (!host.contains(kpApp.chips.dabao)) host.__kpChips = false;
        }
        if (host && !host.__kpChips) {
            host.__kpChips = true;
            kpApp.chips.host = host;
            host.querySelectorAll('[data-kp-chip]').forEach(function (x) { x.remove(); });
            if (!kpApp.chips.dabaoNav) kpApp.chips.dabao = null;
            kpApp.chips.free = null; kpApp.chips.orig = null;
            if (CONFIG.dabao.enabled && !kpApp.chips.dabaoNav) {
                kpApp.chips.dabao = makeChip('大包', toggleDabao,
                    '大包分类：优先驱动站点原生控件 → 无则按站点搜索参数回放多页汇总(按时间倒序，结果显示在列表上方) → 再兜底本地行过滤。' +
                    '当前规则：' + (CONFIG.dabao.mode === 'smart'
                        ? '命中关键词 或 (≥' + CONFIG.dabao.minSizeGB + 'GB 且 ≥' + CONFIG.dabao.minNumFiles + '文件)'
                        : (CONFIG.dabao.mode === 'any' ? '大小≥' + CONFIG.dabao.minSizeGB + 'GB 或 命中关键词' : '大小≥' + CONFIG.dabao.minSizeGB + 'GB 且 命中关键词')));
                host.appendChild(kpApp.chips.dabao);
            }
            if (CONFIG.freeRemind.enabled) {
                kpApp.chips.free = makeChip('限免·未知', dumpFreeSample, '点击在 F12 控制台查看识别依据');
                host.appendChild(kpApp.chips.free);
                startFreeTicker();
            }
            if (CONFIG.dabao.showOrigCatTab && kpApp.origCatPath) addOrigCatChip(host);
        }
        if (!host && !kpApp.chips.floatBox) {
            var box = document.createElement('div');
            box.className = 'ant-card';
            box.style.cssText = 'position:fixed;right:16px;top:52px;z-index:9999;display:flex;gap:8px;padding:4px 8px;background:rgba(20,20,20,.85);border-radius:8px;';
            if (CONFIG.dabao.enabled) {
                kpApp.chips.dabao = makeChip('大包', toggleDabao);
                box.appendChild(kpApp.chips.dabao);
            }
            if (CONFIG.freeRemind.enabled) {
                kpApp.chips.free = makeChip('限免·未知', dumpFreeSample);
                box.appendChild(kpApp.chips.free);
                startFreeTicker();
            }
            document.body.appendChild(box);
            kpApp.chips.floatBox = box;
        }
    }

    function addOrigCatChip(host) {
        if (!host || host.querySelector('[data-kp-orig-cat]')) return;
        var chip = makeChip('大包·原分类', openOrigCat, '尝试用站点原分类参数打开口径；若页面空白说明站点真删了，用"大包"本地过滤');
        chip.setAttribute('data-kp-orig-cat', '1');
        chip.style.color = '#fbbf24';
        (host || kpApp.chips.floatBox).appendChild(chip);
        kpApp.chips.orig = chip;
    }

    function openOrigCat() {
        if (!kpApp.origCatPath) return;
        var catName = kpApp.origCatName || '大包';
        var url = window.location.origin + '/browse/adult?searchParams=' +
            encodeURIComponent(JSON.stringify({
                pageNumber: 1, adult: true,
                secondCategory: [catName]
            }));
        console.log('[馒头脚本] 在原分类数据里找到了"大包"：', kpApp.origCatPath, '\n试探跳转：', url);
        window.open(url, '_blank');
    }

    function driveNativeCatSelect() {
        if (!CONFIG.dabao.preferNative) return false;
        var els = document.querySelectorAll(
            '.ant-select-item-option, .ant-radio-button-wrapper, .ant-checkbox-wrapper, .ant-tabs-tab, .ant-cascader-menu-item');
        for (var i = 0; i < els.length; i++) {
            var txt = (els[i].textContent || '').trim();
            if (txt === '大包' || txt === '大包区') {
                ['pointerdown', 'mousedown', 'click'].forEach(function(tp) {
                    els[i].dispatchEvent(new MouseEvent(tp, { bubbles: true, cancelable: true }));
                });
                kpApp.nativeEngaged = !kpApp.nativeEngaged;
                console.log('[馒头脚本] 大包：已驱动站点原生分类控件，当前=' + (kpApp.nativeEngaged ? '开' : '关'));
                return true;
            }
        }
        return false;
    }

    // ---- 种子字段泛化读取 ----
    function getItemName(it) {
        return it.name || it.title || it.torrentName || it.fileName || it.display_name || '';
    }
    function getItemId(it) {
        return it.id || it.torrentId || it.tid || null;
    }
    function getItemSizeGB(it) {
        var raw = it.size !== undefined ? it.size :
                  (it.fileSize !== undefined ? it.fileSize : it.sizeStatus);
        if (raw === undefined || raw === null) return 0;
        if (typeof raw === 'number') return raw > 1e6 ? raw / 1073741824 : raw;
        var s = String(raw);
        var m = s.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB|B)?/);
        if (!m) return 0;
        var n = parseFloat(m[1]);
        if (!m[2]) return n > 1000 ? n / 1073741824 : n;
        return m[2] === 'TB' ? n * 1024 : m[2] === 'GB' ? n :
               m[2] === 'MB' ? n / 1024 : m[2] === 'KB' ? n / 1048576 : n / 1073741824;
    }
    function itemTime(it) {
        var cands = [it.createdDate, it.created_at, it.createdAt, it.addAt, it.addTime,
                     it.createTime, it.publishedAt, it.uploadDate, it.time];
        for (var i = 0; i < cands.length; i++) {
            var t = parseTs(cands[i]);
            if (t) return t;
        }
        return 0;
    }
    // 排除词：标题命中任一即剔除。大小写/空白不影响，空词忽略
    function nameIsExcluded(name) {
        var ex = CONFIG.dabao.excludeKeywords;
        if (!Array.isArray(ex) || !ex.length) return false;
        var s = String(name || '');
        for (var i = 0; i < ex.length; i++) {
            var w = String(ex[i] || '').trim();
            if (w && s.indexOf(w) !== -1) return true;
        }
        return false;
    }

    function itemHitsDabao(it) {
        var cfg = CONFIG.dabao;
        var name = getItemName(it);
        if (nameIsExcluded(name)) return false;
        var kw = false;
        for (var i = 0; i < cfg.keywords.length; i++) {
            if (name.indexOf(cfg.keywords[i]) !== -1) { kw = true; break; }
        }
        var big = getItemSizeGB(it) >= cfg.minSizeGB;
        var nf = +(it.numfiles || it.numFiles || it.fileCount || 0);
        // 与本地行过滤口径一致：字段缺失(nf=0)时不擅自判为"文件数够"，避免两套结果
        var many = nf >= (cfg.minNumFiles || 10);
        if (cfg.mode === 'both') return kw && big;
        if (cfg.mode === 'any') return kw || big;
        return kw || (big && many);
    }

    function escHtml(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // ---- 回放站点搜索参数 ----
    // 页码可能出现的位置：外层、searchParams(字符串或对象)、params 对象。全写一遍才不会"扫20页全是第一页"
    function setPageNumber(bodyObj, page) {
        bodyObj.pageNumber = page;
        if (typeof bodyObj.searchParams === 'string') {
            var inner = {};
            try { inner = JSON.parse(bodyObj.searchParams); } catch (e) { inner = {}; }
            if (inner && typeof inner === 'object') {
                inner.pageNumber = page;
                bodyObj.searchParams = JSON.stringify(inner);
            }
        } else if (bodyObj.searchParams && typeof bodyObj.searchParams === 'object') {
            bodyObj.searchParams.pageNumber = page;
        }
        if (bodyObj.params && typeof bodyObj.params === 'object') bodyObj.params.pageNumber = page;
        return bodyObj;
    }

    function headersFrom(init, input) {
        var out = {};
        try {
            var h = (init && init.headers) || (input && input.headers);
            if (!h) return out;
            if (Array.isArray(h)) {
                h.forEach(function(p) { out[p[0]] = p[1]; });
            } else if (typeof h.forEach === 'function') {
                h.forEach(function(v, k) { out[k] = v; });
            } else {
                for (var k in h) out[k] = h[k];
            }
        } catch (e) {}
        return out;
    }

    async function fetchSearchPage(tplObj, page) {
        var t = kpApp.searchTemplate;
        var bodyObj = JSON.parse(JSON.stringify(tplObj));
        setPageNumber(bodyObj, page);
        // 保留模板里的全部请求头：旧版只挑 auth/token 几个，站点自定义头会被丢掉导致 401
        var headers = {};
        for (var k in (t.headers || {})) {
            if (!/^(host|cookie|content-length|origin|referer)$/i.test(k)) headers[k] = t.headers[k];
        }
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        var res = await fetch(t.url, {
            method: 'POST', body: JSON.stringify(bodyObj),
            headers: headers, credentials: 'include',
            __kpInternal: true   // 告诉自己的 fetch 钩子：这是脚本发的，别当成站点请求再处理一遍
        });
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
    }

    function extractItems(resp) {
        if (!resp || !resp.data) return [];
        var d = resp.data;
        return d.data || d.list || d.torrents || d.records || d.rows || d.items || [];
    }

    function pageInfoOf(resp) {
        var d = (resp && resp.data) || {};
        return {
            pageSize: +(d.pageSize || 0),
            pageNumber: +(d.pageNumber || d.current || d.page || 0),
            total: +(d.total || 0),
            count: extractItems(resp).length
        };
    }

    function getInlineAnchor() {
        return document.querySelector('div.ant-spin-container') ||
               document.querySelector('.app-content__inner');
    }

    function showPanelLoading() {
        closeDabaoPanel(true);
        var el = document.createElement('div');
        el.id = 'kp-dabao-panel';
        el.style.cssText = 'margin:0 0 14px;padding:12px 16px;background:rgba(16,16,16,.92);' +
            'border:1px solid #333;border-radius:12px;color:#ddd;font-size:13px;' +
            'max-height:60vh;overflow:auto;';
        el.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
            '<b style="color:#00f3ff;">大包 · 汇总分类</b>' +
            '<span id="kp-dabao-close" style="cursor:pointer;color:#888;padding:0 6px;">✕ 收起</span></div>' +
            '<div class="kp-dabao-body">正在按站点原生搜索参数扫描第 1-' + CONFIG.dabao.scanPages + ' 页…</div>';
        var anchor = getInlineAnchor();
        if (anchor && anchor.parentNode) {
            anchor.parentNode.insertBefore(el, anchor);
        } else {
            el.style.cssText += 'position:fixed;top:64px;right:16px;width:600px;z-index:9998;';
            document.body.appendChild(el);
        }
        kpApp.panelEl = el;
        el.querySelector('#kp-dabao-close').onclick = function() { toggleDabao(); };
        if (kpApp.chips.dabao) kpApp.chips.dabao.classList.add('kp-chip-on');
    }

    function closeDabaoPanel(keepChipState) {
        kpApp.dabaoScanSeq = (kpApp.dabaoScanSeq || 0) + 1;   // 作废在途扫描
        if (kpApp.panelEl) { kpApp.panelEl.remove(); kpApp.panelEl = null; }
        if (!keepChipState && kpApp.chips.dabao) kpApp.chips.dabao.classList.remove('kp-chip-on');
    }

    function renderDabaoPanel(items, okPages, allPages, totalSeeds) {
        var box = kpApp.panelEl && kpApp.panelEl.querySelector('.kp-dabao-body');
        if (!box) return;
        var html = '<div style="color:#8a8a8a;margin-bottom:8px;">扫描 ' + allPages + ' 页（成功 ' +
            okPages + '）· 命中大包 <b style="color:#00f3ff;">' + items.length +
            '</b> 条 · 按时间倒序 · 共 ' + (totalSeeds || 0) + ' 条种子中筛出</div>';
        if (!items.length) {
            html += '<div style="color:#888;padding:20px 0;text-align:center;">没有命中。' +
                '可在 F12 查看首条种子字段，校准 CONFIG.dabao 的关键词/阈值。</div>';
        }
        items.forEach(function(it) {
            var id = getItemId(it);
            var href = id ? window.location.origin + '/detail/' + escHtml(String(id)) : '#';
            var gb = getItemSizeGB(it);
            var tm = itemTime(it);
            var nf = +(it.numfiles || it.numFiles || 0);
            html += '<div style="border-bottom:1px dashed #2b2b2b;padding:9px 0;">' +
                '<a href="' + href + '" target="_blank" style="color:#e8e8e8;text-decoration:none;">' +
                escHtml(getItemName(it)) + '</a>' +
                '<div style="color:#7a7a7a;margin-top:3px;font-size:12px;">' +
                (gb ? '📦 ' + gb.toFixed(1) + ' GB' : '') +
                (nf ? ' · 📁 ' + nf + ' 文件' : '') +
                (tm ? ' · 🕐 ' + new Date(tm).toLocaleString() : (id ? ' · #ID ' + id : '')) +
                '</div></div>';
        });
        box.innerHTML = html;
    }

    // 分批串行 + 抖动等待：旧版一次把 20 页全打出去，注释里的"防风控"其实没生效
    async function openDabaoPanel() {
        var mySeq = kpApp.dabaoScanSeq = (kpApp.dabaoScanSeq || 0) + 1;   // 关掉再开会作废上一轮
        showPanelLoading();
        if (!kpApp.searchTemplate) {
            var box0 = kpApp.panelEl && kpApp.panelEl.querySelector('.kp-dabao-body');
            if (box0) box0.innerHTML = '<div style="color:#888;">未捕获到站点搜索模板，请先刷新一次列表页。</div>';
            return;
        }
        var tpl;
        try { tpl = JSON.parse(kpApp.searchTemplate.body); } catch (e) {
            var b2 = kpApp.panelEl && kpApp.panelEl.querySelector('.kp-dabao-body');
            if (b2) b2.innerHTML = '<div style="color:#e57373;">搜索参数无法解析（' + e.message + '），请把 F12 里打印的请求体发我校准。</div>';
            console.log('[馒头脚本] search body 解析失败，原始 template：', kpApp.searchTemplate);
            return;
        }
        var results = [], seen = {}, failed = 0, consecFails = 0, halted = false, totalSeeds = 0;
        var n = kpScanCap();
        var conc = Math.max(1, Math.min(4, CONFIG.dabao.maxConcurrent || 1));
        for (var start = 1; start <= n && !halted; start += conc) {
            var pages = [];
            for (var p = start; p <= Math.min(n, start + conc - 1); p++) pages.push(p);
            var outs = await Promise.all(pages.map(function (pg) {
                return fetchSearchPage(tpl, pg)
                    .then(function (resp) { return { ok: true, pg: pg, resp: resp }; })
                    .catch(function (e2) { return { ok: false, pg: pg, err: e2.message }; });
            }));
            if (mySeq !== kpApp.dabaoScanSeq) return;   // 面板已关闭/重开，丢弃这轮结果
            var batchOk = 0;
            outs.forEach(function (o) {
                if (!o.ok) {
                    failed++;
                    console.log('[馒头脚本] 大包扫描第' + o.pg + '页失败：', o.err);
                    return;
                }
                batchOk++;
                var items = extractItems(o.resp);
                totalSeeds += items.length;
                items.forEach(function (it) {
                    var key = getItemId(it) || getItemName(it);
                    if (!key || seen[key]) return;
                    seen[key] = 1;
                    if (itemHitsDabao(it)) results.push(it);
                });
                var pi = pageInfoOf(o.resp);
                if (pi.pageNumber && pi.pageNumber !== o.pg) {
                    console.warn('[馒头脚本] 翻页没生效：请求第' + o.pg + '页，响应是第' + pi.pageNumber + '页（页码参数位置不对）');
                }
            });
            consecFails = batchOk === 0 ? consecFails + outs.length : (outs.length - batchOk);
            if (consecFails >= CONFIG.dabao.failThreshold) {
                halted = true;
                console.log('[馒头脚本] 连续 ' + consecFails + ' 次失败，已停止扫描（可能登录失效或触发风控）');
            }
            if (!halted && start + conc <= n) {
                await jitterWait(CONFIG.dabao.pageDelay, CONFIG.dabao.pageJitter);
                if (mySeq !== kpApp.dabaoScanSeq) return;
            }
        }
        if (mySeq !== kpApp.dabaoScanSeq) return;
        if (failed === n) {
            var b3 = kpApp.panelEl && kpApp.panelEl.querySelector('.kp-dabao-body');
            if (b3) b3.innerHTML = '<div style="color:#e57373;">' + n + ' 页全部回放失败（站点参数结构可能又变了）。' +
                '<br>已退回本地行过滤模式。</div>';
            kpApp.searchTemplate = null;
            localFilterToggle();
            return;
        }
        results.sort(function(a, b) {
            var ta = itemTime(a), tb = itemTime(b);
            if (tb !== ta) return tb - ta;
            return (getItemId(b) || 0) - (getItemId(a) || 0);
        });
        console.log('[馒头脚本] 大包汇总完成：', results.length, '条 · 首条样本字段：',
            results[0] ? Object.keys(results[0]) : '（无命中，用本页首条：）',
            kpApp.items[0] || null);
        renderDabaoPanel(results, n - failed, n, totalSeeds);
    }

    function localFilterToggle() {
        closeDabaoPanel();
        kpApp.dabaoActive = !kpApp.dabaoActive;
        applyDabaoFilter();
    }

    function toggleDabao() {
        if (kpApp.panelEl) { closeDabaoPanel(); if (kpApp.chips.dabao) kpApp.chips.dabao.classList.remove('kp-chip-on'); return; }
        if (driveNativeCatSelect()) return;
        if (kpApp.searchTemplate) openDabaoPanel();
        else localFilterToggle();
    }

    function probeCategoryWithTemplate() {
        kpApp.catProbed = true;
        var t = kpApp.searchTemplate;
        if (!t) return;
        var headers = {};
        for (var k in (t.headers || {})) {
            if (/content-type|auth|x-xsrf|csrf|token/i.test(k)) headers[k] = t.headers[k];
        }
        fetch(window.location.origin + '/api/torrent/getCategoryData', {
            method: 'GET', headers: headers, credentials: 'include', __kpInternal: true
        }).then(function (r) {
            if (!r.ok) throw new Error('http ' + r.status);
            return r.json();
        }).then(function (d) {
            var hit = deepFindLabel(d, '大包');
            if (hit) {
                kpApp.origCatPath = hit;
                var last = hit[hit.length - 1];
                if (last && last.value) kpApp.origCatName = last.value;
                console.log('[馒头脚本] 主动探测：分类数据里检测到"大包"！路径：', JSON.stringify(hit));
                var cid = findCatIdNearLabel(d, '大包');
                if (cid) trySetDabaoPageUrl(cid, '分类接口');
                ensureChipsMounted();
            } else {
                console.log('[馒头脚本] 主动探测：分类树里确实没有"大包"了，继续用回放汇总。');
            }
        }).catch(function (e) {
            console.log('[馒头脚本] 分类主动探测失败（' + e.message + '），不影响大包回放。');
        });
    }

    function onListRefreshed(items) {
        kpApp.items = items || [];
        try { relaxSearchMinLength(); } catch (e) {}
        if (kpModeActive()) { try { hideNativeList(); startKpPage(); } catch (e) { console.log('[馒头脚本] kp页启动异常：', e.message); } }
        try { ensureChipsMounted(); } catch (e) { console.log('[馒头脚本] 菜单注入异常：', e.message); }
        if (CONFIG.dabao.enabled) applyDabaoFilter();
        if (CONFIG.freeRemind.enabled) {
            // 规则接口已确认限免时别被列表探测覆盖成"未开"
            if (!kpApp.freeStatus || !kpApp.freeStatus.fromRules) {
                kpApp.freeStatus = analyzeSiteFree(kpApp.items);
                renderFreeChip();
            }
            try { probeFreeRules(); } catch (e) {}
        }
    }
    // ============================================================
    // 6.6 v3.0：大包注入"成人"二级菜单 + ?kp=dabao 独立翻页页面
    // ============================================================
    var kpDabao = {
        results: [], seen: {}, scannedUpTo: 0, seedCount: 0, page: 1,
        busy: false, popupInjected: false, bodyWatch: false,
        halted: false, consecFails: 0, forcing: false, pollTimer: null,
        authFailed: false, sortDirty: false, loaded: false, resumed: false,
        filter: '', runtimeCap: 0, epoch: 0, justDone: 0, emptyPages: 0, exhausted: false
    };
    var lastHref = location.href;

    // ---- 断点续采：刷新页面后接着上次的进度，不用重新扫一遍（少打请求 = 少触发风控）----
    var KP_STATE_KEY = 'kp_dabao_state_v1';
    function saveKpState() {
        try {
            sessionStorage.setItem(KP_STATE_KEY, JSON.stringify({
                scannedUpTo: kpDabao.scannedUpTo,
                seedCount: kpDabao.seedCount,
                seen: Object.keys(kpDabao.seen),
                results: kpDabao.results.slice(0, 600),
                ts: Date.now()
            }));
        } catch (e) {}
    }
    function loadKpState() {
        try {
            var raw = sessionStorage.getItem(KP_STATE_KEY);
            if (!raw) return false;
            var s = JSON.parse(raw);
            // 超过半小时就作废，免得拿到过期排序的旧数据
            if (!s || !s.ts || Date.now() - s.ts > 30 * 60 * 1000) return false;
            kpDabao.scannedUpTo = +s.scannedUpTo || 0;
            kpDabao.seedCount = +s.seedCount || 0;
            // 续采上限跟着已扫页数走，避免存档里的 scannedUpTo 已超上限导致点不动
            kpDabao.runtimeCap = Math.max(kpDabao.runtimeCap, kpDabao.scannedUpTo);
            (s.seen || []).forEach(function (k) { kpDabao.seen[k] = 1; });
            kpDabao.results = Array.isArray(s.results) ? s.results : [];
            kpDabao.sortDirty = true;
            kpDabao.resumed = kpDabao.results.length > 0 || kpDabao.scannedUpTo > 0;
            return kpDabao.resumed;
        } catch (e) { return false; }
    }
    function clearKpState() {
        kpDabao.epoch++;   // 让在途采集失效，旧请求回来不会把过期进度写回
        kpDabao.busy = false;
        try { sessionStorage.removeItem(KP_STATE_KEY); } catch (e) {}
        kpDabao.results = []; kpDabao.seen = {};
        kpDabao.scannedUpTo = 0; kpDabao.seedCount = 0; kpDabao.page = 1;
        kpDabao.halted = false; kpDabao.consecFails = 0; kpDabao.authFailed = false;
        kpDabao.sortDirty = false; kpDabao.resumed = false; kpDabao.filter = '';
        kpDabao.runtimeCap = 0; kpDabao.emptyPages = 0; kpDabao.exhausted = false;
    }

    // 扫描页上限：设置里的值 + 自动放宽的量，取大的。真正的收尾靠"连续空页"检测，
    // 这里只是兜底防手滑，不再用 300 当提前停止线（站点大包可能远超 300 页）
    var KP_MAX_SCAN_PAGES = 5000;
    function kpScanCap() {
        var base = Math.max(1, Math.min(60, +CONFIG.dabao.scanPages || 20));
        return Math.max(base, Math.min(KP_MAX_SCAN_PAGES, kpDabao.runtimeCap || 0));
    }

    function fallbackCopy(s) {
        try {
            var ta = document.createElement('textarea');
            ta.value = s;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        } catch (e) {}
    }
    function copyText(s) {
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(s).catch(function () { fallbackCopy(s); });
                return;
            }
        } catch (e) {}
        fallbackCopy(s);
    }

    function findAdultPopupUl() {
        var uls = document.querySelectorAll('.ant-menu-submenu-popup ul.ant-menu-vertical, ul.ant-menu.ant-menu-sub.ant-menu-vertical');
        for (var i = 0; i < uls.length; i++) {
            if (/動畫|蓝光|漫畫|游戏|遊戲|動畫/.test(uls[i].textContent || '')) return uls[i];
        }
        return null;
    }

    // hover 一次"成人"让 antd 渲染弹层（TM沙箱里 window 是沙箱对象，传 view 会抛 TypeError，必须省略）
    function forceAdultPopup(cb) {
        if (kpDabao.forcing) { cb(null); return; }   // 别在每次列表刷新时叠一堆 5 秒轮询
        var titles = document.querySelectorAll('.ant-menu-submenu-title');
        var target = null;
        for (var i = 0; i < titles.length; i++) {
            if ((titles[i].textContent || '').trim().indexOf('成人') === 0) { target = titles[i]; break; }
        }
        if (!target) { cb(null); return; }
        kpDabao.forcing = true;
        ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove'].forEach(function (tp) {
            target.dispatchEvent(new MouseEvent(tp, { bubbles: true, cancelable: true }));
        });
        var tries = 0;
        var iv = setInterval(function () {
            tries++;
            var popup = findAdultPopupUl();
            if (popup || tries > 20) {
                clearInterval(iv);
                kpDabao.forcing = false;
                cb(popup);
            }
        }, 250);
    }

    function injectDabaoItem(popupUl) {
        if (!popupUl) return false;
        if (popupUl.querySelector('[data-kp-dabao-item]')) return true;
        var kids = popupUl.querySelectorAll(':scope > li');
        var tpl = null;
        for (var i = 0; i < kids.length; i++) {
            if (/ant-menu-item-only-child/.test(kids[i].className)) { tpl = kids[i]; break; }
        }
        if (!tpl) return false;
        var li = tpl.cloneNode(true);
        li.setAttribute('data-kp-dabao-item', '1');
        li.removeAttribute('id');
        var a = li.querySelector('a');
        if (a) {
            a.setAttribute('href', '/browse/adult?kp=dabao');
            a.setAttribute('target', '_self');
            a.textContent = '大包';
        } else {
            li.textContent = '大包';
        }
        popupUl.appendChild(li);
        return true;
    }

    function watchAdultPopupAppear() {
        if (kpDabao.bodyWatch || !window.MutationObserver || !document.body) return;
        kpDabao.bodyWatch = true;
        // antd 弹层 portal 直接挂在 body 下 → 只监听 body 一级 childList，开销极小
        new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var nodes = muts[i].addedNodes;
                for (var j = 0; j < nodes.length; j++) {
                    var n = nodes[j];
                    if (n.nodeType !== 1) continue;
                    var isPopup = (n.className && String(n.className).indexOf('ant-menu-submenu-popup') !== -1) ||
                        (n.querySelector && n.querySelector('.ant-menu-submenu-popup, ul.ant-menu-vertical'));
                    if (isPopup) {
                        var ul = findAdultPopupUl();
                        if (ul && injectDabaoItem(ul)) {
                            kpDabao.popupInjected = true;
                            console.log('[馒头脚本] "大包"已注入"成人"二级菜单（弹层渲染监听）');
                        }
                    }
                }
            }
        }).observe(document.body, { childList: true });
    }

    // 弹层若挂在 body 之外的容器里，MutationObserver 会漏；低频轮询兜底，注入成功后自停
    function startPopupPoller() {
        if (kpDabao.pollTimer || kpDabao.popupInjected) return;
        var ticks = 0;
        kpDabao.pollTimer = setInterval(function () {
            ticks++;
            // 弹层一直不出现就别永远轮询（最多 2 分钟），之后交给 body 的渲染监听接管
            if (kpDabao.popupInjected || ticks > 80) {
                clearInterval(kpDabao.pollTimer); kpDabao.pollTimer = null; return;
            }
            var ul = findAdultPopupUl();
            if (ul && injectDabaoItem(ul)) {
                kpDabao.popupInjected = true;
                clearInterval(kpDabao.pollTimer); kpDabao.pollTimer = null;
                console.log('[馒头脚本] "大包"已注入"成人"二级菜单（轮询兜底）');
            }
        }, 1500);
    }

    function mountPopupDabao() {
        if (!CONFIG.dabao.popupMenu) return;
        watchAdultPopupAppear();
        var existing = findAdultPopupUl();
        if (existing && injectDabaoItem(existing)) {
            kpDabao.popupInjected = true;
            console.log('[馒头脚本] "大包"已注入"成人"二级菜单（现有弹层）');
        }
        if (kpDabao.popupInjected) {
            var ul = findAdultPopupUl();
            if (ul && !ul.querySelector('[data-kp-dabao-item]')) injectDabaoItem(ul);
            return;
        }
        startPopupPoller();
        // 兜底：主动合成一次 hover 钓弹层；失败也没关系，监听器/轮询会在用户真正 hover 时注入
        forceAdultPopup(function (popup) {
            if (popup && injectDabaoItem(popup)) {
                kpDabao.popupInjected = true;
                console.log('[馒头脚本] "大包"已注入"成人"二级菜单（合成hover）');
            } else {
                console.log('[馒头脚本] 弹层暂未就绪，已挂监听——首次悬停"成人"时自动注入"大包"');
            }
        });
    }

    // ---- ?kp=dabao 独立页面模式 ----
    function kpModeActive() { return /[?&]kp=dabao/.test(location.search); }

    function hideNativeList() {
        document.querySelectorAll('.ant-spin-container').forEach(function (el) { el.style.display = 'none'; });
        document.querySelectorAll('.ant-pagination').forEach(function (el) { el.style.display = 'none'; });
    }

    // 站内点菜单走 pushState，不触发 popstate；不恢复的话整个列表会一直空白
    function restoreNativeList() {
        document.querySelectorAll('.ant-spin-container, .ant-pagination').forEach(function (el) { el.style.display = ''; });
        var b = document.getElementById('kp-dabao-page');
        if (b) b.remove();
        kpDabao.busy = false;
    }

    function syncKpMode() {
        if (location.href === lastHref) return;
        lastHref = location.href;
        if (kpModeActive()) {
            try { startKpPage(); } catch (e) { console.log('[馒头脚本] kp页切换异常：', e.message); }
        } else {
            restoreNativeList();
        }
    }

    function kpThumbUrl(it) {
        try {
            var arr = it.imageList || [];
            return (arr && arr.length) ? arr[0] : '';
        } catch (e) { return ''; }
    }

    function kpRowHtml(it) {
        var id = getItemId(it), gb = getItemSizeGB(it), tm = itemTime(it), nf = +(it.numfiles || 0);
        var thumb = kpThumbUrl(it);
        var safeId = escHtml(String(id || ''));
        var safeThumb = escHtml(thumb);
        var labels = '';
        try {
            var lab = [].concat(it.labels || [], it.labelsNew || []).join(' ');
            if (/free/i.test(lab)) labels = '<span style="background:#16a34a;color:#fff;border-radius:4px;padding:1px 6px;font-size:11px;margin-left:8px;vertical-align:middle;">FREE</span>';
        } catch (e) {}
        var sub = it.smallDescr ? '<div style="color:#8a8a8a;font-size:12px;margin-top:4px;">' + escHtml(String(it.smallDescr).slice(0, 120)) + '</div>' : '';
        var box = CONFIG.thumbMaxHeight + 20;
        return '<tr style="border-bottom:1px solid rgba(128,128,128,.18);">' +
            '<td style="padding:10px 8px;width:' + box + 'px;">' +
            (thumb
                ? '<a href="/detail/' + safeId + '" target="_blank"><img src="' + safeThumb + '" loading="lazy" decoding="async" style="max-width:' + CONFIG.thumbMaxHeight + 'px;max-height:' + CONFIG.thumbMaxHeight + 'px;object-fit:contain;display:block;border-radius:6px;"></a>'
                : '<div style="width:180px;height:110px;background:rgba(128,128,128,.1);border-radius:6px;"></div>') +
            '</td>' +
            '<td style="padding:10px 12px;vertical-align:top;">' +
            '<a href="/detail/' + safeId + '" target="_blank" style="color:inherit;text-decoration:none;font-weight:600;">' + escHtml(getItemName(it)) + '</a>' + labels + sub +
            '</td>' +
            '<td style="padding:10px 8px;color:#9a9a9a;white-space:nowrap;">' + (gb ? gb.toFixed(1) + ' GB' : '') + '</td>' +
            '<td style="padding:10px 8px;color:#9a9a9a;white-space:nowrap;">' + (nf ? nf + ' 文件' : '') + '</td>' +
            '<td style="padding:10px 8px;color:#9a9a9a;white-space:nowrap;">' + (tm ? new Date(tm).toLocaleDateString() : '') + '</td></tr>';
    }

    // 增量采集：成功才推进页码；连续失败到阈值就停，等"继续采集"按钮
    async function collectNextServerPage() {
        var t = kpApp.searchTemplate;
        if (!t) { await waitUntil(function () { return !!kpApp.searchTemplate; }, 12000); t = kpApp.searchTemplate; }
        var cap = kpScanCap();
        if (!t || kpDabao.halted || kpDabao.scannedUpTo >= cap) return;
        var tpl;
        try { tpl = JSON.parse(t.body); } catch (e) { return; }
        var pageNo = kpDabao.scannedUpTo + 1;
        renderKpPage('正在采集服务器第 ' + pageNo + ' 页…', true);
        var added = 0, got = 0, ok = false, lastErr = '';
        var myEpoch = kpDabao.epoch;   // 重扫/退出会递增，旧请求不再写回
        kpDabao.authFailed = false;
        for (var attempt = 0; attempt < 2 && !ok; attempt++) {
            try {
                var resp = await fetchSearchPage(tpl, pageNo);
                if (myEpoch !== kpDabao.epoch) return;   // 已被重扫/退出作废，丢弃结果
                var items = extractItems(resp);
                got = items.length;
                items.forEach(function (it) {
                    var key = getItemId(it) || getItemName(it);
                    if (!key || kpDabao.seen[key]) return;
                    kpDabao.seen[key] = 1;
                    if (itemHitsDabao(it)) { kpDabao.results.push(it); added++; }
                });
                var pi = pageInfoOf(resp);
                if (pi.pageNumber && pi.pageNumber !== pageNo) {
                    console.warn('[馒头脚本] 翻页没生效：请求第' + pageNo + '页，响应是第' + pi.pageNumber + '页');
                }
                ok = true;
            } catch (e) {
                lastErr = e.message;
                console.log('[馒头脚本] 大包采集第' + pageNo + '页失败(第' + (attempt + 1) + '次)：', e.message);
                // 登录失效 / 被风控拒绝是确定性失败，重试只会继续撞，直接停
                if (/^http\s+(401|403)/.test(lastErr)) { kpDabao.authFailed = true; break; }
                if (attempt === 0) await wait(800 * (attempt + 1));
            }
        }
        if (myEpoch !== kpDabao.epoch) return;   // 等待重试期间被作废
        if (ok) {
            kpDabao.scannedUpTo = pageNo;
            kpDabao.seedCount += got;
            kpDabao.consecFails = 0;
            kpDabao.sortDirty = true;
            // 连续 3 页一条种子都没有 = 站点到头了，停下并明确提示，别再往后翻
            kpDabao.emptyPages = got === 0 ? kpDabao.emptyPages + 1 : 0;
            if (kpDabao.emptyPages >= 3) {
                kpDabao.exhausted = true;
                kpDabao.halted = true;
                console.log('[馒头脚本] 连续 3 页无数据，已采到站点末尾（第 ' + pageNo + ' 页）。');
            }
            saveKpState();
        } else {
            // 不推进页码，这一页的数据不会永久丢
            kpDabao.consecFails = kpDabao.authFailed ? CONFIG.dabao.failThreshold : kpDabao.consecFails + 1;
            if (kpDabao.consecFails >= CONFIG.dabao.failThreshold) {
                kpDabao.halted = true;
                console.log('[馒头脚本] ' + (kpDabao.authFailed ? '登录失效或被拒绝(401/403)' : '连续 ' + kpDabao.consecFails + ' 次失败') +
                    '，已自动停止。最后错误：' + lastErr);
            }
        }
        console.log('[馒头脚本] 服务器第' + pageNo + '页：获取' + got + '条，命中大包' + added + '条' + (ok ? '' : '（采集失败，页码未推进）'));
        await wait(300);
        if (ok && CONFIG.dabao.kpDelay > 0) {
            await jitterWait(CONFIG.dabao.kpDelay, Math.min(CONFIG.dabao.pageJitter, 600));
        }
    }

    // noAuto=true：只刷新状态，不再触发新一轮采集（采集函数自己调它时用）
    function renderKpPage(msg, noAuto) {
        var box = document.getElementById('kp-dabao-page');
        if (!box) return;
        // 只在数据变了才排：旧版每刷一次状态就全量排一遍
        if (kpDabao.sortDirty) {
            kpDabao.results.sort(function(a, b) {
                var ta = itemTime(a), tb = itemTime(b);
                if (tb !== ta) return tb - ta;
                return (getItemId(b) || 0) - (getItemId(a) || 0);
            });
            kpDabao.sortDirty = false;
        }
        var ps = CONFIG.dabao.kpPageSize || 20;
        var cap = kpScanCap();
        var q = String(kpDabao.filter || '').trim().toLowerCase();
        // 先按排除词过一遍，再看搜索词；baseTotal 用排除后的数量，避免翻到空页
        var base = kpDabao.results.filter(function (it) { return !nameIsExcluded(getItemName(it)); });
        var baseTotal = base.length;
        var pool = q ? base.filter(function (it) {
            return (String(getItemName(it)) + ' ' + String(it.smallDescr || '')).toLowerCase().indexOf(q) !== -1;
        }) : base;
        var shown = pool.length;
        var start = (kpDabao.page - 1) * ps;
        var slice = pool.slice(start, start + ps);
        // 过滤模式只做前端分页，不再触发采集
        var haveThisPage = q ? true : (baseTotal >= kpDabao.page * ps);
        var status = kpDabao.exhausted ? '已采到站点末尾（连续空页），后面没有更多种子了' :
            (kpDabao.halted ? '采集已自动停止：服务器连续拒绝请求（疑似登录失效或触发风控）——重新登录后点【继续采集】' :
            (msg || ('已采集服务器 ' + kpDabao.scannedUpTo + '/' + cap + ' 页 · 累计命中 ' + baseTotal + ' 条大包' +
                (kpDabao.resumed ? ' · 已恢复上次进度' : '') +
                ' · 规则: ' + CONFIG.dabao.mode +
                ' · ' + CONFIG.dabao.keywords.length + '关键词 或 ≥' + CONFIG.dabao.minSizeGB + 'GB且≥' + CONFIG.dabao.minNumFiles + '文件' +
                (CONFIG.dabao.excludeKeywords.length ? ' · 排除' + CONFIG.dabao.excludeKeywords.length + '词' : ''))));
        var btnCss = 'cursor:pointer;padding:4px 10px;border:1px solid rgba(128,128,128,.45);border-radius:6px;background:transparent;color:inherit;font-size:12px;';
        var html = '<div style="display:flex;align-items:center;gap:14px;margin:8px 0 12px;flex-wrap:wrap;">' +
            '<b style="color:#00f3ff;font-size:15px;">大包 · 全分区</b>' +
            '<span style="color:#8a8a8a;font-size:12px;">' + status + '</span>' +
            '<a href="/browse/adult" style="margin-left:auto;color:#8a8a8a;font-size:12px;">✕ 退出大包模式</a></div>';
        html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">' +
            '<input data-kp-filter type="text" value="' + escHtml(String(kpDabao.filter || '')) + '" placeholder="在已采集结果里筛标题…" ' +
            'style="min-width:220px;padding:4px 10px;border:1px solid rgba(128,128,128,.45);border-radius:6px;background:transparent;color:inherit;font-size:12px;">' +
            '<span style="color:#8a8a8a;font-size:12px;">' + (q ? '筛出 ' + shown + ' 条' : '') + '</span>' +
            '<button data-kp-copy type="button" style="' + btnCss + '">复制本页标题</button>' +
            '<button data-kp-rescan type="button" style="' + btnCss + '">重新扫描</button>' +
            '</div>';
        if (kpDabao.justDone && Date.now() - kpDabao.justDone < 4000) {
            html += '<div class="kp-collect-box kp-collect-done">✓ 第 ' + kpDabao.page + ' 页采集完成，共 ' + baseTotal + ' 条大包</div>';
        }
        html += '<table style="width:100%;border-collapse:collapse;">' + slice.map(kpRowHtml).join('') + '</table>';
        if (kpDabao.busy) {
            var need = kpDabao.page * ps;
            var pct = need > 0 ? Math.min(100, Math.round(baseTotal / need * 100)) : 0;
            html += '<div class="kp-collect-box"><span class="kp-spin"></span>' +
                '<span>正在采集第 ' + kpDabao.page + ' 页 · 已扫 ' + kpDabao.scannedUpTo + ' 页 · 命中 ' + baseTotal + '/' + need + '</span>' +
                '<span class="kp-progress"><i style="width:' + pct + '%"></i></span>' +
                '<span>' + pct + '%</span></div>';
        } else if (!noAuto && !q && !haveThisPage && kpScanCap() < KP_MAX_SCAN_PAGES && !kpDabao.halted) {
            // 不再要求 scannedUpTo < cap：扫满上限后仍要自动续采，否则第3页起必须手点
            kpDabao.busy = true;
            renderKpPage('正在采集大包凑满第 ' + kpDabao.page + ' 页…');
            (async function () {
                var myEpoch = kpDabao.epoch;
                var stall = 0;
                try {
                    while (kpDabao.results.length < kpDabao.page * ps &&
                           kpScanCap() < KP_MAX_SCAN_PAGES && !kpDabao.halted && kpDabao.epoch === myEpoch) {
                        // 到上限但还不够：先放宽再采。放宽必须发生在 await 之前，否则循环进不来
                        if (kpDabao.scannedUpTo >= kpScanCap()) {
                            kpDabao.runtimeCap = Math.min(KP_MAX_SCAN_PAGES, kpScanCap() + 20);
                        }
                        var before = kpDabao.scannedUpTo;
                        await collectNextServerPage();
                        // 失败(页码没推进)不退出：内部会重试并在连续失败时熔断。
                        // 只有"始终拿不到模板/参数"这种确定性空转才连续多次后停，避免死循环。
                        stall = (kpDabao.scannedUpTo === before) ? stall + 1 : 0;
                        if (stall >= 5) break;
                    }
                } finally {
                    kpDabao.busy = false;
                    kpDabao.justDone = Date.now();
                    renderKpPage();
                    // 4 秒后清掉完成提示，避免一直挂着
                    setTimeout(function () {
                        if (kpDabao.justDone && Date.now() - kpDabao.justDone >= 3800) renderKpPage(undefined, true);
                    }, 4000);
                }
            })();
        } else if (!haveThisPage) {
            html += '<div style="padding:14px;color:#8a8a8a;">已扫到上限 ' + cap + ' 页（实际取回 ' + kpDabao.seedCount + ' 条种子），共命中 ' + baseTotal + ' 条。到头了，没有更多大包。</div>';
        }
        var canPrev = kpDabao.page > 1;
        // 未熔断就永远给「下一页」：不够数据时由 renderKpPage 自动接着采，不再因到上限直接藏按钮
        var canNext = !kpDabao.halted && (q ? shown > start + ps : true);
        if (canPrev || canNext || kpDabao.halted) {
            html += '<ul style="margin:16px 0;display:flex;gap:8px;list-style:none;flex-wrap:wrap;">';
            if (canPrev) html += '<li data-kp-go="prev" style="cursor:pointer;padding:2px 12px;border:1px solid rgba(128,128,128,.45);border-radius:6px;color:inherit;">← 上一页</li>';
            html += '<li style="padding:2px 9px;color:#00f3ff;">第 ' + kpDabao.page + ' 页（每页 ' + ps + ' 个大包）</li>';
            if (kpDabao.halted && !kpDabao.exhausted) html += '<li data-kp-go="resume" style="cursor:pointer;padding:2px 12px;border:1px solid #f59e0b;border-radius:6px;color:#b45309;">继续采集（已重新登录）</li>';
            if (canNext && !kpDabao.exhausted) html += '<li data-kp-go="next" style="cursor:pointer;padding:2px 12px;border:1px solid rgba(128,128,128,.45);border-radius:6px;color:inherit;">下一页 →</li>';
            html += '</ul>';
        }
        box.innerHTML = html;
        box.querySelectorAll('[data-kp-go]').forEach(function (li) {
            li.addEventListener('click', function (e) {
                e.preventDefault(); e.stopPropagation();
                var go = li.getAttribute('data-kp-go');
                if (go === 'prev' && kpDabao.page > 1) kpDabao.page--;
                if (go === 'next') kpDabao.page++;
                if (go === 'resume') {
                    kpDabao.halted = false;
                    kpDabao.consecFails = 0;
                    kpDabao.authFailed = false;
                    kpApp.searchTemplate = null;   // 重新登录后让站点请求刷新模板
                }
                try {
                    var u = new URL(location.href);
                    u.searchParams.set('kp', 'dabao');
                    u.searchParams.set('page', kpDabao.page);
                    history.pushState({}, '', u.pathname + u.search);
                    lastHref = location.href;      // 自己的翻页不用再触发一次 sync
                } catch (err) {}
                renderKpPage();
            });
        });
        // 结果筛选：只翻已采集到的数据，不发新请求
        var filterEl = box.querySelector('[data-kp-filter]');
        if (filterEl) {
            var fTimer = null;
            filterEl.addEventListener('input', function () {
                var v = this.value;
                clearTimeout(fTimer);
                fTimer = setTimeout(function () {
                    kpDabao.filter = v;
                    kpDabao.page = 1;
                    renderKpPage(undefined, true);
                    var again = document.querySelector('#kp-dabao-page [data-kp-filter]');
                    if (again) {
                        again.focus();
                        try { again.setSelectionRange(again.value.length, again.value.length); } catch (e) {}
                    }
                }, 220);
            });
        }
        box.querySelectorAll('[data-kp-copy]').forEach(function (btn) {
            btn.addEventListener('click', function (e) {
                e.preventDefault(); e.stopPropagation();
                var lines = (q ? pool : pool.slice(start, start + ps)).map(function (it) {
                    return getItemName(it);
                }).join('\n');
                copyText(lines);
                btn.textContent = '已复制';
                setTimeout(function () { btn.textContent = '复制本页标题'; }, 1500);
            });
        });
        box.querySelectorAll('[data-kp-rescan]').forEach(function (btn) {
            btn.addEventListener('click', function (e) {
                e.preventDefault(); e.stopPropagation();
                clearKpState();
                renderKpPage();
            });
        });
    }

    function startKpPage() {
        if (!kpModeActive()) return;
        // 只在本次页面生命周期第一次进入时恢复进度，避免来回切标签把状态覆盖掉
        if (!kpDabao.loaded) {
            kpDabao.loaded = true;
            loadKpState();
        }
        var pg = +(new URLSearchParams(location.search).get('page') || 1);
        kpDabao.page = (isFinite(pg) && pg >= 1) ? Math.min(1000, Math.floor(pg)) : 1;
        hideNativeList();
        var box = document.getElementById('kp-dabao-page');
        if (!box) {
            box = document.createElement('div');
            box.id = 'kp-dabao-page';
            var anchor = document.querySelector('div.ant-spin-container') || document.querySelector('.app-content__inner');
            if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor);
            else document.body.appendChild(box);
        }
        renderKpPage();
    }
    // ============================================================
    // 7. 创建UI元素
    // ============================================================
    function createLink(text, url, styles) {
        var el = document.createElement('a');
        el.textContent = text;
        el.href = url;
        el.target = '_blank';
        if (styles) el.style.cssText = styles;
        return el;
    }

    function createButton(text, className) {
        var btn = document.createElement('button');
        btn.textContent = text;
        btn.className = className || 'ant-btn css-n9csir ant-btn-default ant-btn-sm';
        return btn;
    }

    // ============================================================
    // 8. API拦截器：XHR 和 fetch 两条通道都接，站点换请求方式也不会整套静默失效
    // ============================================================
    var apiHandlers = {};
    var SNIFF_PATHS = ['/api/menu/list', '/api/torrent/getCategoryData', '/api/system/promotion/rules'];
    var kpDiag = { xhrTargets: 0, fetchTargets: 0, tplHits: 0, respHits: 0, err: '' };

    function captureSearchTemplate(url, body, headers) {
        kpApp.searchTemplate = { url: url, body: body, headers: headers || {} };
    }

    // 站点若把 XHR 设成 responseType='json'，response 是对象，旧版 JSON.parse 会全抛且没日志
    function responseTextOf(xhr) {
        try {
            var rt = xhr.responseType;
            if (rt && rt !== 'text' && rt !== '') {
                var r = xhr.response;
                return typeof r === 'string' ? r : (r ? JSON.stringify(r) : '');
            }
            return xhr.responseText;
        } catch (e) {
            try { return typeof xhr.response === 'string' ? xhr.response : ''; } catch (e2) { return ''; }
        }
    }

    function dispatchApi(url, txt) {
        if (!txt) return;
        try {
            if (CONFIG.dabao.enabled && txt.length < 3000000) sniffResponseForDabao(url, txt);
        } catch (e) {}
        for (var path in apiHandlers) {
            if (url.indexOf(path) !== -1) {
                try { apiHandlers[path](txt); }
                catch (e) { console.log('[馒头脚本] 处理接口异常：', path, e.message); }
            }
        }
    }

    function needsIntercept(url) {
        for (var path in apiHandlers) {
            if (url.indexOf(path) !== -1) return true;
        }
        for (var i = 0; i < SNIFF_PATHS.length; i++) {
            if (url.indexOf(SNIFF_PATHS[i]) !== -1) return true;
        }
        return false;
    }

    // @grant 下脚本跑在沙箱里，改自己作用域的 XHR 原型不一定能影响页面。
    // 沙箱 window 和页面真实 window 各装一遍，用 __kpHooked 防重复。
    function installXhrHook(target) {
        if (!target || !target.XMLHttpRequest || !target.XMLHttpRequest.prototype) return;
        var P = target.XMLHttpRequest.prototype;
        if (P.__kpHooked) return;
        P.__kpHooked = true;
        var oOpen = P.open, oSend = P.send, oSet = P.setRequestHeader;

        P.open = function(method, url) {
            this._kpUrl = url;
            return oOpen.apply(this, arguments);
        };

        P.send = function(body) {
            try {
                if (this._kpUrl && this._kpUrl.indexOf('/api/torrent/search') !== -1 &&
                    typeof body === 'string' && body.length > 0) {
                    captureSearchTemplate(new URL(this._kpUrl, location.href).href, body, this._kpHeaders || {});
                    kpDiag.tplHits++;
                }
            } catch (e) {}
            this.addEventListener('load', function() {
                if (this.readyState === 4 && this.status === 200) {
                    kpDiag.respHits++;
                    dispatchApi(this._kpUrl || '', responseTextOf(this));
                }
            });
            return oSend.apply(this, arguments);
        };

        P.setRequestHeader = function(k, v) {
            try {
                this._kpHeaders = this._kpHeaders || {};
                this._kpHeaders[k] = v;
            } catch (e) {}
            return oSet.apply(this, arguments);
        };
        kpDiag.xhrTargets++;
    }

    function installFetchHook(target) {
        if (!target || typeof target.fetch !== 'function' || target.__kpFetchHooked) return;
        target.__kpFetchHooked = true;
        kpDiag.fetchTargets++;
        var orig = target.fetch;
        target.fetch = function(input, init) {
            try {
                // 脚本自己回放搜索页的请求，不要再当成站点请求处理一遍
                if (init && init.__kpInternal) return orig.apply(this, arguments);
                var url = typeof input === 'string' ? input : (input && input.url) || '';
                var body = init && init.body;
                if (url.indexOf('/api/torrent/search') !== -1 && typeof body === 'string' && body.length) {
                    captureSearchTemplate(new URL(url, location.href).href, body, headersFrom(init, input));
                    kpDiag.tplHits++;
                }
                if (needsIntercept(url)) {
                    return orig.apply(this, arguments).then(function(res) {
                        if (res && res.status === 200) {
                            try {
                                res.clone().text().then(function(txt) {
                                    kpDiag.respHits++;
                                    dispatchApi(url, txt);
                                }).catch(function() {});
                            } catch (e) {}
                        }
                        return res;
                    });
                }
            } catch (e) {}
            return orig.apply(this, arguments);
        };
    }
    installXhrHook(window);
    installFetchHook(window);
    try {
        if (typeof unsafeWindow !== 'undefined' && unsafeWindow !== window) {
            installXhrHook(unsafeWindow);
            installFetchHook(unsafeWindow);
        }
    } catch (e) { kpDiag.err = e.message; }

    // 真机自检角标：不打开控制台也能确认脚本到底有没有在这个页面跑
    function renderDiag() {
        if (!CONFIG.diag) return;
        try {
            var el = document.getElementById('kp-diag-badge');
            if (!el) {
                el = document.createElement('a');
                el.id = 'kp-diag-badge';
                el.setAttribute('href', '#');
                el.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;' +
                    'padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.82);color:#0ff;' +
                    'font:11px/1.4 monospace;white-space:pre;text-decoration:none;';
                el.addEventListener('click', function (e) {
                    e.preventDefault();
                    el.style.display = 'none';
                });
                (document.body || document.documentElement).appendChild(el);
            }
            if (el.style.display === 'none') return;
            var thumbs = document.querySelectorAll('img.torrent-list__thumbnail').length;
            var rows = document.querySelectorAll('div.ant-spin-container table tbody tr').length;
            var menu = document.querySelectorAll('[data-kp-dabao-item]').length;
            el.textContent = 'KP 0.18.0 list=' + (IS_BROWSE_LIST ? 1 : 0) +
                ' path=' + window.location.pathname +
                ' img=' + thumbs + ' rows=' + rows +
                ' tpl=' + (kpApp.searchTemplate ? 1 : 0) + ' menu=' + menu +
                ' xhr=' + kpDiag.xhrTargets + ' fetch=' + kpDiag.fetchTargets +
                ' tplHit=' + kpDiag.tplHits + ' resp=' + kpDiag.respHits +
                (window.location.host.indexOf('javlibrary') !== -1 ? ' ' + kpPrevDiag : '') +
                (kpDiag.err ? ' err=' + kpDiag.err : '');
        } catch (e) {}
    }

    // ============================================================
    // 9. 行增强公共逻辑（列表页 / 演员页共用）
    // ============================================================
    function enhanceRow(row, imgCol, titleColIdx, getIdByIndex) {
        // 站点 SPA 会复用同一批 tr，重复增强会叠加点击/悬停监听（点一次开多个标签）
        if (row.__kpEnhanced) return;
        var img = row.querySelector('td:nth-of-type(' + imgCol + ') img.torrent-list__thumbnail');
        if (!img) return;
        row.__kpEnhanced = true;

        img.addEventListener('click', function(e) {
            e.stopPropagation();
            var id = getIdByIndex();
            if (id) window.open('https://' + CURRENT_HOST + '/detail/' + id, '_blank');
        }, true);

        var mask = row.querySelector('td:nth-of-type(' + imgCol + ') div.ant-image-mask');
        if (mask) mask.remove();

        if (titleColIdx === null) return;

        var titleCol = row.querySelector('td:nth-of-type(' + titleColIdx + ')');
        if (!titleCol) return;

        var titles = titleCol.querySelectorAll(
            'span.ant-typography-ellipsis-single-line, span.ant-typography[class*="text-ellipsis"]');
        // v3.3：新版flex布局下任何展开标题的样式改写都会导致宽度塌缩逐字换行，放弃强制展开

        if (titles.length) {
            var rowCode = extractCode(titles[0].innerText);
            if (rowCode) setupVideoPreview(titles[0], img);

            if (!titleCol.querySelector('.trans-container')) {
                var link = titles[0].closest('a');
                if (link) {
                    var wrapper = document.createElement('div');
                    wrapper.className = 'trans-container';
                    wrapper.style.marginTop = '2rem';

                    var btn = createButton('翻 译');
                    btn.onclick = async function() {
                        var self = this;
                        self.disabled = true;
                        self.textContent = '翻译中…';
                        try {
                            var text = titles[0].querySelector('strong') ? titles[0].querySelector('strong').innerText : '';
                            if (titles.length > 1) {
                                text += ' ||| ' + (titles[1].innerText || '');
                            }
                            var result = await translateText(text);
                            // 失败时保留按钮可重试，旧版会把按钮一起冲掉、只能刷新页面
                            if (!result || result === '翻译失败') {
                                self.disabled = false;
                                self.textContent = '重试翻译';
                                return;
                            }
                            // 翻译结果来自外部文本，别直接塞 innerHTML
                            wrapper.innerHTML = String(result).split('|||').map(escHtml).join('<br />');
                        } catch (e) {
                            self.disabled = false;
                            self.textContent = '重试翻译';
                            console.log('[馒头脚本] 翻译异常：', e.message);
                        }
                    };

                    if (!rowCode) {
                        var kw1 = (titles[0].innerText || '').trim().slice(0, 12);
                        if (kw1.length >= 4) wrapper.appendChild(createLink('🔍Jable标题搜索 ', 'https://jable.tv/search/' + encodeURIComponent(kw1) + '/', 'color:#880000;font-size:12px;'));
                    }
                    wrapper.appendChild(btn);
                    link.parentNode.appendChild(wrapper);
                }
            }
        }
    }

    // ============================================================
    // 10. 列表页处理
    // ============================================================
    async function processListPage(response) {
        // 站点列表页可能挂在根路径，别再用 '/browse/adult' 硬卡
        var lp = window.location.pathname;
        if (/\/detail\//.test(lp) || /\/showcaseDetail/.test(lp)) return;

        var data;
        try { data = JSON.parse(response); } catch (e) { return; }
        if (!data || data.code !== '0') return;

        var container = document.querySelector('.app-content__inner');
        if (container) container.style.maxWidth = '2160px';
        var container2 = document.querySelector('div.app-content__inner div.mx-auto');
        if (container2) container2.style.maxWidth = '100%';

        var isOb = CURRENT_HOST === 'ob.m-team.cc';
        var imgCol = isOb ? 2 : 1;
        var titleCol = isOb ? 3 : 1;

        var th = document.querySelector('div.ant-spin-container table thead tr th:nth-of-type(' + imgCol + ')');
        if (th) th.style.width = '600px';

        var pageSize = +(data.data.pageSize || 0);
        var total = +(data.data.total || 0);
        // 空结果时旧的放行条件要求 rows.length>0，永远不成立，白等 15 秒
        if (total === 0) {
            guardThumbs();
            onListRefreshed([]);
            return;
        }
        await waitUntil(function() {
            var rows = document.querySelectorAll('div.ant-spin-container table tbody tr');
            return rows.length === pageSize || (total < pageSize && rows.length === total && rows.length > 0);
        }, 15000);

        document.querySelectorAll('div.ant-spin-container table div.trans-container')
            .forEach(function(el) { el.remove(); });

        var rows = document.querySelectorAll('div.ant-spin-container table tbody tr');
        var items = data.data.data || [];
        rows.forEach(function(row, idx) {
            row.__kpRowIdx = idx;   // 行节点被 SPA 复用时索引会变，闭包读当前值
            row.__kpRowItems = items;
            enhanceRow(row, imgCol, titleCol, function() {
                var i = row.__kpRowIdx;
                var item = row.__kpRowItems && row.__kpRowItems[i];
                return item && item.id;
            });
        });

        guardThumbs();
        onListRefreshed(data.data.data || []);
    }

    // ============================================================
    // 11. 详情页处理
    // ============================================================
    function processDetailPage(response) {
        if (window.location.href.indexOf('/detail/') === -1) return;

        var data;
        try { data = JSON.parse(response); } catch (e) { return; }
        if (!data || data.code !== '0') return;

        setTimeout(function() {
            document.querySelectorAll('.ant-image-img.\\!max-w-600').forEach(function(el) {
                el.classList.remove('!max-w-600');
            });

            var images = data.data.picData ? data.data.picData.split(',') : [];
            var enlarged = false;

            images.forEach(function(url) {
                var img = document.querySelector('img[src="' + url + '"]');
                if (!img) return;
                img.setAttribute('decoding', 'async');
                if (!enlarged) {
                    var grid = img.closest('.grid');
                    if (grid) grid.classList.remove('grid');
                    enlarged = true;
                }
                var largeUrl = url.replace(/([^\/]+?)(-)(\d+\.\w+)$/, function(_, p1, p2, p3) {
                    return p1 + 'jp' + p2 + p3;
                });
                // 站点改了大图命名规则时别让图片整片空白，加载失败就退回原图
                if (largeUrl !== url) {
                    img.onerror = function () { this.onerror = null; this.src = url; };
                }
                img.src = largeUrl;

                var mask = img.parentElement ? img.parentElement.querySelector('.ant-image-mask') : null;
                if (mask) mask.remove();

                var wrapper = img.closest('.ant-image');
                if (wrapper) wrapper.style.pointerEvents = 'none';
            });
        }, 1000);
    }

    // ============================================================
    // 12. 演员列表处理
    // ============================================================
    async function processShowcasePage(response) {
        if (window.location.href.indexOf('/showcaseDetail') === -1) return;

        var data;
        try { data = JSON.parse(response); } catch (e) { return; }
        if (!data || data.code !== '0') return;

        var container = document.querySelector('.app-content__inner');
        if (container) container.style.maxWidth = '2160px';
        var container2 = document.querySelector('div.app-content__inner div.mx-auto');
        if (container2) container2.style.maxWidth = '100%';

        var th = document.querySelector('div.ant-spin-container table thead tr th:nth-of-type(2)');
        if (th) th.style.width = '600px';

        var expect = data.data.list ? data.data.list.length : 0;
        await waitUntil(function() {
            var rows = document.querySelectorAll('div.ant-spin-container table tbody tr');
            return rows.length === expect;
        }, 15000);

        var rows = document.querySelectorAll('div.ant-spin-container table tbody tr');
        var list = data.data.list || [];
        rows.forEach(function(row, idx) {
            row.__kpRowIdx = idx;
            row.__kpRowItems = list;
            enhanceRow(row, 2, CURRENT_HOST === 'ob.m-team.cc' ? null : 1, function() {
                var item = row.__kpRowItems && row.__kpRowItems[row.__kpRowIdx];
                return item && item.id;
            });
        });

        guardThumbs();
        onListRefreshed(data.data.list || []);
    }

    // ============================================================
    // 13. 注册API处理器
    // ============================================================
    apiHandlers['/api/torrent/search'] = processListPage;
    apiHandlers['/api/dmm/showcase/fetchList'] = processShowcasePage;
    apiHandlers['/api/dmm/dmmInfo'] = processDetailPage;

    apiHandlers['/api/menu/list'] = function (response) {
        try {
            var j = JSON.parse(response);
            var hit = deepFindLabel(j, '大包');
            if (hit) {
                kpApp.origCatPath = hit;
                var cid = findCatIdNearLabel(j, '大包');
                console.log('[馒头脚本] menu/list 里发现"大包"！路径：', JSON.stringify(hit), 'catId:', cid);
                if (cid) trySetDabaoPageUrl(cid, 'menu/list');
            } else {
                console.log('[馒头脚本] menu/list 全量菜单树确认无"大包"——原分类已被后端移除，走关键词页面方案。');
            }
        } catch (e) {}
    };

    // 限免规则处理：被动拦截接口和主动探测都走这里
    function applyPromotionRules(rules) {
        if (!CONFIG.freeRemind.enabled || !rules || !rules.length) return false;
        var endTs = 0;
        rules.forEach(function (r) {
            var t = parseTs(r.promotionEndTime || r.endTime || r.endAt || r.validEndTime ||
                (r.promotion && (r.promotion.endTime || r.promotion.endAt)));
            if (t && (!endTs || t < endTs)) endTs = t;
        });
        kpApp.freeStatus = {
            on: true, ratio: 1, endTs: endTs,
            count: rules.length, freeCount: rules.length, sample: rules[0], fromRules: true
        };
        ensureChipsMounted();
        renderFreeChip();
        return true;
    }

    apiHandlers['/api/system/promotion/rules'] = function (response) {
        try {
            var d = JSON.parse(response);
            var rules = d && d.data;
            if (rules && rules.length) {
                console.log('[馒头脚本] 检测到全站促销/限免规则：', rules);
                applyPromotionRules(rules);
            }
        } catch (e) {}
    };

    // 主动探测限免规则：站点不一定自己请求这个接口，等被动拦截可能永远拿不到
    var freeProbeDone = false;
    async function probeFreeRules() {
        if (freeProbeDone || !CONFIG.freeRemind.enabled || !kpApp.searchTemplate) return;
        freeProbeDone = true;
        try {
            var t = kpApp.searchTemplate;
            var headers = {};
            for (var k in (t.headers || {})) {
                if (/^(host|cookie|content-length|origin|referer)$/i.test(k)) continue;
                headers[k] = t.headers[k];
            }
            var res = await fetch(window.location.origin + '/api/system/promotion/rules', {
                method: 'GET', headers: headers, credentials: 'include', __kpInternal: true
            });
            if (!res.ok) return;
            var d = await res.json();
            var rules = d && d.data;
            if (rules && rules.length) {
                console.log('[馒头脚本] 主动探测到限免规则：', rules);
                applyPromotionRules(rules);
            }
        } catch (e) {
            freeProbeDone = false;   // 失败允许下次刷新再试
        }
    }

    apiHandlers['/api/torrent/getCategoryData'] = function(response) {
        try {
            var data = JSON.parse(response);
            var hit = deepFindLabel(data, '大包');
            if (hit) {
                kpApp.origCatPath = hit;
                var last = hit[hit.length - 1];
                if (last && last.value) kpApp.origCatName = last.value;
                console.log('[馒头脚本] 站点分类数据里检测到"大包"！路径：', JSON.stringify(hit));
                ensureChipsMounted();
            } else {
                console.log('[馒头脚本] 站点分类数据里未找到"大包"，将使用原生搜索参数回放 + 大小/关键词筛选。');
                console.log('[馒头脚本] 当前分类接口原始返回（供校准，可复制发我）：', data);
            }
        } catch (e) {}
    };

    // ============================================================
    // 14. JAV站点互联
    // ============================================================
    // 显眼的胶囊按钮条：深色半透底 + 白字，浅色/深色页面都看得见
    var XSITE_BTN_CSS = 'display:inline-block;padding:3px 10px;margin:0 4px 4px 0;' +
        'border-radius:6px;text-decoration:none;font-size:12px;font-weight:600;' +
        'color:#fff;background:rgba(20,22,26,.78);' +
        'border:1px solid rgba(255,255,255,.3);backdrop-filter:blur(6px);' +
        '-webkit-backdrop-filter:blur(6px);';

    function buildXsiteBar(links) {
        var bar = document.createElement('div');
        bar.setAttribute('data-kp-xsite-bar', '1');
        bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px;align-items:center;' +
            'margin:8px 0;z-index:99998;';
        links.forEach(function (item) {
            bar.appendChild(createLink(item[0], item[1], XSITE_BTN_CSS));
        });
        return bar;
    }

    // ============================================================
    // 13b. JAVLibrary 增强：预览图放大+灯箱 / 右侧 JavBus 种子面板
    // ============================================================
    var JAVLIB_CSS = [
        // 预览图默认放大，点击用灯箱看大图（不再跳转）
        '#video_fantorama{display:flex!important;flex-wrap:wrap;gap:6px;margin:6px 0;}',
        '#video_fantorama a{display:block!important;border:1px solid rgba(0,0,0,.15);border-radius:4px;overflow:hidden;}',
        // 双保险：样式表先给一份放大，JS 再用 !important 级 inline 覆盖原站写死尺寸
        '#video_fantorama img{width:200px!important;height:auto!important;max-width:none!important;',
        'display:block!important;cursor:zoom-in!important;}',
        '#video_jacket_img{cursor:zoom-in!important;}',
        // 灯箱
        '#kp-lightbox{position:fixed;inset:0;z-index:100003;display:none;align-items:center;',
        'justify-content:center;background:rgba(0,0,0,.88);}',
        '#kp-lightbox img{max-width:94vw;max-height:94vh;box-shadow:0 0 40px rgba(0,0,0,.6);border-radius:4px;}',
        '#kp-lightbox .kp-lb-close{position:fixed;top:12px;right:18px;color:#fff;font-size:30px;',
        'line-height:1;cursor:pointer;user-select:none;}',
        '#kp-lightbox .kp-lb-hint{position:fixed;bottom:14px;left:0;right:0;text-align:center;',
        'color:rgba(255,255,255,.6);font:12px sans-serif;}',
        // JavBus 种子面板：固定定位在详情页右侧空白处，绝不搬动原站 DOM
        // （之前用 flex 包裹把 #video_info 移出表格，视口一窄就整列竖排）
        '#kp-javbus-box{position:fixed;right:16px;top:170px;width:300px;max-width:32vw;',
        'max-height:70vh;overflow:auto;z-index:99997;box-sizing:border-box;padding:10px 12px;',
        'background:rgba(255,255,255,.96);border:1px solid #e2c9c9;border-radius:8px;color:#222;',
        'box-shadow:0 4px 18px rgba(0,0,0,.12);',
        'font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
        '#kp-javbus-box h4{margin:0 0 6px;font-size:13px;color:#8c1010;',
        'display:flex;justify-content:space-between;align-items:center;}',
        '#kp-javbus-box .kp-jb-status{font-size:11px;color:#888;font-weight:400;}',
        '#kp-javbus-box ol{margin:6px 0 0;padding-left:18px;}',
        '#kp-javbus-box li{margin:5px 0;word-break:break-all;}',
        '#kp-javbus-box .kp-mag{color:#1a5fb4;text-decoration:none;}',
        '#kp-javbus-box .kp-mag:hover{text-decoration:underline;}',
        '#kp-javbus-box .kp-copy{cursor:pointer;color:#8c1010;font-size:11px;margin-left:6px;',
        'border:1px solid #d8b4b4;border-radius:4px;padding:0 5px;}',
        '#kp-javbus-box .kp-meta{color:#888;font-size:11px;}',
        '#kp-javbus-box .kp-jb-err{color:#b00;}'
    ].join('');

    var javlibStyleInited = false;
    var lightboxInited = false;
    var javlibPreviewEnlarged = false;
    var kpPrevDiag = 'prev=?';   // 供自检角标显示放大命中情况，排查真实 DOM 用

    // 标志位一律「做成功才置」：原来先置后做，注入/挂载一旦抛错就永久不再重试
    function ensureJavlibStyles() {
        if (javlibStyleInited) return;
        try { if (kpStyle(JAVLIB_CSS)) javlibStyleInited = true; } catch (e) {}
    }

    // !important 级 inline：原站给预览图写死 width/height 或带 !important 也能压过去
    function kpImportant(el, prop, val) {
        try { el.style.setProperty(prop, val, 'important'); } catch (e) {
            try { el.style[prop] = val; } catch (e2) {}
        }
    }

    // 预览图放大：不猜容器 id。JAVLibrary 各版本/镜像的剧照区 id 不一样，
    // 实测页面里容器不是 #video_fantorama。改成按「<a> 指向图片 + 图本身是小缩略图」判定。
    function enlargeJavlibPreviews() {
        try {
            // 1) 已知容器能给布局就给（可选，找不到也不影响）
            var fan = document.getElementById('video_fantorama') ||
                document.getElementById('video_fantorama_img') ||
                document.querySelector('#video_fantorama, .fantorama, .previewthumbs, .preview-thumbs');
            if (fan) {
                kpImportant(fan, 'display', 'flex');
                kpImportant(fan, 'flex-wrap', 'wrap');
                kpImportant(fan, 'gap', '6px');
                kpImportant(fan, 'margin', '6px 0');
            }

            // 2) 全页扫描：只认「链接指向图片」或「DMM 图床」的缩略图。
            //    广告图不在 DMM 图床，且要求整页至少命中 3 张才动手，避免误伤单张图标/横幅。
            var allImgs = document.querySelectorAll('img');
            var hits = [];
            for (var i = 0; i < allImgs.length; i++) {
                var im = allImgs[i];
                if (im.id === 'video_jacket_img') continue;                 // 封面大图不动
                if (im.closest && im.closest('#video_jacket')) continue;
                if (im.closest && im.closest('#kp-lightbox')) continue;    // 灯箱自己别被改
                var a = im.closest ? im.closest('a') : null;
                var href = a ? (a.getAttribute('href') || '') : '';
                var src = im.getAttribute('src') || im.src || '';
                var linkIsImg = /\.(jpe?g|png|webp|gif)(\?|$)/i.test(href) ||
                    /pics\.dmm\.co\.jp/i.test(href);
                var srcIsThumb = /pics\.dmm\.co\.jp|\/digital\/video\//i.test(src);
                if (!linkIsImg && !srcIsThumb) continue;
                var w = im.width || im.naturalWidth || 0;
                if (w > 260) continue;                                      // 大图跳过
                hits.push(im);
            }
            if (hits.length >= 3) {
                for (var j = 0; j < hits.length; j++) {
                    kpImportant(hits[j], 'width', '200px');
                    kpImportant(hits[j], 'height', 'auto');
                    kpImportant(hits[j], 'max-width', 'none');
                    kpImportant(hits[j], 'display', 'inline-block');
                    kpImportant(hits[j], 'cursor', 'zoom-in');
                }
            }
            kpPrevDiag = 'prev=' + hits.length + '/' + allImgs.length +
                ' fan=' + (fan ? (fan.id || fan.className || 'Y') : 'N') +
                ' src=' + (hits[0] ? String(hits[0].getAttribute('src') || '').slice(0, 46) : '-');
            var jacket = document.getElementById('video_jacket_img');
            if (jacket) kpImportant(jacket, 'cursor', 'zoom-in');
        } catch (e) {}
        if (javlibPreviewEnlarged) return;
        // 预览图常异步加载，观察者挂 document 上（容器后插入也能捕获），成功后才置位
        try {
            var root = document.documentElement || document.body;
            if (root) {
                var obs = new MutationObserver(function () { enlargeJavlibPreviews(); });
                obs.observe(root, { childList: true, subtree: true });
                javlibPreviewEnlarged = true;
            }
        } catch (e) {}
    }

    function openLightbox(src) {
        var ov = document.getElementById('kp-lightbox');
        if (!ov) return;
        var img = ov.querySelector('img');
        if (img) img.src = src;
        ov.style.display = 'flex';
    }

    function attachJavlibLightbox() {
        if (lightboxInited) return;
        try {
            var ov = document.createElement('div');
            ov.id = 'kp-lightbox';
            ov.innerHTML = '<span class="kp-lb-close">×</span>' +
                '<span class="kp-lb-hint">点击空白 / 按 Esc 关闭</span><img alt="">';
            (document.body || document.documentElement).appendChild(ov);
            ov.addEventListener('click', function (e) {
                if (e.target === ov || (e.target.classList && e.target.classList.contains('kp-lb-close'))) {
                    ov.style.display = 'none';
                }
            });
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' || e.keyCode === 27) ov.style.display = 'none';
            });

            function findAnchor(el) {
                while (el && el.nodeType === 1 && el.tagName !== 'A') el = el.parentNode;
                return (el && el.tagName === 'A') ? el : null;
            }
            function isImageHref(h) {
                return /\.(jpe?g|png|webp|gif)(\?|$)/i.test(h || '') ||
                    /pics\.dmm\.co\.jp|javlibrary.*\.(jpg|png)/i.test(h || '');
            }
            // 多容器兜底：不同镜像的预览区容器 id 不一致，别只认 #video_fantorama
            function inPreviewArea(img) {
                if (!img) return false;
                if (img.id === 'video_jacket_img') return true;
                var sel = '#video_fantorama,#video_fantorama_img,.fantorama,.previewthumbs,#video_jacket';
                if (img.closest) {
                    try { if (img.closest(sel)) return true; } catch (e) {}
                }
                // 再退一步：图来自 dmm 图床，基本就是影片截图/封面
                return /pics\.dmm\.co\.jp|img\.javlibrary/i.test(img.src || img.getAttribute('src') || '');
            }
            // 事件委托：捕获阶段挂在 document 上，预览图异步加载也照样生效，不再依赖元素先存在
            document.addEventListener('click', function (e) {
                var t = e.target;
                if (!t || t.nodeType !== 1) return;
                if (t.closest && t.closest('#kp-lightbox')) return; // 灯箱内部点击交给自身关闭逻辑
                var a = (t.tagName === 'A') ? t : (t.closest ? t.closest('a') : findAnchor(t));
                var img = (t.tagName === 'IMG') ? t : (a && a.querySelector ? a.querySelector('img') : null);
                var src = null;
                if (a && isImageHref(a.getAttribute('href'))) {
                    src = a.href;                       // 链接直接指向大图，优先用大图
                } else if (img && inPreviewArea(img)) {
                    src = (a && isImageHref(a.href)) ? a.href : (img.src || img.getAttribute('data-src'));
                }
                if (src) { e.preventDefault(); e.stopPropagation(); openLightbox(src); }
            }, true);
            lightboxInited = true;                      // 全部绑成功才置位
        } catch (e) {}
    }

    // 从 JavBus 详情页 HTML 里解析 magnet 种子（按 <tr> 行去重，体积/日期取自同 row 的 <td>）
    function parseJavbusMagnets(html) {
        var out = [], seen = {}, m, trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
        while ((m = trRe.exec(html))) {
            var tr = m[1];
            var mag = tr.match(/href="(magnet:[^"]*)"/i);
            if (!mag) continue;
            var href = mag[1].replace(/&amp;/g, '&');
            if (seen[href]) continue;
            seen[href] = 1;
            var tds = [], tm, tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
            while ((tm = tdRe.exec(tr))) {
                var txt = tm[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&')
                    .replace(/\s+/g, ' ').trim();
                if (txt && !/^magnet:/i.test(txt)) tds.push(txt);
            }
            var size = '', date = '';
            tds.forEach(function (t) {
                if (/\d/.test(t) && /[GMK]B/i.test(t)) size = t;
                else if (/\d{4}-\d{2}-\d{2}/.test(t)) date = t;
            });
            out.push({ magnet: href, size: size, date: date });
        }
        return out;
    }

    function buildJavbusTorrentPanel(code) {
        var box = document.getElementById('kp-javbus-box');
        if (box) return;
        box = document.createElement('div');
        box.id = 'kp-javbus-box';
        // 直接挂到 body，用 CSS 固定定位到右侧空白。绝不搬动 #video_info，
        // 否则原站表格结构被破坏（实测视口变窄后整列竖排）
        (document.body || document.documentElement).appendChild(box);
        var jbUrl = SITES.javbus + '/' + code;

        function copyText(txt, tipEl, tipOk, tipBad) {
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(txt).then(function () {
                        if (tipEl) { tipEl.textContent = tipOk; setTimeout(function () { tipEl.textContent = tipBad; }, 1200); }
                    }).catch(function () { fallbackCopy(txt); if (tipEl) tipEl.textContent = tipOk; });
                    return;
                }
                var ta = document.createElement('textarea');
                ta.value = txt; document.body.appendChild(ta);
                ta.select(); document.execCommand('copy');
                ta.parentNode.removeChild(ta);
                if (tipEl) { tipEl.textContent = tipOk; setTimeout(function () { tipEl.textContent = tipBad; }, 1200); }
            } catch (e) { if (tipEl) tipEl.textContent = '复制失败'; }
        }

        // 拿到种子后渲染列表（可直接点链接下载 / 复制 magnet）
        function renderMagList(mags) {
            var html = '<h4>JavBus 种子 <span class="kp-jb-status">共 ' +
                mags.length + ' 个</span></h4><ol>';
            mags.forEach(function (mg) {
                var meta = (mg.size ? mg.size + ' ' : '') + (mg.date ? mg.date : '');
                html += '<li><a class="kp-mag" href="' + mg.magnet +
                    '" target="_blank">下载种子</a>' +
                    (meta ? ' <span class="kp-meta">' + meta + '</span>' : '') +
                    '<span class="kp-copy" data-mag="' +
                    mg.magnet.replace(/"/g, '&quot;') + '">复制</span></li>';
            });
            html += '</ol>';
            box.innerHTML = html;
            box.querySelectorAll('.kp-copy').forEach(function (el) {
                el.addEventListener('click', function () {
                    copyText(el.getAttribute('data-mag') || '', el, '已复制', '复制');
                });
            });
        }

        // 引导卡片：说明 JavBus 防护 + 直达按钮 + 复制番号 + 高级重试
        function showGuided(reason) {
            box.innerHTML =
                '<h4>JavBus 种子</h4>' +
                '<p style="margin:4px 0;color:#555;font-size:12px;line-height:1.5;">' +
                (reason || '') + '</p>' +
                '<p style="margin:8px 0 4px;"><a class="kp-mag" href="' + jbUrl + '" ' +
                'target="_blank" style="display:inline-block;padding:5px 10px;background:#8c1010;' +
                'color:#fff;border-radius:5px;text-decoration:none;font-weight:600;">' +
                '↗ 在 JavBus 下载种子</a></p>' +
                '<p style="margin:4px 0;font-size:12px;">' +
                '<span class="kp-copy" id="kp-jb-cpcode" data-code="' + code.replace(/"/g, '&quot;') +
                '" style="cursor:pointer;color:#8c1010;border:1px solid #d8b4b4;border-radius:4px;' +
                'padding:0 5px;">复制番号 ' + code + '</span> ' +
                '<a class="kp-mag" id="kp-jb-retry" href="javascript:void(0)" ' +
                'style="color:#1a5fb4;">尝试自动获取（高级）</a></p>';
            var cp = box.querySelector('#kp-jb-cpcode');
            if (cp) cp.addEventListener('click', function () {
                copyText(cp.getAttribute('data-code') || '', cp, '已复制', '复制番号 ' + code);
            });
            var rt = box.querySelector('#kp-jb-retry');
            if (rt) rt.addEventListener('click', function (e) {
                e.preventDefault(); fetchNow();
            });
        }

        // 仅在用户主动点「尝试自动获取」时才发请求（JavBus 对脚本请求必走验证，默认不发避免一直报错）
        function fetchNow() {
            box.innerHTML = '<h4>JavBus 种子 <span class="kp-jb-status">加载中…</span></h4>';
            try {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: jbUrl,
                    headers: {
                        'User-Agent': navigator.userAgent,
                        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                        'Referer': 'https://www.javbus.com/'
                    },
                    timeout: 20000,
                    onload: function (r) {
                        var txt = r.responseText || '';
                        if (r.status !== 200) {
                            showGuided('获取失败（HTTP ' + r.status + '）。JavBus 开启了访问验证，脚本无法直接读取，请点上方按钮在浏览器中打开下载。');
                            return;
                        }
                        // 命中 JavBus 的人机验证 / Cloudflare 挑战页，拿不到种子
                        if (/driver-verify|checking your browser|just a moment|cf-chl|cloudflare|人机验证/i.test(txt)) {
                            showGuided('JavBus 开启了访问验证（driver-verify），脚本无法自动读取种子列表。这是站点防护，不是脚本故障——点上方按钮在你的浏览器中打开 JavBus（已可过验证），即可正常查看并下载。');
                            return;
                        }
                        var mags = parseJavbusMagnets(txt);
                        if (!mags.length) {
                            showGuided('未解析到种子（页面可能需要手动验证）。点上方按钮在 JavBus 直接下载。');
                            return;
                        }
                        renderMagList(mags);
                    },
                    onerror: function () {
                        showGuided('网络错误：脚本无法连接 JavBus。请点上方按钮在浏览器新标签打开 JavBus 下载种子。');
                    },
                    ontimeout: function () {
                        showGuided('连接 JavBus 超时。请点上方按钮在浏览器新标签打开 JavBus 下载种子。');
                    }
                });
            } catch (e) {
                showGuided('脚本异常，无法请求 JavBus。请点上方按钮在浏览器打开下载。');
            }
        }

        // 默认显示引导（不发请求）；想自动拉取就点「尝试自动获取（高级）」
        showGuided('JavBus 已开启访问验证 / 反爬，脚本无法在 JAVLibrary 页面内直接读取种子列表。点击下方按钮在浏览器中打开 JavBus（你的浏览器已可过验证），即可正常查看并下载种子。');
    }

    // JAVLibrary 详情页增强入口（无需番号即可做图放大+灯箱；有番号再拉 JavBus 种子）
    // 关键：这个函数不受 #video_id 的 modified 标记影响，每次 addCrossSiteLinks 都重跑，
    // 否则预览图异步加载完时刚好被 modified 挡掉，就永远不放大。
    function enhanceJavlibDetail(code) {
        try { ensureJavlibStyles(); } catch (e) {}
        try { attachJavlibLightbox(); } catch (e) {}
        try { enlargeJavlibPreviews(); } catch (e) {}
        if (code) { try { buildJavbusTorrentPanel(code); } catch (e) {} }
    }

    // 实时判断列表页：IS_BROWSE_LIST 是加载时快照，M-Team 是 SPA，
    // 从列表页点进详情页（pushState）后快照不刷新，详情页按钮会全部不出现。
    function kpIsBrowseListNow() {
        var h = window.location.host, p = window.location.pathname;
        return /m-team\.cc$/.test(h) && !/\/detail\//.test(p) &&
            (p === '/' || p === '/index' || /\/browse(\/|$)/.test(p) || /\/showcase/.test(p));
    }

    function addCrossSiteLinks() {
        var url = location.href;

        if (kpIsBrowseListNow()) return;

        // JAVLibrary：用 host 判断（裸域名也认）。详情页靠 #video_id 是否存在来识别，
        // 因为真实详情页 URL 是 /cn/<id>.html 而不是 /?v=<id>，用后者匹配会整页无按钮
        if (/javlibrary\.com$/i.test(window.location.host)) {
            var detailTarget = document.querySelector('#video_id');
            if (detailTarget) {
                var dCells = detailTarget.querySelectorAll('td');
                var rawCode = dCells[1] ? dCells[1].innerText : '';
                // 单元格文本常带空白/换行，洗净后再拼 URL，避免 Javbus 链到 404
                var dCode = extractCode(rawCode) || String(rawCode || '').trim();
                // 图增强无条件先做：预览图常异步加载，不能被 modified 一次性挡死
                enhanceJavlibDetail(dCode);
                // 只有按钮是一次性插入，用 modified 防重复
                if (detailTarget.classList.contains('modified')) return;
                detailTarget.classList.add('modified');
                if (!dCode) return;

                // 与 M-Team 详情页同款：方括号分组 + 红底白字按钮，浅色页面上才看得见
                var dContainer = document.createElement('pre');
                var linkData = [
                    ['PT搜索', SITES.mteam + '/browse/adult?keyword=' + dCode],
                    ['播放(Jable)', SITES.jable + '/videos/' + dCode + '/'],
                    ['播放(Missav)', SITES.missav + '/' + dCode],
                    ['Javbus搜索', SITES.javbus + '/' + dCode]
                ];
                var javlibBtnCss = 'color:#fff;background:rgba(140,16,16,.85);padding:1px 7px;' +
                    'border-radius:5px;text-decoration:none;font-weight:600;';
                linkData.forEach(function (item) {
                    dContainer.appendChild(document.createTextNode(' ['));
                    dContainer.appendChild(createLink(item[0], item[1], javlibBtnCss));
                    dContainer.appendChild(document.createTextNode(']'));
                });

                detailTarget.insertBefore(dContainer, detailTarget.querySelectorAll('table')[0] || detailTarget.firstChild);
                return;
            }

            // 列表页：分类页 / 搜索结果页（URL 带 /vl_）
            if (url.indexOf('/vl_') !== -1) {
                var videoRows = document.querySelectorAll('.video');
                videoRows.forEach(function(row) {
                    var titleEl = row.querySelector('.id');
                    if (!titleEl) return;
                    var code = extractCode(titleEl.innerText);
                    if (!code) return;

                    var toolbar = row.querySelector('.toolbar');
                    if (toolbar && toolbar.classList.contains('modified')) return;
                    if (row.classList.contains('modified')) return;
                    row.classList.add('modified');

                    // 原来是白字，JavLibrary 是浅色背景，等于隐形；改成深色胶囊按钮
                    var container = document.createElement('div');
                    container.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px;margin:4px 0;';
                    container.appendChild(createLink('Jable', SITES.jable + '/videos/' + code + '/', XSITE_BTN_CSS));
                    container.appendChild(createLink('Javbus搜索', SITES.javbus + '/' + code, XSITE_BTN_CSS));
                    if (toolbar) toolbar.appendChild(container);
                    else row.appendChild(container);
                });
                return;
            }
        }

        // JavBus：详情页补反向链接栏；列表页（首页/分类/搜索/演员）给每张影片卡加 Javlibrary 链接
        if (/javbus\.com$/i.test(window.location.host)) {
            var jbSegs = window.location.pathname.split('/').filter(Boolean);
            var jbCode = '';
            for (var si = jbSegs.length - 1; si >= 0 && !jbCode; si--) {
                jbCode = extractCode(jbSegs[si]) || '';
            }
            if (!jbCode) {
                var jbTitle = (document.title || '').match(/\b([A-Z]{2,8}-\d{2,8})\b/i);
                if (jbTitle) jbCode = jbTitle[1].toUpperCase();
            }
            if (jbCode) {
                // 详情页：注入反向链接栏（Javlibrary搜索 / PT搜索 / 播放）
                if (document.querySelector('[data-kp-xsite-bar]')) return;
                var jbBar = buildXsiteBar([
                    ['Javlibrary搜索', SITES.javlib + '/cn/vl_searchbyid.php?keyword=' + jbCode],
                    ['PT搜索', SITES.mteam + '/browse/adult?keyword=' + jbCode],
                    ['播放(Jable)', SITES.jable + '/videos/' + jbCode + '/'],
                    ['播放(Missav)', SITES.missav + '/' + jbCode]
                ]);
                var jbHead = document.querySelector('h1, h2, h3');
                if (jbHead && jbHead.parentNode) jbHead.parentNode.insertBefore(jbBar, jbHead);
                else {
                    jbBar.style.position = 'fixed';
                    jbBar.style.top = '48px';
                    jbBar.style.left = '12px';
                    document.body.appendChild(jbBar);
                }
                return;
            }
            // 列表页：每张影片卡（a.movie-box）加一个 Javlibrary 链接
            var jbItems = document.querySelectorAll('a.movie-box');
            jbItems.forEach(function (a) {
                if (a.classList.contains('modified')) return;
                var code = extractCode(a.getAttribute('href') || '');
                if (!code) return;
                a.classList.add('modified');
                var item = a.parentNode;
                if (!item || item.querySelector('[data-kp-xsite-bar]')) return;
                var bar = buildXsiteBar([['Javlibrary', SITES.javlib + '/cn/vl_searchbyid.php?keyword=' + code]]);
                item.appendChild(bar);
            });
            return;
        }

        if (url.indexOf(SITES.jable) !== -1) {
            var match = url.match(/\/videos\/(.+)\//);
            if (!match) return;
            var code = match[1];

            var target = document.querySelector('.header-left');
            if (!target || target.classList.contains('modified')) return;
            target.classList.add('modified');

            var container = document.createElement('pre');
            container.appendChild(createLink(' PT搜索', SITES.mteam + '/browse/adult?keyword=' + code, 'color:#fff;'));
            container.appendChild(createLink(' 评分', SITES.javlib + '/cn/vl_searchbyid.php?keyword=' + code, 'color:#fff;'));

            var ps = target.querySelectorAll('p');
            target.insertBefore(container, ps[1] || target.firstChild);
            return;
        }

        // 两个域名都认，旧版只认 SITES.missav 里的 .ai
        if (/missav\.(ai|com)$/i.test(CURRENT_HOST)) {
            var match = url.match(/\/([A-Z0-9]+-\d+)/i);
            if (!match) return;
            var code = extractCode(match[1]) || match[1].toUpperCase();

            var target = document.querySelector('h1');
            if (!target) return;
            var wrapper = target.parentElement || target;
            if (wrapper.classList.contains('modified')) return;
            wrapper.classList.add('modified');

            var container = document.createElement('pre');
            container.style.margin = '8px 0';
            container.appendChild(createLink(' PT搜索', SITES.mteam + '/browse/adult?keyword=' + code, 'color:#f59e0b;'));
            container.appendChild(createLink(' 评分', SITES.javlib + '/cn/vl_searchbyid.php?keyword=' + code, 'color:#f59e0b;'));
            container.appendChild(createLink(' 播放(Jable)', SITES.jable + '/videos/' + code + '/', 'color:#f59e0b;'));

            if (target.nextSibling) {
                wrapper.insertBefore(container, target.nextSibling);
            } else {
                wrapper.appendChild(container);
            }
            return;
        }

        if (IS_MT && url.indexOf('/detail/') !== -1) {
            var h2 = document.querySelector('h2') || document.querySelector('h1');
            if (!h2) return;
            if (h2.getAttribute('data-kp-xsite')) return;

            var headingText = h2.textContent.trim();
            var titleMatch = headingText.match(/(.+?)\s/);
            var code = extractCode(titleMatch ? titleMatch[0] : headingText) || extractCode(headingText);
            if (!code) {
                var lt = (document.title.match(/"([^"]{10,120})"/) || [])[1] || '';
                code = extractCode(lt);
            }
            if (!code && document.body) {
                var bm = document.body.innerText.slice(0, 2500).match(/\b([A-Z]{2,6}-\d{2,5})\b/);
                if (bm) code = bm[1].toUpperCase();
            }

            if (!code) {
                var lt2 = (document.title.match(/種子詳情\s*"([^"]+)"/) || [])[1] || headingText;
                var kw0 = lt2.slice(0, 12).trim();
                if (kw0.length < 4) return;
                // 只给标题搜索加独立标记，不置 data-kp-xsite：番号异步加载出来后还要能补完整按钮
                if (!h2.querySelector('[data-kp-titlefallback]')) {
                    var c0 = document.createElement('pre');
                    c0.setAttribute('data-kp-titlefallback', '1');
                    c0.appendChild(createLink('🔍 Jable标题搜索', 'https://jable.tv/search/' + encodeURIComponent(kw0) + '/', 'color:#880000;'));
                    h2.appendChild(c0);
                }
                return;
            }

            if (!pageLooksAdult()) return;
            h2.setAttribute('data-kp-xsite', '1');
            h2.classList.add('modified');
            // 番号出来了，移除之前 fallback 的标题搜索，避免两套按钮并存
            var fb = h2.querySelector('[data-kp-titlefallback]');
            if (fb) fb.remove();

            var container = document.createElement('pre');
            var linkData = [
                ['播放(Jable)', SITES.jable + '/videos/' + code + '/'],
                ['播放(Missav)', SITES.missav + '/' + code],
                ['站内搜索', SITES.mteam + '/browse/adult?keyword=' + code],
                ['Javbus搜索', SITES.javbus + '/' + code],
                ['Javlibrary搜索', SITES.javlib + '/cn/vl_searchbyid.php?keyword=' + code]
            ];

            linkData.forEach(function(item) {
                container.appendChild(document.createTextNode(' ['));
                container.appendChild(createLink(item[0], item[1], 'color:#880000;'));
                container.appendChild(document.createTextNode(']'));
            });

            h2.appendChild(container);
            return;
        }
    }

    // ============================================================
    // 14.5 设置面板：右上角半透明按钮，改完存本地，不用再动源码
    // ============================================================
    var KP_STORE_KEY = 'kp_settings_v1';
    var KP_DEFAULTS = JSON.parse(JSON.stringify(CONFIG));

    var KP_FIELDS = [
        { g: '性能', k: 'thumbMaxHeight', label: '缩略图最大高度', t: 'num', min: 200, max: 1200, unit: 'px' },
        { g: '性能', k: 'lazyLoad', label: '屏外缩略图不加载', t: 'check' },
        { g: '性能', k: 'lazyMargin', label: '提前加载距离', t: 'num', min: 0, max: 3000, unit: 'px' },
        { g: '性能', k: 'skipOffscreenRender', label: '屏外表格行不渲染', t: 'check' },
        { g: '性能', k: 'rowIntrinsicHeight', label: '离屏行预估高度', t: 'num', min: 100, max: 2000, unit: 'px' },
        { g: '性能', k: 'videoPreview', label: '悬停预览视频', t: 'check' },
        { g: '性能', k: 'hoverDelay', label: '悬停延时', t: 'num', min: 0, max: 5000, unit: 'ms' },
        { g: '翻译', k: 'transEngine', label: '翻译引擎', t: 'select',
            opts: [['ms', '微软（失败回退谷歌）'], ['gd', '谷歌旧通道']] },
        { g: '大包', k: 'dabao.enabled', label: '启用大包入口', t: 'check' },
        { g: '大包', k: 'dabao.mode', label: '识别模式', t: 'select',
            opts: [['smart', '智能：关键词 或 大且文件多'], ['any', '任一：关键词 或 体积'], ['both', '同时：关键词 且 体积']] },
        { g: '大包', k: 'dabao.keywords', label: '关键词（逗号分隔）', t: 'text' },
        { g: '大包', k: 'dabao.excludeKeywords', label: '排除词（逗号分隔，命中即剔除）', t: 'text', allowEmpty: true },
        { g: '大包', k: 'dabao.minSizeGB', label: '体积阈值', t: 'num', min: 0.1, max: 500, unit: 'GB' },
        { g: '大包', k: 'dabao.minNumFiles', label: '文件数下限', t: 'num', min: 1, max: 500, unit: '个' },
        { g: '大包', k: 'dabao.kpPageSize', label: '每页条数', t: 'num', min: 1, max: 100, unit: '条' },
        { g: '大包', k: 'dabao.scanPages', label: '服务器页上限', t: 'num', min: 1, max: 60, unit: '页' },
        { g: '大包', k: 'dabao.pageDelay', label: '批量页间延迟', t: 'num', min: 0, max: 20000, unit: 'ms' },
        { g: '大包', k: 'dabao.kpDelay', label: '独立页页间延迟', t: 'num', min: 0, max: 20000, unit: 'ms' },
        { g: '大包', k: 'dabao.pageJitter', label: '随机抖动上限', t: 'num', min: 0, max: 10000, unit: 'ms' },
        { g: '大包', k: 'dabao.maxConcurrent', label: '每批并发数', t: 'num', min: 1, max: 5, unit: '个' },
        { g: '大包', k: 'dabao.failThreshold', label: '连续失败熔断', t: 'num', min: 1, max: 20, unit: '次' },
        { g: '其它', k: 'freeRemind.enabled', label: '限免提醒', t: 'check' },
        { g: '其它', k: 'relaxSearchMin', label: '允许单字搜索（放宽前端限制）', t: 'check' },
        { g: '其它', k: 'diag', label: '自检角标（含启动探针）', t: 'check' }
    ];

    var KP_SETTINGS_CSS = [
        // 设置入口已迁到左下角 KP-READY 角标（点击开关面板），不再单独挂右上角按钮
        '#kp-settings-panel{position:fixed;bottom:46px;left:12px;width:440px;max-width:calc(100vw - 24px);',
        'max-height:82vh;overflow:auto;z-index:100000;box-sizing:border-box;padding:12px 14px;',
        'background:rgba(16,18,22,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);',
        'border:1px solid rgba(255,255,255,.18);border-radius:10px;',
        'box-shadow:0 8px 30px rgba(0,0,0,.4);color:rgba(255,255,255,.9);',
        'font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
        '.kp-sh{display:flex;align-items:center;justify-content:space-between;',
        'padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.14);font-size:14px;}',
        '.kp-sh b{color:#00f3ff;font-weight:600;}',
        '.kp-sh span{cursor:pointer;color:rgba(255,255,255,.55);padding:0 4px;font-size:15px;}',
        '.kp-sgroup{margin:11px 0 5px;padding-top:8px;border-top:1px solid rgba(255,255,255,.09);',
        'color:#00f3ff;font-weight:600;letter-spacing:.5px;}',
        '.kp-sgroup:first-child{border-top:0;}',
        '.kp-srow{display:flex;align-items:center;gap:8px;margin:5px 0;min-height:26px;}',
        '.kp-srow label{width:146px;flex:none;color:rgba(255,255,255,.72);}',
        '.kp-srow input[type=text],.kp-srow input[type=number],.kp-srow select{flex:1;min-width:0;',
        'box-sizing:border-box;padding:3px 7px;border-radius:5px;',
        'border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);',
        'color:rgba(255,255,255,.92);font:12px/1.4 inherit;outline:none;}',
        '.kp-srow input:focus,.kp-srow select:focus{border-color:rgba(0,243,255,.6);}',
        '.kp-srow input[type=checkbox]{flex:none;width:15px;height:15px;accent-color:#00f3ff;cursor:pointer;}',
        '.kp-srow select option{background:#20242a;color:#eee;}',
        '.kp-sunit{width:30px;flex:none;color:rgba(255,255,255,.42);font-size:11px;}',
        '.kp-sfoot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;',
        'margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.14);}',
        '.kp-sbtn{cursor:pointer;padding:4px 11px;border-radius:6px;',
        'border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.08);',
        'color:rgba(255,255,255,.9);font:12px/1.4 inherit;}',
        '.kp-sbtn:hover{background:rgba(0,243,255,.16);border-color:rgba(0,243,255,.5);}',
        '.kp-smsg{color:#7ee0a0;font-size:11px;flex:1;min-width:120px;}',
        // 一次性欢迎弹窗
        '#kp-welcome{position:fixed;inset:0;z-index:100002;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);}',
        '.kp-welcome-card{box-sizing:border-box;width:min(360px,86vw);padding:22px 24px;border-radius:14px;',
        'background:rgba(16,18,22,.97);border:1px solid rgba(255,255,255,.16);',
        'box-shadow:0 12px 40px rgba(0,0,0,.5);color:rgba(255,255,255,.92);',
        'font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center;}',
        '.kp-welcome-title{font-size:16px;font-weight:600;color:#00f3ff;margin-bottom:10px;}',
        '.kp-welcome-body{font-size:14px;color:rgba(255,255,255,.85);margin-bottom:18px;}',
        '.kp-welcome-ok{cursor:pointer;padding:6px 22px;border-radius:8px;border:1px solid rgba(0,243,255,.5);',
        'background:rgba(0,243,255,.16);color:#fff;font:13px/1.4 inherit;}',
        '.kp-welcome-ok:hover{background:rgba(0,243,255,.28);}'
    ].join('');

    function kpGet(path) {
        var p = path.split('.'), o = CONFIG, i;
        for (i = 0; i < p.length; i++) { if (!o) return undefined; o = o[p[i]]; }
        return o;
    }
    function kpDef(path) {
        var p = path.split('.'), o = KP_DEFAULTS, i;
        for (i = 0; i < p.length; i++) { if (!o) return undefined; o = o[p[i]]; }
        return o;
    }
    function kpSet(path, v) {
        var p = path.split('.'), o = CONFIG, i;
        for (i = 0; i < p.length - 1; i++) { if (!o[p[i]]) o[p[i]] = {}; o = o[p[i]]; }
        o[p[p.length - 1]] = v;
    }

    // 存档优先用油猴自己的存储，取不到再退回页面本地存储
    function kpReadRaw() {
        try {
            if (typeof GM_getValue === 'function') {
                var v = GM_getValue(KP_STORE_KEY, '');
                if (v) return v;
            }
        } catch (e) {}
        try { return localStorage.getItem(KP_STORE_KEY) || ''; } catch (e) { return ''; }
    }
    function kpWriteRaw(s) {
        try {
            if (typeof GM_setValue === 'function') { GM_setValue(KP_STORE_KEY, s); return true; }
        } catch (e) {}
        try { localStorage.setItem(KP_STORE_KEY, s); return true; } catch (e) { return false; }
    }
    function kpClearRaw() {
        try {
            if (typeof GM_deleteValue === 'function') GM_deleteValue(KP_STORE_KEY);
        } catch (e) {}
        try { localStorage.removeItem(KP_STORE_KEY); } catch (e) {}
    }

    function kpMerge(dst, src) {
        if (!src || typeof src !== 'object') return;
        for (var k in src) {
            if (!Object.prototype.hasOwnProperty.call(src, k) ||
                !Object.prototype.hasOwnProperty.call(dst, k)) continue;
            var v = src[k];
            if (v && typeof v === 'object' && !Array.isArray(v) &&
                dst[k] && typeof dst[k] === 'object') kpMerge(dst[k], v);
            else dst[k] = v;
        }
    }

    // 读存档并做类型兜底，防止存档损坏把整个脚本带崩
    function applySavedSettings() {
        var raw = kpReadRaw();
        if (raw) { try { kpMerge(CONFIG, JSON.parse(raw)); } catch (e) {} }
        KP_FIELDS.forEach(function (f) {
            var v = kpGet(f.k), d = kpDef(f.k);
            if (f.t === 'num') {
                var n = +v;
                if (!isFinite(n)) n = +d;
                kpSet(f.k, Math.max(f.min, Math.min(f.max, n)));
            } else if (f.t === 'check') {
                kpSet(f.k, !!v);
            } else if (f.t === 'select') {
                var ok = f.opts.some(function (o) { return o[0] === v; });
                if (!ok) kpSet(f.k, d);
            }
        });
        if (!Array.isArray(CONFIG.dabao.keywords) || !CONFIG.dabao.keywords.length) {
            CONFIG.dabao.keywords = KP_DEFAULTS.dabao.keywords.slice();
        }
        // 排除词允许为空（空=不排除），但必须始终是数组
        if (!Array.isArray(CONFIG.dabao.excludeKeywords)) CONFIG.dabao.excludeKeywords = [];
    }

    // initStyles 用的是默认值，这里追加一段覆盖规则让改动立即生效
    function applySettingsCss() {
        try {
            var h = +CONFIG.thumbMaxHeight || 600;
            var rh = +CONFIG.rowIntrinsicHeight || 700;
            var css = '.ant-spin-container .torrent-list__thumbnail,' +
                '.ant-spin-container .ant-image,.ant-spin-container .ant-image-img{' +
                'max-height:' + h + 'px !important;max-width:' + h + 'px !important;}';
            if (CONFIG.skipOffscreenRender) {
                css += '.ant-spin-container table tbody tr{content-visibility:auto;' +
                    'contain-intrinsic-size:0 ' + rh + 'px;}';
            } else {
                css += '.ant-spin-container table tbody tr{content-visibility:visible !important;' +
                    'contain-intrinsic-size:auto !important;}';
            }
            kpStyle(css);
        } catch (e) {}
    }

    function kpFieldHtml(f) {
        var v = kpGet(f.k), attr = 'data-kp-field="' + f.k + '"', input = '';
        if (f.t === 'check') {
            input = '<input type="checkbox" ' + attr + (v ? ' checked' : '') + '>';
        } else if (f.t === 'select') {
            input = '<select ' + attr + '>' + f.opts.map(function (o) {
                return '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') +
                    '>' + escHtml(o[1]) + '</option>';
            }).join('') + '</select>';
        } else if (f.t === 'text') {
            input = '<input type="text" ' + attr + ' value="' +
                escHtml(Array.isArray(v) ? v.join(', ') : String(v)) + '">';
        } else {
            input = '<input type="number" ' + attr + ' min="' + f.min + '" max="' + f.max +
                '" step="any" value="' + escHtml(String(v)) + '">';
        }
        return '<div class="kp-srow"><label>' + escHtml(f.label) + '</label>' + input +
            '<span class="kp-sunit">' + escHtml(f.unit || '') + '</span></div>';
    }

    function kpBuildHtml() {
        var html = '<div class="kp-sh"><b>馒头脚本 · 设置</b>' +
            '<span data-kp-close title="关闭">✕</span></div><div class="kp-sbody">';
        var lastG = '';
        KP_FIELDS.forEach(function (f) {
            if (f.g !== lastG) {
                html += '<div class="kp-sgroup">' + escHtml(f.g) + '</div>';
                lastG = f.g;
            }
            html += kpFieldHtml(f);
        });
        html += '</div><div class="kp-sfoot">' +
            '<button class="kp-sbtn" data-kp-save type="button">保存</button>' +
            '<button class="kp-sbtn" data-kp-reset type="button">恢复默认</button>' +
            '<button class="kp-sbtn" data-kp-reload type="button">刷新页面</button>' +
            '<span class="kp-smsg" data-kp-msg></span></div>';
        return html;
    }

    function kpFill(panel) {
        KP_FIELDS.forEach(function (f) {
            var el = panel.querySelector('[data-kp-field="' + f.k + '"]');
            if (!el) return;
            var v = kpGet(f.k);
            if (f.t === 'check') el.checked = !!v;
            else if (f.t === 'text') el.value = Array.isArray(v) ? v.join(', ') : String(v);
            else el.value = String(v);
        });
    }

    function kpMsg(panel, text) {
        var m = panel.querySelector('[data-kp-msg]');
        if (m) {
            m.textContent = text;
            setTimeout(function () { m.textContent = ''; }, 4000);
        }
        console.log('[馒头脚本] ' + text);
    }

    // 规则变了，旧结果按旧规则筛的，必须清空并让断点续采重新来
    function kpInvalidateResults() {
        try {
            kpDabao.results = []; kpDabao.seen = {}; kpDabao.scannedUpTo = 0;
            kpDabao.seedCount = 0; kpDabao.halted = false;
            kpDabao.consecFails = 0; kpDabao.resumed = false; kpDabao.filter = '';
            kpDabao.runtimeCap = 0; kpDabao.emptyPages = 0; kpDabao.exhausted = false;
            sessionStorage.removeItem(KP_STATE_KEY);
        } catch (e) {}
        // 行级大包判定有缓存，规则/排除词变了必须清掉，否则原列表页还按旧口径显示
        try {
            document.querySelectorAll('div.ant-spin-container table tbody tr').forEach(function (row) {
                if (row.__kpDabao !== undefined) delete row.__kpDabao;
            });
        } catch (e) {}
        try {
            if (CONFIG.diag) renderDiag();
            else {
                var d = document.getElementById('kp-diag-badge'); if (d) d.remove();
                var b = document.getElementById('kp-boot-badge'); if (b) b.remove();
            }
        } catch (e) {}
        if (kpModeActive()) { try { renderKpPage(); } catch (e) {} }
        // 缓存已清，原列表页立刻按新规则/排除词重筛，不必等刷新
        try { applyDabaoFilter(); } catch (e) {}
    }

    function kpSave(panel) {
        KP_FIELDS.forEach(function (f) {
            var el = panel.querySelector('[data-kp-field="' + f.k + '"]');
            if (!el) return;
            var v;
            if (f.t === 'check') v = !!el.checked;
            else if (f.t === 'num') {
                var n = +el.value, d = +kpDef(f.k);
                v = isFinite(n) ? Math.max(f.min, Math.min(f.max, n)) : d;
            } else if (f.t === 'select') v = String(el.value || kpDef(f.k));
            else {
                v = String(el.value || '').split(/[,，、\s]+/).filter(function (x) { return x; });
                if (!v.length && !f.allowEmpty) v = KP_DEFAULTS.dabao.keywords.slice();
            }
            kpSet(f.k, v);
        });
        var stored = kpWriteRaw(JSON.stringify(CONFIG));
        applySettingsCss();
        kpInvalidateResults();
        kpMsg(panel, stored ? '已保存。列表增强刷新页面后全部生效' :
            '已生效，但浏览器不允许本地存储，刷新后会还原');
    }

    function kpReset(panel) {
        kpClearRaw();
        kpMerge(CONFIG, KP_DEFAULTS);
        applySavedSettings();
        applySettingsCss();
        kpFill(panel);
        kpInvalidateResults();
        kpMsg(panel, '已恢复默认，刷新页面后全部生效');
    }

    function kpBind(panel) {
        var close = panel.querySelector('[data-kp-close]');
        if (close) close.addEventListener('click', function (e) {
            e.preventDefault(); panel.style.display = 'none';
        });
        var save = panel.querySelector('[data-kp-save]');
        if (save) save.addEventListener('click', function (e) { e.preventDefault(); kpSave(panel); });
        var reset = panel.querySelector('[data-kp-reset]');
        if (reset) reset.addEventListener('click', function (e) { e.preventDefault(); kpReset(panel); });
        var reload = panel.querySelector('[data-kp-reload]');
        if (reload) reload.addEventListener('click', function (e) {
            e.preventDefault(); location.reload();
        });
    }

    function mountSettingsUI() {
        // 全部 @include 站点都挂设置面板；入口改到左下角启动探针（KP-READY），点它即可开关设置
        if (document.getElementById('kp-settings-panel')) return;
        if (!document.body) { setTimeout(mountSettingsUI, 300); return; }
        try {
            kpStyle(KP_SETTINGS_CSS);
            var panel = document.createElement('div');
            panel.id = 'kp-settings-panel';
            panel.style.display = 'none';
            panel.innerHTML = kpBuildHtml();
            document.body.appendChild(panel);

            // 左下角 K-READY 角标兼当设置入口
            var boot = document.getElementById('kp-boot-badge');
            if (boot) {
                boot.title = '点击打开/关闭设置';
                boot.style.cursor = 'pointer';
                boot.addEventListener('click', function (e) {
                    e.preventDefault(); e.stopPropagation();
                    var show = panel.style.display === 'none';
                    panel.style.display = show ? 'block' : 'none';
                    if (show) kpFill(panel);
                });
            }
            kpBind(panel);
            console.log('[馒头脚本] 设置面板已挂载（入口：左下角 KP-READY 角标）');
        } catch (e) {
            console.log('[馒头脚本] 设置面板初始化异常：', e.message);
        }
    }

    // 在启动逻辑之前应用存档；面板本身挂到 body 上，失败也不影响主流程
    try { applySavedSettings(); applySettingsCss(); }
    catch (e) { console.log('[馒头脚本] 载入设置失败：', e.message); }
    try { mountSettingsUI(); }
    catch (e) { console.log('[馒头脚本] 设置面板异常：', e.message); }
    // 角标在所有站点常驻并定时刷新，不打开控制台也能确认脚本在跑
    try {
        renderDiag();
        setInterval(function () { try { renderDiag(); } catch (e) {} }, 2000);
    } catch (e) {}

    // 一次性欢迎弹窗：只谈一次，看过就不再弹（跨站点共享，GM/localStorage 兜底）
    function kpWelcomeShown() {
        try { if (typeof GM_getValue === 'function' && GM_getValue('kp_welcome_shown', 0)) return true; } catch (e) {}
        try { if (localStorage.getItem('kp_welcome_shown')) return true; } catch (e) {}
        return false;
    }
    function kpMarkWelcome() {
        try { if (typeof GM_setValue === 'function') GM_setValue('kp_welcome_shown', 1); } catch (e) {}
        try { localStorage.setItem('kp_welcome_shown', '1'); } catch (e) {}
    }
    function showWelcomeOnce() {
        if (kpWelcomeShown()) return;
        if (!document.body) { setTimeout(showWelcomeOnce, 400); return; }
        try { kpStyle(KP_SETTINGS_CSS); } catch (e) {}
        var wrap = document.createElement('div');
        wrap.id = 'kp-welcome';
        wrap.innerHTML =
            '<div class="kp-welcome-card">' +
            '<div class="kp-welcome-title">馒头脚本</div>' +
            '<div class="kp-welcome-body">请大家多多提供网站，我将多多进行功能上的适配。比如现在有很多FC2的，我不知道去哪个网站找。</div>' +
            '<button type="button" class="kp-welcome-ok">知道了</button>' +
            '</div>';
        document.body.appendChild(wrap);
        var ok = wrap.querySelector('.kp-welcome-ok');
        if (ok) ok.addEventListener('click', function () {
            wrap.parentNode && wrap.parentNode.removeChild(wrap);
            kpMarkWelcome();
        });
        wrap.addEventListener('click', function (e) {
            if (e.target === wrap) { wrap.parentNode && wrap.parentNode.removeChild(wrap); kpMarkWelcome(); }
        });
    }
    // 一次性欢迎弹窗：首次加载才弹
    try { showWelcomeOnce(); }
    catch (e) { console.log('[馒头脚本] 欢迎弹窗异常：', e.message); }

    // ============================================================
    // 15. 启动
    // ============================================================
    // 跨站链接的观察者无条件挂载：原来包在 if (!IS_BROWSE_LIST) 里，
    // 只要在 M-Team 列表页启动过，SPA 换到详情页后就再也不补按钮了。
    // 是否执行交给 addCrossSiteLinks 内部的 kpIsBrowseListNow() 实时判定。
    var debTimer = null;
    var observer = new MutationObserver(function() {
        clearTimeout(debTimer);
        debTimer = setTimeout(function() {
            try { addCrossSiteLinks(); } catch (e) {}
            try { relaxSearchMinLength(); } catch (e) {}
        }, CONFIG.observerDebounce);
    });
    observer.observe(document, { childList: true, subtree: true });
    // 站点渲染时机不稳定：DOMContentLoaded / load / 多级延时各兜一次
    [200, 800, 2000, 4000, 8000].forEach(function (t) {
        setTimeout(function () { try { addCrossSiteLinks(); } catch (e) {} }, t);
    });
    try {
        document.addEventListener('DOMContentLoaded', function () {
            try { addCrossSiteLinks(); } catch (e) {}
        });
        window.addEventListener('load', function () {
            try { addCrossSiteLinks(); } catch (e) {}
        });
    } catch (e) {}
    // SPA 换页统一在这里挂一次 hook（原来分散在两处、第二次包装丢防重标记导致重复注入叠加）
    try {
        ['pushState', 'replaceState'].forEach(function (fn) {
            var orig = history[fn];
            if (typeof orig !== 'function' || orig.__kpXsiteHooked) return;
            var wrapped = function () {
                var r = orig.apply(this, arguments);
                setTimeout(function () {
                    try { addCrossSiteLinks(); } catch (e) {}
                    try { syncKpMode(); } catch (e) {}
                }, 80);
                return r;
            };
            wrapped.__kpXsiteHooked = true;
            history[fn] = wrapped;
        });
        window.addEventListener('popstate', function () {
            setTimeout(function () {
                try { addCrossSiteLinks(); } catch (e) {}
                try { syncKpMode(); } catch (e) {}
            }, 80);
        });
    } catch (e) {}

    if (IS_BROWSE_LIST) {
        if (CONFIG.diag) {
            setTimeout(renderDiag, 1200);
            setInterval(renderDiag, 3000);
        }
        waitUntil(function() {
            var n = document.querySelectorAll('img.torrent-list__thumbnail').length;
            return n > 0;
        }, 8000).then(function() {
            guardThumbs();
            try { startKpPage(); } catch (e) { console.log('[馒头脚本] kp页启动异常：', e.message); }
            try { ensureChipsMounted(); } catch (e) { console.log('[馒头脚本] 菜单注入异常：', e.message); }
        });
        // pushState / popstate 的 SPA 补挂已统一在上面的全局 hook 里，这里不再重复包装
        try {
            if (window.Notification && Notification.permission === 'default') {
                console.log('[馒头脚本] 提示：在地址栏站点权限里允许"通知"，限免临期即可弹桌面通知');
            }
        } catch (e) {}
    }
    // 能走到这里说明整段脚本没抛异常
    try {
        var bb = document.getElementById('kp-boot-badge');
        if (bb) bb.textContent = 'KP-READY 0.18.0 ▸设置';
    } catch (e) {}
})();
