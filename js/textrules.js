// Written Nepali -> spoken Nepali, in the browser.
//
//   import { loadRules, normalize, sentences, explain } from "./textrules.js";
//   await loadRules("lexicon/");
//   normalize("भेट 7:30 PM मा छ, रु. १,२५० लिएर आउनुहोस्।")
//   -> "भेट बेलुकी साढे सात बजे छ, एक हजार दुई सय पचास रुपैयाँ लिएर आउनुहोस्।"
//
// This is a port of textnorm.py, english.py and lexicon/english_ne.py from the Python package
// eigenorbit_nepali_voice (rules of 1.0.3). test/textrules.test.mjs compares it with the answers of the Python package.
// No libraries. Our own code (EigenOrbit LLC), Apache-2.0.
//
// How a sentence travels:   clean -> web addresses -> abbreviations -> numbers -> Latin words -> endings -> punctuation

// ================================================================ small helpers

// Python counts whole characters, JavaScript counts 16-bit halves. These three count like Python.
const len = (s) => { let n = 0; for (const _ of s) n++; return n; };
const firstChars = (s, n) => (s.length <= n ? s : [...s].slice(0, n).join(""));
const lastChars = (s, n) => (s.length <= n ? s : [...s].slice(-n).join(""));

const words = (text) => text.trim().split(/\s+/);
const pairs = (text) => new Map(words(text).map((x) => x.split(":")));                             // "nu:नु ne:ने"
const table = (text) => new Map(text.trim().split(/\s*;\s*/).map((x) => x.split(" = ")));          // "km/h = ... ; m/s = ..."
const escapeRe = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
const longestFirst = (keys) => [...keys].sort((a, b) => b.length - a.length).map(escapeRe).join("|");

const SPACE = "\\t-\\r\\x1c- \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";    // what Python calls white space
const EDGES = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, "gu");
function strip(s, chars) {
  if (chars === undefined) return s.replace(EDGES, "");
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}
function stripEnd(s, chars) {
  let b = s.length;
  while (b && chars.includes(s[b - 1])) b--;
  return s.slice(0, b);
}
function splitOnce(s, mark) {
  const i = s.indexOf(mark);
  return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + mark.length)];
}

// The patterns below are written as in the Python file. This turns them into JavaScript ones that mean the same:
// in Python \d is a digit of any script, \w a letter or digit of any script, and "ignore case" lets i match İ and ı.
function re(source, flags = "g") {
  let s = source.replaceAll("\\d", "\\p{Nd}").replaceAll("\\D", "\\P{Nd}").replaceAll("\\w", "\\p{L}\\p{N}_");
  if (flags.includes("i")) s = s.replace(/i/gi, "[i\u0130\u0131]").replaceAll("a-z", "a-z\u0130\u0131");
  return new RegExp(s, flags + "u");
}

// Replace every match by fn(m). m is like a Python match: m[0], m[1]..., m.index, m.end, m.input, m.groups.
function sub(regex, fn, text) {
  return text.replace(regex, (...m) => {
    if (typeof m.at(-1) === "object") m.groups = m.pop();
    m.input = m.pop();
    m.index = m.pop();
    m.end = m.index + m[0].length;
    return fn(m);
  });
}

const DIGIT = /^\p{Nd}$/u;
// The value of a digit of any script: digits stand in runs of ten, so count how far this one is from the start of its run.
function digitValue(c) {
  if (c >= "0" && c <= "9") return Number(c);
  let n = 0;
  for (let p = c.codePointAt(0) - 1; DIGIT.test(String.fromCodePoint(p)); p--) n++;
  return n % 10;
}
const ascii = (s) => (/^[\d.]*$/.test(s) ? s : [...s].map((c) => (DIGIT.test(c) ? digitValue(c) : c)).join(""));
const int = (s) => Number(ascii(s));                                    // short numbers: hours, days, years
const big = (s) => BigInt(ascii(s.replaceAll(",", "")));                // any length, exact

// ================================================================ words for numbers

const NP = words(`
  शून्य एक दुई तीन चार पाँच छ सात आठ नौ दश एघार बाह्र तेह्र चौध पन्ध्र सोह्र सत्र अठार उन्नाइस बीस एक्काइस बाइस तेइस चौबीस पच्चीस छब्बीस सत्ताइस अट्ठाइस
  उनन्तीस तीस एकतीस बत्तीस तेत्तीस चौँतीस पैँतीस छत्तीस सैँतीस अठतीस उनन्चालीस चालीस एकचालीस बयालीस त्रिचालीस चवालीस पैँतालीस छयालीस सतचालीस अठचालीस
  उनन्चास पचास एकाउन्न बाउन्न त्रिपन्न चवन्न पचपन्न छपन्न सन्ताउन्न अन्ठाउन्न उनन्साठी साठी एकसट्ठी बयसट्ठी त्रिसट्ठी चौँसट्ठी पैँसट्ठी छयसट्ठी सतसट्ठी
  अठसट्ठी उनन्सत्तरी सत्तरी एकहत्तर बहत्तर त्रिहत्तर चौहत्तर पचहत्तर छयहत्तर सतहत्तर अठहत्तर उनासी असी एकासी बयासी त्रियासी चौरासी पचासी छयासी सतासी
  अठासी उनान्नब्बे नब्बे एकान्नब्बे बयान्नब्बे त्रियान्नब्बे चौरान्नब्बे पन्चान्नब्बे छयान्नब्बे सन्तान्नब्बे अन्ठान्नब्बे उनान्सय
`);                                             // 0 to 99
const SCALES = [[10n ** 17n, "शङ्ख"], [10n ** 15n, "पद्म"], [10n ** 13n, "नील"], [10n ** 11n, "खर्ब"], [10n ** 9n, "अर्ब"],
  [10n ** 7n, "करोड"], [10n ** 5n, "लाख"], [1000n, "हजार"], [100n, "सय"]];
const TOO_LONG = 10n ** 19n;
const EN = words(`जिरो वान टु थ्री फोर फाइभ सिक्स सेभेन एट नाइन टेन इलेभेन ट्वेल्भ थर्टिन फोर्टिन फिफ्टिन सिक्स्टिन सेभेन्टिन एटिन नाइन्टिन`);                                             // English 0 to 19
const EN_TENS = words(`- - ट्वेन्टी थर्टी फोर्टी फिफ्टी सिक्स्टी सेभेन्टी एटी नाइन्टी`);
const BS = words(`वैशाख जेठ असार साउन भदौ असोज कात्तिक मङ्सिर पुस माघ फागुन चैत`);                                             // Bikram Sambat months
const AD = words(`जनवरी फेब्रुअरी मार्च अप्रिल मे जुन जुलाई अगस्ट सेप्टेम्बर अक्टोबर नोभेम्बर डिसेम्बर`);
const BS_FORMS = "वैशाख|बैशाख|बैसाख|जेठ|जेष्ठ|ज्येष्ठ|असार|आषाढ|साउन|श्रावण|भदौ|भाद्र|असोज|आश्विन|कात्तिक|कार्तिक|मङ्सिर|मंसिर|मंगसिर|पुस|पौष|माघ|फागुन|फाल्गुण|फाल्गुन|चैत्र|चैत";
const AD_FORMS = "जनवरी|फेब्रुअरी|फेब्रुवरी|मार्च|अप्रिल|मे|जुन|जुलाई|अगस्ट|अगस्त|सेप्टेम्बर|सेप्टेम्वर|अक्टोबर|नोभेम्बर|डिसेम्बर";
const MONTHS = words("jan feb mar apr may jun jul aug sep oct nov dec");
const month = (name) => AD[MONTHS.indexOf(name.slice(0, 3).toLowerCase())] ?? name;

const MK = "\ue000";                    // an invisible mark after everything we rewrote; a spaced ending after it is joined on
const LET = "\\u0900-\\u0963\\u0970-\\u097F";                          // Devanagari letters and signs
const NL = "(?<![\\d.,:/\\-\\u0900-\\u0963\\u0970-\\u097FA-Za-z])";    // a number may start here
const NUM = "(?:\\d{1,3}(?:,\\d{2,3})+|\\d+)";
const ENDINGS = "हरूलाई|हरूको|हरूका|हरूले|हरूमा|हरू|हरुलाई|हरुको|हरुले|हरुमा|हरु|सँगै|सँग|संग|सम्मको|सम्मका|सम्ममा|सम्मै|सम्म|देखिको|देखिका|देखि|बाटै|बाट|"
  + "लाई|द्वारा|भन्दा|भित्र|तिरको|तिरै|तिर|पछिको|पछिका|पछि|अघिको|अघि|मै|मा|कै|को|का|की|ले|नै|मात्रै";
const SCALE_W = "सय|हजार|लाख|करोड|अर्ब|अरब|खर्ब";
const EN_SCALE = table(`
  k = हजार; thousand = हजार; lakh = लाख; lakhs = लाख; lac = लाख; crore = करोड; crores = करोड; million = मिलियन; mn = मिलियन; billion = बिलियन;
  bn = बिलियन; trillion = ट्रिलियन; arab = अर्ब; kharab = खर्ब
`);

const ABBR = table(`
  प्रा.डा. = प्राध्यापक डाक्टर; उ.म.न.पा. = उपमहानगरपालिका; म.न.पा. = महानगरपालिका; का.म.न.पा. = काठमाडौँ महानगरपालिका; गा.पा. = गाउँपालिका;
  न.पा. = नगरपालिका; गा.वि.स. = गाविस; प्रा.लि. = प्राइभेट लिमिटेड; प्रा. लि. = प्राइभेट लिमिटेड; वि.सं. = विक्रम संवत्; वि. सं. = विक्रम संवत्;
  वि.स. = विक्रम संवत्; बि.सं. = विक्रम संवत्; ई.सं. = इस्वी संवत्; ई. सं. = इस्वी संवत्; इ.सं. = इस्वी संवत्; ई.पू. = इसा पूर्व; ने.सं. = नेपाल संवत्;
  व.कि.मि. = वर्ग किलोमिटर; कि.मि. = किलोमिटर; कि.मी. = किलोमिटर; से.मि. = सेन्टिमिटर; से.मी. = सेन्टिमिटर; मि.मि. = मिलिमिटर; मि.लि. = मिलिलिटर;
  के.जी. = किलो; कि.ग्रा. = किलोग्राम; मि.ग्रा. = मिलिग्राम; ग्रा. = ग्राम; डा. = डाक्टर; डॉ. = डाक्टर; प्रा. = प्राध्यापक; इ. = इन्जिनियर;
  ई. = इन्जिनियर; अधि. = अधिवक्ता; श्री. = श्री; सुश्री. = सुश्री; स्व. = स्वर्गीय; नं. = नम्बर; न. = नम्बर; पृ. = पृष्ठ; फो.नं. = फोन नम्बर;
  फोन नं. = फोन नम्बर; आ.व. = आर्थिक वर्ष; आ. व. = आर्थिक वर्ष; लि. = लिमिटेड; क्र.सं. = क्रम सङ्ख्या; मो. = मोबाइल; रा.प. = राजपत्र; सा. = साझा;
  ए.एम. = AM; पी.एम. = PM; पि.एम. = PM
`);
const LATIN_ABBR = table(`
  dr. = डाक्टर; mr. = मिस्टर; mrs. = मिसेस; ms. = मिस; prof. = प्रोफेसर; er. = इन्जिनियर; no. = नम्बर; etc. = इत्यादि; a/c = एसी; vs. = भर्सेस;
  vs = भर्सेस; e.g. = जस्तै; i.e. = अर्थात्
`);

// Units after a number. Looked up as written first, then in small letters.
const U = table(`
  km/h = किलोमिटर प्रतिघण्टा; kmph = किलोमिटर प्रतिघण्टा; kph = किलोमिटर प्रतिघण्टा; km/s = किलोमिटर प्रतिसेकेन्ड; m/s = मिटर प्रतिसेकेन्ड;
  mph = माइल प्रतिघण्टा; km² = वर्ग किलोमिटर; km2 = वर्ग किलोमिटर; sq km = वर्ग किलोमिटर; m² = वर्ग मिटर; sq ft = वर्ग फिट; sqft = वर्ग फिट;
  m³ = घन मिटर; km = किलोमिटर; kms = किलोमिटर; m = मिटर; mtr = मिटर; meter = मिटर; meters = मिटर; metre = मिटर; metres = मिटर; cm = सेन्टिमिटर;
  mm = मिलिमिटर; ft = फिट; feet = फिट; inch = इन्च; inches = इन्च; mile = माइल; miles = माइल; kg = किलो; kgs = किलो; kilo = किलो; g = ग्राम; gm = ग्राम;
  gms = ग्राम; gram = ग्राम; grams = ग्राम; mg = मिलिग्राम; l = लिटर; L = लिटर; ltr = लिटर; litre = लिटर; liter = लिटर; litres = लिटर; liters = लिटर;
  ml = मिलिलिटर; mL = मिलिलिटर; °C = डिग्री सेल्सियस; ° C = डिग्री सेल्सियस; ℃ = डिग्री सेल्सियस; °c = डिग्री सेल्सियस; °F = डिग्री फरेनहाइट;
  ℉ = डिग्री फरेनहाइट; ° = डिग्री; % = प्रतिशत; ℅ = प्रतिशत; ٪ = प्रतिशत; percent = प्रतिशत; KB = केबी; MB = एमबी; GB = जीबी; TB = टीबी; kb = केबी;
  mb = एमबी; gb = जीबी; tb = टीबी; Mbps = एमबीपीएस; mbps = एमबीपीएस; Gbps = जीबीपीएस; Hz = हर्ज; kHz = किलोहर्ज; MHz = मेगाहर्ज; GHz = गिगाहर्ज; W = वाट;
  kW = किलोवाट; MW = मेगावाट; kWh = युनिट; V = भोल्ट; mAh = एमएएच; fps = एफपीएस; x = गुणा; X = गुणा; sec = सेकेन्ड; secs = सेकेन्ड; second = सेकेन्ड;
  seconds = सेकेन्ड; s = सेकेन्ड; min = मिनेट; mins = मिनेट; minute = मिनेट; minutes = मिनेट; hr = घण्टा; hrs = घण्टा; hour = घण्टा; hours = घण्टा;
  h = घण्टा; day = दिन; days = दिन; rupee = रुपैयाँ; rupees = रुपैयाँ; dollar = डलर; dollars = डलर; paisa = पैसा; cent = सेन्ट; cents = सेन्ट;
  euro = युरो; euros = युरो; pound = पाउन्ड; pounds = पाउन्ड; times = पटक; people = जना; week = हप्ता; weeks = हप्ता; month = महिना; months = महिना;
  year = वर्ष; years = वर्ष
`);
const URX = `(?:${longestFirst(U.keys())})`;
const unit = (u) => U.get(u) || U.get(u.toLowerCase()) || u;
const HALF_OK = "किलो|किलोग्राम|केजी|लिटर|घण्टा|घन्टा|कप|दिन|हप्ता|महिना|वर्ष|साल|लाख|करोड|अर्ब|हजार|सय|मिटर|किलोमिटर|फिट|इन्च|गुणा|चम्चा|गिलास|रोपनी|आना|तोला|माना|पाथी|मिनेट";                                          // "2.5 kilo" is अढाई किलो, "2.5 percent" is not
const HALF_UNIT = re(`^(?:${HALF_OK})$`, "");

/** 23 -> तेइस; 29164578 -> दुई करोड एकान्नब्बे लाख चौँसट्ठी हजार पाँच सय अठहत्तर. Takes a number or a BigInt. */
function card(n) {
  if (n >= 0 && n < 100) return NP[Number(n)];
  n = BigInt(n);
  if (n < 0n) return "माइनस " + card(-n);
  if (n >= TOO_LONG) return digits(String(n));
  const out = [];
  for (const [size, name] of SCALES) {
    if (n >= size) out.push(card(n / size) + " " + name);
    n %= size;
  }
  if (n) out.push(NP[Number(n)]);
  return out.join(" ");
}

