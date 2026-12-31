//! Hindi and Bengali spelling → sounds (`phonetics::indic`), in lyrics and in speech.
use chimera::phonetics::indic::{expand_numbers, syllables, word, Script, BENGALI_AS, HINDI_AS};
use chimera::phonetics::inventory::phoneme;
use chimera::phonetics::Segment;
use chimera::anatomy::human::BodyMix;

fn ipa(w: &str, s: Script) -> String {
    word(w, s).iter().map(|x: &Segment| format!("{}{}{}{}", x.ipa, if x.aspirated == Some(true) || x.breathy == Some(true) { "ʰ" } else { "" }, if x.nasalized == Some(true) { "~" } else { "" }, if x.dur.is_some() { "ː" } else { "" })).collect()
}
fn text(w: &str, s: Script) -> String {
    syllables(w, s).iter().map(|x| x.text.as_str()).collect::<Vec<_>>().join("|")
}

#[test]
fn hindi_words() {
    let bad: Vec<String> = [
        ("नमस्ते", "nəməst̪e"), ("भारत", "bʰaɾət̪"), ("लड़का", "ləɽka"), ("समझना", "səmədʒʰna"), ("समझ", "səmədʒʰ"), ("जनता", "dʒənt̪a"), ("कमल", "kəməl"),
        ("सरकार", "səɾkaɾ"), ("राजनीति", "ɾadʒnit̪ɪ"), ("पहला", "pɛɦla"), ("शहर", "ʃɛɦɛɾ"), ("कहना", "kɛɦna"), ("कहा", "kəɦa"), ("यह", "je"), ("वह", "ʋo"),
        ("मित्र", "mɪt̪ɾə"), ("सत्य", "sət̪jə"), ("दोस्त", "dost̪"), ("धर्म", "dʰəɾm"), ("अच्छा", "ətʃʰːa"), ("हिन्दी", "ɦɪndi"), ("हिंदी", "ɦɪndi"), ("चाँद", "tʃa~d"),
        ("मैं", "mɛ~"), ("हैं", "ɦɛ~"), ("पंख", "pəŋkʰ"), ("संसार", "sənsaɾ"), ("ज्ञान", "gjan"), ("ऋतु", "ɾɪt̪ʊ"), ("कृष्ण", "kɾɪʃɳə"), ("ज़मीन", "zəmin"), ("फ़िर", "fɪɾ"),
        ("और", "ɔɾ"), ("ऑफ़िस", "ɔfɪs"), ("न", "nə"), ("जनऽ", "dʒənə"), ("बचपन", "bətʃpən"), ("क्षमा", "kʃəma"), ("रहना", "ɾɛɦna"), ("पढ़ना", "pəɽna"), ("घंटा", "gʰəɳʈa"),
    ].iter().filter(|(w, i)| ipa(w, Script::Hindi) != *i).map(|(w, i)| format!("{w}: {} for {i}", ipa(w, Script::Hindi))).collect();
    assert!(bad.is_empty(), "{bad:#?}");
}

#[test]
fn bengali_words() {
    let bad: Vec<String> = [
        ("আমার", "amaɾ"), ("সোনার", "ʃonaɾ"), ("বাংলা", "baŋla"), ("ভালোবাসি", "bʰalobaʃi"), ("কলম", "kɔlom"), ("কবি", "kobi"), ("মধু", "modʰu"), ("মন", "mon"), ("জল", "dʒɔl"),
        ("শব্দ", "ʃɔbdo"), ("সত্য", "ʃot̪ːo"), ("লক্ষ", "lokʰːo"), ("ক্ষমা", "kʰɔma"), ("জ্ঞান", "gæn"), ("বিজ্ঞান", "bigːan"), ("পদ্ম", "pɔdːo~"), ("আত্মা", "at̪ːa~"), ("জন্ম", "dʒɔnmo"),
        ("বিশ্ব", "biʃːo"), ("স্বামী", "ʃami"), ("ব্যথা", "bæt̪ʰa"), ("ব্যক্তি", "bekt̪i"), ("কন্যা", "konːa"), ("সন্ধ্যা", "ʃondʰa"), ("প্রথম", "pɾot̪ʰom"), ("প্রিয়", "pɾijo"),
        ("কেন", "kæno"), ("দেখা", "dækʰa"), ("লেখা", "lekʰa"), ("এক", "æk"), ("এখন", "ækʰon"), ("কত", "kɔt̪o"), ("তব", "t̪ɔbo"), ("আমরা", "amɾa"), ("করতে", "koɾt̪e"), ("বলবে", "bolbe"),
        ("চরণে", "tʃɔɾone"), ("ভাই", "bʰai"), ("যাও", "dʒau"), ("লও", "lou"), ("এই", "ei"), ("বই", "boi"), ("হাওয়া", "ɦawa"), ("মায়া", "maja"), ("সময়", "ʃɔmoj"), ("দুঃখ", "dukʰːo"), ("চাঁদ", "tʃa~d"), ("গান", "gan"),
        ("রং", "ɾɔŋ"), ("হঠাৎ", "ɦɔʈʰat̪"), ("দেহ", "deɦo"), ("ছিল", "tʃʰilo"), ("সহ্য", "ʃodʒʰːo"), ("আনন্দ", "anondo"), ("স্থান", "st̪ʰan"), ("মৌন", "mouno"), ("অতি", "ot̪i"), ("সঙ্গে", "ʃɔŋge"), ("আকাশ", "akaʃ"),
    ].iter().filter(|(w, i)| ipa(w, Script::Bengali) != *i).map(|(w, i)| format!("{w}: {} for {i}", ipa(w, Script::Bengali))).collect();
    assert!(bad.is_empty(), "{bad:#?}");
}

