/* ============================================================
   نجد للعقار — admin.js
   منطق لوحة التحكم: التنقل، إدارة العقارات والتصنيفات، الوسائط، الخروج
   يعتمد على: supabase-client.js (window.db) + admin.html + admin.css
   ============================================================ */
(function () {
    'use strict';

    /* ---------- إعدادات ---------- */
    // اسم حاوية Storage في Supabase لرفع الصور/الفيديوهات من الجهاز (يجب أن تكون Public)
    var STORAGE_BUCKET = 'property-media';
    var MAX_UPLOAD_MB = 50;

    // قائمة احتياطية تُستخدم فقط إن تعذّر تحميل جدول amenities (أيقونات Phosphor)
    var DEFAULT_AMENITIES = [
        { key: 'fiber',       label: 'شبكة ألياف بصرية', icon: 'wifi-high' },
        { key: 'electricity', label: 'كهرباء',           icon: 'lightning' },
        { key: 'water',       label: 'مياه',             icon: 'drop' },
        { key: 'gas',         label: 'غاز مركزي',        icon: 'flame' },
        { key: 'sewage',      label: 'صرف صحي',          icon: 'pipe' },
        { key: 'elevator',    label: 'مصعد',             icon: 'arrows-vertical' },
        { key: 'parking',     label: 'موقف سيارات',      icon: 'car' },
        { key: 'pool',        label: 'مسبح',             icon: 'swimming-pool' },
        { key: 'garden',      label: 'حديقة',            icon: 'plant' },
        { key: 'security',    label: 'أمن 24/7',         icon: 'shield-check' },
        { key: 'cameras',     label: 'كاميرات',          icon: 'security-camera' },
        { key: 'ac',          label: 'مكيفات',           icon: 'snowflake' },
        { key: 'kitchen',     label: 'مطبخ مجهز',        icon: 'cooking-pot' },
        { key: 'laundry',     label: 'غسيل ملابس',       icon: 'tshirt' },
        { key: 'furnished',   label: 'مفروش',            icon: 'armchair' },
        { key: 'balcony',     label: 'بلكونة',           icon: 'sun-horizon' }
    ];
    // الأيقونات المتاحة في منتقي الأيقونة (أسماء Phosphor)
    var ICON_CHOICES = [
        'wifi-high', 'lightning', 'drop', 'flame', 'pipe', 'arrows-vertical', 'elevator', 'car', 'garage', 'swimming-pool',
        'plant', 'tree', 'park', 'shield-check', 'security-camera', 'lock-key', 'bell', 'snowflake', 'thermometer', 'wind',
        'cooking-pot', 'tshirt', 'armchair', 'bed', 'bathtub', 'door', 'stairs', 'sun-horizon', 'television', 'solar-panel',
        'barbell', 'basketball', 'baby', 'dog', 'mosque', 'storefront', 'coffee', 'first-aid', 'fire-extinguisher', 'wheelchair',
        'broom', 'key', 'house-line', 'buildings', 'check-circle', 'star'
    ];
    var STATUS_LABELS = { available: 'متاح', sold: 'تم البيع', rented: 'تم التأجير' };

    // صلاحيات الموظفين (يحددها المدير الرئيسي لكل موظف)
    var PERM_KEYS = ['marketing', 'homes', 'lands'];
    var PERM_LABEL = { marketing: 'التسويق', homes: 'إضافة البيوت', lands: 'إضافة الأراضي' };
    var PERM_ICON = { marketing: 'fa-chart-pie', homes: 'fa-house', lands: 'fa-map' };
    var PERM_HINT = {
        marketing: 'يطّلع على إحصائيات وتحليلات كل العقارات (المشاهدات والمشاركات ومصادر الزوار) ولا يستطيع إضافة عقار أو تعديله',
        homes: 'يضيف ويعدّل عقاراته من البيوت: فيلا، شقة، عمارة، محل، استراحة...',
        lands: 'يضيف ويعدّل عقاراته من تصنيف الأراضي'
    };
    function can(p) { return state.isAdmin || state.perms.indexOf(p) !== -1; }
    function canManageProps() { return can('homes') || can('lands'); }
    // نفس قاعدة قاعدة البيانات: is_land_type()
    function isLandType(t) { return /(أرض|ارض|أراضي|اراضي)/.test(String(t || '')); }
    function canType(t) { return isLandType(t) ? can('lands') : can('homes'); }

    /* ---------- الحالة ---------- */
    var state = {
        user: null,
        role: null,
        perms: [],            // صلاحيات الموظف: marketing | homes | lands (المدير يملكها كلها)
        properties: [],       // العقارات التي يديرها المستخدم الحالي
        allProperties: [],    // كل العقارات (للتحليلات التسويقية)
        categories: [],
        amenities: [],        // من جدول amenities
        inquiries: [],        // الاستفسارات (للمدير فقط)
        inqTab: 'new',        // new | done | all
        inqTerm: '',
        places: { cities: [], districts: [] },
        pendingDelete: {},    // عقارات بانتظار الحذف (مهلة التراجع)
        users: [],            // profiles + عدد المفضلات لكل مستخدم
        events: [],           // أحداث التسويق لآخر 180 يوماً
        autoSummary: '',      // نص ملخص الدراسة التلقائية (للنسخ)
        payments: [],         // سجل رسوم الموظفين (محاكاة دفع)
        flow: null,           // حالة نافذة إضافة/تعديل موظف
        mkDays: 30,           // فترة قسم التسويق
        usersTerm: '',
        usersTab: 'staff',    // staff | clients
        statusFilter: 'all',  // فلتر الحالة القادم من الرئيسية
        issueFilter: '',      // فلتر النواقص: noimg | nocoords | noagent
        amenFilter: '',
        editingAmenity: null,
        pickedIcon: 'check-circle',
        activeCat: 'all',
        term: '',
        editingId: null,
        images: [],
        videos: [],
        features: [],
        step: 1,
        saving: false
    };

    /* ---------- أدوات ---------- */
    function $(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function showAlert(msg, type) {
        var box = $('alert-container');
        if (!box) return;
        type = type || 'info';
        var icons = { success: 'fa-circle-check', error: 'fa-circle-exclamation', warning: 'fa-triangle-exclamation', info: 'fa-circle-info' };
        var el = document.createElement('div');
        el.className = 'alert ' + type;
        el.innerHTML = '<i class="fas ' + icons[type] + '"></i><span>' + esc(msg) + '</span>';
        box.appendChild(el);
        setTimeout(function () {
            el.style.transition = 'opacity .3s, transform .3s';
            el.style.opacity = '0';
            el.style.transform = 'translateY(-12px)';
            setTimeout(function () { el.remove(); }, 320);
        }, type === 'error' ? 5000 : 2800);
    }

    function errText(err) {
        if (!err) return '';
        return err.message || String(err);
    }

    function applyAdminTheme(t) {
        document.documentElement.setAttribute('data-theme', t);
        var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#FFFFFF' : '#16191D');
        var b = $('theme-btn'); if (b) b.innerHTML = t === 'light' ? '<i class="fas fa-moon"></i>' : '<i class="fas fa-sun"></i>';
        try { localStorage.setItem('najd_theme', t); localStorage.removeItem('awda_theme'); } catch (e) {}
    }

    function openModal(id) {
        var m = $(id);
        if (!m) return;
        m.classList.add('active');
        document.body.style.overflow = 'hidden';
    }

    function closeModal(id) {
        var m = $(id);
        if (!m) return;
        m.classList.remove('active');
        if (!document.querySelector('.modal.active')) document.body.style.overflow = '';
    }

    function formatPrice(v) {
        var s = String(v == null ? '' : v).trim();
        if (!s) return '—';
        if (/^\d+$/.test(s)) return Number(s).toLocaleString('en-US') + ' ر.س';
        return s;
    }

    function youtubeId(url) {
        var m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
        return m ? m[1] : null;
    }

    function isHttpUrl(u) { return /^https?:\/\/\S+$/i.test(u); }

    // صيغة الجمع العربية للأعداد
    function plural(n, one, two, few, many) {
        n = Number(n) || 0;
        if (n === 1) return one + ' واحد';
        if (n === 2) return two;
        if (n % 100 >= 3 && n % 100 <= 10) return n + ' ' + few;
        return n + ' ' + (many || one);
    }
    function propsLabel(n) { return n === 0 ? 'لا عقارات' : plural(n, 'عقار', 'عقاران', 'عقارات', 'عقاراً'); }

    /* ---------- نافذة تأكيد بتصميم اللوحة (بدل window.confirm) ---------- */
    var confirmResolve = null;
    function askConfirm(o) {
        o = o || {};
        $('confirm-title').textContent = o.title || 'تأكيد';
        $('confirm-msg').textContent = o.msg || '';
        var ok = $('confirm-ok');
        ok.textContent = o.ok || 'تأكيد';
        ok.className = 'btn ' + (o.danger ? 'btn-danger' : 'btn-primary');
        $('confirm-cancel').textContent = o.cancel || 'إلغاء';
        $('confirm-icon').className = 'confirm-icon' + (o.danger ? ' danger' : '');
        $('confirm-icon').innerHTML = '<i class="fas ' + (o.icon || (o.danger ? 'fa-trash-can' : 'fa-circle-question')) + '"></i>';
        if (confirmResolve) confirmResolve(false);
        openModal('confirm-modal');
        setTimeout(function () { (o.danger ? $('confirm-cancel') : ok).focus(); }, 60);
        return new Promise(function (res) { confirmResolve = res; });
    }
    function finishConfirm(v) {
        closeModal('confirm-modal');
        var r = confirmResolve; confirmResolve = null;
        if (r) r(v);
    }

    // تنبيه بزر «تراجع»: ينفّذ commit بعد المهلة ما لم يُضغط تراجع
    function showUndo(msg, onUndo, onCommit, ms) {
        var box = $('alert-container');
        var el = document.createElement('div');
        el.className = 'alert info undo';
        el.innerHTML = '<i class="fas fa-trash-can"></i><span>' + esc(msg) + '</span><button type="button" class="undo-btn">تراجع</button><i class="undo-bar" style="animation-duration:' + (ms || 5000) + 'ms"></i>';
        box.appendChild(el);
        var done = false;
        var t = setTimeout(function () { if (done) return; done = true; el.remove(); onCommit(); }, ms || 5000);
        el.querySelector('.undo-btn').onclick = function () { if (done) return; done = true; clearTimeout(t); el.remove(); onUndo(); };
        window.addEventListener('beforeunload', function () { if (!done) { done = true; clearTimeout(t); onCommit(); } });
    }

    /* ---------- المدن والأحياء ---------- */
    var BURAIDAH = [26.3260, 43.9750];
    function cleanDist(d) { return String(d || '').trim().replace(/^حي\s+/, ''); }
    function splitLoc(loc) {
        var parts = String(loc || '').split(/\s*[-–،,]\s*/).filter(Boolean);
        if (parts.length >= 2) return { city: parts[0].trim(), district: cleanDist(parts.slice(1).join(' ')) };
        var m = /^(\S+)\s+حي\s+(.+)$/.exec(String(loc || '').trim());   // «بريدة حي المنار»
        return m ? { city: m[1], district: m[2].trim() } : { city: '', district: '' };
    }
    function propCity(p) { return String(p.city || '').trim() || splitLoc(p.location).city; }
    function propDistrict(p) { return cleanDist(p.district) || splitLoc(p.location).district; }
    function locLabel(p) {
        var c = propCity(p), d = propDistrict(p);
        return c && d ? 'حي ' + d + '، ' + c : (p.location || c || '');
    }
    function cityByName(n) { return state.places.cities.filter(function (c) { return c.name === n; })[0]; }
    function defaultCenter() {
        var S = state.settings || {};
        var lat = parseFloat(S.default_lat), lng = parseFloat(S.default_lng);
        return (!isNaN(lat) && !isNaN(lng)) ? [lat, lng] : BURAIDAH;
    }
    async function loadPlaces() {
        try {
            var r = await Promise.all([
                window.db.from('cities').select('*').order('sort_order'),
                window.db.from('districts').select('*').order('sort_order')
            ]);
            state.places.ready = !r[0].error;
            state.places.cities = r[0].error ? [] : (r[0].data || []);
            state.places.districts = r[1].error ? [] : (r[1].data || []);
        } catch (e) { state.places.ready = false; }
        // المدن الموجودة في العقارات وليست في الجدول (عقارات قديمة)
        state.properties.forEach(function (p) {
            var c = propCity(p);
            if (c && !cityByName(c)) state.places.cities.push({ name: c, region: p.region || '', _extra: true });
        });
        if (!state.places.cities.length) state.places.cities = [{ name: 'بريدة', region: 'القصيم', lat: BURAIDAH[0], lng: BURAIDAH[1] }];
        fillCitySelects();
    }
    function fillCitySelects() {
        var cur = $('property-city').value;
        $('property-city').innerHTML = '<option value="">اختر المدينة</option>' + state.places.cities.map(function (c) {
            return '<option value="' + esc(c.name) + '">' + esc(c.name) + (c.region ? ' — ' + esc(c.region) : '') + '</option>';
        }).join('');
        $('property-city').value = cur;
        var oc = $('office-city');
        if (oc) {
            oc.innerHTML = state.places.cities.filter(function (c) { return c.lat && c.lng; }).map(function (c) {
                return '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>';
            }).join('');
            oc.value = (state.settings && state.settings.default_city) || 'بريدة';
        }
        fillDistrictList();
    }
    function fillDistrictList() {
        var city = $('property-city').value;
        var seen = {}, names = [];
        state.places.districts.forEach(function (d) { if (d.city === city && !seen[d.name]) { seen[d.name] = 1; names.push(d.name); } });
        state.allProperties.forEach(function (p) { var d = propDistrict(p); if (d && propCity(p) === city && !seen[d]) { seen[d] = 1; names.push(d); } });
        $('district-list').innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    }
    // تحذير إن كان الدبوس بعيداً عن المدينة المختارة (أكثر من 40 كم)
    function distKm(a, b) {
        var R = 6371, dLat = (b[0] - a[0]) * Math.PI / 180, dLng = (b[1] - a[1]) * Math.PI / 180;
        var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * Math.PI / 180) * Math.cos(b[0] * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.asin(Math.sqrt(x));
    }
    function updateLocHint() {
        var el = $('loc-hint'); if (!el) return;
        var c = cityByName($('property-city').value);
        var lat = parseFloat($('property-lat').value), lng = parseFloat($('property-lng').value);
        if (c && c.lat && c.lng && !isNaN(lat) && !isNaN(lng)) {
            var km = distKm([+c.lat, +c.lng], [lat, lng]);
            if (km > 40) { el.innerHTML = '<i class="fas fa-triangle-exclamation"></i> الدبوس على الخريطة يبعد نحو ' + Math.round(km) + ' كم عن ' + esc(c.name) + ' — تأكد من المدينة أو الموقع'; el.className = 'field-hint loc-hint warn'; return; }
        }
        el.textContent = ''; el.className = 'field-hint loc-hint';
    }
    function onCityChange() {
        fillDistrictList();
        $('property-city').classList.remove('invalid');
        var c = cityByName($('property-city').value);
        // بلا دبوس: ننقل الخريطة للمدينة المختارة
        if (c && c.lat && c.lng && pickMap && !$('property-lat').value) pickMap.setView([+c.lat, +c.lng], 13);
        updateLocHint();
    }
    // حفظ حي جديد كتبه المستخدم في جدول الأحياء (للاقتراح لاحقاً)
    async function rememberDistrict(city, name) {
        if (!state.places.ready || !city || !name) return;
        if (state.places.districts.some(function (d) { return d.city === city && d.name === name; })) return;
        try {
            var r = await window.db.from('districts').insert([{ city: city, name: name, sort_order: 999 }]).select();
            if (!r.error && r.data) state.places.districts.push(r.data[0]);
        } catch (e) {}
    }

    /* ---------- ضغط الصور قبل الرفع (أقصى بُعد 1920، JPEG 0.82) ---------- */
    function compressImage(file) {
        return new Promise(function (resolve) {
            if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return resolve(file);
            var url = URL.createObjectURL(file), img = new Image();
            img.onload = function () {
                URL.revokeObjectURL(url);
                var max = 1920, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
                var cv = document.createElement('canvas');
                cv.width = Math.round(w * k); cv.height = Math.round(h * k);
                var ctx = cv.getContext('2d');
                ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
                ctx.drawImage(img, 0, 0, cv.width, cv.height);
                cv.toBlob(function (b) {
                    if (!b || b.size >= file.size) return resolve(file);
                    resolve(new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }));
                }, 'image/jpeg', 0.82);
            };
            img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
            img.src = url;
        });
    }

    /* ============================================================
       التنقل
       ============================================================ */
    function showSection(name) {
        document.querySelectorAll('.app-section').forEach(function (s) {
            s.classList.toggle('active', s.dataset.section === name);
        });
        if (name === 'marketing') renderMarketing();
        if (name === 'inquiries') renderInquiries();
        var idx = 0, vis = 0;
        document.querySelectorAll('.nav-item').forEach(function (b) {
            b.classList.toggle('active', b.dataset.section === name);
            if (b.hidden) return;
            if (b.dataset.section === name) idx = vis;
            vis++;
        });
        // موضع المؤشر حسب الأزرار الظاهرة فقط (الموظف لا يرى كل الأقسام)
        $('bottom-nav').style.setProperty('--idx', idx);
        window.scrollTo(0, 0);
    }

    /* ============================================================
       تحميل البيانات
       ============================================================ */
    async function loadCategories() {
        var res = await window.db.from('property_categories').select('*').order('sort_order');
        if (res.error) {
            console.error(res.error);
            showAlert('تعذّر تحميل التصنيفات: ' + errText(res.error), 'error');
            state.categories = [];
        } else {
            state.categories = res.data || [];
        }
        renderChips();
        fillTypeSelect();
    }

    async function loadProperties() {
        var res = await window.db.from('properties').select('*').order('created_at', { ascending: false });
        if (res.error) {
            console.error(res.error);
            showAlert('تعذّر تحميل العقارات: ' + errText(res.error), 'error');
            state.properties = [];
        } else {
            state.allProperties = res.data || [];
            state.properties = myProperties(state.allProperties);
        }
        renderStats();
        renderProperties();
        if (state.amenities.length) renderAmenList(); // تحديث عدد الاستخدام لكل خدمة
    }

    // بيانات المنشأة (رخصة فال والرقم الموحد) — صف واحد في site_settings
    async function loadSettings() {
        var res = await window.db.from('site_settings').select('*').eq('id', 1).maybeSingle();
        state.settingsReady = !res.error;              // false قبل تنفيذ تحديث قاعدة البيانات
        state.settings = (!res.error && res.data) ? res.data : {};
        if (res.error) console.warn('site_settings:', res.error.message);
        $('office-name').value = state.settings.office_name || '';
        $('office-fal').value = state.settings.fal_license || '';
        $('office-unified').value = state.settings.unified_number || '';
        $('office-show-fal').checked = state.settings.show_fal !== false;   // الافتراضي: ظاهرة
        updateFalState();
        var hasExtra = 'office_phone' in state.settings;
        $('office-extra').hidden = !hasExtra;
        if (hasExtra) {
            $('office-phone').value = state.settings.office_phone || '';
            $('office-whatsapp').value = state.settings.office_whatsapp || '';
            $('office-email').value = state.settings.office_email || '';
            if ($('office-city').options.length) $('office-city').value = state.settings.default_city || 'بريدة';
        }
        $('fee-add').value = staffFee('add'); $('fee-change').value = staffFee('service');
        $('fees-box').hidden = !('staff_add_fee' in state.settings);
        $('fal-default-hint').textContent = state.settings.fal_license
            ? 'اتركه فارغاً لاستخدام رخصة المنشأة (' + state.settings.fal_license + ')'
            : 'أضف رخصة المنشأة من الإعدادات لتظهر تلقائياً على كل الإعلانات';
    }

    function updateFalState() {
        var on = $('office-show-fal').checked, el = $('office-show-fal-state');
        if (el) { el.textContent = on ? 'ظاهرة' : 'مخفية'; el.classList.toggle('off', !on); }
    }
    function fieldErr(id, msg) {
        var el = $(id); el.classList.add('invalid'); el.focus();
        showAlert(msg, 'warning');
        el.addEventListener('input', function f() { el.classList.remove('invalid'); el.removeEventListener('input', f); });
        return false;
    }
    async function saveSettings() {
        if (!state.settingsReady) { showAlert('نفّذ تحديث قاعدة البيانات أولاً (جدول site_settings)', 'warning'); return; }
        // التحقق قبل الحفظ: لا تُحذف الأحرف بصمت
        var name = $('office-name').value.trim();
        var falRaw = $('office-fal').value.replace(/\s+/g, ''), uniRaw = $('office-unified').value.replace(/\s+/g, '');
        if (!name) return fieldErr('office-name', 'اكتب اسم المنشأة');
        if (falRaw && !/^\d+$/.test(falRaw)) return fieldErr('office-fal', 'رقم رخصة فال أرقام فقط — احذف الحروف والرموز');
        if (falRaw && (falRaw.length < 7 || falRaw.length > 12)) return fieldErr('office-fal', 'رقم رخصة فال غير مكتمل (عادة 10 أرقام)');
        if (uniRaw && !/^\d+$/.test(uniRaw)) return fieldErr('office-unified', 'الرقم الموحد أرقام فقط');
        if (uniRaw && !/^7\d{9}$/.test(uniRaw)) return fieldErr('office-unified', 'الرقم الموحد للمنشأة 10 أرقام ويبدأ بـ 7');
        if (!falRaw && state.settings.fal_license) {
            var okClear = await askConfirm({ title: 'حذف رخصة فال؟', msg: 'ستختفي رخصة فال (' + state.settings.fal_license + ') من كل الإعلانات التي لا تحمل رخصة خاصة بها.', ok: 'نعم، احذفها', danger: true });
            if (!okClear) { $('office-fal').value = state.settings.fal_license; return; }
        }
        var row = {
            office_name: name,
            fal_license: falRaw || null,
            unified_number: uniRaw || null,
            updated_at: new Date().toISOString()
        };
        if ('office_phone' in state.settings) {
            var ph = $('office-phone').value.replace(/[\s\-()]/g, ''), wa = $('office-whatsapp').value.replace(/[^\d]/g, ''), em = $('office-email').value.trim();
            if (ph && !/^\+?\d{9,15}$/.test(ph)) return fieldErr('office-phone', 'رقم هاتف المكتب غير صحيح');
            if (wa && !/^\d{9,15}$/.test(wa)) return fieldErr('office-whatsapp', 'رقم واتساب غير صحيح، اكتبه مثل 9665xxxxxxxx');
            if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return fieldErr('office-email', 'صيغة البريد غير صحيحة');
            row.office_phone = ph || null; row.office_whatsapp = wa || null; row.office_email = em || null;
            var c = cityByName($('office-city').value);
            if (c && c.lat && c.lng) { row.default_city = c.name; row.default_lat = +c.lat; row.default_lng = +c.lng; }
        }
        if ('show_fal' in state.settings) row.show_fal = $('office-show-fal').checked;
        if ('staff_add_fee' in state.settings) {
            var fa = parseFloat($('fee-add').value), fc = parseFloat($('fee-change').value);
            if (isNaN(fa) || fa < 0 || isNaN(fc) || fc < 0) { showAlert('اكتب رسوماً صحيحة (رقم صفر أو أكثر)', 'warning'); return; }
            row.staff_add_fee = fa;
            if ('staff_service_fee' in state.settings) row.staff_service_fee = fc; else row.staff_change_fee = fc;
        }
        var btn = $('office-save'); btn.disabled = true;
        var res = await window.db.from('site_settings').update(row).eq('id', 1).select();
        btn.disabled = false;
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر الحفظ: ' + (res.error ? errText(res.error) : 'تحقق من صلاحية المدير'), 'error'); return; }
        showAlert('تم حفظ الإعدادات', 'success');
        await loadSettings();
        renderDashboard();
    }

    async function loadAmenities() {
        var res = await window.db.from('amenities').select('*').order('sort_order').order('created_at');
        if (res.error) {
            console.error(res.error);
            showAlert('تعذّر تحميل الخدمات، تُستخدم القائمة الافتراضية: ' + errText(res.error), 'warning');
            state.amenities = DEFAULT_AMENITIES.map(function (a, i) { return { key: a.key, label: a.label, icon: a.icon, sort_order: i + 1, is_active: true, _fallback: true }; });
        } else {
            state.amenities = res.data || [];
        }
        renderAmenList();
        renderAmenities();
    }

    async function loadInquiries() {
        if (!state.isAdmin) { state.inquiries = []; return; }   // الاستفسارات للمدير فقط (وكذلك صلاحيات القاعدة)
        var res = await window.db.from('inquiries').select('*').order('created_at', { ascending: false }).limit(300);
        state.inquiries = res.error ? [] : (res.data || []);
        if (res.error) console.error(res.error);
        renderDashboard();
        renderInquiries();
    }
    function inqStatus(q) { return q.status === 'done' ? 'done' : 'new'; }
    function waLink(phone) {
        var ph = String(phone || '').replace(/[^\d]/g, '');
        if (!ph) return '';
        return 'https://wa.me/' + (ph.indexOf('05') === 0 ? '966' + ph.slice(1) : ph.indexOf('5') === 0 && ph.length === 9 ? '966' + ph : ph);
    }
    function renderInquiries() {
        var box = $('inq-list'); if (!box) return;
        var all = state.inquiries, hasStatus = all.length ? ('status' in all[0]) : true;
        var nNew = all.filter(function (q) { return inqStatus(q) === 'new'; }).length;
        $('itab-new').textContent = nNew; $('itab-done').textContent = all.length - nNew; $('itab-all').textContent = all.length;
        var badge = $('nav-inq-badge'); if (badge) { badge.hidden = !nNew; badge.textContent = nNew > 99 ? '99+' : nNew; }
        document.querySelectorAll('#inq-tabs .users-tab').forEach(function (t) { t.classList.toggle('active', t.dataset.itab === state.inqTab); });
        $('inq-note').hidden = hasStatus;
        $('inq-note').textContent = 'لتفعيل «تمت المتابعة» نفّذ تحديث قاعدة البيانات الجديد (عمود status في جدول inquiries).';
        var term = state.inqTerm.trim().toLowerCase();
        var list = all.filter(function (q) {
            if (state.inqTab !== 'all' && inqStatus(q) !== state.inqTab) return false;
            if (!term) return true;
            return [q.name, q.phone, q.property_title, q.message].join(' ').toLowerCase().indexOf(term) !== -1;
        });
        if (!list.length) {
            box.innerHTML = '<div class="dash-empty"><i class="fas fa-inbox"></i> ' + (term ? 'لا نتائج مطابقة للبحث' : state.inqTab === 'new' ? 'لا توجد استفسارات جديدة — أحسنت المتابعة' : 'لا توجد استفسارات') + '</div>';
            return;
        }
        box.innerHTML = list.map(function (q) {
            var wa = waLink(q.phone), done = inqStatus(q) === 'done';
            var prop = q.property_id ? state.allProperties.filter(function (p) { return String(p.id) === String(q.property_id); })[0] : null;
            return '<article class="inq-card' + (done ? ' done' : '') + '">' +
                '<div class="inq-head"><span class="inq-avatar"><i class="fas fa-user"></i></span>' +
                    '<span class="inq-who"><b>' + esc(q.name || 'بدون اسم') + '</b><small dir="ltr">' + esc(q.phone || '') + '</small></span>' +
                    '<span class="inq-time">' + timeAgo(q.created_at) + (done ? ' · <i class="fas fa-check"></i> تمت المتابعة' : '') + '</span></div>' +
                '<div class="inq-prop"><i class="fas fa-building"></i> ' + (prop ? '<button type="button" class="link-btn" data-inq-prop="' + esc(prop.id) + '">' + esc(prop.title) + '</button>' : esc(q.property_title || 'استفسار عام')) + '</div>' +
                (q.message ? '<p class="inq-msg">' + esc(q.message) + '</p>' : '') +
                '<div class="inq-actions">' +
                    (wa ? '<a class="btn btn-sm btn-wa" href="' + wa + '?text=' + encodeURIComponent('السلام عليكم ' + (q.name || '') + '، بخصوص استفسارك عن ' + (prop ? prop.title : (q.property_title || 'العقار')) + ' في نجد للعقار') + '" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> واتساب</a>' : '') +
                    (q.phone ? '<a class="btn btn-sm btn-outline" href="tel:' + esc(String(q.phone).replace(/[^\d+]/g, '')) + '"><i class="fas fa-phone"></i> اتصال</a>' : '') +
                    (hasStatus ? '<button type="button" class="btn btn-sm btn-outline" data-inq-done="' + esc(q.id) + '" data-v="' + (done ? 'new' : 'done') + '"><i class="fas ' + (done ? 'fa-rotate-left' : 'fa-check') + '"></i> ' + (done ? 'إرجاع لجديد' : 'تمت المتابعة') + '</button>' : '') +
                    '<button type="button" class="btn btn-sm btn-ghost-danger" data-inq-del="' + esc(q.id) + '" aria-label="حذف"><i class="fas fa-trash-can"></i></button>' +
                '</div></article>';
        }).join('');
    }
    async function setInquiryStatus(id, v) {
        var res = await window.db.from('inquiries').update({ status: v }).eq('id', id).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر التحديث: ' + (res.error ? errText(res.error) : 'نفّذ تحديث قاعدة البيانات'), 'error'); return; }
        var q = state.inquiries.filter(function (x) { return String(x.id) === String(id); })[0]; if (q) q.status = v;
        renderInquiries(); renderDashboard();
        showAlert(v === 'done' ? 'نُقل إلى «تمت المتابعة»' : 'أُرجع إلى الجديدة', 'success');
    }
    async function deleteInquiry(id) {
        var q = state.inquiries.filter(function (x) { return String(x.id) === String(id); })[0]; if (!q) return;
        if (!(await askConfirm({ title: 'حذف الاستفسار؟', msg: 'سيُحذف استفسار «' + (q.name || '') + '» نهائياً ولا يمكن استرجاعه.', ok: 'حذف', danger: true }))) return;
        var res = await window.db.from('inquiries').delete().eq('id', id).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر الحذف: ' + errText(res.error), 'error'); return; }
        state.inquiries = state.inquiries.filter(function (x) { return x !== q; });
        renderInquiries(); renderDashboard();
        showAlert('حُذف الاستفسار', 'success');
    }

    async function loadUsers() {
        var res = await window.db.from('profiles').select('id,full_name,phone,email,role,permissions,created_at').order('created_at', { ascending: false });
        if (res.error) res = await window.db.from('profiles').select('id,full_name,phone,email,role,created_at').order('created_at', { ascending: false });
        if (res.error) { console.error(res.error); state.users = []; renderUsers(); return; }
        var favs = await window.db.from('favorites').select('user_id');
        var counts = {};
        (favs.data || []).forEach(function (f) { counts[f.user_id] = (counts[f.user_id] || 0) + 1; });
        state.users = (res.data || []).map(function (u) { u.favs = counts[u.id] || 0; return u; });
        renderUsers();
        fillAgentSelect();
        if (state.properties.length) renderProperties(); // لإظهار اسم الموظف على البطاقات
    }

    function agentName(id) {
        var u = state.users.filter(function (x) { return x.id === id; })[0];
        return u ? (u.full_name || u.email || 'موظف') : 'موظف';
    }
    function staffUsers() { return state.users.filter(function (u) { return u.role === 'agent' || u.role === 'admin'; }); }

    // قائمة «الموظف المسؤول» في نموذج العقار
    function fillAgentSelect(selected) {
        var sel = $('property-agent');
        var cur = selected !== undefined ? selected : sel.value;
        var opts = '<option value="">بدون موظف (المدير فقط)</option>' + staffUsers().map(function (u) {
            return '<option value="' + esc(u.id) + '">' + esc(u.full_name || u.email || 'موظف') + (u.role === 'admin' ? ' (مدير)' : '') + '</option>';
        }).join('');
        sel.innerHTML = opts;
        if (!state.isAdmin) { sel.value = state.user.id; sel.disabled = true; }
        else { sel.value = cur || ''; sel.disabled = false; }
    }
    function onAgentChange() {
        var id = $('property-agent').value;
        var u = state.users.filter(function (x) { return x.id === id; })[0];
        if (!u) return;
        var n = $('property-agent-name'), ph = $('property-agent-phone');
        if (u.full_name && (!n.value.trim() || n.dataset.auto === '1')) { n.value = u.full_name; n.dataset.auto = '1'; }
        if (u.phone && (!ph.value.trim() || ph.dataset.auto === '1')) { ph.value = waNumber(u.phone); ph.dataset.auto = '1'; }
    }

    async function changeUserRole(id, role) {
        if (id === state.user.id) { showAlert('لا يمكنك تغيير دورك أنت', 'warning'); renderUsers(); return; }
        if (role === 'agent') { openStaffFlow('add', id); return; }   // الصلاحيات إجبارية: عبر النافذة فقط
        var u0 = state.users.filter(function (x) { return x.id === id; })[0];
        var nm = u0 ? (u0.full_name || u0.email || 'المستخدم') : 'المستخدم';
        var confirmMsg = role === 'admin' ? 'جعل «' + nm + '» مديراً بصلاحيات كاملة على كل شيء؟'
            : role === 'user' ? 'إلغاء صلاحية «' + nm + '»؟ سيعود عميلاً عادياً ولن يدخل اللوحة، وتبقى عقاراته المسندة كما هي.'
            : null;
        if (confirmMsg && !(await askConfirm({ title: role === 'admin' ? 'ترقية إلى مدير' : 'إلغاء الصلاحية', msg: confirmMsg, ok: role === 'admin' ? 'نعم، اجعله مديراً' : 'نعم، ألغِ الصلاحية', danger: role === 'user' }))) { renderUsers(); return; }
        var upd = { role: role };
        // عند الإلغاء تُمسح الصلاحيات أيضاً حتى لا تعود تلقائياً لو أُعيد موظفاً
        if (role === 'user' && u0 && 'permissions' in u0) upd.permissions = [];
        var res = await window.db.from('profiles').update(upd).eq('id', id).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر تغيير الدور: ' + errText(res.error), 'error'); renderUsers(); return; }
        var u = state.users.filter(function (x) { return x.id === id; })[0]; if (u) { u.role = role; if (upd.permissions) u.permissions = upd.permissions; }
        renderUsers(); renderDashboard();   // نبقى في نفس التبويب
        showAlert(role === 'agent' ? 'صار موظفاً. عدّل حالته من زر «تعديل الحالة»' : role === 'admin' ? 'صار مديراً بصلاحيات كاملة' : 'صار عميلاً عادياً', 'success');
    }

    /* ---------- صلاحيات الموظف: المدير الرئيسي يحدد خدمات كل موظف ---------- */
    function permChips(u) {
        if (u.role === 'admin') return '<span class="perm-chips"><i class="perm-chip all"><i class="fas fa-crown"></i> كل الصلاحيات</i></span>';
        if (u.role !== 'agent') return '';
        var ps = u.permissions || [];
        if (!ps.length) return '<span class="perm-chips"><i class="perm-chip none"><i class="fas fa-lock"></i> بلا صلاحيات</i></span>';
        return '<span class="perm-chips">' + PERM_KEYS.filter(function (k) { return ps.indexOf(k) !== -1; }).map(function (k) {
            return '<i class="perm-chip"><i class="fas ' + PERM_ICON[k] + '"></i> ' + PERM_LABEL[k] + '</i>';
        }).join('') + '</span>';
    }
    /* ============================================================
       إضافة موظف / تعديل حالته — مع محاكاة دفع الرسوم
         إضافة موظف جديد: الموظف ← الصلاحيات ← الدفع (250) ← الإيصال
         تعديل الحالة:          الصلاحيات ← الدفع (50)  ← الإيصال
       محاكاة فقط: لا بوابة دفع ولا خصم. لا يُحفظ رقم البطاقة؛ آخر 4 أرقام فقط في الإيصال.
       ============================================================ */
    var SF_STEPS = { add: ['pick', 'perms', 'pay', 'done'], change: ['perms', 'pay', 'done'] };
    var SF_LABEL = { pick: 'الموظف', perms: 'الصلاحيات', pay: 'الدفع', done: 'الإيصال' };
    var MADA_BINS = ['440647', '440795', '446404', '457865', '968208', '588845', '636120', '446393', '409201', '458456', '484783', '968205', '968201', '968203', '968211', '968209', '968202', '968204', '968206', '968207', '968210'];

    // add: رسوم إضافة الموظف الأساسية · service: رسوم كل خدمة تُضاف له
    function staffFee(kind) {
        var s = state.settings || {};
        var v = parseFloat(kind === 'add' ? s.staff_add_fee : (s.staff_service_fee != null ? s.staff_service_fee : s.staff_change_fee));
        return isNaN(v) ? (kind === 'add' ? 250 : 50) : v;
    }
    // تفصيل المبلغ: الإضافة = أساسي + خدمة×عدد الخدمات · التعديل = خدمة×عدد الخدمات الجديدة فقط (الإزالة مجانية)
    function flowPrice(f) {
        var ps = f.picked || [], svc = staffFee('service');
        var added = f.mode === 'add' ? ps.slice() : ps.filter(function (k) { return f.before.indexOf(k) === -1; });
        var base = f.mode === 'add' ? staffFee('add') : 0;
        return { base: base, svc: svc, added: added, total: base + svc * added.length };
    }
    function sar(v) { return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ر.س'; }
    function userById(id) { return state.users.filter(function (x) { return x.id === id; })[0]; }
    function permNames(ps) { return ps && ps.length ? PERM_KEYS.filter(function (k) { return ps.indexOf(k) !== -1; }).map(function (k) { return PERM_LABEL[k]; }).join('، ') : 'بلا صلاحيات'; }
    function samePerms(a, b) { return (a || []).slice().sort().join(',') === (b || []).slice().sort().join(','); }

    // mode: 'add' (من عميل إلى موظف) | 'change' (تعديل صلاحيات موظف)
    function openStaffFlow(mode, userId) {
        if (!state.isAdmin) return;
        var u = userId ? userById(userId) : null;
        state.flow = { mode: mode, userId: userId || null, before: mode === 'change' && u ? (u.permissions || []).slice() : [], picked: mode === 'add' ? [] : null, busy: false };
        $('sf-title').textContent = mode === 'add' ? 'إضافة موظف جديد' : 'تعديل حالة الموظف';
        $('sf-search').value = '';
        ['sf-card-name', 'sf-card-num', 'sf-card-exp', 'sf-card-cvc'].forEach(function (id) { $(id).value = ''; $(id).classList.remove('invalid'); });
        $('sf-pay-err').textContent = ''; $('sf-brand').textContent = '';
        sfGo(mode === 'add' && !userId ? 'pick' : 'perms');
        openModal('staff-modal');
    }

    function sfGo(step) {
        var f = state.flow; f.step = step;
        var steps = SF_STEPS[f.mode], idx = steps.indexOf(step);
        $('sf-steps').innerHTML = steps.map(function (s, i) {
            return '<span class="sf-step' + (i < idx ? ' done' : i === idx ? ' active' : '') + '"><b>' + (i < idx ? '<i class="fas fa-check"></i>' : i + 1) + '</b>' + SF_LABEL[s] + '</span>';
        }).join('<i class="sf-line"></i>');
        document.querySelectorAll('#staff-modal .sf-pane').forEach(function (p) { p.hidden = p.dataset.sf !== step; });
        var back = $('sf-back'), next = $('sf-next'), nl = next.querySelector('span');
        back.hidden = step === 'done' || idx === 0;
        next.disabled = false;
        if (step === 'pick') { renderSfPeople(); nl.textContent = 'التالي'; next.querySelector('i').className = 'fas fa-arrow-left'; }
        if (step === 'perms') { renderSfPerms(); }
        if (step === 'pay') { renderSfSummary(); nl.textContent = 'ادفع ' + sar(f.amount); next.querySelector('i').className = 'fas fa-lock'; }
        if (step === 'done') { nl.textContent = 'تم'; next.querySelector('i').className = 'fas fa-check'; }
        $('staff-modal').querySelector('.modal-body').scrollTop = 0;
    }

    function renderSfPeople() {
        var term = $('sf-search').value.trim().toLowerCase();
        var pool = state.users.filter(function (u) { return u.role === 'user'; });
        var list = pool.filter(function (u) { return !term || [u.full_name, u.email, u.phone].some(function (v) { return String(v || '').toLowerCase().indexOf(term) !== -1; }); });
        var f = state.flow;
        $('sf-people').innerHTML = !pool.length
            ? '<div class="dash-empty"><i class="fas fa-user-plus"></i> لا يوجد عملاء مسجلون لإضافتهم. اطلب من الموظف إنشاء حساب من صفحة التسجيل أولاً، ثم أضفه من هنا.</div>'
            : !list.length ? '<div class="dash-empty">لا نتائج لـ «' + esc(term) + '»</div>'
            : list.map(function (u) {
                var name = u.full_name || (u.email ? u.email.split('@')[0] : 'مستخدم');
                return '<button type="button" class="sf-person' + (f.userId === u.id ? ' active' : '') + '" data-pick="' + esc(u.id) + '">' +
                    '<span class="user-avatar">' + esc(Array.from(name)[0] || '؟') + '</span>' +
                    '<span class="sf-person-txt"><b>' + esc(name) + '</b><small dir="ltr">' + esc(u.email || u.phone || '—') + '</small></span>' +
                    '<span class="perm-check"><i class="fas fa-check"></i></span></button>';
            }).join('');
        $('sf-next').disabled = !f.userId;
    }

    function renderSfPerms() {
        var f = state.flow, u = userById(f.userId) || {};
        var ps = f.picked || f.before;
        $('sf-who').innerHTML = '<span class="user-avatar' + (u.role === 'agent' ? ' agent' : '') + '">' + esc(Array.from(u.full_name || u.email || '؟')[0]) + '</span><span><b>' + esc(u.full_name || u.email || '') + '</b><small>' + (f.mode === 'change' ? 'الحالة الحالية: ' + permNames(f.before) : 'سيُضاف موظفاً بعد الدفع') + '</small></span>';
        $('perms-list').innerHTML = PERM_KEYS.map(function (k) {
            return '<label class="perm-opt">' +
                '<input type="checkbox" value="' + k + '"' + (ps.indexOf(k) !== -1 ? ' checked' : '') + '>' +
                '<span class="perm-ico"><i class="fas ' + PERM_ICON[k] + '"></i></span>' +
                '<span class="perm-txt"><b>' + PERM_LABEL[k] + (k === 'marketing' ? ' فقط' : '') + '</b><small>' + PERM_HINT[k] + '</small></span>' +
                '<span class="perm-price" data-price="' + k + '"></span>' +
                '<span class="perm-check"><i class="fas fa-check"></i></span>' +
            '</label>';
        }).join('');
        // رسوم إضافة الموظف الأساسية (ثابتة) أعلى القائمة
        var bf = $('sf-base-fee');
        bf.hidden = f.mode !== 'add';
        bf.innerHTML = '<span><i class="fas fa-user-plus"></i> رسوم إضافة الموظف <small>ثابتة</small></span><b>' + sar(staffFee('add')) + '</b>';
        updatePermsPreview();
    }
    function pickedPerms() {
        return Array.prototype.slice.call(document.querySelectorAll('#perms-list input:checked')).map(function (i) { return i.value; });
    }
    function updatePermsPreview() {
        var f = state.flow; if (!f) return;
        var ps = pickedPerms(); f.picked = ps;
        var manage = ps.indexOf('homes') !== -1 || ps.indexOf('lands') !== -1;
        var secs = [];
        if (manage) secs.push('الرئيسية', 'العقارات');
        if (ps.indexOf('marketing') !== -1) secs.push('التسويق');
        secs.push('الإعدادات');
        $('perms-preview').innerHTML = ps.length
            ? '<i class="fas fa-eye"></i> سيرى في لوحته: <b>' + secs.join(' · ') + '</b>'
            : '';
        $('perms-preview').hidden = !ps.length;
        var next = $('sf-next'), nl = next.querySelector('span');
        var unchanged = f.mode === 'change' && samePerms(ps, f.before);
        var pr = flowPrice(f); f.amount = pr.total; f.added = pr.added;
        var note = $('sf-fee-note');
        note.classList.toggle('warn', !ps.length);
        if (!ps.length) note.innerHTML = '<i class="fas fa-triangle-exclamation"></i> الصلاحيات إجبارية: اختر خدمة واحدة على الأقل، فلا يمكن أن يكون الموظف بلا صلاحيات.';
        else if (unchanged) note.innerHTML = '<i class="fas fa-circle-info"></i> لم تغيّر شيئاً بعد. اختر الحالة الجديدة للموظف.';
        else note.innerHTML = '<i class="fas fa-receipt"></i> ' +
            (f.mode === 'add' ? 'إضافة الموظف ' + sar(pr.base) + ' + ' : '') +
            (pr.added.length ? pr.added.length + (pr.added.length === 1 ? ' خدمة' : ' خدمات') + ' × ' + sar(pr.svc) : 'إزالة خدمات فقط') +
            ' = <b>' + (pr.total ? sar(pr.total) : 'مجاناً') + '</b>' + (pr.total ? ' <small>(شامل الضريبة)</small>' : '');
        next.disabled = !ps.length || unchanged;
        document.querySelectorAll('#perms-list .perm-price').forEach(function (el) {
            var k = el.dataset.price, owned = f.mode === 'change' && f.before.indexOf(k) !== -1;
            el.className = 'perm-price' + (owned ? ' owned' : ps.indexOf(k) !== -1 ? ' on' : '');
            el.innerHTML = owned ? '<i class="fas fa-check-double"></i> مفعّلة' : '\u200f+' + sar(pr.svc);
        });
        $('sf-total').innerHTML = ps.length && !unchanged
            ? '<span>الإجمالي' + (pr.added.length ? ' <small>(' + (f.mode === 'add' ? 'أساسي + ' : '') + pr.added.length + ' × ' + sar(pr.svc) + ')</small>' : '') + '</span><b>' + (pr.total ? sar(pr.total) : 'مجاناً') + '</b>'
            : '<span>الإجمالي</span><b class="muted">' + (ps.length ? '—' : 'اختر نوع الخدمة') + '</b>';
        var free = !pr.total;
        nl.textContent = free ? 'حفظ التعديل' : 'متابعة للدفع · ' + sar(pr.total); next.querySelector('i').className = free ? 'fas fa-check' : 'fas fa-arrow-left';
    }

    function renderSfSummary() {
        var f = state.flow, u = userById(f.userId) || {};
        var base = f.amount / 1.15, vat = f.amount - base, pr = flowPrice(f);
        $('sf-summary').innerHTML =
            '<div class="sf-sum-row"><span>العملية</span><b>' + (f.mode === 'add' ? 'إضافة موظف جديد' : 'تعديل حالة موظف') + '</b></div>' +
            '<div class="sf-sum-row"><span>الموظف</span><b>' + esc(u.full_name || u.email || '') + '</b></div>' +
            (f.mode === 'change' ? '<div class="sf-sum-row"><span>من</span><b>' + permNames(f.before) + '</b></div>' : '') +
            '<div class="sf-sum-row"><span>' + (f.mode === 'change' ? 'إلى' : 'الصلاحيات') + '</span><b>' + permNames(f.picked) + '</b></div>' +
            (pr.base ? '<div class="sf-sum-row fee"><span>رسوم إضافة الموظف</span><span>' + sar(pr.base) + '</span></div>' : '') +
            pr.added.map(function (k) { return '<div class="sf-sum-row fee"><span><i class="fas ' + PERM_ICON[k] + '"></i> خدمة ' + PERM_LABEL[k] + '</span><span>' + sar(pr.svc) + '</span></div>'; }).join('') +
            '<div class="sf-sum-row sub"><span>المبلغ قبل الضريبة</span><span>' + sar(base) + '</span></div>' +
            '<div class="sf-sum-row sub"><span>ضريبة القيمة المضافة 15%</span><span>' + sar(vat) + '</span></div>' +
            '<div class="sf-sum-row total"><span>الإجمالي</span><b>' + sar(f.amount) + '</b></div>';
    }

    // أدوات البطاقة (محاكاة)
    function cardDigits() { return $('sf-card-num').value.replace(/\D/g, ''); }
    function luhn(n) { var s = 0, alt = false; for (var i = n.length - 1; i >= 0; i--) { var d = +n[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } s += d; alt = !alt; } return n.length >= 13 && s % 10 === 0; }
    function cardBrand(n) {
        if (MADA_BINS.indexOf(n.slice(0, 6)) !== -1) return 'مدى';
        if (/^4/.test(n)) return 'فيزا';
        if (/^(5[1-5]|2[2-7])/.test(n)) return 'ماستركارد';
        return n.length >= 4 ? 'بطاقة' : '';
    }
    function onCardInput(e) {
        var el = e.target; el.classList.remove('invalid'); $('sf-pay-err').textContent = '';
        if (el.id === 'sf-card-num') { var d = cardDigits().slice(0, 19); el.value = d.replace(/(\d{4})(?=\d)/g, '$1 '); $('sf-brand').textContent = cardBrand(d); }
        if (el.id === 'sf-card-exp') { var x = el.value.replace(/\D/g, '').slice(0, 4); el.value = x.length > 2 ? x.slice(0, 2) + '/' + x.slice(2) : x; }
        if (el.id === 'sf-card-cvc') el.value = el.value.replace(/\D/g, '').slice(0, 4);
    }
    function fillTestCard() {
        $('sf-card-name').value = 'TEST CARD';
        $('sf-card-num').value = '4242 4242 4242 4242';
        $('sf-card-exp').value = '12/30';
        $('sf-card-cvc').value = '123';
        $('sf-brand').textContent = 'فيزا';
        $('sf-pay-err').textContent = '';
        document.querySelectorAll('#staff-modal .invalid').forEach(function (x) { x.classList.remove('invalid'); });
    }
    function validateCard() {
        var errs = [], n = cardDigits(), exp = $('sf-card-exp').value, cvc = $('sf-card-cvc').value;
        var bad = function (id, msg) { $(id).classList.add('invalid'); errs.push(msg); };
        if (!$('sf-card-name').value.trim()) bad('sf-card-name', 'اكتب الاسم على البطاقة');
        if (!luhn(n)) bad('sf-card-num', 'رقم البطاقة غير صحيح');
        var m = /^(\d{2})\/(\d{2})$/.exec(exp);
        if (!m || +m[1] < 1 || +m[1] > 12) bad('sf-card-exp', 'تاريخ الانتهاء بصيغة MM/YY');
        else { var end = new Date(2000 + +m[2], +m[1], 0, 23, 59); if (end < new Date()) bad('sf-card-exp', 'البطاقة منتهية'); }
        if (!/^\d{3,4}$/.test(cvc)) bad('sf-card-cvc', 'رمز التحقق 3 أو 4 أرقام');
        return errs;
    }

    async function sfPay() {
        var f = state.flow; if (f.busy) return;
        if (!f.picked || !f.picked.length) { sfGo('perms'); return; }
        var errs = validateCard();
        if (errs.length) { $('sf-pay-err').textContent = errs[0]; return; }
        var n = cardDigits(), next = $('sf-next'), nl = next.querySelector('span'), back = $('sf-back');
        f.busy = true; next.disabled = true; back.disabled = true;
        next.querySelector('i').className = 'fas fa-spinner fa-spin'; nl.textContent = 'جارٍ معالجة الدفع...';
        await new Promise(function (r) { setTimeout(r, 1600); });   // محاكاة زمن البنك
        var restore = function () { f.busy = false; next.disabled = false; back.disabled = false; next.querySelector('i').className = 'fas fa-lock'; nl.textContent = 'ادفع ' + sar(f.amount); };
        // بطاقة رفض تجريبية
        if (/0002$/.test(n)) { restore(); $('sf-pay-err').textContent = 'رفض البنك العملية (محاكاة): رصيد غير كافٍ. جرّب بطاقة أخرى.'; return; }

        // تطبيق التغيير بعد «الدفع»
        var upd = f.mode === 'add' ? { role: 'agent', permissions: f.picked } : { permissions: f.picked };
        var res = await window.db.from('profiles').update(upd).eq('id', f.userId).select();
        if (res.error || !res.data || !res.data.length) { restore(); $('sf-pay-err').textContent = 'تعذّر تطبيق التغيير ولم يُخصم شيء: ' + errText(res.error); return; }
        var u = userById(f.userId); if (u) { if (upd.role) u.role = upd.role; u.permissions = f.picked.slice(); }

        var ref = 'SIM-' + Date.now().toString(36).toUpperCase().slice(-6) + Math.random().toString(36).slice(2, 5).toUpperCase();
        var rec = { ref: ref, kind: f.mode, target_user: f.userId, target_name: u ? (u.full_name || u.email) : null, amount: f.amount,
            perms_before: f.before, perms_after: f.picked, card_brand: cardBrand(n), card_last4: n.slice(-4), created_by: state.user.id };
        var ins = await window.db.from('staff_payments').insert([rec]).select();
        if (ins.error) console.warn('staff_payments:', ins.error.message);   // التغيير طُبّق؛ السجل اختياري
        rec.created_at = new Date().toISOString();
        state.payments.unshift(ins.data && ins.data[0] ? ins.data[0] : rec);

        f.busy = false; back.disabled = false;
        renderSfReceipt(rec);
        sfGo('done');
        state.usersTab = 'staff';
        renderUsers(); renderPayments(); renderDashboard();
        showAlert(f.mode === 'add' ? 'أُضيف الموظف بنجاح' : 'عُدّلت حالة الموظف بنجاح', 'success');
    }

    function renderSfReceipt(r) {
        var base = r.amount / 1.15;
        $('sf-receipt').innerHTML =
            '<div class="receipt">' +
                '<div class="receipt-ok"><i class="fas fa-check"></i></div>' +
                '<h4>تمت العملية بنجاح</h4>' +
                '<p class="receipt-sim"><i class="fas fa-flask"></i> محاكاة دفع: لم يُخصم أي مبلغ حقيقي</p>' +
                '<div class="sf-summary">' +
                    '<div class="sf-sum-row"><span>رقم الإيصال</span><b dir="ltr">' + esc(r.ref) + '</b></div>' +
                    '<div class="sf-sum-row"><span>التاريخ</span><b>' + new Date().toLocaleString('ar-SA-u-ca-gregory-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) + '</b></div>' +
                    '<div class="sf-sum-row"><span>العملية</span><b>' + (r.kind === 'add' ? 'إضافة موظف جديد' : 'تعديل حالة موظف') + '</b></div>' +
                    '<div class="sf-sum-row"><span>الموظف</span><b>' + esc(r.target_name || '') + '</b></div>' +
                    '<div class="sf-sum-row"><span>الحالة الجديدة</span><b>' + permNames(r.perms_after) + '</b></div>' +
                    '<div class="sf-sum-row"><span>الخدمات المحسوبة</span><b>' + (r.kind === 'add' ? 'إضافة الموظف + ' : '') + (state.flow.added || []).length + ' × ' + sar(staffFee('service')) + '</b></div>' +
                    '<div class="sf-sum-row"><span>طريقة الدفع</span><b>' + esc(r.card_brand || 'بطاقة') + ' <span dir="ltr">•••• ' + esc(r.card_last4) + '</span></b></div>' +
                    '<div class="sf-sum-row sub"><span>قبل الضريبة</span><span>' + sar(base) + '</span></div>' +
                    '<div class="sf-sum-row sub"><span>الضريبة 15%</span><span>' + sar(r.amount - base) + '</span></div>' +
                    '<div class="sf-sum-row total"><span>المدفوع</span><b>' + sar(r.amount) + '</b></div>' +
                '</div>' +
                '<p class="receipt-note">' + (r.kind === 'add' ? 'يستطيع الموظف الآن دخول لوحة الإدارة بحسابه، وسيرى الأقسام المسموحة له فقط.' : 'تظهر الحالة الجديدة للموظف عند دخوله القادم أو تحديث الصفحة.') + '</p>' +
                '<button type="button" class="btn btn-outline btn-sm receipt-print" onclick="window.print()"><i class="fas fa-print"></i> طباعة / حفظ PDF</button>' +
            '</div>';
    }

    function sfNext() {
        var f = state.flow; if (!f) return;
        if (f.step === 'pick') { if (f.userId) sfGo('perms'); }
        else if (f.step === 'perms') { if (!$('sf-next').disabled) { if (f.amount > 0) sfGo('pay'); else sfSaveFree(); } }
        else if (f.step === 'pay') sfPay();
        else if (f.step === 'done') closeModal('staff-modal');
    }
    // تعديل يزيل خدمات فقط (يبقى خدمة على الأقل): بلا رسوم
    async function sfSaveFree() {
        var f = state.flow; if (f.busy || !f.picked.length) return;
        f.busy = true; $('sf-next').disabled = true;
        var res = await window.db.from('profiles').update({ permissions: f.picked }).eq('id', f.userId).select();
        f.busy = false; $('sf-next').disabled = false;
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر الحفظ: ' + errText(res.error), 'error'); return; }
        var u = userById(f.userId); if (u) u.permissions = f.picked.slice();
        closeModal('staff-modal'); renderUsers();
        showAlert('حُفظ التعديل بلا رسوم (إزالة خدمات فقط)', 'success');
    }
    function sfBack() {
        var f = state.flow; if (!f || f.busy) return;
        var steps = SF_STEPS[f.mode], i = steps.indexOf(f.step);
        if (i > 0) sfGo(steps[i - 1]);
    }

    /* ---------- سجل رسوم الموظفين ---------- */
    async function loadPayments() {
        if (!state.isAdmin) { state.payments = []; return; }
        var res = await window.db.from('staff_payments').select('*').order('created_at', { ascending: false }).limit(100);
        state.payments = res.error ? [] : (res.data || []);
        renderPayments();
    }
    function renderPayments() {
        var box = $('pay-log'); if (!box) return;
        var P = state.payments || [];
        var total = P.reduce(function (a, p) { return a + Number(p.amount || 0); }, 0);
        $('pay-total').textContent = P.length ? P.length + ' عملية · ' + sar(total) : '';
        box.innerHTML = P.length ? P.map(function (p) {
            return '<div class="pay-row">' +
                '<span class="pay-ico ' + p.kind + '"><i class="fas ' + (p.kind === 'add' ? 'fa-user-plus' : 'fa-arrows-rotate') + '"></i></span>' +
                '<span class="pay-txt"><b>' + (p.kind === 'add' ? 'إضافة موظف' : 'تعديل حالة') + ' · ' + esc(p.target_name || '—') + '</b>' +
                    '<small>' + (p.kind === 'change' ? permNames(p.perms_before) + ' ← ' : '') + permNames(p.perms_after) + '</small>' +
                    '<small dir="ltr">' + esc(p.ref) + ' · ' + new Date(p.created_at || Date.now()).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }) + '</small></span>' +
                '<span class="pay-amt">' + sar(p.amount) + '<small>محاكاة</small></span>' +
            '</div>';
        }).join('') : '<div class="dash-empty">لا عمليات بعد. إضافة موظف ' + sar(staffFee('add')) + ' + ' + sar(staffFee('service')) + ' لكل خدمة، وكل خدمة جديدة لاحقاً ' + sar(staffFee('service')) + '.</div>';
    }

    function waNumber(phone) {
        var ph = String(phone || '').replace(/[^\d]/g, '');
        if (!ph) return '';
        if (ph.indexOf('00') === 0) ph = ph.slice(2);
        if (ph.indexOf('05') === 0) ph = '966' + ph.slice(1);
        if (ph.indexOf('5') === 0 && ph.length === 9) ph = '966' + ph;
        return ph;
    }

    function renderUsers() {
        var box = $('users-list'); if (!box) return;
        var term = state.usersTerm.trim().toLowerCase();
        var all = state.users;
        var admins = all.filter(function (u) { return u.role === 'admin'; }).length;
        var agents = all.filter(function (u) { return u.role === 'agent'; }).length;
        $('users-stats').innerHTML = '<span><b>' + all.length + '</b> مستخدم</span><span><b>' + admins + '</b> مدير</span><span><b>' + agents + '</b> موظف</span><span><b>' + (all.length - admins - agents) + '</b> عميل</span>';
        var propCount = {};
        state.properties.forEach(function (p) { if (p.agent_id) propCount[p.agent_id] = (propCount[p.agent_id] || 0) + 1; });
        var ROLE_LABEL = { user: 'عميل', agent: 'موظف', admin: 'مدير' };
        var staff = all.filter(function (u) { return u.role === 'agent' || u.role === 'admin'; });
        var clients = all.filter(function (u) { return u.role !== 'agent' && u.role !== 'admin'; });
        $('utab-staff').textContent = staff.length;
        $('utab-clients').textContent = clients.length;
        document.querySelectorAll('.users-tab').forEach(function (t) { t.classList.toggle('active', t.dataset.utab === state.usersTab); });
        var pool = state.usersTab === 'clients' ? clients : staff;
        var list = pool.filter(function (u) {
            if (!term) return true;
            return [u.full_name, u.phone, u.email].some(function (f) { return String(f || '').toLowerCase().indexOf(term) !== -1; });
        });
        if (!list.length) {
            var emptyMsg = term ? 'لا توجد نتائج، جرّب بحثاً آخر.'
                : state.usersTab === 'clients' ? 'لا يوجد عملاء بعد. كل من ينشئ حساباً من صفحة التسجيل يظهر هنا، ويمكنك ترقيته إلى موظف.'
                : 'لا يوجد موظفون بعد. انتقل إلى تبويب «العملاء» واضغط «ترقية إلى موظف» لمن تريد.';
            box.innerHTML = '<div class="empty-state"><i class="fas ' + (state.usersTab === 'clients' ? 'fa-user' : 'fa-user-shield') + '"></i><h3>' + (term ? 'لا توجد نتائج' : 'القائمة فارغة') + '</h3><p>' + emptyMsg + '</p></div>';
            return;
        }
        // أزرار تحويل الدور حسب الحالة
        function roleActions(u, isMe) {
            if (!state.isAdmin || isMe) return '';
            if (u.role === 'user') return '<button type="button" class="btn btn-primary btn-sm" data-staffadd="' + esc(u.id) + '"><i class="fas fa-user-plus"></i> إضافة كموظف</button>';
            if (u.role === 'agent') return '<button type="button" class="btn btn-primary btn-sm" data-perms="' + esc(u.id) + '"><i class="fas fa-sliders"></i> تعديل الحالة</button>' +
                '<button type="button" class="btn btn-outline btn-sm" data-setrole="admin" data-uid="' + esc(u.id) + '"><i class="fas fa-crown"></i> جعله مديراً</button>' +
                '<button type="button" class="btn btn-outline btn-sm danger" data-setrole="user" data-uid="' + esc(u.id) + '"><i class="fas fa-user-minus"></i> إلغاء الصلاحية</button>';
            return '<button type="button" class="btn btn-outline btn-sm" data-staffadd="' + esc(u.id) + '"><i class="fas fa-user-tie"></i> تحويل إلى موظف</button>' +
                '<button type="button" class="btn btn-outline btn-sm danger" data-setrole="user" data-uid="' + esc(u.id) + '"><i class="fas fa-user-minus"></i> إلغاء الصلاحية</button>';
        }
        box.innerHTML = list.map(function (u) {
            var name = u.full_name || (u.email ? u.email.split('@')[0] : 'مستخدم');
            var wa = waNumber(u.phone);
            var isMe = u.id === state.user.id;
            return '<div class="user-row' + (u.role === 'agent' ? ' is-agent' : '') + '">' +
                '<span class="user-avatar' + (u.role === 'admin' ? ' admin' : u.role === 'agent' ? ' agent' : '') + '">' + esc(Array.from(name)[0] || '؟') + '</span>' +
                '<span class="user-txt">' +
                    '<b>' + esc(name) + (u.role !== 'user' ? ' <i class="role-badge ' + u.role + '">' + ROLE_LABEL[u.role] + '</i>' : '') + (isMe ? ' <i class="role-badge me">أنت</i>' : '') + '</b>' +
                    permChips(u) +
                    '<small dir="ltr">' + esc(u.email || '—') + '</small>' +
                    '<small><i class="fas fa-phone"></i> <span dir="ltr">' + esc(u.phone || '—') + '</span> · <i class="fas fa-heart"></i> ' + u.favs + ' في المفضلة' +
                        (u.role === 'agent' || u.role === 'admin' ? ' · <i class="fas fa-building"></i> ' + (propCount[u.id] || 0) + ' عقار مسند' : '') + ' · انضم ' + timeAgo(u.created_at) + '</small>' +
                    '<span class="role-actions">' + roleActions(u, isMe) + '</span>' +
                '</span>' +
                '<span class="user-actions">' +
                    (wa ? '<a class="wa-link" href="https://wa.me/' + wa + '" target="_blank" rel="noopener" aria-label="واتساب"><i class="fab fa-whatsapp"></i></a>' : '') +
                    (u.phone ? '<a class="tel-link" href="tel:' + esc(u.phone) + '" aria-label="اتصال"><i class="fas fa-phone"></i></a>' : '') +
                    (u.email ? '<a class="tel-link" href="mailto:' + esc(u.email) + '" aria-label="بريد"><i class="fas fa-envelope"></i></a>' : '') +
                '</span>' +
            '</div>';
        }).join('');
    }

    /* ============================================================
       تحليل التسويق: أحداث آخر 30 يوماً
       ============================================================ */
    var DAY = 86400000;
    async function loadEvents() {
        // 180 يوماً: تكفي لمقارنة فترة 90 يوماً بالتي قبلها
        var since = new Date(Date.now() - 180 * DAY).toISOString();
        var res = await window.db.from('property_events').select('property_id,kind,src,ref,visitor,device,app,created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(20000);
        state.events = res.error ? [] : (res.data || []);
        if (res.error) console.error(res.error);
        if ($('section-marketing') && $('section-marketing').classList.contains('active')) renderMarketing();
    }

    // ملخص أحداث عقار واحد (أو كل العقارات) خلال فترة
    function summarize(events) {
        var s = { view: 0, favorite: 0, unfavorite: 0, share: 0, whatsapp: 0, map: 0, directions: 0, visitors: {}, srcs: {}, sharers: {}, byDay: {}, lastView: null };
        events.forEach(function (e) {
            s[e.kind] = (s[e.kind] || 0) + 1;
            if (e.kind === 'view') {
                if (e.visitor) s.visitors[e.visitor] = 1;
                var src = e.src || 'direct'; s.srcs[src] = (s.srcs[src] || 0) + 1;
                var d = e.created_at.slice(0, 10); s.byDay[d] = (s.byDay[d] || 0) + 1;
                if (!s.lastView || e.created_at > s.lastView) s.lastView = e.created_at;
                if (e.ref && e.ref !== 'visitor') s.sharers[e.ref] = (s.sharers[e.ref] || 0) + 1;
            }
        });
        s.uniq = Object.keys(s.visitors).length;
        s.contactRate = s.view ? Math.round(s.whatsapp / s.view * 100) : 0;
        s.favRate = s.view ? Math.round(s.favorite / s.view * 100) : 0;
        return s;
    }

    var SRC_LABEL = { direct: 'مباشر', whatsapp: 'واتساب', telegram: 'تيليجرام', link: 'رابط منسوخ', snapchat: 'سناب شات', instagram: 'إنستقرام', x: 'إكس', tiktok: 'تيك توك', google: 'قوقل', other: 'أخرى' };
    function srcLabel(s) { return SRC_LABEL[s] || s; }

    // قواعد التنبيهات التسويقية لعقار
    function marketingHints(p, s) {
        var hints = [];
        var ageDays = Math.floor((Date.now() - new Date(p.created_at).getTime()) / DAY);
        if (p.status !== 'available') return hints;
        if (s.view >= 20 && s.whatsapp === 0) hints.push({ t: 'مشاهدات عالية بلا أي تواصل: راجع السعر أو حسّن الصور أو أضف فيديو جولة.', i: 'fa-tag', lvl: 'warn' });
        else if (s.view >= 10 && s.contactRate < 3) hints.push({ t: 'نسبة التواصل منخفضة (' + s.contactRate + '%): جرّب إبراز المميزات في الوصف وأول صورة.', i: 'fa-comment-dots', lvl: 'warn' });
        if (ageDays >= 3 && (!s.lastView || (Date.now() - new Date(s.lastView).getTime()) > 10 * DAY)) hints.push({ t: 'لا مشاهدات منذ 10 أيام أو أكثر: شاركه من جديد في قنواتك أو ثبّته في «وصل حديثاً».', i: 'fa-bullhorn', lvl: 'warn' });
        if (!(p.images && p.images.length) && ageDays >= 7) hints.push({ t: 'بلا صور منذ أسبوع: العقارات بصور تحقق مشاهدات أعلى بكثير.', i: 'fa-image', lvl: 'danger' });
        if (!(p.videos && p.videos.length) && s.view >= 15) hints.push({ t: 'العقار يجذب مشاهدات؛ فيديو جولة قصير يرفع نسبة التواصل.', i: 'fa-video', lvl: 'info' });
        if (s.favorite >= 3 && s.whatsapp === 0) hints.push({ t: 'يُحفظ في المفضلة كثيراً دون تواصل: المهتمون يترددون، غالباً بسبب السعر.', i: 'fa-heart', lvl: 'info' });
        if (s.share >= 3 && s.view < s.share * 2) hints.push({ t: 'يُشارك لكن الزيارات من المشاركات قليلة: تأكد أن أول صورة ملفتة ليفتح الناس الرابط.', i: 'fa-share-nodes', lvl: 'info' });
        if (!hints.length && s.view > 0) hints.push({ t: 'الأداء طبيعي. استمر بمشاركته أسبوعياً وراقب نسبة التواصل.', i: 'fa-circle-check', lvl: 'ok' });
        if (!s.view) hints.push({ t: 'لا توجد بيانات بعد خلال آخر 30 يوماً. شارك رابط العقار لتبدأ القياسات.', i: 'fa-hourglass-half', lvl: 'info' });
        return hints;
    }

    // التحليلات: المدير وصاحب صلاحية التسويق يرون كل العقارات، والموظف يرى عقاراته
    function mkProps() { return (state.isAdmin || can('marketing')) ? state.allProperties : state.properties; }

    function fmtDay(iso) { var d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' }); }

    function openAnalytics(id) {
        var p = mkProps().filter(function (x) { return String(x.id) === String(id); })[0];
        if (!p) return;
        var ev = state.events.filter(function (e) { return e.property_id === p.id; });
        var s = summarize(ev);
        var ageDays = Math.max(0, Math.floor((Date.now() - new Date(p.created_at).getTime()) / DAY));

        // متوسط التصنيف للمقارنة (مشاهدات/يوم لكل عقار من نفس التصنيف خلال 30 يوماً)
        var peers = mkProps().filter(function (x) { return x.type === p.type && x.id !== p.id; });
        var peerAvg = 0;
        if (peers.length) {
            var tot = 0;
            peers.forEach(function (x) { tot += state.events.filter(function (e) { return e.property_id === x.id && e.kind === 'view'; }).length; });
            peerAvg = tot / peers.length;
        }
        var avgTxt = 'متوسط مشاهدات عقارات «' + p.type + '» الأخرى: ' + (peerAvg < 1 && peerAvg > 0 ? 'أقل من مشاهدة' : Math.round(peerAvg) + ' مشاهدة');
        var cmp = !peers.length ? 'لا يوجد عقار آخر من نفس التصنيف للمقارنة'
            : peerAvg === 0 ? (s.view ? 'الوحيد من تصنيف «' + p.type + '» الذي حصل على مشاهدات حتى الآن' : 'لا مشاهدات بعد لهذا العقار ولا لبقية عقارات «' + p.type + '»')
            : (s.view > peerAvg * 1.2 ? 'أعلى من المتوسط — ' : s.view < peerAvg * 0.8 ? 'أقل من المتوسط — ' : 'قريب من المتوسط — ') + avgTxt;

        // الرسم اليومي لآخر 30 يوماً
        var days = [], max = 1;
        for (var i = 29; i >= 0; i--) { var d = new Date(Date.now() - i * DAY).toISOString().slice(0, 10); var n = s.byDay[d] || 0; days.push([d, n]); if (n > max) max = n; }
        var chart = '<div class="an-chart">' + days.map(function (x) {
            return '<i style="height:' + Math.round(x[1] / max * 100) + '%" title="' + fmtDay(x[0]) + ': ' + x[1] + ' مشاهدة"></i>';
        }).join('') + '</div><div class="an-chart-x"><span>' + fmtDay(days[0][0]) + '</span><span>اليوم</span></div>';

        // القمع
        var funnel = [['مشاهدات', s.view, 'fa-eye'], ['زوار فريدون', s.uniq, 'fa-user-group'], ['مفضلة', s.favorite, 'fa-heart'], ['مشاركات', s.share, 'fa-share-nodes'], ['فتح الخريطة', s.map + s.directions, 'fa-map-location-dot'], ['تواصل واتساب', s.whatsapp, 'fa-whatsapp fab']];
        var fmax = Math.max(1, s.view);
        var funnelHtml = funnel.map(function (f) {
            var ic = f[2].indexOf('fab') !== -1 ? '<i class="fab fa-whatsapp"></i>' : '<i class="fas ' + f[2] + '"></i>';
            return '<div class="an-funnel-row">' + ic + '<span>' + f[0] + '</span><i class="an-bar"><b style="width:' + Math.max(2, Math.round(f[1] / fmax * 100)) + '%"></b></i><strong>' + f[1] + '</strong></div>';
        }).join('');

        // المصادر
        var srcs = Object.keys(s.srcs).sort(function (a, b) { return s.srcs[b] - s.srcs[a]; });
        var srcHtml = srcs.length ? srcs.slice(0, 6).map(function (k) {
            return '<div class="an-src"><span>' + esc(srcLabel(k)) + '</span><i class="an-bar"><b style="width:' + Math.round(s.srcs[k] / s.view * 100) + '%"></b></i><strong>' + s.srcs[k] + '</strong></div>';
        }).join('') : '<div class="dash-empty">لا توجد زيارات مسجّلة بعد</div>';

        // من شارك الرابط
        var sharers = Object.keys(s.sharers).sort(function (a, b) { return s.sharers[b] - s.sharers[a]; });
        var sharersHtml = sharers.length ? sharers.slice(0, 5).map(function (uid) {
            return '<div class="an-src"><span>' + esc(agentName(uid) === 'موظف' ? 'مستخدم' : agentName(uid)) + '</span><strong>' + s.sharers[uid] + ' زيارة</strong></div>';
        }).join('') : '<div class="dash-empty">لم تأتِ زيارات من روابط مشاركة بعد</div>';

        var hints = marketingHints(p, s);
        var hintsHtml = hints.map(function (h) { return '<div class="an-hint ' + h.lvl + '"><i class="fas ' + h.i + '"></i><span>' + h.t + '</span></div>'; }).join('');

        $('analytics-body').innerHTML =
            '<div class="an-head"><span class="dash-thumb">' + thumb(p) + '</span><div><b>' + esc(p.title) + '</b><small>' + esc(p.code || '') + ' · ' + esc(p.type || '') + ' ' + esc(p.category || '') + ' · في السوق منذ ' + ageDays + ' يوم</small></div></div>' +
            '<div class="an-kpis">' +
                '<div class="an-kpi"><b>' + s.view + '</b><small>مشاهدة / 30 يوم</small></div>' +
                '<div class="an-kpi"><b>' + s.uniq + '</b><small>زائر فريد</small></div>' +
                '<div class="an-kpi"><b>' + s.whatsapp + '</b><small>تواصل واتساب</small></div>' +
                '<div class="an-kpi accent"><b>' + s.contactRate + '%</b><small>نسبة التحويل</small></div>' +
            '</div>' +
            '<div class="an-cmp"><i class="fas fa-scale-balanced"></i> ' + cmp + ' · الإجمالي منذ الإضافة: ' + (p.views || 0) + ' مشاهدة</div>' +
            '<h4 class="an-title"><i class="fas fa-chart-column"></i> المشاهدات اليومية (30 يوماً)</h4>' + chart +
            '<h4 class="an-title"><i class="fas fa-filter"></i> قمع التحويل</h4><div class="an-funnel">' + funnelHtml + '</div>' +
            '<h4 class="an-title"><i class="fas fa-diagram-project"></i> مصدر الزيارات</h4><div class="an-srcs">' + srcHtml + '</div>' +
            '<h4 class="an-title"><i class="fas fa-user-tie"></i> زيارات من روابط شاركها الطاقم</h4><div class="an-srcs">' + sharersHtml + '</div>' +
            '<h4 class="an-title"><i class="fas fa-lightbulb"></i> توصيات</h4><div class="an-hints">' + hintsHtml + '</div>';
        openModal('analytics-modal');
    }

    async function refreshAll() {
        await Promise.all([loadSettings(), loadCategories(), loadProperties(), loadAmenities(), loadInquiries(), loadUsers(), loadEvents(), loadPayments()]);
        await loadPlaces();
        if ($('office-city') && state.settings) $('office-city').value = state.settings.default_city || 'بريدة';
        renderDashboard();
        renderMarketing();
    }

    /* ============================================================
       قسم التسويق: إحصائيات الفترة، رسوم، تعثرات، مصادر، دراسة تلقائية
       ============================================================ */
    var APP_LABEL = { instagram: 'إنستقرام', snapchat: 'سناب شات', facebook: 'فيسبوك', x: 'إكس', tiktok: 'تيك توك', telegram: 'تيليجرام', whatsapp: 'واتساب', line: 'لاين', edge: 'Edge', samsung: 'متصفح سامسونج', chrome: 'كروم', firefox: 'فايرفوكس', safari: 'سفاري', browser: 'متصفح آخر' };
    var OS_LABEL = { ios: 'آيفون', android: 'أندرويد', windows: 'ويندوز', mac: 'ماك', other: 'أخرى' };
    var WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

    // إحصائيات فترة كاملة (تُبنى عليها الدراسة التلقائية)
    function periodStats(days) {
        var now = Date.now();
        var from = now - days * DAY, prevFrom = now - 2 * days * DAY;
        var cur = state.events.filter(function (e) { var t = new Date(e.created_at).getTime(); return t >= from; });
        var prev = state.events.filter(function (e) { var t = new Date(e.created_at).getTime(); return t >= prevFrom && t < from; });
        var S = summarize(cur), Pv = summarize(prev);

        // يومياً
        var daily = [];
        for (var i = days - 1; i >= 0; i--) {
            var d = new Date(now - i * DAY).toISOString().slice(0, 10);
            daily.push({ day: d, views: 0, contacts: 0 });
        }
        var dIdx = {}; daily.forEach(function (x, i) { dIdx[x.day] = i; });
        var hours = new Array(24).fill(0), weekdays = new Array(7).fill(0), apps = {}, oss = {}, srcConv = {};
        cur.forEach(function (e) {
            var dt = new Date(e.created_at); var day = e.created_at.slice(0, 10);
            if (e.kind === 'view') {
                if (dIdx[day] !== undefined) daily[dIdx[day]].views++;
                hours[dt.getHours()]++; weekdays[dt.getDay()]++;
                var a = e.app || 'browser'; apps[a] = (apps[a] || 0) + 1;
                var o = e.device || 'other'; oss[o] = (oss[o] || 0) + 1;
                var s = e.src || 'direct'; srcConv[s] = srcConv[s] || { views: 0, contacts: 0, visitors: {} }; srcConv[s].views++; if (e.visitor) srcConv[s].visitors[e.visitor] = 1;
            } else if (e.kind === 'whatsapp') {
                if (dIdx[day] !== undefined) daily[dIdx[day]].contacts++;
                var s2 = e.src || 'direct'; srcConv[s2] = srcConv[s2] || { views: 0, contacts: 0, visitors: {} }; srcConv[s2].contacts++;
            }
        });
        var sources = Object.keys(srcConv).map(function (k) { return { src: k, label: srcLabel(k), views: srcConv[k].views, contacts: srcConv[k].contacts, visitors: Object.keys(srcConv[k].visitors).length, rate: srcConv[k].views ? Math.round(srcConv[k].contacts / srcConv[k].views * 100) : 0 }; }).sort(function (a, b) { return b.views - a.views; });

        // لكل عقار
        var props = mkProps().map(function (p) {
            var ev = cur.filter(function (e) { return e.property_id === p.id; });
            var s = summarize(ev);
            var age = Math.max(0, Math.floor((now - new Date(p.created_at).getTime()) / DAY));
            return { id: p.id, title: p.title, code: p.code, type: p.type, category: p.category, status: p.status, price: p.price, area: p.area, ageDays: age,
                images: (p.images || []).length, videos: (p.videos || []).length, views: s.view, uniq: s.uniq, favorites: s.favorite, shares: s.share, whatsapp: s.whatsapp, maps: s.map + s.directions,
                contactRate: s.contactRate, lastView: s.lastView, hints: marketingHints(p, s).map(function (h) { return { level: h.lvl, text: h.t }; }) };
        });

        // الطاقم: زيارات جاءت من روابط شاركوها، وعدد مشاركاتهم
        var staff = {};
        cur.forEach(function (e) {
            if (e.kind === 'view' && e.ref && e.ref !== 'visitor' && e.ref.length > 20) { staff[e.ref] = staff[e.ref] || { visits: 0, shares: 0, contacts: 0 }; staff[e.ref].visits++; }
            if (e.kind === 'share' && e.ref && e.ref.length > 20) { staff[e.ref] = staff[e.ref] || { visits: 0, shares: 0, contacts: 0 }; staff[e.ref].shares++; }
            if (e.kind === 'whatsapp' && e.ref && e.ref.length > 20) { staff[e.ref] = staff[e.ref] || { visits: 0, shares: 0, contacts: 0 }; staff[e.ref].contacts++; }
        });
        var staffList = Object.keys(staff).map(function (id) { return { id: id, name: agentName(id) === 'موظف' ? 'مستخدم' : agentName(id), visits: staff[id].visits, shares: staff[id].shares, contacts: staff[id].contacts }; }).sort(function (a, b) { return b.visits - a.visits; });

        // التصنيفات
        var types = {};
        props.forEach(function (p) { var t = p.type || 'غير مصنف'; types[t] = types[t] || { count: 0, views: 0, contacts: 0 }; types[t].count++; types[t].views += p.views; types[t].contacts += p.whatsapp; });
        var typeList = Object.keys(types).map(function (t) { return { type: t, count: types[t].count, views: types[t].views, contacts: types[t].contacts, rate: types[t].views ? Math.round(types[t].contacts / types[t].views * 100) : 0 }; }).sort(function (a, b) { return b.views - a.views; });

        // التعثرات العامة
        var bott = [];
        var total = mkProps().filter(function (p) { return p.status === 'available'; }).length;
        if (S.view >= 10 && S.contactRate < 3) bott.push({ lvl: 'danger', t: 'نسبة التحويل الإجمالية ' + S.contactRate + '% فقط: الناس يشاهدون ولا يتواصلون. راجع الأسعار وجودة أول صورة ووضوح زر واتساب.' });
        if (S.share > 0 && S.view < S.share * 2) bott.push({ lvl: 'warn', t: 'كل مشاركة تجلب أقل من زيارتين: الرابط يُشارك لكن لا يُفتح. اجعل نص المشاركة أقوى وابدأ بالسعر والحي.' });
        if (sources.length && sources[0].src === 'direct' && sources[0].views > S.view * 0.7 && S.view >= 10) bott.push({ lvl: 'warn', t: Math.round(sources[0].views / S.view * 100) + '% من الزيارات «مباشرة» بلا مصدر معروف: شارك دائماً من داخل المنصة لتُوسم الروابط وتعرف أي قناة تنجح.' });
        var dead = props.filter(function (p) { return p.status === 'available' && p.ageDays >= 3 && p.views === 0; }).length;
        if (dead) bott.push({ lvl: 'warn', t: dead + ' عقار متاح بلا أي مشاهدة في الفترة: لم يُسوَّق أصلاً.' });
        var noimg = props.filter(function (p) { return p.status === 'available' && !p.images; }).length;
        if (noimg) bott.push({ lvl: 'danger', t: noimg + ' عقار بلا صور: أضعف نقطة في أي عرض عقاري.' });
        if (staffList.length === 0 && S.view >= 10) bott.push({ lvl: 'info', t: 'لا زيارات من روابط الطاقم: الموظفون لا يشاركون من داخل المنصة، فلا يمكن قياس أدائهم.' });
        if (Pv.view > 0 && S.view < Pv.view * 0.7) bott.push({ lvl: 'danger', t: 'المشاهدات انخفضت ' + Math.round((1 - S.view / Pv.view) * 100) + '% مقارنة بالفترة السابقة.' });
        if (S.view < 30) bott.push({ lvl: 'info', t: 'البيانات ما زالت قليلة (' + S.view + ' مشاهدة). التحليل يصبح موثوقاً بعد 30 مشاهدة أو أكثر.' });

        var bestHour = hours.indexOf(Math.max.apply(null, hours)), bestDay = weekdays.indexOf(Math.max.apply(null, weekdays));
        return {
            period_days: days, generated_at: new Date().toISOString(),
            totals: { properties: mkProps().length, available: total, views: S.view, unique_visitors: S.uniq, favorites: S.favorite, shares: S.share, whatsapp: S.whatsapp, map_opens: S.map + S.directions, contact_rate_pct: S.contactRate, favorite_rate_pct: S.favRate },
            previous: { views: Pv.view, unique_visitors: Pv.uniq, whatsapp: Pv.whatsapp, shares: Pv.share, favorites: Pv.favorite, contact_rate_pct: Pv.contactRate },
            daily: daily, hours: hours, weekdays: weekdays, best_hour: S.view ? bestHour : null, best_weekday: S.view ? WD[bestDay] : null,
            sources: sources, apps: apps, devices: oss, properties: props, staff: staffList, types: typeList, bottlenecks: bott
        };
    }

    /* رسوم SVG بسيطة بلا مكتبات */
    function svgLine(series, labels, colors) {
        var W = 600, H = 180, P = 28, n = series[0].length, max = 1;
        series.forEach(function (s) { s.forEach(function (v) { if (v > max) max = v; }); });
        var x = function (i) { return P + (n > 1 ? i / (n - 1) : 0) * (W - 2 * P); };
        var y = function (v) { return H - P - (v / max) * (H - 2 * P); };
        var grid = [0, .5, 1].map(function (f) { var yy = y(max * f); return '<line x1="' + P + '" y1="' + yy + '" x2="' + (W - P) + '" y2="' + yy + '" class="g"/><text x="' + (W - P + 4) + '" y="' + (yy + 4) + '" class="t">' + Math.round(max * f) + '</text>'; }).join('');
        var paths = series.map(function (s, k) {
            var d = s.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
            var area = d + ' L' + x(n - 1).toFixed(1) + ',' + (H - P) + ' L' + x(0).toFixed(1) + ',' + (H - P) + ' Z';
            return '<path d="' + area + '" fill="' + colors[k] + '" opacity=".12"/><path d="' + d + '" fill="none" stroke="' + colors[k] + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
                s.map(function (v, i) { return v ? '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="3" fill="' + colors[k] + '"><title>' + labels[i] + ': ' + v + '</title></circle>' : ''; }).join('');
        }).join('');
        var step = Math.max(1, Math.ceil(n / 6));
        var xl = labels.map(function (l, i) { return (i % step === 0 || i === n - 1) ? '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" class="t" text-anchor="middle">' + l + '</text>' : ''; }).join('');
        return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="mk-svg" preserveAspectRatio="none">' + grid + paths + xl + '</svg>';
    }
    function svgBars(values, labels, color, highlight) {
        var W = 600, H = 150, P = 24, n = values.length, max = Math.max.apply(null, values.concat([1]));
        var bw = (W - 2 * P) / n;
        var bars = values.map(function (v, i) {
            var h = (v / max) * (H - 2 * P), x = P + i * bw + bw * .15, y = H - P - h;
            return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * .7).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + (i === highlight ? '#FFC56B' : color) + '"><title>' + labels[i] + ': ' + v + '</title></rect>';
        }).join('');
        var step = n > 12 ? 3 : 1;
        var xl = labels.map(function (l, i) { return i % step === 0 ? '<text x="' + (P + i * bw + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" class="t" text-anchor="middle">' + l + '</text>' : ''; }).join('');
        return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="mk-svg">' + bars + xl + '</svg>';
    }
    function hbars(items, key, labelKey, max, extra) {
        return items.map(function (it) {
            return '<div class="an-src"><span>' + esc(it[labelKey]) + '</span><i class="an-bar"><b style="width:' + Math.max(2, Math.round(it[key] / max * 100)) + '%"></b></i><strong>' + it[key] + (extra ? extra(it) : '') + '</strong></div>';
        }).join('');
    }
    function delta(cur, prev) {
        if (!prev) return cur ? '<em class="up">جديد</em>' : '';
        var d = Math.round((cur - prev) / prev * 100);
        return '<em class="' + (d >= 0 ? 'up' : 'down') + '">' + (d >= 0 ? '▲' : '▼') + ' ' + Math.abs(d) + '%</em>';
    }

    function renderMarketing() {
        if (!$('mk-kpis')) return;
        var st = periodStats(state.mkDays);
        var T = st.totals, Pv = st.previous;
        document.querySelectorAll('#mk-period button').forEach(function (b) { b.classList.toggle('active', +b.dataset.days === state.mkDays); });

        $('mk-kpis').innerHTML = [
            ['المشاهدات', T.views, delta(T.views, Pv.views), 'fa-eye'],
            ['زوار فريدون', T.unique_visitors, delta(T.unique_visitors, Pv.unique_visitors), 'fa-user-group'],
            ['تواصل واتساب', T.whatsapp, delta(T.whatsapp, Pv.whatsapp), 'fa-whatsapp fab'],
            ['نسبة التحويل', T.contact_rate_pct + '%', delta(T.contact_rate_pct, Pv.contact_rate_pct), 'fa-percent'],
            ['مشاركات', T.shares, delta(T.shares, Pv.shares), 'fa-share-nodes'],
            ['مفضلة', T.favorites, delta(T.favorites, Pv.favorites), 'fa-heart']
        ].map(function (k) {
            var ic = k[3].indexOf('fab') !== -1 ? '<i class="fab fa-whatsapp"></i>' : '<i class="fas ' + k[3] + '"></i>';
            return '<div class="mk-kpi">' + ic + '<b>' + k[1] + '</b><small>' + k[0] + '</small>' + k[2] + '</div>';
        }).join('');

        // الرسم اليومي
        var labels = st.daily.map(function (d) { return fmtDay(d.day); });
        $('mk-chart-daily').innerHTML = (T.views || T.whatsapp)
            ? svgLine([st.daily.map(function (d) { return d.views; }), st.daily.map(function (d) { return d.contacts; })], labels, ['#60A5FA', '#4ADE9B']) +
              '<div class="mk-legend"><span><i style="background:#60A5FA"></i> مشاهدات</span><span><i style="background:#4ADE9B"></i> تواصل واتساب</span></div>'
            : '<div class="dash-empty">لا توجد أحداث في هذه الفترة بعد</div>';

        // القمع
        var f = [['مشاهدات', T.views, 'fa-eye'], ['زوار فريدون', T.unique_visitors, 'fa-user-group'], ['مفضلة', T.favorites, 'fa-heart'], ['مشاركات', T.shares, 'fa-share-nodes'], ['فتح الخريطة', T.map_opens, 'fa-map-location-dot'], ['تواصل', T.whatsapp, 'fa-comments']];
        var fm = Math.max(1, T.views);
        $('mk-funnel').innerHTML = '<div class="an-funnel">' + f.map(function (r) { return '<div class="an-funnel-row"><i class="fas ' + r[2] + '"></i><span>' + r[0] + '</span><i class="an-bar"><b style="width:' + Math.max(2, Math.round(r[1] / fm * 100)) + '%"></b></i><strong>' + r[1] + '</strong></div>'; }).join('') + '</div>' +
            '<p class="mk-note">من كل 100 مشاهدة: ' + T.favorite_rate_pct + ' يحفظ في المفضلة، و' + T.contact_rate_pct + ' يتواصل.</p>';

        // التعثرات
        var propBott = [];
        st.properties.forEach(function (p) { p.hints.filter(function (h) { return h.level === 'warn' || h.level === 'danger'; }).slice(0, 1).forEach(function (h) { propBott.push({ lvl: h.level, t: '«' + p.title + '»: ' + h.text, id: p.id }); }); });
        var allB = st.bottlenecks.concat(propBott);
        $('mk-bottlenecks').innerHTML = allB.length ? '<div class="an-hints">' + allB.slice(0, 8).map(function (b) {
            return '<div class="an-hint ' + b.lvl + '"' + (b.id ? ' data-analytics="' + esc(b.id) + '" style="cursor:pointer"' : '') + '><i class="fas ' + (b.lvl === 'danger' ? 'fa-triangle-exclamation' : b.lvl === 'warn' ? 'fa-circle-exclamation' : 'fa-circle-info') + '"></i><span>' + esc(b.t) + '</span></div>';
        }).join('') + '</div>' : '<div class="an-hint ok"><i class="fas fa-circle-check"></i><span>لا تعثرات واضحة في هذه الفترة.</span></div>';

        // المصادر
        var sm = Math.max(1, (st.sources[0] || {}).views || 1);
        $('mk-sources').innerHTML = st.sources.length ? '<div class="an-srcs">' + hbars(st.sources.slice(0, 8), 'views', 'label', sm, function (s) { return ' <small>تحويل ' + s.rate + '%</small>'; }) + '</div>' : '<div class="dash-empty">لا زيارات بعد</div>';

        // التطبيقات والأجهزة
        var appsArr = Object.keys(st.apps).map(function (k) { return { label: APP_LABEL[k] || k, n: st.apps[k] }; }).sort(function (a, b) { return b.n - a.n; });
        var osArr = Object.keys(st.devices).map(function (k) { return { label: OS_LABEL[k] || k, n: st.devices[k] }; }).sort(function (a, b) { return b.n - a.n; });
        $('mk-apps').innerHTML = appsArr.length
            ? '<small class="mk-sub">التطبيق أو المتصفح الذي فُتح منه الرابط</small><div class="an-srcs">' + hbars(appsArr.slice(0, 7), 'n', 'label', appsArr[0].n) + '</div>' +
              '<small class="mk-sub">الجهاز</small><div class="an-srcs">' + hbars(osArr, 'n', 'label', osArr[0].n) + '</div>'
            : '<div class="dash-empty">لا بيانات بعد</div>';

        // الساعات وأيام الأسبوع
        $('mk-hours').innerHTML = T.views ? svgBars(st.hours, st.hours.map(function (_, i) { return i; }), '#60A5FA', st.best_hour) + '<p class="mk-note">الذروة الساعة <b>' + st.best_hour + ':00</b>. انشر قبلها بساعة.</p>' : '<div class="dash-empty">لا بيانات بعد</div>';
        $('mk-weekdays').innerHTML = T.views ? svgBars(st.weekdays, WD.map(function (d) { return d.slice(0, 5); }), '#A78BFA', WD.indexOf(st.best_weekday)) + '<p class="mk-note">أنشط يوم: <b>' + st.best_weekday + '</b>.</p>' : '<div class="dash-empty">لا بيانات بعد</div>';

        // العقارات: الأفضل والأضعف
        var ranked = st.properties.filter(function (p) { return p.status === 'available'; }).sort(function (a, b) { return b.views - a.views; });
        $('mk-props').innerHTML = ranked.length ? '<div class="mk-table">' + ranked.slice(0, 8).map(function (p) {
            return '<button type="button" class="mk-row" data-analytics="' + esc(p.id) + '"><span class="mk-row-title">' + esc(p.title) + '</span><span><i class="fas fa-eye"></i> ' + p.views + '</span><span><i class="fab fa-whatsapp"></i> ' + p.whatsapp + '</span><span class="' + (p.contactRate >= 5 ? 'good' : p.views >= 10 ? 'bad' : '') + '">' + p.contactRate + '%</span></button>';
        }).join('') + '</div><p class="mk-note">اضغط أي عقار لتحليله التفصيلي.</p>' : '<div class="dash-empty">لا عقارات متاحة</div>';

        // الطاقم
        $('mk-staff').innerHTML = st.staff.length ? '<div class="mk-table">' + st.staff.map(function (s) {
            return '<div class="mk-row static"><span class="mk-row-title">' + esc(s.name) + '</span><span><i class="fas fa-share-nodes"></i> ' + s.shares + '</span><span><i class="fas fa-eye"></i> ' + s.visits + '</span><span><i class="fab fa-whatsapp"></i> ' + s.contacts + '</span></div>';
        }).join('') + '</div><p class="mk-note">مشاركات الموظف، والزيارات التي جاءت من روابطه، وما تحوّل منها إلى تواصل.</p>' : '<div class="dash-empty">لم تُسجَّل زيارات من روابط الطاقم بعد. المشاركة من داخل الموقع تُوسم الرابط باسم من شاركه.</div>';

        // التصنيفات
        var tm = Math.max(1, (st.types[0] || {}).views || 1);
        $('mk-types').innerHTML = st.types.length ? '<div class="an-srcs">' + hbars(st.types, 'views', 'type', tm, function (t) { return ' <small>' + t.count + ' عقار · تحويل ' + t.rate + '%</small>'; }) + '</div>' : '<div class="dash-empty">لا بيانات</div>';

        renderAutoReport(st);
    }

    /* ============================================================
       الدراسة التلقائية: قواعد ثابتة فوق أرقام الفترة — بلا ذكاء اصطناعي ولا تكلفة
       ============================================================ */
    function propLink(id, channel) {
        var base = new URL('index.html', window.location.href).href.split('?')[0];
        return base + '?property=' + encodeURIComponent(id) + '&src=' + encodeURIComponent(channel) + '&by=' + encodeURIComponent(state.user ? state.user.id : 'staff');
    }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    function autoReport(st) {
        var T = st.totals, Pv = st.previous;
        var avail = st.properties.filter(function (p) { return p.status === 'available'; });
        var full = {}; mkProps().forEach(function (p) { full[p.id] = p; });

        // 1) درجة الأداء من 100: ستة محاور لكل منها وزن
        var direct = st.sources.filter(function (s) { return s.src === 'direct'; }).reduce(function (a, s) { return a + s.views; }, 0);
        var withImg = avail.length ? avail.filter(function (p) { return p.images >= 3; }).length / avail.length : 0;
        var seen = avail.length ? avail.filter(function (p) { return p.views > 0; }).length / avail.length : 0;
        var tagged = T.views ? 1 - direct / T.views : 0;
        var spread = avail.length ? clamp(T.shares / avail.length / 2, 0, 1) : 0;
        var trendPts = Pv.views ? clamp((T.views / Pv.views - 0.5) * 20, 0, 20) : (T.views ? 12 : 0);
        var growth = Pv.views ? Math.round((T.views / Pv.views - 1) * 100) : null;
        var parts = [
            { k: 'التحويل إلى تواصل', v: clamp(T.contact_rate_pct / 5 * 30, 0, 30), max: 30, note: T.contact_rate_pct + '% من المشاهدات تحولت لتواصل (الهدف 5% فأكثر)' },
            { k: 'نمو الزيارات', v: trendPts, max: 20, note: growth == null ? (T.views ? 'لا فترة سابقة للمقارنة' : 'لا زيارات بعد') : (growth >= 0 ? 'ارتفعت ' : 'انخفضت ') + Math.abs(growth) + '% عن الفترة السابقة' },
            { k: 'جودة الصور', v: withImg * 15, max: 15, note: Math.round(withImg * 100) + '% من العقارات المتاحة لديها 3 صور فأكثر' },
            { k: 'وصول التسويق لكل العقارات', v: seen * 15, max: 15, note: Math.round(seen * 100) + '% من العقارات المتاحة حصلت على مشاهدة' },
            { k: 'معرفة مصادر الزوار', v: tagged * 10, max: 10, note: Math.round(tagged * 100) + '% من الزيارات مصدرها معروف' },
            { k: 'نشاط المشاركة', v: spread * 10, max: 10, note: T.shares + ' مشاركة لـ ' + avail.length + ' عقار متاح (الهدف مشاركتان لكل عقار)' }
        ];
        var score = Math.round(parts.reduce(function (a, p) { return a + p.v; }, 0));
        var grade = score >= 75 ? ['ممتاز', 'ok'] : score >= 55 ? ['جيد', 'info'] : score >= 35 ? ['يحتاج تحسين', 'warn'] : ['ضعيف', 'danger'];
        var weakest = parts.slice().sort(function (a, b) { return a.v / a.max - b.v / b.max; })[0];

        // 2) الملخص
        var sum = [];
        sum.push('خلال آخر ' + st.period_days + ' يوماً: ' + T.views + ' مشاهدة من ' + T.unique_visitors + ' زائر، و' + T.whatsapp + ' تواصل واتساب (تحويل ' + T.contact_rate_pct + '%).');
        if (growth != null) sum.push('الزيارات ' + (growth >= 0 ? 'ارتفعت ' : 'انخفضت ') + Math.abs(growth) + '% مقارنة بالفترة السابقة.');
        if (st.sources.length) sum.push('أكبر مصدر للزوار: ' + st.sources[0].label + ' (' + st.sources[0].views + ' مشاهدة).');
        sum.push('أضعف محور الآن: «' + weakest.k + '»، وتحسينه يرفع الدرجة أكثر من غيره.');
        var quality = T.views < 30 ? 'البيانات قليلة (' + T.views + ' مشاهدة)؛ النتائج تقريبية وتصبح أدق بعد 30 مشاهدة.' : 'حجم البيانات كافٍ لنتائج موثوقة.';

        // 3) حكم على كل قناة
        var channels = st.sources.slice(0, 6).map(function (s) {
            var v, a, lvl;
            if (s.views < 10) { v = 'بيانات قليلة (' + s.views + ' مشاهدة)'; a = 'استمر بالنشر فيها أسبوعاً قبل الحكم عليها'; lvl = 'info'; }
            else if (s.rate >= 5) { v = 'قناة رابحة: تحويل ' + s.rate + '%'; a = 'ضاعف النشر فيها وخصّص لها أفضل العقارات'; lvl = 'ok'; }
            else if (s.rate >= 2) { v = 'أداء متوسط: تحويل ' + s.rate + '%'; a = 'حسّن نص المنشور: ابدأ بالسعر والحي وأضف صورة قوية'; lvl = 'warn'; }
            else { v = 'زيارات بلا تواصل: تحويل ' + s.rate + '%'; a = 'الجمهور غير مناسب أو العرض غير مقنع؛ جرّب عقارات أخرى أو قلّل الجهد فيها'; lvl = 'danger'; }
            if (s.src === 'direct') a = 'شارك دائماً من زر المشاركة داخل المنصة حتى يُعرف مصدر كل زيارة';
            return { channel: s.label, views: s.views, verdict: v, action: a, lvl: lvl };
        });

        // 4) خطة لكل عقار: الأشد حاجة أولاً
        var rank = function (p) { return (p.views === 0 ? 0 : 1) * 1000 + (p.images === 0 ? 0 : 100) + p.contactRate; };
        var plans = avail.slice().sort(function (a, b) { return rank(a) - rank(b); }).slice(0, 6).map(function (p) {
            var acts = [], diag;
            if (p.views === 0) diag = 'لم يُشاهد في الفترة: لم يصل للجمهور أصلاً';
            else if (p.views >= 10 && p.whatsapp === 0) diag = p.views + ' مشاهدة بلا أي تواصل';
            else if (p.contactRate >= 5) diag = 'أداء جيد: تحويل ' + p.contactRate + '%';
            else diag = p.views + ' مشاهدة، تحويل ' + p.contactRate + '%';
            if (p.images === 0) acts.push('أضف 5 صور على الأقل تبدأ بالواجهة');
            else if (p.images < 3) acts.push('أكمل الصور إلى 5 على الأقل (لديه ' + p.images + ')');
            if (!p.videos && p.views >= 5) acts.push('صوّر فيديو جولة قصير (30–60 ثانية)');
            if (p.views === 0) acts.push('شاركه اليوم في ' + (channels[0] && channels[0].lvl !== 'danger' ? channels[0].channel : 'واتساب') + ' من زر المشاركة');
            if (p.views >= 10 && p.whatsapp === 0) acts.push('راجع السعر مقارنة بالسوق ووضّح المميزات في أول سطر من الوصف');
            if (p.favorites >= 3 && p.whatsapp === 0) acts.push('محفوظ في المفضلة كثيراً: جرّب عرضاً أو تسهيلاً في السداد');
            if (p.contactRate >= 5) acts.push('ثبّته في واجهة الموقع وأعد نشره أسبوعياً');
            if (!acts.length) acts.push('استمر بمشاركته أسبوعياً وراقب نسبة التواصل');
            return { id: p.id, title: p.title, diagnosis: diag, actions: acts };
        });

        // 5) التوقيت
        var timing = T.views
            ? 'أنشط ساعة للزوار: ' + st.best_hour + ':00، وأنشط يوم: ' + st.best_weekday + '. انشر قبل الذروة بساعة (حوالي ' + ((st.best_hour + 23) % 24) + ':00) ليكون المنشور في الأعلى وقت الذروة.'
            : 'لا توجد زيارات كافية لتحديد أفضل وقت. الأوقات الشائعة في السعودية: بعد العشاء (8–10 مساءً)، ويوما الخميس والجمعة.';

        // 6) نصوص منشورات جاهزة لأفضل 3 عقارات
        var best = avail.slice().sort(function (a, b) { return (b.views + b.whatsapp * 5) - (a.views + a.whatsapp * 5) || a.ageDays - b.ageDays; }).slice(0, 3);
        var chan = channels.filter(function (c) { return c.lvl === 'ok'; })[0];
        var posts = best.map(function (p) {
            var f = full[p.id] || {};
            var lines = ['🏡 ' + (p.type || 'عقار') + ' ' + (p.category || '') + (f.location ? ' — ' + f.location : '')];
            if (p.area) lines.push('📐 المساحة: ' + Number(p.area).toLocaleString('en-US') + ' م²');
            if (p.price) lines.push('💰 السعر: ' + formatPrice(p.price));
            lines.push('📲 التفاصيل والصور والتواصل:');
            var src = chan ? (st.sources.filter(function (s) { return s.label === chan.channel; })[0] || {}).src || 'whatsapp' : 'whatsapp';
            lines.push(propLink(p.id, src));
            return { title: p.title, channel: chan ? chan.channel : 'واتساب', text: lines.join('\n') };
        });

        // 7) خطة الأسبوع: مرتبة حسب الأثر
        var week = [];
        var noViews = avail.filter(function (p) { return p.views === 0; }).length;
        var noImgs = avail.filter(function (p) { return p.images === 0; }).length;
        if (noImgs) week.push('أضف صوراً لـ ' + noImgs + ' عقار بلا صور قبل أي نشر.');
        if (noViews) week.push('شارك ' + noViews + ' عقار لم يُشاهد، عقاراً واحداً يومياً على الأقل.');
        if (chan) week.push('ركّز النشر في «' + chan.channel + '» فهي أعلى قناة تحويلاً.');
        if (T.views >= 10 && T.contact_rate_pct < 3) week.push('راجع أسعار وأوصاف العقارات الأكثر مشاهدة: التحويل ' + T.contact_rate_pct + '% فقط.');
        if (tagged < 0.5 && T.views >= 10) week.push('اطلب من الفريق المشاركة من زر المشاركة داخل المنصة لقياس كل قناة.');
        if (T.views) week.push('انشر يومي ' + st.best_weekday + ' قرابة الساعة ' + ((st.best_hour + 23) % 24) + ':00.');
        week.push('راجع هذه الدراسة بعد 7 أيام وقارن الدرجة (' + score + ').');

        return { score: score, grade: grade, parts: parts, summary: sum.join(' '), quality: quality, channels: channels, plans: plans, timing: timing, posts: posts, week: week.slice(0, 6) };
    }

    function renderAutoReport(st) {
        var box = $('mk-ai-body'); if (!box) return;
        var R = autoReport(st);
        var deg = Math.round(R.score * 3.6);
        var h = '<div class="mk-report">' +
            '<div class="mk-report-head">' +
                '<span class="mk-score ' + R.grade[1] + '" style="--deg:' + deg + 'deg"><b>' + R.score + '</b><small>/100</small></span>' +
                '<div><b>الملخص <i class="mk-grade ' + R.grade[1] + '">' + R.grade[0] + '</i></b><p>' + esc(R.summary) + '</p><small class="mk-sub">' + esc(R.quality) + '</small></div>' +
            '</div>';
        h += '<h4 class="an-title"><i class="fas fa-gauge-high"></i> مكونات الدرجة</h4><div class="mk-parts">' + R.parts.map(function (p) {
            var pct = Math.round(p.v / p.max * 100);
            return '<div class="mk-part"><span class="mk-part-k">' + esc(p.k) + '</span><i class="an-bar"><b style="width:' + Math.max(2, pct) + '%"></b></i><strong>' + Math.round(p.v) + '<small>/' + p.max + '</small></strong><small class="mk-part-n">' + esc(p.note) + '</small></div>';
        }).join('') + '</div>';
        if (R.channels.length) h += '<h4 class="an-title"><i class="fas fa-diagram-project"></i> الحكم على القنوات</h4><div class="an-hints">' + R.channels.map(function (c) {
            return '<div class="an-hint ' + c.lvl + '"><i class="fas fa-signal"></i><span><b>' + esc(c.channel) + '</b> · ' + esc(c.verdict) + '<br><strong>' + esc(c.action) + '</strong></span></div>';
        }).join('') + '</div>';
        if (R.plans.length) h += '<h4 class="an-title"><i class="fas fa-building"></i> خطة لكل عقار</h4><div class="mk-table">' + R.plans.map(function (p) {
            return '<div class="mk-row static col"><span class="mk-row-title">' + esc(p.title) + '</span><small>' + esc(p.diagnosis) + '</small><ul>' + p.actions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul><button type="button" class="btn-link" data-analytics="' + esc(p.id) + '"><i class="fas fa-chart-simple"></i> تحليل العقار</button></div>';
        }).join('') + '</div>';
        h += '<h4 class="an-title"><i class="fas fa-clock"></i> التوقيت</h4><p class="mk-p">' + esc(R.timing) + '</p>';
        if (R.posts.length) h += '<h4 class="an-title"><i class="fas fa-pen-nib"></i> نصوص منشورات جاهزة <small class="mk-sub">(الرابط موسوم باسمك لقياس أدائك)</small></h4><div class="mk-table">' + R.posts.map(function (c) {
            return '<div class="mk-row static col"><span class="mk-row-title">' + esc(c.title) + ' · ' + esc(c.channel) + '</span><p class="mk-copy">' + esc(c.text) + '</p><button type="button" class="btn-link" data-copy="' + esc(c.text) + '"><i class="fas fa-copy"></i> نسخ</button></div>';
        }).join('') + '</div>';
        h += '<h4 class="an-title"><i class="fas fa-calendar-check"></i> خطة الأسبوع</h4><ol class="mk-plan">' + R.week.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
        box.innerHTML = h + '</div>';
        state.autoSummary = 'دراسة التسويق — نجد للعقار\nالدرجة: ' + R.score + '/100 (' + R.grade[0] + ')\n\n' + R.summary + '\n\nخطة الأسبوع:\n' + R.week.map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
    }

    /* ============================================================
       الرئيسية: ملخص شامل
       ============================================================ */
    function propIssues(p) {
        var lat = parseFloat(p.latitude), lng = parseFloat(p.longitude);
        return {
            noimg: !(p.images && p.images.length),
            nocoords: isNaN(lat) || isNaN(lng) || !lat || !lng,
            noagent: !String(p.agent_phone || '').replace(/[^\d]/g, ''),
            // الترخيص: يُحسب فقط للعقارات المتاحة (المباعة والمؤجرة لم تعد إعلاناً منشوراً)
            nolicense: (p.status || 'available') === 'available' && !String(p.ad_license_no || '').trim(),
            licexpired: (p.status || 'available') === 'available' && !!p.ad_license_expiry && licenseDaysLeft(p.ad_license_expiry) < 0
        };
    }

    // الأيام المتبقية على انتهاء ترخيص الإعلان (سالب = منتهي)
    function licenseDaysLeft(d) {
        if (!d) return null;
        var end = new Date(d + 'T23:59:59'), now = new Date();
        return Math.floor((end - now) / 86400000);
    }

    function timeAgo(iso) {
        if (!iso) return '';
        var d = (Date.now() - new Date(iso).getTime()) / 1000;
        if (d < 60) return 'الآن';
        if (d < 3600) return 'قبل ' + Math.floor(d / 60) + ' د';
        if (d < 86400) return 'قبل ' + Math.floor(d / 3600) + ' س';
        if (d < 86400 * 30) return 'قبل ' + Math.floor(d / 86400) + ' يوم';
        return new Date(iso).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' });
    }

    function thumb(p) {
        var img = p.images && p.images[0];
        return img ? '<img src="' + esc(img) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<i class="fas fa-image"></i>';
    }

    function renderDashboard() {
        if (!$('dash-stats')) return;
        var P = state.properties.filter(function (p) { return !state.pendingDelete[p.id]; });
        var n = { total: P.length, available: 0, sold: 0, rented: 0, sale: 0, rent: 0, views: 0, favs: 0, shares: 0, noimg: 0, nocoords: 0, noagent: 0, nolicense: 0, licexpired: 0, licsoon: 0 };
        P.forEach(function (p) {
            if (p.status === 'sold') n.sold++; else if (p.status === 'rented') n.rented++; else n.available++;
            if (p.category === 'للإيجار') n.rent++; else if (p.category === 'للبيع') n.sale++;
            n.views += Number(p.views) || 0;
            n.favs += Number(p.favorites_count) || 0;
            n.shares += Number(p.shares_count) || 0;
            var is = propIssues(p);
            if (is.noimg) n.noimg++; if (is.nocoords) n.nocoords++; if (is.noagent) n.noagent++;
            if (is.nolicense) n.nolicense++; if (is.licexpired) n.licexpired++;
            var dl = licenseDaysLeft(p.ad_license_expiry);
            if (p.status === 'available' && dl !== null && dl >= 0 && dl <= 14) n.licsoon++;
        });
        var activeAmen = state.amenities.filter(function (a) { return a.is_active; }).length;

        $('dash-date').textContent = new Date().toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

        var stats = [
            { v: n.total,     l: 'إجمالي العقارات', i: 'fa-building',      t: 'tone-blue',   go: 'properties', status: 'all' },
            { v: n.available, l: 'متاحة',           i: 'fa-circle-check',  t: 'tone-green',  go: 'properties', status: 'available' },
            { v: n.sold,      l: 'تم البيع',        i: 'fa-check-double',  t: 'tone-red',    go: 'properties', status: 'sold' },
            { v: n.rented,    l: 'تم التأجير',      i: 'fa-key',           t: 'tone-violet', go: 'properties', status: 'rented' },
            { v: n.sale,      l: 'معروضة للبيع',    i: 'fa-tag',           t: 'tone-blue',   go: 'properties', term: 'للبيع' },
            { v: n.rent,      l: 'معروضة للإيجار',  i: 'fa-house-user',    t: 'tone-green',  go: 'properties', term: 'للإيجار' },
            { v: n.views,     l: 'إجمالي المشاهدات', i: 'fa-eye',          t: 'tone-amber' },
            { v: n.favs,      l: 'مرات الإضافة للمفضلة', i: 'fa-heart',    t: 'tone-red',    go: 'dash-favs' },
            { v: n.shares,    l: 'مرات المشاركة',   i: 'fa-share-nodes',   t: 'tone-blue',   go: 'dash-shares' },
            { v: state.users.length, l: 'مستخدمون مسجّلون', i: 'fa-users', t: 'tone-violet', go: 'users' },
            { v: state.inquiries.filter(function (q) { return inqStatus(q) === 'new'; }).length, l: 'استفسارات جديدة', i: 'fa-comments', t: 'tone-amber', go: 'inquiries' },
            { v: state.categories.length, l: 'تصنيفات', i: 'fa-tags',      t: 'tone-violet', go: 'properties' },
            { v: activeAmen + ' / ' + state.amenities.length, l: 'خدمات مفعّلة', i: 'fa-list-check', t: 'tone-green', go: 'amenities' }
        ];
        if (!state.isAdmin) stats = stats.filter(function (s) { return s.go !== 'users' && s.go !== 'amenities' && s.go !== 'inquiries'; });
        $('dash-stats').innerHTML = stats.map(function (s) {
            var attrs = (s.go ? ' data-go="' + s.go + '"' : '') + (s.status ? ' data-status="' + s.status + '"' : '') + (s.term ? ' data-term="' + esc(s.term) + '"' : '');
            return '<button type="button" class="stat-card' + (s.go ? ' clickable' : '') + '"' + attrs + '>' +
                '<div class="stat-icon ' + s.t + '"><i class="fas ' + s.i + '"></i></div>' +
                '<div class="stat-info"><div class="stat-value">' + s.v + '</div><div class="stat-label">' + s.l + '</div></div>' +
                (s.go ? '<i class="fas fa-chevron-left stat-arrow"></i>' : '') + '</button>';
        }).join('');

        // التنبيهات
        var alerts = [];
        if (n.noimg)    alerts.push({ k: 'noimg',    c: n.noimg,    t: 'عقار بلا صور — سيظهر بصورة بديلة للزائر', i: 'fa-image' });
        if (n.nocoords) alerts.push({ k: 'nocoords', c: n.nocoords, t: 'عقار بلا إحداثيات — لا يظهر على الخريطة', i: 'fa-map-location-dot' });
        if (n.noagent)  alerts.push({ k: 'noagent',  c: n.noagent,  t: 'عقار بلا رقم وكيل — زر واتساب لن يعمل', i: 'fa-phone-slash' });
        if (n.licexpired) alerts.push({ k: 'licexpired', c: n.licexpired, t: 'عقار انتهى ترخيص إعلانه — جدّده أو أوقف عرضه', i: 'fa-triangle-exclamation' });
        if (n.licsoon)    alerts.push({ k: '',          c: n.licsoon,    t: 'ترخيص إعلان ينتهي خلال 14 يوماً', i: 'fa-hourglass-half' });
        if (n.nolicense)  alerts.push({ k: 'nolicense', c: n.nolicense,  t: (n.nolicense === 1 ? 'عقار متاح' : n.nolicense === 2 ? 'عقاران متاحان' : n.nolicense <= 10 ? 'عقارات متاحة' : 'عقاراً متاحاً') + ' بلا رقم ترخيص إعلان — مطلوب نظاماً', i: 'fa-certificate' });
        if (state.isAdmin && state.settingsReady && state.settings.show_fal !== false && !(state.settings && state.settings.fal_license)) alerts.push({ k: '', c: 0, t: 'أضف رخصة فال للمنشأة من الإعدادات لتظهر على الإعلانات', i: 'fa-id-card', go: 'settings' });
        if (!state.categories.length) alerts.push({ k: '', c: 0, t: 'لا توجد تصنيفات؛ أضف تصنيفاً قبل إضافة العقارات', i: 'fa-tags', go: 'properties' });
        // تنبيهات تسويقية من سجل الأحداث (أهم اثنتين لكل عقار متاح)
        var mk = [];
        P.filter(function (p) { return p.status === 'available'; }).forEach(function (p) {
            var s = summarize(state.events.filter(function (e) { return e.property_id === p.id; }));
            marketingHints(p, s).filter(function (h) { return h.lvl === 'warn' || h.lvl === 'danger'; }).slice(0, 1).forEach(function (h) {
                mk.push({ p: p, h: h });
            });
        });
        $('dash-marketing').innerHTML = mk.length
            ? '<h2 class="subsection-title">تنبيهات تسويقية</h2>' + mk.slice(0, 6).map(function (m) {
                return '<button type="button" class="dash-alert mk ' + m.h.lvl + '" data-analytics="' + esc(m.p.id) + '"><i class="fas ' + m.h.i + '"></i><span><b>' + esc(m.p.title) + '</b><br>' + m.h.t + '</span><i class="fas fa-chart-line"></i></button>';
              }).join('')
            : '';

        $('dash-alerts').innerHTML = alerts.length
            ? '<h2 class="subsection-title">تنبيهات تحتاج انتباهك</h2>' + alerts.map(function (a) {
                return '<button type="button" class="dash-alert" data-go="' + (a.go || 'properties') + '"' + (a.k ? ' data-issue="' + a.k + '"' : '') + '>' +
                    '<i class="fas ' + a.i + '"></i><span>' + (a.c ? '<b>' + a.c + '</b> ' : '') + a.t + '</span><i class="fas fa-chevron-left"></i></button>';
              }).join('')
            : (P.length ? '<div class="dash-ok"><i class="fas fa-circle-check"></i> كل العقارات مكتملة البيانات: صور وإحداثيات ورقم وكيل.</div>' : '');

        // آخر العقارات
        var latest = P.slice(0, 5);
        $('dash-latest').innerHTML = latest.length ? latest.map(function (p) {
            return '<button type="button" class="dash-row" data-edit-prop="' + esc(p.id) + '">' +
                '<span class="dash-thumb">' + thumb(p) + '</span>' +
                '<span class="dash-txt"><b>' + esc(p.title) + '</b><small>' + esc(p.type || '—') + ' · ' + esc(p.category || '—') + ' · ' + timeAgo(p.created_at) + '</small></span>' +
                '<span class="dash-meta"><em>' + esc(formatPrice(p.price)) + '</em>' +
                (p.status !== 'available' ? '<i class="mini-status status-' + p.status + '">' + STATUS_LABELS[p.status] + '</i>' : '') + '</span></button>';
        }).join('') : '<div class="dash-empty">لا توجد عقارات بعد</div>';

        // الأكثر مشاهدة
        var top = P.slice().sort(function (a, b) { return (b.views || 0) - (a.views || 0); }).filter(function (p) { return p.views > 0; }).slice(0, 5);
        $('dash-top').innerHTML = top.length ? top.map(function (p, i) {
            return '<button type="button" class="dash-row" data-edit-prop="' + esc(p.id) + '">' +
                '<span class="dash-rank">' + (i + 1) + '</span><span class="dash-thumb">' + thumb(p) + '</span>' +
                '<span class="dash-txt"><b>' + esc(p.title) + '</b><small>' + esc(locLabel(p)) + '</small></span>' +
                '<span class="dash-meta"><em><i class="fas fa-eye"></i> ' + p.views + '</em></span></button>';
        }).join('') : '<div class="dash-empty">لا توجد مشاهدات بعد</div>';

        // الأكثر تفضيلاً / مشاركة
        var rankList = function (key, icon, emptyText) {
            var list = P.slice().filter(function (p) { return (Number(p[key]) || 0) > 0; }).sort(function (a, b) { return (b[key] || 0) - (a[key] || 0); }).slice(0, 5);
            return list.length ? list.map(function (p, i) {
                return '<button type="button" class="dash-row" data-edit-prop="' + esc(p.id) + '">' +
                    '<span class="dash-rank">' + (i + 1) + '</span><span class="dash-thumb">' + thumb(p) + '</span>' +
                    '<span class="dash-txt"><b>' + esc(p.title) + '</b><small>' + esc(p.type || '') + ' · ' + esc(p.category || '') + '</small></span>' +
                    '<span class="dash-meta"><em><i class="fas ' + icon + '"></i> ' + p[key] + '</em></span></button>';
            }).join('') : '<div class="dash-empty">' + emptyText + '</div>';
        };
        $('dash-favs').innerHTML = rankList('favorites_count', 'fa-heart', 'لم يُضف أي عقار للمفضلة بعد');
        $('dash-shares').innerHTML = rankList('shares_count', 'fa-share-nodes', 'لم يُشارك أي عقار بعد');

        // آخر الاستفسارات
        var inq = state.inquiries.filter(function (q) { return inqStatus(q) === 'new'; }).slice(0, 5);
        $('dash-inq').innerHTML = inq.length ? inq.map(function (q) {
            var ph = String(q.phone || '').replace(/[^\d]/g, '');
            var wa = ph ? (ph.indexOf('0') === 0 ? '966' + ph.slice(1) : ph) : '';
            return '<div class="dash-row static">' +
                '<span class="dash-thumb tone"><i class="fas fa-user"></i></span>' +
                '<span class="dash-txt"><b>' + esc(q.name) + ' <small dir="ltr">' + esc(q.phone) + '</small></b><small>' + esc(q.property_title || '') + (q.message ? ' · ' + esc(q.message) : '') + '</small></span>' +
                '<span class="dash-meta"><em>' + timeAgo(q.created_at) + '</em>' + (wa ? '<a class="wa-link" href="https://wa.me/' + wa + '" target="_blank" rel="noopener" aria-label="واتساب"><i class="fab fa-whatsapp"></i></a>' : '') + '</span></div>';
        }).join('') : '<div class="dash-empty">لا توجد استفسارات جديدة. استفسارات صفحة «تواصل معنا» تصل هنا.</div>';

        // التوزيع حسب التصنيف
        var counts = {};
        P.forEach(function (p) { var k = p.type || 'غير مصنف'; counts[k] = (counts[k] || 0) + 1; });
        var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
        var max = keys.length ? counts[keys[0]] : 1;
        $('dash-cats').innerHTML = keys.length ? keys.map(function (k) {
            var pct = P.length ? Math.round(counts[k] / P.length * 100) : 0;
            return '<button type="button" class="dash-bar" data-go="properties" data-cat="' + esc(k) + '">' +
                '<span class="dash-bar-head"><b>' + esc(k) + '</b><small>' + propsLabel(counts[k]) + ' · ' + pct + '%</small></span>' +
                '<span class="dash-bar-track"><i style="width:' + Math.round(counts[k] / max * 100) + '%"></i></span></button>';
        }).join('') : '<div class="dash-empty">لا توجد بيانات بعد</div>';
    }

    // الانتقال من الرئيسية إلى قسم مع فلتر
    function goFromDash(el) {
        var go = el.dataset.go;
        if (go === 'dash-inq' || go === 'dash-favs' || go === 'dash-shares') { $(go).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
        if (go === 'amenities' || go === 'users' || go === 'settings' || go === 'inquiries') { showSection(go); return; }
        state.statusFilter = el.dataset.status || 'all';
        state.issueFilter = el.dataset.issue || '';
        state.activeCat = el.dataset.cat || 'all';
        state.term = el.dataset.term || '';
        $('properties-search').value = state.term;
        renderChips();
        renderActiveFilter();
        renderProperties();
        showSection('properties');
    }

    function renderActiveFilter() {
        var box = $('active-filter'), parts = [];
        var SL = { available: 'متاحة', sold: 'تم البيع', rented: 'تم التأجير' };
        var IL = { noimg: 'بلا صور', nocoords: 'بلا إحداثيات', noagent: 'بلا رقم وكيل', nolicense: 'بلا ترخيص إعلان', licexpired: 'ترخيص منتهٍ' };
        if (state.statusFilter !== 'all') parts.push('الحالة: ' + SL[state.statusFilter]);
        if (state.issueFilter) parts.push('النقص: ' + IL[state.issueFilter]);
        box.hidden = !parts.length;
        $('active-filter-text').textContent = parts.join(' · ');
    }

    /* ============================================================
       العرض
       ============================================================ */
    function renderStats() { renderDashboard(); }

    function renderChips() {
        var box = $('category-chips');
        var html = '<button type="button" class="category-chip' + (state.activeCat === 'all' ? ' active' : '') + '" data-cat="all"><i class="fas fa-layer-group"></i> الكل</button>';
        // الموظف يرى التصنيفات المسموحة له فقط
        state.categories.filter(function (c) { return state.isAdmin || canType(c.name); }).forEach(function (c) {
            var icon = c.icon && /^fa-[\w-]+$/.test(c.icon) ? c.icon : 'fa-tag';
            html += '<button type="button" class="category-chip' + (state.activeCat === c.name ? ' active' : '') + '" data-cat="' + esc(c.name) + '"><i class="fas ' + icon + '"></i> ' + esc(c.name) + '</button>';
        });
        box.innerHTML = html;
    }

    // التصنيف كأزرار اختيار (بدل القائمة المنسدلة) مع حقل مخفي يحمل القيمة
    function fillTypeSelect(selected) {
        var hidden = $('property-type');
        var cur = selected !== undefined ? selected : hidden.value;
        // الموظف يرى التصنيفات المسموحة له فقط (بيوت / أراضي)
        var list = state.categories.filter(function (c) { return canType(c.name); });
        if (cur && !list.some(function (c) { return c.name === cur; })) list.push({ name: cur, icon: 'fa-tag' });
        $('type-choices').innerHTML = list.length ? list.map(function (c) {
            var icon = c.icon && /^fa-[\w-]+$/.test(c.icon) ? c.icon : 'fa-tag';
            return '<button type="button" class="choice' + (c.name === cur ? ' active' : '') + '" data-val="' + esc(c.name) + '"><i class="fas ' + icon + '"></i><span>' + esc(c.name) + '</span></button>';
        }).join('') : '<div class="amen-none">لا توجد تصنيفات؛ أضف تصنيفاً من زر + في قسم العقارات</div>';
        hidden.value = cur || '';
    }

    function setSeg(id, val) {
        $(id).querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.val === val); });
    }
    // مزامنة الأزرار مع قيم الحقول المخفية (بعد التعبئة في التعديل)
    function syncChoices() {
        fillTypeSelect($('property-type').value);
        setSeg('category-seg', $('property-category').value);
        setSeg('status-seg', $('property-status').value || 'available');
        updatePricePreview();
        updatePickCoords();
    }

    /* ---------- رمز العقار المقترح ---------- */
    var CODE_PREFIX = [['فيلا', 'V'], ['شقة', 'A'], ['أرض', 'L'], ['ارض', 'L'], ['عمارة', 'B'], ['محل', 'S'], ['تجاري', 'S'], ['مكتب', 'O'], ['استراحة', 'R'], ['مزرعة', 'F'], ['شاليه', 'C'], ['دور', 'D'], ['مستودع', 'W']];
    function suggestCode(type) {
        var prefix = 'P';
        for (var i = 0; i < CODE_PREFIX.length; i++) if (String(type).indexOf(CODE_PREFIX[i][0]) !== -1) { prefix = CODE_PREFIX[i][1]; break; }
        var max = 100;
        state.properties.forEach(function (p) {
            var m = /^([A-Z])(\d+)$/i.exec(String(p.code || '').trim());
            if (m && m[1].toUpperCase() === prefix) max = Math.max(max, parseInt(m[2], 10));
        });
        return prefix + (max + 1);
    }

    function updatePricePreview() {
        var v = $('property-price').value.trim().replace(/[,\s]/g, '');
        var el = $('price-preview');
        el.textContent = /^\d+$/.test(v) ? Number(v).toLocaleString('en-US') + ' ر.س' : (v ? 'سيُعرض كما كُتب: ' + $('property-price').value.trim() : '');
    }

    /* ---------- خريطة اختيار الموقع ---------- */
    var pickMap = null, pickMarker = null;
    function ensurePickMap() {
        if (pickMap || typeof L === 'undefined') { if (pickMap) setTimeout(function () { pickMap.invalidateSize(); }, 50); return; }
        var c0 = cityByName($('property-city').value);
        pickMap = L.map('pick-map', { zoomControl: true, attributionControl: false }).setView(c0 && c0.lat ? [+c0.lat, +c0.lng] : defaultCenter(), 12);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(pickMap);
        pickMap.on('click', function (e) { setPick(e.latlng.lat, e.latlng.lng, true); });
        setTimeout(function () { pickMap.invalidateSize(); applyPickFromInputs(); }, 80);
    }
    function setPick(lat, lng, keepZoom) {
        $('property-lat').value = Number(lat).toFixed(6);
        $('property-lng').value = Number(lng).toFixed(6);
        if (pickMap) {
            if (!pickMarker) pickMarker = L.marker([lat, lng], { draggable: true }).addTo(pickMap).on('dragend', function (e) { var ll = e.target.getLatLng(); setPick(ll.lat, ll.lng, true); });
            else pickMarker.setLatLng([lat, lng]);
            if (!keepZoom) pickMap.setView([lat, lng], Math.max(pickMap.getZoom(), 14));
        }
        updatePickCoords();
    }
    function clearPick() {
        $('property-lat').value = ''; $('property-lng').value = '';
        if (pickMarker && pickMap) { pickMap.removeLayer(pickMarker); pickMarker = null; }
        updatePickCoords();
    }
    function applyPickFromInputs() {
        var lat = parseFloat($('property-lat').value), lng = parseFloat($('property-lng').value);
        if (!isNaN(lat) && !isNaN(lng) && lat && lng) setPick(lat, lng, false);
        else if (pickMap) {
            if (pickMarker) { pickMap.removeLayer(pickMarker); pickMarker = null; }
            var c = cityByName($('property-city').value);
            pickMap.setView(c && c.lat ? [+c.lat, +c.lng] : defaultCenter(), 12);
        }
    }
    function updatePickCoords() {
        var lat = $('property-lat').value, lng = $('property-lng').value;
        var ok = lat && lng;
        $('pick-coords').innerHTML = ok ? '<i class="fas fa-map-pin"></i> ' + (+lat).toFixed(4) + ', ' + (+lng).toFixed(4) : '<i class="fas fa-map-pin"></i> لم يُحدد بعد';
        $('pick-coords').classList.toggle('ok', !!ok);
        $('pick-clear').hidden = !ok;
        updateLocHint();
    }
    /* ---------- استخراج الإحداثيات من رابط قوقل ماب ---------- */
    function parseMapsLink(url) {
        var s = String(url || '').trim();
        if (!s) return null;
        try { s = decodeURIComponent(s); } catch (e) {}
        var m, lat, lng;
        var pats = [
            /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,                 // .../@24.71,46.67,15z
            /[?&](?:q|query|ll|center|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, // ?q=24.71,46.67
            /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,              // ...!3d24.71!4d46.67
            /[?&](?:lat|latitude)=(-?\d{1,2}\.\d+).*?[?&](?:lng|lon|longitude)=(-?\d{1,3}\.\d+)/,
            /(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/            // إحداثيات خام "24.7136, 46.6753"
        ];
        for (var i = 0; i < pats.length; i++) {
            m = pats[i].exec(s);
            if (m) { lat = parseFloat(m[1]); lng = parseFloat(m[2]); break; }
        }
        if (lat === undefined || isNaN(lat) || isNaN(lng)) return null;
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
        return { lat: lat, lng: lng };
    }

    function applyMapsLink() {
        var inp = $('maps-link'), hint = $('maps-link-hint');
        var v = inp.value.trim();
        hint.className = 'field-hint';
        if (!v) { hint.textContent = ''; return; }
        var isUrl = /^https?:\/\/\S+$/i.test(v);
        var c = parseMapsLink(v);
        inp.classList.toggle('invalid', !isUrl && !c);
        if (c) {
            setPick(c.lat, c.lng, false);
            hint.textContent = (isUrl ? 'سيُحفظ الرابط ويُفتح للزائر في قوقل ماب، و' : '') + 'تم تحديد الموقع على الخريطة: ' + c.lat.toFixed(5) + ', ' + c.lng.toFixed(5);
            hint.classList.add('ok');
            return;
        }
        if (isUrl) {
            // رابط مختصر بلا إحداثيات: نفكّه عبر دالة الخادم resolve-maps-link
            resolveShortLink(v, inp, hint);
            return;
        }
        hint.textContent = 'هذا ليس رابطاً. الصق رابط قوقل ماب من زر «مشاركة»، أو الإحداثيات مباشرة مثل 26.3260, 43.9750';
        hint.classList.add('err');
    }

    var resolveSeq = 0;
    async function resolveShortLink(url, inp, hint) {
        var seq = ++resolveSeq;
        hint.textContent = 'جارٍ فك الرابط واستخراج الإحداثيات...';
        hint.className = 'field-hint';
        try {
            var res = await window.db.functions.invoke('resolve-maps-link', { body: { url: url } });
            if (seq !== resolveSeq) return; // المستخدم لصق رابطاً آخر أثناء الانتظار
            var d = res.data || {};
            if (res.error) throw res.error;
            if (d.ok && typeof d.lat === 'number' && typeof d.lng === 'number') {
                setPick(d.lat, d.lng, false);
                hint.textContent = 'تم فك الرابط وتحديد الموقع على الخريطة: ' + d.lat.toFixed(5) + ', ' + d.lng.toFixed(5) + '. سيُحفظ الرابط ويُفتح للزائر في قوقل ماب.';
                hint.className = 'field-hint ok';
                return;
            }
            throw new Error(d.error === 'host_not_allowed' ? 'هذا ليس رابط قوقل ماب' : 'لم أجد إحداثيات في وجهة الرابط');
        } catch (err) {
            if (seq !== resolveSeq) return;
            console.error(err);
            hint.textContent = 'سيُحفظ الرابط ويُفتح للزائر في قوقل ماب، لكن تعذّر استخراج الإحداثيات (' + errText(err) + '). حدد الموقع على الخريطة أدناه أو اضغط «موقعي».';
            hint.className = 'field-hint';
        }
    }

    function locatePick() {
        if (!navigator.geolocation) { showAlert('المتصفح لا يدعم تحديد الموقع', 'warning'); return; }
        var b = $('pick-locate'); b.disabled = true;
        navigator.geolocation.getCurrentPosition(function (pos) {
            b.disabled = false; setPick(pos.coords.latitude, pos.coords.longitude, false);
        }, function () { b.disabled = false; showAlert('تعذر تحديد موقعك، اسمح للمتصفح بالوصول للموقع', 'warning'); }, { enableHighAccuracy: true, timeout: 10000 });
    }

    /* ---------- خطوات المعالج ---------- */
    var WIZ_TOTAL = 4;
    function showStep(n) {
        state.step = Math.min(WIZ_TOTAL, Math.max(1, n));
        document.querySelectorAll('.wiz-pane').forEach(function (p) { p.classList.toggle('active', +p.dataset.pane === state.step); });
        document.querySelectorAll('.wiz-step').forEach(function (s) {
            var k = +s.dataset.step;
            s.classList.toggle('active', k === state.step);
            s.classList.toggle('done', k < state.step);
        });
        $('wiz-bar').style.width = (state.step / WIZ_TOTAL * 100) + '%';
        $('wiz-prev').hidden = state.step === 1;
        $('wiz-next').hidden = state.step === WIZ_TOTAL;
        $('save-property').hidden = state.step !== WIZ_TOTAL;
        $('property-modal-body').scrollTop = 0;
        if (state.step === 2) ensurePickMap();
        if (state.step === WIZ_TOTAL) renderSummary();
    }

    function markInvalid(id, bad) {
        var el = $(id); if (!el) return;
        var target = el.type === 'hidden' ? (id === 'property-type' ? $('type-choices') : id === 'property-category' ? $('category-seg') : el) : el;
        target.classList.toggle('invalid', !!bad);
    }

    // تحقق لكل خطوة برسالة واضحة وتظليل الحقل الناقص
    function validateStep(n) {
        var errs = [];
        if (n === 1) {
            var t = $('property-title').value.trim(), ty = $('property-type').value, ca = $('property-category').value;
            markInvalid('property-title', !t); if (!t) errs.push('اكتب اسم العقار');
            markInvalid('property-type', !ty); if (!ty) errs.push('اختر التصنيف');
            if (ty && !canType(ty)) { markInvalid('property-type', true); errs.push('صلاحيتك لا تشمل تصنيف «' + ty + '». ' + (isLandType(ty) ? 'إضافة الأراضي' : 'إضافة البيوت') + ' تحتاج تفعيلاً من المدير'); }
            markInvalid('property-category', !ca); if (!ca) errs.push('اختر نوع العملية: للبيع أو للإيجار');
            if (!$('property-code').value.trim() && ty) $('property-code').value = suggestCode(ty);
        } else if (n === 2) {
            var pr = $('property-price').value.trim(), ar = $('property-area').value, ci = $('property-city').value, di = cleanDist($('property-district').value), ph = $('property-agent-phone').value.replace(/[^\d]/g, '');
            var prD = pr.replace(/[,\s٬]/g, '');
            markInvalid('property-price', !pr); if (!pr) errs.push('اكتب السعر');
            if (pr && /^\d+$/.test(prD) && +prD < 1000) { markInvalid('property-price', true); errs.push('السعر يبدو ناقصاً — اكتبه كاملاً بالريال مثل 850000'); }
            markInvalid('property-area', !ar || +ar <= 0); if (!ar || +ar <= 0) errs.push('اكتب المساحة بالمتر المربع');
            markInvalid('property-city', !ci); if (!ci) errs.push('اختر المدينة');
            markInvalid('property-district', !di); if (!di) errs.push('اكتب اسم الحي');
            markInvalid('property-agent-phone', ph.length < 9); if (ph.length < 9) errs.push('اكتب جوال الوكيل بصيغة دولية مثل 9665xxxxxxxx');
        }
        if (errs.length) showAlert(errs[0], 'warning');
        return !errs.length;
    }
    function validateAll() {
        for (var i = 1; i <= WIZ_TOTAL; i++) if (!validateStep(i)) { showStep(i); return false; }
        return true;
    }
    function gotoStep(n) {
        if (n > state.step) { for (var i = state.step; i < n; i++) if (!validateStep(i)) { showStep(i); return; } }
        showStep(n);
    }

    function renderSummary() {
        var lat = $('property-lat').value, lng = $('property-lng').value;
        var rows = [
            ['العقار', $('property-title').value.trim() + ' · ' + $('property-code').value.trim()],
            ['التصنيف / العملية', $('property-type').value + ' · ' + $('property-category').value + ' · ' + (STATUS_LABELS[$('property-status').value] || '')],
            ['السعر / المساحة', formatPrice($('property-price').value.trim()) + ' · ' + ($('property-area').value || '—') + ' م²'],
            ['الموقع', esc(composeLocation()) + (lat && lng ? ' · محدد على الخريطة' : ' · <em>بلا إحداثيات (لن يظهر على الخريطة)</em>') + ($('maps-link').value.trim() ? ' · رابط قوقل ماب محفوظ' : '')],
            ['الوكيل', ($('property-agent-name').value.trim() || '—') + ' · ' + ($('property-agent-phone').value.trim() || '<em>بلا رقم</em>')],
            ['الموظف المسؤول', $('property-agent').value ? esc(agentName($('property-agent').value)) : 'بدون (المدير فقط)'],
            ['الترخيص', (function () {
                var no = $('property-ad-license').value.trim(), ex = $('property-ad-expiry').value, fal = $('property-fal').value.trim() || (state.settings && state.settings.fal_license) || '';
                var dl = licenseDaysLeft(ex);
                return (no ? 'ترخيص إعلان ' + esc(no) : '<em>بلا رقم ترخيص إعلان — مطلوب قبل النشر</em>') +
                    (ex ? ' · ' + (dl < 0 ? '<em>منتهٍ</em>' : 'ينتهي ' + esc(ex)) : '') +
                    ' · ' + (state.settings && state.settings.show_fal === false ? 'رخصة فال مخفية (من الإعدادات)' : fal ? 'فال ' + esc(fal) : '<em>بلا رخصة فال</em>');
            })()],
            ['الوسائط', state.images.length + ' صورة · ' + state.videos.length + ' فيديو' + (!state.images.length ? ' · <em>بلا صور</em>' : '')],
            ['الخدمات', state.features.length + ' خدمة']
        ];
        $('wiz-summary').innerHTML = '<h4><i class="fas fa-clipboard-check"></i> ملخص قبل الحفظ</h4>' +
            rows.map(function (r) { return '<div class="sum-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
    }

    function filteredProperties() {
        var term = state.term.trim().toLowerCase();
        var hidden = state.pendingDelete;
        return state.properties.filter(function (p) {
            if (hidden[p.id]) return false;
            if (state.activeCat !== 'all' && p.type !== state.activeCat) return false;
            if (state.statusFilter !== 'all' && (p.status || 'available') !== state.statusFilter) return false;
            if (state.issueFilter && !propIssues(p)[state.issueFilter]) return false;
            if (!term) return true;
            return [p.title, p.code, p.location, p.city, p.district, p.type, p.category].some(function (f) {
                return String(f || '').toLowerCase().indexOf(term) !== -1;
            });
        });
    }

    function renderProperties() {
        var grid = $('properties-grid');
        var list = filteredProperties();

        if (!list.length) {
            var none = !state.properties.length;
            grid.innerHTML =
                '<div class="empty-state">' +
                '<i class="fas ' + (none ? 'fa-building' : 'fa-magnifying-glass') + '"></i>' +
                '<h3>' + (none ? 'لا توجد عقارات بعد' : 'لا توجد نتائج') + '</h3>' +
                '<p>' + (none ? 'اضغط «عقار جديد» لإضافة أول عقار.' : 'جرّب تغيير البحث أو التصنيف.') + '</p>' +
                '</div>';
            return;
        }

        grid.innerHTML = list.map(function (p) {
            var img = (p.images && p.images[0]) || '';
            var closed = p.status === 'sold' || p.status === 'rented';
            var deal = p.category === 'للإيجار' ? 'for-rent' : 'for-sale';
            return '' +
                '<div class="property-card' + (closed ? ' is-closed' : '') + '">' +
                    '<div class="property-image">' +
                        (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">' : '') +
                        '<span class="property-code">' + esc(p.code || '—') + '</span>' +
                        (closed
                            ? '<span class="property-status-mini status-' + p.status + '">' + esc(STATUS_LABELS[p.status]) + '</span>'
                            : (p.type ? '<span class="property-badge">' + esc(p.type) + '</span>' : '')) +
                    '</div>' +
                    '<div class="property-content">' +
                        '<div class="property-header">' +
                            '<h3 class="property-title">' + esc(p.title) + '</h3>' +
                            '<span class="property-price">' + esc(formatPrice(p.price)) + '</span>' +
                        '</div>' +
                        '<div class="property-location"><i class="fas fa-location-dot"></i><span>' + esc(p.location || '—') + '</span></div>' +
                        (p.agent_id ? '<div class="property-agent"><i class="fas fa-user-tie"></i><span>' + esc(agentName(p.agent_id)) + '</span></div>' : '') +
                        '<div class="property-footer">' +
                            '<span class="status-badge ' + deal + '">' + esc(p.category || '—') + '</span>' +
                            '<div class="property-actions">' +
                                '<button type="button" class="property-action-btn stats" data-id="' + esc(p.id) + '" title="تحليل التسويق" aria-label="تحليل"><i class="fas fa-chart-line"></i></button>' +
                                '<button type="button" class="property-action-btn edit" data-id="' + esc(p.id) + '" title="تعديل" aria-label="تعديل"><i class="fas fa-pen"></i></button>' +
                                (state.isAdmin ? '<button type="button" class="property-action-btn delete" data-id="' + esc(p.id) + '" title="حذف" aria-label="حذف"><i class="fas fa-trash"></i></button>' : '') +
                            '</div>' +
                        '</div>' +
                    '</div>' +
                '</div>';
        }).join('');
    }

    /* ---------- الصور والفيديوهات والمرافق داخل النافذة ---------- */
    function renderImages() {
        $('images-count-badge').textContent = '(' + state.images.length + ')';
        $('images-grid').innerHTML = state.images.map(function (url, i) {
            return '<div class="media-item">' +
                '<img src="' + esc(url) + '" alt="" loading="lazy">' +
                (i === 0 ? '<span class="media-type-badge">رئيسية</span>' : '') +
                '<button type="button" class="media-delete" data-kind="image" data-i="' + i + '" aria-label="حذف"><i class="fas fa-times"></i></button>' +
                '</div>';
        }).join('');
    }

    function renderVideos() {
        $('videos-count-badge').textContent = '(' + state.videos.length + ')';
        $('videos-grid').innerHTML = state.videos.map(function (url, i) {
            var yt = youtubeId(url);
            var thumb = yt
                ? '<img src="https://img.youtube.com/vi/' + yt + '/mqdefault.jpg" alt="" loading="lazy">'
                : '<video src="' + esc(url) + '" preload="metadata" muted playsinline></video>';
            return '<div class="media-item">' + thumb +
                '<span class="media-type-badge">' + (yt ? 'YouTube' : 'MP4') + '</span>' +
                '<div class="media-play-overlay"><i class="fas fa-play"></i></div>' +
                '<button type="button" class="media-delete" data-kind="video" data-i="' + i + '" aria-label="حذف"><i class="fas fa-times"></i></button>' +
                '</div>';
        }).join('');
    }

    function safeIcon(name) { return /^[a-z0-9-]+$/.test(String(name || '')) ? name : 'check-circle'; }

    // شبكة الخدمات داخل نموذج العقار: من الجدول (المفعّلة فقط) + المخصصة لهذا العقار
    function renderAmenities() {
        var term = state.amenFilter.trim().toLowerCase();
        var known = {};
        state.amenities.forEach(function (a) { known[a.key] = a; });

        var html = '';
        state.amenities.forEach(function (a) {
            var on = state.features.indexOf(a.key) !== -1;
            if (!a.is_active && !on) return;                       // المعطّلة تظهر فقط إن كانت محددة مسبقاً
            if (term && a.label.toLowerCase().indexOf(term) === -1) return;
            html += '<div class="amenity-item' + (on ? ' active' : '') + (a.is_active ? '' : ' disabled') + '" role="button" tabindex="0" data-key="' + esc(a.key) + '"' +
                (a.is_active ? '' : ' title="خدمة معطّلة"') + '>' +
                '<i class="ph ph-' + safeIcon(a.icon) + '"></i><span>' + esc(a.label) + '</span></div>';
        });

        state.features.forEach(function (f) {
            if (known[f]) return;
            var isCustom = String(f).indexOf('custom:') === 0;
            var label = isCustom ? String(f).replace(/^custom:/, '') : String(f);
            if (term && label.toLowerCase().indexOf(term) === -1) return;
            html += '<div class="amenity-item custom active" role="button" tabindex="0" data-key="' + esc(f) + '" title="اضغط للإزالة">' +
                '<i class="ph ' + (isCustom ? 'ph-star' : 'ph-warning') + '"></i><span>' + esc(label) + (isCustom ? '' : ' (محذوفة)') + '</span></div>';
        });

        if (!html) html = '<div class="amen-none">' + (term ? 'لا توجد خدمة بهذا الاسم' : 'لا توجد خدمات؛ أضفها من قسم «الخدمات»') + '</div>';
        $('amenities-grid').innerHTML = html;
        $('amenities-count-badge').textContent = '(' + state.features.length + ')';
        if (state.step === 4 && $('wiz-summary') && $('wiz-summary').innerHTML) renderSummary();
    }

    /* ============================================================
       إدارة الخدمات (قسم الخدمات)
       ============================================================ */
    function renderAmenList() {
        var box = $('amen-list');
        var list = state.amenities;
        var active = list.filter(function (a) { return a.is_active; }).length;
        $('amen-stats').innerHTML =
            '<span><b>' + list.length + '</b> خدمة</span><span><b>' + active + '</b> مفعّلة</span><span><b>' + (list.length - active) + '</b> معطّلة</span>' +
            (list.length && list[0]._fallback ? '<span class="warn"><i class="fas fa-triangle-exclamation"></i> قائمة افتراضية: الجدول غير متاح</span>' : '');

        if (!list.length) {
            box.innerHTML = '<div class="empty-state"><i class="fas fa-list-check"></i><h3>لا توجد خدمات بعد</h3><p>اضغط «خدمة جديدة» لإضافة أول خدمة.</p></div>';
            return;
        }
        // عدد العقارات التي تستخدم كل خدمة
        var usage = {};
        state.properties.forEach(function (p) { (p.features || []).forEach(function (f) { usage[f] = (usage[f] || 0) + 1; }); });

        box.innerHTML = list.map(function (a, i) {
            return '<div class="amen-row' + (a.is_active ? '' : ' off') + '" draggable="true" data-key="' + esc(a.key) + '" data-i="' + i + '">' +
                '<span class="amen-grip" title="اسحب لإعادة الترتيب"><i class="fas fa-grip-vertical"></i></span>' +
                '<span class="amen-ico"><i class="ph ph-' + safeIcon(a.icon) + '"></i></span>' +
                '<span class="amen-txt"><b>' + esc(a.label) + '</b><small>' + (usage[a.key] ? 'مستخدمة في ' + usage[a.key] + ' عقار' : 'غير مستخدمة بعد') + (a.is_active ? '' : ' · معطّلة') + '</small></span>' +
                '<label class="switch" title="' + (a.is_active ? 'تعطيل' : 'تفعيل') + '"><input type="checkbox" data-toggle="' + esc(a.key) + '"' + (a.is_active ? ' checked' : '') + '><span></span></label>' +
                '<button type="button" class="property-action-btn edit" data-edit="' + esc(a.key) + '" aria-label="تعديل"><i class="fas fa-pen"></i></button>' +
                '<button type="button" class="property-action-btn delete" data-del="' + esc(a.key) + '" aria-label="حذف"><i class="fas fa-trash"></i></button>' +
                '</div>';
        }).join('');
    }

    function renderIconPicker() {
        $('icon-picker').innerHTML = ICON_CHOICES.map(function (ic) {
            return '<button type="button" class="icon-pick' + (ic === state.pickedIcon ? ' active' : '') + '" data-icon="' + ic + '" aria-label="' + ic + '"><i class="ph ph-' + ic + '"></i></button>';
        }).join('');
        updateAmenPreview();
    }

    function updateAmenPreview() {
        var pv = $('amen-preview');
        pv.innerHTML = '<i class="ph ph-' + safeIcon(state.pickedIcon) + '"></i><span>' + (esc($('amenity-label').value.trim()) || 'معاينة الخدمة') + '</span>';
    }

    function openAmenityModal(key) {
        var a = key ? state.amenities.filter(function (x) { return x.key === key; })[0] : null;
        state.editingAmenity = a ? a.key : null;
        $('amenity-key').value = a ? a.key : '';
        $('amenity-label').value = a ? a.label : '';
        state.pickedIcon = a ? safeIcon(a.icon) : 'check-circle';
        if (state.pickedIcon !== 'check-circle' && ICON_CHOICES.indexOf(state.pickedIcon) === -1) ICON_CHOICES.unshift(state.pickedIcon);
        $('amenity-modal-title').textContent = a ? 'تعديل الخدمة' : 'خدمة جديدة';
        renderIconPicker();
        openModal('amenity-modal');
        setTimeout(function () { $('amenity-label').focus(); }, 60);
    }

    function newAmenityKey(label) {
        // مفتاح ثابت لاتيني لا يتغير حتى لو عُدّل الاسم لاحقاً
        return 'a_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    }

    async function saveAmenity() {
        var label = $('amenity-label').value.trim();
        if (!label) { showAlert('اكتب اسم الخدمة', 'warning'); return; }
        var dup = state.amenities.some(function (a) { return a.label === label && a.key !== state.editingAmenity; });
        if (dup) { showAlert('توجد خدمة بهذا الاسم مسبقاً', 'warning'); return; }

        var btn = $('save-amenity');
        btn.disabled = true;
        try {
            var res;
            if (state.editingAmenity) {
                res = await window.db.from('amenities').update({ label: label, icon: state.pickedIcon }).eq('key', state.editingAmenity).select();
            } else {
                var nextOrder = state.amenities.reduce(function (m, a) { return Math.max(m, Number(a.sort_order) || 0); }, 0) + 1;
                res = await window.db.from('amenities').insert([{ key: newAmenityKey(label), label: label, icon: state.pickedIcon, sort_order: nextOrder, is_active: true }]).select();
            }
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error('لم يتم الحفظ — تحقق من صلاحيات (RLS) جدول amenities');
            showAlert(state.editingAmenity ? 'تم تحديث الخدمة' : 'تمت إضافة الخدمة', 'success');
            closeModal('amenity-modal');
            await loadAmenities();
        } catch (err) {
            console.error(err);
            showAlert('تعذّر الحفظ: ' + errText(err), 'error');
        } finally {
            btn.disabled = false;
        }
    }

    async function toggleAmenityActive(key, on) {
        var res = await window.db.from('amenities').update({ is_active: !!on }).eq('key', key).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر التغيير: ' + errText(res.error), 'error'); renderAmenList(); return; }
        var a = state.amenities.filter(function (x) { return x.key === key; })[0];
        if (a) a.is_active = !!on;
        renderAmenList();
        renderAmenities();
        showAlert(on ? 'تم تفعيل الخدمة' : 'تم تعطيل الخدمة، لن تظهر للزوار', 'success');
    }

    async function deleteAmenity(key) {
        var a = state.amenities.filter(function (x) { return x.key === key; })[0];
        if (!a) return;
        var used = state.properties.filter(function (p) { return (p.features || []).indexOf(key) !== -1; }).length;
        var msg = used ? 'هذه الخدمة مستخدمة في ' + propsLabel(used) + ' وستختفي منها. إن أردت إخفاءها فقط فاستخدم زر التعطيل.' : 'لا يمكن التراجع عن الحذف.';
        if (!(await askConfirm({ title: 'حذف «' + a.label + '» نهائياً؟', msg: msg, ok: 'حذف', danger: true }))) return;
        try {
            var res = await window.db.from('amenities').delete().eq('key', key).select();
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error('لم يتم الحذف — تحقق من الصلاحيات');
            showAlert('تم حذف الخدمة', 'success');
            await loadAmenities();
        } catch (err) {
            console.error(err);
            showAlert('تعذّر الحذف: ' + errText(err), 'error');
        }
    }

    // إعادة الترتيب بالسحب والإفلات ثم حفظ sort_order دفعة واحدة
    var dragKey = null;
    function bindAmenDrag() {
        var box = $('amen-list');
        box.addEventListener('dragstart', function (e) {
            var row = e.target.closest('.amen-row'); if (!row) return;
            dragKey = row.dataset.key; row.classList.add('dragging');
            try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); } catch (x) {}
        });
        box.addEventListener('dragend', function () { dragKey = null; box.querySelectorAll('.amen-row').forEach(function (r) { r.classList.remove('dragging', 'over'); }); });
        box.addEventListener('dragover', function (e) {
            var row = e.target.closest('.amen-row'); if (!row || !dragKey || row.dataset.key === dragKey) return;
            e.preventDefault();
            box.querySelectorAll('.amen-row.over').forEach(function (r) { r.classList.remove('over'); });
            row.classList.add('over');
        });
        box.addEventListener('drop', async function (e) {
            var row = e.target.closest('.amen-row'); if (!row || !dragKey) return;
            e.preventDefault();
            var from = state.amenities.findIndex(function (a) { return a.key === dragKey; });
            var to = state.amenities.findIndex(function (a) { return a.key === row.dataset.key; });
            if (from < 0 || to < 0 || from === to) return;
            var moved = state.amenities.splice(from, 1)[0];
            state.amenities.splice(to, 0, moved);
            state.amenities.forEach(function (a, i) { a.sort_order = i + 1; });
            renderAmenList(); renderAmenities();
            try {
                var updates = state.amenities.map(function (a) { return window.db.from('amenities').update({ sort_order: a.sort_order }).eq('key', a.key); });
                var results = await Promise.all(updates);
                var bad = results.filter(function (r) { return r.error; })[0];
                if (bad) throw bad.error;
                showAlert('تم حفظ الترتيب', 'success');
            } catch (err) { console.error(err); showAlert('تعذّر حفظ الترتيب: ' + errText(err), 'error'); }
        });
    }

    /* ============================================================
       نافذة العقار
       ============================================================ */
    function resetPropertyForm() {
        $('property-form').reset();
        state.amenFilter = '';
        $('property-type').value = ''; $('property-category').value = ''; $('property-lat').value = ''; $('property-lng').value = '';
        $('maps-link').value = ''; $('maps-link-hint').textContent = ''; $('maps-link-hint').className = 'field-hint';
        $('property-ad-license').value = ''; $('property-ad-expiry').value = ''; $('property-fal').value = '';
        $('property-city').value = ''; $('property-district').value = ''; $('property-location').value = '';
        document.querySelectorAll('#property-form .invalid').forEach(function (el) { el.classList.remove('invalid'); });
        if (pickMarker && pickMap) { pickMap.removeLayer(pickMarker); pickMarker = null; }
        $('property-id').value = '';
        $('new-image-url').value = '';
        $('new-video-url').value = '';
        $('new-amenity-input').value = '';
        state.images = [];
        state.videos = [];
        state.features = [];
        renderImages();
        renderVideos();
        renderAmenities();
    }

    function openAddProperty() {
        if (!canManageProps()) { showAlert('إضافة العقارات غير مفعّلة لحسابك', 'warning'); return; }
        state.editingId = null;
        resetPropertyForm();
        $('property-status').value = 'available';
        // اقتراحات مريحة: الموظف الحالي أو آخر وكيل مستخدم
        fillAgentSelect('');
        if (!state.isAdmin) {
            $('property-agent-name').value = state.profile.full_name || ''; $('property-agent-phone').value = waNumber(state.profile.phone) || '';
        } else {
            var last = state.properties.filter(function (p) { return p.agent_phone; })[0];
            if (last) { $('property-agent-name').value = last.agent_name || ''; $('property-agent-phone').value = last.agent_phone || ''; fillAgentSelect(last.agent_id || ''); }
        }
        $('property-agent-name').dataset.auto = '1'; $('property-agent-phone').dataset.auto = '1';
        $('property-city').value = (state.settings && state.settings.default_city) || (cityByName('بريدة') ? 'بريدة' : '');
        fillDistrictList();
        syncChoices();
        $('property-modal-title').textContent = 'إضافة عقار جديد';
        showStep(1);
        openModal('property-modal');
        state.formSnap = formSnapshot();
        setTimeout(function () { $('property-title').focus(); }, 120);
    }

    function openEditProperty(id) {
        var p = state.properties.filter(function (x) { return String(x.id) === String(id); })[0];
        if (!p) return;
        state.editingId = p.id;
        resetPropertyForm();
        $('property-id').value = p.id;
        $('property-title').value = p.title || '';
        $('property-code').value = p.code || '';
        $('property-type').value = p.type || '';
        $('property-category').value = p.category || '';
        $('property-status').value = p.status || 'available';
        $('property-price').value = p.price || '';
        $('property-area').value = p.area || '';
        $('property-location').value = p.location || '';
        var pc = propCity(p);
        if (pc && !cityByName(pc)) { state.places.cities.push({ name: pc, _extra: true }); fillCitySelects(); }
        $('property-city').value = pc;
        $('property-district').value = propDistrict(p);
        fillDistrictList();
        $('property-description').value = p.description || '';
        $('property-lat').value = p.latitude != null ? p.latitude : '';
        $('property-lng').value = p.longitude != null ? p.longitude : '';
        $('maps-link').value = p.maps_url || '';
        $('property-ad-license').value = p.ad_license_no || '';
        $('property-ad-expiry').value = p.ad_license_expiry || '';
        $('property-fal').value = p.fal_license || '';
        fillAgentSelect(p.agent_id || '');
        $('property-agent-name').value = p.agent_name || '';
        $('property-agent-phone').value = p.agent_phone || '';
        state.images = (p.images || []).slice();
        state.videos = (p.videos || []).slice();
        state.features = (p.features || []).slice();
        renderImages();
        renderVideos();
        renderAmenities();
        syncChoices();
        $('property-modal-title').textContent = 'تعديل العقار';
        showStep(1);
        openModal('property-modal');
        state.formSnap = formSnapshot();
    }

    // نص الموقع المركّب (للتوافق مع العرض القديم والبحث)
    function composeLocation() {
        var c = $('property-city').value, d = cleanDist($('property-district').value);
        return c && d ? 'حي ' + d + '، ' + c : (c || $('property-location').value.trim());
    }
    // لقطة من النموذج لمعرفة هل عدّل المستخدم شيئاً قبل الإغلاق
    function formSnapshot() {
        var vals = Array.prototype.map.call(document.querySelectorAll('#property-form input, #property-form textarea, #property-form select'), function (el) {
            return el.type === 'checkbox' ? el.checked : el.value;
        });
        return JSON.stringify([vals, state.images, state.videos, state.features]);
    }
    async function requestCloseProperty() {
        if (state.saving) return;
        if (state.formSnap && formSnapshot() !== state.formSnap) {
            var ok = await askConfirm({ title: 'إغلاق بدون حفظ؟', msg: 'لديك تعديلات لم تُحفظ على هذا العقار وستضيع إن أغلقت النافذة.', ok: 'إغلاق بدون حفظ', cancel: 'متابعة التعديل', danger: true, icon: 'fa-pen-to-square' });
            if (!ok) return;
        }
        state.formSnap = null;
        closeModal('property-modal');
    }

    async function saveProperty() {
        if (state.saving) return;
        if (!validateAll()) return;
        // تنبيه نظامي (لا يمنع الحفظ): عقار متاح بلا رقم ترخيص إعلان
        if ($('property-status').value === 'available' && !$('property-ad-license').value.trim()) {
            var go = await askConfirm({ title: 'لا يوجد رقم ترخيص إعلان', msg: 'لائحة الإعلانات العقارية تشترط رقم ترخيص إعلان لكل عقار معروض. يمكنك الحفظ الآن وإضافته لاحقاً، وسيظهر تنبيه في الرئيسية حتى تضيفه.', ok: 'حفظ على أي حال', cancel: 'إضافة الرقم الآن', icon: 'fa-certificate' });
            if (!go) { showStep(2); setTimeout(function () { $('property-ad-license').focus(); }, 120); return; }
        }

        var row = {
            title: $('property-title').value.trim(),
            code: $('property-code').value.trim(),
            type: $('property-type').value,
            category: $('property-category').value,
            status: $('property-status').value,
            price: (function (v) { var d = v.replace(/[,\s]/g, ''); return /^\d+$/.test(d) ? d : v; })($('property-price').value.trim()),
            area: parseInt($('property-area').value, 10) || 0,
            location: composeLocation(),
            description: $('property-description').value.trim(),
            latitude: $('property-lat').value === '' ? null : parseFloat($('property-lat').value),
            longitude: $('property-lng').value === '' ? null : parseFloat($('property-lng').value),
            maps_url: (function (v) { return /^https?:\/\/\S+$/i.test(v) ? v : null; })($('maps-link').value.trim()),
            agent_id: state.isAdmin ? ($('property-agent').value || null) : state.user.id,
            agent_name: $('property-agent-name').value.trim() || null,
            agent_phone: $('property-agent-phone').value.replace(/[^\d]/g, '') || null,
            images: state.images,
            videos: state.videos,
            features: state.features
        };
        // حقول الترخيص: تُرسل إن كانت أعمدتها موجودة في القاعدة (أو كتب المستخدم قيمة)
        var lic = {
            ad_license_no: $('property-ad-license').value.replace(/\s+/g, '') || null,
            ad_license_expiry: $('property-ad-expiry').value || null,
            fal_license: $('property-fal').value.replace(/[^\d]/g, '') || null
        };
        var hasCols = state.properties.length ? ('ad_license_no' in state.properties[0]) : state.settingsReady;
        Object.keys(lic).forEach(function (k) { if (hasCols || lic[k]) row[k] = lic[k]; });
        // المنطقة/المدينة/الحي في أعمدة مستقلة (بعد تحديث القاعدة)
        var hasLoc = state.allProperties.length ? ('city' in state.allProperties[0]) : state.places.ready;
        if (hasLoc) {
            var cc = cityByName($('property-city').value);
            row.city = $('property-city').value || null;
            row.district = cleanDist($('property-district').value) || null;
            row.region = (cc && cc.region) || null;
        }

        var btn = $('save-property');
        var label = btn.querySelector('span');
        var oldLabel = label.textContent;
        state.saving = true;
        btn.disabled = true;
        label.textContent = 'جارٍ الحفظ...';

        try {
            var res;
            if (state.editingId != null) {
                res = await window.db.from('properties').update(row).eq('id', state.editingId).select();
            } else {
                res = await window.db.from('properties').insert([row]).select();
            }
            if (res.error) throw res.error;
            // لو الصلاحيات (RLS) تمنع التعديل ترجع Supabase نتيجة فارغة بدون خطأ
            if (!res.data || !res.data.length) {
                throw new Error('لم يتم الحفظ — تحقق من صلاحيات (RLS) جدول properties للأدمن');
            }
            showAlert(state.editingId != null ? 'تم تحديث العقار' : 'تمت إضافة العقار', 'success');
            if (hasLoc) rememberDistrict(row.city, row.district);
            state.formSnap = null;
            closeModal('property-modal');
            await loadProperties();
        } catch (err) {
            console.error(err);
            showAlert('تعذّر الحفظ: ' + errText(err), 'error');
        } finally {
            state.saving = false;
            btn.disabled = false;
            label.textContent = oldLabel;
        }
    }

    async function deleteProperty(id) {
        var p = state.properties.filter(function (x) { return String(x.id) === String(id); })[0];
        if (!p) return;
        var ok = await askConfirm({ title: 'حذف العقار؟', msg: 'سيُحذف «' + (p.title || p.code) + '» مع إحصائياته من الموقع. لديك 5 ثوانٍ للتراجع بعد الضغط على حذف.', ok: 'حذف', danger: true });
        if (!ok) return;
        // إخفاء فوري ثم حذف فعلي بعد مهلة التراجع
        state.pendingDelete[p.id] = true;
        renderProperties(); renderDashboard();
        showUndo('حُذف «' + (p.title || p.code) + '»', function () {
            delete state.pendingDelete[p.id];
            renderProperties(); renderDashboard();
            showAlert('أُلغي الحذف', 'success');
        }, async function () {
            try {
                var res = await window.db.from('properties').delete().eq('id', p.id).select();
                if (res.error) throw res.error;
                if (!res.data || !res.data.length) throw new Error('لم يتم الحذف — تحقق من الصلاحيات');
                delete state.pendingDelete[p.id];
                await loadProperties();
            } catch (err) {
                console.error(err);
                delete state.pendingDelete[p.id];
                renderProperties(); renderDashboard();
                showAlert('تعذّر الحذف: ' + errText(err), 'error');
            }
        }, 5000);
    }

    /* ---------- رفع الملفات من الجهاز ---------- */
    async function uploadFiles(files, kind) {
        if (!files || !files.length) return;
        var labelEl = $(kind === 'image' ? 'image-upload-label' : 'video-upload-label');
        var btnEl = labelEl.closest('.media-upload-btn');
        var original = labelEl.textContent;
        var list = Array.prototype.slice.call(files);
        var done = 0;

        btnEl.classList.add('uploading');
        try {
            for (var i = 0; i < list.length; i++) {
                var f = list[i];
                labelEl.textContent = 'جارٍ الرفع ' + (i + 1) + '/' + list.length + '...';
                // نوع الملف: لا نرفع ملفاً ليس صورة/فيديو حتى لو اختاره المستخدم من «كل الملفات»
                if (kind === 'image' ? !/^image\//.test(f.type) : !/^video\//.test(f.type)) {
                    showAlert('«' + f.name + '» ليس ' + (kind === 'image' ? 'صورة (JPG أو PNG أو WEBP)' : 'فيديو (MP4 أو MOV)'), 'warning');
                    continue;
                }
                if (kind === 'image') { labelEl.textContent = 'تجهيز الصورة ' + (i + 1) + '/' + list.length + '...'; f = await compressImage(f); labelEl.textContent = 'جارٍ الرفع ' + (i + 1) + '/' + list.length + '...'; }
                if (f.size > MAX_UPLOAD_MB * 1024 * 1024) {
                    showAlert('«' + f.name + '» أكبر من ' + MAX_UPLOAD_MB + ' ميغابايت', 'warning');
                    continue;
                }
                var ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
                var path = kind + 's/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
                var up = await window.db.storage.from(STORAGE_BUCKET).upload(path, f, { cacheControl: '3600', upsert: false, contentType: f.type || undefined });
                if (up.error) throw up.error;
                var pub = window.db.storage.from(STORAGE_BUCKET).getPublicUrl(path);
                var url = pub && pub.data && pub.data.publicUrl;
                if (!url) throw new Error('تعذّر الحصول على رابط الملف');
                (kind === 'image' ? state.images : state.videos).push(url);
                done++;
                kind === 'image' ? renderImages() : renderVideos();
            }
            if (done) showAlert(kind === 'image' ? (done === 1 ? 'تم رفع صورة' : done === 2 ? 'تم رفع صورتين' : 'تم رفع ' + done + (done <= 10 ? ' صور' : ' صورة')) : (done === 1 ? 'تم رفع فيديو' : 'تم رفع ' + done + ' فيديوهات'), 'success');
        } catch (err) {
            console.error(err);
            var msg = errText(err);
            if (/bucket/i.test(msg)) msg += ' — أنشئ حاوية باسم «' + STORAGE_BUCKET + '» (Public) في Supabase Storage';
            showAlert('فشل الرفع: ' + msg, 'error');
        } finally {
            btnEl.classList.remove('uploading');
            labelEl.textContent = original;
            $(kind === 'image' ? 'image-file-input' : 'video-file-input').value = '';
        }
    }

    function addImageUrl() {
        var input = $('new-image-url');
        var url = input.value.trim();
        if (!isHttpUrl(url)) { showAlert('الصق رابطاً صحيحاً يبدأ بـ https://', 'warning'); return; }
        state.images.push(url);
        input.value = '';
        renderImages();
    }

    function addVideoUrl() {
        var input = $('new-video-url');
        var url = input.value.trim();
        if (!isHttpUrl(url)) { showAlert('الصق رابطاً صحيحاً يبدأ بـ https://', 'warning'); return; }
        state.videos.push(url);
        input.value = '';
        renderVideos();
    }

    function addCustomAmenity() {
        var input = $('new-amenity-input');
        var v = input.value.trim();
        if (!v) return;
        var key = 'custom:' + v;
        if (state.features.indexOf(key) === -1) state.features.push(key);
        input.value = '';
        renderAmenities();
    }

    function toggleAmenity(key) {
        var idx = state.features.indexOf(key);
        if (idx === -1) state.features.push(key);
        else state.features.splice(idx, 1);
        renderAmenities();
    }

    /* ============================================================
       التصنيفات
       ============================================================ */
    function openCategoryModal() {
        $('new-category-name').value = '';
        $('new-category-icon').value = 'fa-tag';
        renderCatManage();
        openModal('category-modal');
        setTimeout(function () { $('new-category-name').focus(); }, 60);
    }
    function catUse(name) { return state.allProperties.filter(function (p) { return p.type === name; }).length; }
    function renderCatManage() {
        var box = $('cat-manage'); if (!box) return;
        box.innerHTML = state.categories.length ? state.categories.map(function (c) {
            var n = catUse(c.name);
            var icon = c.icon && /^fa-[\w-]+$/.test(c.icon) ? c.icon : 'fa-tag';
            return '<div class="cat-row" data-cat-id="' + esc(c.id) + '">' +
                '<i class="fas ' + icon + ' cat-ic"></i>' +
                '<input type="text" class="cat-name" value="' + esc(c.name) + '" maxlength="30" aria-label="اسم التصنيف">' +
                '<small class="cat-count">' + propsLabel(n) + '</small>' +
                '<button type="button" class="icon-btn sm" data-cat-save="' + esc(c.id) + '" title="حفظ الاسم" aria-label="حفظ الاسم"><i class="fas fa-check"></i></button>' +
                '<button type="button" class="icon-btn sm danger" data-cat-del="' + esc(c.id) + '" title="' + (n ? 'لا يمكن الحذف: مستخدم في ' + propsLabel(n) : 'حذف') + '" aria-label="حذف"' + (n ? ' disabled' : '') + '><i class="fas fa-trash-can"></i></button>' +
            '</div>';
        }).join('') : '<div class="dash-empty">لا توجد تصنيفات بعد</div>';
    }
    async function renameCategory(id) {
        var c = state.categories.filter(function (x) { return String(x.id) === String(id); })[0]; if (!c) return;
        var row = document.querySelector('.cat-row[data-cat-id="' + id + '"]');
        var name = row.querySelector('.cat-name').value.trim();
        if (!name) { showAlert('اسم التصنيف لا يكون فارغاً', 'warning'); return; }
        if (name === c.name) { showAlert('لم يتغير الاسم', 'info'); return; }
        if (state.categories.some(function (x) { return x !== c && x.name === name; })) { showAlert('يوجد تصنيف بهذا الاسم', 'warning'); return; }
        var n = catUse(c.name);
        if (n && !(await askConfirm({ title: 'تغيير اسم التصنيف', msg: 'سيتغير التصنيف من «' + c.name + '» إلى «' + name + '» في ' + propsLabel(n) + ' أيضاً.', ok: 'تغيير الاسم' }))) return;
        var res = await window.db.from('property_categories').update({ name: name }).eq('id', c.id).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر تغيير الاسم: ' + errText(res.error), 'error'); return; }
        if (n) {
            var r2 = await window.db.from('properties').update({ type: name }).eq('type', c.name).select('id');
            if (r2.error) showAlert('تغيّر اسم التصنيف لكن تعذّر تحديث العقارات: ' + errText(r2.error), 'warning');
        }
        showAlert('تم تغيير اسم التصنيف', 'success');
        if (state.activeCat === c.name) state.activeCat = name;
        await Promise.all([loadCategories(), loadProperties()]);
        renderCatManage();
    }
    async function deleteCategory(id) {
        var c = state.categories.filter(function (x) { return String(x.id) === String(id); })[0]; if (!c) return;
        var n = catUse(c.name);
        if (n) { showAlert('لا يمكن حذف «' + c.name + '»: مستخدم في ' + propsLabel(n) + '. انقلها لتصنيف آخر أولاً', 'warning'); return; }
        if (!(await askConfirm({ title: 'حذف التصنيف؟', msg: 'سيُحذف تصنيف «' + c.name + '» نهائياً.', ok: 'حذف', danger: true }))) return;
        var res = await window.db.from('property_categories').delete().eq('id', c.id).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر الحذف: ' + errText(res.error), 'error'); return; }
        if (state.activeCat === c.name) state.activeCat = 'all';
        showAlert('حُذف التصنيف', 'success');
        await loadCategories();
        renderCatManage();
    }

    async function saveCategory() {
        var name = $('new-category-name').value.trim();
        var icon = $('new-category-icon').value;
        if (!name) { showAlert('اكتب اسم التصنيف', 'warning'); return; }
        if (state.categories.some(function (c) { return c.name === name; })) {
            showAlert('هذا التصنيف موجود مسبقاً', 'warning');
            return;
        }

        var nextOrder = state.categories.reduce(function (m, c) { return Math.max(m, Number(c.sort_order) || 0); }, 0) + 1;
        var btn = $('save-category');
        btn.disabled = true;

        try {
            var res = await window.db.from('property_categories').insert([{ name: name, icon: icon, sort_order: nextOrder }]).select();
            // إن لم يكن في الجدول عمود icon نعيد المحاولة بدونه
            if (res.error && /icon/i.test(errText(res.error))) {
                res = await window.db.from('property_categories').insert([{ name: name, sort_order: nextOrder }]).select();
            }
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error('لم تتم الإضافة — تحقق من صلاحيات (RLS) جدول property_categories');
            showAlert('تمت إضافة التصنيف', 'success');
            $('new-category-name').value = '';
            await loadCategories();
            renderCatManage();
        } catch (err) {
            console.error(err);
            showAlert('تعذّرت الإضافة: ' + errText(err), 'error');
        } finally {
            btn.disabled = false;
        }
    }

    /* ============================================================
       الحساب والحماية
       ============================================================ */
    async function guard() {
        var s = await window.db.auth.getSession();
        var session = s && s.data && s.data.session;
        if (!session) { window.location.replace('log.html'); return false; }

        state.user = session.user;
        var prof = await window.db.from('profiles').select('role,full_name,phone,permissions').eq('id', session.user.id).maybeSingle();
        var permsReady = !(prof && prof.error);
        if (!permsReady) prof = await window.db.from('profiles').select('role,full_name,phone').eq('id', session.user.id).maybeSingle();
        state.role = prof && prof.data ? prof.data.role : null;
        state.profile = prof && prof.data ? prof.data : {};
        state.isAdmin = state.role === 'admin';
        // المدير كل الصلاحيات؛ الموظف ما حدده المدير (قبل تحديث القاعدة: كل شيء كما كان)
        state.perms = state.isAdmin || !permsReady ? PERM_KEYS.slice() : (state.profile.permissions || []);

        $('account-email').textContent = session.user.email || '—';
        $('account-role').textContent = state.role === 'admin' ? 'مدير (كل الصلاحيات)'
            : state.role === 'agent' ? 'موظف — ' + (state.perms.length ? state.perms.map(function (k) { return PERM_LABEL[k]; }).join('، ') : 'بلا صلاحيات بعد')
            : (state.role || 'مستخدم');

        if (state.role !== 'admin' && state.role !== 'agent') {
            showAlert('هذه الصفحة للمدير والموظفين فقط', 'error');
            setTimeout(function () { window.location.replace('index.html?msg=staff_only'); }, 1200);
            return false;
        }
        applyRoleUI();
        return true;
    }

    // وضع الموظف: يرى عقاراته فقط، ولا يدير التصنيفات والخدمات والمستخدمين
    // وضع الموظف حسب صلاحياته: تختفي الأقسام التي لا يملكها
    //   تسويق فقط  → التسويق + الإعدادات
    //   بيوت/أراضي → الرئيسية + العقارات (+ التسويق إن مُنح) + الإعدادات
    function applyRoleUI() {
        document.body.classList.toggle('role-agent', !state.isAdmin);
        if (state.isAdmin) return;
        var manage = canManageProps(), mk = can('marketing');
        var allowed = { dashboard: manage, properties: manage, marketing: mk, amenities: false, users: false, inquiries: false, settings: true };
        var visible = 0;
        document.querySelectorAll('.nav-item').forEach(function (b) {
            b.hidden = !allowed[b.dataset.section];
            if (!b.hidden) visible++;
        });
        $('bottom-nav').style.setProperty('--nav-count', visible);
        $('office-card').hidden = true;   // بيانات المنشأة للمدير فقط
        var ic = $('dash-inq-card'); if (ic) ic.hidden = true;   // الاستفسارات للمدير فقط
        document.querySelectorAll('.quick-action-btn[data-action="add-category"], .quick-action-btn[data-action="add-amenity"]').forEach(function (b) { b.hidden = true; });
        $('add-category-btn').hidden = true;
        if (!mk) $('dash-marketing').hidden = true;
        var sub = document.querySelector('.admin-subtitle');
        if (sub) sub.textContent = manage ? 'لوحة الموظف' : 'لوحة التسويق';
        // أول قسم مسموح
        var first = ['dashboard', 'properties', 'marketing', 'settings'].filter(function (k) { return allowed[k]; })[0];
        showSection(first);
        if (!manage && !mk) showAlert('لم يحدد المدير صلاحياتك بعد. تواصل معه لتفعيل الخدمات المطلوبة.', 'warning');
    }

    // العقارات التي يحق للمستخدم الحالي إدارتها
    function myProperties(list) {
        if (state.isAdmin) return list;
        return list.filter(function (p) { return p.agent_id === state.user.id; });
    }

    async function logout() {
        try { await window.db.auth.signOut(); } catch (e) { console.error(e); }
        window.location.replace('log.html');
    }

    /* ============================================================
       ربط الأحداث
       ============================================================ */
    function bindEvents() {
        $('office-save').addEventListener('click', saveSettings);
        $('office-show-fal').addEventListener('change', updateFalState);
        $('confirm-ok').addEventListener('click', function () { finishConfirm(true); });
        $('confirm-cancel').addEventListener('click', function () { finishConfirm(false); });
        // الاستفسارات
        $('inq-tabs').addEventListener('click', function (e) { var t = e.target.closest('[data-itab]'); if (!t) return; state.inqTab = t.dataset.itab; renderInquiries(); });
        $('inq-search').addEventListener('input', function (e) { state.inqTerm = e.target.value; renderInquiries(); });
        $('inq-list').addEventListener('click', function (e) {
            var d = e.target.closest('[data-inq-done]'); if (d) { setInquiryStatus(d.dataset.inqDone, d.dataset.v); return; }
            var x = e.target.closest('[data-inq-del]'); if (x) { deleteInquiry(x.dataset.inqDel); return; }
            var pp = e.target.closest('[data-inq-prop]'); if (pp) { showSection('properties'); openEditProperty(pp.dataset.inqProp); }
        });
        // التصنيفات: تعديل الاسم والحذف
        $('cat-manage').addEventListener('click', function (e) {
            var sv = e.target.closest('[data-cat-save]'); if (sv) { renameCategory(sv.dataset.catSave); return; }
            var dl = e.target.closest('[data-cat-del]'); if (dl) deleteCategory(dl.dataset.catDel);
        });
        $('cat-manage').addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' || !e.target.classList.contains('cat-name')) return;
            e.preventDefault(); renameCategory(e.target.closest('.cat-row').dataset.catId);
        });
        // المدينة والحي في نموذج العقار
        $('property-city').addEventListener('change', onCityChange);
        $('property-district').addEventListener('input', function () { $('property-district').classList.remove('invalid'); });
        // الشريط السفلي
        $('bottom-nav').addEventListener('click', function (e) {
            var b = e.target.closest('.nav-item');
            if (b) showSection(b.dataset.section);
        });
        $('dash-inq-card').addEventListener('click', function (e) { if (e.target.closest('[data-go="inquiries"]')) { e.stopPropagation(); showSection('inquiries'); } });

        // الإجراءات السريعة
        document.querySelectorAll('.quick-action-btn').forEach(function (b) {
            b.addEventListener('click', function () {
                var a = b.dataset.action;
                if (a === 'add-property') { showSection('properties'); openAddProperty(); }
                else if (a === 'view-properties') { state.statusFilter = 'all'; state.issueFilter = ''; renderActiveFilter(); renderProperties(); showSection('properties'); }
                else if (a === 'add-category') { showSection('properties'); openCategoryModal(); }
                else if (a === 'add-amenity') { showSection('amenities'); openAmenityModal(null); }
                else if (a === 'open-site') window.open('index.html', '_blank');
            });
        });
        // بطاقات الرئيسية والتنبيهات والقوائم
        $('section-dashboard').addEventListener('click', function (e) {
            var an = e.target.closest('[data-analytics]');
            if (an) { openAnalytics(an.dataset.analytics); return; }
            var ep = e.target.closest('[data-edit-prop]');
            if (ep) { showSection('properties'); openEditProperty(ep.dataset.editProp); return; }
            var g = e.target.closest('[data-go]');
            if (g) goFromDash(g);
        });
        $('users-search').addEventListener('input', function (e) { state.usersTerm = e.target.value; renderUsers(); });
        $('close-analytics-modal').addEventListener('click', function () { closeModal('analytics-modal'); });
        // قسم التسويق
        $('mk-period').addEventListener('click', function (e) { var b = e.target.closest('[data-days]'); if (b) { state.mkDays = +b.dataset.days; renderMarketing(); } });
        $('mk-copy-summary').addEventListener('click', function () { try { navigator.clipboard.writeText(state.autoSummary || ''); showAlert('نُسخ ملخص الدراسة', 'success'); } catch (x) {} });
        $('section-marketing').addEventListener('click', function (e) {
            var an = e.target.closest('[data-analytics]'); if (an) { openAnalytics(an.dataset.analytics); return; }
            var cp = e.target.closest('[data-copy]'); if (cp) { try { navigator.clipboard.writeText(cp.dataset.copy); showAlert('نُسخ النص', 'success'); } catch (x) {} }
        });
        $('analytics-close-btn').addEventListener('click', function () { closeModal('analytics-modal'); });
        $('users-list').addEventListener('click', function (e) {
            var pb = e.target.closest('[data-perms]'); if (pb) { openStaffFlow('change', pb.dataset.perms); return; }
            var sa = e.target.closest('[data-staffadd]'); if (sa) { openStaffFlow('add', sa.dataset.staffadd); return; }
            var b = e.target.closest('[data-setrole]'); if (b) changeUserRole(b.dataset.uid, b.dataset.setrole);
        });
        $('perms-list').addEventListener('change', updatePermsPreview);
        $('staff-add-btn').addEventListener('click', function () { openStaffFlow('add'); });
        $('sf-next').addEventListener('click', sfNext);
        $('sf-back').addEventListener('click', sfBack);
        $('close-staff-modal').addEventListener('click', function () { if (!(state.flow && state.flow.busy)) closeModal('staff-modal'); });
        $('sf-search').addEventListener('input', renderSfPeople);
        $('sf-people').addEventListener('click', function (e) { var b = e.target.closest('[data-pick]'); if (!b) return; state.flow.userId = b.dataset.pick; renderSfPeople(); });
        $('sf-fill-test').addEventListener('click', fillTestCard);
        ['sf-card-name', 'sf-card-num', 'sf-card-exp', 'sf-card-cvc'].forEach(function (id) { $(id).addEventListener('input', onCardInput); });
        $('users-tabs').addEventListener('click', function (e) {
            var t = e.target.closest('.users-tab'); if (!t) return;
            state.usersTab = t.dataset.utab; renderUsers();
        });
        $('property-agent').addEventListener('change', onAgentChange);
        $('property-agent-name').addEventListener('input', function () { this.dataset.auto = '0'; });
        $('property-agent-phone').addEventListener('input', function () { this.dataset.auto = '0'; });
        $('theme-btn').addEventListener('click', function () {
            var light = document.documentElement.getAttribute('data-theme') !== 'light';
            applyAdminTheme(light ? 'light' : 'dark');
            showAlert(light ? 'الوضع النهاري' : 'الوضع الليلي', 'info');
        });
        applyAdminTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
        $('active-filter-clear').addEventListener('click', function () {
            state.statusFilter = 'all'; state.issueFilter = '';
            renderActiveFilter(); renderProperties();
        });

        // الهيدر
        $('refresh-btn').addEventListener('click', async function () {
            await refreshAll();
            showAlert('تم التحديث', 'success');
        });
        $('logout-btn').addEventListener('click', logout);

        // العقارات
        $('add-property-btn').addEventListener('click', openAddProperty);
        $('properties-search').addEventListener('input', function (e) {
            state.term = e.target.value;
            renderProperties();
        });
        $('properties-grid').addEventListener('click', function (e) {
            var btn = e.target.closest('.property-action-btn');
            if (!btn) return;
            if (btn.classList.contains('stats')) openAnalytics(btn.dataset.id);
            else if (btn.classList.contains('edit')) openEditProperty(btn.dataset.id);
            else if (btn.classList.contains('delete')) deleteProperty(btn.dataset.id);
        });

        // التصنيفات
        $('category-chips').addEventListener('click', function (e) {
            var chip = e.target.closest('.category-chip');
            if (!chip) return;
            state.activeCat = chip.dataset.cat;
            renderChips();
            renderProperties();
        });
        $('add-category-btn').addEventListener('click', openCategoryModal);
        $('save-category').addEventListener('click', saveCategory);
        $('cancel-category').addEventListener('click', function () { closeModal('category-modal'); });
        $('close-category-modal').addEventListener('click', function () { closeModal('category-modal'); });
        $('new-category-name').addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); saveCategory(); }
        });

        // نافذة العقار: المعالج
        $('wiz-next').addEventListener('click', function () { if (validateStep(state.step)) showStep(state.step + 1); });
        $('wiz-prev').addEventListener('click', function () { showStep(state.step - 1); });
        $('wiz-steps').addEventListener('click', function (e) { var s = e.target.closest('.wiz-step'); if (s) gotoStep(+s.dataset.step); });
        $('type-choices').addEventListener('click', function (e) {
            var c = e.target.closest('.choice'); if (!c) return;
            $('property-type').value = c.dataset.val;
            $('type-choices').querySelectorAll('.choice').forEach(function (x) { x.classList.toggle('active', x === c); });
            $('type-choices').classList.remove('invalid');
            var code = $('property-code');
            if (!state.editingId && (!code.value.trim() || code.dataset.auto === '1')) { code.value = suggestCode(c.dataset.val); code.dataset.auto = '1'; }
        });
        $('property-code').addEventListener('input', function () { $('property-code').dataset.auto = '0'; });
        ['category-seg', 'status-seg'].forEach(function (id) {
            $(id).addEventListener('click', function (e) {
                var b = e.target.closest('button[data-val]'); if (!b) return;
                $(id === 'category-seg' ? 'property-category' : 'property-status').value = b.dataset.val;
                setSeg(id, b.dataset.val);
                $(id).classList.remove('invalid');
            });
        });
        ['property-title', 'property-price', 'property-area', 'property-agent-phone'].forEach(function (id) {
            $(id).addEventListener('input', function () { $(id).classList.remove('invalid'); });
        });
        $('property-price').addEventListener('input', updatePricePreview);
        $('pick-locate').addEventListener('click', locatePick);
        $('maps-link-btn').addEventListener('click', applyMapsLink);
        $('maps-link').addEventListener('paste', function () { setTimeout(applyMapsLink, 50); });
        $('maps-link').addEventListener('change', applyMapsLink);
        $('maps-link').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyMapsLink(); } });
        $('pick-clear').addEventListener('click', clearPick);
        $('save-property').addEventListener('click', saveProperty);
        $('cancel-property').addEventListener('click', requestCloseProperty);
        $('close-property-modal').addEventListener('click', requestCloseProperty);

        // الصور والفيديو
        $('add-image-url-btn').addEventListener('click', addImageUrl);
        $('add-video-url-btn').addEventListener('click', addVideoUrl);
        $('new-image-url').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addImageUrl(); } });
        $('new-video-url').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addVideoUrl(); } });
        $('image-file-input').addEventListener('change', function (e) { uploadFiles(e.target.files, 'image'); });
        $('video-file-input').addEventListener('change', function (e) { uploadFiles(e.target.files, 'video'); });

        function onMediaDelete(e) {
            var d = e.target.closest('.media-delete');
            if (!d) return;
            var i = parseInt(d.dataset.i, 10);
            if (d.dataset.kind === 'image') { state.images.splice(i, 1); renderImages(); }
            else { state.videos.splice(i, 1); renderVideos(); }
        }
        $('images-grid').addEventListener('click', onMediaDelete);
        $('videos-grid').addEventListener('click', onMediaDelete);

        // المرافق
        $('amenities-grid').addEventListener('click', function (e) {
            var it = e.target.closest('.amenity-item');
            if (it) toggleAmenity(it.dataset.key);
        });
        $('amenities-grid').addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            var it = e.target.closest('.amenity-item');
            if (it) { e.preventDefault(); toggleAmenity(it.dataset.key); }
        });
        $('add-amenity-btn').addEventListener('click', addCustomAmenity);
        $('new-amenity-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addCustomAmenity(); } });
        $('amenities-filter').addEventListener('input', function (e) { state.amenFilter = e.target.value; renderAmenities(); });
        $('amenities-clear').addEventListener('click', function () { state.features = []; renderAmenities(); });

        // قسم الخدمات
        $('add-amenity-btn2').addEventListener('click', function () { openAmenityModal(null); });
        $('save-amenity').addEventListener('click', saveAmenity);
        $('cancel-amenity').addEventListener('click', function () { closeModal('amenity-modal'); });
        $('close-amenity-modal').addEventListener('click', function () { closeModal('amenity-modal'); });
        $('amenity-label').addEventListener('input', updateAmenPreview);
        $('amenity-label').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveAmenity(); } });
        $('icon-picker').addEventListener('click', function (e) {
            var b = e.target.closest('[data-icon]'); if (!b) return;
            state.pickedIcon = b.dataset.icon;
            $('icon-picker').querySelectorAll('.icon-pick').forEach(function (x) { x.classList.toggle('active', x === b); });
            updateAmenPreview();
        });
        $('amen-list').addEventListener('click', function (e) {
            var ed = e.target.closest('[data-edit]'); if (ed) { openAmenityModal(ed.dataset.edit); return; }
            var dl = e.target.closest('[data-del]'); if (dl) { deleteAmenity(dl.dataset.del); return; }
        });
        $('amen-list').addEventListener('change', function (e) {
            var t = e.target.closest('[data-toggle]'); if (t) toggleAmenityActive(t.dataset.toggle, t.checked);
        });
        bindAmenDrag();

        // إغلاق النوافذ بالنقر على الخلفية أو Esc
        // نافذة العقار تتحقق من التعديلات غير المحفوظة، ونافذة التأكيد تُلغى
        function softClose(id) {
            if (id === 'confirm-modal') finishConfirm(false);
            else if (id === 'property-modal') requestCloseProperty();
            else if (id === 'staff-modal' && state.flow && state.flow.busy) return;
            else closeModal(id);
        }
        document.querySelectorAll('.modal').forEach(function (m) {
            m.addEventListener('mousedown', function (e) { if (e.target === m) softClose(m.id); });
        });
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            // نغلق النافذة العلوية فقط (التأكيد فوق نافذة العقار)
            if ($('confirm-modal').classList.contains('active')) { finishConfirm(false); return; }
            document.querySelectorAll('.modal.active').forEach(function (m) { softClose(m.id); });
        });
    }

    /* ============================================================
       الإقلاع
       ============================================================ */
    async function init() {
        bindEvents(); // نربط الأزرار أولاً حتى لا تبقى ميتة إن تأخر التحميل

        if (!window.db) {
            showAlert('تعذّر الاتصال بقاعدة البيانات — تأكد من تحميل مكتبة Supabase و supabase-client.js', 'error');
            return;
        }
        try {
            if (!(await guard())) return;
            await refreshAll();
        } catch (err) {
            console.error(err);
            showAlert('حدث خطأ أثناء التحميل: ' + errText(err), 'error');
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();