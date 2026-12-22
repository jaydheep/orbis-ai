# Tamil script -> English letters ("Tanglish"), used when the Tamil comes from a translation engine.
V = {"அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e", "ஏ": "ae", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au", "ஃ": "h"}
S = {"ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "ae", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au"}
C = {
    "க": "k", "ங": "ng", "ச": "s", "ஞ": "nj", "ட": "t", "ண": "n", "த": "th", "ந": "n", "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ல": "l", "வ": "v", "ழ": "zh", "ள": "l", "ற": "r", "ன": "n",
    "ஜ": "j", "ஷ": "sh", "ஸ": "s", "ஹ": "h",
}
VOICE = {"k": "g", "t": "d", "th": "dh", "p": "b"}
NASAL = set("ஙஞணநமன")
PULLI = "்"


def tamil_to_latin(text: str) -> str:
    ch = list(text)
    out = []
    prev_v = prev_n = False
    prev_c = None
    i = 0
    while i < len(ch):
        c = ch[i]
        nxt = ch[i + 1] if i + 1 < len(ch) else None
        if c in V:
            out.append(V[c]); prev_v, prev_n, prev_c = True, False, None; i += 1
            continue
        if c in C:
            if c == "க" and nxt == PULLI and i + 2 < len(ch) and ch[i + 2] == "ஷ":
                out.append("ksh"); prev_v = prev_n = False; prev_c = None; i += 3
                continue
            base = C[c]
            if nxt == PULLI:  # consonant at the end of a syllable keeps its hard sound; "ங்க" reads as "nga"
                out.append("n" if c == "ங" else base); prev_n, prev_c, prev_v = c in NASAL, c, False; i += 2
                continue
            if (prev_v or prev_n) and base in VOICE and prev_c != c:
                base = VOICE[base]
            if nxt in S:
                out.append(base + S[nxt]); i += 2
            else:
                out.append(base + "a"); i += 1
            prev_v, prev_n, prev_c = True, False, None
            continue
        out.append(c); prev_v = prev_n = False; prev_c = None; i += 1
    return "".join(out)
