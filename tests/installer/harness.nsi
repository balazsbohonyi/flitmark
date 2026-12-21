; Runs the installer hooks of src-tauri/windows/hooks.nsh by themselves, for hooks.test.ts. The test
; compiles it with /DOUT, /DHOOKS and the FM_ registry places (FM_CLASSES, FM_SAVED, FM_SAVED_PARENT,
; FM_FILEEXTS, FM_TOASTS) pointing at a key of its own, then runs it with /step=install or
; /step=uninstall and the switches below.
Unicode true
SilentInstall silent
RequestExecutionLevel user
OutFile "${OUT}"
!include LogicLib.nsh
!include FileFunc.nsh

!define MAINBINARYNAME "flitmark"
!define FM_TEST
Var PassiveMode
Var UpdateMode
Var FmTestQuiet
Var FmTestAnswer

!include "${HOOKS}"

!macro OPTION NAME VAR
  ClearErrors
  ${GetOptions} $R9 "/${NAME}=" ${VAR}
  ${If} ${Errors}
    StrCpy ${VAR} 0
  ${EndIf}
!macroend

Section
  ${GetParameters} $R9
  !insertmacro OPTION step $R8
  !insertmacro OPTION quiet $FmTestQuiet
  !insertmacro OPTION answer $FmTestAnswer
  !insertmacro OPTION passive $PassiveMode
  !insertmacro OPTION update $UpdateMode
  StrCpy $INSTDIR "C:\Apps\Flitmark Test"
  ${If} $R8 == install
    !insertmacro NSIS_HOOK_POSTINSTALL
  ${ElseIf} $R8 == uninstall
    !insertmacro NSIS_HOOK_PREUNINSTALL
  ${EndIf}
SectionEnd
