"""Script de ingesta offline: PDF -> texto -> chunks -> embeddings -> Supabase.

Uso:
    python ingest.py                  # procesa todos los PDFs listados en manifest.csv
    python ingest.py --only archivo.pdf

Requiere un archivo .env (ver .env.example) con SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
y VOYAGE_API_KEY. Se corre desde una laptop, nunca desde el frontend.
"""

import argparse
import csv
import os
import sys
import time
from pathlib import Path

import docx
import pdfplumber
import voyageai
from dotenv import load_dotenv
from pptx import Presentation
from supabase import create_client

from chunking import approx_token_count, chunk_text, normalize_text

EMBEDDING_MODEL = "voyage-multilingual-2"  # confirmar nombre vigente del modelo al momento de correr
EMBEDDING_BATCH_SIZE = 4          # lotes pequeños (~3-4K tokens) para respetar 10K TPM del tier gratuito
EMBEDDING_PACE_SECONDS = 21       # ~3 peticiones/min para respetar 3 RPM del tier gratuito


def load_manifest(manifest_path: Path) -> dict:
    manifest = {}
    with manifest_path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            filename = row.get("filename", "").strip()
            if filename:
                manifest[filename] = row
    return manifest


def extract_text_pdf(pdf_path: Path) -> str:
    pages_text = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            page_text = page.extract_text() or ""
            pages_text.append(page_text)
    return "\n\n".join(pages_text)


def extract_text_pptx(pptx_path: Path) -> str:
    slides_text = []
    prs = Presentation(pptx_path)
    for slide in prs.slides:
        parts = []
        for shape in slide.shapes:
            if shape.has_text_frame and shape.text_frame.text.strip():
                parts.append(shape.text_frame.text.strip())
            # Texto dentro de tablas de la diapositiva.
            if shape.has_table:
                for row in shape.table.rows:
                    cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if cells:
                        parts.append(" | ".join(cells))
        if parts:
            slides_text.append("\n".join(parts))
    return "\n\n".join(slides_text)


def extract_text_docx(docx_path: Path) -> str:
    document = docx.Document(docx_path)
    parts = [p.text.strip() for p in document.paragraphs if p.text.strip()]
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    return "\n\n".join(parts)


def extract_text(source_path: Path) -> str:
    suffix = source_path.suffix.lower()
    if suffix == ".pdf":
        raw = extract_text_pdf(source_path)
    elif suffix == ".pptx":
        raw = extract_text_pptx(source_path)
    elif suffix == ".docx":
        raw = extract_text_docx(source_path)
    else:
        raise ValueError(f"Formato no soportado: {suffix} ({source_path.name})")
    return normalize_text(raw)


def upsert_document(supabase, filename: str, meta: dict) -> str:
    payload = {
        "source_filename": filename,
        "course": meta.get("course") or None,
        "subject": meta.get("subject") or None,
        "year": meta.get("year") or None,
        "professor": meta.get("professor") or None,
        "topic": meta.get("topic") or None,
        "class_date": meta.get("class_date") or None,
    }
    existing = (
        supabase.table("documents")
        .select("id")
        .eq("source_filename", filename)
        .execute()
    )
    if existing.data:
        document_id = existing.data[0]["id"]
        supabase.table("documents").update(payload).eq("id", document_id).execute()
        # Re-ingesta: borrar chunks previos de este documento antes de re-insertar.
        supabase.table("chunks").delete().eq("document_id", document_id).execute()
        return document_id

    inserted = supabase.table("documents").insert(payload).execute()
    return inserted.data[0]["id"]


