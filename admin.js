/* ============================================================
   عودة للعقار — admin.js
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

    /* ---------- الحالة ---------- */
    var state = {
        user: null,
        role: null,
        properties: [],
        categories: [],
        amenities: [],        // من جدول amenities
        inquiries: [],        // آخر الاستفسارات (للرئيسية)
        users: [],            // profiles + عدد المفضلات لكل مستخدم
        events: [],           // أحداث التسويق لآخر 180 يوماً
        reports: [],          // دراسات الذكاء الاصطناعي المحفوظة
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
        var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#F6F4FA' : '#14111B');
        var b = $('theme-btn'); if (b) b.innerHTML = t === 'light' ? '<i class="fas fa-moon"></i>' : '<i class="fas fa-sun"></i>';
        try { localStorage.setItem('awda_theme', t); } catch (e) {}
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

    /* ============================================================
       التنقل
       ============================================================ */
    function showSection(name) {
        document.querySelectorAll('.app-section').forEach(function (s) {
            s.classList.toggle('active', s.dataset.section === name);
        });
        if (name === 'marketing') renderMarketing();
        document.querySelectorAll('.nav-item').forEach(function (b) {
            b.classList.toggle('active', b.dataset.section === name);
        });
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
            state.properties = myProperties(res.data || []);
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
        $('fal-default-hint').textContent = state.settings.fal_license
            ? 'اتركه فارغاً لاستخدام رخصة المنشأة (' + state.settings.fal_license + ')'
            : 'أضف رخصة المنشأة من الإعدادات لتظهر تلقائياً على كل الإعلانات';
    }

    async function saveSettings() {
        if (!state.settingsReady) { showAlert('نفّذ تحديث قاعدة البيانات أولاً (جدول site_settings)', 'warning'); return; }
        var row = {
            office_name: $('office-name').value.trim() || null,
            fal_license: $('office-fal').value.replace(/[^\d]/g, '') || null,
            unified_number: $('office-unified').value.replace(/[^\d]/g, '') || null,
            updated_at: new Date().toISOString()
        };
        if ('show_fal' in state.settings) row.show_fal = $('office-show-fal').checked;
        var btn = $('office-save'); btn.disabled = true;
        var res = await window.db.from('site_settings').update(row).eq('id', 1).select();
        btn.disabled = false;
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر الحفظ: ' + (res.error ? errText(res.error) : 'تحقق من صلاحية المدير'), 'error'); return; }
        showAlert('تم حفظ بيانات المنشأة', 'success');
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
        var res = await window.db.from('inquiries').select('*').order('created_at', { ascending: false }).limit(30);
        state.inquiries = res.error ? [] : (res.data || []);
        if (res.error) console.error(res.error);
        renderDashboard();
    }

    async function loadUsers() {
        var res = await window.db.from('profiles').select('id,full_name,phone,email,role,created_at').order('created_at', { ascending: false });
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
        var u0 = state.users.filter(function (x) { return x.id === id; })[0];
        var nm = u0 ? (u0.full_name || u0.email || 'المستخدم') : 'المستخدم';
        var confirmMsg = role === 'admin' ? 'جعل «' + nm + '» مديراً بصلاحيات كاملة على كل شيء؟'
            : role === 'user' ? 'إلغاء صلاحية «' + nm + '»؟ سيعود عميلاً عادياً ولن يدخل اللوحة، وتبقى عقاراته المسندة كما هي.'
            : null;
        if (confirmMsg && !window.confirm(confirmMsg)) { renderUsers(); return; }
        var res = await window.db.from('profiles').update({ role: role }).eq('id', id).select();
        if (res.error || !res.data || !res.data.length) { showAlert('تعذّر تغيير الدور: ' + errText(res.error), 'error'); renderUsers(); return; }
        var u = state.users.filter(function (x) { return x.id === id; })[0]; if (u) u.role = role;
        renderUsers(); renderDashboard();
        state.usersTab = role === 'user' ? 'clients' : 'staff';
        renderUsers();
        showAlert(role === 'agent' ? 'صار موظفاً: يستطيع دخول اللوحة وإدارة العقارات المسندة إليه' : role === 'admin' ? 'صار مديراً بصلاحيات كاملة' : 'صار عميلاً عادياً', 'success');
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
            if (u.role === 'user') return '<button type="button" class="btn btn-primary btn-sm" data-setrole="agent" data-uid="' + esc(u.id) + '"><i class="fas fa-user-plus"></i> ترقية إلى موظف</button>';
            if (u.role === 'agent') return '<button type="button" class="btn btn-outline btn-sm" data-setrole="admin" data-uid="' + esc(u.id) + '"><i class="fas fa-crown"></i> جعله مديراً</button>' +
                '<button type="button" class="btn btn-outline btn-sm danger" data-setrole="user" data-uid="' + esc(u.id) + '"><i class="fas fa-user-minus"></i> إلغاء الصلاحية</button>';
            return '<button type="button" class="btn btn-outline btn-sm" data-setrole="agent" data-uid="' + esc(u.id) + '"><i class="fas fa-user-tie"></i> تحويل إلى موظف</button>' +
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

    async function loadReports() {
        var res = await window.db.from('marketing_reports').select('id,period_days,report,model,created_at,created_by').order('created_at', { ascending: false }).limit(10);
        state.reports = res.error ? [] : (res.data || []);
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

    function fmtDay(iso) { var d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' }); }

    function openAnalytics(id) {
        var p = state.properties.filter(function (x) { return String(x.id) === String(id); })[0];
        if (!p) return;
        var ev = state.events.filter(function (e) { return e.property_id === p.id; });
        var s = summarize(ev);
        var ageDays = Math.max(0, Math.floor((Date.now() - new Date(p.created_at).getTime()) / DAY));

        // متوسط التصنيف للمقارنة (مشاهدات/يوم لكل عقار من نفس التصنيف خلال 30 يوماً)
        var peers = state.properties.filter(function (x) { return x.type === p.type && x.id !== p.id; });
        var peerAvg = 0;
        if (peers.length) {
            var tot = 0;
            peers.forEach(function (x) { tot += state.events.filter(function (e) { return e.property_id === x.id && e.kind === 'view'; }).length; });
            peerAvg = tot / peers.length;
        }
        var cmp = peers.length ? (s.view > peerAvg * 1.2 ? 'أعلى من متوسط ' + p.type + ' (' + Math.round(peerAvg) + ')' : s.view < peerAvg * 0.8 ? 'أقل من متوسط ' + p.type + ' (' + Math.round(peerAvg) + ')' : 'قريب من متوسط ' + p.type + ' (' + Math.round(peerAvg) + ')') : 'لا يوجد عقار آخر من نفس التصنيف للمقارنة';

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
        await Promise.all([loadSettings(), loadCategories(), loadProperties(), loadAmenities(), loadInquiries(), loadUsers(), loadEvents(), loadReports()]);
        renderDashboard();
        renderMarketing();
    }

    /* ============================================================
       قسم التسويق: إحصائيات الفترة، رسوم، تعثرات، مصادر، دراسة AI
       ============================================================ */
    var APP_LABEL = { instagram: 'إنستقرام', snapchat: 'سناب شات', facebook: 'فيسبوك', x: 'إكس', tiktok: 'تيك توك', telegram: 'تيليجرام', whatsapp: 'واتساب', line: 'لاين', edge: 'Edge', samsung: 'متصفح سامسونج', chrome: 'كروم', firefox: 'فايرفوكس', safari: 'سفاري', browser: 'متصفح آخر' };
    var OS_LABEL = { ios: 'آيفون', android: 'أندرويد', windows: 'ويندوز', mac: 'ماك', other: 'أخرى' };
    var WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

    // إحصائيات فترة كاملة (تُرسل أيضاً للذكاء الاصطناعي)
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
        var props = state.properties.map(function (p) {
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
        var total = state.properties.filter(function (p) { return p.status === 'available'; }).length;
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
            totals: { properties: state.properties.length, available: total, views: S.view, unique_visitors: S.uniq, favorites: S.favorite, shares: S.share, whatsapp: S.whatsapp, map_opens: S.map + S.directions, contact_rate_pct: S.contactRate, favorite_rate_pct: S.favRate },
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

        renderReports();
    }

    /* ---------- دراسة الذكاء الاصطناعي ---------- */
    function renderReports() {
        var box = $('mk-ai-body'); if (!box) return;
        var r = state.reports[0];
        if (!r) { box.innerHTML = '<div class="dash-empty">لا توجد دراسة بعد. اضغط «أنشئ دراسة جديدة» وسيقرأ Claude الأرقام ويعيد دراسة عملية خلال دقيقة تقريباً.</div>'; return; }
        box.innerHTML = reportHtml(r) + (state.reports.length > 1 ? '<details class="mk-history"><summary>دراسات سابقة (' + (state.reports.length - 1) + ')</summary>' + state.reports.slice(1).map(function (x) { return '<details class="mk-history-item"><summary>' + new Date(x.created_at).toLocaleString('ar-SA-u-ca-gregory-nu-latn') + ' · ' + x.period_days + ' يوم</summary>' + reportHtml(x) + '</details>'; }).join('') + '</details>' : '');
    }
    function reportHtml(r) {
        var R = r.report || {};
        var pr = { 'عالية': 'danger', 'متوسطة': 'warn', 'منخفضة': 'info' };
        var h = '<div class="mk-report">' +
            '<div class="mk-report-head"><span class="mk-score"><b>' + (R.score != null ? R.score : '—') + '</b><small>/100</small></span><div><b>الملخص التنفيذي</b><p>' + esc(R.summary || '') + '</p><small class="mk-sub">' + esc(R.data_quality || '') + ' · ' + new Date(r.created_at).toLocaleString('ar-SA-u-ca-gregory-nu-latn') + ' · ' + r.period_days + ' يوم' + (r.model ? ' · ' + esc(r.model) : '') + '</small></div></div>';
        if (R.bottlenecks && R.bottlenecks.length) h += '<h4 class="an-title"><i class="fas fa-triangle-exclamation"></i> التعثرات</h4><div class="an-hints">' + R.bottlenecks.map(function (b) { return '<div class="an-hint ' + (pr[b.priority] || 'info') + '"><i class="fas fa-circle-exclamation"></i><span><b>' + esc(b.title) + '</b> <i class="mk-pri">' + esc(b.priority) + '</i><br><small>الدليل: ' + esc(b.evidence) + '</small><br><small>السبب: ' + esc(b.cause) + '</small><br><strong>الإجراء: ' + esc(b.action) + '</strong></span></div>'; }).join('') + '</div>';
        if (R.channels && R.channels.length) h += '<h4 class="an-title"><i class="fas fa-diagram-project"></i> القنوات</h4><div class="mk-table">' + R.channels.map(function (c) { return '<div class="mk-row static col"><span class="mk-row-title">' + esc(c.channel) + '</span><small>' + esc(c.verdict) + '</small><strong>' + esc(c.action) + '</strong></div>'; }).join('') + '</div>';
        if (R.properties && R.properties.length) h += '<h4 class="an-title"><i class="fas fa-building"></i> خطة لكل عقار</h4><div class="mk-table">' + R.properties.map(function (p) { return '<div class="mk-row static col"><span class="mk-row-title">' + esc(p.title) + '</span><small>' + esc(p.diagnosis) + '</small><ul>' + (p.actions || []).map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>'; }).join('') + '</div>';
        if (R.timing) h += '<h4 class="an-title"><i class="fas fa-clock"></i> التوقيت</h4><p class="mk-p">' + esc(R.timing) + '</p>';
        if (R.content_ideas && R.content_ideas.length) h += '<h4 class="an-title"><i class="fas fa-pen-nib"></i> نصوص منشورات جاهزة</h4><div class="mk-table">' + R.content_ideas.map(function (c) { return '<div class="mk-row static col"><span class="mk-row-title">' + esc(c.channel) + '</span><p class="mk-copy">' + esc(c.text) + '</p><button type="button" class="btn-link" data-copy="' + esc(c.text) + '"><i class="fas fa-copy"></i> نسخ</button></div>'; }).join('') + '</div>';
        if (R.week_plan && R.week_plan.length) h += '<h4 class="an-title"><i class="fas fa-calendar-check"></i> خطة الأسبوع</h4><ol class="mk-plan">' + R.week_plan.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
        return h + '</div>';
    }

    async function generateReport() {
        if (!state.isAdmin) { showAlert('إنشاء الدراسة للمدير فقط', 'warning'); return; }
        var btn = $('mk-ai-btn'), label = btn.querySelector('span');
        btn.disabled = true; label.textContent = 'جارٍ تحليل الأرقام بالذكاء الاصطناعي...';
        var stats = periodStats(state.mkDays);
        // تخفيف الحمولة: العقارات بلا التلميحات التفصيلية
        var payload = JSON.parse(JSON.stringify(stats));
        payload.properties = payload.properties.map(function (p) { delete p.id; return p; });
        payload.staff = payload.staff.map(function (s) { delete s.id; return s; });
        try {
            var res = await window.db.functions.invoke('marketing-insights', { body: { stats: payload, period: state.mkDays } });
            if (res.error) throw res.error;
            var d = res.data || {};
            if (!d.ok) {
                if (d.error === 'no_api_key') { showAlert('لم يُضف مفتاح Claude بعد. في Supabase: Edge Functions → Secrets أضف ANTHROPIC_API_KEY ثم أعد المحاولة.', 'warning'); return; }
                if (d.error === 'invalid_api_key') { showAlert('مفتاح Claude غير صحيح. تحقق من ANTHROPIC_API_KEY في Secrets.', 'error'); return; }
                if (d.error === 'forbidden') { showAlert('غير مصرّح: الدراسة للطاقم فقط.', 'error'); return; }
                throw new Error(d.error || 'فشل غير معروف');
            }
            var ins = await window.db.from('marketing_reports').insert([{ period_days: state.mkDays, stats: payload, report: d.report, model: d.model || null, created_by: state.user.id }]).select();
            if (ins.error) throw ins.error;
            await loadReports();
            renderReports();
            showAlert('اكتملت الدراسة', 'success');
            $('mk-ai').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (err) {
            console.error(err);
            showAlert('تعذّر إنشاء الدراسة: ' + errText(err), 'error');
        } finally {
            btn.disabled = false; label.textContent = 'أنشئ دراسة جديدة';
        }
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
        var P = state.properties;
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
            { v: state.inquiries.length, l: 'استفسارات واردة', i: 'fa-comments', t: 'tone-amber', go: 'dash-inq' },
            { v: state.categories.length, l: 'تصنيفات', i: 'fa-tags',      t: 'tone-violet', go: 'properties' },
            { v: activeAmen + ' / ' + state.amenities.length, l: 'خدمات مفعّلة', i: 'fa-list-check', t: 'tone-green', go: 'amenities' }
        ];
        if (!state.isAdmin) stats = stats.filter(function (s) { return s.go !== 'users' && s.go !== 'amenities'; });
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
        if (n.nolicense)  alerts.push({ k: 'nolicense', c: n.nolicense,  t: 'عقار متاح بلا رقم ترخيص إعلان — مطلوب نظاماً', i: 'fa-certificate' });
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
                '<span class="dash-txt"><b>' + esc(p.title) + '</b><small>' + esc(p.location || '') + '</small></span>' +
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
        var inq = state.inquiries.slice(0, 5);
        $('dash-inq').innerHTML = inq.length ? inq.map(function (q) {
            var ph = String(q.phone || '').replace(/[^\d]/g, '');
            var wa = ph ? (ph.indexOf('0') === 0 ? '966' + ph.slice(1) : ph) : '';
            return '<div class="dash-row static">' +
                '<span class="dash-thumb tone"><i class="fas fa-user"></i></span>' +
                '<span class="dash-txt"><b>' + esc(q.name) + ' <small dir="ltr">' + esc(q.phone) + '</small></b><small>' + esc(q.property_title || '') + (q.message ? ' · ' + esc(q.message) : '') + '</small></span>' +
                '<span class="dash-meta"><em>' + timeAgo(q.created_at) + '</em>' + (wa ? '<a class="wa-link" href="https://wa.me/' + wa + '" target="_blank" rel="noopener" aria-label="واتساب"><i class="fab fa-whatsapp"></i></a>' : '') + '</span></div>';
        }).join('') : '<div class="dash-empty">لا توجد استفسارات مسجّلة. زر الموقع ينقل الزائر إلى واتساب مباشرة.</div>';

        // التوزيع حسب التصنيف
        var counts = {};
        P.forEach(function (p) { var k = p.type || 'غير مصنف'; counts[k] = (counts[k] || 0) + 1; });
        var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
        var max = keys.length ? counts[keys[0]] : 1;
        $('dash-cats').innerHTML = keys.length ? keys.map(function (k) {
            var pct = P.length ? Math.round(counts[k] / P.length * 100) : 0;
            return '<button type="button" class="dash-bar" data-go="properties" data-cat="' + esc(k) + '">' +
                '<span class="dash-bar-head"><b>' + esc(k) + '</b><small>' + counts[k] + ' عقار · ' + pct + '%</small></span>' +
                '<span class="dash-bar-track"><i style="width:' + Math.round(counts[k] / max * 100) + '%"></i></span></button>';
        }).join('') : '<div class="dash-empty">لا توجد بيانات بعد</div>';
    }

    // الانتقال من الرئيسية إلى قسم مع فلتر
    function goFromDash(el) {
        var go = el.dataset.go;
        if (go === 'dash-inq' || go === 'dash-favs' || go === 'dash-shares') { $(go).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
        if (go === 'amenities' || go === 'users' || go === 'settings') { showSection(go); return; }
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
        state.categories.forEach(function (c) {
            var icon = c.icon && /^fa-[\w-]+$/.test(c.icon) ? c.icon : 'fa-tag';
            html += '<button type="button" class="category-chip' + (state.activeCat === c.name ? ' active' : '') + '" data-cat="' + esc(c.name) + '"><i class="fas ' + icon + '"></i> ' + esc(c.name) + '</button>';
        });
        box.innerHTML = html;
    }

    // التصنيف كأزرار اختيار (بدل القائمة المنسدلة) مع حقل مخفي يحمل القيمة
    function fillTypeSelect(selected) {
        var hidden = $('property-type');
        var cur = selected !== undefined ? selected : hidden.value;
        var list = state.categories.slice();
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
        pickMap = L.map('pick-map', { zoomControl: true, attributionControl: false }).setView([24.7136, 46.6753], 10);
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
        else if (pickMarker && pickMap) { pickMap.removeLayer(pickMarker); pickMarker = null; pickMap.setView([24.7136, 46.6753], 10); }
    }
    function updatePickCoords() {
        var lat = $('property-lat').value, lng = $('property-lng').value;
        var ok = lat && lng;
        $('pick-coords').innerHTML = ok ? '<i class="fas fa-map-pin"></i> ' + (+lat).toFixed(4) + ', ' + (+lng).toFixed(4) : '<i class="fas fa-map-pin"></i> لم يُحدد بعد';
        $('pick-coords').classList.toggle('ok', !!ok);
        $('pick-clear').hidden = !ok;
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
        hint.textContent = 'هذا ليس رابطاً. الصق رابط قوقل ماب من زر «مشاركة»، أو الإحداثيات مباشرة مثل 24.7136, 46.6753';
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
            markInvalid('property-category', !ca); if (!ca) errs.push('اختر نوع العملية: للبيع أو للإيجار');
            if (!$('property-code').value.trim() && ty) $('property-code').value = suggestCode(ty);
        } else if (n === 2) {
            var pr = $('property-price').value.trim(), ar = $('property-area').value, lo = $('property-location').value.trim(), ph = $('property-agent-phone').value.replace(/[^\d]/g, '');
            markInvalid('property-price', !pr); if (!pr) errs.push('اكتب السعر');
            markInvalid('property-area', !ar); if (!ar) errs.push('اكتب المساحة');
            markInvalid('property-location', !lo); if (!lo) errs.push('اكتب الحي والمدينة');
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
            ['الموقع', $('property-location').value.trim() + (lat && lng ? ' · محدد على الخريطة' : ' · <em>بلا إحداثيات (لن يظهر على الخريطة)</em>') + ($('maps-link').value.trim() ? ' · رابط قوقل ماب محفوظ' : '')],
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
        return state.properties.filter(function (p) {
            if (state.activeCat !== 'all' && p.type !== state.activeCat) return false;
            if (state.statusFilter !== 'all' && (p.status || 'available') !== state.statusFilter) return false;
            if (state.issueFilter && !propIssues(p)[state.issueFilter]) return false;
            if (!term) return true;
            return [p.title, p.code, p.location, p.type, p.category].some(function (f) {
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
        var msg = 'حذف «' + a.label + '» نهائياً؟' + (used ? '\n\nهذه الخدمة مستخدمة في ' + used + ' عقار وستختفي منها. إن أردت إخفاءها فقط فاستخدم زر التعطيل.' : '');
        if (!window.confirm(msg)) return;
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
        syncChoices();
        $('property-modal-title').textContent = 'إضافة عقار جديد';
        showStep(1);
        openModal('property-modal');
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
    }

    async function saveProperty() {
        if (state.saving) return;
        if (!validateAll()) return;

        var row = {
            title: $('property-title').value.trim(),
            code: $('property-code').value.trim(),
            type: $('property-type').value,
            category: $('property-category').value,
            status: $('property-status').value,
            price: (function (v) { var d = v.replace(/[,\s]/g, ''); return /^\d+$/.test(d) ? d : v; })($('property-price').value.trim()),
            area: parseInt($('property-area').value, 10) || 0,
            location: $('property-location').value.trim(),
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
        if (!window.confirm('هل تريد حذف «' + (p.title || p.code) + '» نهائياً؟')) return;
        try {
            var res = await window.db.from('properties').delete().eq('id', p.id).select();
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error('لم يتم الحذف — تحقق من صلاحيات (RLS) للأدمن');
            showAlert('تم حذف العقار', 'success');
            await loadProperties();
        } catch (err) {
            console.error(err);
            showAlert('تعذّر الحذف: ' + errText(err), 'error');
        }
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
            if (done) showAlert('تم رفع ' + done + (kind === 'image' ? ' صورة' : ' فيديو'), 'success');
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
        openModal('category-modal');
        setTimeout(function () { $('new-category-name').focus(); }, 60);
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
            closeModal('category-modal');
            await loadCategories();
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
        var prof = await window.db.from('profiles').select('role,full_name,phone').eq('id', session.user.id).maybeSingle();
        state.role = prof && prof.data ? prof.data.role : null;
        state.profile = prof && prof.data ? prof.data : {};
        state.isAdmin = state.role === 'admin';

        $('account-email').textContent = session.user.email || '—';
        $('account-role').textContent = state.role === 'admin' ? 'مدير' : state.role === 'agent' ? 'موظف (وكيل)' : (state.role || 'مستخدم');

        if (state.role !== 'admin' && state.role !== 'agent') {
            showAlert('هذه الصفحة للمدير والموظفين فقط', 'error');
            setTimeout(function () { window.location.replace('index.html'); }, 1200);
            return false;
        }
        applyRoleUI();
        return true;
    }

    // وضع الموظف: يرى عقاراته فقط، ولا يدير التصنيفات والخدمات والمستخدمين
    function applyRoleUI() {
        document.body.classList.toggle('role-agent', !state.isAdmin);
        if (!state.isAdmin) {
            document.querySelectorAll('.nav-item[data-section="amenities"], .nav-item[data-section="users"]').forEach(function (b) { b.hidden = true; });
            $('office-card').hidden = true;   // بيانات المنشأة للمدير فقط
            $('bottom-nav').style.setProperty('--nav-count', 4);
            $('mk-ai-btn').hidden = true;
            document.querySelectorAll('.quick-action-btn[data-action="add-category"], .quick-action-btn[data-action="add-amenity"]').forEach(function (b) { b.hidden = true; });
            $('add-category-btn').hidden = true;
            var sub = document.querySelector('.admin-subtitle'); if (sub) sub.textContent = 'لوحة الموظف';
        }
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
        // الشريط السفلي
        $('bottom-nav').addEventListener('click', function (e) {
            var b = e.target.closest('.nav-item');
            if (b) showSection(b.dataset.section);
        });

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
        $('mk-ai-btn').addEventListener('click', generateReport);
        $('section-marketing').addEventListener('click', function (e) {
            var an = e.target.closest('[data-analytics]'); if (an) { openAnalytics(an.dataset.analytics); return; }
            var cp = e.target.closest('[data-copy]'); if (cp) { try { navigator.clipboard.writeText(cp.dataset.copy); showAlert('نُسخ النص', 'success'); } catch (x) {} }
        });
        $('analytics-close-btn').addEventListener('click', function () { closeModal('analytics-modal'); });
        $('users-list').addEventListener('click', function (e) {
            var b = e.target.closest('[data-setrole]'); if (b) changeUserRole(b.dataset.uid, b.dataset.setrole);
        });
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
        ['property-title', 'property-price', 'property-area', 'property-location', 'property-agent-phone'].forEach(function (id) {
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
        $('cancel-property').addEventListener('click', function () { closeModal('property-modal'); });
        $('close-property-modal').addEventListener('click', function () { closeModal('property-modal'); });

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
        document.querySelectorAll('.modal').forEach(function (m) {
            m.addEventListener('mousedown', function (e) { if (e.target === m) closeModal(m.id); });
        });
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            document.querySelectorAll('.modal.active').forEach(function (m) { closeModal(m.id); });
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