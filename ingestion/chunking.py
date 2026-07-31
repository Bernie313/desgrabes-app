"""Chunking ajustado a transcripciones de clase (texto largo, hablado, pocos encabezados).

Estrategia: dividir primero por párrafos; si un párrafo excede el tamaño objetivo,
subdividir por oraciones. Acumular párrafos/oraciones hasta alcanzar el tamaño
objetivo de fragmento, con solapamiento entre fragmentos consecutivos.

El conteo de tokens es una aproximación por palabras (no se usa un tokenizer real
para evitar una dependencia pesada) - suficiente para dimensionar los fragmentos,
no para facturación exacta.
"""

import re

TARGET_WORDS = 600      # ~800-900 tokens aprox.
OVERLAP_WORDS = 110     # ~150 tokens aprox.
SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


def normalize_text(raw_text: str) -> str:
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _split_paragraph_into_sentence_groups(paragraph: str, target_words: int):
    sentences = SENTENCE_SPLIT_RE.split(paragraph.strip())
    groups, current, current_words = [], [], 0
    for sentence in sentences:
        words = len(sentence.split())
        if current and current_words + words > target_words:
            groups.append(" ".join(current))
            current, current_words = [], 0
        current.append(sentence)
        current_words += words
    if current:
        groups.append(" ".join(current))
    return groups


def chunk_text(text: str, target_words: int = TARGET_WORDS, overlap_words: int = OVERLAP_WORDS):
    """Devuelve una lista de fragmentos de texto con solapamiento entre consecutivos."""
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]

    # Aplana párrafos largos en sub-grupos por oración antes de acumular.
    units = []
    for paragraph in paragraphs:
        if len(paragraph.split()) > target_words:
            units.extend(_split_paragraph_into_sentence_groups(paragraph, target_words))
        else:
            units.append(paragraph)

    chunks = []
    current_units, current_words = [], 0
    for unit in units:
        unit_words = len(unit.split())
        if current_units and current_words + unit_words > target_words:
            chunks.append(" ".join(current_units))
            # Solapamiento: retener las últimas `overlap_words` palabras del chunk anterior.
            tail_words = " ".join(current_units).split()[-overlap_words:]
            current_units = [" ".join(tail_words)] if tail_words else []
            current_words = len(tail_words)
        current_units.append(unit)
        current_words += unit_words

    if current_units:
        chunks.append(" ".join(current_units))

    return [c.strip() for c in chunks if c.strip()]


def approx_token_count(text: str) -> int:
    return int(len(text.split()) * 1.3)
