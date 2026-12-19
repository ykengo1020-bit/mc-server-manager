; MC Server Manager のポータブル版 (1つの exe)
;   makensis -DVERSION=0.9.8 -DSRCDIR=<アプリのフォルダ> -DOUTFILE=<出力> -DICON=<ico> scripts/portable.nsi
; 初めて開いたときだけ %LOCALAPPDATA%\MC Server Manager Portable\<版> に展開して、そこから起動する。
; 2回目からは展開ずみのものをすぐ起動する(アプリ内の自動更新もそのフォルダで動く)。
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true

!define APPNAME "MC Server Manager"
!define EXENAME "MC Server Manager.exe"
Name "${APPNAME}"
OutFile "${OUTFILE}"
Icon "${ICON}"
InstallDir "$LOCALAPPDATA\${APPNAME} Portable\${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductName" "${APPNAME} Portable"
VIAddVersionKey /LANG=0 "FileDescription" "${APPNAME}"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "CompanyName" "kengo Studio"
VIAddVersionKey /LANG=0 "LegalCopyright" "kengo Studio"

!ifndef BUILD
  !define BUILD "0"
!endif

Section
  ; 同じバージョンでも、ビルドが違えば展開し直す
  IfFileExists "$INSTDIR\.ready" 0 extract
  FileOpen $1 "$INSTDIR\.ready" r
  FileRead $1 $2
  FileClose $1
  StrCmp $2 "${VERSION}-${BUILD}" run extract
  extract:
  ; 初回: 小さな案内を出しながら展開する
  Banner::show "MC Server Manager を準備しています… (初回だけ少しかかります)"
  SetOutPath "$INSTDIR"
  File /r "${SRCDIR}\*.*"
  FileOpen $0 "$INSTDIR\.ready" w
  FileWrite $0 "${VERSION}-${BUILD}"
  FileClose $0
  Banner::destroy
  run:
  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\${EXENAME}"'
SectionEnd
