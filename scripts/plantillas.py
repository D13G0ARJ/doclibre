"""Genera las plantillas de DocLibre en public/plantillas/.

Uso:  python scripts/plantillas.py
Requiere python-docx y openpyxl.
"""
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

SALIDA = Path(__file__).resolve().parent.parent / "public" / "plantillas"
SALIDA.mkdir(parents=True, exist_ok=True)

AZUL = RGBColor(0x1F, 0x3A, 0x68)
GRIS = RGBColor(0x5F, 0x66, 0x73)


# ---------------------------------------------------------------- Word

def documento():
    d = Document()
    sec = d.sections[0]
    sec.page_width, sec.page_height = Cm(21.59), Cm(27.94)  # Carta
    sec.left_margin = sec.right_margin = Cm(2.5)
    sec.top_margin = sec.bottom_margin = Cm(2.5)
    normal = d.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.15
    for nombre, tam in (("Heading 1", 14), ("Heading 2", 12), ("Title", 24)):
        st = d.styles[nombre]
        st.font.name = "Calibri"
        st.font.size = Pt(tam)
        st.font.color.rgb = AZUL
        st.font.bold = True
    return d


def parrafo(d, texto="", negrita=False, tam=None, color=None, alin=None, antes=None, despues=None, cursiva=False):
    p = d.add_paragraph()
    if texto:
        r = p.add_run(texto)
        r.bold = negrita
        r.italic = cursiva
        if tam:
            r.font.size = Pt(tam)
        if color:
            r.font.color.rgb = color
    if alin is not None:
        p.alignment = alin
    if antes is not None:
        p.paragraph_format.space_before = Pt(antes)
    if despues is not None:
        p.paragraph_format.space_after = Pt(despues)
    return p


def linea_inferior(p, color="1F3A68", grosor=8):
    pPr = p._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    b = OxmlElement("w:bottom")
    b.set(qn("w:val"), "single")
    b.set(qn("w:sz"), str(grosor))
    b.set(qn("w:space"), "1")
    b.set(qn("w:color"), color)
    bdr.append(b)
    pPr.append(bdr)


def sombrear(celda, color):
    tcPr = celda._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    tcPr.append(shd)


def tabla(d, filas, anchos=None, encabezado=True):
    t = d.add_table(rows=len(filas), cols=len(filas[0]))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, fila in enumerate(filas):
        for j, texto in enumerate(fila):
            c = t.cell(i, j)
            c.text = ""
            r = c.paragraphs[0].add_run(texto)
            c.paragraphs[0].paragraph_format.space_after = Pt(2)
            if encabezado and i == 0:
                r.bold = True
                r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
                sombrear(c, "1F3A68")
            if anchos:
                c.width = Cm(anchos[j])
    d.add_paragraph()
    return t


def carta():
    d = documento()
    parrafo(d, "Ciudad, día de mes de año", alin=WD_ALIGN_PARAGRAPH.RIGHT, despues=24)
    parrafo(d, "Señor(a)", despues=0)
    parrafo(d, "Nombre del destinatario", negrita=True, despues=0)
    parrafo(d, "Cargo", despues=0)
    parrafo(d, "Empresa o institución", despues=0)
    parrafo(d, "Presente.-", despues=18)
    p = parrafo(d, despues=18)
    p.add_run("Asunto: ").bold = True
    p.add_run("escribe aquí el motivo de la carta")
    parrafo(d, "Reciba un cordial saludo.", despues=12)
    for t in (
        "Escribe aquí el primer párrafo: preséntate y explica brevemente el motivo por el que escribes.",
        "En el segundo párrafo desarrolla los detalles: hechos, fechas, cantidades o lo que el destinatario necesite saber para responder.",
        "Cierra con lo que esperas: una respuesta, una reunión o una acción concreta, y agradece su atención.",
    ):
        p = parrafo(d, t, despues=12)
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    parrafo(d, "Atentamente,", antes=12, despues=48)
    parrafo(d, "______________________________", despues=0)
    parrafo(d, "Tu nombre y apellido", negrita=True, despues=0)
    parrafo(d, "C.I. 00.000.000", despues=0)
    parrafo(d, "Teléfono · correo", color=GRIS, despues=0)
    d.save(SALIDA / "carta.docx")


