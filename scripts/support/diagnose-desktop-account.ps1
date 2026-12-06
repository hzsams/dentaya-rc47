$ErrorActionPreference = 'Stop'
$origin = 'http://127.0.0.1:3210'
$requiredHeaders = @('apikey', 'authorization', 'content-type', 'x-client-info', 'x-supabase-api-version')

function Read-PublicKey([string] $value) {
    if ($value -match '^sb_publishable_[A-Za-z0-9_-]{16,256}$') { return $value }
    if ($value.Length -gt 4096 -or $value -notmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$') { return '' }
    try {
        $payload = $value.Split('.')[1].Replace('-', '+').Replace('_', '/')
        $payload += '=' * ((4 - ($payload.Length % 4)) % 4)
        $claims = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload)) | ConvertFrom-Json
        if ($claims.role -ceq 'anon') { return $value }
    } catch {}
    return ''
}

function New-AccountConfig([string] $address, [string] $publishable, [string] $legacy, [string] $source) {
    $uri = $null
    if (-not [Uri]::TryCreate($address.Trim(), [UriKind]::Absolute, [ref] $uri)) { return }
    if ($uri.UserInfo -or $uri.Query -or $uri.Fragment) { return }
    if ($uri.Scheme -ne 'https' -and -not ($uri.Scheme -eq 'http' -and $uri.IsLoopback -and $uri.Port -ne 3210)) { return }
    $value = if ($publishable.Trim()) { $publishable } else { $legacy }
    return [pscustomobject] @{ Uri = $uri; Key = (Read-PublicKey $value.Trim()); Source = $source }
}

function Find-InstalledConfig {
    $executables = @(
        Get-Process -Name DentAYA -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }
    )
    $executables += @(
        foreach ($parent in @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
            if (-not $parent) { continue }
            if ($parent -eq $env:LOCALAPPDATA) { Join-Path $parent 'Programs\DentAYA\DentAYA.exe' }
            else { Join-Path $parent 'DentAYA\DentAYA.exe' }
        }
    )
    $pattern = '\burl\s*:\s*"(?<url>https?://[^"\\\s]+)"\s*,\s*publishableKey\s*:\s*(?:"(?<publishable>[^"\\]*)"|void\s+0|undefined)\s*,\s*anonKey\s*:\s*(?:"(?<legacy>[^"\\]*)"|void\s+0|undefined)'
    foreach ($exe in ($executables | Where-Object { $_ } | Select-Object -Unique)) {
        $directory = Join-Path (Split-Path -Parent $exe) 'resources\app-next\.next\static\chunks'
        if (-not (Test-Path -LiteralPath $directory -PathType Container)) { continue }
        $connections = @(
            Get-ChildItem -LiteralPath $directory -Recurse -File -Filter '*.js' | Where-Object Length -LE 16777216 | ForEach-Object {
                $text = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8)
                foreach ($match in [regex]::Matches($text, $pattern)) {
                    New-AccountConfig $match.Groups['url'].Value $match.Groups['publishable'].Value $match.Groups['legacy'].Value 'kurulu_uygulama'
                }
            }
        )
        $projects = @($connections | Group-Object { $_.Uri.AbsoluteUri })
        if ($projects.Count -eq 1) { return $projects[0].Group[0] }
    }
}

function Find-CompletedBuildConfig {
    if (-not $env:LOCALAPPDATA) { return }
    $directory = Join-Path $env:LOCALAPPDATA 'DentAYA\Builds'
    if (-not (Test-Path -LiteralPath $directory -PathType Container)) { return }
    $receipts = @(
        Get-ChildItem -LiteralPath $directory -Directory -Filter 'rc64-*' | ForEach-Object {
            $receipt = Join-Path $_.FullName 'dist-desktop\latest-build.json'
            if (Test-Path -LiteralPath $receipt -PathType Leaf) { Get-Item -LiteralPath $receipt }
        }
    )
    foreach ($receipt in ($receipts | Sort-Object LastWriteTimeUtc -Descending)) {
        $envFile = Join-Path $receipt.Directory.Parent.FullName '.env.local'
        if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) { continue }
        $values = @{}
        foreach ($line in [IO.File]::ReadAllLines($envFile, [Text.Encoding]::UTF8)) {
            if ($line -match '^\s*(?:export\s+)?(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY|NEXT_PUBLIC_SUPABASE_ANON_KEY)\s*=\s*(.*?)\s*$') {
                $name = $Matches[1]
                $value = $Matches[2]
                if ($value -match '^"([^"]*)"\s*(?:#.*)?$' -or $value -match "^'([^']*)'\s*(?:#.*)?$") { $value = $Matches[1] }
                else { $value = ($value -split '#', 2)[0].Trim() }
                $values[$name] = $value
            }
        }
        $config = New-AccountConfig $values['NEXT_PUBLIC_SUPABASE_URL'] $values['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] $values['NEXT_PUBLIC_SUPABASE_ANON_KEY'] 'son_tamamlanan_derleme'
        if ($config) { return $config }
    }
}

