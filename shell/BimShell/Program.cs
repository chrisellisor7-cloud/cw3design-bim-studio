// bimshell: a .NET 10 shell for BIM Studio. It keeps no state of its own: the project index is the SQLite file the
// bimcraft-cli `index` commands write, and the app is the `bimcraft` executable.
//
//   bimshell list [text]          projects in the index, or those whose name or path contains text
//   bimshell add <file.bimc>      record a saved project in the index
//   bimshell open <file.bimc>     record it, then start the app with it open
//   bimshell remove <path>        forget a project in the index
//
// Set BIMCRAFT_CLI and BIMCRAFT to the executables when they are not on the PATH.

using System.Diagnostics;

const string Usage = """
    usage: bimshell list [text] | add <file.bimc> | open <file.bimc> | remove <path>
    """;

if (args.Length == 0)
{
    Console.Error.WriteLine(Usage);
    return 2;
}

var cli = Environment.GetEnvironmentVariable("BIMCRAFT_CLI") ?? "bimcraft-cli";
var app = Environment.GetEnvironmentVariable("BIMCRAFT") ?? "bimcraft";

switch (args[0])
{
    case "list" when args.Length == 1:
        return Run(cli, "index", "list");
    case "list" when args.Length == 2:
        return Run(cli, "index", "find", args[1]);
    case "add" when args.Length == 2:
        return Run(cli, "index", "add", Path.GetFullPath(args[1]));
    case "remove" when args.Length == 2:
        return Run(cli, "index", "remove", Path.GetFullPath(args[1]));
    case "open" when args.Length == 2:
    {
        var file = Path.GetFullPath(args[1]);
        var recorded = Run(cli, "index", "add", file);
        if (recorded != 0)
        {
            return recorded;
        }
        Process.Start(new ProcessStartInfo(app, file) { UseShellExecute = false });
        return 0;
    }
    default:
        Console.Error.WriteLine(Usage);
        return 2;
}

// Runs one command, passing its output through; returns its exit code, or 1 when it could not start.
static int Run(string program, params string[] arguments)
{
    var start = new ProcessStartInfo(program) { UseShellExecute = false };
    foreach (var a in arguments)
    {
        start.ArgumentList.Add(a);
    }
    try
    {
        using var process = Process.Start(start);
        if (process is null)
        {
            Console.Error.WriteLine($"bimshell: could not start {program}");
            return 1;
        }
        process.WaitForExit();
        return process.ExitCode;
    }
    catch (System.ComponentModel.Win32Exception e)
    {
        Console.Error.WriteLine($"bimshell: {program}: {e.Message}");
        return 1;
    }
}
