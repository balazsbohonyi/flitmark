; Flitmark's installer hooks (P10-T3): the opt-in that opens .md and .markdown files with Flitmark.
;
; Tauri's own `bundle.fileAssociations` would set the association on every install, with no
; question, so the installer asks here instead, after the files are copied. No is the default, and a
; silent, passive or update install does not ask and changes nothing.
;
; Everything is written under the current user. The choice Windows protects (`UserChoice`) is never
; touched, so an app the user has already picked stays. What a file type pointed to before is kept,
; and the uninstaller puts it back, unless another app has changed it since. A second install over a
; Yes keeps the first record, so Flitmark never remembers itself as what was there before.
;
; Only values are removed again, and a key only when nothing at all is left in it: another app's
; values under the same key stay. The uninstaller also removes what Windows itself recorded about
; Flitmark for both types once they were opened, so Open with names no app that is gone.
;
; The registry places are defines, so tests/installer/hooks.test.ts runs the same macros against a
; key of its own (`FM_TEST` swaps the question and the silent check for its own switches).

!ifndef FM_CLASSES
  !define FM_CLASSES "Software\Classes"
!endif
!ifndef FM_SAVED
  !define FM_SAVED "Software\Flitmark\Associations"
!endif
!ifndef FM_SAVED_PARENT
  !define FM_SAVED_PARENT "Software\Flitmark"
!endif
!ifndef FM_FILEEXTS
  !define FM_FILEEXTS "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts"
!endif
!ifndef FM_TOASTS
  !define FM_TOASTS "Software\Microsoft\Windows\CurrentVersion\ApplicationAssociationToasts"
!endif
!define FM_PROGID "Flitmark.Markdown"

; Deletes KEY when it has no subkey and no value left, default value included.
!macro FM_DROP_IF_EMPTY KEY
  ClearErrors
  EnumRegKey $R2 HKCU "${KEY}" 0
  ${IfNot} ${Errors}
  ${AndIf} $R2 == ""
    ClearErrors
    ReadRegStr $R2 HKCU "${KEY}" ""
    ${If} ${Errors}
      ; Without a default value, the only empty name is the end of the list.
      EnumRegValue $R2 HKCU "${KEY}" 0
      ${If} $R2 == ""
        DeleteRegKey /ifempty HKCU "${KEY}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; The file type the extensions point to: a Markdown document that opens in this copy.
!macro FM_WRITE_PROGID
  WriteRegStr HKCU "${FM_CLASSES}\${FM_PROGID}" "" "Markdown document"
  WriteRegStr HKCU "${FM_CLASSES}\${FM_PROGID}\DefaultIcon" "" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "${FM_CLASSES}\${FM_PROGID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
!macroend

; Remembers what EXT points to, unless that is already Flitmark, and points it to Flitmark.
!macro FM_TAKE EXT
  ClearErrors
  ReadRegStr $R0 HKCU "${FM_CLASSES}\${EXT}" ""
  ${If} ${Errors}
    DeleteRegValue HKCU "${FM_SAVED}" "${EXT}"
    WriteRegDWORD HKCU "${FM_SAVED}" "${EXT} had none" 1
  ${ElseIf} $R0 != "${FM_PROGID}"
    DeleteRegValue HKCU "${FM_SAVED}" "${EXT} had none"
    WriteRegStr HKCU "${FM_SAVED}" "${EXT}" "$R0"
  ${EndIf}
  WriteRegStr HKCU "${FM_CLASSES}\${EXT}" "" "${FM_PROGID}"
  WriteRegStr HKCU "${FM_CLASSES}\${EXT}\OpenWithProgids" "${FM_PROGID}" ""
!macroend

; Puts back what EXT pointed to before, when it still points to Flitmark.
!macro FM_GIVE_BACK EXT
  DeleteRegValue HKCU "${FM_CLASSES}\${EXT}\OpenWithProgids" "${FM_PROGID}"
  !insertmacro FM_DROP_IF_EMPTY "${FM_CLASSES}\${EXT}\OpenWithProgids"
  ReadRegStr $R0 HKCU "${FM_CLASSES}\${EXT}" ""
  ${If} $R0 == "${FM_PROGID}"
    ClearErrors
    ReadRegStr $R1 HKCU "${FM_SAVED}" "${EXT}"
    ${If} ${Errors}
      DeleteRegValue HKCU "${FM_CLASSES}\${EXT}" ""
    ${Else}
      WriteRegStr HKCU "${FM_CLASSES}\${EXT}" "" "$R1"
    ${EndIf}
  ${EndIf}
  !insertmacro FM_DROP_IF_EMPTY "${FM_CLASSES}\${EXT}"
!macroend