def curriculum():
    d = documento()
    parrafo(d, "TU NOMBRE COMPLETO", negrita=True, tam=24, color=AZUL, despues=0)
    parrafo(d, "Profesión u oficio", tam=13, color=GRIS, despues=4)
    p = parrafo(d, "Ciudad · +58 000 000 0000 · correo@ejemplo.com · C.I. 00.000.000", tam=10, color=GRIS, despues=14)
    linea_inferior(p)

    def seccion(titulo):
        h = d.add_heading(titulo.upper(), level=1)
        h.paragraph_format.space_before = Pt(14)
        h.paragraph_format.space_after = Pt(4)
        linea_inferior(h, "B8C2D6", 4)

    seccion("Perfil")
    parrafo(d, "Dos o tres líneas sobre ti: qué sabes hacer, cuántos años de experiencia tienes y qué tipo de trabajo buscas.")

    seccion("Experiencia laboral")
    for cargo, lugar, fechas in (
        ("Cargo más reciente", "Empresa · Ciudad", "2022 – actualidad"),
        ("Cargo anterior", "Empresa · Ciudad", "2019 – 2022"),
    ):
        p = parrafo(d, despues=0)
        p.add_run(cargo).bold = True
        p.add_run(f"   {fechas}").font.color.rgb = GRIS
        parrafo(d, lugar, cursiva=True, color=GRIS, despues=2)
        for logro in ("Logro o responsabilidad principal.", "Otro logro, con cifras si es posible."):
            d.add_paragraph(logro, style="List Bullet")

    seccion("Educación")
    for titulo, lugar in (("Título obtenido", "Institución · año"), ("Curso o certificación", "Institución · año")):
        parrafo(d, titulo, negrita=True, despues=0)
        parrafo(d, lugar, color=GRIS, despues=6)

    seccion("Habilidades")
    for h in ("Habilidad técnica", "Programas que manejas", "Habilidad personal (trabajo en equipo, liderazgo…)"):
        d.add_paragraph(h, style="List Bullet")

    seccion("Idiomas")
    parrafo(d, "Español (nativo) · Inglés (nivel)")

    seccion("Referencias")
    parrafo(d, "Nombre de la referencia · cargo · teléfono", despues=0)
    parrafo(d, "Nombre de la referencia · cargo · teléfono")
    d.save(SALIDA / "curriculum.docx")


def informe():
    d = documento()
    parrafo(d, "TÍTULO DEL INFORME", negrita=True, tam=22, color=AZUL, alin=WD_ALIGN_PARAGRAPH.CENTER, antes=24, despues=4)
    p = parrafo(d, "Subtítulo o área", tam=13, color=GRIS, alin=WD_ALIGN_PARAGRAPH.CENTER, despues=18)
    linea_inferior(p)
    t = tabla(d, [["Preparado por", "Nombre y cargo"], ["Dirigido a", "Nombre y cargo"], ["Fecha", "dd/mm/aaaa"]], [4.5, 11], encabezado=False)
    for i in range(3):
        sombrear(t.cell(i, 0), "E8EDF6")
        t.cell(i, 0).paragraphs[0].runs[0].bold = True

    secciones = [
        ("1. Introducción", "Explica de qué trata el informe, por qué se hizo y qué período o tema cubre."),
        ("2. Desarrollo", "Describe lo que se hizo o se observó. Usa subtítulos si hay varios temas."),
    ]
    for titulo, texto in secciones:
        d.add_heading(titulo, level=1)
        parrafo(d, texto)
    d.add_heading("3. Resultados", level=1)
    parrafo(d, "Resume los datos principales. Puedes usar una tabla como esta:")
    tabla(d, [["Indicador", "Meta", "Resultado", "Observación"], ["Indicador 1", "100", "95", ""], ["Indicador 2", "50", "60", ""], ["Indicador 3", "20", "18", ""]], [5, 2.8, 2.8, 5.4])
    d.add_heading("4. Conclusiones", level=1)
    for c in ("Primera conclusión.", "Segunda conclusión."):
        d.add_paragraph(c, style="List Number")
    d.add_heading("5. Recomendaciones", level=1)
    for c in ("Primera recomendación.", "Segunda recomendación."):
        d.add_paragraph(c, style="List Bullet")
    d.save(SALIDA / "informe.docx")


def acta():
    d = documento()
    parrafo(d, "ACTA DE REUNIÓN", negrita=True, tam=20, color=AZUL, alin=WD_ALIGN_PARAGRAPH.CENTER, despues=2)
    p = parrafo(d, "Nombre de la organización o equipo", color=GRIS, alin=WD_ALIGN_PARAGRAPH.CENTER, despues=14)
    linea_inferior(p)
    t = tabla(d, [["Fecha", "dd/mm/aaaa", "Hora", "00:00"], ["Lugar", "Sala / dirección / en línea", "Acta N°", "001"]], [2.5, 6.5, 2.5, 4.5], encabezado=False)
    for i in range(2):
        for j in (0, 2):
            sombrear(t.cell(i, j), "E8EDF6")
            t.cell(i, j).paragraphs[0].runs[0].bold = True
    d.add_heading("Asistentes", level=1)
    for a in ("Nombre · cargo", "Nombre · cargo", "Nombre · cargo"):
        d.add_paragraph(a, style="List Bullet")
    d.add_heading("Orden del día", level=1)
    for a in ("Lectura del acta anterior.", "Punto a tratar.", "Punto a tratar.", "Puntos varios."):
        d.add_paragraph(a, style="List Number")
    d.add_heading("Desarrollo", level=1)
    parrafo(d, "Resume lo conversado en cada punto del orden del día.")
    d.add_heading("Acuerdos", level=1)
    tabla(d, [["N°", "Acuerdo", "Responsable", "Fecha límite"], ["1", "", "", ""], ["2", "", "", ""], ["3", "", "", ""]], [1.2, 8, 3.8, 3])
    parrafo(d, "Sin más que tratar, se cierra la reunión a las 00:00.", antes=6, despues=36)
    f = d.add_table(rows=2, cols=2)
    f.alignment = WD_TABLE_ALIGNMENT.CENTER
    for j, rol in enumerate(("Presidente(a) / Coordinador(a)", "Secretario(a)")):
        f.cell(0, j).text = "______________________________"
        f.cell(1, j).text = rol
        for i in range(2):
            f.cell(i, j).paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
    d.save(SALIDA / "acta.docx")


