; Neat PDF installer look: dark welcome/finish pages to match the app
!macro customHeader
  !ifdef MUI_BGCOLOR
    !undef MUI_BGCOLOR
  !endif
  !define MUI_BGCOLOR "16181D"
  !ifdef MUI_TEXTCOLOR
    !undef MUI_TEXTCOLOR
  !endif
  !define MUI_TEXTCOLOR "F3F4F6"
!macroend

; .pdf association, done here rather than by electron-builder so that an UPDATE never
; removes it. (electron-builder's uninstaller deletes the "PDF Document" file type on every
; update; Windows then notices the default app's file type is gone and resets the default.)
!macro customInstall
  ; the app used to be called PDF Studio: clear that name's entries and shortcuts
  DeleteRegValue HKCU "Software\RegisteredApplications" "PDF Studio"
  DeleteRegKey HKCU "Software\PDF Studio\Capabilities"
  DeleteRegKey HKCU "Software\Classes\Applications\PDF Studio.exe"
  Delete "$DESKTOP\PDF Studio.lnk"
  Delete "$SMPROGRAMS\PDF Studio.lnk"
  ReadRegStr $R0 HKCU "Software\Classes\.pdf" ""
  ${if} $R0 != "PDF Document"
    WriteRegStr HKCU "Software\Classes\.pdf" "PDF Document_backup" "$R0"
  ${endif}
  WriteRegStr HKCU "Software\Classes\.pdf" "" "PDF Document"
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "PDF Document" ""
  WriteRegStr HKCU "Software\Classes\PDF Document" "" "PDF Document"
  WriteRegStr HKCU "Software\Classes\PDF Document\DefaultIcon" "" "$INSTDIR\resources\pdf.ico"
  WriteRegStr HKCU "Software\Classes\PDF Document\shell" "" "open"
  WriteRegStr HKCU "Software\Classes\PDF Document\shell\open" "" "Open with Neat PDF"
  WriteRegStr HKCU "Software\Classes\PDF Document\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\Neat PDF.exe\SupportedTypes" ".pdf" ""
  ; list Neat PDF by name in Windows Settings > Default apps and in "Open with"
  WriteRegStr HKCU "Software\Neat PDF\Capabilities" "ApplicationName" "Neat PDF"
  WriteRegStr HKCU "Software\Neat PDF\Capabilities" "ApplicationDescription" "View, mark up, measure, combine and compress PDFs"
  WriteRegStr HKCU "Software\Neat PDF\Capabilities\FileAssociations" ".pdf" "PDF Document"
  WriteRegStr HKCU "Software\RegisteredApplications" "Neat PDF" "Software\Neat PDF\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

; Only a real uninstall removes the association - updates leave it alone.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "Neat PDF"
    DeleteRegKey HKCU "Software\Neat PDF\Capabilities"
    DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "PDF Document"
    DeleteRegKey HKCU "Software\Classes\Applications\Neat PDF.exe"
    ReadRegStr $R0 HKCU "Software\Classes\.pdf" "PDF Document_backup"
    WriteRegStr HKCU "Software\Classes\.pdf" "" "$R0"
    DeleteRegValue HKCU "Software\Classes\.pdf" "PDF Document_backup"
    DeleteRegKey HKCU "Software\Classes\PDF Document"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ${endIf}
!macroend
