# PDF Studio print helper runner. Everything comes in through environment variables (no quoting issues).
$ErrorActionPreference = 'Stop'
try {
  if (-not ([System.Management.Automation.PSTypeName]'PdfStudioPrint').Type) {
    $dll = $env:PSP_DLL
    if ($dll -and -not (Test-Path -LiteralPath $dll)) {
      try { Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:PSP_CS)) -ReferencedAssemblies System.Drawing -OutputAssembly $dll -OutputType Library } catch { $dll = $null }
    }
    if (-not ([System.Management.Automation.PSTypeName]'PdfStudioPrint').Type) {
      if ($dll -and (Test-Path -LiteralPath $dll)) { Add-Type -LiteralPath $dll }
      else { Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:PSP_CS)) -ReferencedAssemblies System.Drawing }
    }
  }
  switch ($env:PSP_MODE) {
    'props' {
      $r = [PdfStudioPrint]::Props($env:PSP_PRINTER, [long]$env:PSP_HWND, $env:PSP_DEVFILE)
      if ($r) { [Console]::Out.Write('{"devmode":"' + $r + '","info":' + [PdfStudioPrint]::Info($env:PSP_PRINTER, $r) + '}') }
      else { [Console]::Out.Write('{"cancel":true}') }
    }
    'print' {
      [PdfStudioPrint]::Print($env:PSP_PRINTER, $env:PSP_DEVFILE, $env:PSP_JOB, $env:PSP_DOC)
      [Console]::Out.Write('{"ok":true}')
    }
  }
} catch {
  $m = $_.Exception; while ($m.InnerException) { $m = $m.InnerException }
  [Console]::Out.Write('{"error":' + (ConvertTo-Json ([string]$m.Message)) + '}')
}
