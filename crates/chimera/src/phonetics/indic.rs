//! Hindi (Devanagari) and Bengali spelling → the existing inventory (no new sounds). Both scripts
//! are written in aksharas (a consonant cluster and its vowel) and Unicode lays them out alike, so
//! one parser reads both; each language then says the vowels its spelling leaves out.
//!
//! Hindi: a consonant with no vowel sign carries /ə/, which is silent at a word's end and in
//! VC_CV (Ohala's rule: ल**ड़**का is /ləɽka/). An /ə/ beside ह is /ɛ/ (पहला, शहर).
//! Bengali: the inherent vowel is /ɔ/ or /o/, raised before a high vowel or a য-ফলা, /o/ outside
//! the first syllable, and silent at the end of most words; ব-ফলা, ম-ফলা and য-ফলা double the
//! consonant they are under. Spelling cannot tell every word: [`HINDI_AS`] and [`BENGALI_AS`]
//! respell frequent ones as they are said.
//!
//! An avagraha (ऽ, ঽ) keeps the vowel before it, for songs that sing it (जनऽ गणऽ), and keeps a
//! Bengali ই or উ after it a syllable of its own.
//!
//! Approximations: द/দ is the alveolar /d/; a doubled consonant is one long one; र्/র is a tap.
use super::inventory::phoneme;
use super::syllables::{syllabify_by_length, FrontEnd};
use super::{Segment, Syllable};
use crate::anatomy::human::BodyMix;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Script {
    Hindi,
    Bengali,
}

const AVAGRAHA: char = 'ऽ';
const VIRAMA: char = '\u{94D}';
const NUKTA: char = '\u{93C}';
const YYA: char = '\u{95F}'; // য়
const RRA: char = '\u{95C}'; // ड़

/// The script a letter (or a sign that continues a word) belongs to.
pub fn script_of(c: char) -> Option<Script> {
    match c as u32 {
        0x900..=0x963 | 0x970..=0x97F => Some(Script::Hindi),
        0x980..=0x9E3 | 0x9F0 | 0x9F1 => Some(Script::Bengali),
        _ => None,
    }
}
pub fn contains_indic(s: &str) -> bool {
    s.chars().any(|c| script_of(c).is_some())
}

/// Bengali letters on their Devanagari counterparts (the two blocks share a layout).
fn canon(c: char) -> char {
    match c {
        'ৰ' => 'र',
        'ৱ' => 'व',
        'ৎ' => 'ৎ',
        'ৗ' => 'ौ',
        _ if script_of(c) == Some(Script::Bengali) => char::from_u32(c as u32 - 0x80).unwrap_or(c),
        _ => c,
    }
}
fn is_consonant(c: char) -> bool {
    matches!(c, 'क'..='ह' | '\u{958}'..='\u{95F}' | 'ৎ')
}
/// A letter's vowel, signs and independent letters alike: 'I' and 'U' are the long ones, 'E' ऐ, 'O'
/// औ, 'R' ऋ, 'C' ऑ, 'X' ऍ.
fn vowel(c: char) -> Option<char> {
    Some(match c {
        'अ' => 'A',
        'आ' | 'ा' => 'a',
        'इ' | 'ि' => 'i',
        'ई' | 'ी' => 'I',
        'उ' | 'ु' => 'u',
        'ऊ' | 'ू' => 'U',
        'ऋ' | 'ृ' | 'ॠ' | 'ॄ' => 'R',
        'ए' | 'े' | 'ऎ' | 'ॆ' => 'e',
        'ऐ' | 'ै' => 'E',
        'ओ' | 'ो' | 'ऒ' | 'ॊ' => 'o',
        'औ' | 'ौ' => 'O',
        'ऑ' | 'ॉ' => 'C',
        'ऍ' | 'ॅ' => 'X',
        _ => return None,
    })
}

/// One written syllable: its consonants and the vowel it carries ('A' the inherent one).
#[derive(Clone, Debug, Default)]
struct Akshara {
    cons: Vec<char>,
    v: Option<char>,
    /// the vowel is the unwritten one of a consonant, or an अ
    inherent: bool,
    nasal: bool,
    anusvara: bool,
    visarga: bool,
    keep: bool,
    /// অ্যা: a vowel letter with a য-ফলা is /æ/
    open: bool,
    /// where it starts in the word (chars)
    at: usize,
}

