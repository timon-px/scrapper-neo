; R5 installation continuity (Windows): Scrapper 1.x was installed per-user by Inno Setup.
; The new installer has its own app ID, so both can coexist. When the old version is found,
; offer to remove it silently first. Silent installs (auto-update) never ask.
; The two messages are LangStrings that scripts/installer-nsis.cjs generates from the app's
; catalogs (installer.*); NSIS picks the one for the Windows display language, else English.
!define LEGACY_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}_is1"

!macro preInit
  IfSilent legacy_done
  ReadRegStr $R8 HKCU "${LEGACY_UNINSTALL_KEY}" "UninstallString"
  StrCmp $R8 "" legacy_done
  MessageBox MB_YESNO|MB_ICONQUESTION "$(SCRAPPER_LEGACY_FOUND)" /SD IDNO IDNO legacy_done
  ; The Inno Setup uninstaller: no UI, no restart prompts.
  ExecWait '$R8 /VERYSILENT /SUPPRESSMSGBOXES /NORESTART' $R9
  StrCmp $R9 "0" legacy_done
  MessageBox MB_OK|MB_ICONEXCLAMATION "$(SCRAPPER_LEGACY_FAILED)"
  legacy_done:
!macroend
