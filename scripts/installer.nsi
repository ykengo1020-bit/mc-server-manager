; Shardhub のインストーラー (旧名 MC Server Manager) (makensis で作る)
;   makensis -DVERSION=0.9.8 -DSRCDIR=<アプリのフォルダ> -DOUTFILE=<出力> scripts/installer.nsi
; 管理者権限なしで、自分のユーザーの中 (%LOCALAPPDATA%\Programs) に入れる。
; こうしておくとアプリの自動更新がそのまま使える。
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!define APPNAME "Shardhub"
!define EXENAME "Shardhub.exe"
; 前の名前。上書きインストールのときに古い exe とショートカットを消す
!define OLDNAME "MC Server Manager"
!define OLDEXE "MC Server Manager.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MCServerManager"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\MCServerManager" "InstallDir"
BrandingText "${APPNAME} v${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=0 "FileDescription" "${APPNAME} Setup"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "CompanyName" "kengo Studio"
VIAddVersionKey /LANG=0 "LegalCopyright" "kengo Studio"

!include "MUI2.nsh"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!define MUI_FINISHPAGE_RUN_TEXT "$(RunNow)"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Japanese"
!insertmacro MUI_LANGUAGE "English"

LangString RunNow ${LANG_JAPANESE} "Shardhub を起動する"
LangString RunNow ${LANG_ENGLISH} "Launch Shardhub"
LangString CloseApp ${LANG_JAPANESE} "Shardhub が開いています。アプリを閉じてから「再試行」を押してください。"
LangString CloseApp ${LANG_ENGLISH} "Shardhub is running. Close it, then press Retry."
LangString KeepData ${LANG_JAPANESE} "アプリを削除しました。サーバーのデータ (ドキュメント\MCServerManager) は残してあります。"
LangString KeepData ${LANG_ENGLISH} "The app was removed. Your server data (Documents\MCServerManager) was kept."

; アプリが開いたままだと上書きできないので、閉じてもらう
!macro WaitClosed EXE
  IfFileExists "$INSTDIR\${EXE}" 0 +7
  ClearErrors
  Rename "$INSTDIR\${EXE}" "$INSTDIR\${EXE}.check"
  IfErrors 0 +3
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(CloseApp)" IDRETRY -3
  Abort
  Rename "$INSTDIR\${EXE}.check" "$INSTDIR\${EXE}"
!macroend
!macro WaitAppClosed
  !insertmacro WaitClosed "${EXENAME}"
  !insertmacro WaitClosed "${OLDEXE}"
!macroend

Section "Install"
  !insertmacro WaitAppClosed
  SetOutPath "$INSTDIR"
  ; 前の版の app.asar の入れ替えのこりを消しておく
  Delete "$INSTDIR\resources\app.asar.new"
  Delete "$INSTDIR\resources\app.asar.old"
  File /r "${SRCDIR}\*.*"
  ; 前の名前の exe とショートカットを片づける
  Delete "$INSTDIR\${OLDEXE}"
  Delete "$DESKTOP\${OLDNAME}.lnk"
  Delete "$SMPROGRAMS\${OLDNAME}.lnk"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateShortcut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0

  WriteRegStr HKCU "Software\MCServerManager" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "kengo Studio"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXENAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "URLInfoAbout" "https://kengo-studio.pages.dev/minecraft-server-manager/"
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro WaitAppClosed
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$DESKTOP\${OLDNAME}.lnk"
  Delete "$SMPROGRAMS\${OLDNAME}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\MCServerManager"
  IfSilent +2
  MessageBox MB_ICONINFORMATION "$(KeepData)"
SectionEnd