fn aksharas(word: &str) -> Vec<Akshara> {
    let mut out: Vec<Akshara> = Vec::new();
    let mut joined = false; // the last consonant ended in a virama: the next one is under it
    for (at, c) in word.chars().enumerate() {
        let c = canon(c);
        if is_consonant(c) {
            if joined && c != 'ৎ' {
                let last = out.last_mut().unwrap();
                if last.cons.is_empty() {
                    (last.v, last.inherent, last.open, joined) = (Some('X'), false, true, false);
                    continue;
                }
                last.cons.push(c);
                last.v = Some('A');
                last.inherent = true;
            } else {
                let t = c == 'ৎ';
                out.push(Akshara { cons: vec![if t { 'त' } else { c }], v: (!t).then_some('A'), inherent: !t, at, ..Default::default() });
            }
            joined = false;
            continue;
        }
        if matches!(c, 'अ'..='औ' | 'ॠ') && vowel(c).is_some() {
            // ্য after an independent vowel (অ্যা) comes as a virama: handled below
            out.push(Akshara { v: vowel(c), inherent: c == 'अ', at, ..Default::default() });
            joined = false;
            continue;
        }
        let Some(last) = out.last_mut() else { continue };
        match c {
            NUKTA => {
                if let Some(k) = last.cons.last_mut() {
                    *k = match *k {
                        'क' => '\u{958}', 'ख' => '\u{959}', 'ग' => '\u{95A}', 'ज' => '\u{95B}', 'ड' => '\u{95C}', 'ढ' => '\u{95D}', 'फ' => '\u{95E}', 'य' => YYA,
                        k => k,
                    };
                }
            }
            VIRAMA => {
                if last.cons.is_empty() {
                    joined = true; // অ্যা
                } else {
                    last.v = None;
                    last.inherent = false;
                    joined = true;
                }
            }
            'ं' => last.anusvara = true,
            'ँ' => last.nasal = true,
            'ः' => last.visarga = true,
            AVAGRAHA => last.keep = true,
            '\u{200C}' => joined = false,
            'ा' if last.open => {}
            _ => {
                if let Some(v) = vowel(c) {
                    last.v = Some(v);
                    last.inherent = false;
                    joined = false;
                }
            }
        }
    }
    out
}

/// A consonant's sound: (ipa, aspirated, breathy).
fn sound(c: char, script: Script) -> (&'static str, Option<bool>, bool) {
    let hindi = script == Script::Hindi;
    match c {
        'क' | '\u{958}' => ("k", Some(false), false),
        'ख' => ("k", Some(true), false),
        '\u{959}' => ("x", None, false),
        'ग' => ("g", None, false),
        '\u{95A}' => ("ɣ", None, false),
        'घ' => ("g", None, true),
        'ङ' => ("ŋ", None, false),
        'च' => ("tʃ", Some(false), false),
        'छ' => ("tʃ", Some(true), false),
        'ज' => ("dʒ", None, false),
        'झ' => ("dʒ", None, true),
        '\u{95B}' => ("z", None, false),
        'ञ' => ("n", None, false),
        'ट' => ("ʈ", Some(false), false),
        'ठ' => ("ʈ", Some(true), false),
        'ड' => ("ɖ", None, false),
        'ढ' => ("ɖ", None, true),
        'ण' => (if hindi { "ɳ" } else { "n" }, None, false),
        'त' => ("t̪", Some(false), false),
        'थ' => ("t̪", Some(true), false),
        'द' => ("d", None, false),
        'ध' => ("d", None, true),
        'न' | 'ऩ' => ("n", None, false),
        'प' => ("p", Some(false), false),
        'फ' => ("p", Some(true), false),
        '\u{95E}' => ("f", None, false),
        'ब' => ("b", None, false),
        'भ' => ("b", None, true),
        'म' => ("m", None, false),
        'य' => (if hindi { "j" } else { "dʒ" }, None, false),
        YYA => ("j", None, false),
        'र' | 'ऱ' => ("ɾ", None, false),
        'ल' | 'ळ' | 'ऴ' => ("l", None, false),
        'व' => (if hindi { "ʋ" } else { "b" }, None, false),
        'श' | 'ष' => ("ʃ", None, false),
        'स' => (if hindi { "s" } else { "ʃ" }, None, false),
        'ह' => ("ɦ", None, false),
        RRA | '\u{95D}' => ("ɽ", None, false),
        _ => ("n", None, false),
    }
}
fn consonant(c: char, script: Script) -> Segment {
    let (ipa, aspirated, breathy) = sound(c, script);
    // the aspirated stops' long lag, against an unaspirated release the voice follows at once
    let vot = (aspirated == Some(true)).then_some(if ipa == "tʃ" { 0.06 } else { 0.075 });
    Segment { aspirated, vot, breathy: breathy.then_some(true), ..Segment::new(ipa) }
}
/// A doubled consonant: one closure, held.
fn doubled(mut s: Segment) -> Segment {
    s.dur = phoneme(&s.ipa, BodyMix::MALE).map(|p| p.dur * 1.8);
    s
}
/// A plain stop before its own aspirate (अच्छा, দুঃখ) is that aspirate, doubled.
fn doubles(a: char, b: char) -> bool {
    a == b || matches!((a, b), ('क', 'ख') | ('ग', 'घ') | ('च', 'छ') | ('ज', 'झ') | ('ट', 'ठ') | ('ड', 'ढ') | ('त', 'थ') | ('द', 'ध') | ('प', 'फ') | ('ब', 'भ'))
}
/// The nasal an anusvara stands for before `c`; None: it nasalises the vowel.
fn homorganic(c: char) -> Option<&'static str> {
    Some(match c {
        'क'..='ङ' | '\u{958}'..='\u{95A}' => "ŋ",
        'च'..='ञ' | 'त'..='न' | 'स' | 'श' | 'ष' | 'ल' | 'र' | '\u{95B}' => "n",
        'ट'..='ण' => "ɳ",
        'प'..='म' | '\u{95E}' | 'व' => "m",
        'ह' => "ŋ",
        _ => return None,
    })
}

