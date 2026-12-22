# "Oye Helen": listens on this computer for her name and opens the web ready to talk.
# Windows PowerShell 5.1, offline recogniser with a closed grammar. No audio is stored or sent anywhere.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^https?://[^\s"]+$')][string]$Url,
    [ValidateRange(0.3, 0.95)][double]$Confidence = 0.6,
    [switch]$Test,
    [int]$Seconds = 30
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech, System.Windows.Forms
Add-Type -Name Win -Namespace Helen -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
'@

$recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() |
    Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'es' } |
    Sort-Object { $_.Culture.Name -ne 'es-ES' } | Select-Object -First 1
if (-not $recognizer) {
    Write-Output 'No hay reconocimiento de voz en español instalado.'
    Write-Output 'Añádelo en Configuración > Hora e idioma > Voz > Agregar voces (español), o en PowerShell como administrador:'
    Write-Output '  Add-WindowsCapability -Online -Name Language.Speech~~~es-ES~0.0.1.0'
    exit 2
}

# A Spanish recogniser says "Helen" as "Élen"; the variants cover how it is heard.
$wake = @('oye Helen', 'oye Élen', 'oye Ellen', 'hola Helen', 'hola Élen', 'hola Ellen',
    'Helen estás ahí', 'Élen estás ahí', 'Ellen estás ahí')
# Sound-alikes: they give the recogniser somewhere else to put ordinary talk.
$decoys = @('oye Elena', 'hola Elena', 'oye él', 'oye el tren', 'hola qué tal', 'oye mira', 'oye tú', 'el helado',
    'ellos están ahí', 'él está ahí', 'hola', 'oye', 'vale', 'bueno')

$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine $recognizer
$choices = New-Object System.Speech.Recognition.Choices
$choices.Add([string[]]($wake + $decoys))
$builder = New-Object System.Speech.Recognition.GrammarBuilder
$builder.Culture = $recognizer.Culture
$builder.Append($choices)
$engine.LoadGrammar((New-Object System.Speech.Recognition.Grammar $builder))
try { $engine.SetInputToDefaultAudioDevice() }
catch { Write-Output 'No hay ningún micrófono disponible.'; exit 3 }

$profileDir = Join-Path $env:LOCALAPPDATA 'Helen\oye-perfil'
$page = $Url.TrimEnd('/') + '/?escucha=1'

function Find-Browser {
    foreach ($base in $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) {
        if (-not $base) { continue }
        foreach ($tail in 'Microsoft\Edge\Application\msedge.exe', 'Google\Chrome\Application\chrome.exe') {
            $candidate = Join-Path $base $tail
            if (Test-Path -LiteralPath $candidate) { return $candidate }
        }
    }
}

function Open-Helen {
    # Her window, if it is already open: bring it forward and reload so that it listens again.
    $open = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profileDir) } |
        ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
        Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($open) {
        [Helen.Win]::ShowWindowAsync($open.MainWindowHandle, 9) | Out-Null
        (New-Object -ComObject WScript.Shell).AppActivate($open.Id) | Out-Null
        [Helen.Win]::SetForegroundWindow($open.MainWindowHandle) | Out-Null
        Start-Sleep -Milliseconds 300
        [System.Windows.Forms.SendKeys]::SendWait('{F5}')
        return
    }
    $browser = Find-Browser
    if (-not $browser) { Start-Process $page; return }
    Start-Process -FilePath $browser -ArgumentList @("--app=$page", "--user-data-dir=`"$profileDir`"",
        '--autoplay-policy=no-user-gesture-required', '--no-first-run')
}

$once = New-Object System.Threading.Mutex($false, 'Local\HelenOye')
if (-not $Test -and -not $once.WaitOne(0)) { exit 0 }
$until = (Get-Date).AddSeconds($Seconds)
if ($Test) { Write-Output "Di «oye Helen». Escucho $Seconds segundos (umbral $Confidence)." }
while (-not $Test -or (Get-Date) -lt $until) {
    $heard = $engine.Recognize([TimeSpan]::FromSeconds(5))
    if (-not $heard) { continue }
    $hit = ($wake -contains $heard.Text) -and ($heard.Confidence -ge $Confidence)
    if ($Test) {
        Write-Output ('{0:N2}  {1}  {2}' -f $heard.Confidence, $heard.Text, $(if ($hit) { '-> abriría Helen' } else { '' }))
    }
    elseif ($hit) {
        try { Open-Helen } catch { Write-Output $_.Exception.Message }
        Start-Sleep -Seconds 8
    }
}