#[test]
fn syllables_keep_their_letters() {
    for (w, s, t) in [
        ("नमस्ते", Script::Hindi, "न|म|स्ते"), ("भारत", Script::Hindi, "भा|रत"), ("लड़का", Script::Hindi, "लड़|का"), ("जनऽ", Script::Hindi, "ज|न"), ("आई", Script::Hindi, "आ|ई"),
        ("আমার", Script::Bengali, "আ|মার"), ("ভালোবাসি", Script::Bengali, "ভা|লো|বা|সি"), ("এই", Script::Bengali, "এই"), ("হাওয়া", Script::Bengali, "হাও|য়া"), ("কেন", Script::Bengali, "কে|ন"), ("একলা", Script::Bengali, "এক|লা"), ("যাঽই", Script::Bengali, "যা|ই"),
    ] {
        assert_eq!(text(w, s).replace("য\u{9BC}", "\u{9DF}"), t.replace("য\u{9BC}", "\u{9DF}"), "{w}");
    }
}

#[test]
fn every_sound_is_in_the_inventory_and_no_spelling_is_lost() {
    // every consonant with every vowel sign, alone and in clusters, in both scripts
    for (s, base, signs) in [(Script::Hindi, 0x915..=0x939u32, 0x93E..=0x94Cu32), (Script::Bengali, 0x995..=0x9B9, 0x9BE..=0x9CC)] {
        for c in base.clone().filter_map(char::from_u32) {
            for v in signs.clone().filter_map(char::from_u32) {
                for w in [format!("{c}{v}"), format!("{c}{c}{v}{c}"), format!("क{c}"), format!("{c}\u{94D}")] {
                    for q in syllables(&w, s) {
                        for x in q.onset.iter().chain(&q.coda) {
                            assert!(phoneme(&x.ipa, BodyMix::MALE).is_some(), "{w}: {}", x.ipa);
                        }
                    }
                    let joined: String = syllables(&w, s).iter().map(|q| q.text.as_str()).collect();
                    assert!(joined == w || joined.is_empty() || joined.contains('~'), "{w} came out as {joined}");
                }
            }
        }
    }
}

#[test]
fn respellings_keep_the_aksharas() {
    // a syllable's text is cut from the word as typed, so both spellings must have as many
    for (list, s) in [(HINDI_AS, Script::Hindi), (BENGALI_AS, Script::Bengali)] {
        for (w, _) in list {
            let joined: String = syllables(w, s).iter().map(|q| q.text.as_str()).collect();
            assert_eq!(joined, *w);
        }
    }
}

#[test]
fn numbers_are_read_out() {
    assert_eq!(expand_numbers("मेरे पास २५ हैं।"), "मेरे पास पच्चीस हैं.");
    assert_eq!(expand_numbers("आज 1,25,300"), "आज एक लाख पच्चीस हज़ार तीन सौ");
    assert_eq!(expand_numbers("আমার ১২টা"), "আমার বারো টা");
    assert_eq!(expand_numbers("দাম 2.5"), "দাম দুই দশমিক পাঁচ");
}