/// Klatt's inherent and minimum lengths (ms), as neither language has English's.
fn nucleus(ipa: &str, script: Script) -> Segment {
    let ms = match (script, ipa) {
        (Script::Hindi, "ə" | "ɪ" | "ʊ") => [150.0, 60.0],
        (Script::Hindi, "a") => [255.0, 100.0],
        (Script::Hindi, _) => [225.0, 90.0],
        (_, "a" | "æ" | "ɔ") => [225.0, 85.0],
        (_, i) if i.chars().count() == 2 => [280.0, 120.0],
        _ => [200.0, 75.0],
    };
    Segment { inherent_ms: Some(ms), stress: Some(0), ..Segment::new(ipa) }
}

/// Words said otherwise than they are spelt, respelt akshara for akshara.
#[rustfmt::skip]
pub const HINDI_AS: &[(&str, &str)] = &[
    ("यह", "ये"), ("वह", "वो"), ("चिह्न", "चिन्ह"), ("ब्रह्म", "ब्रम्ह"),
];

#[rustfmt::skip]
pub const BENGALI_AS: &[(&str, &str)] = &[
    // এ said /æ/
    ("কেন", "ক্যানো"), ("যেন", "য্যানো"), ("হেন", "হ্যানো"), ("এক", "অ্যাক"), ("এখন", "অ্যাখোন"), ("এমন", "অ্যামোন"), ("কেমন", "ক্যামোন"),
    ("যেমন", "য্যামোন"), ("তেমন", "ত্যামোন"), ("এত", "অ্যাতো"), ("দেখা", "দ্যাখা"), ("খেলা", "খ্যালা"), ("বেলা", "ব্যালা"), ("মেলা", "ম্যালা"),
    ("ফেলা", "ফ্যালা"), ("একা", "অ্যাকা"), ("একলা", "অ্যাক্‌লা"), ("গেল", "গ্যালো"), ("গেছে", "গ্যাছে"), ("দেখ", "দ্যাখো"), ("খেলাঘর", "খ্যালাঘর"),
    ("ভেলা", "ভ্যালা"), ("হেলা", "হ্যালা"), ("যেথা", "য্যাথা"), ("হেথা", "হ্যাথা"), ("সেথা", "স্যাথা"), ("একটা", "অ্যাক্‌টা"),
    // a final vowel that is said
    ("কত", "কতো"), ("যত", "যতো"), ("তত", "ততো"), ("শত", "শতো"), ("মত", "মতো"), ("নত", "নতো"), ("রত", "রতো"), ("গত", "গতো"), ("হত", "হতো"),
    ("বড়", "বড়ো"), ("ছোট", "ছোটো"), ("ভাল", "ভালো"), ("কাল", "কাল"), ("কালো", "কালো"), ("আলো", "আলো"), ("তব", "তবো"), ("মম", "মমো"), ("নব", "নবো"), ("ভব", "ভবো"),
    ("হল", "হোলো"), ("হলো", "হোলো"), ("এল", "এলো"), ("এলো", "এলো"), ("ছিল", "ছিলো"), ("যাব", "যাবো"), ("পাব", "পাবো"), ("খাব", "খাবো"), ("চাব", "চাবো"), ("গাব", "গাবো"), ("রব", "রবো"),
    ("আছ", "আছো"), ("মহত", "মহৎ"), ("ঘন", "ঘনো"), ("প্রাণ", "প্রাণ"), ("সম", "সমো"), ("তৃণ", "তৃনো"), ("এগার", "এগারো"), ("বার", "বার"),
    ("কোন", "কোন্"), ("কোনো", "কোনো"),
    // ɔ and o
    ("করে", "কোরে"), ("বলে", "বোলে"), ("হবে", "হবে"), ("হয়ে", "হোয়ে"), ("হতে", "হোতে"), ("মতো", "মতো"), ("জগৎ", "জগৎ"), ("ওগো", "ওগো"), ("অসীম", "অশীম"), ("অধীর", "অধীর"), ("অনুপম", "অনুপমো"),
    ("মরি", "মোরি"), ("সখী", "শোখী"),
];

