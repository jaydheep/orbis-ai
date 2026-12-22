// Tamil script -> English letters, so Tamil reads like "Tanglish" (for example "பங்கு" -> "pangu").
const V = { அ: "a", ஆ: "aa", இ: "i", ஈ: "ee", உ: "u", ஊ: "oo", எ: "e", ஏ: "ae", ஐ: "ai", ஒ: "o", ஓ: "o", ஔ: "au", ஃ: "h" };
const S = { "ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "ae", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au" };
const C = {
  க: "k", ங: "ng", ச: "s", ஞ: "nj", ட: "t", ண: "n", த: "th", ந: "n", ப: "p", ம: "m", ய: "y", ர: "r", ல: "l", வ: "v", ழ: "zh", ள: "l", ற: "r", ன: "n",
  ஜ: "j", ஷ: "sh", ஸ: "s", ஹ: "h",
};
const VOICE = { k: "g", t: "d", th: "dh", p: "b" };
const NASAL = new Set(["ங", "ஞ", "ண", "ந", "ம", "ன"]);
const PULLI = "்";

export function tamilToLatin(text) {
  const ch = [...text];
  let out = "";
  let prevVowel = false;
  let prevNasal = false;
  let prevCons = null;
  const reset = () => { prevVowel = false; prevNasal = false; prevCons = null; };
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (V[c]) { out += V[c]; prevVowel = true; prevNasal = false; prevCons = null; continue; }
    if (C[c]) {
      const next = ch[i + 1];
      if (c === "க" && next === PULLI && ch[i + 2] === "ஷ") { out += "ksh"; i += 2; reset(); continue; }
      let base = C[c];
      if (next === PULLI) {
        out += c === "ங" ? "n" : base; // consonant at the end of a syllable keeps its hard sound; "ங்க" reads as "nga"
        prevNasal = NASAL.has(c); prevCons = c; prevVowel = false; i++;
        continue;
      }
      if ((prevVowel || prevNasal) && VOICE[base] && prevCons !== c) base = VOICE[base];
      if (S[next]) { out += base + S[next]; i++; } else { out += base + "a"; }
      prevVowel = true; prevNasal = false; prevCons = null;
      continue;
    }
    out += c;
    reset();
  }
  return out;
}
