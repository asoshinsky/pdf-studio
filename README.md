# PDF Studio

A Windows app for viewing, marking up, measuring, combining and compressing PDFs.

**Download:** get the latest `PDF-Studio-Setup-x.y.z.exe` from the [Releases](../../releases/latest) page and run it. Windows SmartScreen will warn because the installer isn't code-signed: choose *More info → Run anyway*.

Installed copies check this repository's releases and show an **Update available** button when a newer version is published.

## How releases are made
Changing the `version` in `package.json` on `main` triggers the *Build and release* workflow, which builds the installer on a Windows runner and publishes it as a GitHub release.

## Licence
AGPL-3.0. Compression uses [Ghostscript](https://www.ghostscript.com/) via [ghostscript-wasm](https://github.com/jsscheller/ghostscript-wasm) (AGPL-3.0); rendering uses [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0); editing uses [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT).
