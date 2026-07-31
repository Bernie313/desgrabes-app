"""Genera manifest.csv automáticamente a partir de los archivos en pdfs/.

Deriva el 'topic' del nombre del archivo (quitando numeración tipo '1 ', '3.2 ',
'Tema 37 ', 'Clase 16. '). El resto de campos usa valores por defecto editables.
Escribe con comillas correctas para nombres que contienen comas.
"""

import csv
import re
from pathlib import Path

PDF_DIR = Path("pdfs")
SUPPORTED = {".pdf", ".pptx", ".docx"}

DEFAULT_COURSE = "Obstetricia y Ginecología"
DEFAULT_SUBJECT = "Obstetricia y Ginecología"
DEFAULT_YEAR = "4to"
DEFAULT_PROFESSOR = ""

# Quita prefijos de enumeración al inicio del nombre.
PREFIX_RE = re.compile(
    r"^(tema\s+\d+[\s._:\-]*(parte\s+\d+)?|clase\s+\d+[\s._:\-]*|\d+(\.\d+)?[\s._:\-]+)",
    re.IGNORECASE,
)


def derive_topic(filename: str) -> str:
    stem = Path(filename).stem
    topic = PREFIX_RE.sub("", stem).strip()
    topic = re.sub(r"\s+", " ", topic)
    # Limpia sufijos de paginación tipo "(1)".
    topic = re.sub(r"\s*\(\d+\)\s*$", "", topic).strip()
    return topic or stem


def main():
    files = sorted(
        f for f in PDF_DIR.iterdir() if f.is_file() and f.suffix.lower() in SUPPORTED
    )
    rows = []
    for f in files:
        rows.append(
            {
                "filename": f.name,
                "course": DEFAULT_COURSE,
                "subject": DEFAULT_SUBJECT,
                "year": DEFAULT_YEAR,
                "professor": DEFAULT_PROFESSOR,
                "topic": derive_topic(f.name),
                "class_date": "",
            }
        )

    fieldnames = ["filename", "course", "subject", "year", "professor", "topic", "class_date"]
    with open("manifest.csv", "w", newline="", encoding="utf-8") as out:
        writer = csv.DictWriter(out, fieldnames=fieldnames, quoting=csv.QUOTE_MINIMAL)
        writer.writeheader()
        writer.writerows(rows)

    print(f"manifest.csv generado con {len(rows)} archivos.")
    print("\nVista previa de temas derivados:")
    for r in rows:
        print(f"  {r['filename']}  ->  TEMA: {r['topic']}")


if __name__ == "__main__":
    main()