/// Verb stems whose vowel is silent before an ending (কর + তে is /kort̪e/).
#[rustfmt::skip]
const STEMS: &[&str] = &[
    "কর", "বল", "চল", "ধর", "পড়", "মর", "ভর", "ঝর", "নড়", "সর", "বস", "হাস", "ভাস", "আস", "থাক", "রাখ", "ডাক", "দেখ", "জান", "মান", "আন",
    "শোন", "শুন", "নাচ", "কাট", "ফির", "ছাড়", "পার", "মার", "বাজ", "সাজ", "জাগ", "লাগ", "ফুট", "দুল", "খেল", "বাঁধ", "কাঁদ", "উঠ", "ওঠ", "লিখ", "শিখ", "আপ", "আম", "তোম",
];
#[rustfmt::skip]
const ENDINGS: &[&str] = &[
    "তে", "লে", "বে", "ছে", "ছি", "ছ", "বি", "বো", "লাম", "তাম", "বেন", "ছেন", "লেন", "তেন", "তো", "লো", "ছিল", "ছিলে", "ছিলাম",
];
/// আপনি, আমরা, তোমরা and their cases: the same silence, in words that are not verbs.
const PRONOUNS: &[&str] = &["আপনি", "আপনা", "আমরা", "তোমরা"];

/// Precomposed and combined spellings of the same letter, one way (য + nukta → য়).
fn compose(w: &str) -> String {
    w.replace("ড\u{9BC}", "\u{9DC}").replace("ঢ\u{9BC}", "\u{9DD}").replace("য\u{9BC}", "\u{9DF}").replace("ো", "\u{9CB}").replace("\u{9C7}\u{9BE}", "\u{9CB}").replace("\u{9C7}\u{9D7}", "\u{9CC}").replace('\u{200D}', "")
}

/// A word's segments, each with the akshara it is written in, and where each akshara starts.
fn say(input: &str, script: Script) -> (Vec<(Segment, usize)>, Vec<usize>) {
    let word = compose(input);
    // the original's char positions: joiners go, so aksharas are counted in it separately
    let listed = match script {
        Script::Hindi => HINDI_AS,
        Script::Bengali => BENGALI_AS,
    };
    let respelt = listed.iter().find(|(w, _)| compose(w) == word).map(|(_, r)| compose(r));
    let starts: Vec<usize> = aksharas(input).iter().map(|a| a.at).collect();
    let a = aksharas(respelt.as_deref().unwrap_or(&word));
    let segs = match script {
        Script::Hindi => hindi(&a),
        Script::Bengali => bengali(&a, &word),
    };
    (segs, starts)
}

fn hindi(a: &[Akshara]) -> Vec<(Segment, usize)> {
    let n = a.len();
    let mut on: Vec<bool> = a.iter().map(|k| k.v.is_some()).collect();
    let firm = |k: &Akshara| !k.inherent || k.keep || k.anusvara || k.nasal || k.visarga || k.cons.is_empty();
    // the last vowel, unless a cluster needs it to be said (मित्र, सत्य)
    if n > 1 && on[n - 1] && !firm(&a[n - 1]) {
        let c = &a[n - 1].cons;
        let sonorant = |c: char| matches!(c, 'र' | 'य' | 'व' | 'ल' | 'म' | 'न' | 'ण');
        let clings = c.len() > 1 && sonorant(c[c.len() - 1]) && !sonorant(c[c.len() - 2]);
        on[n - 1] = clings;
    }
    // VC_CV, from the right
    for i in (1..n.saturating_sub(1)).rev() {
        let next = &a[i + 1];
        if on[i] && !firm(&a[i]) && a[i].cons.len() == 1 && on[i - 1] && !a[i - 1].anusvara && next.cons.len() == 1 && on[i + 1] {
            on[i] = false;
        }
    }
    let mut out: Vec<(Segment, usize)> = Vec::new();
    for (i, k) in a.iter().enumerate() {
        cluster(&k.cons, Script::Hindi, i, &mut out);
        let next = a.get(i + 1);
        if on[i] {
            // /ə/ beside ह
            let before_h = next.is_some_and(|x| x.cons == ['ह'] && x.inherent && (on[i + 1] || i + 2 <= n));
            let after_h = i > 0 && k.cons == ['ह'] && a[i - 1].inherent && on[i - 1];
            let ipa = match k.v.unwrap() {
                'A' if before_h || after_h => "ɛ",
                'A' => "ə",
                'a' => "a",
                'i' => "ɪ",
                'I' => "i",
                'u' => "ʊ",
                'U' => "u",
                'R' => {
                    out.push((Segment::new("ɾ"), i));
                    "ɪ"
                }
                'e' => "e",
                'E' => "ɛ",
                'o' => "o",
                'O' | 'C' => "ɔ",
                _ => "æ",
            };
            let mut v = nucleus(ipa, Script::Hindi);
            let nasal = k.anusvara.then(|| next.and_then(|x| x.cons.first()).and_then(|c| homorganic(*c))).flatten();
            let long = !matches!(ipa, "ə" | "ɪ" | "ʊ");
            v.nasalized = (k.nasal || (k.anusvara && (nasal.is_none() || long))).then_some(true);
            out.push((v, i));
            if let Some(m) = nasal {
                out.push((Segment::new(m), i));
            }
            if k.visarga && next.is_none() {
                out.push((Segment::new("ɦ"), i));
            }
        }
    }
    stress_hindi(&mut out);
    out
}

