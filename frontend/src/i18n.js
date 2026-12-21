import { isProse, protect, restore } from "./protect.js";

// [code, English name, native name]. "tanglish" is Tamil written in English letters.
export const LANGS = [
  ["en", "English", "English"], ["tanglish", "Tanglish", "Tanglish (Tamil in English letters)"],
  ["ta", "Tamil", "தமிழ்"], ["hi", "Hindi", "हिन्दी"], ["te", "Telugu", "తెలుగు"], ["ml", "Malayalam", "മലയാളം"], ["kn", "Kannada", "ಕನ್ನಡ"],
  ["bn", "Bengali", "বাংলা"], ["mr", "Marathi", "मराठी"], ["gu", "Gujarati", "ગુજરાતી"], ["pa", "Punjabi", "ਪੰਜਾਬੀ"], ["ur", "Urdu", "اردو"],
  ["or", "Odia", "ଓଡ଼ିଆ"], ["as", "Assamese", "অসমীয়া"], ["ne", "Nepali", "नेपाली"], ["si", "Sinhala", "සිංහල"], ["sa", "Sanskrit", "संस्कृतम्"],
  ["mai", "Maithili", "मैथिली"], ["bho", "Bhojpuri", "भोजपुरी"], ["doi", "Dogri", "डोगरी"], ["gom", "Konkani", "कोंकणी"],
  ["mni-Mtei", "Meiteilon (Manipuri)", "ꯃꯤꯇꯩꯂꯣꯟ"], ["lus", "Mizo", "Mizo ṭawng"], ["sd", "Sindhi", "سنڌي"],
  ["ar", "Arabic", "العربية"], ["he", "Hebrew", "עברית"], ["fa", "Persian", "فارسی"], ["ps", "Pashto", "پښتو"], ["ku", "Kurdish (Kurmanji)", "Kurdî"],
  ["ckb", "Kurdish (Sorani)", "کوردی"], ["tr", "Turkish", "Türkçe"], ["az", "Azerbaijani", "Azərbaycan"], ["hy", "Armenian", "Հայերեն"], ["ka", "Georgian", "ქართული"],
  ["kk", "Kazakh", "Қазақша"], ["uz", "Uzbek", "Oʻzbekcha"], ["ky", "Kyrgyz", "Кыргызча"], ["tg", "Tajik", "Тоҷикӣ"], ["tk", "Turkmen", "Türkmençe"],
  ["mn", "Mongolian", "Монгол"], ["ug", "Uyghur", "ئۇيغۇرچە"], ["tt", "Tatar", "Татарча"], ["dv", "Dhivehi", "ދިވެހި"],
  ["zh-CN", "Chinese (Simplified)", "简体中文"], ["zh-TW", "Chinese (Traditional)", "繁體中文"], ["ja", "Japanese", "日本語"], ["ko", "Korean", "한국어"],
  ["th", "Thai", "ไทย"], ["vi", "Vietnamese", "Tiếng Việt"], ["id", "Indonesian", "Bahasa Indonesia"], ["ms", "Malay", "Bahasa Melayu"], ["tl", "Filipino", "Filipino"],
  ["ceb", "Cebuano", "Cebuano"], ["ilo", "Ilocano", "Ilokano"], ["jv", "Javanese", "Basa Jawa"], ["su", "Sundanese", "Basa Sunda"], ["km", "Khmer", "ខ្មែរ"],
  ["lo", "Lao", "ພາສາລາວ"], ["my", "Myanmar (Burmese)", "မြန်မာ"],
  ["fr", "French", "Français"], ["es", "Spanish", "Español"], ["pt", "Portuguese", "Português"], ["de", "German", "Deutsch"], ["it", "Italian", "Italiano"],
  ["nl", "Dutch", "Nederlands"], ["sv", "Swedish", "Svenska"], ["no", "Norwegian", "Norsk"], ["da", "Danish", "Dansk"], ["fi", "Finnish", "Suomi"],
  ["is", "Icelandic", "Íslenska"], ["ga", "Irish", "Gaeilge"], ["gd", "Scots Gaelic", "Gàidhlig"], ["cy", "Welsh", "Cymraeg"], ["fy", "Frisian", "Frysk"],
  ["lb", "Luxembourgish", "Lëtzebuergesch"], ["ca", "Catalan", "Català"], ["eu", "Basque", "Euskara"], ["gl", "Galician", "Galego"], ["co", "Corsican", "Corsu"],
  ["mt", "Maltese", "Malti"], ["pl", "Polish", "Polski"], ["cs", "Czech", "Čeština"], ["sk", "Slovak", "Slovenčina"], ["sl", "Slovenian", "Slovenščina"],
  ["hr", "Croatian", "Hrvatski"], ["sr", "Serbian", "Српски"], ["bs", "Bosnian", "Bosanski"], ["mk", "Macedonian", "Македонски"], ["bg", "Bulgarian", "Български"],
  ["ro", "Romanian", "Română"], ["hu", "Hungarian", "Magyar"], ["sq", "Albanian", "Shqip"], ["el", "Greek", "Ελληνικά"], ["ru", "Russian", "Русский"],
  ["uk", "Ukrainian", "Українська"], ["be", "Belarusian", "Беларуская"], ["et", "Estonian", "Eesti"], ["lv", "Latvian", "Latviešu"], ["lt", "Lithuanian", "Lietuvių"],
  ["yi", "Yiddish", "ייִדיש"], ["la", "Latin", "Latina"], ["eo", "Esperanto", "Esperanto"],
  ["af", "Afrikaans", "Afrikaans"], ["sw", "Swahili", "Kiswahili"], ["am", "Amharic", "አማርኛ"], ["ti", "Tigrinya", "ትግርኛ"], ["so", "Somali", "Soomaali"],
  ["om", "Oromo", "Afaan Oromoo"], ["ha", "Hausa", "Hausa"], ["yo", "Yoruba", "Yorùbá"], ["ig", "Igbo", "Igbo"], ["zu", "Zulu", "isiZulu"], ["xh", "Xhosa", "isiXhosa"],
  ["st", "Sesotho", "Sesotho"], ["sn", "Shona", "chiShona"], ["ny", "Chichewa", "Chichewa"], ["rw", "Kinyarwanda", "Kinyarwanda"], ["lg", "Luganda", "Luganda"],
  ["ln", "Lingala", "Lingála"], ["mg", "Malagasy", "Malagasy"], ["nso", "Sepedi", "Sepedi"], ["ts", "Tsonga", "Xitsonga"], ["ak", "Twi", "Twi"], ["ee", "Ewe", "Eʋegbe"],
  ["bm", "Bambara", "Bamanankan"], ["kri", "Krio", "Krio"],
  ["sm", "Samoan", "Gagana Samoa"], ["haw", "Hawaiian", "ʻŌlelo Hawaiʻi"], ["mi", "Maori", "Te Reo Māori"], ["gn", "Guarani", "Avañe'ẽ"], ["qu", "Quechua", "Runasimi"],
  ["ay", "Aymara", "Aymar aru"], ["ht", "Haitian Creole", "Kreyòl Ayisyen"], ["hmn", "Hmong", "Hmoob"],
];
export const POPULAR = ["ta", "hi", "te", "ml", "kn", "bn", "mr", "gu", "pa", "ur", "ar", "fr", "es", "de", "zh-CN", "ja", "ko", "ru", "pt", "id"];

