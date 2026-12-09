Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "C:\Development\art_reference_app\movie_db"
' Errors go to output\download-publication.log so a stopped publisher can be diagnosed.
shell.Run "cmd /c """"C:\Program Files\nodejs\node.exe"" ""C:\Development\art_reference_app\movie_db\scripts\publish-windows-downloads.cjs"" >> output\download-publication.log 2>&1""", 0, False
