# bimshell

A .NET 10 shell for BIM Studio. It keeps no state of its own: the project index is the SQLite file that
`bimcraft-cli index` writes, and the app is the `bimcraft` executable.

```
dotnet build shell/BimShell -c Release
shell/BimShell/bin/Release/net10.0/bimshell list [text]
shell/BimShell/bin/Release/net10.0/bimshell add <file.bimc>
shell/BimShell/bin/Release/net10.0/bimshell open <file.bimc>
shell/BimShell/bin/Release/net10.0/bimshell remove <path>
```

Set `BIMCRAFT_CLI` and `BIMCRAFT` to the executables when they are not on the PATH, and `BIMCRAFT_INDEX` to move the index.
