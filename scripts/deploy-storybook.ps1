# Deploy Storybook to docs.skai.trade/ui/: the wallet gate at ui/index.html,
# Storybook itself under ui/sb/.
#
# The storybook surface pipeline runs this from main (infra/cicd/config/surfaces.json),
# and its deploy role may write only s3://skai-trade-docs/ui/* and invalidate
# E7J1XOWEK55NB, so the targets below must move together with that entry.
# docs.skai.trade/ui/ is the one Storybook URL. storybook.skai.trade (bucket
# skai-storybook, distribution ET8L6FJV9D86M) is the older site, last deployed
# 2026-02-01; nothing deploys to it, and storybook-redirect/README.md is the
# hand-apply card that turns it into a 301 to docs.skai.trade/ui/.

param(
    [switch]$SkipBuild,
    [switch]$LocalTest
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "╔═══════════════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║         SKAI-UI Storybook Deployment                      ║" -ForegroundColor Cyan
Write-Host "╚═══════════════════════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

$S3_BUCKET = "skai-trade-docs"
$S3_PATH = "ui"
$CLOUDFRONT_ID = "E7J1XOWEK55NB"
$STORYBOOK_URL = "https://docs.skai.trade/ui/"

# Paths
$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$SKAI_UI_DIR = Split-Path -Parent $SCRIPT_DIR
$AUTH_DIR = Join-Path $SKAI_UI_DIR "storybook-auth"
$STORYBOOK_DIR = Join-Path $SKAI_UI_DIR "storybook-static"
$DEPLOY_DIR = Join-Path $SKAI_UI_DIR "storybook-deploy"

# Step 1: Build Storybook (unless skipped)
if (-not $SkipBuild) {
    Write-Host "📦 Building Storybook..." -ForegroundColor Yellow
    Push-Location $SKAI_UI_DIR
    try {
        # Keep the build's output: when it fails, its tail is the only explanation,
        # and in the deploy pipeline nobody can rerun it by hand to see.
        $buildLog = npm run build:storybook 2>&1
        if ($LASTEXITCODE -ne 0) {
            $buildLog | Select-Object -Last 60 | ForEach-Object { Write-Host $_ }
            throw "Storybook build failed"
        }
        Write-Host "   ✓ Storybook built successfully" -ForegroundColor Green
    }
    finally {
        Pop-Location
    }
} else {
    Write-Host "⏭️  Skipping Storybook build" -ForegroundColor Yellow
}

# Step 2: Prepare deployment directory
Write-Host "📁 Preparing deployment directory..." -ForegroundColor Yellow
if (Test-Path $DEPLOY_DIR) {
    Remove-Item -Recurse -Force $DEPLOY_DIR
}
New-Item -ItemType Directory -Path $DEPLOY_DIR | Out-Null
New-Item -ItemType Directory -Path (Join-Path $DEPLOY_DIR "sb") | Out-Null

# Step 3: Copy auth wrapper to root
Write-Host "   Copying auth wrapper..." -ForegroundColor Gray
Copy-Item -Path (Join-Path $AUTH_DIR "index.html") -Destination $DEPLOY_DIR

# Step 4: Copy Storybook to /sb/ subdirectory
Write-Host "   Copying Storybook files..." -ForegroundColor Gray
Copy-Item -Path (Join-Path $STORYBOOK_DIR "*") -Destination (Join-Path $DEPLOY_DIR "sb") -Recurse

# Step 5: Create favicon
$faviconSvg = @"
<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="45" stroke="url(#g)" stroke-width="3" fill="none"/>
  <path d="M30 50 L45 65 L70 35" stroke="url(#g)" stroke-width="4" stroke-linecap="round" fill="none"/>
  <defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" style="stop-color:#56c7f3"/><stop offset="100%" style="stop-color:#2dd4bf"/>
  </linearGradient></defs>
</svg>
"@
$faviconSvg | Out-File -FilePath (Join-Path $DEPLOY_DIR "favicon.svg") -Encoding utf8

Write-Host "   ✓ Deployment directory ready" -ForegroundColor Green

# Step 6: Local test option
if ($LocalTest) {
    Write-Host ""
    Write-Host "🧪 Starting local server for testing..." -ForegroundColor Yellow
    Write-Host "   URL: http://localhost:8080" -ForegroundColor Cyan
    Write-Host "   Press Ctrl+C to stop" -ForegroundColor Gray
    Write-Host ""
    
    Push-Location $DEPLOY_DIR
    try {
        npx serve -p 8080
    }
    finally {
        Pop-Location
    }
    exit 0
}

# Step 7: Check AWS credentials
Write-Host "🔐 Checking AWS credentials..." -ForegroundColor Yellow
try {
    $identity = aws sts get-caller-identity --output json 2>&1 | ConvertFrom-Json
    Write-Host "   ✓ Authenticated as: $($identity.Arn)" -ForegroundColor Green
}
catch {
    Write-Host "   ✗ AWS credentials not configured" -ForegroundColor Red
    Write-Host "   Run: aws configure" -ForegroundColor Yellow
    exit 1
}

# Step 8: Sync to S3 (to /ui/ path). The bucket is the docs portal's and is
# never created here: a missing bucket fails the sync below.
Write-Host "☁️  Syncing to S3 ($S3_PATH/)..." -ForegroundColor Yellow
aws s3 sync $DEPLOY_DIR "s3://$S3_BUCKET/$S3_PATH" --delete
if ($LASTEXITCODE -ne 0) {
    Write-Host "   ✗ S3 sync failed" -ForegroundColor Red
    exit 1
}
# sync skips a file that is the same size and no newer than the bucket's copy,
# and the auth wrapper rarely changes, so two overlapping deploys left it
# unwritten. The deploy pipeline proves a deploy by ui/index.html's write
# time, so it is always uploaded, and with no-cache, as the entry page.
aws s3 cp (Join-Path $DEPLOY_DIR "index.html") "s3://$S3_BUCKET/$S3_PATH/index.html" --cache-control "no-cache"
if ($LASTEXITCODE -ne 0) {
    Write-Host "   ✗ index.html upload failed" -ForegroundColor Red
    exit 1
}
Write-Host "   ✓ Files uploaded to S3 ($S3_BUCKET/$S3_PATH/)" -ForegroundColor Green

# Step 9: Invalidate CloudFront cache
Write-Host "🔄 Invalidating CloudFront cache..." -ForegroundColor Yellow
try {
    $invalidation = aws cloudfront create-invalidation --distribution-id $CLOUDFRONT_ID --paths "/*" --output json 2>&1 | ConvertFrom-Json
    Write-Host "   ✓ Cache invalidation started: $($invalidation.Invalidation.Id)" -ForegroundColor Green
}
catch {
    Write-Host "   ⚠ CloudFront invalidation failed on $CLOUDFRONT_ID" -ForegroundColor Yellow
    Write-Host "   The files are in S3; viewers get them once the cached copies expire" -ForegroundColor Gray
}

# Step 10: Cleanup
Write-Host "🧹 Cleaning up..." -ForegroundColor Yellow
Remove-Item -Recurse -Force $DEPLOY_DIR
Write-Host "   ✓ Temporary files removed" -ForegroundColor Green

# Done
Write-Host ""
Write-Host "════════════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host "✅ Deployment complete!" -ForegroundColor Green
Write-Host ""
Write-Host "   URL: $STORYBOOK_URL" -ForegroundColor Cyan
Write-Host "   Auth: Wallet connection required" -ForegroundColor Gray
Write-Host ""
Write-Host "   Note: CloudFront propagation may take 2-3 minutes" -ForegroundColor Gray
Write-Host "════════════════════════════════════════════════════════════" -ForegroundColor Green
