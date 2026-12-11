[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$target = Join-Path $root "$($manifest.name)-$($manifest.version).vsix"
$temp = Join-Path $root "$($manifest.name)-$([guid]::NewGuid()).tmp"
$readmeTemp = "$temp.readme.tmp"

$metadata = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($manifest.name)" Version="$($manifest.version)" Publisher="$($manifest.publisher)" />
    <DisplayName>$([Security.SecurityElement]::Escape($manifest.displayName))</DisplayName>
    <Description xml:space="preserve">$([Security.SecurityElement]::Escape($manifest.description))</Description>
    <Categories>$($manifest.categories -join ',')</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($manifest.engines.vscode)" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/$([Security.SecurityElement]::Escape($manifest.icon))" Addressable="true" />
  </Assets>
</PackageManifest>
"@
$contentTypes = @'
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="vsixmanifest" ContentType="text/xml" />
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="js" ContentType="text/javascript" />
  <Default Extension="css" ContentType="text/css" />
  <Default Extension="asm" ContentType="text/plain" />
  <Default Extension="md" ContentType="text/plain" />
  <Default Extension="png" ContentType="image/png" />
</Types>
'@

function Add-TextEntry([string]$name, [string]$text) {
    $writer = [IO.StreamWriter]::new($archive.CreateEntry($name).Open(), [Text.UTF8Encoding]::new($false))
    try { $writer.Write($text) } finally { $writer.Dispose() }
}

try {
    & node (Join-Path $PSScriptRoot 'marketplace-readme.js') $readmeTemp
    if ($LASTEXITCODE -ne 0) { throw 'Could not generate the Marketplace README.' }

    $archive = [IO.Compression.ZipFile]::Open($temp, [IO.Compression.ZipArchiveMode]::Create)
    try {
        Add-TextEntry 'extension.vsixmanifest' $metadata
        Add-TextEntry '[Content_Types].xml' $contentTypes
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $readmeTemp, 'extension/README.md')
        $files = @('language-configuration.json', 'package.json')
        $files += foreach ($directory in 'src', 'media', 'syntaxes') {
            Get-ChildItem -LiteralPath (Join-Path $root $directory) -File -Recurse | ForEach-Object {
                [IO.Path]::GetRelativePath($root, $_.FullName)
            }
        }
        foreach ($file in $files) {
            $entry = 'extension/' + $file.Replace('\', '/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $root $file), $entry)
        }
    } finally {
        $archive.Dispose()
    }
    [IO.File]::Move($temp, $target, $true)
    Get-Item -LiteralPath $target
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
    if (Test-Path -LiteralPath $readmeTemp) { Remove-Item -LiteralPath $readmeTemp }
}
