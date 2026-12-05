; electron-builder registers .velstave projects with the Velstave.Project ProgID,
; icon and quoted open command. Refresh Explorer after installation or removal.
; Uninstall clears this app's default association without touching project files
; or another program's registration.

!macro customInstall
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.velstave" ""
  StrCmp $0 "Velstave.Project" 0 +2
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.velstave" ""
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.velstave\OpenWithProgids"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.velstave"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