/** Digit by digit; long codes get a short pause so that a listener can write them down. */
function digits(s, group = true) {
  const d = [...s].filter((c) => DIGIT.test(c)).map((c) => NP[digitValue(c)]), n = d.length;
  if (!group || n < 6) return d.join(" ");
  let cuts = { 6: [3], 7: [3], 8: [4], 9: [3, 6], 10: [4, 7] }[n];
  if (!cuts) { cuts = []; for (let i = 4; i < n - 1; i += 4) cuts.push(i); }
  return [...cuts, n].map((b, i) => d.slice(i ? cuts[i - 1] : 0, b).join(" ")).join(", ");
}

const FIRST_ORDINALS = { 1: "पहिलो", 2: "दोस्रो", 3: "तेस्रो", 4: "चौथो", 6: "छैटौँ", 9: "नवौँ", 100: "सयौँ" };
function ordinal(n) {
  const known = FIRST_ORDINALS[String(n)];
  if (known) return known;
  const w = card(n);
  return w + ("ािीुूेैोौ".includes(w.at(-1)) ? "औँ" : "ौँ");
}

/** 1990 is said "nineteen hundred ninety", 2024 "two thousand twenty-four". */
function year(y) {
  if (y >= 1100 && y <= 1999) return NP[Math.floor(y / 100)] + " सय" + (y % 100 ? " " + NP[y % 100] : "");
  return card(y);
}

/** Digits glued to Latin letters are said in English: 5G, A4, MP3, COVID-19, 4K, F-16. */
function enNum(s) {
  const c = [...s], n = int(s);
  if (c[0] === "0" && c.length > 1 || c.length > 4) return c.map((x) => EN[digitValue(x)]).join(" ");
  if (n < 20) return EN[n];
  if (n < 100) return EN_TENS[Math.floor(n / 10)] + (n % 10 ? " " + EN[n % 10] : "");
  if (n % 100 === 0 && n < 1000) return EN[n / 100] + " हन्ड्रेड";
  if (n < 1000) return EN[Math.floor(n / 100)] + " " + (n % 100 < 10 ? "ओ " + EN[n % 100] : enNum(String(n % 100)));
  const tail = c.slice(2).join("");
  return enNum(c.slice(0, 2).join("")) + " " + (tail !== "00" ? enNum(tail) : "हन्ड्रेड");
}

const GROUPED = re("^(?:\\d{1,2}(?:,\\d{2})*,\\d{3}|\\d{1,3}(?:,\\d{3})+)$", "");
/** "1,250", "3.2", "-5", "007" -> words. half: 2.5 may be अढाई, 3.5 साढे तीन. */
function number(s, half = false) {
  let neg = "";
  if ("-−–".includes(s.slice(0, 1))) { neg = "माइनस "; s = s.slice(1); }
  let [a, b] = splitOnce(s, ".");
  if (a.includes(",") && !GROUPED.test(a)) {                             // commas in odd places: read the parts
    return neg + a.split(",").filter(Boolean).map((x) => number(x)).join(", ") + (b ? " दशमलव " + digits(b, false) : "");
  }
  const raw = a.replaceAll(",", "") || "0";
  if (/^0+$/.test(b) && (half || b.length > 1)) b = "";                  // 5.00 is five
  if (b) {
    const whole = big(raw);
    if (half && b === "5") return neg + ({ 0: "आधा", 1: "डेढ", 2: "अढाई" }[String(whole)] || "साढे " + card(whole));
    return neg + card(whole) + " दशमलव " + digits(b, false);
  }
  const n = len(raw);
  if (!a.includes(",") && (n > 1 && raw[0] === "0" || n >= 11)) return neg + digits(raw);      // 007, account numbers
  return neg + card(big(raw));
}

const FRACTIONS = { "1/2": "आधा", "1/4": "एक चौथाइ", "3/4": "तीन चौथाइ", "1/3": "एक तिहाइ", "2/3": "दुई तिहाइ" };
function fraction(a, b, whole = 0) {
  const key = `${a}/${b}`;
  if (whole) {
    if (key === "1/2") return { 1: "डेढ", 2: "अढाई" }[whole] || "साढे " + card(whole);
    if (key === "1/4") return "सवा " + card(whole);
    if (key === "3/4") return "पौने " + card(whole + 1);
    return card(whole) + " " + fraction(a, b);
  }
  return FRACTIONS[key] || `${card(a)} बटा ${card(b)}`;
}

// ================================================================ clock times, money, dates

const DAYPART = "बिहान|बिहानै|बिहानको|दिउँसो|दिउँसोको|साँझ|साँझको|बेलुका|बेलुकी|बेलुकाको|राति|रातको|राती|मध्यान्ह|मध्यरात|सबेरै|भोलिपल्ट बिहान";
const DAYPARTS = DAYPART.split("|");
const dayPart = (h) => (h < 4 || h >= 20 ? "राति" : h < 12 ? "बिहान" : h < 16 ? "दिउँसो" : "बेलुकी");

/** 7:30 PM -> बेलुकी साढे सात बजे. end is a case ending; saidPart: the text already says morning or evening. */
function clock(h, m, ap = "", end = "", saidPart = false, bare = false) {
  ap = ap.toLowerCase().replace(/[. ]/g, "");
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  const pre = (ap || h > 12 || h === 0) && !saidPart ? dayPart(h % 24) + " " : "";
  const h12 = h % 12 || 12;
  let s;
  if (m === 0) s = NP[h12] + " बजे";
  else if (m === 15) s = `सवा ${NP[h12]} बजे`;
  else if (m === 30) s = ({ 1: "डेढ", 2: "अढाई" }[h12] || "साढे " + NP[h12]) + " बजे";
  else if (m === 45) s = `पौने ${NP[h12 % 12 + 1]} बजे`;
  else return `${pre}${NP[h12]} बजेर ${NP[m]} मिनेट` + ((end === "" || end === "मा") && !bare ? "मा" : end);
  return pre + s + (end === "मा" ? "" : end);
}

const AP = "(a\\.?\\s?m\\.?|p\\.?\\s?m\\.?)(?![A-Za-z])";
const CODEW = String.raw`(?:OTP|PIN|CVV|code|password|passcode|ID|ओटीपी|ओ\.टी\.पी\.|पिन|कोड|पासवर्ड|आईडी|आइडी|खाता नम्बर|खाता नं\.?|account number|account no\.?|a/c|फोन नम्बर|फोन नं\.?|मोबाइल नम्बर|कोठा नम्बर|कोठा नं\.?|room number|room no\.?|ट्र्याकिङ नम्बर|नागरिकता नम्बर|नागरिकता नं\.?|दर्ता नम्बर)`;
const CUR = table(`
  रु = रुपैयाँ; रू = रुपैयाँ; rs = रुपैयाँ; npr = रुपैयाँ; nrs = रुपैयाँ; रुपैयाँ = रुपैयाँ; रुपियाँ = रुपैयाँ; ₹ = भारतीय रुपैयाँ; inr = भारतीय रुपैयाँ;
  irs = भारतीय रुपैयाँ; भारु = भारतीय रुपैयाँ; $ = डलर; us$ = डलर; usd = डलर; € = युरो; eur = युरो; £ = पाउन्ड; gbp = पाउन्ड; ¥ = येन; jpy = येन;
  aud = अस्ट्रेलियन डलर; ₨ = रुपैयाँ
`);
const CURRX = String.raw`(रुपैयाँ|रुपियाँ|भारु|रु|रू|nrs|irs|rs|npr|inr|us\$|usd|eur|gbp|jpy|aud|\$|₹|€|£|¥|₨)`;
const SUB = table(`रुपैयाँ = पैसा; भारतीय रुपैयाँ = पैसा; डलर = सेन्ट; अस्ट्रेलियन डलर = सेन्ट; युरो = सेन्ट; पाउन्ड = पेन्स`);

const scaleWord = (w) => (w ? EN_SCALE.get(w.toLowerCase()) ?? w.replaceAll("अरब", "अर्ब") : "");
const currency = (c) => CUR.get(c.toLowerCase()) ?? c;

/** Rs 12.50 -> बाह्र रुपैयाँ पचास पैसा; $3 million -> तीन मिलियन डलर. */
function amount(n, scale, cur) {
  const [a, b] = splitOnce(n, "."), c = currency(cur);
  if (scale) return `${number(n, true)} ${scaleWord(scale)} ${c}`;
  if (b && len(b) <= 2 && SUB.has(c)) {
    const p = int(len(b) === 1 ? b + "0" : b), r = big(a);
    if (!p) return `${number(a)} ${c}`;
    return (r ? `${card(r)} ${c} ` : "") + `${NP[p]} ${SUB.get(c)}`;
  }
  return `${number(n)} ${c}`;
}

/** 8-12 -> आठदेखि बाह्र; 2-3 -> दुई तीन, the way small guesses are said. */
function range(a, b, half = false) {
  const x = number(a, half), y = number(b, half), ab = a + b;
  if (!ab.includes(".") && !ab.includes(",") && big(b) === big(a) + 1n && big(b) <= 10n) return `${x} ${y}`;
  return int(b.replaceAll(",", "")) > int(a.replaceAll(",", "")) ? `${x}देखि ${y}` : `${x} ${y}`;
}

/** Numeric date. Years from 2040 are Bikram Sambat, earlier ones AD, unless an era is written. */
function date(era, y, m, d, end, raw) {
  const e = era ? (/वि|बि|B/.test(era) ? "bs" : "ad") : "";
  y = int(y); m = int(m); d = int(d); end = end || "";
  const bs = e === "bs" || (e !== "ad" && y >= 2040);
  if (m < 1 || m > 12 || d < 1 || d > (bs ? 32 : 31)) return raw;
  const said = bs ? `${year(y)} साल ${BS[m - 1]} ${NP[d]} गते` : `${year(y)} ${AD[m - 1]} ${NP[d]} तारिख`;
  return ({ bs: "विक्रम संवत् ", ad: "सन् " }[e] || "") + said + (bs && end === "मा" ? "" : end) + MK;
}

function time(m) {
  const g = m.groups, pre = g.pre || "", h = int(g.h), mi = int(g.m), ap = g.ap || "", baje = g.b || "";
  if (h > 24) return m[0];
  if (g.s && !ap && !baje) {                                             // 1:20:35 is a length of time
    const sec = int(g.s);
    return pre + [h && card(h) + " घण्टा", mi && NP[mi] + " मिनेट", sec && NP[sec] + " सेकेन्ड"].filter(Boolean).join(" ") + (g.e2 || "") + MK;
  }
  if (["बज्यो", "बज्न", "बज्दा", "बजेर"].includes(baje)) {
    const s = clock(h, mi, ap, "", Boolean(pre), true);
    return pre + (s.endsWith("बजे") ? s.slice(0, -3) + baje : s + (baje === "बज्यो" ? " भयो" : "")) + MK;
  }
  return pre + clock(h, mi, ap, g.e1 || g.e2 || "", Boolean(pre)) + MK;
}

function timeRange(m) {
  const [, p1 = "", hour1, m1, ap1 = "", b1, p2 = "", hour2, m2, a2 = "", bj, end = ""] = m;
  const h1 = int(hour1), h2 = int(hour2);
  if (h1 > 24 || h2 > 24 || !(m1 || m2 || ap1 || a2 || bj)) return m[0];
  if (!(m1 || m2 || ap1 || a2)) return `${p1}${NP[h1]}${b1 ? " बजे" : ""}देखि ${p2}${NP[h2]} बजे${end}` + MK;
  const a1 = ap1 || (a2 && h1 % 12 <= h2 % 12 ? a2 : a2.toLowerCase().startsWith("p") ? "am" : a2);      // 9-5 PM starts in the morning
  const c1 = clock(h1, int(m1 || "0"), a1, "देखि", Boolean(p1), true);
  let c2 = clock(h2, int(m2 || "0"), a2, ["", "मा", "सम्म"].includes(end) ? "सम्म" : "सम्म" + end, Boolean(p2), true);
  const part = c1.split(" ")[0];
  if (part === c2.split(" ")[0] && DAYPARTS.includes(part)) c2 = splitOnce(c2, " ")[1];                    // say "evening" once
  return p1 + c1 + " " + p2 + c2 + MK;
}

function shortOrdinal(m) {                                              // ५औँ, ३रो, ३री, ३रा
  const n = big(m[1]), s = ordinal(n);
  if (n <= 4n && /[लरथ]ी$/.test(m[0])) return s.slice(0, -1) + "ी" + MK;
  if (n <= 4n && /[लरथ]ा$/.test(m[0])) return s.slice(0, -1) + "ा" + MK;
  return s + MK;
}
function withUnit(n, gap, u, raw) {
  if (u === "G" || u === "D" || (u === "X" && gap)) return raw;
  const w = unit(u);
  return number(n, HALF_UNIT.test(w)) + " " + w + MK;
}

// ================================================================ first pass: tidy what was typed

const BOL = "(?<![^\\n])";                                              // the beginning of a line
const NATIVE_DIGIT = /[\u0966-\u096F]/g;
const ODD_SPACE = /[\u00A0\u202F\u2009]/g, INVISIBLE = /[\u200B\uFEFF\u00AD\u2060]/g, HYPHENS = /[\u2212\u2010-\u2012]/g;
// Control codes, private and unassigned characters. The list of assigned ones is the browser's: Python 3.11 knows Unicode 14 (2021),
// so a sign that is newer than that (a 2022 emoji) disappears there and is treated as a sign here.
const NOT_TEXT = /(?![\n\t])[\p{Cc}\p{Co}\p{Cs}\p{Cn}]/gu;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u20E3\u{E0000}-\u{E007F}]/gu;
const HEADING = re(`${BOL}\\s{0,3}#{1,6}\\s+`), STAR = re("(?<![\\w*])\\*(\\S[^*\\n]*\\S|\\S)\\*(?![\\w*])");
const BULLET = re(`${BOL}\\s*(?:[-*•▪◦‣·]|–)\\s+`), LIST_NUMBER = re(`${BOL}\\s*(\\d{1,2})[.)]\\s+`);
const VULGAR = [["½", "1/2"], ["¼", "1/4"], ["¾", "3/4"], ["⅓", "1/3"], ["⅔", "2/3"]].map(([a, b]) => [re(`(\\d)\\s*${a}`), a, b]);
const BAR_AFTER_LETTER = re(`([${LET}])[|]`);
const DUHKHA = re(`(?<![${LET}])(दु|नि|पुन|अन्त|प्रात|अध|अत|मन|तप|यश|बहि|चतु|छन्द|शिर|वय|रज|तेज):(?=[\\u0915-\\u0939])`);
const VISARGA = re("(पुन|अत|क्रमश|स्वत|प्राय|विशेषत|मुख्यत|सामान्यत|अन्तत|मूलत|वस्तुत|सम्भवत):(?=\\s)");

