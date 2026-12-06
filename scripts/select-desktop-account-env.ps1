[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string] $Destination
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms

$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = 'Calisan DentAYA projesinin .env.local dosyasini secin'
$dialog.Filter = 'DentAYA ayarlari (.env.local)|.env.local|Tum dosyalar (*.*)|*.*'
$dialog.FileName = '.env.local'
$dialog.CheckFileExists = $true
$dialog.Multiselect = $false
$dialog.RestoreDirectory = $true

try {
    if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
        exit 2
    }
    if ([System.IO.Path]::GetFileName($dialog.FileName) -ine '.env.local') {
        Write-Host 'Secilen dosyanin adi .env.local olmali.'
        exit 2
    }
    [System.IO.File]::Copy($dialog.FileName, $Destination, $false)
} catch {
    Write-Host 'Secilen .env.local yerel derleme klasorune kopyalanamadi.'
    exit 1
} finally {
    $dialog.Dispose()
}