; Removes what Windows itself recorded about Flitmark and EXT: the file type in its copy of Open with,
; the exe in its list of apps used (and that letter in the list's order), and the note that the user
; was told about the new app. Entries of other apps stay.
!macro FM_FORGET EXT
  DeleteRegValue HKCU "${FM_FILEEXTS}\${EXT}\OpenWithProgids" "${FM_PROGID}"
  !insertmacro FM_DROP_IF_EMPTY "${FM_FILEEXTS}\${EXT}\OpenWithProgids"
  DeleteRegValue HKCU "${FM_TOASTS}" "${FM_PROGID}_${EXT}"
  StrCpy $R3 0
  ${Do}
    ClearErrors
    EnumRegValue $R4 HKCU "${FM_FILEEXTS}\${EXT}\OpenWithList" $R3
    ${If} ${Errors}
    ${OrIf} $R4 == ""
      ${ExitDo}
    ${EndIf}
    ReadRegStr $R5 HKCU "${FM_FILEEXTS}\${EXT}\OpenWithList" $R4
    ${If} $R4 != "MRUList"
    ${AndIf} $R5 == "${MAINBINARYNAME}.exe"
      ; Deleting shifts the next value to this index, so the index stays.
      DeleteRegValue HKCU "${FM_FILEEXTS}\${EXT}\OpenWithList" $R4
      ClearErrors
      ReadRegStr $R5 HKCU "${FM_FILEEXTS}\${EXT}\OpenWithList" "MRUList"
      ${IfNot} ${Errors}
        StrCpy $R6 ""
        StrCpy $R7 0
        ${Do}
          StrCpy $R8 $R5 1 $R7
          ${If} $R8 == ""
            ${ExitDo}
          ${EndIf}
          ${If} $R8 S!= $R4
            StrCpy $R6 "$R6$R8"
          ${EndIf}
          IntOp $R7 $R7 + 1
        ${Loop}
        WriteRegStr HKCU "${FM_FILEEXTS}\${EXT}\OpenWithList" "MRUList" $R6
      ${EndIf}
    ${Else}
      IntOp $R3 $R3 + 1
    ${EndIf}
  ${Loop}
!macroend

; Tells Explorer the associations changed (SHCNE_ASSOCCHANGED), so it shows them without a restart.
!macro FM_TELL_EXPLORER
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; 1 in OUT when this install must not ask: silent, passive or an update.
!macro FM_QUIET OUT
  StrCpy ${OUT} 0
  !ifdef FM_TEST
    StrCpy ${OUT} $FmTestQuiet
  !else
    ${If} ${Silent}
      StrCpy ${OUT} 1
    ${EndIf}
  !endif
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    StrCpy ${OUT} 1
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  !insertmacro FM_QUIET $R3
  ReadRegStr $R0 HKCU "${FM_CLASSES}\.md" ""
  ReadRegStr $R1 HKCU "${FM_CLASSES}\.markdown" ""
  ${If} $R0 == "${FM_PROGID}"
  ${AndIf} $R1 == "${FM_PROGID}"
    ; Installed again over a Yes, with the files kept: the answer stands, and the command follows
    ; this copy.
    !insertmacro FM_WRITE_PROGID
  ${ElseIf} $R3 <> 1
    !ifdef FM_TEST
      StrCpy $R0 $FmTestAnswer
    !else
      StrCpy $R0 no
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Open .md and .markdown files with Flitmark?$\r$\n$\r$\nIf you have already picked an app for them, Windows keeps it. You can change this later in Settings > Apps > Default apps." /SD IDNO IDNO +2
      StrCpy $R0 yes
    !endif
    ${If} $R0 == yes
      !insertmacro FM_WRITE_PROGID
      !insertmacro FM_TAKE ".md"
      !insertmacro FM_TAKE ".markdown"
      !insertmacro FM_TELL_EXPLORER
    ${EndIf}
  ${EndIf}
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; An update replaces the files and keeps everything else.
  ${If} $UpdateMode <> 1
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    Push $R6
    Push $R7
    Push $R8
    !insertmacro FM_GIVE_BACK ".md"
    !insertmacro FM_GIVE_BACK ".markdown"
    !insertmacro FM_FORGET ".md"
    !insertmacro FM_FORGET ".markdown"
    DeleteRegKey HKCU "${FM_CLASSES}\${FM_PROGID}"
    DeleteRegKey HKCU "${FM_SAVED}"
    !insertmacro FM_DROP_IF_EMPTY "${FM_SAVED_PARENT}"
    !insertmacro FM_TELL_EXPLORER
    Pop $R8
    Pop $R7
    Pop $R6
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
  ${EndIf}
!macroend
