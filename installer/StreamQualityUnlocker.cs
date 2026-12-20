// Eigenstaendiger Installer fuer den Stream Quality Unlocker.
// Wird mit dem csc.exe des .NET Framework 4.x gebaut (C# 5), das auf jedem
// Windows 10/11 vorhanden ist. Die Payload-Dateien aus src/ sind eingebettet.
// Build: scripts/build-exe.ps1

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

[assembly: AssemblyTitle("Stream Quality Unlocker")]
[assembly: AssemblyDescription("Installer fuer den Discord Stream Quality Unlocker")]
[assembly: AssemblyProduct("Stream Quality Unlocker")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace StreamQualityUnlocker
{
    internal sealed class UserException : Exception
    {
        public UserException(string message) : base(message) { }
    }

    internal enum Level { Ok, Info, Warning, Error }

    internal sealed class Finding
    {
        public readonly Level Level;
        public readonly string Text;
        public readonly string Hint;

        public Finding(Level level, string text, string hint)
        {
            Level = level;
            Text = text;
            Hint = hint;
        }
    }

    internal sealed class Variant
    {
        public readonly string Key;
        public readonly string Name;
        public readonly string Root;
        public readonly string ProcessName;

        public Variant(string key, string name, string root, string processName)
        {
            Key = key;
            Name = name;
            Root = root;
            ProcessName = processName;
        }
    }

    internal sealed class Analysis
    {
        public readonly Variant Variant;
        public readonly List<Finding> Findings = new List<Finding>();
        public List<DirectoryInfo> Versions = new List<DirectoryInfo>();
        public int RunningProcesses;
        public bool LatestIsInstalled;
        public bool HasOwnInstallation;

        public Analysis(Variant variant)
        {
            Variant = variant;
        }

        public DirectoryInfo Latest
        {
            get { return Versions.Count > 0 ? Versions[0] : null; }
        }

        public bool CanInstall
        {
            get { return Latest != null && !Findings.Any(f => f.Level == Level.Error); }
        }

        public void Add(Level level, string text, string hint)
        {
            Findings.Add(new Finding(level, text, hint));
        }
    }

    internal static class Program
    {
        private const string InstallationId = "StreamQualityUnlocker";
        private const string PayloadVersion = "1.0.0";
        private static readonly string[] PayloadFiles = { "bootstrap.js", "bootstrap-package.json", "main.js", "preload.js", "renderer.js" };
        private static readonly string[] VariantKeys = { "stable", "ptb", "canary", "development" };
        private static readonly Regex VersionPattern = new Regex(@"^app-\d+\.\d+\.\d+$");

        private static string action;
        private static string discordRoot;
        private static string variantKey;
        private static bool skipProcessCheck;

        private static int Main(string[] args)
        {
            ConfigureConsole();

            try
            {
                ParseArguments(args);
            }
            catch (UserException e)
            {
                WriteError(e.Message);
                PrintUsage();
                return 2;
            }

            if (action == "help")
            {
                PrintUsage();
                return 0;
            }

            if (action == null)
            {
                return RunInteractive();
            }

            try
            {
                switch (action)
                {
                    case "install":
                        return RunInstall(AnalyzeAll(), false);
                    case "uninstall":
                        return RunUninstall(false);
                    case "status":
                        return RunStatus();
                    default:
                        return RunCheck();
                }
            }
            catch (UserException e)
            {
                WriteError(e.Message);
                return 1;
            }
            catch (Exception e)
            {
                WriteError("Unerwarteter Fehler: " + e.Message);
                return 1;
            }
        }

        // ------------------------------------------------------------------
        // Argumente und Konsole
        // ------------------------------------------------------------------

        private static void ParseArguments(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                switch (arg.ToLowerInvariant())
                {
                    case "install":
                    case "--install":
                    case "uninstall":
                    case "--uninstall":
                    case "status":
                    case "--status":
                    case "check":
                    case "--check":
                        action = arg.ToLowerInvariant().TrimStart('-');
                        break;
                    case "help":
                    case "--help":
                    case "-h":
                    case "/?":
                        action = "help";
                        break;
                    case "--discord-root":
                        discordRoot = RequireValue(args, ref i, arg);
                        break;
                    case "--variant":
                        variantKey = RequireValue(args, ref i, arg).ToLowerInvariant();
                        if (!VariantKeys.Contains(variantKey))
                        {
                            throw new UserException("Unbekannte Variante: " + variantKey + " (erlaubt: " + string.Join(", ", VariantKeys) + ")");
                        }
                        break;
                    case "--skip-process-check":
                        skipProcessCheck = true;
                        break;
                    default:
                        throw new UserException("Unbekanntes Argument: " + arg);
                }
            }
        }

        private static string RequireValue(string[] args, ref int index, string name)
        {
            if (index + 1 >= args.Length)
            {
                throw new UserException(name + " erwartet einen Wert.");
            }
            index++;
            return args[index];
        }

        private static void PrintUsage()
        {
            Console.WriteLine();
            Console.WriteLine("Aufruf: StreamQualityUnlocker.exe [Aktion] [Optionen]");
            Console.WriteLine();
            Console.WriteLine("Ohne Aktion startet das Menue mit vorheriger Analyse.");
            Console.WriteLine();
            Console.WriteLine("Aktionen:");
            Console.WriteLine("  check       Nur analysieren, nichts veraendern (Exitcode 0 = Installation moeglich)");
            Console.WriteLine("  install     Analysieren und installieren");
            Console.WriteLine("  uninstall   Eigene Installation entfernen und Original wiederherstellen");
            Console.WriteLine("  status      Zustand aller Discord-Versionen anzeigen");
            Console.WriteLine();
            Console.WriteLine("Optionen:");
            Console.WriteLine("  --variant stable|ptb|canary|development   Bestimmte Discord-Variante waehlen");
            Console.WriteLine("  --discord-root PFAD                       Discord-Ordner direkt angeben");
            Console.WriteLine("  --skip-process-check                      Nur fuer Tests: laufendes Discord ignorieren");
        }

        private static void ConfigureConsole()
        {
            try
            {
                if (Console.IsOutputRedirected)
                {
                    StreamWriter writer = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
                    writer.AutoFlush = true;
                    Console.SetOut(writer);
                }
                else
                {
                    Console.OutputEncoding = new UTF8Encoding(false);
                    Console.Title = "Stream Quality Unlocker";
                }
            }
            catch (Exception)
            {
                // Ohne UTF-8 werden Umlaute eventuell falsch dargestellt; die Funktion bleibt erhalten.
            }
        }

        private static void WriteColored(string text, ConsoleColor color)
        {
            ConsoleColor previous = ConsoleColor.Gray;
            bool colored = false;
            try
            {
                previous = Console.ForegroundColor;
                Console.ForegroundColor = color;
                colored = true;
            }
            catch (Exception) { }

            Console.WriteLine(text);

            if (colored)
            {
                try { Console.ForegroundColor = previous; } catch (Exception) { }
            }
        }

        private static void WriteError(string message)
        {
            WriteColored("FEHLER: " + message, ConsoleColor.Red);
        }

        private static void WriteSuccess(string message)
        {
            WriteColored(message, ConsoleColor.Green);
        }

        private static bool Ask(string question, bool defaultYes)
        {
            Console.Write(question);
            string answer = Console.ReadLine();
            if (answer == null)
            {
                return false;
            }
            answer = answer.Trim().ToLowerInvariant();
            if (answer.Length == 0)
            {
                return defaultYes;
            }
            return answer == "j" || answer == "ja" || answer == "y" || answer == "yes";
        }

        // ------------------------------------------------------------------
        // Interaktiver Modus (Doppelklick)
        // ------------------------------------------------------------------

        private static int RunInteractive()
        {
            Console.WriteLine("================================================");
            Console.WriteLine("  Stream Quality Unlocker " + PayloadVersion);
            Console.WriteLine("================================================");

            int exitCode = 0;
            try
            {
                bool analyze = true;
                List<Analysis> analyses = null;
                while (true)
                {
                    if (analyze)
                    {
                        Console.WriteLine();
                        Console.WriteLine("Analyse läuft ...");
                        Console.WriteLine();
                        analyses = AnalyzeAll();
                        PrintAnalyses(analyses);
                        analyze = false;

                        List<Analysis> running = analyses.Where(a => a.RunningProcesses > 0).ToList();
                        if (running.Count > 0)
                        {
                            Console.WriteLine();
                            if (Ask("Discord läuft noch. Soll ich Discord jetzt beenden? [J/n] ", true))
                            {
                                foreach (Analysis a in running)
                                {
                                    CloseDiscord(a.Variant);
                                }
                                analyze = true;
                                continue;
                            }
                        }
                    }

                    Console.WriteLine();
                    Console.WriteLine("Was möchtest du tun?");
                    Console.WriteLine("  [1] Installieren" + (analyses.Any(a => a.LatestIsInstalled) ? " / reparieren" : ""));
                    Console.WriteLine("  [2] Deinstallieren");
                    Console.WriteLine("  [3] Erneut analysieren");
                    Console.WriteLine("  [0] Beenden");
                    Console.Write("> ");

                    string choice = Console.ReadLine();
                    if (choice == null)
                    {
                        break;
                    }
                    choice = choice.Trim();

                    if (choice == "1")
                    {
                        Console.WriteLine();
                        exitCode = RunInstall(analyses, true);
                        break;
                    }
                    if (choice == "2")
                    {
                        Console.WriteLine();
                        exitCode = RunUninstall(true);
                        break;
                    }
                    if (choice == "3")
                    {
                        analyze = true;
                        continue;
                    }
                    if (choice == "0" || choice.Length == 0)
                    {
                        break;
                    }
                    Console.WriteLine("Ungültige Eingabe.");
                }
            }
            catch (UserException e)
            {
                WriteError(e.Message);
                exitCode = 1;
            }
            catch (Exception e)
            {
                WriteError("Unerwarteter Fehler: " + e.Message);
                exitCode = 1;
            }

            Console.WriteLine();
            Console.Write("Enter drücken zum Schließen ...");
            Console.ReadLine();
            return exitCode;
        }

        // ------------------------------------------------------------------
        // Aktionen
        // ------------------------------------------------------------------

        private static int RunCheck()
        {
            List<Analysis> analyses = AnalyzeAll();
            PrintAnalyses(analyses);
            return analyses.Any(a => a.CanInstall) ? 0 : 1;
        }

        private static int RunInstall(List<Analysis> analyses, bool interactive)
        {
            Analysis target = SelectTarget(analyses, interactive);
            if (!interactive)
            {
                PrintAnalysis(target);
                Console.WriteLine();
            }

            if (!target.CanInstall)
            {
                throw new UserException("Installation nicht möglich. Behebe zuerst die oben als FEHLER markierten Punkte.");
            }

            InstallVersion(target.Latest.FullName);
            WriteSuccess("Fertig! " + target.Variant.Name + " kann jetzt gestartet werden.");
            return 0;
        }

        private static Analysis SelectTarget(List<Analysis> analyses, bool interactive)
        {
            List<Analysis> candidates = analyses.Where(a => a.Latest != null).ToList();
            if (candidates.Count == 0)
            {
                throw new UserException(NoDiscordMessage());
            }
            if (candidates.Count == 1)
            {
                return candidates[0];
            }

            if (!interactive)
            {
                throw new UserException("Mehrere Discord-Installationen gefunden (" +
                    string.Join(", ", candidates.Select(c => c.Variant.Name)) +
                    "). Wähle eine mit --variant " + string.Join("|", candidates.Select(c => c.Variant.Key)) + ".");
            }

            Console.WriteLine("Welche Discord-Installation?");
            for (int i = 0; i < candidates.Count; i++)
            {
                Console.WriteLine("  [" + (i + 1) + "] " + candidates[i].Variant.Name + " (" + candidates[i].Latest.Name + ")");
            }
            Console.Write("> ");
            string input = Console.ReadLine();
            int number;
            if (input == null || !int.TryParse(input.Trim(), out number) || number < 1 || number > candidates.Count)
            {
                throw new UserException("Abgebrochen: keine gültige Auswahl.");
            }
            return candidates[number - 1];
        }

        private static int RunUninstall(bool interactive)
        {
            List<KeyValuePair<Variant, List<DirectoryInfo>>> work = new List<KeyValuePair<Variant, List<DirectoryInfo>>>();
            foreach (Variant variant in GetVariants())
            {
                List<DirectoryInfo> own = GetVersions(variant.Root)
                    .Where(v => TestOwnInstallation(ResourcesOf(v.FullName)))
                    .ToList();
                if (own.Count > 0)
                {
                    work.Add(new KeyValuePair<Variant, List<DirectoryInfo>>(variant, own));
                }
            }

            if (work.Count == 0)
            {
                Console.WriteLine("Keine eigene Installation gefunden; es wurde nichts verändert.");
                return 0;
            }

            foreach (KeyValuePair<Variant, List<DirectoryInfo>> entry in work)
            {
                if (skipProcessCheck || CountProcesses(entry.Key.ProcessName) == 0)
                {
                    continue;
                }
                if (interactive && Ask(entry.Key.Name + " läuft noch. Jetzt beenden? [J/n] ", true))
                {
                    CloseDiscord(entry.Key);
                }
                if (CountProcesses(entry.Key.ProcessName) > 0)
                {
                    throw new UserException(entry.Key.Name + " läuft noch. Beende Discord vollständig (auch im Infobereich neben der Uhr) und versuche es erneut.");
                }
            }

            foreach (KeyValuePair<Variant, List<DirectoryInfo>> entry in work)
            {
                foreach (DirectoryInfo version in entry.Value)
                {
                    UninstallVersion(version.FullName);
                }
            }

            WriteSuccess("Deinstallation abgeschlossen.");
            return 0;
        }

        private static int RunStatus()
        {
            List<Variant> variants = GetVariants();
            if (variants.Count == 0)
            {
                Console.WriteLine(NoDiscordMessage());
                return 0;
            }

            foreach (Variant variant in variants)
            {
                List<DirectoryInfo> versions = GetVersions(variant.Root);
                if (versions.Count == 0)
                {
                    Console.WriteLine("[" + variant.Name + "] Keine Discord-Version gefunden unter " + variant.Root);
                    continue;
                }

                foreach (DirectoryInfo version in versions)
                {
                    string resources = ResourcesOf(version.FullName);
                    string state;
                    if (TestOwnInstallation(resources))
                    {
                        state = "INSTALLIERT";
                    }
                    else if (PathExists(AppDirOf(resources)) || PathExists(Path.Combine(resources, "_app.asar")))
                    {
                        state = "FREMDE MODIFIKATION ODER BACKUP";
                    }
                    else
                    {
                        state = "NICHT INSTALLIERT";
                    }
                    Console.WriteLine("[" + variant.Name + "] " + version.Name + ": " + state);
                }
            }
            return 0;
        }

        // ------------------------------------------------------------------
        // Analyse
        // ------------------------------------------------------------------

        private static List<Analysis> AnalyzeAll()
        {
            return GetVariants().Select(Analyze).ToList();
        }

        private static Analysis Analyze(Variant variant)
        {
            Analysis a = new Analysis(variant);
            a.Versions = GetVersions(variant.Root);
            a.HasOwnInstallation = a.Versions.Any(v => TestOwnInstallation(ResourcesOf(v.FullName)));

            if (a.Latest == null)
            {
                a.Add(Level.Error, "Keine Discord-Version (app-*) gefunden unter " + variant.Root,
                    "Discord einmal starten, damit es sich fertig installiert, oder Discord neu installieren.");
                return a;
            }

            string versionDir = a.Latest.FullName;
            string resources = ResourcesOf(versionDir);
            string app = AppDirOf(resources);
            string original = Path.Combine(resources, "app.asar");
            string backup = Path.Combine(resources, "_app.asar");

            a.Add(Level.Ok, "Discord gefunden: " + versionDir, null);

            if (!Directory.Exists(resources))
            {
                a.Add(Level.Error, "Ordner resources fehlt: " + resources, "Discord neu installieren.");
                return a;
            }

            foreach (string name in PayloadFiles)
            {
                if (!PayloadAvailable(name))
                {
                    a.Add(Level.Error, "Eingebettete Programmdatei fehlt: " + name, "Die EXE ist beschädigt. Bitte neu bauen oder neu herunterladen.");
                }
            }

            bool clean = false;
            if (TestOwnInstallation(resources))
            {
                a.LatestIsInstalled = true;
                if (File.Exists(backup))
                {
                    a.Add(Level.Info, "Bereits installiert. „Installieren“ repariert bzw. aktualisiert die Dateien.", null);
                }
                else
                {
                    a.Add(Level.Error, "Eigene Installation gefunden, aber das Original-Backup fehlt: " + backup,
                        "Discord deinstallieren, den Ordner " + variant.Root + " löschen und Discord neu installieren.");
                }
            }
            else if (PathExists(app))
            {
                string name = DetectForeignMod(app);
                a.Add(Level.Error, "Fremde Modifikation gefunden: " + name + " (" + app + ")",
                    "Zuerst " + name + " mit dessen eigenem Deinstaller entfernen. Hilft das nicht: Discord deinstallieren, " + variant.Root + " löschen, neu installieren.");
            }
            else if (PathExists(backup))
            {
                a.Add(Level.Error, "_app.asar ohne passenden app-Ordner gefunden (Rest einer anderen Modifikation): " + backup,
                    "Discord deinstallieren, den Ordner " + variant.Root + " löschen und Discord neu installieren.");
            }
            else if (!File.Exists(original))
            {
                a.Add(Level.Error, "Originales app.asar fehlt: " + original, "Discord neu installieren.");
            }
            else
            {
                clean = true;
                a.Add(Level.Ok, "Discord ist unverändert (originales app.asar vorhanden).", null);
            }

            foreach (DirectoryInfo older in a.Versions.Skip(1))
            {
                if (TestOwnInstallation(ResourcesOf(older.FullName)))
                {
                    a.Add(Level.Info, "Ältere Version " + older.Name + " enthält noch eine eigene Installation; sie wird bei der Deinstallation mit entfernt.", null);
                }
            }

            string coreMod = DetectDesktopCoreMod(versionDir);
            if (coreMod != null)
            {
                a.Add(Level.Warning, "Discords Desktop-Core ist verändert (" + coreMod + ").",
                    "BetterDiscord oder ähnliche Mods vorher deinstallieren, sonst kann es Konflikte geben.");
            }

            string writeError = TestWriteAccess(resources);
            if (writeError == null)
            {
                a.Add(Level.Ok, "Schreibrechte im Discord-Ordner vorhanden.", null);
            }
            else
            {
                a.Add(Level.Error, "Keine Schreibrechte im Discord-Ordner: " + writeError,
                    "Antivirus bzw. „Überwachter Ordnerzugriff“ in Windows Defender prüfen.");
            }

            if (!skipProcessCheck)
            {
                a.RunningProcesses = CountProcesses(variant.ProcessName);
                if (a.RunningProcesses > 0)
                {
                    a.Add(Level.Error, variant.Name + " läuft noch (" + a.RunningProcesses + " Prozesse).",
                        "Discord vollständig beenden, auch im Infobereich neben der Uhr (Rechtsklick > Discord beenden).");
                }
                else
                {
                    a.Add(Level.Ok, variant.Name + " ist geschlossen.", null);
                }
            }

            if (clean && a.RunningProcesses == 0)
            {
                string lockError = TestExclusiveAccess(original);
                if (lockError != null)
                {
                    a.Add(Level.Error, "app.asar ist von einem anderen Programm gesperrt: " + lockError,
                        "Discord vollständig beenden, einen laufenden Antivirus-Scan abwarten oder den PC neu starten.");
                }
            }

            return a;
        }

        private static void PrintAnalyses(List<Analysis> analyses)
        {
            if (analyses.Count == 0)
            {
                PrintFinding(new Finding(Level.Error, NoDiscordMessage(),
                    "Discord von discord.com installieren und einmal starten. Ist Discord unter einem anderen Windows-Benutzer installiert, die EXE dort ausführen."));
                Console.WriteLine();
                WriteColored("Ergebnis: Installation NICHT möglich.", ConsoleColor.Red);
                return;
            }

            for (int i = 0; i < analyses.Count; i++)
            {
                if (i > 0)
                {
                    Console.WriteLine();
                }
                PrintAnalysis(analyses[i]);
            }
        }

        private static void PrintAnalysis(Analysis a)
        {
            Console.WriteLine(a.Variant.Name + (a.Latest != null ? " - " + a.Latest.Name : ""));
            foreach (Finding finding in a.Findings)
            {
                PrintFinding(finding);
            }

            if (a.CanInstall && a.LatestIsInstalled)
            {
                WriteColored("Ergebnis: Bereits installiert. Installieren repariert/aktualisiert die Dateien.", ConsoleColor.Green);
            }
            else if (a.CanInstall)
            {
                WriteColored("Ergebnis: Alles in Ordnung, Installation möglich.", ConsoleColor.Green);
            }
            else
            {
                WriteColored("Ergebnis: Installation NICHT möglich.", ConsoleColor.Red);
            }
        }

        private static void PrintFinding(Finding finding)
        {
            switch (finding.Level)
            {
                case Level.Ok:
                    WriteColored("  [OK]      " + finding.Text, ConsoleColor.Green);
                    break;
                case Level.Info:
                    WriteColored("  [INFO]    " + finding.Text, ConsoleColor.Cyan);
                    break;
                case Level.Warning:
                    WriteColored("  [WARNUNG] " + finding.Text, ConsoleColor.Yellow);
                    break;
                default:
                    WriteColored("  [FEHLER]  " + finding.Text, ConsoleColor.Red);
                    break;
            }
            if (finding.Hint != null)
            {
                Console.WriteLine("            -> " + finding.Hint);
            }
        }

        private static string NoDiscordMessage()
        {
            if (discordRoot != null)
            {
                return "Keine Discord-Installation gefunden unter " + discordRoot;
            }
            return "Keine Discord-Installation gefunden (gesucht in %LOCALAPPDATA%: Discord, DiscordPTB, DiscordCanary, DiscordDevelopment).";
        }

        private static string DetectForeignMod(string app)
        {
            StringBuilder content = new StringBuilder();
            if (Directory.Exists(app))
            {
                foreach (string name in new[] { "index.js", "package.json" })
                {
                    string file = Path.Combine(app, name);
                    try
                    {
                        if (File.Exists(file) && new FileInfo(file).Length < 1024 * 1024)
                        {
                            content.Append(File.ReadAllText(file));
                        }
                    }
                    catch (Exception) { }
                }
            }

            string text = content.ToString().ToLowerInvariant();
            string[][] known =
            {
                new[] { "equicord", "Equicord" },
                new[] { "vencord", "Vencord" },
                new[] { "betterdiscord", "BetterDiscord" },
                new[] { "replugged", "Replugged" },
                new[] { "moonlight", "Moonlight" },
                new[] { "openasar", "OpenAsar" },
            };
            foreach (string[] entry in known)
            {
                if (text.Contains(entry[0]))
                {
                    return entry[1];
                }
            }
            return "unbekannte Modifikation";
        }

        private static string DetectDesktopCoreMod(string versionDir)
        {
            string modules = Path.Combine(versionDir, "modules");
            if (!Directory.Exists(modules))
            {
                return null;
            }

            Regex untouched = new Regex(@"^module\.exports\s*=\s*require\(\s*['""]\./core\.asar['""]\s*\)\s*;?$");
            try
            {
                foreach (string dir in Directory.GetDirectories(modules, "discord_desktop_core-*"))
                {
                    string index = Path.Combine(Path.Combine(dir, "discord_desktop_core"), "index.js");
                    if (!File.Exists(index))
                    {
                        continue;
                    }
                    string text = File.ReadAllText(index).Trim();
                    if (text.ToLowerInvariant().Contains("betterdiscord"))
                    {
                        return "vermutlich BetterDiscord";
                    }
                    if (!untouched.IsMatch(text))
                    {
                        return "unbekannte Modifikation in " + index;
                    }
                }
            }
            catch (Exception)
            {
                return null;
            }
            return null;
        }

        private static string TestWriteAccess(string directory)
        {
            string probe = Path.Combine(directory, ".stream-quality-write-test-" + Guid.NewGuid().ToString("N"));
            try
            {
                File.WriteAllText(probe, "test");
                File.Delete(probe);
                return null;
            }
            catch (Exception e)
            {
                try { if (File.Exists(probe)) File.Delete(probe); } catch (Exception) { }
                return e.Message;
            }
        }

        private static string TestExclusiveAccess(string file)
        {
            try
            {
                using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
                return null;
            }
            catch (Exception e)
            {
                return e.Message;
            }
        }

        // ------------------------------------------------------------------
        // Discord finden und steuern
        // ------------------------------------------------------------------

        private static List<Variant> GetVariants()
        {
            List<Variant> result = new List<Variant>();
            if (discordRoot != null)
            {
                result.Add(new Variant("stable", "Discord", Path.GetFullPath(discordRoot), "Discord"));
                return result;
            }

            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local))
            {
                local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }

            Variant[] known =
            {
                new Variant("stable", "Discord", Path.Combine(local, "Discord"), "Discord"),
                new Variant("ptb", "Discord PTB", Path.Combine(local, "DiscordPTB"), "DiscordPTB"),
                new Variant("canary", "Discord Canary", Path.Combine(local, "DiscordCanary"), "DiscordCanary"),
                new Variant("development", "Discord Development", Path.Combine(local, "DiscordDevelopment"), "DiscordDevelopment"),
            };

            foreach (Variant variant in known)
            {
                if (variantKey != null && variant.Key != variantKey)
                {
                    continue;
                }
                if (Directory.Exists(variant.Root))
                {
                    result.Add(variant);
                }
            }
            return result;
        }

        private static List<DirectoryInfo> GetVersions(string root)
        {
            if (!Directory.Exists(root))
            {
                return new List<DirectoryInfo>();
            }
            return new DirectoryInfo(root).GetDirectories("app-*")
                .Where(d => VersionPattern.IsMatch(d.Name))
                .OrderByDescending(d => new Version(d.Name.Substring(4)))
                .ToList();
        }

        private static int CountProcesses(string name)
        {
            Process[] processes = Process.GetProcessesByName(name);
            foreach (Process process in processes)
            {
                process.Dispose();
            }
            return processes.Length;
        }

        private static void CloseDiscord(Variant variant)
        {
            Console.WriteLine("Beende " + variant.Name + " ...");
            foreach (Process process in Process.GetProcessesByName(variant.ProcessName))
            {
                using (process)
                {
                    try
                    {
                        process.Kill();
                        process.WaitForExit(5000);
                    }
                    catch (Exception)
                    {
                        // Prozess war bereits beendet oder nicht zugreifbar; wird unten erneut geprueft.
                    }
                }
            }

            for (int i = 0; i < 40 && CountProcesses(variant.ProcessName) > 0; i++)
            {
                Thread.Sleep(250);
            }
            // Windows gibt Dateisperren oft erst kurz nach Prozessende frei.
            Thread.Sleep(1000);
        }

        // ------------------------------------------------------------------
        // Installation (entspricht scripts/StreamQualityManager.ps1)
        // ------------------------------------------------------------------

        private static string ResourcesOf(string versionDir)
        {
            return Path.Combine(versionDir, "resources");
        }

        private static string AppDirOf(string resources)
        {
            return Path.Combine(resources, "app");
        }

        private static string RuntimeDirOf(string resources)
        {
            return Path.Combine(AppDirOf(resources), "stream-quality");
        }

        private static string DestinationOf(string resources, string payloadName)
        {
            switch (payloadName)
            {
                case "bootstrap.js":
                    return Path.Combine(AppDirOf(resources), "index.js");
                case "bootstrap-package.json":
                    return Path.Combine(AppDirOf(resources), "package.json");
                default:
                    return Path.Combine(RuntimeDirOf(resources), payloadName);
            }
        }

        private static bool PathExists(string path)
        {
            return File.Exists(path) || Directory.Exists(path);
        }

        private static bool TestOwnInstallation(string resources)
        {
            string marker = Path.Combine(RuntimeDirOf(resources), "installation.json");
            if (!File.Exists(marker))
            {
                return false;
            }
            try
            {
                return Regex.IsMatch(File.ReadAllText(marker), "\"id\"\\s*:\\s*\"" + InstallationId + "\"");
            }
            catch (Exception)
            {
                return false;
            }
        }

        private static bool PayloadAvailable(string name)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload/" + name))
            {
                return stream != null && stream.Length > 0;
            }
        }

        private static byte[] ReadPayload(string name)
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload/" + name))
            {
                if (stream == null)
                {
                    throw new UserException("Eingebettete Programmdatei fehlt: " + name + ". Die EXE ist beschädigt.");
                }
                using (MemoryStream memory = new MemoryStream())
                {
                    stream.CopyTo(memory);
                    return memory.ToArray();
                }
            }
        }

        private static string Sha256(byte[] data)
        {
            using (SHA256 sha = SHA256.Create())
            {
                return BitConverter.ToString(sha.ComputeHash(data));
            }
        }

        private static void CopyPayload(string resources)
        {
            Directory.CreateDirectory(RuntimeDirOf(resources));

            foreach (string name in PayloadFiles)
            {
                byte[] data = ReadPayload(name);
                string destination = DestinationOf(resources, name);
                File.WriteAllBytes(destination, data);
                if (Sha256(data) != Sha256(File.ReadAllBytes(destination)))
                {
                    throw new UserException("Dateiprüfung fehlgeschlagen: " + name + " (verändert ein Antivirus die Datei?)");
                }
            }

            string marker = "{\r\n" +
                "    \"id\":  \"" + InstallationId + "\",\r\n" +
                "    \"version\":  \"" + PayloadVersion + "\",\r\n" +
                "    \"installedAt\":  \"" + DateTime.UtcNow.ToString("o") + "\"\r\n" +
                "}";
            File.WriteAllText(Path.Combine(RuntimeDirOf(resources), "installation.json"), marker, new UTF8Encoding(false));
        }

        private static void InstallVersion(string versionDir)
        {
            string resources = ResourcesOf(versionDir);
            string app = AppDirOf(resources);
            string original = Path.Combine(resources, "app.asar");
            string backup = Path.Combine(resources, "_app.asar");

            if (!Directory.Exists(resources))
            {
                throw new UserException("Discord-Ressourcen nicht gefunden: " + resources);
            }

            if (TestOwnInstallation(resources))
            {
                if (!File.Exists(backup))
                {
                    throw new UserException("Eigene Installation gefunden, aber das Original-Backup fehlt: " + backup);
                }
                CopyPayload(resources);
                WriteSuccess("Vorhandene Installation aktualisiert: " + versionDir);
                return;
            }

            if (PathExists(app))
            {
                throw new UserException("Ein fremdes app-Verzeichnis ist vorhanden. Es wird nichts überschrieben: " + app);
            }
            if (PathExists(backup))
            {
                throw new UserException("Ein vorhandenes _app.asar deutet auf eine andere Modifikation hin. Es wird nichts überschrieben: " + backup);
            }
            if (!File.Exists(original))
            {
                throw new UserException("Originales app.asar nicht gefunden: " + original);
            }

            File.Move(original, backup);
            try
            {
                CopyPayload(resources);
            }
            catch (Exception)
            {
                try
                {
                    if (Directory.Exists(app))
                    {
                        Directory.Delete(app, true);
                    }
                    File.Move(backup, original);
                }
                catch (Exception rollback)
                {
                    WriteError("Zurücksetzen fehlgeschlagen: " + rollback.Message + ". Das Original liegt als " + backup + " vor.");
                }
                throw;
            }

            WriteSuccess("Installation abgeschlossen: " + versionDir);
        }

        private static void UninstallVersion(string versionDir)
        {
            string resources = ResourcesOf(versionDir);
            string app = AppDirOf(resources);
            string original = Path.Combine(resources, "app.asar");
            string backup = Path.Combine(resources, "_app.asar");

            if (!File.Exists(backup))
            {
                throw new UserException("Deinstallation abgebrochen: Original-Backup fehlt unter " + backup);
            }
            if (PathExists(original))
            {
                throw new UserException("Deinstallation abgebrochen: app.asar existiert unerwartet neben der eigenen Installation.");
            }

            string staged = Path.Combine(resources, "app.stream-quality-remove-" + Guid.NewGuid().ToString("N"));
            Directory.Move(app, staged);
            try
            {
                File.Move(backup, original);
            }
            catch (Exception)
            {
                Directory.Move(staged, app);
                throw;
            }

            Directory.Delete(staged, true);
            WriteSuccess("Original wiederhergestellt: " + versionDir);
        }
    }
}
