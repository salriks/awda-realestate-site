// إعدادات الاتصال بـ Supabase
// من لوحة Supabase: Project Settings → API
//   Project URL  → SUPABASE_URL
//   anon / publishable key → SUPABASE_ANON_KEY   (لا تضع مفتاح service_role هنا أبداً)
const SUPABASE_URL = 'https://wzovcduriwjmmyuhsmaa.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Mo88GFyGlQtJG3KUdc63Hw_tWIhx-TI';

// إنشاء الاتصال وجعله متاحاً لكل الصفحات
window.db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
console.log("✅ تم توصيل السلك بقاعدة البيانات بنجاح!");