/// A cluster's consonants as they are, doubled ones as one.
fn cluster(cons: &[char], script: Script, at: usize, out: &mut Vec<(Segment, usize)>) {
    let mut i = 0;
    while i < cons.len() {
        let c = cons[i];
        // ज्ञ is /gj/, an ञ or न before a consonant takes its place
        if script == Script::Hindi && c == 'ज' && cons.get(i + 1) == Some(&'ञ') {
            out.push((Segment::new("g"), at));
            out.push((Segment::new("j"), at));
            i += 2;
            continue;
        }
        if cons.get(i + 1).is_some_and(|d| doubles(c, *d)) {
            out.push((doubled(consonant(cons[i + 1], script)), at));
            i += 2;
            continue;
        }
        out.push((consonant(c, script), at));
        i += 1;
    }
}

fn is_nucleus(s: &Segment) -> bool {
    s.inherent_ms.is_some()
}

/// Hindi stress: the heaviest syllable, the later of equals, but the last one only if it is
/// heavier than all the others.
fn stress_hindi(out: &mut [(Segment, usize)]) {
    let v: Vec<usize> = (0..out.len()).filter(|&i| is_nucleus(&out[i].0)).collect();
    let weight = |k: usize| {
        let i = v[k];
        let end = v.get(k + 1).copied().unwrap_or(out.len());
        let coda = (end - i - 1).saturating_sub(usize::from(k + 1 < v.len()));
        1 + usize::from(!matches!(out[i].0.ipa.as_str(), "ə" | "ɪ" | "ʊ")) + coda.min(2)
    };
    let Some(last) = v.len().checked_sub(1) else { return };
    let mut best = 0;
    for k in 1..=last {
        if weight(k) > weight(best) || (weight(k) == weight(best) && k != last) {
            best = k;
        }
    }
    for (k, &i) in v.iter().enumerate() {
        let long = !matches!(out[i].0.ipa.as_str(), "ə" | "ɪ" | "ʊ");
        out[i].0.stress = Some(if k == best { 1 } else if long { 2 } else { 0 });
    }
}

fn high(v: Option<char>) -> bool {
    matches!(v, Some('i' | 'I' | 'u' | 'U'))
}

fn bengali(a: &[Akshara], word: &str) -> Vec<(Segment, usize)> {
    let n = a.len();
    let mut on: Vec<bool> = a.iter().map(|k| k.v.is_some()).collect();
    let mut raised = false;
    let firm = |k: &Akshara| !k.inherent || k.keep || k.cons.is_empty();
    // a verb's ending (করতে), and আমরা, আপনার
    let verb = STEMS.iter().any(|s| word.strip_prefix(s).is_some_and(|e| ENDINGS.contains(&e)));
    if n > 2 && (verb || PRONOUNS.iter().any(|p| word.starts_with(p))) && !firm(&a[1]) {
        on[1] = false;
        raised = verb;
    }
    if n > 1 && on[n - 1] && !firm(&a[n - 1]) {
        let (k, p) = (&a[n - 1], &a[n - 2]);
        let c = k.cons[0];
        // said after a cluster, ং, ঃ, ঋ, ঐ, ঔ, on হ and ঢ়, in প্রিয়, and on the endings -িত -িল -িব, -েছ
        let said = k.cons.len() > 1 || p.anusvara || p.visarga || matches!(p.v, Some('R' | 'E' | 'O')) || matches!(c, 'ह' | '\u{95D}')
            || (c == YYA && matches!(p.v, Some('i' | 'I')))
            || (matches!(c, 'त' | 'ल' | 'ब') && p.v == Some('i') && n > 2) || (c == 'छ' && p.v == Some('e')) || (verb && c == 'छ') || (verb && c == 'ल');
        on[n - 1] = said || k.anusvara || k.visarga;
    }
    let mut out: Vec<(Segment, usize)> = Vec::new();
    for (i, k) in a.iter().enumerate() {
        let next = a.get(i + 1);
        // হাওয়া, ওয়ালা: the ও before য়া is its /w/
        if k.cons.is_empty() && k.v == Some('o') && !k.keep && next.is_some_and(|x| x.cons == [YYA] && x.v == Some('a')) {
            continue;
        }
        let ya = k.cons.len() > 1 && k.cons.last() == Some(&'य');
        let nasal_under = bengali_cluster(a, i, &mut out);
        if !on[i] {
            continue;
        }
        let written = k.v.unwrap();
        let ipa = match written {
            'A' => {
                let harmony = next.is_some_and(|x| on[i + 1] && high(x.v) || (x.cons.len() > 1 && x.cons.last() == Some(&'य')) || x.cons.starts_with(&['क', 'ष']) || x.cons.starts_with(&['ज', 'ञ']));
                let r_under = k.cons.len() > 1 && k.cons.last() == Some(&'र');
                let before_n = n == 2 && !on[1] && a[1].cons == ['न'];
                if ya && i == 0 {
                    if next.is_some_and(|x| high(x.v)) { "e" } else { "æ" }
                } else if i > 0 || (n == 1 && !k.anusvara) || raised || harmony || r_under || before_n {
                    "o"
                } else {
                    "ɔ"
                }
            }
            'a' if ya && i == 0 => "æ",
            'a' if i == 0 && k.cons.starts_with(&['ज', 'ञ']) => "æ",
            'a' => "a",
            'i' | 'I' => "i",
            'u' | 'U' => "u",
            'R' => {
                out.push((Segment::new("ɾ"), i));
                "i"
            }
            'e' => "e",
            'E' => "oi",
            'o' | 'C' => "o",
            'O' => "ou",
            _ => "æ",
        };
        let nasal = k.nasal || nasal_under;
        // ই, উ and ও after a vowel close it: ভাই, এই, বউ, যাও
        let glide = k.cons.is_empty() && matches!(written, 'i' | 'I' | 'u' | 'U' | 'o') && i > 0 && !a[i - 1].keep;
        let joined = glide.then(|| out.last()).flatten().and_then(|(p, _)| match (p.ipa.as_str(), ipa) {
            ("a", "i") => Some("ai"), ("e", "i") => Some("ei"), ("o", "i") => Some("oi"), ("u", "i") => Some("ui"),
            ("a", "u") => Some("au"), ("o", "u") => Some("ou"), ("e", "u") => Some("eu"), ("a", "o") => Some("au"), ("o" | "ɔ", "o") => Some("ou"),
            _ => None,
        });
        if let Some(d) = joined {
            let last = &mut out.last_mut().unwrap().0;
            let nasalized = last.nasalized.or(nasal.then_some(true));
            *last = Segment { nasalized, ..nucleus(d, Script::Bengali) };
        } else {
            let mut v = nucleus(ipa, Script::Bengali);
            v.nasalized = nasal.then_some(true);
            out.push((v, i));
        }
        if k.anusvara {
            out.push((Segment::new("ŋ"), i));
        }
    }
    // the first syllable is stressed
    for (k, s) in out.iter_mut().filter(|(s, _)| is_nucleus(s)).enumerate() {
        s.0.stress = Some(if k == 0 { 1 } else { 2 });
    }
    out
}

