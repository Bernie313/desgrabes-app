"""OCR de un PDF escaneado (imágenes) -> texto -> archivo .docx legible y cargable.

Uso:
    python ocr_file.py "pdfs\\nombre del archivo.pdf"

Genera un ".docx" junto al original, con el sufijo "(OCR)". Ese .docx sí se puede
cargar al app con el flujo normal.
"""
import io
import os
import sys
from pathlib import Path

import pymupdf
import pytesseract
from docx import Document
from PIL import Image, ImageOps

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
# La carpeta con los idiomas (spa, eng, osd). Se pasa por variable de entorno.
os.environ["TESSDATA_PREFIX"] = str(Path(__file__).parent / "tessdata")
CONFIG = "--psm 3"   # segmentación automática
DPI = 300


def preparar(img: Image.Image) -> Image.Image:
    """Escala de grises + auto-contraste para mejorar la lectura."""
    img = img.convert("L")
    img = ImageOps.autocontrast(img, cutoff=2)
    return img


def corregir_rotacion(img: Image.Image) -> Image.Image:
    """Detecta y corrige la orientación con OSD (recupera páginas rotadas)."""
    try:
        osd = pytesseract.image_to_osd(img)
        rot = int(next(l for l in osd.splitlines() if "Rotate:" in l).split(":")[1])
        if rot:
            img = img.rotate(-rot, expand=True, fillcolor="white")
    except Exception:
        pass
    return img


def ocr_pdf(src: Path) -> str:
    doc = pymupdf.open(src)
    print(f"Páginas: {len(doc)}")
    partes = []
    for i, page in enumerate(doc):
        pix = page.get_pixmap(matrix=pymupdf.Matrix(DPI / 72, DPI / 72))
        img = Image.open(io.BytesIO(pix.tobytes("png")))
        txt = pytesseract.image_to_string(img, lang="spa", config=CONFIG).strip()
        partes.append(txt)
        print(f"  Página {i + 1}: {len(txt)} caracteres extraídos")
    return "\n\n".join(partes)


def main():
    if len(sys.argv) < 2:
        print('Uso: python ocr_file.py "pdfs\\archivo.pdf"')
        return
    src = Path(sys.argv[1])
    if not src.exists():
        print(f"No existe: {src}")
        return

    texto = ocr_pdf(src)
    salida = src.with_name(src.stem + " (OCR).docx")
    d = Document()
    for linea in texto.split("\n"):
        d.add_paragraph(linea)
    d.save(salida)

    print(f"\nGuardado: {salida.name}")
    print("\n=== VISTA PREVIA (primeros 1500 caracteres) ===")
    print(texto[:1500])


if __name__ == "__main__":
    main()
