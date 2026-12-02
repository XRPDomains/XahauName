param(
    [ValidateSet('testnet','mainnet')] [string] $Network = 'testnet',
    [string] $DeploymentFile
)

$ErrorActionPreference = 'Stop'
$appRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$repoRoot = [IO.Path]::GetDirectoryName($appRoot)
$previousNetwork = $env:VITE_NETWORK
$previousDeployment = $env:VITE_DEPLOYMENT_JSON
if ($Network -eq 'mainnet') {
    if (!$DeploymentFile) { $DeploymentFile = Join-Path $repoRoot 'admin/mainnet-client.json' }
    $DeploymentFile = (Resolve-Path -LiteralPath $DeploymentFile).Path
} elseif ($DeploymentFile) {
    throw '-DeploymentFile is only used by the mainnet release.'
}

Push-Location -LiteralPath $appRoot
try {
    $env:VITE_NETWORK = $Network
    if ($Network -eq 'mainnet') {
        $env:VITE_DEPLOYMENT_JSON = Get-Content -LiteralPath $DeploymentFile -Raw
    } else {
        $env:VITE_DEPLOYMENT_JSON = ''
    }
    node (Join-Path $PSScriptRoot 'build.mjs') --release-network $Network
    if ($LASTEXITCODE -ne 0) { throw 'Production build failed' }
    $folder = if ($Network -eq 'mainnet') { 'xahauname-mainnet' } else { 'xahauname' }
    $output = Join-Path $appRoot "release/$Network/$folder"
    if (!(Test-Path -LiteralPath (Join-Path $output 'index.html'))) { throw 'The release entry point was not created' }
    Write-Output "Ready to upload folder: $output"
} finally {
    Pop-Location
    $env:VITE_NETWORK = $previousNetwork
    $env:VITE_DEPLOYMENT_JSON = $previousDeployment
}