/// Akshara `i`'s consonants, with what the letters under them do; true: they nasalise the vowel.
fn bengali_cluster(a: &[Akshara], i: usize, out: &mut Vec<(Segment, usize)>) -> bool {
    const B: Script = Script::Bengali;
    let mut c: Vec<char> = a[i].cons.clone();
    let first = i == 0;
    // দুঃখ: a visarga doubles what follows
    let mut double = i > 0 && a[i - 1].visarga && c.len() == 1;
    let mut nasal = false;
    if c.is_empty() {
        return false;
    }
    if c == [YYA] {
        let round = i > 0 && matches!(a[i - 1].v, Some('o' | 'u' | 'U')) && a[i].v == Some('a');
        out.push((Segment::new(if round { "w" } else { "j" }), i));
        return false;
    }
    let mut lead: Vec<Segment> = Vec::new();
    // a leading র্ or nasal stays before the rest
    while c.len() > 1 && matches!(c[0], 'र' | 'ल' | 'ङ' | 'ञ' | 'ण' | 'न' | 'म') && !doubles(c[0], c[1]) {
        // ন্য, ন্ব, ম্ল: what is under the nasal is a ফলা, not a stop
        if matches!(c[1], 'य') && c[0] != 'र' || (c[1] == 'ब' && c[0] == 'न') || (c[0] == 'म' && matches!(c[1], 'र' | 'ल')) {
            break;
        }
        lead.push(consonant(c.remove(0), B));
    }
    let after_lead = !lead.is_empty();
    if c.starts_with(&['क', 'ष']) {
        c.splice(0..2, ['ख']);
        double = !first && !after_lead;
    } else if c.starts_with(&['ज', 'ञ']) {
        c.splice(0..2, ['ग']);
        double = !first;
    } else if c == ['ह', 'य'] {
        c = vec!['झ'];
        double = !first;
    }
    while c.len() > 1 {
        let (under, over) = (c[c.len() - 1], c[c.len() - 2]);
        match under {
            // য-ফলা: a colour on a first syllable's vowel, a doubling elsewhere
            'य' => double |= !first && !after_lead && c.len() == 2,
            // ব is where Devanagari has ब
            'ब' if over != 'म' && over != 'ब' => double |= !first && !after_lead && c.len() == 2 && over != 'ह',
            'म' if matches!(over, 'त' | 'द' | 'स' | 'श' | 'ष') => {
                nasal = true;
                double |= !first && !after_lead;
            }
            _ => break,
        }
        c.pop();
    }
    // শ and স are /s/ before a dental, র or ল
    let sharp = c.len() > 1 && matches!(c[0], 'स' | 'श') && !matches!(c[1], 'च' | 'छ' | 'म' | 'य' | 'स' | 'श');
    for s in lead {
        out.push((s, i));
    }
    let mut k = 0;
    while k < c.len() {
        let twin = c.get(k + 1).is_some_and(|d| doubles(c[k], *d));
        let mut s = consonant(if twin { c[k + 1] } else { c[k] }, B);
        if k == 0 && sharp {
            s = Segment::new("s");
        }
        if twin || (double && k == 0) {
            s = doubled(s);
        }
        out.push((s, i));
        k += 1 + usize::from(twin);
    }
    nasal
}

