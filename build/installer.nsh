; Extra NSIS steps for the MyMoney installer (electron-builder "nsis.include").
; Uninstall NEVER deletes the user's data unless the user says so. The question is NOT asked during an update
; (an update runs the old uninstaller with --updated) and defaults to "No" when the uninstaller runs silently.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete my data?$\r$\n$\r$\nYes = delete my MyMoney data, backups and attachments from this computer (cannot be undone).$\r$\nNo = keep my data (recommended: it is used again if you reinstall).$\r$\n$\r$\nSupprimer aussi mes données ?  Oui = les effacer, Non = les garder (recommandé)." /SD IDNO IDNO keepMyData
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
    keepMyData:
  ${endIf}
!macroend
