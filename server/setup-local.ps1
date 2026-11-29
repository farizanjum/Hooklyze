# Downloads the optional private Windows/x64 inference engine for npm start.
param([string]$ModelDirectory)
$ErrorActionPreference = 'Stop'
if (-not $ModelDirectory) { $ModelDirectory = Join-Path $PSScriptRoot '../.local/review-engine' }
$cachePath = [IO.Path]::GetFullPath($ModelDirectory)
New-Item -ItemType Directory -Force $cachePath | Out-Null

function Get-VerifiedArtifact([string]$Name, [string]$Uri, [string]$Hash) {
    $destination = Join-Path $cachePath $Name
    if ((Test-Path -LiteralPath $destination) -and (Get-FileHash -LiteralPath $destination).Hash -eq $Hash) {
        return $destination
    }
    $partial = "$destination.partial"
    & curl.exe --fail --location --retry 3 --continue-at - --output $partial $Uri
    if ($LASTEXITCODE -ne 0) { throw "Download interrupted. Run this script again to resume $Name." }
    if ((Get-FileHash -LiteralPath $partial).Hash -ne $Hash) { throw "Checksum mismatch for $Name. Remove its .partial file and retry." }
    Move-Item -Force -LiteralPath $partial -Destination $destination
    return $destination
}

$release = Get-VerifiedArtifact 'engine.zip' 'https://github.com/ggml-org/llama.cpp/releases/download/b12674/llama-b12674-bin-win-vulkan-x64.zip' '6873622ceeaed0b569665699b8d00e75916aa23be25c71cdea4eb591de337bc6'
Expand-Archive -LiteralPath $release -DestinationPath (Join-Path $cachePath 'engine') -Force
Get-VerifiedArtifact 'reviewer.gguf' 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf?download=true' '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597' | Out-Null
Write-Host 'Local review model ready. Start or restart the app with npm start.'