# ---------------------------------------------------------------- Excel

FINO = Side(style="thin", color="B8C2D6")
BORDE = Border(left=FINO, right=FINO, top=FINO, bottom=FINO)
TITULO = Font(name="Calibri", size=16, bold=True, color="1F3A68")
SUB = Font(name="Calibri", size=10, color="5F6673")
ENC = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
ENC_FONDO = PatternFill("solid", fgColor="1F3A68")
TOTAL_FONDO = PatternFill("solid", fgColor="E8EDF6")
NEGRITA = Font(name="Calibri", size=11, bold=True)
MONEDA = "#,##0.00"


def hoja(titulo, subtitulo, anchos):
    wb = Workbook()
    ws = wb.active
    ws.title = titulo[:31]
    ws["A1"] = titulo
    ws["A1"].font = TITULO
    ws["A2"] = subtitulo
    ws["A2"].font = SUB
    for i, a in enumerate(anchos, start=1):
        ws.column_dimensions[get_column_letter(i)].width = a
    ws.row_dimensions[1].height = 26
    return wb, ws


def encabezado(ws, fila, textos, col=1):
    for j, t in enumerate(textos):
        c = ws.cell(row=fila, column=col + j, value=t)
        c.font = ENC
        c.fill = ENC_FONDO
        c.border = BORDE
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[fila].height = 22


def celda(ws, fila, col, valor=None, fmt=None, negrita=False, fondo=None, alin=None):
    c = ws.cell(row=fila, column=col, value=valor)
    c.border = BORDE
    c.font = NEGRITA if negrita else Font(name="Calibri", size=11)
    if fmt:
        c.number_format = fmt
    if fondo:
        c.fill = fondo
    if alin:
        c.alignment = Alignment(horizontal=alin)
    return c


def presupuesto():
    wb, ws = hoja("Presupuesto mensual", "Mes: ________   ·   Escribe los montos y todo se calcula solo.", [30, 16, 16, 16])
    encabezado(ws, 4, ["Ingresos", "Monto"])
    ingresos = ["Sueldo", "Ingresos extra", "Otros"]
    for i, t in enumerate(ingresos):
        celda(ws, 5 + i, 1, t)
        celda(ws, 5 + i, 2, None, MONEDA)
    fi = 5 + len(ingresos)
    celda(ws, fi, 1, "Total ingresos", negrita=True, fondo=TOTAL_FONDO)
    celda(ws, fi, 2, f"=SUM(B5:B{fi - 1})", MONEDA, True, TOTAL_FONDO)

    g0 = fi + 2
    encabezado(ws, g0, ["Gastos", "Presupuestado", "Real", "Diferencia"])
    gastos = ["Alquiler / vivienda", "Comida", "Servicios (luz, agua, gas)", "Internet y teléfono", "Transporte", "Salud", "Educación", "Ropa", "Entretenimiento", "Ahorro", "Otros"]
    for i, t in enumerate(gastos):
        f = g0 + 1 + i
        celda(ws, f, 1, t)
        celda(ws, f, 2, None, MONEDA)
        celda(ws, f, 3, None, MONEDA)
        celda(ws, f, 4, f"=B{f}-C{f}", MONEDA)
    gt = g0 + 1 + len(gastos)
    celda(ws, gt, 1, "Total gastos", negrita=True, fondo=TOTAL_FONDO)
    for col, letra in ((2, "B"), (3, "C"), (4, "D")):
        celda(ws, gt, col, f"=SUM({letra}{g0 + 1}:{letra}{gt - 1})", MONEDA, True, TOTAL_FONDO)

    b = gt + 2
    celda(ws, b, 1, "Balance (ingresos − gastos)", negrita=True, fondo=TOTAL_FONDO)
    celda(ws, b, 2, f"=B{fi}-C{gt}", MONEDA, True, TOTAL_FONDO)
    wb.save(SALIDA / "presupuesto.xlsx")


