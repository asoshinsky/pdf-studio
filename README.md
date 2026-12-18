<p align="center">
  <img src="build/icon.png" width="96" alt="">
</p>

<h1 align="center">Plain PDF</h1>

<p align="center"><b>A free, simple PDF app for Windows, made for drawings.</b><br>
Mark up, measure to scale, compare revisions, combine and print – without the clutter or the subscription.</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9NLKW2K5RRPV?mode=direct"><img src="https://get.microsoft.com/images/en-us%20dark.svg" width="200" alt="Get it from Microsoft"></a>
</p>

![Plain PDF with a floor plan marked up with clouds, a callout, a stamp and measurements](docs/screenshots/markup.png)

## What it does

**Mark up**
- Revision clouds (box or any shape), callouts, arrows with bends, text (left, centre or right aligned), stamps, highlights, pen, lines, boxes and circles
- Drag the handles of any markup to reshape it; text boxes line up with each other as you move them
- Markups list with filters, totals, comments and status (Open / Done / Rejected), exported to Excel (CSV)
- Saved as real PDF markups that Acrobat and Bluebeam can still edit – or flattened into the drawing
- Import and export markups as XFDF to swap comments with other PDF apps

**Measure**
- Length, perimeter, area, count, angle and radius
- The drawing scale is read from the dimensions on the sheet, so details and plans at different scales on one sheet each measure correctly
- Snaps to corners and lines

**Compare revisions**
- Overlay two revisions in red and blue, cloud every change automatically
- Lines up revisions that have shifted on the sheet

**Pages and files**
- Combine PDFs, reorder, rotate, insert, extract, split and replace pages with a new revision
- Compress large PDFs
- Fill in PDF forms
- Watermarks, headers, footers and page numbers
- Redact
- Password protection with AES-256 encryption
- Print or plot from A4 to A0, with your printer's own settings

**Nice to have**
- Dark mode
- Opens many drawings at once in tabs
- An optional connector lets an AI app on your PC work in Plain PDF when you ask it to

## Screenshots

| | |
|---|---|
| ![Measuring a door opening to scale](docs/screenshots/measure.png) | ![Comparing two revisions of a plan](docs/screenshots/compare.png) |
| Measure to scale | Compare revisions |
| ![Dark mode with the markups list](docs/screenshots/dark.png) | ![Print dialog with an A3 preview](docs/screenshots/print.png) |
| Dark mode and the markups list | Print to scale |
| ![Combining pages from several PDFs](docs/screenshots/combine.png) | ![Start screen with recent files](docs/screenshots/start.png) |
| Combine PDFs | Start screen |

## Install

The easiest way is the **[Microsoft Store](https://apps.microsoft.com/detail/9NLKW2K5RRPV?mode=direct)**: it installs in one click, with no security warning, and updates itself.

You can also download the installer (`Plain-PDF-Setup-x.y.z.exe`) from the [Releases](../../releases/latest) page. It isn't code-signed, so Windows SmartScreen will warn the first time: choose *More info → Run anyway*. The installer version shows an **Update available** button when a new version comes out.

## Support

Plain PDF is free, with no ads and no account. If it saves you time, you can support it:

- [Buy me a coffee on Ko-fi](https://ko-fi.com/asoshinsky)
- [GitHub Sponsors](https://github.com/sponsors/asoshinsky)

Rating it in the [Microsoft Store](https://apps.microsoft.com/detail/9NLKW2K5RRPV) helps a lot too.

## Feedback

Found a bug or missing something? Use **Plain PDF menu → Send feedback…**, [open an issue](../../issues/new), or rate it in the [Microsoft Store](https://apps.microsoft.com/detail/9NLKW2K5RRPV?mode=direct).

## For developers

The app is one page (`ui/index.html`) in an Electron shell (`main.js`, `preload.js`). Changing `version` in `package.json` on `main` triggers the *Build and release* workflow: it builds the installer and the Microsoft Store package on a Windows runner, publishes a GitHub release and submits the update to the Store.

## Licence

Free and open source under AGPL-3.0. Built with [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0), [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), [fontkit](https://github.com/foliojs/fontkit) (MIT), [JSZip](https://github.com/Stuk/jszip) (MIT), [Sortable](https://github.com/SortableJS/Sortable) (MIT) and [Ghostscript](https://www.ghostscript.com/) via [ghostscript-wasm](https://github.com/jsscheller/ghostscript-wasm) (AGPL-3.0).

Made by Anton Soshinskii.