const BASE = import.meta.env.VITE_API_URL || "";
const RTL = new Set(["ar", "he", "fa", "ur", "ps", "sd", "ug", "yi", "dv", "ckb"]);
const SKIP = "script,style,noscript,textarea,code,pre,svg,option,[translate=no],.notranslate,.mono";
const ATTRS = ["placeholder", "title", "aria-label"];
const LS = "so:tr2:";

const S = {
  lang: "en", obs: null, timer: null, running: false, again: false, pending: 0, error: null,
  nodes: new Set(), orig: new WeakMap(), shown: new WeakMap(), attrEls: new Set(), attrs: new WeakMap(), cache: new Map(),
};
const subs = new Set();
const emit = () => subs.forEach((f) => f({ lang: S.lang, pending: S.pending, error: S.error }));
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const getLang = () => S.lang;
const root = () => document.getElementById("root");

// What to translate: "auto" (Tanglish changes paragraphs and news only, other languages change everything), "all", or "prose".
export const getScope = () => { try { return localStorage.getItem("so:trscope") || "auto"; } catch { return "auto"; } };
const proseOnly = () => { const v = getScope(); return v === "prose" || (v === "auto" && S.lang === "tanglish"); };
export function setScope(v) {
  try { localStorage.setItem("so:trscope", v); } catch { /* ignore */ }
  if (S.lang !== "en") setLanguage(S.lang);
}

function loadCache(lang) {
  try { S.cache = new Map(Object.entries(JSON.parse(localStorage.getItem(LS + lang) || "{}"))); } catch { S.cache = new Map(); }
}
let saveT = null;
function saveCache() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try {
      while (S.cache.size > 4000) S.cache.delete(S.cache.keys().next().value);
      localStorage.setItem(LS + S.lang, JSON.stringify(Object.fromEntries(S.cache)));
      const keys = Object.keys(localStorage).filter((k) => k.startsWith(LS));
      if (keys.length > 6) keys.filter((k) => k !== LS + S.lang).slice(0, keys.length - 6).forEach((k) => localStorage.removeItem(k));
    } catch { /* storage full */ }
  }, 800);
}

const eligible = (t) => /\p{L}/u.test(t) && t.trim().length >= 2 && !/^[A-Z0-9.^=&\-/ ]{1,14}$/.test(t.trim());