def inventario():
    wb, ws = hoja("Inventario", "Cuando el stock llega al mínimo, la columna Estado dice «Reponer».", [11, 28, 16, 10, 10, 14, 16, 12])
    encabezado(ws, 4, ["Código", "Producto", "Categoría", "Stock", "Mínimo", "Costo unit.", "Valor total", "Estado"])
    ejemplos = [("P-001", "Producto de ejemplo", "Categoría", 25, 10, 2.5), ("P-002", "Otro producto", "Categoría", 5, 8, 4.75)]
    n = 30
    for i in range(n):
        f = 5 + i
        datos = ejemplos[i] if i < len(ejemplos) else (None,) * 6
        celda(ws, f, 1, datos[0])
        celda(ws, f, 2, datos[1])
        celda(ws, f, 3, datos[2])
        celda(ws, f, 4, datos[3], "0")
        celda(ws, f, 5, datos[4], "0")
        celda(ws, f, 6, datos[5], MONEDA)
        celda(ws, f, 7, f'=IF(B{f}="","",D{f}*F{f})', MONEDA)
        celda(ws, f, 8, f'=IF(B{f}="","",IF(D{f}<=E{f},"Reponer","OK"))', alin="center")
    t = 5 + n
    celda(ws, t, 6, "Total", negrita=True, fondo=TOTAL_FONDO)
    celda(ws, t, 7, f"=SUM(G5:G{t - 1})", MONEDA, True, TOTAL_FONDO)
    ws.freeze_panes = "A5"
    wb.save(SALIDA / "inventario.xlsx")


def cotizacion():
    wb, ws = hoja("COTIZACIÓN", "Tu empresa · RIF J-00000000-0 · teléfono · correo", [9, 40, 15, 16])
    ws["D1"] = "N° 0001"
    ws["D1"].font = Font(name="Calibri", size=12, bold=True, color="1F3A68")
    ws["D1"].alignment = Alignment(horizontal="right")
    filas_cliente = [("Cliente:", ""), ("RIF / C.I.:", ""), ("Dirección:", ""), ("Fecha:", "dd/mm/aaaa")]
    for i, (k, v) in enumerate(filas_cliente):
        ws.cell(row=4 + i, column=1, value=k).font = NEGRITA
        ws.cell(row=4 + i, column=2, value=v)
    e = 9
    encabezado(ws, e, ["Cant.", "Descripción", "Precio unit.", "Total"])
    n = 12
    for i in range(n):
        f = e + 1 + i
        celda(ws, f, 1, 1 if i == 0 else None, "0", alin="center")
        celda(ws, f, 2, "Descripción del producto o servicio" if i == 0 else None)
        celda(ws, f, 3, 10 if i == 0 else None, MONEDA)
        celda(ws, f, 4, f'=IF(A{f}="","",A{f}*C{f})', MONEDA)
    s = e + 1 + n
    celda(ws, s, 3, "Subtotal", negrita=True)
    celda(ws, s, 4, f"=SUM(D{e + 1}:D{s - 1})", MONEDA, True)
    celda(ws, s + 1, 3, "IVA 16 %", negrita=True)
    celda(ws, s + 1, 4, f"=D{s}*0.16", MONEDA)
    celda(ws, s + 2, 3, "TOTAL", negrita=True, fondo=TOTAL_FONDO)
    celda(ws, s + 2, 4, f"=D{s}+D{s + 1}", MONEDA, True, TOTAL_FONDO)
    ws.cell(row=s + 4, column=1, value="Condiciones: validez de la oferta 15 días. Forma de pago: ________.").font = SUB
    wb.save(SALIDA / "cotizacion.xlsx")


def asistencia():
    wb, ws = hoja("Control de asistencia", "Semana del __/__ al __/__   ·   Escribe P (presente) o A (ausente).", [6, 30, 7, 7, 7, 7, 7, 12])
    encabezado(ws, 4, ["N°", "Nombre", "Lun", "Mar", "Mié", "Jue", "Vie", "Presentes"])
    n = 25
    for i in range(n):
        f = 5 + i
        celda(ws, f, 1, i + 1, alin="center")
        celda(ws, f, 2)
        for c in range(3, 8):
            celda(ws, f, c, alin="center")
        celda(ws, f, 8, f'=COUNTIF(C{f}:G{f},"P")', alin="center")
    ws.freeze_panes = "C5"
    wb.save(SALIDA / "asistencia.xlsx")


if __name__ == "__main__":
    carta()
    curriculum()
    informe()
    acta()
    presupuesto()
    inventario()
    cotizacion()
    asistencia()
    for f in sorted(SALIDA.iterdir()):
        print(f.name, f.stat().st_size)
