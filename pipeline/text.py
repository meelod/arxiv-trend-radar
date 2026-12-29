"""Deterministic text tools: key phrases, labels and extractive summaries.

Every sentence these functions return is copied from an abstract, and every
label is a phrase that occurs in the papers it describes.
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Dict, List, Sequence

import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, CountVectorizer

# Words that are common in any abstract and say nothing about the topic.
ACADEMIC = """
paper papers propose proposes proposed proposing present presents presented introduce introduces
introduced introducing method methods methodology approach approaches framework frameworks model models
modeling result results show shows showed shown demonstrate demonstrates demonstrated experiment
experiments experimental evaluate evaluates evaluated evaluation evaluations performance achieve achieves
achieved achieving improve improves improved improving improvement improvements existing novel new state
art state-of-the-art sota outperform outperforms outperforming significant significantly based using use used uses
user users work works study studies studied problem problems task tasks data dataset datasets benchmark benchmarks
baseline baselines different various multiple including include includes provide provides provided
high higher highest low lower large larger small smaller better best effective effectively efficient
efficiently efficiency real world real-world time times number set sets setting settings single general specific
key critical important crucial recent recently current currently future address addresses addressing
challenge challenges challenging limited limitations limitation potential enable enables enabling allow allows
learning learn learns learned training train trained test testing tested deep neural network networks machine
algorithm algorithms technique techniques analysis analyze system systems design designed develop developed
developing leverage leverages leveraging integrate integrates integrating combining combine combines
information process processing structure structures feature features input inputs output outputs
quality accuracy accurate strong robust robustness scale scalable scaling complex complexity
simple average mean overall total respectively compared comparison comparable comprehensive extensive
extensively systematic systematically type types level levels step steps stage stages stage two-stage one two three four five first
second third finally furthermore moreover however additionally specifically despite while often remains remain
require requires required requiring need needs help make makes making capture captures capturing
key-value across within without beyond toward towards via per non code available publicly open source open-source
https http com github io ours et al ie eg i.e e.g vs etc ability able capability capabilities
direct directly explicit explicitly standard traditional conventional widely domain domains
application applications increasing increasingly reduce reduces reduced reducing reduction
language-model million billion percent points point case cases consistent consistently diverse range
effectiveness findings finding reveal reveals understanding understand insight insights support supports
""".split()
STOP = sorted(set(ENGLISH_STOP_WORDS) | set(ACADEMIC))
# Fine inside a phrase ("language model agents"), too vague on their own.
WEAK_ALONE = {
    "language", "ai", "llm", "llms", "image", "images", "video", "visual", "text", "query", "queries",
    "control", "human", "reasoning", "generation", "agent", "agents", "policy", "policies", "graph",
    "vision", "knowledge", "attention", "token", "tokens", "context", "memory", "search", "optimization",
    "prediction", "detection", "semantic", "local", "global", "dynamic", "adaptive", "space", "action",
    "actions", "representation", "representations", "software", "security", "hardware", "robot", "robots",
}


def doc_text(p: dict) -> str:
    return f"{p.get('title') or ''}. {p.get('title') or ''}. {p.get('summary') or ''}"


# Too common to start a phrase or stand alone, but fine as its last word:
# "reinforcement learning", "diffusion models", "recommender systems".
TAILS = {"learning", "models", "model", "networks", "network", "systems", "system", "processing", "design", "training",
         "testing", "analysis", "information", "understanding", "optimization", "work", "algorithms"}
HEADS = {"time", "deep", "machine", "real", "open", "information"}  # may start one: "time series"
# True of half the papers in any group, so useless as its name.
GENERIC = {"language model", "language models", "machine learning", "deep learning", "neural network", "neural networks",
           "deep neural networks", "deep neural", "generative models", "generative model", "artificial intelligence",
           "computer vision", "learning models", "reasoning models", "deep learning models", "machine learning models",
           "machine learning model", "global model", "error rate", "llm", "llms", "natural language", "language processing",
           "natural language processing", "project page", "project website", "success rate", "success rates", "prior work",
           "ground truth", "answer questions", "upper bounds", "main results", "f1 scores", "f1 score", "wide range",
           "computational cost", "future work", "multi-agent", "long-horizon", "fine-tuning", "fine-tuned"}
MONTHS = {"january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december"}
_STOP = set(STOP) | MONTHS
_ENGLISH = set(ENGLISH_STOP_WORDS)
_WORD = re.compile(r"[a-z][a-z0-9\-]+")


def analyze(text: str) -> List[str]:
    """One- to three-word phrases whose words are adjacent within a clause."""
    out: List[str] = []
    for clause in re.split(r"[^\w\s\-]+|\s-+\s|--+", text.lower()):
        w = _WORD.findall(clause)
        for i, first in enumerate(w):
            if first in _STOP and first not in HEADS:
                continue
            if first not in _STOP:
                out.append(first)
            if i + 1 < len(w) and w[i + 1] not in _ENGLISH:
                second = w[i + 1]
                if second not in _STOP or second in TAILS:
                    out.append(f"{first} {second}")
                if i + 2 < len(w) and (w[i + 2] not in _STOP or w[i + 2] in TAILS):
                    out.append(f"{first} {second} {w[i + 2]}")
    return out


def make_vectorizer(n_docs: int) -> CountVectorizer:
    return CountVectorizer(
        analyzer=analyze,
        binary=True,
        min_df=2 if n_docs < 3000 else max(5, n_docs // 4000),
        max_df=0.4,
        max_features=60000,
    )


def distinctive_terms(X, terms: np.ndarray, labels: np.ndarray, top: int = 40) -> Dict[int, List[str]]:
    """Terms over-represented in each cluster relative to everything else.

    Score = share of the cluster's papers using the term x log lift over the corpus.
    """
    n = X.shape[0]
    df = np.asarray(X.sum(axis=0)).ravel()
    lengths = np.array([t.count(" ") + 1 for t in terms])
    boost = np.where(lengths == 1, 0.7, np.where(lengths == 2, 1.3, 1.2))
    out: Dict[int, List[str]] = {}
    for c in sorted(set(int(x) for x in labels)):
        mask = labels == c
        inside = np.asarray(X[mask].sum(axis=0)).ravel()
        share = inside / max(mask.sum(), 1)
        lift = np.log((share + 1e-6) / (df / n + 1e-6))
        score = np.where(inside >= min(3, mask.sum()), share * np.clip(lift, 0, None) * boost, 0)
        order = score.argsort()[::-1][:top]
        picked = [i for i in order if score[i] > 0]
        # "industrial anomaly" is only a fragment when nearly every use of it is
        # "industrial anomaly detection".
        out[c] = [str(terms[i]) for i in picked
                  if not any(inside[j] >= 0.7 * inside[i] and f" {terms[i]} " in f" {terms[j]} " for j in picked if j != i)]
    return out


def _stem(w: str) -> str:
    w = w.lower()
    return w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w


def surface_form(term: str, texts: Sequence[str]) -> str | None:
    """The way authors actually write `term`, or None if the words never sit together."""
    pat = re.compile(r"(?<![\w-])" + r"[\s]+".join(re.escape(w) for w in term.split()) + r"(?![\w-])", re.I)
    found: Counter = Counter()
    for t in texts:
        found.update(" ".join(m.split()) for m in pat.findall(t))
    if not found:
        return None
    # Abstracts are mostly lower case, titles are Title Case. Prefer the running-text
    # form unless the word is an acronym or a name everywhere.
    lower = sum(n for f, n in found.items() if f == f.lower())
    if lower >= 0.15 * sum(found.values()):
        return term if term == term.lower() else term.lower()
    return found.most_common(1)[0][0]


def pick_phrases(cands: Sequence[str], texts: Sequence[str], n: int) -> List[str]:
    """First n candidates that are real phrases and do not repeat each other."""
    out: List[str] = []
    used: List[set] = []
    for t in cands:
        words = [_stem(w) for part in t.split() for w in part.split("-")]
        if len(set(words)) < len(words):
            continue
        if " " not in t and t in WEAK_ALONE:
            continue
        ws = set(words) - {_stem(w) for w in TAILS}
        if any(ws & u for u in used):
            continue
        s = surface_form(t, texts)
        if s is None:
            continue
        out.append(s)
        used.append(ws)
        if len(out) == n:
            break
    return out


def label_phrases(cands: Sequence[str], texts: Sequence[str], n: int = 5) -> List[str]:
    """Phrases for naming a group: multi-word ones first, they are far more specific."""
    cands = [c for c in cands if c not in GENERIC]
    multi = [c for c in cands[:30] if " " in c]
    single = [c for c in cands if " " not in c]
    head = pick_phrases(multi, texts, 2)
    if not head:  # hyphenated words ("feed-forward") are usually just adjectives
        head = pick_phrases(multi + [c for c in single[:20] if "-" in c] + single[:10], texts, 2)
    rest = pick_phrases(list(head) + [c for c in list(cands) if c not in head and c.lower() not in {h.lower() for h in head}], texts, n)
    out = list(head)
    for r in rest:
        if r.lower() not in {o.lower() for o in out}:
            out.append(r)
    return (out or pick_phrases(single, texts, n))[:n]


def sentence_case(s: str) -> str:
    return s[:1].upper() + s[1:] if s else s


def make_label(phrases: Sequence[str]) -> str:
    if not phrases:
        return "Mixed topics"
    if len(phrases) == 1:
        return sentence_case(phrases[0])
    return sentence_case(f"{phrases[0]} and {phrases[1]}")


# ---------------------------------------------------------------------------
# Extractive summaries
# ---------------------------------------------------------------------------

_ABBREV = re.compile(r"\b(e\.g|i\.e|et al|vs|Fig|Eq|Sec|cf|approx|resp|Dr|No|U\.S|a\.k\.a|w\.r\.t)\.\s", re.I)


def clean(text: str) -> str:
    """Strip the LaTeX that commonly survives in arXiv metadata."""
    t = " ".join((text or "").split())
    t = re.sub(r"\\(?:textbf|textit|emph|texttt|textsc|mathrm|mathbf|text|underline)\s*\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\(?:url|href)\{([^{}]*)\}(?:\{([^{}]*)\})?", lambda m: m.group(2) or m.group(1), t)
    for a, b in (("\\%", "%"), ("\\times", "×"), ("\\sim", "~"), ("\\approx", "≈"), ("\\pm", "±"), ("\\geq", "≥"),
                 ("\\leq", "≤"), ("\\&", "&"), ("\\_", "_"), ("\\$", "＄"), ("~\\cite", ""), ("``", '"'), ("''", '"')):
        t = t.replace(a, b)
    t = re.sub(r"\$([^$]{1,60})\$", r"\1", t)
    return t.replace("＄", "$").strip()


def sentences(text: str) -> List[str]:
    t = _ABBREV.sub(lambda m: m.group(0).replace(". ", ".\u00a0"), clean(text))
    parts = re.split(r"(?<=[.!?])\s+(?=[\"“(]?[A-Z0-9])", t)
    return [p.replace("\u00a0", " ").strip() for p in parts if len(p.split()) >= 5]


_CONTRIB = re.compile(
    r"\b(we|this (?:paper|work|article|study|survey|report)|our (?:work|paper|approach|method|framework)|here,? we)\b.{0,60}?"
    r"\b(propose|introduce|present|develop|design|build|show|study|investigate|examine|analy[sz]e|argue|describe|"
    r"evaluate|formali[sz]e|conduct|release|propos|offer|provide|explore|survey|review|audit|compare|identify|ask|find|prove)", re.I)
_RESULT = re.compile(r"(\d+(?:\.\d+)?\s?(?:%|×|x\b)|outperform|we find|we show|results (?:show|indicate|suggest)|reveal|achiev)", re.I)


def contribution(summary: str, limit: int = 340) -> str:
    """The sentence where the authors say what they did."""
    s = sentences(summary)
    if not s:
        return ""
    hits = [x for x in s if _CONTRIB.search(x)]
    best = hits[0] if hits else s[min(1, len(s) - 1)]
    return shorten(best, limit)


def finding(summary: str, not_this: str = "", limit: int = 300) -> str:
    """A later sentence reporting a result, preferring one with a number in it."""
    s = [x for x in sentences(summary)[1:] if shorten(x, limit) != not_this and x[:80] != not_this[:80]]
    hits = [x for x in s if _RESULT.search(x)]
    if not hits:
        return ""
    numbered = [x for x in hits if re.search(r"\d", x)]
    return shorten((numbered or hits)[-1], limit)


def shorten(s: str, limit: int) -> str:
    if len(s) <= limit:
        return s
    cut = s[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "…"


def join_and(items: Sequence[str]) -> str:
    items = list(items)
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]
