# Plain PDF: shows Microsoft's own "Rate and review" window over the app (Store version only).
# PSP_HWND = the app window. Prints {"status":"Succeeded|CanceledByUser|NetworkError|Error"} or {"error":"..."}.
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  if (-not ([System.Management.Automation.PSTypeName]'PlainPdfWin').Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("3E68D4BD-7135-4D10-8018-9FB6D9F33FA1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IInitializeWithWindow { void Initialize(IntPtr hwnd); }
public static class PlainPdfWin {
  public static void Own(object o, long hwnd) { ((IInitializeWithWindow)o).Initialize(new IntPtr(hwnd)); }
}
'@
  }
  $null = [Windows.Services.Store.StoreContext, Windows.Services.Store, ContentType = WindowsRuntime]
  $ctx = [Windows.Services.Store.StoreContext]::GetDefault()
  if ($env:PSP_HWND) { [PlainPdfWin]::Own($ctx, [long]$env:PSP_HWND) }
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
  $task = $asTask.MakeGenericMethod([Windows.Services.Store.StoreRateAndReviewResult]).Invoke($null, @($ctx.RequestRateAndReviewAppAsync()))
  while (-not $task.Wait(200)) { }
  [Console]::Out.Write('{"status":"' + $task.Result.Status + '"}')
} catch {
  $m = $_.Exception; while ($m.InnerException) { $m = $m.InnerException }
  [Console]::Out.Write('{"error":' + (ConvertTo-Json ([string]$m.Message)) + '}')
}