// Finds every visible piece of text (and placeholder/title attributes) that still needs translating.
function collect(el) {
  const prose = proseOnly();
  const items = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement;
    if (!p || p.closest(SKIP)) continue;
    const cur = n.data;
    if (S.shown.get(n) === cur) continue; // already translated
    if (!eligible(cur) || (prose && !isProse(cur))) continue;
    S.orig.set(n, cur);
    items.push({ node: n, text: cur });
  }
  if (!prose) {
    el.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(",")).forEach((e) => {
      if (e.closest(SKIP)) return;
      ATTRS.forEach((a) => {
        const cur = e.getAttribute(a);
        if (!cur || !eligible(cur)) return;
        const rec = S.attrs.get(e)?.[a];
        if (rec && rec.shown === cur) return;
        items.push({ el: e, attr: a, text: cur });
      });
    });
  }
  return items;
}

async function fetchBatch(lang, texts) {
  const r = await fetch(`${BASE}/api/translate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang, texts }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText);
  return (await r.json()).texts;
}

async function ensure(lang, texts) {
  const need = texts.filter((t) => !S.cache.has(t));
  if (!need.length) return;
  const chunks = [];
  let cur = [], len = 0;
  for (const t of need) {
    if (cur.length >= 50 || len + t.length > 5000) { chunks.push(cur); cur = []; len = 0; }
    cur.push(t); len += t.length;
  }
  if (cur.length) chunks.push(cur);
  S.pending += need.length; emit();
  let i = 0;
  const worker = async () => {
    while (i < chunks.length) {
      const ch = chunks[i++];
      try {
        const out = await fetchBatch(lang, ch);
        if (S.lang === lang) { out.forEach((tr, k) => tr && S.cache.set(ch[k], tr)); S.error = null; }
      } catch (e) { S.error = e.message; }
      S.pending = Math.max(0, S.pending - ch.length); emit();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  saveCache();
}

function watch(on) {
  if (!S.obs) S.obs = new MutationObserver(() => schedule());
  if (on && root()) S.obs.observe(root(), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  else S.obs.disconnect();
}

function apply(items) {
  watch(false); // our own edits must not trigger another scan
  for (const it of items) {
    const tr0 = S.cache.get(it.prep.p);
    if (!tr0) continue;
    const tr = restore(tr0, it.prep.terms); // puts names such as Gemini back; null means a name got lost, so keep the English
    if (!tr) continue;
    const val = it.text.match(/^\s*/)[0] + tr + it.text.match(/\s*$/)[0];
    if (it.node) {
      if (!it.node.isConnected || it.node.data !== it.text) continue;
      it.node.data = val; S.shown.set(it.node, val); S.nodes.add(it.node);
    } else {
      if (!it.el.isConnected || it.el.getAttribute(it.attr) !== it.text) continue;
      const rec = S.attrs.get(it.el) || {};
      rec[it.attr] = { orig: it.text, shown: val };
      S.attrs.set(it.el, rec); S.attrEls.add(it.el);
      it.el.setAttribute(it.attr, val);
    }
  }
  watch(true);
}

function restoreAll() {
  watch(false);
  S.nodes.forEach((n) => { if (n.isConnected && n.data === S.shown.get(n)) n.data = S.orig.get(n); S.shown.delete(n); });
  S.nodes.clear();
  S.attrEls.forEach((e) => {
    const rec = S.attrs.get(e) || {};
    Object.entries(rec).forEach(([a, r]) => { if (e.isConnected && e.getAttribute(a) === r.shown) e.setAttribute(a, r.orig); });
    S.attrs.delete(e);
  });
  S.attrEls.clear();
}

async function run() {
  if (S.lang === "en" || !root()) return;
  if (S.running) { S.again = true; return; }
  S.running = true;
  const lang = S.lang;
  try {
    const items = collect(root());
    if (items.length) {
      const prepared = new Map();
      items.forEach((i) => {
        const core = i.text.trim();
        if (!prepared.has(core)) prepared.set(core, protect(core));
        i.prep = prepared.get(core);
      });
      await ensure(lang, [...new Set([...prepared.values()].map((v) => v.p))]);
      if (S.lang === lang) apply(items);
    }
  } finally {
    S.running = false;
    if (S.again) { S.again = false; schedule(); }
  }
}

function schedule() {
  clearTimeout(S.timer);
  S.timer = setTimeout(run, 250);
}

export function setLanguage(code) {
  if (!LANGS.some((l) => l[0] === code)) return;
  restoreAll();
  S.lang = code; S.error = null; S.pending = 0;
  try { localStorage.setItem("so:lang", code); } catch { /* ignore */ }
  const base = code === "tanglish" ? "ta" : code;
  document.documentElement.lang = code === "tanglish" ? "ta-Latn" : base;
  document.documentElement.dir = RTL.has(base) ? "rtl" : "ltr";
  if (code === "en") { watch(false); emit(); return; }
  loadCache(code);
  watch(true);
  emit();
  schedule();
}

export const retry = () => { S.error = null; emit(); schedule(); };

export function initTranslator() {
  let code = "en";
  try { code = localStorage.getItem("so:lang") || "en"; } catch { /* ignore */ }
  if (code !== "en") setTimeout(() => setLanguage(code), 300);
}
