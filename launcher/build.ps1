# Compila o launcher nativo (DeliveryDasQuebradas.exe) usando o csc.exe do .NET Framework.
# Não precisa de SDK: usa o compilador que já vem no Windows.
#
#   powershell -ExecutionPolicy Bypass -File launcher\build.ps1
#
# Saída: DeliveryDasQuebradas.exe na raiz do projeto + WebView2Loader.dll ao lado.

$ErrorActionPreference = 'Stop'
$launcher = Split-Path -Parent $MyInvocation.MyCommand.Path
$raiz = Split-Path -Parent $launcher
# O aplicativo fica todo numa pasta: executável + bibliotecas juntos, sem sujar a raiz.
$saida = Join-Path $launcher 'DeliveryDasQuebradas.exe'

Write-Host ''
Write-Host '  Compilando o launcher do Delivery das Quebradas' -ForegroundColor Green
Write-Host ('  ' + ('-' * 56))

# 1. Compilador: preferimos o Roslyn (Visual Studio / Build Tools), que compila
#    C# moderno. O csc.exe do Windows só entende C# 5.
$csc = Get-ChildItem 'C:\Program Files (x86)\Microsoft Visual Studio', 'C:\Program Files\Microsoft Visual Studio' -Recurse -Filter 'csc.exe' -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match 'Roslyn' } |
    Sort-Object { [version]($_.VersionInfo.FileVersion -replace '[^0-9\.].*$', '') } -Descending |
    Select-Object -First 1 -ExpandProperty FullName

if (-not $csc) {
    $csc = Get-ChildItem 'C:\Windows\Microsoft.NET\Framework64' -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like 'v4*' } |
        ForEach-Object { Join-Path $_.FullName 'csc.exe' } |
        Where-Object { Test-Path $_ } |
        Select-Object -First 1
}
if (-not $csc) {
    throw 'Nenhum compilador C# encontrado. Instale as Build Tools do Visual Studio (carga de trabalho .NET desktop).'
}

# O compilador antigo não aceita /langversion:7.3 — detectamos a versão suportada.
$versaoCompilador = [version](Get-Item $csc).VersionInfo.FileVersion
$suportaCSharp7 = $versaoCompilador.Major -ge 2
Write-Host "  compilador: $csc" -ForegroundColor DarkGray
Write-Host "  versao:     $versaoCompilador" -ForegroundColor DarkGray

# 2. Bibliotecas do WebView2 (baixadas do NuGet e guardadas em launcher\deps)
$deps = Join-Path $launcher 'deps'
$core = Join-Path $deps 'Microsoft.Web.WebView2.Core.dll'
$winforms = Join-Path $deps 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $deps 'WebView2Loader.dll'
foreach ($arquivo in @($core, $winforms, $loader)) {
    if (-not (Test-Path $arquivo)) {
        throw "Dependencia ausente: $arquivo`nBaixe o pacote Microsoft.Web.WebView2 (lib\net45 e runtimes\win-x64\native) para launcher\deps."
    }
}

# 3. Compilacao
$referencias = @(
    $core,
    $winforms,
    'System.dll',
    'System.Core.dll',
    'System.Drawing.dll',
    'System.Windows.Forms.dll',
    'System.Net.Http.dll',
    # JavaScriptSerializer: mensagens de impressão trocadas com a página.
    'System.Web.Extensions.dll'
) | ForEach-Object { "/reference:$_" }

$argumentos = @(
    '/nologo',
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    "/out:`"$saida`"",
    "/win32icon:`"$(Join-Path $launcher 'deliverydq.ico')`"",
    "/win32manifest:`"$(Join-Path $launcher 'app.manifest')`""
)
if ($suportaCSharp7) { $argumentos += '/langversion:7.3' }
$argumentos += $referencias
$argumentos += @("`"$(Join-Path $launcher 'Launcher.cs')`"")

$processo = Start-Process -FilePath $csc -ArgumentList $argumentos -NoNewWindow -Wait -PassThru
if ($processo.ExitCode -ne 0) {
    throw "A compilacao falhou (codigo $($processo.ExitCode))."
}

# 4. As bibliotecas precisam ficar ao lado do executável: sem elas o WebView2
#    não carrega e a janela abre sem o sistema embutido.
$raizDeps = @(
    'Microsoft.Web.WebView2.Core.dll',
    'Microsoft.Web.WebView2.WinForms.dll',
    'WebView2Loader.dll'
)
foreach ($nome in $raizDeps) {
    Copy-Item (Join-Path $deps $nome) (Join-Path $launcher $nome) -Force
    Write-Host "  copiado: $nome" -ForegroundColor DarkGray
}

# Limpa arquivos da versão anterior que ficaram na raiz do projeto.
foreach ($antigo in @('DeliveryDasQuebradas.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll')) {
    $caminho = Join-Path $raiz $antigo
    if (Test-Path $caminho) { Remove-Item $caminho -Force -ErrorAction SilentlyContinue }
}

$tamanho = [math]::Round((Get-Item $saida).Length / 1KB, 0)
Write-Host ''
Write-Host "  pronto: $saida ($tamanho KB)" -ForegroundColor Green
Write-Host "  abra com duplo clique em 'launcher\DeliveryDasQuebradas.exe'" -ForegroundColor DarkGray
Write-Host ''