/// How many of the consonants between two vowels start the second syllable: the last, and the
/// stop before a glide, ɾ or l.
fn onset_len(c: &[Segment]) -> usize {
    let sonorant = |s: &Segment| matches!(s.ipa.as_str(), "ɾ" | "j" | "ʋ" | "l" | "w" | "m" | "n" | "ŋ" | "ɳ" | "ɽ");
    match c {
        [] => 0,
        [.., a, b] if matches!(b.ipa.as_str(), "ɾ" | "j" | "ʋ" | "l" | "w") && !sonorant(a) => 2,
        _ => 1,
    }
}

/// One word → its segments.
pub fn word(input: &str, script: Script) -> Vec<Segment> {
    say(input, script).0.into_iter().map(|(s, _)| s).collect()
}

/// One word → its sung syllables, each with its aksharas.
pub fn syllables(input: &str, script: Script) -> Vec<Syllable> {
    let (said, starts) = say(input, script);
    let segs: Vec<Segment> = said.iter().map(|(s, _)| s.clone()).collect();
    // the akshara of each vowel: a syllable's text runs from it to the next one's
    let at: Vec<usize> = said.iter().filter(|(s, _)| is_nucleus(s)).map(|(_, k)| *k).collect();
    let chars: Vec<char> = input.chars().collect();
    syllabify_by_length(&segs, onset_len)
        .into_iter()
        .enumerate()
        .map(|(k, s)| {
            let cut = |j: usize| if j == 0 { 0 } else { at.get(j).and_then(|&x| starts.get(x)).copied().unwrap_or(chars.len()) };
            let text: String = chars[cut(k).min(chars.len())..cut(k + 1).min(chars.len())].iter().filter(|c| !matches!(c, 'ऽ' | 'ঽ')).collect();
            Syllable { text: if text.is_empty() { "~".into() } else { text }, onset: s.onset, nucleus: s.nucleus, coda: s.coda, ..Default::default() }
        })
        .collect()
}

/// The front end of one of the two scripts, for lyrics.
pub struct Indic(pub Script);

impl FrontEnd for Indic {
    fn starts(&self, c: char) -> bool {
        script_of(c) == Some(self.0) && (is_consonant(canon(c)) || matches!(canon(c), 'अ'..='औ' | 'ॠ'))
    }
    fn continues(&self, c: char) -> bool {
        script_of(c) == Some(self.0) || matches!(c, '\u{200C}' | '\u{200D}')
    }
    fn word(&self, word: &str) -> Vec<Syllable> {
        syllables(word, self.0)
    }
}

// ---------------------------------------------------------------- numbers
#[rustfmt::skip]
const HINDI_NUMBERS: [&str; 100] = [
    "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ", "दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
    "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस", "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
    "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चौवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास", "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
    "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर", "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उन्यासी",
    "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी", "नब्बे", "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पंचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे",
];
#[rustfmt::skip]
const BENGALI_NUMBERS: [&str; 100] = [
    "শূন্য", "এক", "দুই", "তিন", "চার", "পাঁচ", "ছয়", "সাত", "আট", "নয়", "দশ", "এগারো", "বারো", "তেরো", "চোদ্দো", "পনেরো", "ষোলো", "সতেরো", "আঠারো", "উনিশ",
    "কুড়ি", "একুশ", "বাইশ", "তেইশ", "চব্বিশ", "পঁচিশ", "ছাব্বিশ", "সাতাশ", "আটাশ", "উনত্রিশ", "ত্রিশ", "একত্রিশ", "বত্রিশ", "তেত্রিশ", "চৌত্রিশ", "পঁয়ত্রিশ", "ছত্রিশ", "সাঁইত্রিশ", "আটত্রিশ", "উনচল্লিশ",
    "চল্লিশ", "একচল্লিশ", "বিয়াল্লিশ", "তেতাল্লিশ", "চুয়াল্লিশ", "পঁয়তাল্লিশ", "ছেচল্লিশ", "সাতচল্লিশ", "আটচল্লিশ", "উনপঞ্চাশ", "পঞ্চাশ", "একান্ন", "বাহান্ন", "তিপ্পান্ন", "চুয়ান্ন", "পঞ্চান্ন", "ছাপ্পান্ন", "সাতান্ন", "আটান্ন", "উনষাট",
    "ষাট", "একষট্টি", "বাষট্টি", "তেষট্টি", "চৌষট্টি", "পঁয়ষট্টি", "ছেষট্টি", "সাতষট্টি", "আটষট্টি", "উনসত্তর", "সত্তর", "একাত্তর", "বাহাত্তর", "তিয়াত্তর", "চুয়াত্তর", "পঁচাত্তর", "ছিয়াত্তর", "সাতাত্তর", "আটাত্তর", "উনআশি",
    "আশি", "একাশি", "বিরাশি", "তিরাশি", "চুরাশি", "পঁচাশি", "ছিয়াশি", "সাতাশি", "অষ্টআশি", "উননব্বই", "নব্বই", "একানব্বই", "বিরানব্বই", "তিরানব্বই", "চুরানব্বই", "পঁচানব্বই", "ছিয়ানব্বই", "সাতানব্বই", "আটানব্বই", "নিরানব্বই",
];