function clean(t) {
  t = t.normalize("NFC").replace(NATIVE_DIGIT, (c) => String(c.charCodeAt(0) - 0x966));
  t = t.replace(ODD_SPACE, " ").replace(INVISIBLE, "").replace(HYPHENS, "-").replaceAll("\u2044", "/").replaceAll("\u0965", "।");
  t = t.replaceAll("\u0130", "I").replaceAll("\u0131", "i").replaceAll("\u017F", "s");
  t = t.replace(NOT_TEXT, "");
  t = sub(/[0-9][0-9,]{599,}/gu, (m) => digits(m[0]), t);                                                   // longer than Python turns into a number
  t = t.replace(/```[^]*?```/gu, " ").replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/gu, "$1");                    // code blocks, links
  t = t.replace(HEADING, "").replace(/\*\*|__|~~|`/gu, "").replace(STAR, "$1");
  t = t.replace(BULLET, "");
  t = sub(LIST_NUMBER, (m) => card(int(m[1])) + ", ", t);
  t = t.replace(EMOJI, " ").replaceAll("ॐ", "ओम्");
  for (const [regex, sign, plain] of VULGAR) t = t.replace(regex, "$1 " + plain).replaceAll(sign, plain);
  t = t.replace(BAR_AFTER_LETTER, "$1।").replace(/\s[|]\s*/gu, "। ");
  t = t.replace(DUHKHA, "$1ः").replace(VISARGA, "$1ः");                                                  // दु:ख typed with a colon
  t = t.replace(/([^\s।?!,;:.\-–—])[ \t]*\n+/gu, "$1। ");                                                // a new line ends a sentence
  return strip(t.replace(/\s+/gu, " "));
}

// ================================================================ web addresses and abbreviations

const URL_RX = re(String.raw`(?<![A-Za-z\d@])(?:https?://[^\s,।]+|www\.[^\s,।]+|[\w.\-]+@[\w\-]+(?:\.[A-Za-z]+)+|[A-Za-z][\w\-]*(?:\.[A-Za-z][\w\-]*)*\.(?:com|org|net|edu|gov|io|ai|np|in|co|app|dev)(?:\.np)?(?:/[^\s,।]*)?)(?![A-Za-z])`, "gi");
const URL_START = re("^https?://", "i"), URL_BITS = re("[A-Za-z]+|\\d+|[.@/\\-_:]");
const URL_SIGNS = table(". = डट; @ = एट; / = स्ल्यास; - = ड्यास; _ = अन्डरस्कोर; : = कोलन");

function webAddresses(t) {
  return sub(URL_RX, (m) => {
    const s = stripEnd(m[0].replace(URL_START, ""), "/").split("?")[0].split("#")[0];
    return (s.match(URL_BITS) ?? []).map((x) => URL_SIGNS.get(x) ?? x).join(" ") + MK;
  }, t);
}

const ABBR_RX = re(`(?<![${LET}.\\u200c\\u200d])(${longestFirst(ABBR.keys())})(?=(\\s*)(.?))`);
const ABBR_NEED_NUMBER = new Set(["इ.", "ई.", "न.", "सा.", "मो.", "अधि."]);
const DIGIT_OR_NEPALI = /^[\u0900-\u097F\p{Nd}²³¹\u1369-\u1371\u19DA⁰⁴-⁹₀-₉①-⑨⑴-⑼⒈-⒐⓪⓵-⓽⓿❶-❾➀-➈➊-➒\u{10A40}-\u{10A43}\u{10E60}-\u{10E68}\u{11052}-\u{1105A}\u{1F100}-\u{1F10A}]$/u;
const SPACED_ENDING = re(`^\\s+(?:${ENDINGS})(?![${LET}])`, ""), ENDING_HERE = re(`^(?:${ENDINGS})(?![${LET}])`, "");
const NUMBER_BEFORE = re("\\d\\s*$", "");
const DOTTED = re(`(?<![${LET}.])((?:[${LET}]{1,4}\\.){2,}[${LET}]{0,4})`);
const DOTTED_LATIN = /(?<![A-Za-z.])((?:[A-Za-z]\.){2,})(?![A-Za-z])/gu;
const LATIN_ABBR_RX = re(`(?<![A-Za-z])(${[...LATIN_ABBR.keys()].map(escapeRe).join("|")})(?=\\s|$|\\d)`, "gi");

function abbreviations(t) {
  t = sub(ABBR_RX, (m) => {
    const [, short, gap, next] = m, rest = t.slice(m.end);
    const word = short === "लि." && NUMBER_BEFORE.test(t.slice(0, m.index)) ? "लिटर" : ABBR.get(short);
    if (ABBR_NEED_NUMBER.has(short) && (!gap || !DIGIT_OR_NEPALI.test(next))) return m[0];
    if (gap && SPACED_ENDING.test(rest)) return word + MK;
    if (!rest && short.split(".").length !== 2) return word + "।";                                       // its last dot also ended the sentence
    if (!next || ")।,?!-/".includes(next) || gap) return word;
    return word + (ENDING_HERE.test(rest) ? "" : " ");
  }, t);
  t = sub(DOTTED, (m) => m[0].replaceAll(".", ""), t);                                                    // एस.एल.सी. -> एसएलसी
  t = sub(DOTTED_LATIN, (m) => (["a.m.", "p.m.", "e.g.", "i.e.", "b.s.", "a.d."].includes(m[0].toLowerCase()) ? m[0] : m[0].replaceAll(".", "")), t);
  return sub(LATIN_ABBR_RX, (m) => LATIN_ABBR.get(m[0].toLowerCase()) ?? m[0], t);
}

// ================================================================ the rules for numbers, in the order they are tried

const RULES = [];
{
  const raw = String.raw;
  const add = (source, fn, flags = "gi") => RULES.push([re(source, flags), fn]);
  const onlyDigits = (s) => s.replace(/\P{Nd}/gu, "");
  const END = raw`(?:\s*-?(${ENDINGS})(?![${LET}]))?`;                   // a case ending after a number, group of its own
  const ERA = raw`((?:वि\.?\s?सं?\.?|बि\.?\s?सं\.?|ई\.?\s?सं\.?|इ\.?\s?सं\.?|B\.?S\.?|A\.?D\.?|सन्|विक्रम संवत्|इस्वी संवत्)\s*)?`;
  const MONRX = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

  // phone numbers and codes
  add(raw`\+(\d{1,3})[\s\-]?((?:\d[\s\-]?){7,11}\d)(?!\d)`, (m) => "प्लस " + digits(m[1]) + ", " + digits(m[2]) + MK);
  add(raw`(?<![\d.,/:\-])(0\d{1,2})-(\d{5,8})(?![\d\-])`, (m) => digits(m[1]) + ", " + digits(m[2]) + MK);
  add(raw`(?<![\d.,/:])(9[678]\d{8}|9[678]\d?[\s\-]\d{3,4}[\s\-]?\d{3,4}|9[678]\d[\s\-]\d{7})(?![\d\-]|[.,]\d)`,
    (m) => (len(onlyDigits(m[1])) === 10 ? digits(m[1]) + MK : m[0]));
  add(raw`(${CODEW})(\s*(?:is|छ|हो|:|-|–|नम्बर|नं\.?|no\.?|number)?\s*)(\d[\d\s\-]{1,18}\d|\d)(?![\d.,:/%°]|\s*(?:${URX}|वटा|जना|पटक)(?![A-Za-z${LET}]))`,
    (m) => m[1] + (m[2].replace(/[:\-–]/g, " ") || " ") + digits(m[3]) + MK);

  // dates
  add(raw`${ERA}(?<![\d/\-.])(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d/\-]|\.\d)(?:\s*(?:गते|तारिख))?${END}`,
    (m) => date(m[1], m[2], m[3], m[4], m[5], m[0]));
  add(raw`(?<![\d/\-.])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?![\d/\-]|\.\d)(?:\s*(?:गते|तारिख))?${END}`,
    (m) => (int(m[2]) <= 12 ? date("", m[3], m[2], m[1], m[4], m[0]) : date("", m[3], m[1], m[2], m[4], m[0])));
  add(raw`(?<![\d/\-.])((?:19|20)\d\d)/(\d\d)(?![\d/])`,                  // 2024/25
    (m) => ((int(m[1]) + 1) % 100 === int(m[2]) ? year(int(m[1])) + " " + NP[int(m[2])] + MK : m[0]));
  const monthDay = (name, day, y, end, all) => (int(day) >= 1 && int(day) <= 31
    ? (y ? year(int(y)) + " " : "") + `${month(name)} ${NP[int(day)]} तारिख` + (end || "") + MK : all);
  add(raw`(?<![A-Za-z])${MONRX}\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?![\d:]|[.,]\d)(?:\s*तारिख)?${END}`,
    (m) => monthDay(m[1], m[2], m[3], m[4], m[0]));
  add(raw`(?<![\d.,:/])(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONRX}(?![A-Za-z])\.?(?:,?\s+(\d{4}))?(?![\d:]|[.,]\d)(?:\s*तारिख)?${END}`,
    (m) => monthDay(m[2], m[1], m[3], m[4], m[0]));
  add(raw`(?<![A-Za-z])${MONRX}\.?\s+(\d{4})(?!\d)`, (m) => `${year(int(m[2]))} ${month(m[1])}` + MK);
  add(raw`(?<![${LET}])(${BS_FORMS})\s+(\d{1,2})(?![\d:]|[.,/-]\d|\s*(?:गते|देखि \d|वटा|जना|दिन|घण्टा|बजे))${END}`,
    (m) => (int(m[2]) >= 1 && int(m[2]) <= 32 ? `${m[1]} ${NP[int(m[2])]} गते` + (m[3] === "मा" ? "" : m[3] || "") + MK : m[0]));
  add(raw`(?<![${LET}])(${AD_FORMS})\s+(\d{1,2})(?![\d:]|[.,/-]\d|\s*(?:तारिख|गते|वटा|जना|दिन|घण्टा|बजे))${END}`,
    (m) => (int(m[2]) >= 1 && int(m[2]) <= 31 ? `${m[1]} ${NP[int(m[2])]} तारिख` + (m[3] || "") + MK : m[0]));
  add(raw`[+](\d{1,2}):(\d\d)(?!\d)`, (m) => ` प्लस ${card(int(m[1]))} ${card(int(m[2]))}` + MK);      // +5:45

  // clock ranges, then single times
  const H = raw`(\d{1,2})(?::([0-5]\d))?`;
  add(raw`((?:${DAYPART})\s+)?(?<![\d.,:/])${H}(?:\s*${AP})?\s*(?:(बजे)\s*)?(?:-|–|—|to(?![A-Za-z])|देखि)\s*((?:${DAYPART})\s+)?${H}(?![\d:]|[.,/]\d)(?:\s*${AP})?(?:\s*(बजे))?(?:\s*(${ENDINGS})(?![${LET}]))?`, timeRange);
  add(raw`(?<pre>(?:${DAYPART})\s*)?(?<![\d.,:/])(?<h>\d{1,2}):(?<m>[0-5]\d)(?::(?<s>[0-5]\d))?(?![\d:]|\.\d)(?:\s*(?<ap>${AP}))?(?:\s*(?<b>बजे|बज्यो|बजेर|बज्न|बज्दा)(?:\s*(?<e1>${ENDINGS})(?![${LET}]))?)?(?:\s*-?(?<e2>${ENDINGS})(?![${LET}]))?`, time);
  add(raw`((?:${DAYPART})\s*)?(?<![\d.,:/])(\d{1,2})\s*${AP}(?:\s*बजे)?${END}`,
    (m) => (int(m[2]) <= 12 ? (m[1] || "") + clock(int(m[2]), 0, m[3], m[4] || "", Boolean(m[1])) + MK : m[0]));
  add(raw`(?<![\d.,:/])(\d{1,3}):(\d{1,3})(?![\d:]|\.\d)`, (m) => `${card(int(m[1]))} अनुपात ${card(int(m[2]))}` + MK);
  add(raw`(?<![\d.,:/])((?:1[1-9]|20|21)\d\d)\s?[-–]\s?((?:1[1-9]|20|21)\d\d)(?![\d,]|[.:/]\d)`, (m) => `${year(int(m[1]))}देखि ${year(int(m[2]))}` + MK);
  add(raw`(?<![\d.,:/])50[/-]50(?!\d)`, () => "फिफ्टी फिफ्टी" + MK);
  add(raw`(?<![\d.,:/])24\s?[/xX×]\s?7(?![\dA-Za-z])`, () => "चौबीसै घण्टा" + MK);
  add(raw`(?<![\d.,:/])(\d{1,3})\s?सै(?![${LET}])`, (m) => card(int(m[1])).replace(/[ािी]$/, "") + "ै");
  add(raw`(?<![\d.,:/A-Za-z])(\d{1,3})\s?h(?:rs?)?\s?(\d{1,2})\s?m(?:ins?)?(?![A-Za-z\d])`, (m) => `${card(int(m[1]))} घण्टा ${card(int(m[2]))} मिनेट` + MK);
  // मि. is metres beside words like "high" or "long", else minutes
  const LENGTH = /उचाइ|लामो|लम्बाइ|चौडा|अग्लो|गहिरो|गहिराइ|दौड|टाढा|दूरी|मुनि|माथि/;
  add(raw`(?<![\d.,:/])(${NUM}(?:\.\d+)?)\s*मि\.(?=\s|$|[,।)])`, (m) => {
    const near = lastChars(m.input.slice(0, m.index).split(/[,।]/).at(-1), 25) + firstChars(m.input.slice(m.end).split(/[,।]/)[0], 25);
    return number(m[1], true) + (big(m[1].split(".")[0]) > 60n || LENGTH.test(near) ? " मिटर" : " मिनेट") + MK;
  });
  add(raw`(?<![\d.,:/])(${NUM}(?:\.\d+)?)\s*से\.(?=\s|$|[,।)])`, (m) => number(m[1], true) + " सेकेन्ड" + MK);

  // money
  const SC = raw`(?:\s*(${SCALE_W}|thousand|lakhs?|lac|crores?|million|mn|billion|bn|trillion|arab|kharab|k)(?=(?:${ENDINGS})?(?![A-Za-z${LET}])))?`;
  const DUP = raw`(?:\s*/-)?(?:\s*(?:रुपैयाँ|रुपियाँ|डलर|मात्र रुपैयाँ|rupees|dollars)(?![\u0900-\u0963A-Za-z]))?`;
  const PER = raw`(?:\s*/\s*(?=(?:कि|के|लि|ग्रा|kg|g|l|ltr|litre|km|दिन|महिना|घण्टा|जना|वटा|व्यक्ति|day|month|hour|person)(?![a-z])))`;
  add(raw`(?<![A-Za-z${LET}])${CURRX}\.?\s*(${NUM}(?:\.\d+)?)\s*[-–]\s*(?:${CURRX}\.?\s*)?(${NUM}(?:\.\d+)?)(?![\d,.]*\d)${SC}${DUP}`,
    (m) => range(m[2], m[4]) + (m[5] ? " " + scaleWord(m[5]) : "") + " " + currency(m[1]) + MK);
  add(raw`(?<![A-Za-z${LET}])${CURRX}\.?\s*(-?)(${NUM}(?:\.\d+)?)(?![\d]|,\d)${SC}${DUP}(${PER})?`,
    (m) => (m[2] ? "माइनस " : "") + amount(m[3], m[4], m[1]) + (m[5] ? " प्रति " : MK));
  add(raw`${NL}(${NUM}(?:\.\d+)?)${SC}\s*(?:${CURRX}\.?(?![A-Za-z${LET}])|/-)`, (m) => amount(m[1], m[2], m[3] || "रु") + MK);

  // arithmetic
  const OP = { "+": "जोड", "-": "घटाउ", "–": "घटाउ", "×": "गुणा", x: "गुणा", X: "गुणा", "*": "गुणा", "÷": "भाग", "/": "भाग", "=": "बराबर", "?": "कति" };
  const PARTS = re(raw`${NUM}(?:\.\d+)?|[+\-–×xX*÷/=?]`);
  const sum = (m) => m[0].match(PARTS).map((x) => OP[x] ?? number(x)).join(" ") + (/\?\s*$/u.test(m[0]) ? "?" : "") + MK;
  add(raw`${NL}${NUM}(?:\.\d+)?(?:\s*[+\-–×xX*÷/]\s*${NUM}(?:\.\d+)?)+\s*=\s*(?:-?${NUM}(?:\.\d+)?|\?)?`, sum);
  add(raw`${NL}${NUM}(?:\.\d+)?(?:\s*[+×÷*]\s*${NUM}(?:\.\d+)?)+`, sum);

  // blood pressure 120/80; "2/3 दिन" meaning two or three days; fractions
  add(raw`((?<![A-Za-z])(?:B\.?P\.?|blood\s+pressure)|रक्तचाप|ब्लड\s?प्रेसर|प्रेसर)(\s*(?::|is|अहिले|हाल)?\s*)(\d{2,3})\s?/\s?(\d{2,3})(?![\d/]|[.,]\d)`,
    (m) => m[1] + (m[2].replaceAll(":", " ") || " ") + card(int(m[3])) + " बाइ " + card(int(m[4])) + MK);
  add(raw`(?<![\d.,:/\-])([2-8])/([3-9])(?=\s*(?:दिन|जना|घण्टा|घन्टा|मिनेट|हप्ता|महिना|वर्ष|बर्ष|पटक|चोटि|वटा|ओटा|जोडी|days?|hours?|minutes?|weeks?|months?|years?|people|times)(?![A-Za-z]))`,
    (m) => (int(m[2]) === int(m[1]) + 1 ? card(int(m[1])) + " " + card(int(m[2])) + MK : m[0]));
  add(raw`(?<![\d.,:/\-])(?:(\d{1,3})\s+)?(\d{1,2})/(\d{1,3})(?![\d/]|[.,]\d)`,
    (m) => (int(m[3]) ? fraction(int(m[2]), int(m[3]), int(m[1] || "0")) + MK : m[0]));
  add(raw`(?<![\d.,:/\-])(\d+\.\d+)/(\d{1,3})(?![\d/]|[.,]\d)`, (m) => number(m[1]) + " बटा " + number(m[2]) + MK);

  // versions, addresses with dots, ordinals
  add(raw`(?<![A-Za-z\d.])v\.?\s?(\d+(?:\.\d+)+)`, (m) => "भर्सन " + m[1].split(".").slice(0, 2).map((x) => card(big(x))).join(" दशमलव ") + MK);
  add(raw`(?<![\d.])(\d+(?:\.\d+){2,})(?!\d)`, (m) => m[1].split(".").map((x) => card(big(x))).join(" डट ") + MK);
  add(raw`(?<![\d.,])(\d+)\s?(?:लो|ला|ली|रो|रा|री|थो|था|थी|ठौँ|ठौं|औँ|औं|ौँ|ौं)(?=$|[^${LET}]|${ENDINGS})`, shortOrdinal);
  add(raw`(?<![\d.,A-Za-z])(\d+)(?:st|nd|rd|th)(?![A-Za-z])`, (m) => ordinal(big(m[1])) + MK);

  // numbers with units
  const N1 = raw`(?<![\d.,:/A-Za-z])((?:(?<![\w${LET}])[-−])?${NUM}(?:\.\d+)?)`;
  add(raw`(?<![\d.,:/A-Za-z])(${NUM}(?:\.\d+)?)\s*[-–]\s*(${NUM}(?:\.\d+)?)\s*(${URX})(?![A-Za-z${LET}])`,
    (m) => range(m[1], m[2], HALF_UNIT.test(unit(m[3]))) + " " + unit(m[3]) + MK);
  add(raw`${N1}(\s*)(${URX})(?![A-Za-z\d])`, (m) => withUnit(m[1], m[2], m[3], m[0]));
  add(raw`(?<![\d.,A-Za-z])([248])K(?![A-Za-z\d])`, (m) => `${enNum(m[1])} K` + MK, "g");                // 4K video
  add(raw`${N1}\s*(k|thousand|lakhs?|lac|crores?|million|mn|billion|bn|trillion|arab|kharab)(?![A-Za-z])`, (m) => number(m[1], true) + " " + scaleWord(m[2]) + MK);
  add(raw`(?<![\d.,:/A-Za-z])(${NUM}(?:\.\d+)?)\s?[-–]\s?(${NUM}(?:\.\d+)?)(?![\d,.]*\d)(?=(\s*(?:${HALF_OK}))?)`, (m) => range(m[1], m[2], Boolean(m[3])) + MK);

  // letters and digits glued together: said in English
  add(raw`(?<![A-Za-z\d])([A-Za-z]{1,8})-?(\d{1,4})(?![\d.,]\d|\d)([A-Za-z]{0,3})(?![A-Za-z])`, (m) => `${m[1]} ${enNum(m[2])}` + (m[3] ? ` ${m[3]}` : "") + MK);
  add(raw`(?<![\d.,A-Za-z])(\d{1,4})([A-Za-z]{1,4})(?![A-Za-z\d])`, (m) => `${enNum(m[1])} ${m[2]}` + MK);

  // years, then every number that is left
  add(raw`(सन्|संवत्|साल)\s*(\d{4})(?![\d,]|\.\d)`, (m) => m[1] + " " + year(int(m[2])) + MK);
  add(raw`${NL}(1[1-9]\d\d)(?!\d|[.,:/]\d)(?=\s*(?:साल|को दशक|का दशक|${ENDINGS})(?![${LET}])|\s*साल)`, (m) => year(int(m[1])) + MK);
  add(raw`(?<![\d.,:/A-Za-z])(${NUM}(?:\.\d+)?)(?=\s*(?:${HALF_OK}))`, (m) => number(m[1], true) + MK);
  add(raw`#\s?(\d+)`, (m) => "नम्बर " + card(big(m[1])) + MK);
  add(raw`(?:(?<=\s)|^|(?<=[(]))[-−](\d[\d,]*(?:\.\d+)?)`, (m) => number("-" + stripEnd(m[1], ",")) + (m[1].endsWith(",") ? "," : "") + MK);
  add(raw`(${NUM}\.\d+)`, (m) => number(m[1]) + MK);
  add(raw`(?<![A-Za-z\d/])(km/h|km/hr|kmph|m/s|mph)(?![A-Za-z/])`, (m) => unit(m[1]) + MK);              // a unit with no number before it
  add(raw`(${NUM})`, (m) => number(m[1]) + MK);
}

function numbers(t) {
  for (const [regex, fn] of RULES) t = sub(regex, fn, t);
  return t;
}

// ================================================================ words in Latin letters: the word list
// From here on: english_ne.py. English words are spelled the way a Nepali speaker says them, and Nepali typed in
// Latin letters ("ghar ma", "malai pani deu") is turned back into Devanagari.

let WORD = null, NAME, ACRO, UNIT;      // Maps: spelling -> Devanagari. WORD and NAME in small letters, the others as written
let NEPALI;                             // which WORD keys are romanised Nepali (they take no English endings)
let LID, ROMAN_L, ROMAN_W;              // the small letter model: looks Nepali?, spellings a piece can have, which one fits
let NEAR, VERBS, BUILT;                 // made at first use

/** Load the two data files. base: the folder they are in, or {lexicon, model} with the text of both files. */
export async function loadRules(base) {
  const get = async (name) => {
    const answer = await fetch(base + name);
    if (!answer.ok) throw new Error(`${base + name}: ${answer.status}`);
    return answer.text();
  };
  const { lexicon, model } = typeof base === "object" && "lexicon" in base ? base
    : Object.fromEntries(await Promise.all([["lexicon", "english_ne.tsv"], ["model", "english_ne_model.tsv"]].map(async ([k, f]) => [k, await get(f)])));
  const lines = (text) => text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");

  const word = new Map(), name = new Map(), acronym = new Map(), units = new Map(), nepali = new Set();
  for (const line of lines(lexicon).slice(1)) {
    const [key, dev, kind] = line.split("\t"), low = key.toLowerCase();
    if (kind === "acronym") acronym.set(key, dev);
    else if (kind === "unit") units.set(key, dev);
    else {
      const map = kind === "name" ? name : word;
      if (!map.has(low)) map.set(low, dev);
      if (kind === "roman_nepali") nepali.add(low);
    }
  }
  const lid = new Map([["*", 0]]), romanL = new Map(), romanW = new Map();
  for (const line of lines(model)) {
    const [kind, key, value] = line.split("\t");
    if (kind === "L") lid.set(key, Number(value));
    else if (kind === "A") romanL.set(key, value.split("|"));
    else if (kind === "R") romanW.set(key, value);                       // unpacked at first use
  }
  if (!word.size || lid.size < 2) throw new Error("the word list or the letter model is empty");
  [WORD, NAME, ACRO, UNIT, NEPALI, LID, ROMAN_L, ROMAN_W] = [word, name, acronym, units, nepali, lid, romanL, romanW];
  NEAR = VERBS = null;
  BUILT = new Map();
  normalize("5 kg pokharaa garchu");                                     // does the slow first steps now, not at the first sentence
}

// ---------------------------------------------------------------- sounds -> Devanagari
// One ASCII letter per sound. q = th in "thin", d = th in "this", W = wh, N = ng, E = the a of "cat",
// a = the inherent vowel, A = long a.
const VIRAMA = "\u094d", ZWJ = "\u200d";
const zip = (keys, values) => new Map([...keys].map((k, i) => [k, values[i]]));
const CONS = zip("kKgGNcCjJTDtqdXnpfbBvmyrlwWsSh", words(`क ख ग घ ङ च छ ज झ ट ड त थ द ध न प फ ब भ भ म य र ल व ह्व स श ह`));
const SIGN = { a: "", A: "ा", i: "ि", I: "ी", u: "ु", U: "ू", e: "े", o: "ो", E: "्या", Q: "ै", O: "ौ" };
const FULL = { a: "अ", A: "आ", i: "इ", I: "ई", u: "उ", U: "ऊ", e: "ए", o: "ओ", E: "ए", Q: "ऐ", O: "औ" };
const isCons = (c) => c >= "क" && c <= "ह";                             // one Devanagari consonant

/** "TesT" -> टेस्ट्. A cluster always gets its virama, at the end of the word too. */
function assemble(code) {
  return words(code).map((word) => {
    word = word.replace(/([bcCdDfgGjJkKlmnNpqrsStTvwy])\1/g, "$1");
    word = word.replace(/([ie])(?=[aA])|i(?=[eouE])/g, "$&y").replace(/(?<!o)i$/, "I");
    let s = "", last = "";
    [...word].forEach((c, n) => {
      if (CONS.has(c)) {
        if (CONS.has(last)) s += VIRAMA + (last === "r" && c === "y" && !s.slice(0, -1).endsWith(VIRAMA) ? ZWJ : "");
        s += CONS.get(c);
        if (n === word.length - 1 && CONS.has(last)) s += VIRAMA;
      } else if (c in SIGN) {
        if (!CONS.has(last)) s += FULL[c];
        else if (c === "E" && last === "r" && !(n > 1 && CONS.has(word[n - 2]))) s += VIRAMA + ZWJ + "या";     // the r keeps its own form: ram
        else if (c === "E" && last === "y") s += "ा";
        else s += SIGN[c];
      }
      last = c;
    });
    return s;
  }).join(" ");
}

// ---------------------------------------------------------------- letters said one by one
const LETTER = zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", words(`ए बी सी डी ई एफ जी एच आई जे के एल एम एन ओ पी क्यु आर एस टी यु भी डब्लु एक्स् वाई जेड`));
/** Letter names run together, the way acronyms are written: ATM -> एटीएम. */
const acronymOf = (s) => [...s.toUpperCase()].map((c) => LETTER.get(c) ?? "").join("");

// ---------------------------------------------------------------- how a reader says a spelling
/** Units [letter, vowel, own vowel?, place]. An inherent vowel is "a", or "" where the reader drops it:
 *  at the end after a single consonant, and between vowel-consonant and consonant-vowel. */
function readUnits(dev) {
  const units = [];
  let start = 0;
  [...dev, " "].forEach((ch, n) => {
    if (isCons(ch)) units.push([ch, "a", true, n]);
    else if (ch === VIRAMA && units.length > start) units.at(-1).splice(1, 2, "", false);
    else if (ch >= "ा" && ch <= "ौ" && units.length > start) units.at(-1).splice(1, 2, ch, false);
    else if (ch >= "अ" && ch <= "औ") units.push(["", ch, false, n]);
    else if (ch === " ") {
      const last = units.length - 1;
      if (last > start && units[last][2] && units[last - 1][1] && !"यव".includes(units[last][0])) units[last][1] = "";
      for (let i = last - 1; i > start; i--) {
        if (units[i][2] && units[i - 1][1] && units[i + 1][0] && units[i + 1][1]) units[i][1] = "";
      }
      start = units.length;
    }
  });
  return units;
}
const heard = (dev) => readUnits(dev).map((u) => u[0] + u[1]).join("");

/** The same reading with every silent vowel inside the word marked: अनलक -> अन्लक. */
function firm(dev) {
  for (const [, vowel, own, at] of readUnits(dev).slice(0, -1).reverse()) {
    if (own && !vowel) dev = dev.slice(0, at + 1) + VIRAMA + dev.slice(at + 1);
  }
  return dev;
}

// ---------------------------------------------------------------- English endings on known words
const VOWEL_END = /[अ-औा-ौ]$|(?:^|[ \u094d])[क-ह]$/;                     // the last sound is a vowel
const SIBILANT = /[सजच]\u094d?$/;
const bareEnd = (dev) => stripEnd(dev, VIRAMA);
const shortI = (dev) => (dev.endsWith("ी") ? dev.slice(0, -1) + "ि" : dev.endsWith("ाई") ? dev.slice(0, -1) + "इ" : dev);

function addS(dev) {
  if (VOWEL_END.test(dev)) return shortI(dev) + "ज";
  if (SIBILANT.test(dev)) return bareEnd(dev) + "ेज";
  return bareEnd(dev) + VIRAMA + "स" + VIRAMA;
}
/** An ending that starts with a vowel: टेस्ट् + इङ -> टेस्टिङ, प्ले + इङ -> प्लेइङ, बाई + अर -> बायर. */
function addVowel(dev, full, sign) {
  if (dev.endsWith("ी")) dev = dev.slice(0, -1) + "ि";
  if (dev.endsWith("ङ")) return dev + VIRAMA + "ग" + sign;               // hang, hanger
  if (dev.endsWith("ाई")) dev = dev.slice(0, -1) + "इ";
  if (dev.endsWith("इ") && full === "इङ") return dev + full.slice(1);    // buying
  if (VOWEL_END.test(dev)) {
    if ("अए".includes(full[0])) {
      if (dev.endsWith("ाइ")) return dev.slice(0, -1) + "य" + sign;
      if (dev.endsWith("ाउ")) return dev.slice(0, -1) + "व" + sign;
      if ("िे".includes(dev.at(-1))) return dev + "य" + sign;
    }
    return dev + full;
  }
  return bareEnd(dev) + sign;
}
function addEd(dev) {
  if (VOWEL_END.test(dev)) return shortI(dev) + "ड";
  if (/[टड]\u094d?$/.test(dev)) return bareEnd(dev) + "ेड";
  return bareEnd(dev) + VIRAMA + "ड" + VIRAMA;
}
function addLy(dev) {
  if (/[अय]ल$|िकल$|.फुल$/.test(dev)) return dev.slice(0, -1) + "ली";     // usual, usually
  return dev.endsWith("ल") ? dev + VIRAMA + "ली" : shortI(dev) + "ली";   // final, finally
}
function addLyLe(dev) {                                                 // simple, simply
  if (!dev.endsWith("ल")) return dev + "ली";
  return dev.slice(0, -1) + (dev.length > 1 && isCons(dev.at(-2)) ? VIRAMA : "") + "ली";
}
const plus = (ending) => (dev) => shortI(dev) + ending;
const plusVowel = (full, sign) => (dev) => addVowel(dev, full, sign);

// spelling, what it may have replaced ("2": a doubled consonant), what to do
const ENDINGS_EN = [
  ["'s", ["", ], addS], ["ies", ["y"], addS], ["es", ["e", ""], addS], ["s", [""], addS],
  ["ied", ["y"], addEd], ["ed", ["2", "", "e"], addEd],
  ["ying", ["y", "ie"], plusVowel("इङ", "िङ")], ["ing", ["2", "", "e"], plusVowel("इङ", "िङ")],
  ["ier", ["y"], plusVowel("अर", "र")], ["iest", ["y"], plusVowel("एस्ट्", "ेस्ट्")],
  ["er", ["2", "", "e"], plusVowel("अर", "र")], ["or", ["", "e"], plusVowel("अर", "र")],
  ["est", ["2", "", "e"], plusVowel("एस्ट्", "ेस्ट्")],
  ["ically", ["ic"], plus("ली")], ["ily", ["y"], plus("ली")], ["ly", [""], addLy], ["ly", ["le"], addLyLe],
  ["iness", ["y"], plus("नेस")], ["ness", [""], plus("नेस")], ["less", [""], plus("लेस")], ["ful", [""], plus("फुल")],
  ["ment", [""], plus("मेन्ट्")], ["able", ["2", "", "e"], plusVowel("एबल", "ेबल")], ["ship", [""], plus("सिप")],
  ["hood", [""], plus("हुड")], ["like", [""], plus("लाइक")], ["wise", [""], plus("वाइज")],
  ["ish", ["2", "", "e"], plusVowel("इस", "िस")], ["y", ["2", "", "e"], (dev) => addVowel(dev, "ई", "ी")],
];
const PREFIXES_EN = pairs(`
  un:अन non:नन re:रि pre:प्रि mis:मिस dis:डिस over:ओभर under:अन्डर super:सुपर mini:मिनि multi:मल्टि micro:माइक्रो mega:मेगा inter:इन्टर anti:एन्टी
  auto:अटो tele:टेलि cyber:साइबर semi:सेमी ultra:अल्ट्रा extra:एक्स्ट्रा cross:क्रस co:को self:सेल्फ् sub:सब
`);
// written short, said long: never the base of another word ("mar" is not in "market")
const SHORT = new Set(words(`
  amt approx apr aug cannot com corp dec dept dr edu er etc ext feb fri gov govt inc io jan jr jul jun ltd mar min mon mr mrs ms net nov np oct org prof
  pvt qty sat sep sept sr st sun tel thu thurs tue tues vs wed www
`));
// small words that are not halves of a compound
const SMALL = new Set([...SHORT, ...words(`
  age ago aid ale all and ant any ape are ash ask ate bee bin bit bring but bye can did does end fee fig fin for from gas gem gum had has have hen her
  hers hid his hit hum into ion its jam led leg lot low mad may met mix mud nap nor not nut odd old one ore our ours owe own per ran rat raw red rid rip
  rob rub sad saw say see sew she sin sing sip sit six sob sore tan tar ten than that the their them then there these they this those tie tin tip ton
  two use vet via vow was were wet who why will win with won would yes yet you your
`)]);
const NO_E = new Set(words("be cast cloth do go ring see sing sting swing"));                                // sing is not singe without its e

/** An English word of our own list that may take an ending. */
function baseWord(word, names = false) {
  if (NEPALI.has(word) || SHORT.has(word)) return "";
  return WORD.get(word) || (names && NAME.get(word)) || "";
}

/** Two spoken words into one if a reader still says both right, else with a space (which is always safe). */
function joinWords(a, b) {
  if (b[0] >= "अ" && b[0] <= "औ") return a + (!"अआ".includes(b[0]) || (VIRAMA + "ाइउ").includes(a.at(-1)) ? " " : "") + b;
  const want = heard(a) + heard(b);
  const count = (s, regex) => s.match(regex)[0].replaceAll(VIRAMA, "").length;
  if (count(a, /(?:[क-ह]\u094d)*[क-ह]?$/) + count(b, /^(?:[क-ह]\u094d)*[क-ह]/) < 4) {
    for (const left of [a, a + VIRAMA, firm(a), firm(a) + VIRAMA]) {
      for (const right of [b, firm(b)]) if (!left.includes(VIRAMA + VIRAMA) && heard(left + right) === want) return left + right;
    }
  }
  return a + " " + b;
}

/** Known word plus an English ending. deep: the known word may itself be built from two parts. */
function withEnding(word, depth, deep) {
  for (let [end, olds, act] of ENDINGS_EN) {
    if (!word.endsWith(end)) continue;
    const stem = word.slice(0, -end.length), last = stem.slice(-1);
    if (stem.length < (end.startsWith("ie") ? 2 : 3) && !["tv", "go", "do", "dj", "pc", "id"].includes(stem)) continue;
    if (end === "s" && ("sui".includes(last) || last === "a" && !WORD.has(stem))) continue;               // bus, crisis, Christmas
    if (end === "es" && !"sxzhocgvi".includes(last) && !WORD.has(stem + "e")) continue;
    if (end === "y" && (deep || stem.length < 4 && "aeiou".includes(last))) continue;
    if (olds.includes("2") && WORD.has(stem + "e") && !NO_E.has(stem)) olds = ["e"];                      // huger: huge; pasting: paste
    for (const old of olds) {
      if (old === "2" && (stem.length < 4 || last !== stem.at(-2) || WORD.has(stem))) continue;           // running, but calling
      const base = old === "2" ? stem.slice(0, -1) : stem + old;
      const dev = deep ? (base.length > 4 ? build(base, depth + 1) : "") : baseWord(base, depth === 0 && (end === "s" || end === "'s"));
      if (dev) {
        const out = act(dev), keep = heard(dev).replace(/[aा-ौअ-औ]+$/, "");
        return heard(out).startsWith(keep) ? out : act(firm(dev));
      }
    }
  }
  return "";
}

/** A word made of known pieces: teach + er, play + ground, un + happy; "" if it is not. */
function build(word, depth = 0) {
  const key = depth + word;
  let out = BUILT.get(key);
  if (out === undefined) {
    if (BUILT.size > 5000) BUILT.clear();
    BUILT.set(key, out = buildNew(word, depth));
  }
  return out;
}
function buildNew(word, depth) {
  const dev = withEnding(word, depth, false), n = word.length;
  if (dev) return dev;
  if (n >= 6 && !word.includes("olog")) {
    let best = "", size = 0;
    for (let i = 3; i < n - 2; i++) {
      const a = word.slice(0, i), b = word.slice(i);
      if (!WORD.has(a) || !WORD.has(b) || n < 7 && i === 3 || Math.min(i, n - i) <= size || SMALL.has(a) || SMALL.has(b)) continue;
      const left = baseWord(a), right = baseWord(b);
      if (left && right) [best, size] = [joinWords(left, right), Math.min(i, n - i)];
    }
    if (best) return best;
    for (const [pre, spoken] of PREFIXES_EN) {
      const rest = word.slice(pre.length);
      if (word.startsWith(pre) && rest.length >= 4 && !SMALL.has(rest) && baseWord(rest)) return joinWords(spoken, baseWord(rest));
    }
  }
  return depth < 2 ? withEnding(word, depth, true) : "";
}

// ---------------------------------------------------------------- letter-to-sound rules for unknown English words
// Columns: left context (starts at the margin, may be missing), letters, right context (may be missing), sounds.
// V is a vowel letter, C a consonant letter, S1 "still in the first syllable". First match wins; "-" is silence.
const SOUND_TABLE = String.raw`
            pph                         f
            ea      dow                 e
c|h         o       ver                 a
^C+         y       o                   Ay
            iz      ation               Aij
            is      ation               Aij
VC*         a       (?:tors?$|tives?$|tory$|cy$|bilit) e
VC+         a       (?:li[zs]|lis|lys|lo|ni[zs]|nag) a
VC+         a       (?:nit|nic|lu|bul|lac) E
VC+         a       (?:mpl|pt|st|ff|gr|lf) A
^tr         a       ns                  A
^(?:gr|br|pl) a     n(?:$|[dtcs])       A
^(?:cl|gl|gr|p|br) a ss                 A
^           a       (?:l[mrsw]|lth|r[oi]) a
^           a       (?:pp[oea]|part|hea|bro|bou|fra|cro|chi) a
^           a       (?:l|rr|rV|s|t|ff)  e
S1          a       (?:tiv|sty|tent|pab) e
b           ank                         QNk
S1          arr     V                   Er
VC+         ally    $                   alI
^(?:c|b|h)|t all    [eio]               al
VC*[lgmdn]  ar      s?$                 ar
VC*         ard     s?$                 ArD
VC*         ar      s?$                 Ar
VC+         er      (?:al|at|an|en|ab|ing|ed|y$|ou|ie) ar
^int        er      V                   ar
            err     V                   er
VC+         e       n(?:$|s$|ed$|ers?$|ing$) a
            el      (?:$|s$|ed$|ing$)   al
^d          e       s[ctp]              i
^r          e       (?:[fptbcg][rl]|s[pt]|sc) i
^           e       (?:st|sp|sc|ss|cl|cr) i
^(?:r|d)    e       (?:gul|put|lica|cim|dica|fini|cora|mon|bit$|side|pre) e
^           e       (?:l[ie](?!ct)|d[iu]|pi|le[mpgv]) e
^           e       n[edct]             e
S1          e       qu                  i
^br         ea      k                   e
^gr         ea      t                   e
h           ea      d                   e
            ea      pon                 e
            ea      ns$                 i
^(?:l|r|b)  ea      d                   i
            ea      v(?:e|es|ing|ed)$   i
^(?:r|id)   ea      l                   iya
            ear     (?:ing|ance|er|y)   iyar
^k          ey                          i
g           eo      n                   a
            irr                         ir
S1          i       (?:[gbv]r[ae]|cl[eo]) Ai
            i       v(?:es|ed|al)$      Ai
VC*[cvn]    i       ted$                Ai
VC+         i       t(?:ed|ing|or|ors)$ i
            ie      n[ct]               iya
            ie      t(?:y|ies)$         Aye
^           i       sl                  Ai
^i          sl                          l
^pr         o       v(?:e|ed|es|ing|er)$ u
^pr         o                           o
^p          o       st                  o
VC*         o       (?:gr|sc|ch[iu]|pl|br|cr|th) o
l           o       th$                 a
b           o       dy                  a
c           o       m(?:e|es|er|ers|ing)$ a
^c          o       py                  a
VC+         o       [pmn](?:er|ers|ed|ing)$ a
VC+         o       (?:nal|nous|rous)   a
S1          o       [gpm]ic             a
l           o       gues?$              a
tt|[rw]t    o       ns?$                a
VC*(?:tr|ot|pt) o   ns?$                o
            ng      ly                  N
            ae      o                   i
^p          ae      d                   i
            ch      (?:iro|ondr|asm|ao|em) k
[bcdgkptv]  re      (?:$|s$|d$)         ar
            ia      t(?:ion|or|ing)s?$  iye
b           io                          Ayo
d           io      d                   Ayo
^(?:gl|l|m|x|g|c) y (?:co|ce|so|lo|ro|ra|to|pr|an) Ai
^           sch     (?:[mnlwu]|i[lnf])  s
^all        ow                          Au
^d          ow      n                   Au
^b          ow      l                   o
[hnldr]     ow      s$                  o
l|orr       ower                        or
sh          oe                          u
^tran       s       [aeiou]             j
[aeo]y|ie|ee|oe|ow|aw|ew s $            j
            sten    (?:er|ing|ed)       sen
            sch     ed                  sk
^(?:di|mi)  sch                         sc
            tury    $                   carI
            tu      (?:te|ne|de|tion|nat|la) cyu
^wi         th      .                   d
r           th      er                  d
o           th      ing                 d
^s          u       (?:pp|gg)           a
VC*[fmbp]   u       C(?:V)              yu
            d       u[ae]               j
            nch                         nc
            nc      tion                N
            nct     u                   Nc
^(?:i|e|no|co) nc   [aourl]             nk
r           g       ed$                 j
r           g       e[td]|ive           g
^(?:h|t|th) y       C                   Ai
            y       c?l[ei]             Ai
sk          y                           Ai
^C+         y       ing                 Ai
^C+         y       e                   Ay
n           ch      ro                  k
^           a       $                   e
            air     (?:$|C)             eyar
            air     V                   er
            ayer    $                   eyar
^           are     $                   Ar
            are     (?:$|s$|d$|ful|less) eyar
            aring   $                   eyariN
S1st        ary     $                   erI
            ary     $                   arI
            arry    $                   ErI
            arr     V                   er
S1w         ar      (?:$|C)             Ar
VC+         ar      (?:$|s$|ds?$)       ar
            ar      (?:$|C)             Ar
            area    $                   eriyA
            ari     [aou]               eriy
S1          ar      [aei]               Er
            ar      V                   Ar
S1w         alk     (?:$|C|s|ing|er)    Ak
            alk     (?:$|C|s|ing|er)    ak
            alm     (?:$|C|s)           Am
            alf     (?:$|C)             Af
            all     (?:$|C|s$|ing$|er$) al
            all     ow                  al
            all     V                   El
            al      [td]                al
VC*         al      (?:$|s$|ly$)        al
            augh    t                   a
            augh    .*                  Af
            au      nt                  A
            au                          a
            aw      [aei]               aw
            aw                          a
            ay      (?:ed|s)$           e
            ay      V                   ey
            ay                          e
            ain     $                   en
            ai                          e
            ae                          e
            aa                          A
            a       tion|sion|t?ci|ti[aeo] e
            a       (?:st|ng|bl|pl|cl|tl|dl|gl)es?$ e
S1          a       C(?:ed?|es|er|ers|ing|y|or|ors|our|al|els?|ous|en|ens|ely)$ e
            a       C(?:e|es|ed|ing|er|ers|ement|eful|eless|ely)$ e
            a       Ci[aou]             e
[wW]h?|qu   a       (?:ve|ke|de|le|st|x|ck|g) E
S1wh?       a                           A
qu          a                           A
            a       $                   A
^           a       (?:l|r|s|t|ff)      a
^           a       [bgwm][aeou]        a
^           a                           E
S1          a       n(?:ce|t|ts|ces)$   A
            a       n(?:ce|cy|t|ts|tly)$ e
S1          a       stle                A
S1          a       (?:ss|sk|sp|ft|th|ph|lf|nch|st)s?(?:$|er|ed|ing) A
VC+         a       (?:ss|sk|sp|ft|ph|st|m)(?:$|s$|er$) A
VC+         a       n$                  a
VC+         a       C(?:V)              A
            a       C?$                 E
S1          a                           E
VC+         a       n[dgkt]             E
            a       CC                  E
            a                           A
m           b       (?:$|s$|ed$|ing$)   -
            bb                          b
            b       t$                  -
            b                           b
            sch                         sk
            tch                         c
^psy        ch                          k
            ch      ol                  k
            ch      [rlnt]              k
S1          ch      (?:or|ao|em|ar[ai]|oi) k
^(?:ar|or)  ch      (?:i[tvd]|e[so]|ae) k
ar          ch      (?:y|ic|ies|al|ist)s?$ k
[et]e       ch      (?:$|n|i[cq])       k
            che     $                   s
^ma         ch      in                  s
            ch                          c
            ck                          k
            cc      [eiy]               ks
            cc                          k
            cqu                         kw
s           c       [eiy]               -
            c       [eiy]               s
            c                           k
            dg      [eiy]               j
            dd                          D
            dj                          j
            d                           D
S1          e       $                   i
            e       $                   -
            eau     $                   o
            eau                         yu
            ea      $                   iyA
cr          ea      t                   iye
th          ea      t                   iyA
            ear     $                   iyar
            ear     s$                  iyar
^h          ear     t                   Ar
            ear     (?:d|C)             ar
            ea      (?:d(?:$|s$|y|i)|th|lth|sure|vy|v[ei]|nt|ns|ps|lous|su) e
            ea                          i
            eer                         iyar
            ee                          i
            eigh    t$                  e
            eigh                        e
c           ei                          i
            eign                        en
            ei      n$                  i
            ei                          e
            eople                       ipal
            eo                          iyo
^           eu                          yu
            eur     $                   ar
[rlj]       eu                          u
            eu                          yu
[rlj]|ch    ew                          u
            ew                          yu
            ewa                         iwA
S1          ey      $                   e
            ey      (?:$|s$)            i
            ey                          e
            ere     $                   iyar
VC*         ery     $                   arI
S1          eri     [aou]               iriy
            eri     [aou]               eriy
S1          er      o$                  ir
            erie                        iri
            er      (?:$|C)             ar
            err     V                   er
            er                          er
S1          ed      $                   eD
[td]        ed      (?:$|ly$)           eD
            ed      (?:$|ly$)           D
[sxzcg]|sh|ch es    $                   ej
            es      $                   -s
            el      (?:$|s$|ed$|ing$)   el
            e       C(?:e|es|ed)$       i
VC*         e       (?:ment|less|ful|ness|ly|ty|some|way|work|land|board|time|line)s?$ -
^sp         e       ci                  e
S1          e       Ci[aou]             i
^t          ele                         eli
^           e       mp|mb               e
^           ex      [aeiouh]            ekj
^           exc     [ei]                eks
^           ex                          eks
^           e       n                   i
^           e       CV                  i
^(?:r|d|b|pr) e     CV                  i
            e       CC                  e
            e                           e
            ff                          f
            f                           f
^           gh                          g
            gh                          -
n           g       (?:$|s$|th)         -
            gge     st                  je
            gg                          g
^           gn                          n
            g       n$                  -
            gue     (?:$|s$|d$)         g
            graph                       grAf
n           gu      [aeiy]              gw
            gu      [aeiy]              g
^           ge      (?:t|ar|es|ck)      ge
^be         g       in                  g
^           gi      (?:rl|v|ft|gg|ll|lt|t) gi
i|ea|u      g       er(?:$|s$)          g
r           g       er(?:$|s$)          g
n           g       ers?$               g
            g       [eiy]               j
            g                           g
^           hon     [eo]                an
^           hour                        Awar
V           h       (?:$|C)             -
            h                           h
^           i       $                   Ai
            igh                         Ai
            ign     (?:$|s$|ed$|ing$|er$|ment$) Ain
            i       nd(?:$|s$|er$|ing$|ful$) Ai
            i       ld$                 Ai
S1          ie      $                   Ai
S1          ies     $                   Aij
            ies     $                   ij
[pf]l|f     ied     $                   AiD
            ied     $                   iD
            ie      $                   i
            iew                         yu
            ie      [flv]|ce|ge         i
            ie      nd                  e
^sc         ien                         Ain
            ie      n[ct]               iye
S1          ier     (?:$|s$)            Ayar
            ier     (?:$|s$)            iyar
S1          ie      t                   Aye
            ie                          iye
[st]        ion                         an
g           ion                         an
S1          io                          Ayo
            ious                        iyas
            io      [nr]                iya
            io                          iyo
S1          ia      (?:l|n|r|b|g|m)     Aya
            ia      $                   iyA
            ia      [ln]                iya
            iate                        iyeT
            ia                          iyA
            iu      [ms]                iya
            ire     (?:$|s$|d$)         Ayar
            ir      C                   ar
            ir      $                   ar
S1          i       r(?:us|al|on|ate)   Ai
            irr                         ir
^(?:r|l|g|sh|qu|dr) i ve(?:r|rs|n)$    i
S1          i       C(?:e|es|ed|er|ers|ing|ings|le|les)$ Ai
[pbt]l|br   i       C(?:e|es|ed|er|ers|ing)$ Ai
VC*[lfwb]   i       nes?$               Ai
VC*         i       ne(?:$|s$|d$|r$)    i
VC*[rvl]    i       ves?$               Ai
VC*         i       ve(?:$|s$|ly$|ness$) i
[aeo]d?v    i       ces?$               Ai
VC*         i       ces?$               i
o[srx]|[iu][nr] i te(?:$|s$|ly$)       i
            i       (?:[bdfklmprtz]|s)(?:e|es|ed|er|ers|ing)$ Ai
            i       que                 i
^           i       (?:d[elo]|tem|con|r[io]|s[ol]|v[oy]|vi) Ai
^b          i       C                   i
^tr         i       [pca][aoly]         Ai
^m          i       cro                 Ai
S1          i       C(?:al|ot|ent|us|or|a|o|ate|ary|nal)$ Ai
            i                           i
            j                           j
^           kn                          n
            kh                          K
            kk                          k
            k                           k
V(?:C*[bcdfgkptzv]|C*ss|C*st) le (?:$|s$|d$) al
            l       (?:k$|m$|d$)        l
            ll                          l
            l                           l
            mm                          m
            mn      $                   m
            m                           m
            ngth                        nq
            nge     (?:$|s$|d$)         nj
[ae]        nger    (?:$|s$)            njar
            nge     ls?$                nje
            ngi     n                   nji
            ngu     [aeio]              Ngw
            ng      (?:$|s$)            N
            ng      (?:le|er|V|r|l)     Ng
            ng                          Ng
            nk                          Nk
            nc      [hkaour]            Nk
            nct                         Nk
            nq                          N
            nx                          Nk
            nn                          n
            n                           n
^d          oe      s                   a
            oe                          o
bl|fl       oo      d                   a
            oo      d(?:$|s$)           u
            oor                         or
            oo                          u
            oar                         or
            oa                          o
            oi                          oi
            oy      V                   oy
            oy                          oi
            ough    t                   a
^thr        ough                        u
^(?:r|t|en|c) ough                      af
            ough                        o
            ould                        uD
^           our                         Awar
S1h         our                         Awar
fl          our                         Awar
S1j         our                         ar
VC*         our     $                   ar
            our                         or
^y          ou      ng                  a
^y          ou                          u
            ou      (?:ntr|pl|bl|sin|ch$|ch[ei]|nger) a
            oup                         up
r           ou      t                   u
            ou      l                   o
            ous     (?:$|ly$|ness$)     as
            ou                          Au
            ower                        Awar
^           ow      n                   o
            ow      (?:n$|ns$)          Au
[gkh]n|gr|^|[st]h|bl|fl ow n?$         o
^(?:n|h|c|w|br|pl|ch|v|pr) ow          Au
            ow      (?:d|el|l|s)        Au
            ow                          o
wh          ole                         ol
^m|pr|rem   o       v                   u
            ove     (?:$|s$|r$|rs$|d$)  av
S1s|c       ome     $                   am
            ome     $                   om
w           or                          ar
S1          o       (?:r[td]|rce)(?:$|s) o
            ore     (?:$|s$|d$|r$)      or
            ory     $                   arI
VC*         or      (?:$|s$|ed$|ing$)   ar
p|f         or      [tdc]               or
            orr                         ar
            or      (?:$|C)             ar
            or      V                   or
            ology                       olojI
            ologist                     olojisT
            ography                     ogrAfI
            onomy                       onomI
            ometer                      omiTar
            o       x                   a
            o       C(?:e|es|ed|er|ers|ing|y)$ o
            o       (?:ld|lt|lk|ll$|ls$|st$|sts$|th$) o
VC*         o       [nmdt](?:$|s$|ed$|ing$) a
VC+         ol      $                   ol
            o       ph                  o
            o       (?:V|$)             o
            o       CC                  a
            o       C$                  a
            o       CV                  o
            o                           a
            ph                          f
^           ps                          s
^           pn                          n
            pp                          p
            p                           p
            que     (?:$|s$)            k
            qu                          kw
            q                           k
            rh                          r
            rr                          r
            r                           r
            ssion                       san
            ssure                       sar
V           sion                        jan
            sion                        san
V           sual                        jual
V           sure                        jar
^           sure                        syor
            sch                         sk
            sh                          s
            ss                          s
            sten    $                   sen
            stle    (?:$|s$|r$)         sal
V           sm      $                   jam
[ao]u|o|i|ea|oi|ee s e(?:$|s$|d$|r$)    j
V           s       ing$                j
S1[aeiou]+  s       y$                  j
^re|^pre|^de s      [eiou]              j
[ui]|ea     s       (?:i[^sv]|o[nr]|er|a[nr]) j
            s                           s
^           tho     [mp]                To
^           tha     i                   TA
^           th      (?:e$|is$|at$|ese$|ose$|ey$|em$|en$|ere$|eir$|us$|ough$|an$|y$) d
V           th      er(?:$|s$|n$)       d
V           th      e$                  d
            thm                         dam
            th                          q
s           tion                        can
            tion                        san
            tience                      siyens
            ti      [ao]                si
            tient                       siyenT
            ture                        car
            tur     [aei]               car
            tua                         cua
            tt                          T
            t                           T
^           uni     (?:nst|mp|nt|nf|ns|nv) ani
^           un      (?:C|[aeo])         an
^           u       C(?:V|$)            yu
S1[gb]      ui                          i
[bg]        uy                          Ai
s?[rlj]|fr|cr ui                        u
            ui      $                   wi
            ui                          ui
[rljq]      ue      (?:$|s$|d$)         u
            ue      (?:$|s$|d$)         yu
            ue                          ue
            ual                         ual
            ua                          uA
            uo                          uo
[rljh]      ure     (?:$|s$|d$)         ur
            ure     (?:$|s$|d$|ly$)     yor
            urr                         ar
            ur      (?:$|C)             ar
[mdcs]      ur      V                   yur
            ur      V                   ur
[rljh]      u       C(?:e|es|ed|er|ers|ing)$ u
S1st        u       (?:dy|di[eo]d?)$    a
S1st        u       C(?:V)              u
S1[rlj]     u       C(?:V)              u
S1s         u       (?:p|g)             u
            u       C(?:e|es|ed|er|ers|ing)$ yu
S1          u       C(?:V)              yu
VC*         u       C(?:V)              u
            u       $                   u
VC*         u       (?:l|t)(?:$|l$)     u
^(?:p|b|f)  u       (?:ll|sh|t$|tch|dd) u
            u                           a
            v                           v
^           wr                          r
            wh      o                   h
            wh                          W
            w                           w
^           x                           j
            x                           ks
^           y       V                   y
            y       V                   y
S1          y       $                   Ai
f           y       $                   Ai
(?:re|up|ap|im|ti|om)pl y $            Ai
S1          y       C(?:e|es|er|ed|ing)$ Ai
S1c         y       (?:b|c|l)           Ai
S1h         y       (?:p|d|g|b)         Ai
S1ps        y                           Ai
^d          y                           Ai
            y       C(?:e|es|er|ed|ing)$ Ai
            y       $                   i
            y                           i
            zz                          j
            z                           j
`;
const SOUND_RULES = new Map();                                          // first letter -> rules
for (const line of SOUND_TABLE.split("\n").filter(Boolean)) {
  const f = line.trim().split(/ +/), context = (p) => p.replaceAll("S1", "^C*").replaceAll("V", "[aeiouy]").replaceAll("C", "[bcdfghjklmnpqrstvwxz]");
  const left = line[0] !== " " ? new RegExp(`(?:${context(f.shift())})$`) : null;
  const right = f.length === 3 ? new RegExp(`(?:${context(f[1])})`, "y") : null;
  if (!SOUND_RULES.has(f[0][0])) SOUND_RULES.set(f[0][0], []);
  SOUND_RULES.get(f[0][0]).push([left, f[0], right, f.at(-1).replaceAll("-", "")]);
}

function sounds(word) {
  let out = "", i = 0;
  scan: while (i < word.length) {
    for (const [left, letters, right, sound] of SOUND_RULES.get(word[i]) ?? []) {
      if (!word.startsWith(letters, i) || left && !left.test(word.slice(0, i))) continue;
      if (right) {
        right.lastIndex = i + letters.length;
        if (!right.test(word)) continue;
      }
      out += sound;
      i += letters.length;
      continue scan;
    }
    i++;
  }
  return out;
}

function byRule(word) {
  const code = sounds(word);
  if (!/[aAiIUueoEQO]/.test(code)) return acronymOf(word);
  return assemble(/[aAiuUeoE].*[^aAiuUeoE]a$/.test(code) ? code.slice(0, -1) + "A" : code);
}

// ---------------------------------------------------------------- Nepali typed in Latin letters
// Spelled like an English word; the Nepali one is meant when a neighbour or an ending is Nepali too: "mero man", "manma"
const NE_SENSE = pairs(`
  man:मन the:थे sun:सुन pal:पल mat:मत hat:हात bar:बार tin:तीन kin:किन pan:पान dal:दाल gore:गोरे kale:काले mare:मरे mere:मेरे are:अरे hare:हरे ban:वन
  bus:बस sang:सङ्ग din:दिन das:दश dash:दश cha:छ chan:छन् chin:छिन bat:बात jam:जाम mail:मैल sir:सर kam:काम gang:गाङ pain:पाइन paint:पाइन्ट sale:साले
  sane:साने male:मैले bane:बने gain:गाइन hum:हम ram:राम sham:शाम an:अन so:सो to:तो no:नो us:उस ta:त ma:म ho:हो hos:होस् mar:मार mas:मास bal:बल gal:गाल
  kal:काल nun:नुन dude:दूध rang:रङ rani:रानी pat:पात par:पर tar:तार mane:माने pate:पाते khan:खान than:ठान then:थेन tara:तर tala:तल mala:मला kati:कति
  pani:पनि ali:अलि ago:आगो band:बन्द bare:बारे had:हाड has:हाँस her:हेर hide:हिँडे jan:जान path:पाठ rat:रात sat:सात tab:तब tap:ताप tel:तेल
`);
const NE_BASE = pairs(`
  chh:छ ksh:क्ष kh:ख gh:घ ch:च jh:झ th:थ dh:ध ph:फ bh:भ sh:श ng:ङ gy:ज्ञ ck:क aa:ा ee:ी oo:ू ii:ी uu:ू au:ौ ou:ौ ai:ै a:- i:ि u:ु e:े o:ो k:क g:ग c:क
  j:ज t:त d:द p:प b:ब s:स n:न m:म y:य r:र l:ल v:भ w:व h:ह f:फ z:ज q:क x:क्स
`);                                   // plain reading of each piece
const PIECE = /chh|ksh|[kgcjtdpbs]h|ng|gy|aa|ee|oo|ii|uu|au|ou|ai|ck|[a-z]/g;
const isVowel = (piece) => "aeiou".includes(piece[0]);

/** Above 0: the letters look like romanised Nepali rather than English. */
function looksNepali(word) {
  const s = `^${word}$`;
  const sum = (n) => { let x = 0; for (let i = 0; i + n <= s.length; i++) x += LID.get(s.slice(i, i + n)) ?? 0; return x; };
  return Math.round((LID.get("*") + sum(3) + sum(2)) * 1e9) / 1e9;        // a tie stays a tie: "toasbir" is 0, not 0.0000000000000004
}

/** What the choice of one spelling may look at: the piece, up to three neighbours each side, the letter just written. */
function romanFeatures(ch, i, before) {
  const c = ch[i], p1 = ch[i - 1] ?? "^", p2 = ch[i - 2] ?? "^", n1 = ch[i + 1] ?? "$", n2 = ch[i + 2] ?? "$", n3 = ch[i + 3] ?? "$";
  const left = Math.min(2, ch.slice(0, i).filter(isVowel).length), right = Math.min(2, ch.slice(i + 1).filter(isVowel).length);
  let j = i + 1, k = i - 1;
  while (j < ch.length && !isVowel(ch[j])) j++;
  while (k >= 0 && !isVowel(ch[k])) k--;
  const gap = j - i - 1, vow = ch[j] ?? "$", far = ch[k] ?? "^";         // consonants up to the next vowel, that vowel, the vowel before
  return [c, `${c}<${p1}`, `${c}>${n1}`, `${c}<${p2}${p1}`, `${c}>${n1}${n2}`, `${c}>${n1}${n2}${n3}`, `${p1}<${c}>${n1}`,
    `${p2}${p1}<${c}>${n1}`, `${p1}<${c}>${n1}${n2}`, `${c}=${before}`, `${c}=${before}>${n1}`,
    `${c}#${left}${right}`, `${c}#${left}${right}>${n1}`,
    `${c}~${gap}${vow}`, `${c}~${gap}${vow}${left}`, `${far}~${c}~${gap}${vow}`, `${far}~${c}>${n1}`];
}

/** Romanised Nepali to Devanagari, piece by piece; the weights were learned from our own word list. */
function roman(word) {
  const ch = word.match(PIECE) ?? [];
  let out = "", before = "";
  ch.forEach((c, i) => {
    const features = romanFeatures(ch, i, before), can = ROMAN_L.get(c) ?? [(NE_BASE.get(c) ?? "").replace("-", "")];
    before = can[0];
    if (can.length > 1) {
      const score = new Map(can.map((k) => [k, 0]));
      for (const f of features) {
        let w = ROMAN_W.get(f);
        if (!w) continue;
        if (typeof w === "string") {
          w = w.split(" ").map((p) => p.split("=")).map(([k, x]) => [k === "-" ? "" : k, Number(x)]);
          ROMAN_W.set(f, w);
        }
        for (const [k, x] of w) if (score.has(k)) score.set(k, score.get(k) + x);
      }
      for (const k of can) if (score.get(k) > score.get(before)) before = k;
    }
    out += fit(out, before, c);
  });
  return out;
}

const TO_FULL = zip("ािीुूृेैोौ", [..."आइईउऊऋएऐओऔ"]);
/** The next bit in the form it needs here: a vowel sign after a bare consonant, a full vowel letter elsewhere. */
function fit(out, next, piece) {
  const last = out.slice(-1), bare = isCons(last);
  if ((last === "ृ" || last === "ऋ") && (piece === "i" || piece === "u")) return "";                     // kri कृ
  if (!next) return bare || !isVowel(piece) ? "" : "अ";
  if (TO_FULL.has(next[0]) && !bare) return TO_FULL.get(next[0]) + next.slice(1);
  if ("ंँ".includes(next[0]) && !out) return "";
  return next;
}

// Nepali endings typed onto the word in Latin letters: gharma, sathiharulai, facebookko
const ENDINGS_NE = pairs(`
  haru:हरू lai:लाई laai:लाई bata:बाट baata:बाट sanga:सँग sangai:सँगै sita:सित samma:सम्म dekhi:देखि bhanda:भन्दा tira:तिर ma:मा maa:मा ko:को ka:का
  kaa:का ki:की le:ले nai:नै mai:मै kai:कै
`);
const NOUN_NE = pairs("pani:पानी bhancha:भान्छा bhanchha:भान्छा");                                   // panima पानीमा; alone these are पनि, भन्छ
const FOLDS = words("chh>ch sh>s ph>f x>ch z>j v>b w>b ck>k q>k aa>a ee>i ii>i oo>u uu>u ou>au ei>ai iy>i").map((x) => x.split(">"));

/** What is left when the usual differences between two people's spelling are ignored. */
function folded(w, doubles = false) {
  for (const [a, b] of FOLDS) w = w.replaceAll(a, b);
  w = w.replace(/y$/, "i");
  return doubles ? w : w.replace(/([^aeiou])\1/g, "$1");
}
const foldedAa = (w) => folded(w.replaceAll("aa", "0"), true).replaceAll("0", "aa");

/** A Nepali word or a name we know, typed a little differently: pokharaa, vikaas, bishwaas. */
function near(word) {
  if (!NEAR) {
    NEAR = new Map();                                                    // "" where two different words fold together
    for (const map of [WORD, NAME]) {
      for (const [k, dev] of map) {
        if (map === WORD && !NEPALI.has(k)) continue;
        const f = folded(k), old = NEAR.get(f);
        if (old === undefined) NEAR.set(f, dev);
        else if (old && heard(old) !== heard(dev)) NEAR.set(f, "");
      }
    }
  }
  return word.length > 3 ? NEAR.get(folded(word)) || "" : "";
}

// Verb endings, in folded spelling. NU: after any stem; the others also need the joint between stem and ending.
const NU = pairs(`
  nu:नु ne:ने na:न nus:नुस् nuhos:नुहोस् nos:नोस् nubhayo:नुभयो nubhaeko:नुभएको nubhayeko:नुभएको nubhako:नुभएको nubhae:नुभए nubhaye:नुभए nubhaena:नुभएन
  nubhayena:नुभएन nuhuncha:नुहुन्छ nuhuncau:नुहुन्छ nuhunna:नुहुन्न nuhudaina:नुहुँदैन nuhundaina:नुहुँदैन nuhuntyo:नुहुन्थ्यो nuhunthyo:नुहुन्थ्यो
  nuhune:नुहुने nuhola:नुहोला nuparcha:नुपर्छ nuparyo:नुपर्\u200dयो nuparne:नुपर्ने nuparthyo:नुपर्थ्यो nuparla:नुपर्ला nupardaina:नुपर्दैन nuparena:नुपरेन
  nalai:नलाई nama:नमा nako:नको nuko:नुको nubhanda:नुभन्दा nuaghi:नुअघि napaeko:नपाएको
`);
const CH = pairs(`chu:छु cha:छ chan:छन् chau:छौ chas:छस् chin:छिन् thyo:थ्यो thyau:थ्यौ the:थे thie:थिएँ thin:थिन् thina:थिनँ thena:थेन`);
const DAI = pairs(`
  dai:दै da:दा do:दो de:दे daicha:दैछ daichu:दैछु daichan:दैछन् daichau:दैछौ dainthyo:दैनथ्यो daithyo:दैथ्यो daithe:दैथे daina:दैन dainan:दैनन्
  dainau:दैनौ dainas:दैनस् dina:दिनँ dinan:दिनन् dathyo:दाथ्यो dakheri:दाखेरि dahudai:दाहुँदै
`);
const PAST = pairs(`
  yo:यो e:ए ye:ए eko:एको yeko:एको eka:एका yeka:एका eki:एकी yeki:एकी era:एर yera:एर erai:एरै ekai:एकै ena:एन yena:एन enan:एनन् echa:एछ echu:एछु
  echan:एछन् epachi:एपछि yepachi:एपछि epani:एपनि in:इन् inan:इनन् ina:इनँ i:ई au:औँ aun:औँ um:औँ am:औँ yau:यौ eu:यौ yeu:यौ aula:औँला aunla:औँला
  umla:औँला aumla:औँला iyo:इयो irako:इरहेको iraka:इरहेका iraicha:इरहेछ ieko:इएको iyeko:इएको iraheko:इरहेको irahe:इरहे irahecha:इरहेछ irahancha:इरहन्छ
  irahyo:इरह्यो irahanu:इरहनु irahanus:इरहनुस् irahanuhos:इरहनुहोस् iraheka:इरहेका irahanucha:इरहन्छ idinu:इदिनु idinus:इदिनुस् idinuhos:इदिनुहोस्
  ideu:इदेऊ ideko:इदिएको idieko:इदिएको idiyo:इदियो idine:इदिने idina:इदिन idincha:इदिन्छ idinchu:इदिन्छु isakyo:इसक्यो isake:इसके isakeko:इसकेको
  isakeu:इसक्यौ isakna:इसक्न incha:इन्छ indaina:इँदैन inthyo:इन्थ्यो ine:इने inu:इनु inuparcha:इनुपर्छ halnu:इहाल्नु ihalnu:इहाल्नु ihale:इहाले
  ihalcha:इहाल्छ
`);
const LETS = new Set(words("bas gar her hid hind khel lekh nach pad padh sut"));                                // garau गरौँ let's do; but bajau बजाऊ play it
const FULL_SIGN = zip("आइईउऊएऐओऔ", [..."ािीुूेैोौ"]);

/** A form of a verb whose infinitive we know: garnu गर्नु gives gardaichhu गर्दैछु, garera गरेर, garnuhos गर्नुहोस्. */
function verb(word) {
  if (!VERBS) {
    VERBS = new Map();                                                   // folded stem -> Devanagari stem
    const put = (k, dev) => { if (!VERBS.has(k)) VERBS.set(k, dev); };
    const known = [...WORD].filter(([k, dev]) => NEPALI.has(k) && k.endsWith("nu") && dev.endsWith("नु")).map(([k, dev]) => [k.slice(0, -2), dev.slice(0, -2)]);
    for (const aa of [false, true]) {                                    // marnu मर्नु before maarnu मार्नु
      for (const [k, dev] of known) {
        if (k.includes("aa") !== aa) continue;
        if (aa) put(foldedAa(k), dev);
        put(folded(k, true), dev);
      }
    }
  }
  return word.includes("aa") && verbForm(foldedAa(word)) || verbForm(folded(word, true));
}

function verbForm(w) {
  const stem = (k) => VERBS.get(k) || "";
  if (w.endsWith("au") && !LETS.has(w.slice(0, -2)) && stem(w).endsWith("उ")) return stem(w).slice(0, -1) + "ऊ";      // bajau: play it
  for (let n = w.length - 1; n > 0; n--) {
    const dev = stem(w.slice(0, n)), end = w.slice(n);
    if (!dev || w.slice(0, n) === "khan") continue;                      // khandaina: eat, not dig
    const short = end === "la" && w.slice(0, n).endsWith("au") ? stem(w.slice(0, n - 2)) : "";
    if (short.endsWith(VIRAMA)) return short.slice(0, -1) + "ौँला";       // garaula: we'll do it
    if (NU.has(end)) return dev + NU.get(end);
    if (dev.endsWith(VIRAMA)) {                                          // gar-: गर्छ, गर्दै, गरे
      if (CH.has(end) || DAI.has(end)) return dev + (CH.get(end) || DAI.get(end));
      if (["la", "lan", "laa"].includes(end)) return dev + (end === "lan" ? "लान्" : "ला");
      if (end === "a" || end === "u") return dev.slice(0, -1) + (end === "u" ? "ूँ" : "");
      if (PAST.has(end)) {
        const full = PAST.get(end);
        if (full[0] === "य") return dev + (dev.endsWith("र" + VIRAMA) ? ZWJ : "") + full;
        return dev.slice(0, -1) + FULL_SIGN.get(full[0]) + full.slice(1);
      }
      continue;
    }
    const bare = end[0] === "n" ? end.slice(1) : end;                    // khancha, khandai; khadai is written too
    if (CH.has(bare)) return dev + (dev.endsWith("उ") ? "ँ" : "न" + VIRAMA) + CH.get(bare);
    if (DAI.has(bare)) return dev + "ँ" + DAI.get(bare);
    if (end === "la" || end === "lan") return dev + (end === "lan" ? "लान्" : "ला");
    const past = dev.endsWith("ाउ") ? dev.slice(0, -1) : dev;
    if (PAST.has(end)) return past + PAST.get(end);
    if (end === "u") return past + "ऊ";
  }
  // stems that end in -au lose the u in the past: pathaunu, pathayo
  const m = w.match(/^(.+?a)(y?[aeio].*)$/);
  return m && PAST.has(m[2]) && stem(m[1] + "u") ? stem(m[1] + "u").slice(0, -1) + PAST.get(m[2]) : "";
}

// second halves of names and places: Dhanraj, Dilmaya, Sundarnagar
const NAME_PARTS = pairs(`
  bahadur:बहादुर kumari:कुमारी kumar:कुमार prasad:प्रसाद maya:माया raj:राज nath:नाथ lal:लाल ram:राम dev:देव devi:देवी nagar:नगर pur:पुर gaun:गाउँ
  gau:गाउँ bazar:बजार bazaar:बजार kot:कोट khola:खोला danda:डाँडा pokhari:पोखरी besi:बेसी ghat:घाट gadhi:गढी garh:गढ jung:जङ ratna:रत्न narayan:नारायण
  shankar:शङ्कर nanda:नन्द wala:वाला wali:वाली chowk:चोक chok:चोक tol:टोल tole:टोल marga:मार्ग marg:मार्ग mandir:मन्दिर ghar:घर phedi:फेदी
  bhanjyang:भञ्ज्याङ taal:ताल kunda:कुण्ड patan:पाटन palika:पालिका tar:टार lekh:लेख dhara:धारा dhunga:ढुङ्गा ganj:गन्ज gunj:गन्ज bari:बारी kala:कला
  shyam:श्याम singh:सिंह man:मान pasal:पसल charan:चरण shree:श्री shri:श्री laxmi:लक्ष्मी lakshmi:लक्ष्मी pati:पति jyoti:ज्योति
`);
function twoPartName(word) {
  for (let n = word.length - 3; n > 2; n--) {
    const part = NAME_PARTS.get(word.slice(n)), first = word.slice(0, n);
    if (!part) continue;
    const known = NAME.get(first) || (NEPALI.has(first) ? WORD.get(first) : near(first));
    if (known || looksNepali(word) > 0 && first.length > 3) return (known || roman(first)) + part;
  }
  return "";
}

/** Known Nepali word or name in another spelling, or any known word with a Nepali ending; "" if neither. */
function nepali(word, depth = 0) {
  let dev = near(word);
  if (!dev && word.length > 3) dev = verb(word) || (word.startsWith("na") && verb(word.slice(2)) ? "न" + verb(word.slice(2)) : "");
  if (dev) return dev;
  for (const [end, tail] of ENDINGS_NE) {
    const stem = word.slice(0, -end.length), n = stem.length;
    if (!word.endsWith(end) || n < 2) continue;
    dev = NOUN_NE.get(stem) || NE_SENSE.get(stem) || (n > 2 || NEPALI.has(stem) ? WORD.get(stem) || NAME.get(stem) : "")
      || (depth < 2 && n > 3 ? nepali(stem, depth + 1) : "");
    if (dev && !(end === "le" && "bdfgkptz".includes(stem.at(-1)) && WORD.has(stem) && !NEPALI.has(stem))) return dev + tail;      // not grand + le
  }
  return word.length > 5 ? twoPartName(word) : "";
}

// ---------------------------------------------------------------- one word
const CAPS_WORDS = new Set(words(`
  a all and any are at be big box boy bus but buy by bye can car day do end eye fan for free get go got has he hey hot how i ice in is it its joy key
  let low man map max may me men min my new no not now of off old on one or our out own pay per put red run say see set she sit six sun tea ten the to
  top try two up use via was way we who why win yes you
`));                    // short words that people do write in capitals
const isUpper = (t) => /[A-Z]/.test(t) && !/[a-z]/.test(t);

// Does Unicode count this as a combining mark? Marks change places when text is put in its standard order; other characters do not.
const isMark = (c) => ("\u0345" + c).normalize("NFD") !== "\u0345" + c || (c + "\u0334").normalize("NFD") !== c + "\u0334";
/** Plain ASCII letters: full-width forms, curly quotes and accents are taken off (café -> cafe). */
function fold(s) {
  s = s.replace(/[\u2018\u2019]/g, "'").replace(/[\u2010\u2011]/g, "-");
  if (/^[\0-\x7f]*$/.test(s)) return s;
  s = s.replaceAll("ß", "ss").replaceAll("ø", "o").replaceAll("æ", "ae").replaceAll("ł", "l").normalize("NFKD");
  return [...s].filter((c) => (c >= "\u0900" && c <= "\u097f") || !isMark(c)).join("");
}

/** The word list alone. A capital letter prefers the name (Tara तारा), a small one the word (tara तर). */
function lookup(t, caps) {
  const low = t.toLowerCase();
  if (ACRO.has(t)) return ACRO.get(t);
  if (caps) return NAME.get(low) || WORD.get(low) || "";
  return WORD.get(low) || NAME.get(low) || ACRO.get(t.toUpperCase()) || "";
}

/** One run of Latin letters (an apostrophe may be inside). */
function plain(t, shout = false) {
  if (!t) return "";                                                     // rock''n: the Python package stopped with an error here until 1.0.3
  const low = t.toLowerCase();
  if (t.length === 1) return LETTER.get(t.toUpperCase()) ?? t;
  if (isUpper(t) && low.replaceAll("'", "").length > 1) {                // ATM, STOP
    if (ACRO.has(t)) return ACRO.get(t);
    const word = WORD.get(low) || NAME.get(low);
    if (word && (low.length > 3 || CAPS_WORDS.has(low) || shout)) return word;
    if (UNIT.has(t)) return UNIT.get(t);
    if ((low.length > 5 || sayable(low)) && /[AEIOUY]/.test(t)) return oneWord(low);
    return acronymOf(t);
  }
  const m = t.match(/^([A-Z]{2,})('?s)$/);                              // PDFs, CEO's
  if (m) return addS(ACRO.get(m[1]) || acronymOf(m[1]));
  const hit = lookup(t, isUpper(t[0]));
  if (hit) return hit;
  if (UNIT.has(t)) return UNIT.get(t);
  const parts = t.match(/[A-Z]{2,}(?![a-z])|[A-Z]?[a-z']+|[A-Z]/g);      // ChatGPT, DeepMind
  if (parts.length > 1 && !t.includes("'")) {
    if (parts[0] === "Mc" || parts[0] === "Mac" && parts.length === 2) return "म्याक" + plain(parts[1]);
    return parts.map((p) => plain(p)).join(" ");
  }
  return oneWord(low);
}
const sayable = (low) => low.length > 4 && /^(?:[^aeiouy]{0,2}[aeiouy]){2,}[^aeiouy]{0,2}$/.test(low);

/** A word that is not in the list: endings, compounds, Nepali forms, then the two ways to read letters. */
function oneWord(low) {
  if (low.length > 45) {                                                 // not a word: keep it cheap
    const out = [];
    for (let i = 0; i < Math.min(low.length, 300); i += 30) out.push(byRule(low.slice(i, i + 30)));
    return out.join(" ");
  }
  let dev = build(low);
  if (dev) return dev;
  if (low.includes("'")) {
    const [a, b] = splitOnce(low, "'");
    return b === "s" ? addS(plain(a)) : plain(a) + (b ? " " + plain(b) : "");
  }
  if (!/[aeiou]/.test(low) && (low.length < 5 || !low.includes("y"))) return acronymOf(low);              // xyz, kfc
  dev = nepali(low);
  if (dev) return dev;
  const known = [5, 6, 7].some((n) => WORD.has(low.slice(0, n)) && !NEPALI.has(low.slice(0, n)));         // pixelo starts like pixel
  return looksNepali(low) > (known ? 2 : 0) ? roman(low) : byRule(low);
}

// ---------------------------------------------------------------- one word beside its neighbours
const isNumber = (s) => /[0-9०-९][.,)]?$/.test(s);

function token(t, afterNumber, shout, beforeNumber) {
  const low = t.toLowerCase();
  if (afterNumber) {
    const u = UNIT.get(t) || UNIT.get(low);
    if (low === "ram") return ACRO.get("RAM") ?? "";
    if (u && !(["in", "a", "k", "am"].includes(low) && (beforeNumber || t !== "k"))) return u;
  }
  if (/^[A-Za-z]+$/.test(t)) return plain(t, shout);
  if (ACRO.has(t)) return ACRO.get(t);
  if (WORD.has(low)) return WORD.get(low);                               // e-mail, don't
  if (UNIT.has(t) || UNIT.has(low)) return UNIT.get(t) || UNIT.get(low);
  if (/^[A-Za-z']+$/.test(t)) {
    t = strip(t, "'");
    return /^[A-Za-z]+'[sS]$/.test(t) ? addS(plain(t.slice(0, -2), shout)) : plain(t, shout);
  }
  const squeezed = low.replaceAll("-", "");                              // home-page as homepage
  if (/^[a-z]+$/.test(squeezed) && (WORD.has(squeezed) || NAME.has(squeezed)) && !NEPALI.has(squeezed)) return WORD.get(squeezed) || NAME.get(squeezed);
  const m = low.match(/^([a-z]+)-([a-z]{3,})$/);                         // re-open, non-stop
  if (m && PREFIXES_EN.has(m[1])) return build(squeezed) || joinWords(PREFIXES_EN.get(m[1]), plain(m[2]));
  return t.match(/[A-Za-z']+/g).map((p) => token(p, false, shout, false)).join(" ");
}

const WATER = new Set(words(`chiso deu dinus ek gilas khana khane khanu khau ko lyau parcha pardai paryo piu piuna piune piunu safa tato umaleko umalnu`));
const GO = new Set(words(`
  chahanchu deu dina dinus garo hudaina huncha hunna khojeko khojyo lagechu lageko lagyau lagyo man milcha mildaina paina paincha parcha pardaina parne
  paryo pau sajilo sakcha sakchu sakincha sakinna tayar thalcha thaleko thalyo
`));
const COUNTED = new Set(words(`auta chamkilo dherai dui ek euta kati kun najikko naya nilo rato sabai sano seto tadhako thulo ti tin tyo yi yo`));
/** Short words that two neighbours decide: a is the word before, b the word after. */
function byNeighbour(t, a, b, prev) {
  if (t === "pani" && (!a || ".?!,".includes(prev.slice(-1)) || WATER.has(a) || WATER.has(b))) return "पानी";      // pani khanu: water; ma pani: also
  if (NOUN_NE.has(t) && t !== "pani" && TAILS_NE.has(b)) return NOUN_NE.get(t);                         // bhancha ko light: kitchen, not "says"
  if (t === "tara" && (COUNTED.has(a) || TAILS_NE.has(b))) return "तारा";                                // tyo tara: star; tara: but
  if (t === "jana" && GO.has(b)) return "जान";                                                          // jana thalyo: to go; 5 jana: people
  if (t === "patti" && a.startsWith("chiya")) return "पत्ती";
  if (t === "gate" && isNumber(prev)) return "गते";                                                     // 5 gate: the date
  if (t === "chain" && NEPALI.has(a) && !b) return "छैन";
  return "";
}

const TAILS_NE = new Map([...ENDINGS_NE].filter(([k]) => !["ki", "nai", "mai", "kai"].includes(k)));
// here the ending is a word of its own: "bhana ma"
const ALONE = new Map([["ma", new Set(words(`
  aaja aau aba ahile aja ani basa bhana bholi deu gara haina hera hijo ho hoina hola jaba jau k kasari ke khau ki kina la ma pani parkha ra suna ta tara
  yadi
`))], ["ko", new Set(words("aba ahile ani ho k ke ko ma ni ra tyaha tyo u yaha yo"))]]);
const TOGETHER = new Set(["sanga ko", "ma haru", "ma bhanda", "ma samma"]);
/** "ghar ma", "dai le", "sathi haru ko": a Nepali ending typed as its own word belongs to the word before it. */
function typedEnding(t, prev) {
  const first = t.startsWith("haru"), rest = first ? t.slice(4) : t;
  if (!/[A-Za-z]$/.test(prev) || rest && !TAILS_NE.has(rest)) return "";
  prev = prev.toLowerCase();
  if (TAILS_NE.has(prev) && prev !== "haru" && !TOGETHER.has(`${prev} ${t}`) || ALONE.get(t)?.has(prev)) return "";
  return (first ? "हरू" : "") + (TAILS_NE.get(rest) ?? "");
}

const TRIM = " \t\n\"“”‘(){}[]<>,;:!?|*`…।";
const SHOUTED = (x) => len(x) > 3 && /^\p{L}+$/u.test(x) && /\p{Uppercase}/u.test(x) && !/[\p{Lowercase}\p{Lt}]/u.test(x) && !ACRO.has(x);

/** One Latin word to Devanagari. prev and next are its neighbours: they decide m after a number (मिटर), RAM after a
 *  size (8 GB ram), short words in an all-capitals line (BUY ONE) and Nepali typed in Latin letters. */
function sayEnglish(word, prev, next) {
  const t = strip(fold(word), "'");
  prev = fold(prev);
  next = fold(next);
  if (t === t.toLowerCase() && (prev || next)) {
    const a = strip(prev, TRIM).toLowerCase(), b = strip(next, TRIM + ".").toLowerCase();
    let dev = typedEnding(t, prev) || byNeighbour(t, a, b, prev);        // ma after ghar: मा, not म
    if (dev) return dev;
    if (NEPALI.has(a) || NEPALI.has(b)) {                                // in the middle of romanised Nepali
      const foreign = WORD.has(a) && !NEPALI.has(a) && TAILS_NE.has(b);  // music band ko
      dev = (!NEPALI.has(t) && !foreign && NE_SENSE.get(t)) || (!WORD.has(t) && !NAME.has(t) && nepali(t)) || "";
      if (dev) return dev;
    }
  }
  const afterNumber = isNumber(prev) || (t.toLowerCase() === "ram" && ["gb", "जीबी"].includes(prev.toLowerCase()));
  return token(t, afterNumber, SHOUTED(prev) || SHOUTED(next), /^[0-9०-९]/.test(next));
}

const FINAL_VIRAMA = /(\u094d[\u0915-\u0939])\u094d(?=\s|$)/gu;
/** The list writes a virama after a final conjunct (test: टेस्ट्). The voice learned from ordinary spelling, which leaves it out. */
function say(word, prev, next) {
  const low = word.toLowerCase();
  if (low.endsWith("s") && !WORD.has(low) && NEPALI.has(low.slice(0, -1))) word = word.slice(0, -1);      // "bhajans"
  return sayEnglish(word, prev, next).replace(FINAL_VIRAMA, "$1");
}

const LATIN = /[A-Za-z][A-Za-z'’]*(?:-[A-Za-z][A-Za-z'’]*)*/gu;
const WORD_BEFORE = /([^\s,;:।?!()]+)[ ]+$/u, WORD_AFTER = /^[ ]+([^\s,;:।?!()]+)/u;
function latinWords(t) {
  return sub(LATIN, (m) => {
    const a = lastChars(t.slice(Math.max(0, m.index - 80), m.index), 40).replaceAll(MK, "").match(WORD_BEFORE);
    const b = firstChars(t.slice(m.end, m.end + 80), 40).replaceAll(MK, "").match(WORD_AFTER);
    return say(m[0], a?.[1] ?? "", b?.[1] ?? "") + MK;
  }, t);
}

// ================================================================ last passes: endings and punctuation

const JOIN = re(`${MK}(?!(?<=मा${MK})[ ]+को${MK}?[ ])[\\s\\-]*(?=(?:${ENDINGS})(?![${LET}]))`);           // "घरमा को छ" stays two words
const JOIN_AFTER_TIME = re(`(?<=बजे|गते|साल|दिन)[ ]+(?=(?:${ENDINGS})(?![${LET}]))`);
const JOIN_AFTER_WORD = re(`(?<=[${LET}])[ ]+(?=(?:मा|लाई|बाट|देखि|सम्म|हरू|हरु|हरूको|हरूलाई|हरूले|हरूमा)(?![${LET}]))`);
function joinEndings(t) {
  return t.replace(/\ue000+/g, MK).replace(JOIN, "").replace(JOIN_AFTER_TIME, "").replace(JOIN_AFTER_WORD, "").replaceAll(MK, "");
}

const RU = re(`(?<![${LET}])(?:रु|रू)\\.?(?![${LET}])`);
const SPOKEN_SIGNS = { "&": " र ", "@": " एट ", "+": " प्लस ", "=": " बराबर ", "%": " प्रतिशत ", "°": " डिग्री ", "~": " करिब " };
const SLASH = re(`(?<=[${LET}])\\s*/\\s*(?=[${LET}])`), DASH = re(`(?<=[${LET}])–(?=[${LET}])`), DOT = re(`(?<=[${LET}])\\.(?=\\s|$)`);
function punctuation(t) {
  t = t.replace(RU, "रुपैयाँ").replace(/[&@+=%°~]/g, (c) => SPOKEN_SIGNS[c]);
  t = t.replace(/["“”„«»‘’'`´^<>\\_#*$€£¥₹[\]{}|]/g, " ").replace(/\s*[()]\s*/gu, ", ").replace(/\.{2,}|…/gu, ", ");
  t = t.replace(SLASH, " वा ").replace(DASH, " ").replace(/\s+[-–—]+\s+|[–—]+|\s-(?=\S)|(?<=\S)-\s/gu, ", ").replace(/[-/]/g, " ");
  t = t.replace(/\s*[;:]\s*/gu, ", ").replace(DOT, "।").replaceAll(".", " ");
  t = t.replace(/[^ ,।?!\u200c\u200d\u0900-\u097F\p{L}\p{N}]/gu, " ");
  t = t.replace(/\s+/gu, " ").replace(/\s*,(?:\s*,)*\s*/gu, ", ").replace(/\s+([।?!,])/gu, "$1").replace(/,\s*([।?!])/gu, "$1").replace(/([।?!])\s*,\s*/gu, "$1 ");
  t = t.replace(/([।?!])(?:\s*।)+/gu, "$1").replace(/([?!])[?!।]+/gu, "$1").replace(/([।?!])(?=[^\s।?!])/gu, "$1 ");
  return strip(t.replace(/^[\s,।]+/u, ""), " ,");
}

// ================================================================ what the page uses

const STAGES = [
  ["Tidying the typed text", clean],
  ["Web and e-mail addresses", webAddresses],
  ["Abbreviations", abbreviations],
  ["Numbers, dates and money", numbers],
  ["English words and Nepali in Latin letters", latinWords],
  ["Endings joined to their word", joinEndings],
  ["Punctuation and signs", punctuation],
];

/** Written Nepali to the words a person would say. */
export function normalize(text) {
  if (!WORD) throw new Error("call loadRules() first: without the word list English words would be skipped");
  let t = String(text ?? "");
  for (const [, stage] of STAGES) if (!(t = stage(t))) return "";
  return t;
}

/** The same, one stage at a time: {spoken, steps: [{name, before, after}]}, only the stages that changed something. */
export function explain(text) {
  if (!WORD) throw new Error("call loadRules() first: without the word list English words would be skipped");
  let t = String(text ?? ""), before = t;
  const steps = [];
  for (const [name, stage] of STAGES) {
    t = stage(t);
    const after = t.replaceAll(MK, "");                                  // the invisible mark is not for readers
    if (after !== before) steps.push({ name, before, after });
    before = after;
    if (!t) break;
  }
  return { spoken: t, steps };
}

const LINKING = / (?:र|तर|अनि|त्यसैले|त्यसपछि|किनभने|भने|वा) /gu;
/** Cut spoken text into pieces the voice can say in one breath: at । ? ! first, then at commas, then before linking words. */
export function sentences(text, limit = 220) {
  const out = [];
  for (let s of String(text ?? "").match(/[^।?!]+[।?!]*/gu) ?? []) {
    s = strip(s);
    while (len(s) > limit) {
      const chars = [...s], head = chars.slice(0, limit).join("");
      const comma = head.lastIndexOf(", "), link = [...head.matchAll(LINKING)].at(-1)?.index ?? -1;
      const afterComma = comma < 0 ? 0 : len(head.slice(0, comma)) + 2, atLink = link < 0 ? 0 : len(head.slice(0, link));
      const space = chars.slice(0, limit).lastIndexOf(" ");
      const cut = afterComma > 60 ? afterComma : atLink > 60 ? atLink + 1 : space >= 60 ? space + 1 : 0;
      if (!cut) break;
      out.push(strip(chars.slice(0, cut).join("")));
      s = strip(chars.slice(cut).join(""));
    }
    if (s) out.push(s);
  }
  return out;
}
