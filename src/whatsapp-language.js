// Language and intent helpers for WhatsApp AI replies. Pure functions, no I/O.
//
// detectLanguage tells the four languages we support apart, so the reply matches the customer:
//   ar        Arabic script without Urdu-only letters
//   ur        Arabic script with Urdu-only letters (ٹ ڈ ڑ ں ے ہ ک ی گ پ چ ژ ...)
//   roman_ur  Urdu written in Latin letters ("mujhe 2 biryani chahiye")
//   en        other Latin text
// Anything else returns null and the AI simply mirrors the customer's language.

const ARABIC_SCRIPT = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g;
// Letters used by Urdu but not by standard Arabic.
const URDU_ONLY = /[ٹڈڑںھہۃیےۓکگپچژ]/g;
// Letters used by Arabic but not normally by Urdu.
const ARABIC_ONLY = /[ةكيى]/g;
const LATIN = /[A-Za-z]/g;
// Frequent Roman Urdu words; English rarely uses them as whole words.
// Words that are also common English ("main", "do", "ham", "band") are deliberately left out.
const ENGLISH = new Set(('the a an is are am was were be i you we they he she it my your our this that these those '
  + 'do does did have has had can could would will should may please want need like get give send show tell '
  + 'what which who when where why how much many any some there here and or but with without for to of in on at from '
  + 'yes no ok okay thanks thank hi hello hey good morning evening order menu price delivery pickup table book booking '
  + 'today tomorrow tonight now time open close closed cost total pay payment cash card').split(' '));
const ROMAN_URDU = new Set(('hai hain hy kya kia kyun mujhe mujhy muje mera meri mere hum aap apka apki tum chahiye chahye chaiye chahiay '
  + 'karo karna kardo krdo kro karein krein kitna kitne kitni kab kahan kaise kese kaisa nahi nahin nhi haan ji jee bhai bhi '
  + 'acha accha achha theek thik shukriya shukria meherbani mein ke ki ka ko se wala wali waly abhi jaldi dena dedo bhej bhejo '
  + 'batao bataein btao khana bhook assalam walaikum aoa khuda hafiz yaar wapis '
  // Common short spellings in Pakistani chats ("Menu ma kia ha", "mje koi acha sa menu btao").
  + 'ha hn ma mai mje mjhe mujy mjy ap apko aapko apne kr kar krna krain krwa krwana krwao karwana '
  + 'kuch koi sa si bht bohat bahut zaroor thek tha thi rha rhi raha rahi hoga hogi skta skti sakta sakti '
  + 'kon kaun konsa konsi wo woh ye yeh iska uska iski uski liye lye sath saath dikhao dikha bta btain btaen bataen '
  + 'chahta chahti chaiye chaye kesa kesi kitny kidhar kidhr idhar udhar aaj kal parson kitnay paisay paise rupay rupees').split(' '));

export function detectLanguage(text) {
  const s = String(text ?? '').slice(0, 2000);
  const arabicScript = (s.match(ARABIC_SCRIPT) || []).length;
  const latin = (s.match(LATIN) || []).length;
  if (arabicScript >= 2 && arabicScript >= latin) {
    const urdu = (s.match(URDU_ONLY) || []).length, arabic = (s.match(ARABIC_ONLY) || []).length;
    return urdu > arabic ? 'ur' : 'ar';
  }
  if (latin < 2) return null;
  const words = s.toLowerCase().match(/[a-z]+/g) || [];
  const roman = words.filter(w => ROMAN_URDU.has(w)).length;
  if (roman >= 2 || (roman === 1 && words.length <= 4)) return 'roman_ur';
  // Only call it English when it reads like English; other Latin-script languages (Punjabi or Pashto in
  // Latin letters, French, ...) return null so the AI simply mirrors the customer.
  const english = words.filter(w => ENGLISH.has(w)).length;
  return english >= Math.max(1, Math.ceil(words.length * 0.3)) ? 'en' : null;
}

const NAMES = { ar: 'Arabic', ur: 'Urdu (Urdu script)', roman_ur: 'Roman Urdu (Urdu written in English letters, like "aap ka order")', en: 'English' };
/** One sentence for the AI system prompt. Empty when the language is unknown. */
export function languageRule(language) {
  const any = ' Always reply in the language the customer is using, whatever it is; if the customer asks you to use another language, switch to it.';
  return NAMES[language] ? ' The customer is writing in ' + NAMES[language] + '; reply in the same language and script, unless they ask for another language.' : any;
}

