<p align="center">
  <img src="docs/portada.png" alt="DocLibre: PDF, Word and Excel on Android, no ads" width="100%">
</p>

<p align="center">
  <a href="README.md">Español</a> · <b>English</b>
</p>

<p align="center">
  <a href="https://github.com/D13G0ARJ/doclibre/releases/latest"><img src="https://img.shields.io/github/v/release/D13G0ARJ/doclibre?label=download&color=2457d6" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Android-7.0%2B-15803d?logo=android&logoColor=white" alt="Android 7.0 or newer">
  <img src="https://img.shields.io/badge/ads-0-d1342b" alt="No ads">
  <img src="https://img.shields.io/badge/works-offline-4a505c" alt="Works offline">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-7c5ce6" alt="AGPL-3.0 license"></a>
</p>

# DocLibre

**View and edit PDF, Word and Excel files on your phone, truly free.** No ads, no accounts, no subscriptions and no uploading your files to any server: everything is processed on the phone itself.

Most free office apps for Android ask you to pay before you can save, fill the screen with ads or force you to sign in. DocLibre covers the basics (and quite a bit more) without any of that.

> The app's interface is in Spanish.

## Download

1. Go to **[Releases](https://github.com/D13G0ARJ/doclibre/releases/latest)** and download `DocLibre-x.y.z.apk`.
2. Open it on your phone. If Android asks, allow *install unknown apps*.
3. Done. New versions install over the old one without losing anything.

## Features

### PDF
- View with zoom (including **pinch to zoom**), sharp pages and progressive loading, so large PDFs open fine.
- Add text, **edit existing text** (tap a line and change it), draw, highlight and add boxes.
- **Sign with your finger**; the signature can be saved for next time.
- Insert images, and move or resize anything you add.
- **Cover data** and, when saving, **really remove it** (those pages are saved as images, so nobody can copy the hidden text).
- **Search text** across the whole document (ignoring accents and case) and **jump to a page** by tapping the page counter.
- Organize pages: rotate, reorder, delete, insert blank pages and **merge another PDF**.
- Fill in forms and open password-protected PDFs.
- **Reduce file size**: recompress photos while keeping the text, or go maximum (e.g. from 1.6 MB to 146 KB).
- Undo and redo.

### Scanner and photos to PDF
- **Scan with the camera or from a gallery photo**: detects the page edges, straightens the page and removes shadows so the paper comes out white.
- **Instant preview**: tap a filter and see the finished page before accepting.
- *Document*, *Gray*, *Black & white* or *Original* filters; rotate, crop by hand (with a magnifier) and reorder pages.
- **Combine gallery photos** into one PDF, in Letter, A4 or the photo's own size.

### Word (.docx)
- Opens documents with their formatting: tables, lists, styles, images and headers.
- Font, size, bold, italic, underline, colors, alignment, lists, indents, line spacing, tables, links, images and search.
- **Export to PDF** (vector output, with selectable text), **share as PDF** and print.
- Read-only mode and pinch to zoom.

### Excel (.xlsx and .csv)
- Moves under your finger like any native app: smooth dragging, momentum and **pinch to zoom**.
- Multiple sheets, formulas (recalculated on open), number formats, styles, borders, merged cells, filters, sorting and frozen panes.
- Saves real `.xlsx` files, compatible with Excel, LibreOffice and Google Sheets.
- **Export to PDF** (with fills and borders; wide sheets are scaled to fit the paper) and to CSV.
- If a file contains something that cannot be kept (charts, pivot tables, conditional formatting…), the app **warns before overwriting it** and offers to save a copy instead.

### Everywhere
- Ready-made **templates**: formal letter, résumé, report, meeting minutes, monthly budget, quote with VAT, inventory and attendance sheet.
- **Autosave**: if the app is closed or the battery dies, it offers to recover your work when you come back. Each document gets its own recovery copy.
- **Safe saving**: a backup is taken before writing over the original; if the write fails halfway, the file is put back as it was.
- **Dark mode**: automatic (follows the phone), light or dark.
- Save over the same file, *Save as* to a folder of your choice, and **share via WhatsApp, Gmail, Bluetooth, Drive…** from the editor or from *Recent*.
- Shows up in **"Open with…"** when you tap a document in WhatsApp, Gmail or your file manager.
- Recent files with **search by name** and **pinned** files on top; unsaved-changes warning and Android back button support.

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/capturas/inicio.png" width="230" alt="Home screen"><br><sub>Home</sub></td>
    <td align="center"><img src="docs/capturas/inicio-oscuro.png" width="230" alt="Dark mode"><br><sub>Dark mode</sub></td>
    <td align="center"><img src="docs/capturas/recientes.png" width="230" alt="Options for a recent file"><br><sub>Recent files: search and pin</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/capturas/pdf-editor.png" width="230" alt="PDF editor"><br><sub>Highlight and sign a PDF</sub></td>
    <td align="center"><img src="docs/capturas/pdf-buscar.png" width="230" alt="Text search in a PDF"><br><sub>Search text in a PDF</sub></td>
    <td align="center"><img src="docs/capturas/pdf-menu.png" width="230" alt="PDF editor menu"><br><sub>PDF options</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/capturas/escaner-origen.png" width="230" alt="Choosing camera or gallery when scanning"><br><sub>Scan: camera or gallery</sub></td>
    <td align="center"><img src="docs/capturas/escaner-recorte.png" width="230" alt="Scanner detecting the page"><br><sub>The scanner finds the page</sub></td>
    <td align="center"><img src="docs/capturas/escaner-previa.png" width="230" alt="Scan preview"><br><sub>…and shows the result</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/capturas/excel-presupuesto.png" width="230" alt="Budget in Excel"><br><sub>Budget with formulas</sub></td>
    <td align="center"><img src="docs/capturas/word-curriculum.png" width="230" alt="Résumé template in Word"><br><sub>Résumé template</sub></td>
    <td align="center"><img src="docs/capturas/pdf-reducir.png" width="230" alt="Reduce PDF size"><br><sub>Reduce file size</sub></td>
  </tr>
</table>

## Privacy

- **No servers.** Your documents never leave the phone unless you choose to share them.
- **One connection, only when you ask:** tapping *Buscar actualización* (check for updates) asks GitHub for the latest published version. Nothing about your phone or documents is sent. Every other connection is blocked by the app itself (content security policy).
- **No ads, no accounts, no tracking.** The Word engine's telemetry is turned off.
- **Minimal permissions:** the app only touches the files you pick with Android's file picker, and only uses the camera when you tap *Scan*.
- The autosave copy lives in the app's private storage and is deleted when you save or exit.

## Known limitations

- Legacy `.doc` and `.xls` (97-2003) files are not supported; convert them to `.docx` or `.xlsx` first.
- In Excel, charts, pivot tables, macros, comments, data validation and conditional formatting are not kept when saving (the app warns before overwriting a file that has them).
- PDF search needs the PDF to contain text; it finds nothing in a scanned, image-only PDF.
- *Edit text* in PDFs uses a standard font (Helvetica, Times or Courier), not the document's original font.
- *Reduce size → Normal* recompresses the JPEG photos inside the PDF; for PDFs without photos, use *Maximum*.

## Building from source

Requirements: Node 22 or newer and Android Studio (its bundled JDK is used).

```bash
npm install
npm run dev            # try it in the browser: http://localhost:5173
npm run check          # linter, type check and automated tests
npm run android        # builds the web app and copies it into the Android project
cd android
./gradlew assembleRelease
```

The APK ends up in `android/app/build/outputs/apk/release/`. To sign it, create your own key and an `android/keystore.properties` file with `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. That file and the key are never committed.

The templates are generated with `python scripts/plantillas.py` (requires `python-docx` and `openpyxl`).

## How it's built

| Part | Technology |
| --- | --- |
| App | [Capacitor 8](https://capacitorjs.com) + React 19 + TypeScript + Vite |
| Word | [SuperDoc](https://github.com/superdoc-dev/superdoc) (AGPL-3.0) |
| Excel | [FortuneSheet](https://github.com/ruilisi/fortune-sheet) + FortuneExcel (import) + [ExcelJS](https://github.com/exceljs/exceljs) (export) |
| PDF | [pdf.js](https://github.com/mozilla/pdf.js) (viewing) + [pdf-lib](https://github.com/Hopding/pdf-lib) (editing), with a custom editor |
| Scanner | Custom edge detection, perspective correction and shadow removal, no external libraries |
| Android | Custom native plugin (`ArchivosPlugin.java`): open and save through the system picker, "Open with…", sharing and PDF export |

```
src/
├── pantallas/   Home and scanner screens
├── editores/    Word, Excel and PDF editors (PDF parts in editores/pdf)
├── componentes/ Top bar, dialogs and toasts
└── lib/         Files, saving, autosave, exports, scanner, theme…
pruebas/         Automated tests (Vitest)
android/app/src/main/java/…/ArchivosPlugin.java
```

## License

[GNU AGPL-3.0](LICENSE). You may use, study, modify and share DocLibre. If you distribute a modified version, you must also publish its source code under the same license. DocLibre uses SuperDoc, which is under this same license.
