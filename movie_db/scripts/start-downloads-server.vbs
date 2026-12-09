Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "C:\Development\art_reference_app\movie_db"
shell.Run """C:\Program Files\nodejs\node.exe"" ""C:\Development\art_reference_app\movie_db\scripts\windows-downloads-supervisor.cjs""", 0, False