def embed_texts(voyage_client, texts: list[str]) -> list[list[float]]:
    import voyageai.error

    embeddings = []
    total_batches = (len(texts) + EMBEDDING_BATCH_SIZE - 1) // EMBEDDING_BATCH_SIZE
    for batch_num, i in enumerate(range(0, len(texts), EMBEDDING_BATCH_SIZE), start=1):
        batch = texts[i : i + EMBEDDING_BATCH_SIZE]
        while True:
            try:
                result = voyage_client.embed(batch, model=EMBEDDING_MODEL, input_type="document")
                embeddings.extend(result.embeddings)
                break
            except voyageai.error.RateLimitError:
                print("    (límite de velocidad de Voyage; esperando 60s y reintentando...)")
                time.sleep(60)
        print(f"    lote {batch_num}/{total_batches} embebido")
        if batch_num < total_batches:
            time.sleep(EMBEDDING_PACE_SECONDS)  # pausa para no exceder el tier gratuito
    return embeddings


def ingest_pdf(supabase, voyage_client, pdf_path: Path, meta: dict):
    print(f"Procesando {pdf_path.name}...")
    text = extract_text(pdf_path)
    if not text:
        print(f"  ADVERTENCIA: no se extrajo texto de {pdf_path.name} (¿PDF escaneado?). Se omite.")
        return

    chunks = chunk_text(text)
    print(f"  {len(chunks)} fragmentos generados")

    document_id = upsert_document(supabase, pdf_path.name, meta)
    embeddings = embed_texts(voyage_client, chunks)

    rows = [
        {
            "document_id": document_id,
            "chunk_index": idx,
            "chunk_text": chunk,
            "token_count": approx_token_count(chunk),
            "embedding": embedding,
        }
        for idx, (chunk, embedding) in enumerate(zip(chunks, embeddings))
    ]
    supabase.table("chunks").insert(rows).execute()
    print(f"  Listo: {len(rows)} fragmentos insertados para document_id={document_id}")


def document_has_chunks(supabase, filename: str) -> bool:
    """True si el archivo ya está cargado (tiene fragmentos en la base)."""
    existing = supabase.table("documents").select("id").eq("source_filename", filename).execute()
    if not existing.data:
        return False
    doc_id = existing.data[0]["id"]
    cnt = supabase.table("chunks").select("id", count="exact").eq("document_id", doc_id).limit(1).execute()
    return bool(cnt.count and cnt.count > 0)


def main():
    # La consola de Windows (cp1252) no puede imprimir acentos; forzamos UTF-8 para no romper.
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="Procesar solo este archivo (nombre tal cual en manifest.csv)")
    parser.add_argument("--force", action="store_true", help="Recargar aunque ya esté cargado")
    args = parser.parse_args()

    load_dotenv()
    supabase_url = os.environ["SUPABASE_URL"]
    supabase_key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    voyage_key = os.environ["VOYAGE_API_KEY"]
    pdf_dir = Path(os.environ.get("PDF_DIR", "./pdfs"))

    supabase = create_client(supabase_url, supabase_key)
    voyage_client = voyageai.Client(api_key=voyage_key)

    manifest_path = Path(__file__).parent / "manifest.csv"
    manifest = load_manifest(manifest_path)

    if not manifest:
        print(f"ADVERTENCIA: {manifest_path} está vacío. Agrega filas antes de ingerir.")
        sys.exit(1)

    targets = [args.only] if args.only else list(manifest.keys())

    procesados = 0
    ya_estaban = 0
    fuera_de_carpeta = 0
    for filename in targets:
        meta = manifest.get(filename)
        if not meta:
            continue
        pdf_path = pdf_dir / filename
        if not pdf_path.exists():
            fuera_de_carpeta += 1  # ya cargado antes y removido de la carpeta: normal
            continue
        if not args.force and not args.only and document_has_chunks(supabase, filename):
            ya_estaban += 1
            continue
        ingest_pdf(supabase, voyage_client, pdf_path, meta)
        procesados += 1

    print()
    print("=" * 50)
    if procesados:
        print(f"  ¡LISTO! Fuentes nuevas cargadas: {procesados}")
    else:
        print("  No había fuentes nuevas por cargar.")
    if ya_estaban:
        print(f"  (Ya estaban cargadas y se omitieron: {ya_estaban})")
    print("=" * 50)


if __name__ == "__main__":
    main()
