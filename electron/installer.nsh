; Additions to electron-builder's NSIS installer (package.json build.nsis.include).
; electron-builder registers .velstave and legacy .slatewave files (ProgID Velstave.Project, OpenWithProgids,
; icon, open command) and removes the ProgID and the Open With entry on uninstall. These add:
;  - after installing: remove the registration left by builds released under the earlier name
;    (ProgID Slatewave.Project), only where it is that build's own; then tell Explorer the file
;    associations changed, so the project icon and "Open with Velstave" show without signing out;
;  - after uninstalling: clear either extension's default only if it still points at this
;    app's ProgID (another program's registration is left alone), and remove the extension keys
;    only if nothing else is left in them. Projects are never touched.

!macro customInstall
  ; A matching ProgID name alone is not proof of ownership. Only retire the prior
  ; product's command when it points into this upgrade's installation folder.
  ReadRegStr $1 SHELL_CONTEXT "Software\Classes\Slatewave.Project\shell\open\command" ""
  StrCmp $1 '"$INSTDIR\Slatewave Studio.exe" "%1"' retireLegacyProject
  StrCmp $1 '"$INSTDIR\Slatewave.exe" "%1"' retireLegacyProject legacyProjectDone
  retireLegacyProject:
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.slatewave" ""
  StrCmp $0 "Slatewave.Project" 0 +2
    WriteRegStr SHELL_CONTEXT "Software\Classes\.slatewave" "" "Velstave.Project"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.slatewave\OpenWithProgids" "Slatewave.Project"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Slatewave.Project"
  legacyProjectDone:
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.velstave" ""
  StrCmp $0 "Velstave.Project" 0 +2
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.velstave" ""
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.velstave\OpenWithProgids"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.velstave"
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\.slatewave" ""
  StrCmp $0 "Velstave.Project" 0 +2
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.slatewave" ""
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.slatewave\OpenWithProgids"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.slatewave"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