function Read-NetworkError([Exception] $failure) {
    while ($failure) {
        if ($failure -is [System.OperationCanceledException]) { return 'ZAMAN_ASIMI' }
        if ($failure -is [Security.Authentication.AuthenticationException]) { return 'TLS' }
        if ($failure -is [Net.WebException]) {
            switch ($failure.Status.ToString()) {
                'NameResolutionFailure' { return 'DNS' }
                'ProxyNameResolutionFailure' { return 'PROXY_DNS' }
                'TrustFailure' { return 'TLS' }
                'SecureChannelFailure' { return 'TLS' }
                'ConnectFailure' { return 'BAGLANTI' }
                'Timeout' { return 'ZAMAN_ASIMI' }
            }
        }
        if ($failure -is [Net.Sockets.SocketException]) {
            switch ($failure.SocketErrorCode.ToString()) {
                'HostNotFound' { return 'DNS' }
                'NoData' { return 'DNS' }
                'TryAgain' { return 'DNS' }
                'ConnectionRefused' { return 'BAGLANTI' }
                'TimedOut' { return 'ZAMAN_ASIMI' }
            }
        }
        $failure = $failure.InnerException
    }
    return 'YANIT_YOK'
}

function Invoke-Probe($client, [string] $method, [string] $uri, [hashtable] $requestHeaders, [switch] $ReadBody) {
    $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($method), $uri)
    $response = $null
    try {
        foreach ($entry in $requestHeaders.GetEnumerator()) {
            [void] $request.Headers.TryAddWithoutValidation($entry.Key, [string] $entry.Value)
        }
        $response = $client.SendAsync($request).GetAwaiter().GetResult()
        $headers = @{}
        foreach ($entry in $response.Headers) { $headers[$entry.Key] = $entry.Value -join ',' }
        $body = ''
        if ($ReadBody -and $response.IsSuccessStatusCode) { $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() }
        return [pscustomobject] @{ Status = [int] $response.StatusCode; Headers = $headers; Body = $body; Failure = '' }
    } catch {
        return [pscustomobject] @{ Status = 0; Headers = @{}; Body = ''; Failure = (Read-NetworkError $_.Exception) }
    } finally {
        if ($response) { $response.Dispose() }
        $request.Dispose()
    }
}

function Read-Preflight($result) {
    if (-not $result.Status) { return $result.Failure }
    if ($result.Status -lt 200 -or $result.Status -ge 300) { return "HTTP_$($result.Status)" }
    $allowedOrigin = [string] $result.Headers['Access-Control-Allow-Origin']
    if ($allowedOrigin -cne '*' -and $allowedOrigin -cne $origin) { return 'ORIGIN_REDDEDILDI' }
    $methods = ([string] $result.Headers['Access-Control-Allow-Methods']).Split(',').Trim()
    if ($methods -cnotcontains 'POST' -and $methods -notcontains '*') { return 'POST_IZNI_YOK' }
    $headers = ([string] $result.Headers['Access-Control-Allow-Headers']).Split(',').Trim()
    if ($headers -notcontains 'authorization') { return 'AUTHORIZATION_IZNI_YOK' }
    if ($headers -notcontains '*') {
        foreach ($name in $requiredHeaders) {
            if ($headers -notcontains $name) { return 'ISTEK_BASLIGI_IZNI_YOK' }
        }
    }
    return 'GECTI'
}

function Read-Settings($result) {
    if (-not $result.Status) { return $result.Failure }
    if ($result.Status -lt 200 -or $result.Status -ge 300) { return "HTTP_$($result.Status)" }
    try {
        $settings = $result.Body | ConvertFrom-Json
        if ($settings.disable_signup -eq $true) { return 'KAYIT_KAPALI' }
        if ($settings.external.email -eq $false) { return 'EPOSTA_KAPALI' }
        if ($settings.disable_signup -eq $false -and $settings.external.email -eq $true) { return 'KAYIT_ACIK' }
    } catch {}
    return 'AYAR_DOGRULANAMADI'
}

try {
    $config = Find-InstalledConfig
    if (-not $config) { $config = Find-CompletedBuildConfig }
    if (-not $config) {
        Write-Host 'SONUC DentAYA | AYAR_BULUNAMADI'
        return
    }

    Add-Type -AssemblyName System.Net.Http
    if ($PSVersionTable.PSEdition -eq 'Desktop') {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    }
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(8)
    $client.MaxResponseContentBufferSize = 65536
    $base = $config.Uri.GetLeftPart([UriPartial]::Path).TrimEnd('/')
    try {
        $health = Invoke-Probe $client 'GET' "$base/auth/v1/health" @{}
        $reachability = if ($health.Status) { "HTTP_$($health.Status)" } else { $health.Failure }
        $preflight = 'DENENMEDI'
        $settings = 'DENENMEDI'
        if ($health.Status) {
            $preflight = Read-Preflight (Invoke-Probe $client 'OPTIONS' "$base/auth/v1/signup" @{
                Origin = $origin
                'Access-Control-Request-Method' = 'POST'
                'Access-Control-Request-Headers' = $requiredHeaders -join ','
            })
            if ($config.Key) {
                $settings = Read-Settings (Invoke-Probe $client 'GET' "$base/auth/v1/settings" @{
                    apikey = $config.Key
                    Authorization = "Bearer $($config.Key)"
                    'X-Supabase-Api-Version' = '2024-01-01'
                } -ReadBody)
            } else { $settings = 'ACIK_ANAHTAR_BULUNAMADI' }
        }
        $address = $config.Uri.GetLeftPart([UriPartial]::Authority)
        Write-Host "SONUC DentAYA | kaynak=$($config.Source) | adres=$address | erisim=$reachability | on_kontrol=$preflight | ayarlar=$settings"
    } finally {
        $client.Dispose()
    }
} catch {
    Write-Host 'SONUC DentAYA | TANI_CALISTIRILAMADI'
    exit 1
}
