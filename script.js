/* ============================================================
   نجد للعقار — script.js v8
   + ورقة الحساب (الاسم + المفضلة + تسجيل الخروج)
   + حركات: دائرة فتح التفاصيل، مؤشر تنقل منزلق، انفجار قلوب،
     بارالاكس، ظهور البطاقات، عدّاد أرقام، ميل ثلاثي الأبعاد
   ============================================================ */
(function () {
    'use strict';

    var LS_FAV = 'awda_favorites_v1';
    var MAX_COMPARE = 3;
    // صورة بديلة محلية (خدمة via.placeholder.com متوقفة)
    var NO_IMG = 'data:image/svg+xml;utf8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#EFEAE1"/>' +
        '<path d="M310 330 400 252l90 78v112H310z" fill="#E4DCCD" stroke="#B9A88A" stroke-width="7" stroke-linejoin="round"/>' +
        '<rect x="378" y="378" width="44" height="64" rx="5" fill="#736348" opacity=".55"/>' +
        '<text x="400" y="505" text-anchor="middle" font-family="Almarai, sans-serif" font-size="30" fill="#9A8B70">لا توجد صورة</text></svg>');
    window.addEventListener('error', function (e) {
        var t = e.target;
        if (t && t.tagName === 'IMG' && t.src !== NO_IMG) t.src = NO_IMG;
    }, true);
    var REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var STATUS_LABELS = {
        available: { label: 'متاح' },
        sold: { label: 'تم البيع' },
        rented: { label: 'تم التأجير' }
    };

    var DEFAULT_AMENITIES = {
        fiber: 'شبكة ألياف بصرية', electricity: 'كهرباء', water: 'مياه',
        gas: 'غاز مركزي', sewage: 'صرف صحي', elevator: 'مصعد',
        parking: 'موقف سيارات', pool: 'مسبح', garden: 'حديقة',
        security: 'أمن 24/7', cameras: 'كاميرات', ac: 'مكيفات',
        kitchen: 'مطبخ مجهز', laundry: 'غسيل ملابس', furnished: 'مفروش', balcony: 'بلكونة'
    };
    var AMENITY_ICONS = {
        fiber: 'wifi-high', electricity: 'lightning', water: 'drop', gas: 'flame', sewage: 'pipe',
        elevator: 'arrows-vertical', parking: 'car', pool: 'swimming-pool', garden: 'plant', security: 'shield-check',
        cameras: 'security-camera', ac: 'snowflake', kitchen: 'cooking-pot', laundry: 'tshirt',
        furnished: 'armchair', balcony: 'sun-horizon'
    };

    var SHEETS = ['filter-sheet', 'profile-sheet', 'compare-modal', 'share-modal'];

    var state = {
        properties: [], categories: [], filtered: [],
        filters: { category: 'all', transaction: '', minPrice: 0, maxPrice: 0, minArea: 0, maxArea: 0, term: '', city: '', district: '' },
        places: { cities: [], districts: [] },
        sort: 'newest', view: 'grid',
        favorites: [], compare: [],
        user: null,
        map: null, mapMarkers: [],
        featSwiper: null, featSig: '', gallerySwiper: null,
        lastSig: null, catSig: '', statKey: '',
        loaded: false
    };

    var lastPt = { x: window.innerWidth / 2, y: window.innerHeight * .6 };
    var revealIO = null;
    var splashDone = false;

    function $(id) { return document.getElementById(id); }
    function hasGsap() { return typeof window.gsap !== 'undefined' && !REDUCE; }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function toast(msg, type) {
        var el = $('app-toast');
        if (!el) return;
        var ico = type === 'success' ? 'ph-fill ph-check-circle' : type === 'error' ? 'ph-fill ph-warning-circle' : 'ph-fill ph-info';
        el.innerHTML = '<i class="' + ico + '"></i><span>' + esc(msg) + '</span>';
        el.className = 'app-toast ' + (type || '');
        void el.offsetWidth;
        el.className = 'app-toast show ' + (type || '');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { el.className = 'app-toast ' + (type || ''); }, 2600);
    }

    function num(s) { return s ? (parseInt(String(s).replace(/[^\d]/g, ''), 10) || 0) : 0; }

    // السعر بتنسيق موحد مهما كُتب في القاعدة: 1,450,000 ر.س (والإيجار: / سنوياً)
    function fmtPrice(p) {
        var raw = String((p && p.price) || '').trim();
        if (!raw) return 'السعر عند التواصل';
        var digits = raw.replace(/[,\s٬]/g, '').replace(/(ر\.?\s*س|ريال|SAR)\.?$/i, '').replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
        if (!/^\d+(\.\d+)?$/.test(digits)) return raw;              // نص حر مثل «على السوم»
        var s = Number(digits).toLocaleString('en-US') + ' ر.س';
        return p.category === 'للإيجار' ? s + ' / سنوياً' : s;
    }
    // صيغة الجمع العربية: عقار واحد · عقاران · 3 عقارات · 11 عقاراً
    function plural(n, one, two, few, many) {
        n = Number(n) || 0;
        if (n === 0) return 'لا ' + one;
        if (n === 1) return one + ' واحد';
        if (n === 2) return two;
        if (n % 100 >= 3 && n % 100 <= 10) return n + ' ' + few;
        return n + ' ' + (many || one);
    }
    function countLabel(n) { return plural(n, 'عقار', 'عقاران', 'عقارات', 'عقاراً'); }

    /* الوضع النهاري / الليلي (الافتراضي نهاري) */
    function currentTheme() { try { return (localStorage.getItem('najd_theme') || localStorage.getItem('awda_theme')) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; } }
    function applyTheme(t) {
        document.documentElement.setAttribute('data-theme', t);
        var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#FFFFFF' : '#14111B');
        var b = $('theme-btn'); if (b) b.innerHTML = t === 'light' ? '<i class="ph ph-moon"></i>' : '<i class="ph ph-sun"></i>';
        var mt = $('menu-theme'); if (mt) mt.innerHTML = t === 'light' ? '<i class="ph ph-moon"></i> <span>الوضع الليلي</span>' : '<i class="ph ph-sun"></i> <span>الوضع النهاري</span>';
        try { localStorage.setItem('najd_theme', t); localStorage.removeItem('awda_theme'); } catch (e) {}
    }
    function toggleTheme() {
        var t = currentTheme() === 'light' ? 'dark' : 'light';
        applyTheme(t);
        toast(t === 'light' ? 'الوضع النهاري' : 'الوضع الليلي');
    }

    // قاموس الخدمات: يُحمَّل من جدول amenities ويقع على القائمة الافتراضية إن تعذّر
    var AMEN = { labels: {}, icons: {}, loaded: false };

    async function loadAmenities() {
        if (!window.db) return;
        try {
            var res = await window.db.from('amenities').select('key,label,icon,is_active').order('sort_order');
            if (res.error) throw res.error;
            (res.data || []).forEach(function (a) {
                if (!a.is_active) return;
                AMEN.labels[a.key] = a.label;
                AMEN.icons[a.key] = /^[a-z0-9-]+$/.test(a.icon || '') ? a.icon : 'check-circle';
            });
            AMEN.loaded = true;
        } catch (e) { AMEN.loaded = false; }
    }

    function amenityLabel(f) {
        if (typeof f !== 'string') return String(f);
        if (f.indexOf('custom:') === 0) return f.replace('custom:', '');
        if (AMEN.loaded) return AMEN.labels[f] || '';
        return DEFAULT_AMENITIES[f] || f;
    }
    function amenityIcon(f) {
        if (typeof f === 'string' && f.indexOf('custom:') === 0) return 'ph-star';
        return 'ph-' + ((AMEN.loaded ? AMEN.icons[f] : AMENITY_ICONS[f]) || 'check-circle');
    }
    // الخدمات التي تُعرض للزائر: المخصصة + المعرّفة والمفعّلة فقط (المحذوفة أو المعطّلة تُخفى)
    function visibleFeatures(p) {
        return (p.features || []).filter(function (f) { return !!amenityLabel(f); });
    }

    function catIcon(name) {
        var n = String(name || '');
        var map = [
            ['فيلا', 'house-line'], ['شقة', 'buildings'], ['أرض', 'map-trifold'], ['ارض', 'map-trifold'],
            ['مزرعة', 'tree'], ['استراحة', 'tent'], ['محل', 'storefront'], ['تجاري', 'storefront'],
            ['مكتب', 'briefcase'], ['عمارة', 'building-apartment'], ['دور', 'stairs'], ['شاليه', 'umbrella-simple'],
            ['مستودع', 'warehouse'], ['معرض', 'storefront'], ['برج', 'building-office'], ['بيت', 'house'], ['منزل', 'house']
        ];
        for (var i = 0; i < map.length; i++) if (n.indexOf(map[i][0]) !== -1) return 'ph-' + map[i][1];
        return 'ph-buildings';
    }

    function ytId(url) {
        if (!url) return null;
        var m = String(url).match(/(?:youtu\.be\/|youtube\.com(?:\/embed\/|\/v\/|\/watch\?v=|\/watch\?.+&v=))([^"&?\/\s]{11})/);
        return m ? m[1] : null;
    }

    function mapQuery(p) {
        var lat = parseFloat(p.latitude), lng = parseFloat(p.longitude);
        if (!isNaN(lat) && !isNaN(lng) && lat && lng) {
            if (Math.abs(lat - 24.7136) > 0.01 || Math.abs(lng - 46.6753) > 0.01) return lat + ',' + lng;
        }
        if (p.location) return encodeURIComponent(p.location);
        return null;
    }
    function mapsEmbed(q) { return 'https://maps.google.com/maps?q=' + q + '&z=15&output=embed&hl=ar'; }
    function mapsLink(q) { return 'https://www.google.com/maps/search/?api=1&query=' + q; }
    function mapsDir(q) { return 'https://www.google.com/maps/dir/?api=1&destination=' + q; }
    // رابط قوقل ماب الذي يُفتح للزائر: الرابط المحفوظ مع العقار أولاً، ثم الإحداثيات/العنوان
    function openMapLink(p) { if (!p) return ''; if (p.mapsUrl) return p.mapsUrl; var q = mapQuery(p); return q ? mapsLink(q) : ''; }
    function dirLink(p) { if (!p) return ''; var q = mapQuery(p); return q ? mapsDir(q) : (p.mapsUrl || ''); }

    function shortPrice(p) {
        var n = num(p.price);
        if (!n) return p.price || '—';
        if (n >= 1000000) { var m = n / 1000000; return (m % 1 ? m.toFixed(1) : m) + ' م'; }
        if (n >= 1000) return Math.round(n / 1000) + ' ألف';
        return String(n);
    }

    function byId(id) { return state.properties.find(function (x) { return String(x.id) === String(id); }); }

    /* ---------- الموقع: المنطقة / المدينة / الحي ---------- */
    // للعقارات القديمة التي حُفظ موقعها نصاً واحداً مثل «بريدة - الصفراء» أو «بريدة - حي الصفراء»
    function cleanDist(d) { return String(d || '').trim().replace(/^حي\s+/, ''); }
    function splitLoc(loc) {
        var parts = String(loc || '').split(/\s*[-–،,]\s*/).filter(Boolean);
        if (parts.length >= 2) return { city: parts[0].trim(), district: cleanDist(parts.slice(1).join(' ')) };
        var m = /^(\S+)\s+حي\s+(.+)$/.exec(String(loc || '').trim());   // «بريدة حي المنار»
        return m ? { city: m[1], district: m[2].trim() } : { city: '', district: '' };
    }
    function locText(row) {
        var c = String(row.city || '').trim(), d = cleanDist(row.district);
        if (c && d) return 'حي ' + d + '، ' + c;
        return c || String(row.location || '').trim();
    }
    // إحداثيات البداية: من الإعدادات، وإلا بريدة
    function defaultCenter() {
        var S = state.settings || {};
        var lat = parseFloat(S.default_lat), lng = parseFloat(S.default_lng);
        return (!isNaN(lat) && !isNaN(lng)) ? [lat, lng] : [26.3260, 43.9750];
    }
    // المدن: من جدول المدن + المدن الموجودة في العقارات (مع عدد العقارات المتاحة)
    function cityList() {
        var map = {};
        state.places.cities.forEach(function (c) { map[c.name] = { name: c.name, region: c.region || '', n: 0, lat: c.lat, lng: c.lng }; });
        state.properties.forEach(function (p) { if (!p.city) return; if (!map[p.city]) map[p.city] = { name: p.city, region: p.region || '', n: 0 }; map[p.city].n++; });
        return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return (b.n - a.n) || a.name.localeCompare(b.name, 'ar'); });
    }
    function districtList(city) {
        var map = {};
        state.places.districts.forEach(function (d) { if (!city || d.city === city) map[d.city + '|' + d.name] = { name: d.name, city: d.city, n: 0 }; });
        state.properties.forEach(function (p) {
            if (!p.district || (city && p.city !== city)) return;
            var k = p.city + '|' + p.district;
            if (!map[k]) map[k] = { name: p.district, city: p.city, n: 0 };
            map[k].n++;
        });
        return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return (b.n - a.n) || a.name.localeCompare(b.name, 'ar'); });
    }
    function cityOptions(cur, allLabel) {
        return '<option value="">' + (allLabel || 'كل المدن') + '</option>' + cityList().map(function (c) {
            return '<option value="' + esc(c.name) + '"' + (c.name === cur ? ' selected' : '') + '>' + esc(c.name) + (c.n ? ' (' + c.n + ')' : '') + '</option>';
        }).join('');
    }
    function districtOptions(city, cur) {
        var list = districtList(city);
        // بلا مدينة محددة: الأحياء التي فيها عقارات فقط (حتى لا تطول القائمة)
        if (!city) list = list.filter(function (d) { return d.n > 0; });
        return '<option value="">' + (city ? 'كل أحياء ' + esc(city) : 'كل الأحياء') + '</option>' + list.map(function (d) {
            return '<option value="' + esc(d.name) + '"' + (d.name === cur ? ' selected' : '') + '>' + esc(d.name) + (city ? '' : ' — ' + esc(d.city)) + (d.n ? ' (' + d.n + ')' : '') + '</option>';
        }).join('');
    }
    function fillPlaceSelects() {
        var f = state.filters;
        [['hs-city', 'hs-dist'], ['filter-city', 'filter-dist']].forEach(function (pair) {
            var c = $(pair[0]), d = $(pair[1]);
            if (c) c.innerHTML = cityOptions(f.city);
            if (d) d.innerHTML = districtOptions(f.city, f.district);
        });
        var ma = $('map-area');
        if (ma) {
            var html = '<option value="">كل المدن والأحياء</option>';
            cityList().filter(function (c) { return c.n > 0; }).forEach(function (c) {
                html += '<optgroup label="' + esc(c.name) + '"><option value="' + esc(c.name) + '|"' + (f.city === c.name && !f.district ? ' selected' : '') + '>كل ' + esc(c.name) + ' (' + c.n + ')</option>' +
                    districtList(c.name).filter(function (d) { return d.n > 0; }).map(function (d) {
                        return '<option value="' + esc(c.name + '|' + d.name) + '"' + (f.city === c.name && f.district === d.name ? ' selected' : '') + '>حي ' + esc(d.name) + ' (' + d.n + ')</option>';
                    }).join('') + '</optgroup>';
            });
            ma.innerHTML = html;
        }
    }
    async function loadPlaces() {
        if (!window.db) return;
        try {
            var r = await Promise.all([
                window.db.from('cities').select('name,region,lat,lng,sort_order').order('sort_order'),
                window.db.from('districts').select('name,city,sort_order').order('sort_order')
            ]);
            if (!r[0].error) state.places.cities = r[0].data || [];
            if (!r[1].error) state.places.districts = r[1].data || [];
        } catch (e) {}
    }

    function loadLocal() {
        try { state.favorites = JSON.parse(localStorage.getItem(LS_FAV) || '[]').map(String); } catch (e) { state.favorites = []; }
    }
    function saveFav() { try { localStorage.setItem(LS_FAV, JSON.stringify(state.favorites)); } catch (e) {} }
    // قائمة المقارنة تبقى عند التنقل بين الصفحات (طوال الجلسة)
    function saveCompare() { try { sessionStorage.setItem('najd_compare', JSON.stringify(state.compare)); } catch (e) {} }
    function loadCompare() {
        try { state.compare = JSON.parse(sessionStorage.getItem('najd_compare') || '[]').map(String).filter(function (id) { return !!byId(id); }).slice(0, MAX_COMPARE); } catch (e) { state.compare = []; }
        if (state.compare.length) { renderCompareBar(); updateProfileCounts(); }
    }
    // رسائل قادمة من صفحات أخرى أو روابط قديمة
    function notices() {
        var q = new URLSearchParams(window.location.search);
        if (q.get('msg') === 'staff_only') setTimeout(function () { toast('لوحة الإدارة للمدير والموظفين فقط', 'error'); }, 400);
        var pid = q.get('property');
        if (pid && !byId(pid)) setTimeout(function () { toast('هذا العقار لم يعد متاحاً، وهذه عقارات مشابهة', 'error'); }, 500);
    }

    function countUp(el, to) {
        if (REDUCE || !to) { el.textContent = to; return; }
        var start = performance.now(), dur = 1100;
        (function f(t) {
            var k = Math.min(1, (t - start) / dur);
            k = 1 - Math.pow(1 - k, 4);
            el.textContent = Math.round(to * k);
            if (k < 1) requestAnimationFrame(f);
        })(start);
    }

    /* ============================================================
       الإقلاع
       ============================================================ */
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();

    async function init() {
        var t0 = Date.now();
        setTimeout(hideSplash, 6000); // شبكة بطيئة: لا تعلّق الشاشة
        loadLocal();
        bindEvents();
        setNav('home', true);
        renderSkeletons();
        renderFavoritesCount();
        renderUser();
        startPlaceholder();
        refreshAuth();

        await Promise.all([loadCategories(), loadProperties(), loadAmenities(), loadSettings(), loadPlaces()]);
        state.loaded = true;
        fillHeroTypes();
        renderFooter();
        if (PAGE === 'properties' || PAGE === 'map') readUrlFilters();
        fillPlaceSelects();
        loadCompare();
        applyFilters();
        notices();
        if (PAGE === 'map') setView('map');

        setTimeout(hideSplash, Math.max(0, 1300 - (Date.now() - t0)));
    }

    function hideSplash() {
        if (splashDone) return;
        splashDone = true;
        var s = $('splash');
        if (s) { s.classList.add('hide'); setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 800); }
        document.body.classList.add('ready');
        if (hasGsap()) {
            gsap.from('.app-header', { y: -40, opacity: 0, duration: .8, ease: 'power3.out', clearProps: 'all' });
            gsap.from('.bottom-nav', { y: 90, opacity: 0, duration: .9, ease: 'back.out(1.5)', delay: .35, clearProps: 'transform,opacity' });
        }
    }

    async function loadCategories() {
        if (!window.db) { state.categories = []; return; }
        try {
            var res = await window.db.from('property_categories').select('*').order('sort_order');
            state.categories = (res.data && res.data.length) ? res.data : [];
        } catch (e) { state.categories = []; }
    }

    async function loadProperties() {
        if (!window.db) { state.properties = []; return; }
        try {
            var res = await window.db.from('properties').select('*').order('created_at', { ascending: false });
            if (res.error) throw res.error;
            state.properties = (res.data || []).map(function (row) {
                return {
                    id: row.id,
                    code: row.code || 'غير محدد',
                    title: row.title || '',
                    description: row.description || '',
                    price: row.price || '',
                    type: row.type || '',
                    category: row.category || '',
                    status: row.status || 'available',
                    area: parseInt(row.area, 10) || 0,
                    region: String(row.region || '').trim(),
                    city: String(row.city || '').trim() || splitLoc(row.location).city,
                    district: String(row.district || '').trim() || splitLoc(row.location).district,
                    location: locText(row),
                    latitude: row.latitude || null,
                    longitude: row.longitude || null,
                    mapsUrl: /^https?:\/\/\S+$/i.test(row.maps_url || '') ? row.maps_url : '',
                    specs: row.specs || [],
                    features: row.features || [],
                    images: (row.images && row.images.length > 0) ? row.images : [NO_IMG],
                    videos: row.videos || [],
                    views: row.views || 0,
                    shares: Number(row.shares_count) || 0,
                    favs: Number(row.favorites_count) || 0,
                    agent: { name: row.agent_name || 'الوكيل', phone: row.agent_phone || '966500000000' },
                    adLicense: String(row.ad_license_no || '').trim(),
                    adExpiry: row.ad_license_expiry || '',
                    fal: String(row.fal_license || '').trim(),
                    date: row.created_at
                };
            });
        } catch (e) { state.properties = []; }
    }

    // بيانات المنشأة (رخصة فال والرقم الموحد) — تظهر على صفحة كل عقار
    async function loadSettings() {
        state.settings = {};
        if (!window.db) return;
        try {
            var res = await window.db.from('site_settings').select('*').eq('id', 1).maybeSingle();
            if (!res.error && res.data) state.settings = res.data;
        } catch (e) {}
    }

    /* ============================================================
       الحساب
       ============================================================ */
    async function refreshAuth() {
        var user = null;
        if (window.db && window.db.auth) {
            try {
                var res = await window.db.auth.getSession();
                user = res && res.data && res.data.session && res.data.session.user;
            } catch (e) {}
            try {
                window.db.auth.onAuthStateChange(function (ev, session) { setUser(session && session.user); });
            } catch (e) {}
        }
        setUser(user);
    }

    function setUser(user) {
        var prevId = state.user && state.user.id;
        if (user) {
            var md = user.user_metadata || {};
            var name = md.full_name || md.name || md.username || (user.email ? user.email.split('@')[0] : 'مستخدم');
            state.user = { id: user.id, name: String(name).trim() || 'مستخدم', email: user.email || '', phone: md.phone || '' };
        } else state.user = null;
        renderUser();
        if (state.user && state.user.id !== prevId) syncFavoritesFromCloud();
    }

    // مزامنة المفضلة مع حساب المستخدم: دمج ما في الجهاز مع ما في القاعدة
    async function syncFavoritesFromCloud() {
        if (!window.db || !state.user) return;
        try {
            var res = await window.db.from('favorites').select('property_id').eq('user_id', state.user.id);
            if (res.error) return;
            var cloud = (res.data || []).map(function (r) { return String(r.property_id); });
            var local = state.favorites.slice();
            var merged = cloud.slice();
            local.forEach(function (id) { if (merged.indexOf(id) === -1) merged.push(id); });
            // ارفع ما كان في الجهاز ولم يكن في الحساب
            var missing = local.filter(function (id) { return cloud.indexOf(id) === -1; });
            if (missing.length) {
                await window.db.from('favorites').upsert(missing.map(function (id) { return { user_id: state.user.id, property_id: id }; }), { onConflict: 'user_id,property_id' });
            }
            state.favorites = merged;
            saveFav();
            renderFavoritesCount(); syncCardStates(); renderProfileFavs(false);
        } catch (e) {}
    }

    function cloudFavorite(id, on) {
        if (!window.db || !state.user) return;
        try {
            if (on) window.db.from('favorites').upsert([{ user_id: state.user.id, property_id: id }], { onConflict: 'user_id,property_id' }).then(function () {});
            else window.db.from('favorites').delete().eq('user_id', state.user.id).eq('property_id', id).then(function () {});
        } catch (e) {}
    }

    // تسجيل حدث إحصائي (مشاركة / مفضلة) عبر دالة آمنة على الخادم
    // ---- تحليل التسويق: معرّف زائر مجهول + مصدر الزيارة + تسجيل الأحداث ----
    var VISITOR = (function () {
        try {
            var v = localStorage.getItem('awda_visitor');
            if (!v) { v = 'v_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); localStorage.setItem('awda_visitor', v); }
            return v;
        } catch (e) { return 'v_anon'; }
    })();
    // مصدر الزيارة يُحدد مرة واحدة في الجلسة: من وسم الرابط (src/utm_source) أو من الصفحة المحيلة
    var VISIT = (function () {
        var q = new URLSearchParams(window.location.search);
        var src = (q.get('src') || q.get('utm_source') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
        var ref = (q.get('by') || q.get('utm_campaign') || '').replace(/[^\w-]/g, '').slice(0, 60);
        try {
            var saved = JSON.parse(sessionStorage.getItem('awda_visit') || 'null');
            if (!src && saved) return saved;
        } catch (e) {}
        if (!src) {
            var r = document.referrer ? document.referrer.toLowerCase() : '';
            if (!r) src = 'direct';
            else if (r.indexOf(window.location.hostname) !== -1) src = 'direct';
            else if (/whatsapp/.test(r)) src = 'whatsapp';
            else if (/t\.me|telegram/.test(r)) src = 'telegram';
            else if (/snapchat/.test(r)) src = 'snapchat';
            else if (/instagram/.test(r)) src = 'instagram';
            else if (/twitter|x\.com/.test(r)) src = 'x';
            else if (/tiktok/.test(r)) src = 'tiktok';
            else if (/google/.test(r)) src = 'google';
            else { try { src = new URL(document.referrer).hostname.replace(/^www\./, '').slice(0, 30); } catch (e) { src = 'other'; } }
        }
        var v = { src: src, ref: ref };
        try { sessionStorage.setItem('awda_visit', JSON.stringify(v)); } catch (e) {}
        return v;
    })();
    // الجهاز والتطبيق الذي فُتح منه الموقع (من User-Agent): لمعرفة من أين يدخل الناس فعلاً
    var DEVICE = (function () {
        var ua = navigator.userAgent || '';
        var os = /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : /Windows/i.test(ua) ? 'windows' : /Macintosh/i.test(ua) ? 'mac' : 'other';
        var app = /Instagram/i.test(ua) ? 'instagram' : /Snapchat/i.test(ua) ? 'snapchat' : /FBAN|FBAV|FB_IAB/i.test(ua) ? 'facebook'
            : /Twitter|X11; Linux.*Twitter/i.test(ua) && /Twitter/i.test(ua) ? 'x' : /BytedanceWebview|TikTok|musical_ly/i.test(ua) ? 'tiktok'
            : /Telegram/i.test(ua) ? 'telegram' : /WhatsApp/i.test(ua) ? 'whatsapp' : /Line\//i.test(ua) ? 'line'
            : /EdgA|Edg\//i.test(ua) ? 'edge' : /SamsungBrowser/i.test(ua) ? 'samsung' : /CriOS|Chrome/i.test(ua) ? 'chrome' : /FxiOS|Firefox/i.test(ua) ? 'firefox' : /Safari/i.test(ua) ? 'safari' : 'browser';
        return { os: os, app: app };
    })();
    function logEvent(id, kind, src, ref) {
        if (!window.db) return;
        try {
            window.db.rpc('log_event', { pid: id, kind: kind, src: src || VISIT.src || null, ref: ref || VISIT.ref || null, visitor: VISITOR, device: DEVICE.os, app: DEVICE.app }).then(function () {});
        } catch (e) {}
    }
    // رابط العقار موسوم بالقناة ومن شاركه (لقياس مصدر الزيارات)
    function taggedUrl(p, channel) {
        var base = window.location.href.split('?')[0].split('#')[0] + '?property=' + p.id;
        var by = state.user ? state.user.id : 'visitor';
        return base + '&src=' + encodeURIComponent(channel) + '&by=' + encodeURIComponent(by);
    }
    function trackEvent(id, kind, delta) {
        if (kind === 'favorite') logEvent(id, delta < 0 ? 'unfavorite' : 'favorite');
        else logEvent(id, kind);
    }

    function renderUser() {
        var u = state.user;
        var h = new Date().getHours();
        var g = h < 5 ? 'مساء الخير' : h < 12 ? 'صباح الخير' : h < 17 ? 'طاب يومك' : 'مساء الخير';
        var gEl = $('hero-greeting'); if (gEl) gEl.textContent = g;

        var first = u ? u.name.split(' ')[0].substring(0, 20) : 'زائر';
        var nEl = $('welcome-name'); if (nEl) nEl.textContent = first;
        ['header-login', 'menu-login'].forEach(function (id) { var a = $(id); if (a) a.hidden = !!u; });

        var initial = u ? (Array.from(u.name)[0] || '؟').toUpperCase() : '';
        var ic = $('profile-btn-icon'), ini = $('profile-btn-initial');
        if (ic && ini) {
            ic.style.display = u ? 'none' : '';
            ini.hidden = !u;
            ini.textContent = initial;
        }

        $('profile-initial').textContent = u ? initial : '؟';
        $('profile-avatar').classList.toggle('guest', !u);
        $('profile-name').textContent = u ? u.name : 'زائر';
        $('profile-email').textContent = u ? u.email : '';
        $('profile-role').textContent = u ? 'أهلاً بك' : 'أنت تتصفح كزائر';
        $('login-link').hidden = !!u;
        $('logout-btn').hidden = !u;
        var mi = $('my-info');
        if (mi) {
            mi.hidden = !u;
            if (u && !mi.dataset.filled) { $('mi-name').value = u.name; $('mi-phone').value = u.phone || ''; mi.dataset.filled = '1'; }
            if (!u) { delete mi.dataset.filled; mi.open = false; }
        }
        resetLogoutBtn();
    }

    // تعديل بيانات العميل: الاسم والجوال (عبر دالة آمنة على الخادم) وكلمة المرور
    async function saveMyInfo(e) {
        e.preventDefault();
        var note = $('mi-note'), btn = $('mi-save');
        var name = $('mi-name').value.trim(), phone = $('mi-phone').value.replace(/[\s\-()]/g, ''), pass = $('mi-pass').value;
        note.className = 'cf-note';
        if (name.length < 2) { note.textContent = 'اكتب اسمك (حرفان على الأقل)'; note.classList.add('err'); return; }
        if (phone && !/^\+?\d{9,15}$/.test(phone)) { note.textContent = 'اكتب رقم جوال صحيح مثل 05xxxxxxxx'; note.classList.add('err'); return; }
        if (pass && pass.length < 8) { note.textContent = 'كلمة المرور 8 أحرف على الأقل'; note.classList.add('err'); return; }
        if (!window.db || !state.user) return;
        btn.disabled = true;
        try {
            var upd = { data: { full_name: name, phone: phone } };
            if (pass) upd.password = pass;
            var r1 = await window.db.auth.updateUser(upd);
            if (r1.error) throw r1.error;
            var r2 = await window.db.rpc('update_my_profile', { p_full_name: name, p_phone: phone || null });
            if (r2.error) console.warn('update_my_profile:', r2.error.message);
            state.user.name = name; state.user.phone = phone;
            $('mi-pass').value = '';
            renderUser();
            note.textContent = pass ? 'حُفظت بياناتك وكلمة المرور الجديدة' : 'حُفظت بياناتك'; note.classList.add('ok');
        } catch (err) {
            var m = String((err && err.message) || '').toLowerCase();
            note.textContent = m.indexOf('different from the old') !== -1 ? 'اختر كلمة مرور مختلفة عن القديمة' : m.indexOf('weak') !== -1 ? 'كلمة المرور ضعيفة، اختر أقوى' : 'تعذّر الحفظ، حاول مرة أخرى';
            note.classList.add('err');
        } finally { btn.disabled = false; }
    }

    var logoutTimer = null;
    function resetLogoutBtn() {
        var b = $('logout-btn');
        if (!b) return;
        clearTimeout(logoutTimer);
        b.classList.remove('confirm');
        b.querySelector('span').textContent = 'تسجيل الخروج';
    }

    async function onLogoutClick() {
        var b = $('logout-btn');
        if (!b.classList.contains('confirm')) {
            b.classList.add('confirm');
            b.querySelector('span').textContent = 'اضغط مرة أخرى للتأكيد';
            clearTimeout(logoutTimer);
            logoutTimer = setTimeout(resetLogoutBtn, 3500);
            return;
        }
        resetLogoutBtn();
        try {
            if (window.db && window.db.auth) await window.db.auth.signOut();
        } catch (e) { toast('تعذر تسجيل الخروج', 'error'); return; }
        setUser(null);
        closeSheet('profile-sheet');
        toast('تم تسجيل الخروج', 'success');
    }

    function openProfile() {
        renderProfileFavs(true);
        updateProfileCounts();
        openSheet('profile-sheet');
        if (hasGsap()) {
            gsap.from('.profile-hero, .pstat', { y: 26, opacity: 0, duration: .6, stagger: .07, ease: 'power3.out', delay: .12, clearProps: 'all' });
        }
    }

    function updateProfileCounts() {
        $('pf-fav-count').textContent = state.favorites.length;
        $('pf-cmp-count').textContent = state.compare.length;
    }

    function renderProfileFavs(animate) {
        var body = $('favorites-body');
        var list = state.properties.filter(function (p) { return state.favorites.indexOf(String(p.id)) !== -1; });
        if (!list.length) {
            body.innerHTML = '<div class="drawer-empty"><div class="e-ico"><i class="ph-fill ph-heart"></i></div><p>لا توجد عقارات في المفضلة بعد</p><small>اضغط على القلب في أي عقار لحفظه هنا</small></div>';
            return;
        }
        body.innerHTML = list.map(function (p) {
            return '<div class="fav-item" data-fav-open="' + esc(p.id) + '"><img src="' + esc(p.images[0]) + '" alt="">' +
                '<div class="fav-info"><div class="fav-title">' + esc(p.title) + '</div><div class="fav-price">' + esc(fmtPrice(p)) + '</div></div>' +
                '<button class="fav-remove" data-act="fav" data-id="' + esc(p.id) + '" aria-label="إزالة"><i class="ph ph-heart-break"></i></button></div>';
        }).join('');
        body.querySelectorAll('[data-fav-open]').forEach(function (el) {
            el.onclick = function (e) {
                if (e.target.closest('[data-act]')) return;
                closeSheet('profile-sheet');
                openPreview(el.dataset.favOpen);
            };
        });
        if (animate && hasGsap()) {
            gsap.from('.fav-item', { x: 40, opacity: 0, duration: .55, stagger: .06, ease: 'power3.out', delay: .25, clearProps: 'all' });
        }
    }

    /* ============================================================
       الأوراق والقفل والتنقل
       ============================================================ */
    function isOpen(id) { var e = $(id); return !!(e && e.classList.contains('open')); }

    function syncLock() {
        var anySheet = SHEETS.some(isOpen);
        var prev = $('preview-overlay').classList.contains('open');
        document.body.classList.toggle('locked', anySheet || prev);
        $('backdrop').classList.toggle('show', anySheet);
        setNav(isOpen('profile-sheet') ? 'profile' : (state.view === 'map' ? 'map' : 'home'));
    }
    function openSheet(id) { $(id).classList.add('open'); syncLock(); }
    function closeSheet(id) {
        var e = $(id); if (e) e.classList.remove('open');
        if (id === 'profile-sheet') resetLogoutBtn();
        syncLock();
    }
    function closeAllSheets() { SHEETS.forEach(function (id) { var e = $(id); if (e) e.classList.remove('open'); }); resetLogoutBtn(); syncLock(); }

    function setNav(name, instant) {
        var nav = $('bottom-nav'), pill = $('nav-pill'), target = null;
        if (!nav || !pill) return;
        nav.querySelectorAll('.nav-item[data-nav]').forEach(function (b) {
            var on = b.dataset.nav === name;
            var wasOn = b.classList.contains('active');
            b.classList.toggle('active', on);
            var i = b.querySelector('i');
            if (on !== wasOn || instant) i.className = (on ? 'ph-fill' : 'ph') + ' ph-' + b.dataset.icon;
            if (on) target = b;
        });
        if (!target) return;
        pill.style.width = target.offsetWidth + 'px';
        pill.style.transform = 'translateX(' + target.offsetLeft + 'px)';
        if (instant) requestAnimationFrame(function () { requestAnimationFrame(function () { pill.classList.add('anim'); }); });
    }

    /* ============================================================
       الأحداث
       ============================================================ */
    function bindEvents() {
        var si = $('search-input');
        si.addEventListener('input', onSearchInput);
        si.addEventListener('focus', onSearchInput);
        $('search-clear').onclick = clearSearch;

        $('theme-btn').onclick = toggleTheme;
        var mtb = $('menu-theme'); if (mtb) mtb.onclick = function () { toggleTheme(); };
        applyTheme(currentTheme());
        // المدينة ← الحي (القائمة تتفلتر حسب المدينة)
        [['hs-city', 'hs-dist'], ['filter-city', 'filter-dist']].forEach(function (pair) {
            var c = $(pair[0]); if (!c) return;
            c.addEventListener('change', function () { $(pair[1]).innerHTML = districtOptions(c.value, ''); });
        });
        var ma = $('map-area'); if (ma) ma.addEventListener('change', onMapArea);
        var mlh = $('ml-head'); if (mlh) mlh.onclick = toggleMapList;
        var mlb = $('ml-body'); if (mlb) {
            mlb.addEventListener('mouseover', function (e) { var c = e.target.closest('[data-ml]'); hlPin(c ? c.dataset.ml : null); });
            mlb.addEventListener('mouseleave', function () { hlPin(null); });
        }
        var mif = $('my-info-form'); if (mif) mif.addEventListener('submit', saveMyInfo);
        $('favorites-btn').onclick = openProfile;
        $('profile-btn').onclick = openProfile;
        $('profile-close').onclick = function () { closeSheet('profile-sheet'); };
        $('logout-btn').onclick = onLogoutClick;

        $('filter-toggle-btn').onclick = openFilters;
        $('filter-sheet-close').onclick = function () { closeSheet('filter-sheet'); };
        $('filter-apply-btn').onclick = applyFiltersFromSheet;
        $('filter-reset-btn').onclick = resetFilters;
        $('backdrop').onclick = closeAllSheets;

        $('sort-btn').onclick = function (e) { e.stopPropagation(); $('sort-menu').classList.toggle('open'); };
        document.querySelectorAll('#sort-menu button').forEach(function (b) { b.onclick = function () { setSort(b.dataset.sort); }; });
        document.addEventListener('click', function (e) {
            if (!e.target.closest('.sort-dropdown')) $('sort-menu').classList.remove('open');
            if (!e.target.closest('.search-wrap')) $('search-suggestions').classList.remove('show');
        });

        document.querySelectorAll('.view-btn').forEach(function (b) { b.onclick = function () { setView(b.dataset.view); }; });

        $('compare-open-btn').onclick = function () { openCompare(); };
        $('compare-clear-btn').onclick = clearCompare;
        $('compare-close').onclick = function () { closeSheet('compare-modal'); };

        $('preview-close').onclick = function () { closePreview(); };
        $('share-close').onclick = function () { closeSheet('share-modal'); };
        document.querySelectorAll('.share-option').forEach(function (b) { b.onclick = function () { doShare(b.dataset.type); }; });

        document.querySelectorAll('.nav-item[data-nav]').forEach(function (b) {
            b.onclick = function () {
                var n = b.dataset.nav;
                if (n === 'home') goHome();
                else if (n === 'map') { closeAllSheets(); closePreview(); setView('map'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
                else if (n === 'profile') { if (isOpen('profile-sheet')) closeSheet('profile-sheet'); else openProfile(); }
            };
        });
        window.addEventListener('resize', function () {
            setNav(isOpen('profile-sheet') ? 'profile' : (state.view === 'map' ? 'map' : 'home'), true);
            fitMapFrame();
        });
        $('map-fit').onclick = function () {
            if (!state.map) return;
            if (state.mapBounds && state.mapBounds.length) { try { state.map.fitBounds(state.mapBounds, { padding: [60, 60], maxZoom: 14, animate: true }); } catch (e) {} }
            else state.map.setView(defaultCenter(), 12);
        };
        $('map-list').onclick = function () { setView('grid'); };
        $('map-layers').onclick = toggleMapLayer;
        $('map-locate').onclick = locateMe;
        $('map-chips').addEventListener('click', function (e) {
            var c = e.target.closest('[data-mchip]');
            if (c) onMapChip(c.dataset.mchip);
        });

        bindSite();

        var logo = $('home-logo-btn');
        logo.onclick = goHome;
        logo.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); } };

        document.addEventListener('keydown', function (e) {
            if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && $('preview-overlay').classList.contains('open') && state.gallerySwiper && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) {
                // الواجهة من اليمين لليسار: السهم الأيسر = الصورة التالية
                if (e.key === 'ArrowLeft') state.gallerySwiper.slideNext(); else state.gallerySwiper.slidePrev();
                return;
            }
            if (e.key !== 'Escape') return;
            if (SHEETS.some(isOpen)) closeAllSheets(); else closePreview();
        });

        // نقطة اللمس — منها تنفتح دائرة التفاصيل
        document.addEventListener('pointerdown', function (e) {
            lastPt = { x: e.clientX, y: e.clientY };
            ripple(e);
        }, true);

        bindScroll();
        bindPreviewScroll();
        bindTilt();

        window.addEventListener('popstate', function () { closePreview(true); });
        document.addEventListener('click', onGlobalClick);
    }

    /* ============================================================
       الواجهة: البحث الرئيسي، القائمة، الروابط، التذييل
       ============================================================ */
    function scrollToResults() {
        var t = $('results-toolbar');
        if (!t) return;
        var y = t.getBoundingClientRect().top + (window.scrollY || 0) - 76;
        try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, y); }
    }

    function fillHeroTypes() {
        var sel = $('hs-type');
        if (!sel) return;
        var cur = sel.value || 'all';
        sel.innerHTML = '<option value="all">جميع الأنواع</option>' +
            state.categories.map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>'; }).join('');
        sel.value = cur;
    }

    function syncHeroSearch() {
        var f = state.filters;
        if ($('hs-type')) $('hs-type').value = f.category || 'all';
        if ($('hs-deal')) $('hs-deal').value = f.transaction || '';
        if ($('hs-min')) $('hs-min').value = f.minPrice || '';
        if ($('hs-max')) $('hs-max').value = f.maxPrice || '';
        if ($('hs-city') && $('hs-city').value !== f.city) { $('hs-city').value = f.city; $('hs-dist').innerHTML = districtOptions(f.city, f.district); }
        if ($('hs-dist')) $('hs-dist').value = f.district;
    }

    // الصفحة الحالية (index / properties / map / about / contact)
    var PAGE = (document.body && document.body.dataset.page) || 'home';
    var PAGE_META = {
        properties: { t: 'العقارات', p: 'جميع العقارات المتاحة للبيع والإيجار، ابحث بالنوع والسعر أو بالحي.' },
        map: { t: 'الخريطة', p: '' },
        about: { t: 'لماذا نجد للعقار', p: 'منصة تجمع ما يحتاجه العميل ليقرر بثقة.' },
        contact: { t: 'تواصل معنا', p: 'أرسل استفسارك أو تواصل مع وكيل العقار مباشرة.' }
    };

    // فلاتر قادمة من الرابط (البحث من الرئيسية أو الضغط على تصنيف)
    function readUrlFilters() {
        var q = new URLSearchParams(window.location.search), f = state.filters;
        if (q.get('type')) f.category = q.get('type');
        if (q.get('deal')) f.transaction = q.get('deal');
        if (q.get('min')) f.minPrice = parseInt(q.get('min'), 10) || 0;
        if (q.get('max')) f.maxPrice = parseInt(q.get('max'), 10) || 0;
        if (q.get('amin')) f.minArea = parseInt(q.get('amin'), 10) || 0;
        if (q.get('amax')) f.maxArea = parseInt(q.get('amax'), 10) || 0;
        if (q.get('city')) f.city = q.get('city');
        if (q.get('dist')) f.district = q.get('dist');
        if (q.get('q')) { f.term = q.get('q'); var si = $('search-input'); if (si) si.value = f.term; }
    }

    function goProperties(params) {
        var q = new URLSearchParams();
        Object.keys(params).forEach(function (k) { if (params[k] && params[k] !== 'all') q.set(k, params[k]); });
        var qs = q.toString();
        window.location.href = 'properties.html' + (qs ? '?' + qs : '');
    }

    function onHeroSearch(e) {
        if (e) e.preventDefault();
        var vals = {
            type: $('hs-type').value || 'all', deal: $('hs-deal').value || '',
            min: parseInt($('hs-min').value, 10) || 0, max: parseInt($('hs-max').value, 10) || 0,
            city: $('hs-city') ? $('hs-city').value : '', dist: $('hs-dist') ? $('hs-dist').value : '',
            amin: state.filters.minArea || 0, amax: state.filters.maxArea || 0,
            q: $('search-input').value.trim()
        };
        if (vals.min && vals.max && vals.min > vals.max) { var t = vals.min; vals.min = vals.max; vals.max = t; toast('بدّلنا السعرين: أقل سعر كان أكبر من أعلى سعر'); }
        if (PAGE !== 'properties') return goProperties(vals);
        var f = state.filters;
        f.category = vals.type; f.transaction = vals.deal; f.minPrice = vals.min; f.maxPrice = vals.max; f.term = vals.q;
        f.city = vals.city; f.district = vals.dist;
        $('search-suggestions').classList.remove('show');
        if (state.view !== 'grid') setView('grid');
        applyFilters();
        setTimeout(scrollToResults, 60);
    }

    function toggleMenu(open) {
        var m = $('mobile-menu'), b = $('menu-btn');
        if (!m || !b) return;
        var show = typeof open === 'boolean' ? open : m.hidden;
        m.hidden = !show;
        b.setAttribute('aria-expanded', show ? 'true' : 'false');
        b.innerHTML = show ? '<i class="ph ph-x"></i>' : '<i class="ph ph-list"></i>';
    }

    function applyPageChrome() {
        document.querySelectorAll('[data-pg]').forEach(function (a) { a.classList.toggle('active', a.dataset.pg === PAGE); });
        var m = PAGE_META[PAGE];
        if (m) {
            $('page-h1').textContent = m.t; $('crumb-cur').textContent = m.t; $('page-p').textContent = m.p;
            document.title = m.t + ' — نجد للعقار';
        }
        if (PAGE === 'map') { var st = document.querySelector('.results-toolbar .section-title'); if (st) st.textContent = 'العقارات على الخريطة'; }
        if (PAGE === 'about') {
            var wh = document.querySelector('#why > .section-head h2'), wp = document.querySelector('#why > .section-head p');
            if (wh) wh.textContent = 'مزايا المنصة'; if (wp) wp.textContent = '';
        }
    }

    function bindSite() {
        applyPageChrome();
        var form = $('hero-search');
        if (form) form.addEventListener('submit', onHeroSearch);
        var mb = $('menu-btn');
        if (mb) mb.onclick = function (e) { e.stopPropagation(); toggleMenu(); };
        document.addEventListener('click', function (e) {
            if (!e.target.closest('#mobile-menu') && !e.target.closest('#menu-btn')) toggleMenu(false);
        });
        var chips = $('filter-chips');
        if (chips) chips.addEventListener('click', function (e) {
            var t = e.target.closest('.cat-tile');
            if (!t) return;
            // في الرئيسية: التصنيف يفتح صفحة العقارات مفلترة؛ في صفحة العقارات: فلترة في مكانها
            if (PAGE === 'home') { e.stopPropagation(); goProperties({ type: t.dataset.id }); }
            else setTimeout(scrollToResults, 80);
        }, true);
        // زر «القائمة» داخل الخريطة يفتح صفحة العقارات
        if (PAGE === 'map') { var ml = $('map-list'); if (ml) setTimeout(function () { ml.onclick = function () { var f = state.filters; goProperties({ type: f.category, deal: f.transaction, min: f.minPrice, max: f.maxPrice, amin: f.minArea, amax: f.maxArea, city: f.city, dist: f.district, q: f.term }); }; }, 0); }
        var cf = $('contact-form'); if (cf) cf.addEventListener('submit', onContactSubmit);
        var y = $('f-year'); if (y) y.textContent = new Date().getFullYear();
    }

    async function onContactSubmit(e) {
        e.preventDefault();
        var name = $('cf-name').value.trim(), phone = $('cf-phone').value.replace(/[\s\-()]/g, ''), msg = $('cf-msg').value.trim();
        var note = $('cf-note'), btn = $('cf-send');
        note.className = 'cf-note';
        if (name.length < 2) { note.textContent = 'اكتب اسمك'; note.classList.add('err'); return; }
        if (!/^\+?\d{9,15}$/.test(phone)) { note.textContent = 'اكتب رقم جوال صحيح'; note.classList.add('err'); return; }
        if (!window.db) { note.textContent = 'تعذّر الاتصال، حاول لاحقاً'; note.classList.add('err'); return; }
        btn.disabled = true;
        var res = await window.db.from('inquiries').insert([{ name: name, phone: phone, message: msg || null, property_title: 'استفسار عام (صفحة تواصل معنا)' }]);
        btn.disabled = false;
        if (res.error) { console.error(res.error); note.textContent = 'تعذّر الإرسال، حاول مرة أخرى'; note.classList.add('err'); return; }
        $('contact-form').reset();
        note.textContent = 'وصلنا استفسارك، وسنتواصل معك قريباً.'; note.classList.add('ok');
    }

    function renderFooter() {
        var S = state.settings || {};
        var fal = S.show_fal !== false && S.fal_license ? 'رخصة فال: ' + S.fal_license : '';
        var set = function (id, txt) { var el = $(id); if (!el) return; el.hidden = !txt; if (txt) el.querySelector('span').textContent = txt; };
        set('f-office', S.office_name || ''); set('c-office', S.office_name || '');
        set('f-fal', fal); set('c-fal', fal);
        var uni = S.unified_number ? 'الرقم الموحد: ' + S.unified_number : '';
        set('f-unified', uni); set('c-unified', uni);
        // تواصل مباشر مع المكتب (من الإعدادات)
        var phone = String(S.office_phone || '').trim(), wa = String(S.office_whatsapp || '').replace(/[^\d]/g, ''), mail = String(S.office_email || '').trim();
        if (wa.indexOf('05') === 0) wa = '966' + wa.slice(1);
        var link = function (id, href, txt) {
            var el = $(id); if (!el) return;
            el.hidden = !href;
            if (!href) return;
            var a = el.tagName === 'A' ? el : el.querySelector('a');
            a.href = href;
            if (txt) { var t = el.tagName === 'A' ? el.querySelector('span') : a; t.textContent = txt; }
        };
        link('c-phone', phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '', phone);
        link('c-wa', wa ? 'https://wa.me/' + wa : '', '');
        link('c-email', mail ? 'mailto:' + mail : '', mail);
        link('f-phone', phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '', phone);
        link('f-wa', wa ? 'https://wa.me/' + wa : '', '');
        link('f-email', mail ? 'mailto:' + mail : '', mail);
        var cd = $('c-direct'); if (cd) cd.hidden = !(phone || wa || mail);
    }

    function goHome() {
        if (PAGE !== 'home') { window.location.href = 'index.html'; return; }
        closeAllSheets();
        closePreview();
        if (state.view !== 'grid') setView('grid');
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
    }

    function ripple(e) {
        var t = e.target.closest && e.target.closest('.btn, .chip-option, .mini-btn, .toolbar-btn');
        if (!t || REDUCE) return;
        var r = t.getBoundingClientRect();
        var size = Math.max(r.width, r.height) * 2.2;
        var s = document.createElement('span');
        s.className = 'ripple-fx';
        s.style.width = s.style.height = size + 'px';
        s.style.left = (e.clientX - r.left - size / 2) + 'px';
        s.style.top = (e.clientY - r.top - size / 2) + 'px';
        t.appendChild(s);
        setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 700);
    }

    function onGlobalClick(e) {
        var t = e.target;
        if (!t.closest) return;

        var actEl = t.closest('[data-act]');
        if (actEl) {
            e.preventDefault(); e.stopPropagation();
            var a = actEl.dataset.act, id = actEl.dataset.id;
            if (a === 'fav') toggleFavorite(id, actEl);
            else if (a === 'compare') toggleCompare(id);
            else if (a === 'share') openShare(id);
            else if (a === 'whatsapp') contactAgent(id);
            else if (a === 'map') { var u = openMapLink(byId(id)); if (u) { logEvent(id, 'map'); window.open(u, '_blank', 'noopener'); } else toast('لا يوجد موقع محدد لهذا العقار', 'error'); }
            else if (a === 'directions') { var u2 = dirLink(byId(id)); if (u2) { logEvent(id, 'directions'); window.open(u2, '_blank', 'noopener'); } else toast('لا يوجد موقع محدد لهذا العقار', 'error'); }
            else if (a === 'cat') { state.filters.category = id; applyFilters(); }
            else if (a === 'reset') resetFilters();
            return;
        }

        var chip = t.closest('.chip-option[data-val]');
        if (chip) {
            var group = chip.parentNode;
            var wasActive = chip.classList.contains('active');
            group.querySelectorAll('.chip-option').forEach(function (c) { c.classList.remove('active'); });
            if (group.id === 'filter-categories') chip.classList.add('active');
            else if (!wasActive) chip.classList.add('active');
            return;
        }

        var card = t.closest('[data-card]');
        if (card) openPreview(card.dataset.card);
    }

    /* ============================================================
       التمرير: ترويسة، تقدّم، بارالاكس
       ============================================================ */
    function bindScroll() {
        var header = $('app-header'), prog = $('scroll-progress'), aurora = $('aurora');
        var lastY = 0, ticking = false;
        function frame() {
            var y = window.scrollY || 0;
            header.classList.toggle('is-scrolled', y > 12);
            var dy = y - lastY;
            if (y > 160 && dy > 5) header.classList.add('is-hidden');
            else if (dy < -5 || y <= 160) header.classList.remove('is-hidden');
            if (Math.abs(dy) > 5) lastY = y;
            var max = document.documentElement.scrollHeight - window.innerHeight;
            prog.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0) + ')';
            if (!REDUCE) aurora.style.transform = 'translateY(' + (-Math.min(y * .12, 140)) + 'px)';
            ticking = false;
        }
        window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
    }

    function bindPreviewScroll() {
        var pc = document.querySelector('.preview-content');
        var ticking = false;
        pc.addEventListener('scroll', function () {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(function () {
                var y = pc.scrollTop;
                var g = pc.querySelector('.gallery');
                if (g) g.style.setProperty('--sy', y);
                var gh = g ? g.offsetHeight : 300;
                $('topbar-price').classList.toggle('show', y > gh - 90);
                ticking = false;
            });
        }, { passive: true });
    }

    function bindTilt() {
        if (!window.matchMedia || !window.matchMedia('(hover:hover) and (pointer:fine)').matches || REDUCE) return;
        var cur = null;
        function reset(c) { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); }
        document.addEventListener('mousemove', function (e) {
            var c = e.target.closest ? e.target.closest('.p-card') : null;
            if (cur && cur !== c) reset(cur);
            cur = c;
            if (!c) return;
            var r = c.getBoundingClientRect();
            var px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5;
            c.style.setProperty('--ry', (px * 9).toFixed(2) + 'deg');
            c.style.setProperty('--rx', (-py * 9).toFixed(2) + 'deg');
            c.style.setProperty('--gx', ((px + .5) * 100).toFixed(1) + '%');
            c.style.setProperty('--gy', ((py + .5) * 100).toFixed(1) + '%');
        });
    }

    function startPlaceholder() {
        var input = $('search-input');
        var base = input.placeholder;
        var phrases = ['فيلا في حي الريان', 'شقة للإيجار في بريدة', 'أرض في حي الخليج', 'مزرعة قريبة', 'رمز العقار'];
        var pi = 0, ci = 0;
        if (REDUCE) return;
        (function tick() {
            if (document.activeElement === input || input.value) { input.placeholder = base; ci = 0; return setTimeout(tick, 1500); }
            var ph = phrases[pi];
            if (ci <= ph.length) { input.placeholder = 'ابحث عن ' + ph.slice(0, ci); ci++; setTimeout(tick, 85); }
            else setTimeout(function () { pi = (pi + 1) % phrases.length; ci = 0; tick(); }, 1900);
        })();
    }

    /* ============================================================
       البحث والفلاتر
       ============================================================ */
    function onSearchInput() {
        var v = $('search-input').value;
        state.filters.term = v.trim();
        $('search-clear').classList.toggle('active', v.length > 0);
        showSuggestions(v);
        applyFilters();
    }

    function showSuggestions(term) {
        var box = $('search-suggestions');
        term = term.trim().toLowerCase();
        if (term.length < 2) { box.classList.remove('show'); box.innerHTML = ''; return; }
        var matches = state.properties.filter(function (p) {
            return (p.title || '').toLowerCase().indexOf(term) !== -1 ||
                   (p.location || '').toLowerCase().indexOf(term) !== -1 ||
                   (p.district || '').toLowerCase().indexOf(term) !== -1 ||
                   (p.code || '').toLowerCase().indexOf(term) !== -1;
        }).slice(0, 5);
        if (!matches.length) { box.classList.remove('show'); return; }
        box.innerHTML = matches.map(function (p) {
            return '<button class="suggestion-item" data-suggest="' + esc(p.id) + '"><i class="ph ph-house-line"></i>' +
                '<div class="suggestion-text"><b>' + esc(p.title) + '</b><small>' + esc(p.location) + '</small></div></button>';
        }).join('');
        box.classList.add('show');
        box.querySelectorAll('[data-suggest]').forEach(function (b) {
            b.onclick = function () { box.classList.remove('show'); openPreview(b.dataset.suggest); };
        });
    }

    function clearSearch() {
        $('search-input').value = '';
        state.filters.term = '';
        $('search-clear').classList.remove('active');
        $('search-suggestions').classList.remove('show');
        applyFilters();
    }

    function applyFilters() {
        var f = state.filters;
        // أي تغيير في الفلاتر يعيد ضبط إطار الخريطة على النتائج الجديدة
        var fsig = JSON.stringify(f);
        if (fsig !== state.filterSig) { state.filterSig = fsig; state.mapFitPending = true; }
        var result = state.properties.filter(function (p) {
            if (f.category !== 'all' && p.type !== f.category) return false;
            if (f.transaction && p.category !== f.transaction) return false;
            var price = num(p.price);
            if (f.minPrice && price < f.minPrice) return false;
            if (f.maxPrice && price > f.maxPrice) return false;
            if (f.minArea && p.area < f.minArea) return false;
            if (f.maxArea && p.area > f.maxArea) return false;
            if (f.city && p.city !== f.city) return false;
            if (f.district && p.district !== f.district) return false;
            if (f.term) {
                var hay = (p.title + ' ' + p.location + ' ' + p.city + ' ' + p.district + ' ' + p.region + ' ' + p.code + ' ' + p.description).toLowerCase();
                if (hay.indexOf(f.term.toLowerCase()) === -1) return false;
            }
            return true;
        });

        result.sort(function (a, b) {
            switch (state.sort) {
                case 'price-asc': return num(a.price) - num(b.price);
                case 'price-desc': return num(b.price) - num(a.price);
                case 'area-asc': return a.area - b.area;
                case 'area-desc': return b.area - a.area;
                case 'favs': return (b.favs || 0) - (a.favs || 0);
                case 'shares': return (b.shares || 0) - (a.shares || 0);
                case 'views': return (b.views || 0) - (a.views || 0);
                default: return new Date(b.date || 0) - new Date(a.date || 0);
            }
        });

        state.filtered = result;
        syncHeroSearch();
        renderCats();
        renderStats();
        renderFeatured();
        renderTrending();
        renderResults();
        updateActiveFiltersCount();
    }

    // الأكثر رواجاً: الأكثر تفضيلاً والأكثر مشاركة (تظهر عندما لا توجد فلاتر)
    function renderTrending() {
        var sec = $('trending-section');
        if (!sec) return;
        if (state.view === 'map' || hasActiveFilters()) { sec.hidden = true; return; }
        var avail = state.properties.filter(function (p) { return p.status === 'available'; });
        var favs = avail.filter(function (p) { return p.favs > 0; }).sort(function (a, b) { return b.favs - a.favs; }).slice(0, 6);
        var shares = avail.filter(function (p) { return p.shares > 0; }).sort(function (a, b) { return b.shares - a.shares; }).slice(0, 6);
        if (!favs.length && !shares.length) { sec.hidden = true; return; }
        sec.hidden = false;
        var row = function (list, icon, key, label) {
            return list.map(function (p, i) {
                return '<button class="trend-card" data-card="' + esc(p.id) + '">' +
                    '<span class="trend-rank">' + (i + 1) + '</span>' +
                    '<img src="' + esc(p.images[0]) + '" alt="" loading="lazy">' +
                    '<span class="trend-info"><b>' + esc(p.title) + '</b><small>' + esc(fmtPrice(p)) + '</small></span>' +
                    '<span class="trend-count"><i class="ph-fill ' + icon + '"></i>' + p[key] + '</span></button>';
            }).join('');
        };
        $('trend-favs').innerHTML = favs.length ? row(favs, 'ph-heart', 'favs') : '';
        $('trend-shares').innerHTML = shares.length ? row(shares, 'ph-share-network', 'shares') : '';
        $('trend-favs-wrap').hidden = !favs.length;
        $('trend-shares-wrap').hidden = !shares.length;
    }

    function applyFiltersFromSheet() {
        var f = state.filters, swapped = false;
        f.minPrice = parseInt($('filter-min-price').value, 10) || 0;
        f.maxPrice = parseInt($('filter-max-price').value, 10) || 0;
        f.minArea = parseInt($('filter-min-area').value, 10) || 0;
        f.maxArea = parseInt($('filter-max-area').value, 10) || 0;
        if (f.minPrice && f.maxPrice && f.minPrice > f.maxPrice) { var t = f.minPrice; f.minPrice = f.maxPrice; f.maxPrice = t; swapped = true; }
        if (f.minArea && f.maxArea && f.minArea > f.maxArea) { var t2 = f.minArea; f.minArea = f.maxArea; f.maxArea = t2; swapped = true; }
        var tr = document.querySelector('#filter-transactions .chip-option.active');
        f.transaction = tr ? tr.dataset.val : '';
        var ct = document.querySelector('#filter-categories .chip-option.active');
        f.category = ct ? ct.dataset.val : 'all';
        if ($('filter-city')) { f.city = $('filter-city').value; f.district = $('filter-dist').value; }
        f.term = $('search-input').value.trim();
        closeSheet('filter-sheet');
        // من الرئيسية أو أي صفحة أخرى: النتائج تُعرض في صفحة العقارات بكل الفلاتر
        if (PAGE !== 'properties' && PAGE !== 'map') {
            return goProperties({ type: f.category, deal: f.transaction, min: f.minPrice, max: f.maxPrice, amin: f.minArea, amax: f.maxArea, city: f.city, dist: f.district, q: f.term });
        }
        fillPlaceSelects();
        applyFilters();
        if (PAGE === 'properties') setTimeout(scrollToResults, 80);
        toast(swapped ? 'بدّلنا القيم المقلوبة في النطاق، وهذه النتائج' : countLabel(state.filtered.length) + ' مطابقة', 'success');
    }

    function resetFilters() {
        state.filters = { category: 'all', transaction: '', minPrice: 0, maxPrice: 0, minArea: 0, maxArea: 0, term: state.filters.term, city: '', district: '' };
        fillPlaceSelects();
        ['filter-min-price', 'filter-max-price', 'filter-min-area', 'filter-max-area'].forEach(function (id) { $(id).value = ''; });
        document.querySelectorAll('#filter-transactions .chip-option').forEach(function (b) { b.classList.remove('active'); });
        document.querySelectorAll('#filter-categories .chip-option').forEach(function (b) { b.classList.toggle('active', b.dataset.val === 'all'); });
        applyFilters();
        toast('تم إعادة التعيين');
    }

    function updateActiveFiltersCount() {
        var f = state.filters, c = 0;
        if (f.category !== 'all') c++;
        if (f.transaction) c++;
        if (f.minPrice || f.maxPrice) c++;
        if (f.minArea || f.maxArea) c++;
        if (f.city || f.district) c++;
        var el = $('active-filters-count');
        el.textContent = c; el.hidden = c === 0;
    }

    function hasActiveFilters() {
        var f = state.filters;
        return f.category !== 'all' || f.transaction || f.minPrice || f.maxPrice || f.minArea || f.maxArea || f.term || f.city || f.district;
    }

    function openFilters() {
        var box = $('filter-categories');
        box.innerHTML = '<button class="chip-option' + (state.filters.category === 'all' ? ' active' : '') + '" data-val="all">الكل</button>' +
            state.categories.map(function (c) {
                return '<button class="chip-option' + (state.filters.category === c.name ? ' active' : '') + '" data-val="' + esc(c.name) + '"><i class="ph ' + catIcon(c.name) + '"></i> ' + esc(c.name) + '</button>';
            }).join('');
        document.querySelectorAll('#filter-transactions .chip-option').forEach(function (b) { b.classList.toggle('active', b.dataset.val === state.filters.transaction); });
        $('filter-min-price').value = state.filters.minPrice || '';
        $('filter-max-price').value = state.filters.maxPrice || '';
        $('filter-min-area').value = state.filters.minArea || '';
        $('filter-max-area').value = state.filters.maxArea || '';
        if ($('filter-city')) { $('filter-city').innerHTML = cityOptions(state.filters.city); $('filter-dist').innerHTML = districtOptions(state.filters.city, state.filters.district); }
        openSheet('filter-sheet');
    }

    function setSort(mode) {
        state.sort = mode;
        var labels = { 'newest': 'الأحدث', 'price-asc': 'السعر ↑', 'price-desc': 'السعر ↓', 'area-asc': 'المساحة ↑', 'area-desc': 'المساحة ↓', 'favs': 'الأكثر تفضيلاً', 'shares': 'الأكثر مشاركة', 'views': 'الأكثر مشاهدة' };
        $('sort-label').textContent = labels[mode] || 'الأحدث';
        document.querySelectorAll('#sort-menu button').forEach(function (b) { b.classList.toggle('active', b.dataset.sort === mode); });
        $('sort-menu').classList.remove('open');
        applyFilters();
    }

    function setView(mode) {
        state.view = mode;
        document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.view === mode); });
        var isMap = mode === 'map';
        document.body.classList.toggle('map-mode', isMap);
        $('properties-container').style.display = isMap ? 'none' : '';
        $('map-frame').style.display = isMap ? '' : 'none';
        $('featured-section').style.display = isMap ? 'none' : '';
        $('trending-section').style.display = isMap ? 'none' : '';
        if (isMap) {
            window.scrollTo(0, 0);
            requestAnimationFrame(function () { fitMapFrame(); renderMap(); writeMapHash(); });
        } else {
            renderResults(); renderFeatured();
            if (/^#map=/.test(window.location.hash)) { try { history.replaceState(history.state, '', window.location.pathname + window.location.search); } catch (e) {} }
        }
        syncLock();
    }

    // يضبط ارتفاع إطار الخريطة ليملأ المساحة المتبقية بين الأدوات والشريط السفلي في أي هاتف
    function fitMapFrame() {
        var fr = $('map-frame');
        if (!fr || state.view !== 'map' || fr.style.display === 'none') return;
        fr.classList.toggle('has-compare', !$('compare-bar').hidden);
        var top = fr.getBoundingClientRect().top + (window.scrollY || 0);
        var mb = parseFloat(getComputedStyle(fr).marginBottom) || 0;
        var vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
        fr.style.height = Math.max(260, Math.round(vh - top - mb)) + 'px';
        if (state.map) state.map.invalidateSize();
    }

    /* ============================================================
       العرض
       ============================================================ */
    function renderSkeletons() {
        $('properties-container').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    }

    function renderStats() {
        var box = $('hero-stats');
        var avail = state.properties.filter(function (p) { return p.status === 'available'; }).length;
        var key = avail + '|' + state.categories.length;
        if (state.statKey === key) return;
        state.statKey = key;
        box.innerHTML =
            '<span class="stat-pill"><i class="ph-fill ph-buildings"></i><b data-n="' + avail + '">0</b> ' + (avail === 1 ? 'عقار متاح' : avail === 2 ? 'عقاران متاحان' : avail >= 3 && avail <= 10 ? 'عقارات متاحة' : 'عقاراً متاحاً') + '</span>' +
            '<span class="stat-pill"><i class="ph-fill ph-squares-four"></i><b data-n="' + state.categories.length + '">0</b> ' + (state.categories.length >= 3 && state.categories.length <= 10 ? 'تصنيفات' : 'تصنيفاً') + '</span>';
        setTimeout(function () {
            box.querySelectorAll('b[data-n]').forEach(function (b) { countUp(b, parseInt(b.dataset.n, 10) || 0); });
        }, 750);
    }

    function renderCats() {
        var box = $('filter-chips');
        var counts = { all: state.properties.length };
        state.categories.forEach(function (c) { counts[c.name] = 0; });
        state.properties.forEach(function (p) { if (counts[p.type] !== undefined) counts[p.type]++; });

        var sig = JSON.stringify(counts);
        if (sig !== state.catSig) {
            var first = !state.catSig;
            state.catSig = sig;
            var i = 0;
            var tile = function (val, label, icon, count) {
                return '<button class="cat-tile' + (first ? ' pop' : '') + '" style="--i:' + (i++) + '" data-act="cat" data-id="' + esc(val) + '">' +
                    '<span class="cat-ico"><i class="ph ' + icon + '"></i></span>' +
                    '<span class="cat-label">' + esc(label) + '</span><span class="cat-count">' + count + '</span></button>';
            };
            // التصنيف الذي ليس فيه عقارات لا يظهر للزائر
            box.innerHTML = tile('all', 'الكل', 'ph-squares-four', counts.all) +
                state.categories.filter(function (c) { return counts[c.name] > 0 || c.name === state.filters.category; })
                    .map(function (c) { return tile(c.name, c.name, catIcon(c.name), counts[c.name] || 0); }).join('');
        }

        var activeEl = null;
        box.querySelectorAll('.cat-tile').forEach(function (t) {
            var on = t.dataset.id === state.filters.category;
            if (on && !t.classList.contains('active')) activeEl = t;
            t.classList.toggle('active', on);
        });
        // تمرير أفقي داخل الشريط فقط (scrollIntoView كان يُنزل الصفحة كلها عند الفتح)
        if (activeEl && state.loaded && box.scrollWidth > box.clientWidth) {
            var left = activeEl.offsetLeft - (box.clientWidth - activeEl.offsetWidth) / 2;
            try { box.scrollTo({ left: left, behavior: 'smooth' }); } catch (e) { box.scrollLeft = left; }
        }
    }

    function renderFeatured() {
        var sec = $('featured-section');
        if (state.view === 'map') return;
        var items = state.properties.filter(function (p) { return p.status === 'available'; }).slice(0, 8);
        if (hasActiveFilters() || items.length < 2) { sec.hidden = true; return; }

        var sig = items.map(function (p) { return p.id; }).join(',');
        if (sig === state.featSig && state.featSwiper) { sec.hidden = false; return; }
        state.featSig = sig;
        if (state.featSwiper) { try { state.featSwiper.destroy(true, true); } catch (e) {} state.featSwiper = null; }
        sec.hidden = false;

        $('feat-wrapper').innerHTML = items.map(function (p) {
            return '<div class="swiper-slide feat-slide"><article class="feat-card" data-card="' + esc(p.id) + '">' +
                '<img src="' + esc(p.images[0]) + '" alt="" loading="lazy">' +
                '<div class="feat-top"><span class="chip-glass glass">' + esc(p.type) + '</span>' +
                '<span class="chip-glass glass">' + esc(p.category) + '</span></div>' +
                '<div class="feat-info"><div class="feat-price">' + esc(fmtPrice(p)) + '</div>' +
                '<div class="feat-title">' + esc(p.title) + '</div>' +
                '<div class="feat-loc"><i class="ph ph-map-pin"></i><span>' + esc(p.location) + '</span></div></div>' +
            '</article></div>';
        }).join('');

        if (typeof Swiper === 'undefined') return;
        function fx(sw) {
            var wide = window.innerWidth >= 768;   // على الشاشات العريضة تظهر عدة بطاقات معاً: بلا تصغير أو تعتيم
            sw.slides.forEach(function (s) {
                if (wide) { var c0 = s.firstElementChild; if (c0) { c0.style.transform = ''; c0.style.opacity = ''; var i0 = c0.querySelector('img'); if (i0) i0.style.transform = ''; } return; }
                var pr = Math.max(-1.5, Math.min(1.5, s.progress));
                var card = s.firstElementChild, img = card && card.querySelector('img');
                if (!card) return;
                var k = Math.min(1, Math.abs(pr));
                card.style.transform = 'scale(' + (1 - k * .09) + ')';
                card.style.opacity = String(1 - k * .35);
                if (img) img.style.transform = 'translateX(' + (pr * 34) + 'px)';
            });
        }
        state.featSwiper = new Swiper('#feat-swiper', {
            // البطاقة الأولى تلتصق بالحافة بدل التوسط (لا فراغ قبلها)، وإن قلّت البطاقات عن عرض الشاشة تتوسط كمجموعة
            slidesPerView: 'auto', spaceBetween: 12, centeredSlides: true, centeredSlidesBounds: true, centerInsufficientSlides: true, grabCursor: true,
            watchSlidesProgress: true, resistanceRatio: .6, speed: 500,
            on: { init: fx, progress: fx, setTranslate: fx, resize: fx }
        });
    }

    function renderResults() {
        $('results-count').textContent = countLabel(state.filtered.length);
        if (state.view === 'map') { renderMap(); return; }
        var box = $('properties-container');

        var sig = state.filtered.map(function (p) { return p.id; }).join(',');
        if (sig === state.lastSig && box.children.length && !box.querySelector('.skeleton')) return;
        state.lastSig = sig;

        if (state.filtered.length === 0) {
            box.innerHTML = '<div class="empty-results"><div class="e-ico"><i class="ph ph-house-simple"></i></div>' +
                '<h3>لا توجد نتائج</h3><p>' + (state.filters.district ? 'لا توجد عقارات مطابقة في حي ' + esc(state.filters.district) + ' حالياً. جرّب حياً آخر أو أزل بعض الفلاتر' : 'جرّب تعديل البحث أو الفلاتر') + '</p>' +
                '<button class="btn btn-primary" data-act="reset"><i class="ph ph-arrow-counter-clockwise"></i> إعادة تعيين</button></div>';
            return;
        }

        box.innerHTML = state.filtered.map(cardHtml).join('');
        observeReveal(box);
    }

    function observeReveal(box) {
        var cards = box.querySelectorAll('.p-card');
        if (revealIO) { revealIO.disconnect(); revealIO = null; }
        if (!('IntersectionObserver' in window) || REDUCE) { cards.forEach(function (c) { c.classList.add('in'); }); return; }
        revealIO = new IntersectionObserver(function (entries) {
            var vis = entries.filter(function (e) { return e.isIntersecting; });
            vis.forEach(function (e, i) {
                e.target.style.setProperty('--d', (i * 80) + 'ms');
                e.target.classList.add('in');
                revealIO.unobserve(e.target);
            });
        }, { threshold: .06, rootMargin: '0px 0px -30px 0px' });
        cards.forEach(function (c) { revealIO.observe(c); });
    }

    function cardHtml(p) {
        var isFav = state.favorites.indexOf(String(p.id)) !== -1;
        var inCmp = state.compare.indexOf(String(p.id)) !== -1;
        var closed = p.status === 'sold' || p.status === 'rented';
        var media = (p.images || []).length + (p.videos || []).length;
        var tags = [];
        if (p.area) tags.push('<span class="p-tag"><i class="ph ph-ruler"></i>' + p.area + ' م²</span>');
        if (p.favs) tags.push('<span class="p-tag p-tag-fav"><i class="ph-fill ph-heart"></i>' + p.favs + '</span>');
        if (p.shares) tags.push('<span class="p-tag"><i class="ph ph-share-network"></i>' + p.shares + '</span>');
        visibleFeatures(p).slice(0, 2).forEach(function (f) {
            tags.push('<span class="p-tag"><i class="ph ' + amenityIcon(f) + '"></i>' + esc(amenityLabel(f)) + '</span>');
        });

        return '<article class="p-card reveal' + (closed ? ' is-closed' : '') + '" data-card="' + esc(p.id) + '">' +
            '<div class="p-img">' +
                '<img src="' + esc(p.images[0]) + '" alt="" loading="lazy">' +
                '<span class="p-badge glass">' + esc(p.type) + '</span>' +
                (media > 1 ? '<span class="p-media glass"><i class="ph ph-images"></i>' + media + '</span>' : '') +
                '<span class="p-price">' + esc(fmtPrice(p)) + '</span>' +
                (closed ? '<div class="stamp status-' + p.status + '"><span>' + STATUS_LABELS[p.status].label + '</span></div>' : '') +
                '<button class="p-fav glass' + (isFav ? ' on' : '') + '" data-act="fav" data-id="' + esc(p.id) + '" aria-label="المفضلة"><i class="ph' + (isFav ? '-fill' : '') + ' ph-heart"></i></button>' +
            '</div>' +
            '<div class="p-body">' +
                '<h3 class="p-title">' + esc(p.title) + '</h3>' +
                '<div class="p-loc"><i class="ph ph-map-pin"></i><span>' + esc(p.location) + '</span></div>' +
                (tags.length ? '<div class="p-meta">' + tags.join('') + '</div>' : '') +
                '<div class="p-footer">' +
                    '<span class="deal-badge ' + (p.category === 'للإيجار' ? 'for-rent' : 'for-sale') + '">' + esc(p.category) + '</span>' +
                    '<div class="p-actions">' +
                        '<button class="mini-btn' + (inCmp ? ' on-compare' : '') + '" data-act="compare" data-id="' + esc(p.id) + '" aria-label="مقارنة"><i class="ph ph-scales"></i></button>' +
                        '<button class="mini-btn" data-act="map" data-id="' + esc(p.id) + '" aria-label="الموقع"><i class="ph ph-map-pin-line"></i></button>' +
                        '<button class="mini-btn" data-act="share" data-id="' + esc(p.id) + '" aria-label="مشاركة"><i class="ph ph-share-network"></i></button>' +
                    '</div>' +
                '</div>' +
            '</div>' +
        '</article>';
    }

    // تحديث حالة القلب والمقارنة على البطاقات دون إعادة بنائها
    function syncCardStates() {
        document.querySelectorAll('.p-card').forEach(function (card) {
            var id = card.dataset.card;
            var fav = state.favorites.indexOf(id) !== -1;
            var cmp = state.compare.indexOf(id) !== -1;
            var f = card.querySelector('.p-fav');
            if (f) { f.classList.toggle('on', fav); f.querySelector('i').className = 'ph' + (fav ? '-fill' : '') + ' ph-heart'; }
            var c = card.querySelector('[data-act="compare"]');
            if (c) c.classList.toggle('on-compare', cmp);
        });
        document.querySelectorAll('.ml-card').forEach(function (card) {
            var on = state.favorites.indexOf(card.dataset.ml) !== -1, b = card.querySelector('.ml-fav');
            if (b) { b.classList.toggle('on', on); b.querySelector('i').className = 'ph' + (on ? '-fill' : '') + ' ph-heart'; }
        });
    }

    /* ============================================================
       المفضلة
       ============================================================ */
    function burst(el) {
        if (!hasGsap() || !el) return;
        var r = el.getBoundingClientRect();
        var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        for (var i = 0; i < 11; i++) {
            (function (i) {
                var s = document.createElement('i');
                s.className = 'ph-fill ph-heart fx-heart';
                s.style.left = cx + 'px'; s.style.top = cy + 'px';
                s.style.fontSize = (11 + Math.random() * 11) + 'px';
                s.style.color = i % 3 === 0 ? '#FFC56B' : (i % 3 === 1 ? '#FF6B81' : '#60A5FA');
                document.body.appendChild(s);
                var a = Math.PI * 2 * i / 11 + Math.random() * .5, d = 40 + Math.random() * 42;
                gsap.fromTo(s, { x: 0, y: 0, xPercent: -50, yPercent: -50, scale: .3, opacity: 1 },
                    { x: Math.cos(a) * d, y: Math.sin(a) * d - 12, scale: 1, opacity: 0, rotation: (Math.random() - .5) * 100,
                      duration: .85 + Math.random() * .3, ease: 'power2.out',
                      onComplete: function () { if (s.parentNode) s.parentNode.removeChild(s); } });
            })(i);
        }
    }

    function toggleFavorite(id, srcEl) {
        id = String(id);
        var i = state.favorites.indexOf(id);
        var p = byId(id);
        if (i === -1) {
            state.favorites.push(id); burst(srcEl); toast('أضيف إلى مفضلتك', 'success');
            if (p) p.favs = (p.favs || 0) + 1;
            trackEvent(id, 'favorite', 1); cloudFavorite(id, true);
        } else {
            state.favorites.splice(i, 1); toast('أُزيل من المفضلة');
            if (p) p.favs = Math.max(0, (p.favs || 0) - 1);
            trackEvent(id, 'favorite', -1); cloudFavorite(id, false);
        }
        saveFav();
        renderTrending();
        renderFavoritesCount();
        syncCardStates();
        renderProfileFavs(false);
        syncPreviewButtons(id);
    }

    function renderFavoritesCount() {
        var el = $('fav-count');
        var c = state.favorites.length;
        if (el.textContent !== String(c) || el.hidden === (c > 0)) {
            el.textContent = c; el.hidden = c === 0;
            el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
        }
        updateProfileCounts();
    }

    /* ============================================================
       المقارنة
       ============================================================ */
    function toggleCompare(id) {
        id = String(id);
        var i = state.compare.indexOf(id);
        if (i !== -1) { state.compare.splice(i, 1); toast('أُزيل من المقارنة'); }
        else {
            if (state.compare.length >= MAX_COMPARE) { toast('الحد الأقصى 3 عقارات', 'error'); return; }
            state.compare.push(id); toast('أضيف للمقارنة', 'success');
        }
        saveCompare();
        renderCompareBar();
        syncCardStates();
        syncPreviewButtons(id);
        updateProfileCounts();
        if (isOpen('compare-modal')) {
            if (state.compare.length) openCompare(true); else closeSheet('compare-modal');
        }
    }

    function renderCompareBar() {
        var bar = $('compare-bar');
        if (!state.compare.length) { bar.hidden = true; fitMapFrame(); return; }
        bar.hidden = false;
        $('compare-thumbs').innerHTML = state.compare.map(function (id) {
            var p = byId(id);
            return '<img src="' + esc(p ? p.images[0] : '') + '" alt="">';
        }).join('');
        fitMapFrame();
    }

    function clearCompare() {
        state.compare = []; saveCompare();
        renderCompareBar(); syncCardStates(); updateProfileCounts();
        if (currentPreviewId) syncPreviewButtons(currentPreviewId);
        toast('تم مسح المقارنة');
    }

    function openCompare(silent) {
        if (!state.compare.length) { toast('أضف عقارات للمقارنة', 'error'); return; }
        var props = state.compare.map(byId).filter(Boolean);
        var rows = [
            ['الصورة', function (p) { return '<img src="' + esc(p.images[0]) + '" alt="">'; }],
            ['السعر', function (p) { return '<strong>' + esc(fmtPrice(p)) + '</strong>'; }],
            ['الرمز', function (p) { return esc(p.code); }],
            ['التصنيف', function (p) { return esc(p.type); }],
            ['العملية', function (p) { return esc(p.category); }],
            ['المساحة', function (p) { return p.area + ' م²'; }],
            ['الموقع', function (p) { return esc(p.location); }],
            ['الحالة', function (p) { return (STATUS_LABELS[p.status] || STATUS_LABELS.available).label; }],
            ['المرافق', function (p) { return visibleFeatures(p).map(function (f) { return '<span class="compare-amenity">' + esc(amenityLabel(f)) + '</span>'; }).join('') || '—'; }]
        ];
        var html = '<table class="compare-table"><thead><tr><th></th>';
        props.forEach(function (p) {
            html += '<th><div class="compare-col-head"><h4>' + esc(p.title) + '</h4><button class="compare-remove-btn" data-act="compare" data-id="' + esc(p.id) + '"><i class="ph-bold ph-x"></i></button></div></th>';
        });
        html += '</tr></thead><tbody>';
        rows.forEach(function (r) {
            html += '<tr><td class="compare-label-cell">' + r[0] + '</td>';
            props.forEach(function (p) { html += '<td>' + r[1](p) + '</td>'; });
            html += '</tr>';
        });
        $('compare-grid').innerHTML = html + '</tbody></table>';
        if (silent !== true) openSheet('compare-modal');
    }

    /* ============================================================
       صفحة التفاصيل
       ============================================================ */
    var currentPreviewId = null;
    var previewPushed = false;

    function syncPreviewButtons(id) {
        if (String(currentPreviewId) !== String(id) || !$('preview-overlay').classList.contains('open')) return;
        var pp = byId(id);
        if (pp) { var df = $('d-favs'), ds = $('d-shares'); if (df) df.textContent = pp.favs || 0; if (ds) ds.textContent = pp.shares || 0; }
        var f = state.favorites.indexOf(String(id)) !== -1;
        var fb = $('preview-favorite-btn');
        fb.classList.toggle('active', f);
        fb.querySelector('i').className = 'ph' + (f ? '-fill' : '') + ' ph-heart';
        $('preview-compare-btn').classList.toggle('active-compare', state.compare.indexOf(String(id)) !== -1);
    }

    function openPreview(id) {
        var p = byId(id);
        if (!p) return;
        currentPreviewId = String(p.id);
        incrementViews(p.id);

        var closed = p.status === 'sold' || p.status === 'rented';
        var q = mapQuery(p);

        var feats = visibleFeatures(p);
        var amen = feats.length
            ? '<section class="d-section"><h3><i class="ph-fill ph-check-circle"></i> المرافق والخدمات <small class="d-count">' + feats.length + '</small></h3><div class="amen-grid">' +
              feats.map(function (f) { return '<div class="amen"><i class="ph ' + amenityIcon(f) + '"></i><span>' + esc(amenityLabel(f)) + '</span></div>'; }).join('') +
              '</div></section>' : '';

        // الترخيص النظامي: رخصة فال (للعقار أو للمنشأة) ورقم ترخيص الإعلان وتاريخ انتهائه
        var S = state.settings || {};
        var fal = S.show_fal === false ? '' : (p.fal || S.fal_license || '');   // المدير يقدر يخفي رخصة فال من الإعدادات
        var expTxt = '';
        if (p.adExpiry) { try { expTxt = new Date(p.adExpiry + 'T12:00:00').toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { expTxt = p.adExpiry; } }
        var licStrip = (fal || p.adLicense)
            ? '<div class="lic-strip">' +
                (fal ? '<span class="lic-chip"><i class="ph-fill ph-identification-badge"></i>رخصة فال <b dir="ltr">' + esc(fal) + '</b></span>' : '') +
                (p.adLicense ? '<span class="lic-chip"><i class="ph-fill ph-seal-check"></i>ترخيص الإعلان <b dir="ltr">' + esc(p.adLicense) + '</b></span>' : '') +
              '</div>' : '';
        var licRows = [
            S.office_name ? ['المعلن', esc(S.office_name)] : null,
            fal ? ['رقم رخصة فال', '<b dir="ltr">' + esc(fal) + '</b>'] : null,
            S.unified_number ? ['الرقم الموحد للمنشأة', '<b dir="ltr">' + esc(S.unified_number) + '</b>'] : null,
            p.adLicense ? ['رقم ترخيص الإعلان', '<b dir="ltr">' + esc(p.adLicense) + '</b>'] : null,
            expTxt ? ['صلاحية الترخيص حتى', esc(expTxt)] : null
        ].filter(Boolean);
        var licHtml = licRows.length
            ? '<section class="d-section"><h3><i class="ph-fill ph-seal-check"></i> بيانات الترخيص</h3><div class="lic-table">' +
              licRows.map(function (r) { return '<div class="lic-row"><span>' + r[0] + '</span>' + r[1] + '</div>'; }).join('') +
              '</div><p class="lic-note">إعلان مرخّص وفق لائحة التسويق والإعلانات العقارية — الهيئة العامة للعقار</p></section>' : '';

        var mapHtml = (q || p.mapsUrl)
            ? '<section class="d-section"><h3><i class="ph-fill ph-map-pin"></i> موقع العقار</h3>' +
              (q ? '<div class="map-box"><iframe src="' + mapsEmbed(q) + '" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade"></iframe></div>'
                 : '<p class="d-desc">الموقع متاح عبر رابط قوقل ماب المرفق من الوكيل.</p>') +
              '<div class="map-actions"><button class="btn btn-primary" data-act="map" data-id="' + esc(p.id) + '"><i class="ph ph-google-logo"></i> افتح في قوقل ماب</button>' +
              '<button class="btn btn-outline" data-act="directions" data-id="' + esc(p.id) + '"><i class="ph ph-navigation-arrow"></i> الاتجاهات</button></div></section>' : '';

        // الوسائط: قسمان منفصلان (الصور / الفيديوهات) يتبدلان بتبويب
        var vidsN = (p.videos || []).length;
        var hasRealImg = p.images.length && p.images[0] !== NO_IMG;
        var imgsN = hasRealImg ? p.images.length : 0;

        var photosPane =
            '<div class="media-pane gallery active" id="media-photos"><div class="swiper" id="gallery-swiper"><div class="swiper-wrapper">' +
                p.images.map(function (im) { return '<div class="swiper-slide"><img src="' + esc(im) + '" alt="" loading="lazy"></div>'; }).join('') +
            '</div>' + (p.images.length > 1 ? '<div class="swiper-pagination"></div>' : '') + '</div>' +
            (p.images.length > 1 ? '<span class="gallery-counter glass" id="gallery-counter">1 / ' + p.images.length + '</span>' : '') + '</div>';

        var videosPane = '<div class="media-pane media-videos" id="media-videos">' + (vidsN
            ? '<div class="swiper" id="videos-swiper"><div class="swiper-wrapper">' +
              p.videos.map(function (u) {
                  var y = ytId(u);
                  return '<div class="swiper-slide">' + (y
                      ? '<div class="video-box"><iframe src="https://www.youtube.com/embed/' + y + '" allowfullscreen loading="lazy"></iframe></div>'
                      : '<div class="video-box"><video src="' + esc(u) + '" controls preload="metadata" playsinline></video></div>') + '</div>';
              }).join('') +
              '</div>' + (vidsN > 1 ? '<div class="swiper-pagination"></div>' : '') + '</div>' +
              (vidsN > 1 ? '<span class="gallery-counter glass" id="videos-counter">1 / ' + vidsN + '</span>' : '')
            : '<div class="media-empty"><i class="ph ph-video-camera-slash"></i><b>لا توجد فيديوهات لهذا العقار بعد</b><small>سيظهر هنا أي فيديو يضيفه الوكيل للعقار</small></div>') +
            '</div>';

        var mediaTabs =
            '<div class="media-tabs" id="media-tabs" role="tablist">' +
                '<button class="media-tab active" role="tab" data-mtab="photos"><i class="ph ph-images"></i> الصور <b>' + imgsN + '</b></button>' +
                '<button class="media-tab" role="tab" data-mtab="videos"><i class="ph ph-play-circle"></i> الفيديوهات <b>' + vidsN + '</b></button>' +
            '</div>' +
            '<p class="media-caption" id="media-caption"></p>';

        var html =
            '<div class="media" id="media">' + photosPane + videosPane + '</div>' +
            '<div class="details">' +
                mediaTabs +
                (closed ? '<div class="d-status status-' + p.status + '">' + STATUS_LABELS[p.status].label + '</div>' : '') +
                '<div class="d-price">' + esc(fmtPrice(p)) + '</div>' +
                '<h2 class="d-title">' + esc(p.title) + '</h2>' +
                '<div class="d-loc"><i class="ph ph-map-pin"></i>' + esc(p.location) + '</div>' +
                licStrip +
                '<div class="d-stats">' +
                    '<div class="d-stat"><i class="ph ph-tag"></i><b>' + esc(p.type || '—') + '</b><small>التصنيف</small></div>' +
                    '<div class="d-stat"><i class="ph ph-ruler"></i><b>' + (p.area ? p.area + ' م²' : '—') + '</b><small>المساحة</small></div>' +
                    '<div class="d-stat"><i class="ph ph-key"></i><b>' + esc(p.category || '—') + '</b><small>العملية</small></div>' +
                '</div>' +
                (p.description ? '<section class="d-section"><h3><i class="ph-fill ph-article"></i> الوصف</h3><p class="d-desc">' + esc(p.description) + '</p></section>' : '') +
                amen + mapHtml + licHtml +
                '<div class="d-social">' +
                    '<span><i class="ph-fill ph-eye"></i><b>' + (p.views || 0) + '</b> مشاهدة</span>' +
                    '<span><i class="ph-fill ph-heart"></i><b id="d-favs">' + (p.favs || 0) + '</b> في المفضلة</span>' +
                    '<span><i class="ph-fill ph-share-network"></i><b id="d-shares">' + (p.shares || 0) + '</b> مشاركة</span>' +
                '</div>' +
                '<p class="d-desc" style="text-align:center;font-size:12px;opacity:.7">رمز العقار: ' + esc(p.code) + '</p>' +
            '</div>';

        var content = document.querySelector('.preview-content');
        content.innerHTML = html;
        content.scrollTop = 0;
        $('topbar-price').textContent = fmtPrice(p);
        $('topbar-price').classList.remove('show');

        $('preview-contact').innerHTML =
            '<button class="btn btn-wa" data-act="whatsapp" data-id="' + esc(p.id) + '"><i class="ph-fill ph-whatsapp-logo"></i> تواصل مع الوكيل عبر واتساب</button>' +
            '<button class="mini-btn" data-act="share" data-id="' + esc(p.id) + '" aria-label="مشاركة"><i class="ph ph-share-network"></i></button>';

        $('preview-favorite-btn').onclick = function () { toggleFavorite(p.id, $('preview-favorite-btn')); };
        $('preview-compare-btn').onclick = function () { toggleCompare(p.id); };
        $('preview-share-btn').onclick = function () { openShare(p.id); };

        destroyMediaSwipers();
        if (typeof Swiper !== 'undefined') {
            state.gallerySwiper = new Swiper('#gallery-swiper', {
                grabCursor: true, speed: 500,
                pagination: p.images.length > 1 ? { el: '#media-photos .swiper-pagination', clickable: true } : false,
                on: { slideChange: function (s) { var c = $('gallery-counter'); if (c) c.textContent = (s.activeIndex + 1) + ' / ' + p.images.length; } }
            });
            if (vidsN) {
                state.videoSwiper = new Swiper('#videos-swiper', {
                    speed: 500, noSwipingSelector: 'iframe, video',
                    pagination: vidsN > 1 ? { el: '#media-videos .swiper-pagination', clickable: true } : false,
                    on: { slideChange: function (s) { var c = $('videos-counter'); if (c) c.textContent = (s.activeIndex + 1) + ' / ' + vidsN; } }
                });
            }
        }

        // تبديل قسمي الوسائط مع توضيح أسفل التبويبات
        function setMediaTab(tab) {
            document.querySelectorAll('#media-tabs .media-tab').forEach(function (b) { b.classList.toggle('active', b.dataset.mtab === tab); });
            $('media-photos').classList.toggle('active', tab === 'photos');
            $('media-videos').classList.toggle('active', tab === 'videos');
            var cap = $('media-caption');
            if (tab === 'photos') {
                cap.innerHTML = imgsN
                    ? '<i class="ph ph-hand-swipe-left"></i> ' + imgsN + (imgsN === 1 ? ' صورة للعقار' : ' صور للعقار · اسحب يميناً ويساراً للتنقل بينها')
                    : '<i class="ph ph-image"></i> لم تُضف صور لهذا العقار بعد';
            } else {
                cap.innerHTML = vidsN
                    ? '<i class="ph ph-film-strip"></i> ' + vidsN + (vidsN === 1 ? ' فيديو: جولة مصورة داخل العقار' : ' فيديوهات: جولة مصورة داخل العقار · اسحب للتنقل بينها')
                    : '<i class="ph ph-info"></i> الفيديوهات تُعرض هنا منفصلة عن الصور';
                if (state.videoSwiper) { try { state.videoSwiper.update(); } catch (e) {} }
            }
        }
        $('media-tabs').onclick = function (e) { var b = e.target.closest('[data-mtab]'); if (b) setMediaTab(b.dataset.mtab); };
        setMediaTab(imgsN || !vidsN ? 'photos' : 'videos');

        // دائرة تتسع من نقطة اللمس
        var o = $('preview-overlay');
        o.style.setProperty('--ox', Math.round(lastPt.x) + 'px');
        o.style.setProperty('--oy', Math.round(lastPt.y) + 'px');
        o.classList.add('open');
        syncPreviewButtons(p.id);
        syncLock();

        if (hasGsap()) {
            gsap.from('.preview-topbar > *', { y: -30, opacity: 0, duration: .6, stagger: .06, ease: 'back.out(1.6)', delay: .3, clearProps: 'all' });
            gsap.from('.details > *', { y: 30, opacity: 0, duration: .7, stagger: .07, ease: 'power3.out', delay: .35, clearProps: 'all' });
            gsap.from('.preview-contact', { y: 80, duration: .7, ease: 'power3.out', delay: .4, clearProps: 'all' });
        }

        if (!previewPushed) { try { history.pushState({ preview: 1 }, ''); previewPushed = true; } catch (e) {} }
    }

    function destroyMediaSwipers() {
        if (state.gallerySwiper) { try { state.gallerySwiper.destroy(true, true); } catch (e) {} state.gallerySwiper = null; }
        if (state.videoSwiper) { try { state.videoSwiper.destroy(true, true); } catch (e) {} state.videoSwiper = null; }
    }

    function closePreview(fromPop) {
        var o = $('preview-overlay');
        if (!o.classList.contains('open')) return;
        o.classList.remove('open');
        destroyMediaSwipers();
        setTimeout(function () { var c = document.querySelector('.preview-content'); if (c && !o.classList.contains('open')) c.innerHTML = ''; }, 700);
        currentPreviewId = null;
        if (!fromPop && previewPushed) { previewPushed = false; try { history.back(); } catch (e) {} }
        else previewPushed = false;
        syncLock();
    }

    async function incrementViews(id) {
        if (!window.db) return;
        try {
            var p = byId(id);
            if (!p) return;
            p.views = (p.views || 0) + 1;
            // مشاهدة = حدث مسجّل بوقته ومصدره (يزيد العدّاد أيضاً)
            logEvent(id, 'view');
        } catch (e) {}
    }

    /* ============================================================
       المشاركة والاستفسار
       ============================================================ */
    var sharePropertyId = null;
    function openShare(id) { sharePropertyId = id; openSheet('share-modal'); }

    function doShare(type) {
        var p = byId(sharePropertyId);
        if (!p) return;
        p.shares = (p.shares || 0) + 1;
        logEvent(p.id, 'share', type, state.user ? state.user.id : 'visitor');
        renderTrending();
        var url = taggedUrl(p, type);
        var text = 'شاهد هذا العقار: ' + p.title + ' - ' + fmtPrice(p);
        if (type === 'whatsapp') window.open('https://wa.me/?text=' + encodeURIComponent(text + ' ' + url), '_blank');
        else if (type === 'telegram') window.open('https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text), '_blank');
        else if (type === 'link') {
            if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast('تم نسخ الرابط', 'success'); });
        }
        closeSheet('share-modal');
    }

    // التواصل مع الوكيل: ينقل مباشرة إلى واتساب برسالة جاهزة فيها بيانات العقار ورابطه
    function contactAgent(id) {
        var p = byId(id);
        if (!p) return;
        var agentPhone = String(p.agent.phone || '').replace(/[^\d]/g, '');
        if (!agentPhone) { toast('لم يُحدد رقم وكيل لهذا العقار', 'error'); return; }
        var url = window.location.href.split('?')[0].split('#')[0] + '?property=' + p.id;
        var wa = 'مرحباً' + (state.user ? '، أنا ' + state.user.name : '') +
            '\nأرغب بالاستفسار عن العقار: ' + p.title + ' (' + p.code + ')' +
            '\nالسعر: ' + fmtPrice(p) +
            (p.location ? '\nالموقع: ' + p.location : '') +
            '\n' + url;
        logEvent(p.id, 'whatsapp');
        window.open('https://wa.me/' + agentPhone + '?text=' + encodeURIComponent(wa), '_blank');
    }

    /* ============================================================
       الخريطة
       ============================================================ */
    var mapSel = null;        // معرّف العقار المحدد على الخريطة
    var mapLayer = 'streets'; // streets | sat
    var meMarker = null;

    function initMap() {
        state.map = L.map('properties-map', { zoomControl: false, attributionControl: true }).setView(defaultCenter(), 12);
        L.control.zoom({ position: 'bottomright' }).addTo(state.map);
        state.tiles = {
            // بلاطات OpenStreetMap القياسية (CartoDB صارت تتطلب مفتاح API)
            streets: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19
            }),
            sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
                attribution: '&copy; Esri', maxZoom: 19
            })
        };
        state.tiles.streets.addTo(state.map);
        state.map.on('moveend zoomend', function () { updateMapCount(); writeMapHash(); });
        state.map.on('movestart', function () { var b = $('ml-body'); if (b) b.classList.add('stale'); });
        state.map.on('click', closeMapCard);
        if (state.mapPendingView) {
            // استعادة موضع محفوظ في الرابط (#map=lat,lng,zoom)
            var v = state.mapPendingView; state.mapPendingView = null;
            state.map.setView([v.lat, v.lng], v.z, { animate: false });
            state.mapFitPending = false;
        } else if (state.mapFitPending === undefined) state.mapFitPending = true;
    }

    function renderMap() {
        if (typeof L === 'undefined') return;
        if (!state.map) initMap();
        setTimeout(function () { state.map.invalidateSize(); }, 60);

        state.mapMarkers.forEach(function (m) { state.map.removeLayer(m); });
        state.mapMarkers = [];
        var bounds = [];

        state.filtered.forEach(function (p) {
            var lat = parseFloat(p.latitude), lng = parseFloat(p.longitude);
            if (isNaN(lat) || isNaN(lng) || !lat || !lng) return;
            var closed = p.status === 'sold' || p.status === 'rented';
            var cls = 'price-pin' + (closed ? ' closed' : '') + (String(p.id) === String(mapSel) ? ' sel' : '');
            var icon = L.divIcon({ className: cls, html: '<span><i>﷼</i>' + esc(shortPrice(p)) + '</span>', iconSize: [0, 0] });
            var marker = L.marker([lat, lng], { icon: icon, riseOnHover: true }).addTo(state.map);
            marker.pid = String(p.id);
            marker.bindTooltip(esc(p.title), { className: 'pin-tip', direction: 'top', offset: [0, -34], opacity: 1 });
            marker.on('click', function (e) { if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent); selectMapPin(p.id); });
            state.mapMarkers.push(marker);
            bounds.push([lat, lng]);
        });

        state.mapBounds = bounds;
        renderMapChips();
        var ma = $('map-area'); if (ma) ma.value = state.filters.city ? state.filters.city + '|' + (state.filters.district || '') : '';
        if (bounds.length && state.mapFitPending) {
            state.mapFitPending = false;
            try { state.map.fitBounds(bounds, { padding: [60, 60], maxZoom: 13 }); } catch (e) {}
        } else if (!bounds.length && state.mapFitPending) {
            state.mapFitPending = false;
        }
        if (mapSel && !byId(mapSel)) closeMapCard();
        updateMapCount();
    }

    // شريط التصنيفات فوق الخريطة: كل تركيبة (نوع × عملية) موجودة فعلاً في العقارات
    function renderMapChips() {
        var box = $('map-chips');
        var combos = {}, order = [];
        state.properties.forEach(function (p) {
            if (!p.type || !p.category) return;
            var k = p.type + '|' + p.category;
            if (!combos[k]) { combos[k] = { type: p.type, tr: p.category, n: 0 }; order.push(k); }
            combos[k].n++;
        });
        var f = state.filters;
        var allOn = f.category === 'all' && !f.transaction;
        var html = '<button class="m-chip' + (allOn ? ' active' : '') + '" data-mchip="all"><i class="ph ph-squares-four"></i>الكل<small>' + state.properties.length + '</small></button>';
        order.forEach(function (k) {
            var c = combos[k];
            var on = f.category === c.type && f.transaction === c.tr;
            html += '<button class="m-chip' + (on ? ' active' : '') + '" data-mchip="' + esc(k) + '"><i class="ph ' + catIcon(c.type) + '"></i>' + esc(c.type + ' ' + c.tr) + '<small>' + c.n + '</small></button>';
        });
        box.innerHTML = html;
    }

    function onMapChip(k) {
        if (k === 'all') { state.filters.category = 'all'; state.filters.transaction = ''; }
        else { var parts = k.split('|'); state.filters.category = parts[0]; state.filters.transaction = parts[1] || ''; }
        state.mapFitPending = true;
        applyFilters();
    }

    // عدد الدبابيس داخل المنطقة المعروضة حالياً + قائمة العقارات الظاهرة
    function updateMapCount() {
        if (!state.map) return;
        var b = state.map.getBounds(), inView = [];
        state.mapMarkers.forEach(function (m) { if (b.contains(m.getLatLng())) inView.push(m.pid); });
        var total = state.mapMarkers.length;
        var el = $('map-chip-text');
        if (!total) el.innerHTML = 'لا توجد عقارات بإحداثيات على الخريطة';
        else if (inView.length === total) el.innerHTML = '<b>' + countLabel(total) + '</b> في هذه المنطقة';
        else el.innerHTML = '<b>' + inView.length + '</b> من ' + countLabel(total) + ' · حرّك الخريطة لرؤية البقية';
        $('map-chip').classList.toggle('hide', !$('map-card').hidden);
        updateMapList(inView, total);
    }

    // القائمة المتزامنة مع الخريطة: تعرض ما يظهر في الإطار الحالي فقط
    function updateMapList(ids, total) {
        var body = $('ml-body'), cnt = $('ml-count');
        if (!body || !cnt) return;
        body.classList.remove('stale');
        var noCoords = state.filtered.length - total;
        cnt.textContent = ids.length ? countLabel(ids.length) + ' في هذه المنطقة' : (total ? 'لا عقارات في هذه المنطقة' : 'لا عقارات على الخريطة');
        var list = state.filtered.filter(function (p) { return ids.indexOf(String(p.id)) !== -1; });
        if (!list.length) {
            body.innerHTML = '<div class="ml-empty"><i class="ph ph-map-trifold"></i><b>' + (total ? 'لا توجد عقارات في هذا الجزء من الخريطة' : 'لا توجد عقارات بإحداثيات') + '</b>' +
                (total ? '<button type="button" class="btn btn-outline btn-sm" id="ml-fit"><i class="ph ph-corners-out"></i> عرض كل العقارات</button>' : '') + '</div>';
            var fb = $('ml-fit'); if (fb) fb.onclick = function () { $('map-fit').click(); };
            return;
        }
        body.innerHTML = list.map(function (p) {
            var closed = p.status === 'sold' || p.status === 'rented';
            return '<article class="ml-card' + (String(p.id) === String(mapSel) ? ' sel' : '') + '" data-ml="' + esc(p.id) + '" data-card="' + esc(p.id) + '">' +
                '<img src="' + esc(p.images[0]) + '" alt="" loading="lazy">' +
                '<div class="ml-info"><b class="ml-price">' + esc(fmtPrice(p)) + (closed ? ' <small>· ' + STATUS_LABELS[p.status].label + '</small>' : '') + '</b>' +
                '<span class="ml-t">' + esc(p.title) + '</span>' +
                '<span class="ml-m"><i class="ph ph-map-pin"></i>' + esc(p.location || '—') + '</span>' +
                '<span class="ml-m"><i class="ph ph-tag"></i>' + esc(p.type) + ' · ' + esc(p.category) + (p.area ? ' · ' + p.area + ' م²' : '') + '</span></div>' +
                '<button class="ml-fav' + (state.favorites.indexOf(String(p.id)) !== -1 ? ' on' : '') + '" data-act="fav" data-id="' + esc(p.id) + '" aria-label="المفضلة"><i class="ph' + (state.favorites.indexOf(String(p.id)) !== -1 ? '-fill' : '') + ' ph-heart"></i></button>' +
            '</article>';
        }).join('') + (noCoords > 0 ? '<p class="ml-note"><i class="ph ph-info"></i> ' + countLabel(noCoords) + ' بلا موقع على الخريطة — تظهر في صفحة العقارات</p>' : '');
    }
    // تمرير على بطاقة في القائمة يُبرز دبوسها
    function hlPin(id) {
        state.mapMarkers.forEach(function (m) {
            var el = m.getElement(); if (!el) return;
            var on = id && m.pid === String(id);
            el.classList.toggle('hl', !!on);
            m.setZIndexOffset(on ? 9000 : 0);
        });
    }
    function toggleMapList() {
        var panel = $('map-list-panel'); if (!panel) return;
        var open = !panel.classList.contains('open');
        panel.classList.toggle('open', open);
        $('ml-head').setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) closeMapCard();
    }
    // اختيار مدينة/حي من فوق الخريطة: فلترة + تقريب على عقاراته
    function onMapArea() {
        var v = $('map-area').value.split('|');
        state.filters.city = v[0] || ''; state.filters.district = v[1] || '';
        state.mapFitPending = true;
        applyFilters();
        if (!state.filtered.some(function (p) { return p.latitude && p.longitude; })) {
            var c = cityList().filter(function (x) { return x.name === state.filters.city; })[0];
            if (c && c.lat && c.lng && state.map) state.map.setView([c.lat, c.lng], 12);
        }
    }

    function selectMapPin(id) {
        var p = byId(id);
        if (!p) return;
        mapSel = String(p.id);
        state.mapMarkers.forEach(function (m) {
            var el = m.getElement();
            if (el) el.classList.toggle('sel', m.pid === mapSel);
        });
        var card = $('map-card');
        var closed = p.status === 'sold' || p.status === 'rented';
        card.innerHTML =
            '<img src="' + esc(p.images[0]) + '" alt="">' +
            '<div class="map-card-body">' +
                '<div class="map-card-title">' + esc(p.title) + '</div>' +
                '<div class="map-card-price">' + esc(fmtPrice(p)) + (closed ? ' · ' + STATUS_LABELS[p.status].label : '') + '</div>' +
                '<div class="map-card-meta">' +
                    '<span><i class="ph ph-tag"></i>' + esc(p.type) + ' ' + esc(p.category) + '</span>' +
                    (p.area ? '<span><i class="ph ph-ruler"></i>' + p.area + ' م²</span>' : '') +
                    (p.location ? '<span><i class="ph ph-map-pin"></i>' + esc(p.location) + '</span>' : '') +
                '</div>' +
                '<div class="map-card-actions">' +
                    '<button class="btn btn-primary btn-sm" data-card="' + esc(p.id) + '">التفاصيل</button>' +
                    '<button class="mini-btn" data-act="fav" data-id="' + esc(p.id) + '" aria-label="المفضلة"><i class="ph' + (state.favorites.indexOf(mapSel) !== -1 ? '-fill' : '') + ' ph-heart"></i></button>' +
                    '<button class="mini-btn" data-act="directions" data-id="' + esc(p.id) + '" aria-label="الاتجاهات"><i class="ph ph-navigation-arrow"></i></button>' +
                '</div>' +
            '</div>' +
            '<button class="map-card-close" id="map-card-close" aria-label="إغلاق"><i class="ph-bold ph-x"></i></button>';
        card.hidden = false;
        card.dataset.card = p.id;
        $('map-card-close').onclick = function (e) { e.stopPropagation(); closeMapCard(); };
        $('map-chip').classList.add('hide');
        var m = state.mapMarkers.filter(function (x) { return x.pid === mapSel; })[0];
        if (m) state.map.panTo(m.getLatLng(), { animate: true });
        var body = $('ml-body');
        if (body) {
            body.querySelectorAll('.ml-card').forEach(function (c) { c.classList.toggle('sel', c.dataset.ml === mapSel); });
            var sc = body.querySelector('.ml-card.sel');
            if (sc && window.innerWidth >= 980) { try { sc.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {} }
        }
        var panel = $('map-list-panel'); if (panel && window.innerWidth < 980) panel.classList.remove('open');
    }

    function closeMapCard() {
        mapSel = null;
        var card = $('map-card');
        card.hidden = true; card.innerHTML = ''; delete card.dataset.card;
        state.mapMarkers.forEach(function (m) { var el = m.getElement(); if (el) el.classList.remove('sel'); });
        $('map-chip').classList.remove('hide');
        var body = $('ml-body'); if (body) body.querySelectorAll('.ml-card.sel').forEach(function (c) { c.classList.remove('sel'); });
    }

    function toggleMapLayer() {
        if (!state.map) return;
        var next = mapLayer === 'streets' ? 'sat' : 'streets';
        state.map.removeLayer(state.tiles[mapLayer]);
        state.tiles[next].addTo(state.map);
        mapLayer = next;
        $('properties-map').classList.toggle('sat', next === 'sat');
        $('map-layers').classList.toggle('on', next === 'sat');
        toast(next === 'sat' ? 'عرض القمر الصناعي' : 'عرض الشوارع');
    }

    function locateMe() {
        if (!navigator.geolocation) { toast('المتصفح لا يدعم تحديد الموقع', 'error'); return; }
        var btn = $('map-locate');
        btn.classList.add('busy');
        navigator.geolocation.getCurrentPosition(function (pos) {
            btn.classList.remove('busy');
            var ll = [pos.coords.latitude, pos.coords.longitude];
            if (meMarker) state.map.removeLayer(meMarker);
            meMarker = L.marker(ll, { icon: L.divIcon({ className: 'me-dot', html: '<span></span>', iconSize: [0, 0] }), interactive: false }).addTo(state.map);
            state.map.setView(ll, 14, { animate: true });
            toast('هذا موقعك الحالي', 'success');
        }, function () {
            btn.classList.remove('busy');
            toast('تعذر تحديد موقعك، تأكد من السماح للمتصفح', 'error');
        }, { enableHighAccuracy: true, timeout: 10000 });
    }

    // موضع الخريطة في الرابط (#map=lat,lng,zoom) لمشاركته أو استعادته
    function writeMapHash() {
        if (!state.map || state.view !== 'map') return;
        var c = state.map.getCenter();
        var h = '#map=' + c.lat.toFixed(5) + ',' + c.lng.toFixed(5) + ',' + state.map.getZoom();
        try { history.replaceState(history.state, '', window.location.pathname + window.location.search + h); } catch (e) {}
    }
    function readMapHash() {
        var m = /^#map=(-?[\d.]+),(-?[\d.]+),(\d+)/.exec(window.location.hash || '');
        return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]), z: parseInt(m[3], 10) } : null;
    }

    window.addEventListener('load', function () {
        var pid = new URLSearchParams(window.location.search).get('property');
        var mh = readMapHash();
        if (!pid && !mh) return;
        var tries = 0;
        (function wait() {
            if (!state.loaded) { if (++tries < 30) setTimeout(wait, 300); return; }
            if (mh) {
                state.mapFitPending = false;
                if (state.map) state.map.setView([mh.lat, mh.lng], mh.z, { animate: false });
                else state.mapPendingView = mh;
                setView('map');
            }
            if (pid && byId(pid)) openPreview(pid);
        })();
    });
})();