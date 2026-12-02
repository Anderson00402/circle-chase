# Downloads the official Node.js for Windows into .tools\node in this repository, for
# "Setup (Windows).bat" when the computer has no recent enough Node. No admin rights needed and
# nothing outside this folder changes. The download is checked against nodejs.org's SHA-256 list.

$ErrorActionPreference = 'Stop'
# The progress bar makes downloads many times slower in Windows PowerShell 5.
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$major = 26
$dist = "https://nodejs.org/dist/latest-v$major.x"
$tools = Join-Path (Split-Path -Parent $PSScriptRoot) '.tools'
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }

try {
	Write-Host "Downloading Node.js $major (about 35 MB) into .tools\node..."
	$sums = (Invoke-WebRequest -UseBasicParsing "$dist/SHASUMS256.txt").Content
	if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
	$line = $sums -split "`n" | Where-Object { $_ -match "^([0-9a-f]{64})\s+(node-v[\d.]+-win-$arch\.zip)\s*$" } | Select-Object -First 1
	if (-not $line) { throw "nodejs.org has no Node $major for win-$arch." }
	$null = $line -match "^([0-9a-f]{64})\s+(\S+)"
	$hash = $Matches[1]
	$file = $Matches[2]

	New-Item -ItemType Directory -Force $tools | Out-Null
	$zip = Join-Path $tools $file
	$unpacked = Join-Path $tools ($file -replace '\.zip$', '')
	$target = Join-Path $tools 'node'
	foreach ($old in @($zip, $unpacked, $target)) {
		if (Test-Path $old) { Remove-Item -Recurse -Force $old }
	}

	Invoke-WebRequest -UseBasicParsing "$dist/$file" -OutFile $zip
	if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash) {
		throw 'the Node.js download is damaged (checksum mismatch). Run the setup again.'
	}

	Write-Host 'Unpacking Node.js...'
	# tar.exe (Windows 10 1803 and later) unpacks a zip much faster than Expand-Archive.
	$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
	if (Test-Path $tar) {
		& $tar -xf $zip -C $tools
		if ($LASTEXITCODE -ne 0) { throw 'could not unpack Node.js.' }
	} else {
		Expand-Archive -Path $zip -DestinationPath $tools -Force
	}
	Rename-Item $unpacked 'node'
	Remove-Item -Force $zip
} catch {
	Write-Host ''
	Write-Host "Could not download Node.js: $($_.Exception.Message)"
	Write-Host 'Check the internet connection and run the setup again.'
	exit 1
}
