; PDF Studio installer look: dark welcome/finish pages to match the app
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

; List PDF Studio by name in Windows Settings > Default apps and in "Open with"
!macro customInstall
  WriteRegStr HKCU "Software\PDF Studio\Capabilities" "ApplicationName" "PDF Studio"
  WriteRegStr HKCU "Software\PDF Studio\Capabilities" "ApplicationDescription" "View, mark up, measure, combine and compress PDFs"
  WriteRegStr HKCU "Software\PDF Studio\Capabilities\FileAssociations" ".pdf" "PDF Document"
  WriteRegStr HKCU "Software\RegisteredApplications" "PDF Studio" "Software\PDF Studio\Capabilities"
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "PDF Document" ""
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\RegisteredApplications" "PDF Studio"
  DeleteRegKey HKCU "Software\PDF Studio\Capabilities"
  DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "PDF Document"
!macroend
