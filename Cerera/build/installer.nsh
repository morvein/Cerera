; Both components belong to Cerera. Only the main executable is launched by
; the default desktop shortcut and the installer's finish-page checkbox.
!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customInstall
  CreateDirectory "$SMPROGRAMS\Cerera"
  CreateShortCut "$SMPROGRAMS\Cerera\Редактор отчётов.lnk" "$INSTDIR\ReportEditor\Polya.exe" "" "$INSTDIR\ReportEditor\Polya.exe" 0
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Cerera\Редактор отчётов.lnk"
!macroend