/** The customer's language for this reply: short replies like "1", "Yes" or "Order it" keep the
 *  language of the conversation instead of switching it to English. history: [{role, content}] oldest first. */
export function conversationLanguage(text, history = []) {
  const now = detectLanguage(text);
  const words = (String(text ?? '').toLowerCase().match(/[a-z\u0600-\u06ff]+/g) || []).length;
  if (now && !(now === 'en' && words <= 3)) return now;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i]?.role !== 'user') continue;
    const earlier = detectLanguage(history[i].content);
    if (earlier && earlier !== 'en') return earlier;
    if (earlier === 'en' && (String(history[i].content).match(/[a-z]+/gi) || []).length > 3) return 'en';
  }
  return now;
}

// ---- Consent (opt-out / opt-in) ----
const norm = text => String(text ?? '').trim().toLowerCase().replace(/[.!؟?،,]+$/g, '').replace(/\s+/g, ' ');
const STOP_WORDS = new Set(['stop', 'stop all', 'unsubscribe', 'opt out', 'optout', 'cancel messages', 'band karo', 'bnd karo', 'band kro', 'bnd kro', 'band kar do', 'band kardo', 'band krdo', 'messages band karo', 'message band karo',
  'بند کرو', 'بند کریں', 'بند کر دو', 'میسج بند کرو', 'توقف', 'إيقاف', 'ايقاف', 'الغاء الاشتراك', 'إلغاء الاشتراك']);
const START_WORDS = new Set(['start', 'unstop', 'subscribe', 'opt in', 'optin', 'shuru karo', 'shuru kro', 'start karo', 'chalu karo', 'شروع کرو', 'شروع کریں', 'ابدأ', 'اشتراك']);
/** 'stop' | 'start' | null. Only an exact keyword counts, so "stop the onions" is a normal message. */
export function consentCommand(text) {
  const t = norm(text);
  if (STOP_WORDS.has(t)) return 'stop';
  if (START_WORDS.has(t)) return 'start';
  return null;
}

// ---- Asking for a person ----
const HUMAN = [/\b(talk|speak|chat) (to|with) (a |an )?(human|person|agent|staff|manager|someone|real person)\b/i, /\b(human|real person|live agent|customer (care|service|support))\b/i,
  /\b(insaan|insan|banda|bande|admin|manager|staff|owner|malik)\s+(se|sy|say)\s+(baat|bat|bt)\b/i, /\b(kisi|kissi)\s+(insaan|insan|bande|banday)\b/i,
  /انسان|کسی\s*بندے|مینیجر\s*سے\s*بات|موظف|شخص\s*حقيقي|خدمة\s*العملاء|مدير/];
export function asksForHuman(text) {
  const s = String(text ?? '').slice(0, 500);
  return HUMAN.some(re => re.test(s));
}

const REPLIES = {
  stop: { en: 'Done. You will not get automatic messages from us any more. Reply START to turn them back on.', roman_ur: 'Theek hai. Ab aap ko hamari taraf se automatic messages nahi aayenge. Dobara shuru karne ke liye START likhein.', ur: 'ٹھیک ہے۔ اب آپ کو ہماری طرف سے خودکار پیغامات نہیں آئیں گے۔ دوبارہ شروع کرنے کے لیے START لکھیں۔', ar: 'تم. لن تصلك رسائل تلقائية منا بعد الآن. أرسل START لإعادة تفعيلها.' },
  start: { en: 'Welcome back! Automatic replies are on again. How can we help?', roman_ur: 'Khush aamdeed! Automatic replies dobara on hain. Hum aap ki kya madad kar sakte hain?', ur: 'خوش آمدید! خودکار جوابات دوبارہ شروع ہیں۔ ہم آپ کی کیا مدد کر سکتے ہیں؟', ar: 'مرحبًا بعودتك! تم تفعيل الردود التلقائية. كيف يمكننا مساعدتك؟' },
  human: { en: 'Sure, a person from our team will reply to you here shortly.', roman_ur: 'Ji zaroor, hamari team ka koi member jaldi yahan aap ko jawab dega.', ur: 'جی ضرور، ہماری ٹیم کا کوئی فرد جلد یہاں آپ کو جواب دے گا۔', ar: 'بالتأكيد، سيرد عليك أحد أفراد فريقنا هنا قريبًا.' },
};
/** Fixed reply text in the customer's language (English when unknown). */
export function fixedReply(kind, language) {
  const set = REPLIES[kind];
  return set ? set[language] || set.en : '';
}
