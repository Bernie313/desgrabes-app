"""Agrega al manifest.csv los archivos de pdfs/ que aún no estén registrados.
Reescribe el archivo completo (existentes + nuevos) para evitar problemas de formato.
"""
import argparse
import csv
import re
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

PDF_DIR = Path("pdfs")
SUPPORTED = {".pdf", ".pptx", ".docx"}
DEFAULT_COURSE = "Obstetricia y Ginecología"
DEFAULT_YEAR = "4to"
FIELDNAMES = ["filename", "course", "subject", "year", "professor", "topic", "class_date"]

PREFIX_RE = re.compile(
    r"^(tema\s+\d+[\s._:\-]*(parte\s+\d+)?|clase\s+\d+[\s._:\-]*|\d+(\.\d+)?[\s._:\-]+)",
    re.IGNORECASE,
)


def derive_topic(filename: str) -> str:
    stem = Path(filename).stem
    t = PREFIX_RE.sub("", stem)
    t = t.replace("_", " ")
    t = re.sub(r"\s*\(\d+\)\s*$", "", t)              # sufijo "(1)"
    t = re.sub(r"\s+V\d+\s*$", "", t, flags=re.IGNORECASE)  # sufijo de versión "V3"
    t = re.sub(r"\s+", " ", t).strip()
    return t or stem


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--course", default=DEFAULT_COURSE, help="Materia de los archivos nuevos")
    parser.add_argument("--year", default=DEFAULT_YEAR, help="Año (ej. 4to, 5to)")
    args = parser.parse_args()
    course = (args.course or DEFAULT_COURSE).strip()
    year = (args.year or DEFAULT_YEAR).strip()

    with open("manifest.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    existentes = {r["filename"] for r in rows}

    files = sorted(f for f in PDF_DIR.iterdir() if f.is_file() and f.suffix.lower() in SUPPORTED)
    nuevos = [f for f in files if f.name not in existentes]

    if not nuevos:
        print("No hay archivos nuevos por agregar.")
        return

    print(f"Materia: {course}  |  Año: {year}")
    for fl in nuevos:
        rows.append({
            "filename": fl.name,
            "course": course,
            "subject": course,
            "year": year,
            "professor": "",
            "topic": derive_topic(fl.name),
            "class_date": "",
        })

    with open("manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDNAMES, quoting=csv.QUOTE_MINIMAL)
        w.writeheader()
        w.writerows(rows)

    print(f"Agregados {len(nuevos)} archivos nuevos al manifest:")
    for fl in nuevos:
        print(f"  {fl.name}  ->  TEMA: {derive_topic(fl.name)}")


if __name__ == "__main__":
    main()
