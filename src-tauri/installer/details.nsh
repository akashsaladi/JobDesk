; Read by the Windows installer that Tauri builds, for what its settings have no field for.
; The name is what Windows shows as the company in the file's details.
VIAddVersionKey "CompanyName" "Akash Saladi"
; The logo at the top goes on the right, so the page titles stay on the left.
!define MUI_HEADERIMAGE_RIGHT

; An update runs without a window and should take seconds. Files that are the same in both
; versions are left alone: bundle-engine.mjs gives a file its date from what is in it.
; "updating" tells a Job Desk that is opened by hand meanwhile to wait for the installer.
!macro NSIS_HOOK_PREINSTALL
  SetOverwrite ifdiff
  ${If} $UpdateMode = 1
    FileOpen $0 "$INSTDIR\updating" w
    FileClose $0
  ${EndIf}
!macroend
!macro NSIS_HOOK_POSTINSTALL
  Delete "$INSTDIR\updating"
  SetOverwrite on
!macroend
