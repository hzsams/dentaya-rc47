@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
if errorlevel 1 goto wrong
if not exist package.json goto wrong
findstr /L /C:"1.0.0-rc.65" package.json >nul
if errorlevel 1 goto wrong
if not exist electron\aya\language-packs.cjs goto wrong
if not exist electron\aya\core.cjs goto wrong
if not exist src\lib\i18n\UiNode.tsx goto wrong
if not exist scripts\package-windows.mjs goto wrong
if not exist scripts\validate-desktop-account-build.mjs goto wrong
if not exist scripts\select-desktop-account-env.ps1 goto wrong
echo DentAYA RC65 - Masaustu, AYA Intelligence 2.0 ve Lojistik
where node.exe >nul 2>nul
if errorlevel 1 goto missing_node
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing_node
node "%~dp0scripts\package-windows.mjs" --check-node
if errorlevel 1 goto missing_node
if not defined LOCALAPPDATA goto missing_local
if not exist "%SystemRoot%\System32\robocopy.exe" goto missing_local
set "DENTAYA_SOURCE=%CD%"
:choose_build
set "DENTAYA_BUILD=%LOCALAPPDATA%\DentAYA\Builds\rc65-%RANDOM%-%RANDOM%"
if exist "%DENTAYA_BUILD%" goto choose_build
mkdir "%DENTAYA_BUILD%"
if errorlevel 1 goto stage_failed
echo.
echo Kaynak: "%DENTAYA_SOURCE%"
echo Derleme: "%DENTAYA_BUILD%"
echo Dosyalar OneDrive disindaki yeni bir calisma klasorune kopyalaniyor.
"%SystemRoot%\System32\robocopy.exe" "%DENTAYA_SOURCE%" "%DENTAYA_BUILD%" /E /COPY:DT /DCOPY:T /R:2 /W:1 /XJ /XD node_modules .next .git dist-desktop .turbo out build coverage /XF tsconfig.tsbuildinfo .env .env.production .env.production.local .env.development .env.development.local .env.test .env.test.local /NFL /NDL /NJH /NJS /NP
if errorlevel 8 goto copy_failed
cd /d "%DENTAYA_BUILD%"
if errorlevel 1 goto stage_failed
if not exist package-lock.json goto copy_failed
node scripts\verify-source-integrity.mjs
if errorlevel 1 goto source_failed
if exist .env.local goto check_account_env
if not exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" goto missing_env
echo Mevcut calisan DentAYA projenizin .env.local dosyasini secin.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "%DENTAYA_BUILD%\scripts\select-desktop-account-env.ps1" -Destination "%DENTAYA_BUILD%\.env.local"
if errorlevel 1 goto missing_env
if not exist .env.local goto missing_env
:check_account_env
set "NEXT_PUBLIC_SUPABASE_URL="
set "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="
set "NEXT_PUBLIC_SUPABASE_ANON_KEY="
node scripts\prepare-release-env.mjs
if errorlevel 1 goto invalid_env
node scripts\validate-desktop-account-build.mjs .env.local
if errorlevel 1 goto invalid_env
call npm.cmd ci
if errorlevel 1 goto failed
call npm.cmd run desktop:dist
if errorlevel 1 goto failed
node scripts\package-windows.mjs --show-result --reveal
if errorlevel 1 goto failed
echo.
echo Derleme tamamlandi. Kurulum adi: DentAYA-Setup-1.0.0-rc.65.exe
echo DentAYA programini kaydedip kapatin, sonra yeni Setup dosyasini calistirin.
pause
exit /b 0
:missing_node
echo Node.js 22.12.0 veya daha yeni surum ve npm 11 veya daha yeni surum gerekli.
pause
exit /b 1
:missing_env
echo Hesap baglantisi icin .env.local bulunamadi veya secilmedi.
echo Calisan DentAYA projenizin .env.local dosyasini secin ya da bu CMD ile ayni klasore kopyalayin.
pause
exit /b 1
:invalid_env
echo Hesap baglantisi dogrulanamadi. Kurulum paketi uretilmedi.
echo Calisan .env.local dosyasini kullanin. Ornek dosyada proje URL ve publishable veya anon anahtari gerekli.
echo .env.local icerigini destek mesajlarina eklemeyin.
pause
exit /b 1
:missing_local
echo Windows yerel derleme klasoru veya Robocopy bulunamadi.
echo LOCALAPPDATA ve Windows System32 klasorunu kontrol edin.
pause
exit /b 1
:stage_failed
echo Yerel derleme klasoru olusturulamadi veya acilamadi.
echo Diskte bos alan ve yerel klasor yazma iznini kontrol edin.
pause
exit /b 1
:source_failed
echo Kaynak butunlugu dogrulanamadi. RC65 paketini yeniden cikarin.
pause
exit /b 1
:copy_failed
echo Kaynak dosyalarin tamami yerel derleme klasorune kopyalanamadi.
echo Ustteki kopyalama hatasini paylasin. Kaynak projeye dokunulmadi.
pause
exit /b 1
:failed
echo Derleme basarisiz. Bu pencerenin hata metnini paylasin.
echo Calisma klasoru: "%DENTAYA_BUILD%"
pause
exit /b 1
:wrong
echo Bu dosyayi RC65 paketindeki package.json ile ayni klasore koyup acin.
echo Proje klasorunun adinin RC20 olmasi tek basina sorun degildir.
pause
exit /b 1