fn number_words(digits: &str, script: Script) -> String {
    let (ones, scales, hundred) = match script {
        Script::Hindi => (&HINDI_NUMBERS, [(10_000_000, "करोड़"), (100_000, "लाख"), (1_000, "हज़ार")], " सौ"),
        Script::Bengali => (&BENGALI_NUMBERS, [(10_000_000, "কোটি"), (100_000, "লাখ"), (1_000, "হাজার")], "শো"),
    };
    // a phone number, a leading zero or a number past the crores is read digit by digit
    let Some(mut n) = digits.parse::<u64>().ok().filter(|n| *n < 1_000_000_000 && (digits.len() == 1 || !digits.starts_with('0'))) else {
        return digits.bytes().map(|b| ones[usize::from(b - b'0')]).collect::<Vec<_>>().join(" ");
    };
    if n == 0 {
        return ones[0].into();
    }
    let mut out: Vec<String> = Vec::new();
    for (scale, name) in scales {
        if n >= scale {
            out.push(format!("{} {name}", ones[(n / scale) as usize]));
            n %= scale;
        }
    }
    if n >= 100 {
        out.push(format!("{}{hundred}", ones[(n / 100) as usize]));
        n %= 100;
    }
    if n > 0 {
        out.push(ones[n as usize].into());
    }
    out.join(" ")
}

/// The text's numbers as words of its script (Devanagari, Bengali and ASCII digits; "1,00,000" is
/// one number), and its dandas as full stops.
pub fn expand_numbers(text: &str) -> String {
    let script = text.chars().find_map(script_of).unwrap_or(Script::Hindi);
    let c: Vec<char> = text
        .chars()
        .map(|c| match c as u32 {
            d @ 0x966..=0x96F => char::from(b'0' + (d - 0x966) as u8),
            d @ 0x9E6..=0x9EF => char::from(b'0' + (d - 0x9E6) as u8),
            0x964 | 0x965 => '.',
            _ => c,
        })
        .collect();
    let digit = |i: usize| c.get(i).is_some_and(char::is_ascii_digit);
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < c.len() {
        if !digit(i) {
            out.push(c[i]);
            i += 1;
            continue;
        }
        let mut whole = String::new();
        while digit(i) || (c.get(i) == Some(&',') && digit(i + 1) && digit(i + 2)) {
            if c[i] != ',' {
                whole.push(c[i]);
            }
            i += 1;
        }
        out.push_str(&number_words(&whole, script));
        if c.get(i) == Some(&'.') && digit(i + 1) {
            i += 1;
            out.push_str(if script == Script::Hindi { " दशमलव" } else { " দশমিক" });
            while digit(i) {
                out.push(' ');
                out.push_str(&number_words(&c[i].to_string(), script));
                i += 1;
            }
        }
        if c.get(i).is_some_and(|c| c.is_alphanumeric()) {
            out.push(' ');
        }
    }
    out
}

/// A stretch of text in either script → its segments and words, for speech; the other text in it
/// goes to `other` (Latin words).
pub fn speak_words(text: &str, mut other: impl FnMut(&str) -> (Vec<Segment>, Vec<String>)) -> (Vec<Segment>, Vec<String>) {
    let (mut segs, mut words) = (Vec::new(), Vec::new());
    let c: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < c.len() {
        let k = script_of(c[i]);
        let mut j = i + 1;
        while j < c.len() && (script_of(c[j]) == k || (k.is_some() && matches!(c[j], '\u{200C}' | '\u{200D}'))) {
            j += 1;
        }
        let run: String = c[i..j].iter().collect();
        i = j;
        match k {
            Some(script) => {
                let mut w = word(&run, script);
                let Some(last) = w.last_mut() else { continue };
                last.word_end = Some(true);
                segs.append(&mut w);
                words.push(run.replace(['ऽ', 'ঽ'], ""));
            }
            None if run.chars().any(char::is_alphanumeric) => {
                let (mut s, mut w) = other(&run);
                segs.append(&mut s);
                words.append(&mut w);
            }
            None => {}
        }
    }
    (segs, words)
}
