$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
$env:NEXT_TELEMETRY_DISABLED = '1'
try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new() } catch {}
foreach ($fn in 'Git','Invoke-Git','Assert-FileContains','Invoke-Gates','Assert-Guards') { if (Test-Path "Function:\$fn") { Remove-Item "Function:\$fn" -Force } }
function Invoke-Git { & git.exe @args; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed" } }
function Assert-FileContains { param($File,$Needle,$Label) if (-not (Select-String -Path $File -Pattern $Needle -SimpleMatch -Quiet)) { throw "GUARD FAILED: $Label - '$Needle' missing from $File. Review the diff before committing." } }
function Invoke-Gates {
  npm run type-check; if ($LASTEXITCODE -ne 0) { throw 'type-check failed. Changes left uncommitted. Discard with: git reset --hard HEAD; git clean -fd' }
  npm test;           if ($LASTEXITCODE -ne 0) { throw 'Tests failed. Changes left uncommitted. Discard with: git reset --hard HEAD; git clean -fd' }
  npm run build;      if ($LASTEXITCODE -ne 0) { throw 'Build failed. Changes left uncommitted. Discard with: git reset --hard HEAD; git clean -fd' }
}
function Assert-Guards {
  Assert-FileContains 'src/app/page.tsx' 'MarketplacePage' 'Marketplace must stay at root'
  Assert-FileContains 'src/app/page.tsx' "canonical: 'https://orizzoncart.com.ng/'" 'Root canonical'
  Assert-FileContains 'src/app/marketplace/page.tsx' 'display-mode: standalone' 'PWA bounce script'
  Assert-FileContains 'src/app/marketplace/page.tsx' "canonical: 'https://orizzoncart.com.ng/marketplace'" 'Landing canonical'
  Assert-FileContains 'src/middleware.ts' 'x-site-footer' 'Shared footer flag'
  Assert-FileContains 'src/app/layout.tsx' 'MainSiteFooter' 'Shared footer render'
  Assert-FileContains 'src/app/layout.tsx' 'ca-pub-3957914903160068' 'AdSense publisher ID'
  Assert-FileContains 'public/sw.js' 'isLegacyMarketplaceWorker' 'Legacy SW kill-switch'
  if (-not (Test-Path 'public/ads.txt')) { throw 'public/ads.txt is missing.' }
}
Write-Host '=== ORIZZONCART ADSENSE READINESS (guarded, review-before-push) ===' -ForegroundColor Cyan
if (-not (Test-Path '.\src\app\marketplace\page.tsx')) { throw 'Run this from the repo root: C:\Users\jo\orizzoncart' }
$origin = git.exe remote get-url origin
if ($origin -notmatch 'demainpaulogifted/orizzoncart') { throw 'Wrong repository remote.' }
if (git.exe status --porcelain) { throw 'Working tree has uncommitted changes. Commit or discard them first.' }
Invoke-Git checkout main
Invoke-Git pull --rebase origin main
$backup = 'backup/adsense-content-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
Invoke-Git branch $backup
Invoke-Git push origin $backup
Write-Host "Backup branch created and pushed: $backup" -ForegroundColor Green
if (-not (Test-Path '.\node_modules')) { npm install; if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' } }
Write-Host 'Baseline validation (untouched repo)...' -ForegroundColor Yellow
Invoke-Gates
Assert-Guards
Write-Host 'Baseline is green. Preparing Codex...' -ForegroundColor Green
$codexCmd = Get-Command codex -ErrorAction SilentlyContinue
if ($codexCmd) { $exe = 'codex'; $pre = @() } else { $exe = 'npx'; $pre = @('--yes','@openai/codex@latest') }
& $exe @pre --version
& $exe @pre login status
if ($LASTEXITCODE -ne 0) { throw 'Codex is not signed in. Run: codex login (or: npx --yes @openai/codex@latest login), then re-run this script.' }
$execHelp = (& $exe @pre exec --help | Out-String)
$searchFlag = @(); if ($execHelp -match '--search') { $searchFlag = @('--search') }
$ErrorActionPreference = 'Continue'
$smokeOut = ('Reply with exactly READY. Do not run commands or change anything.' | & $exe @pre exec -c approval_policy=never -c sandbox_mode=workspace-write - 2>&1 | Out-String)
Write-Host $smokeOut
if ($smokeOut -notmatch 'sandbox:\s*workspace-write' -or $smokeOut -notmatch 'approval:\s*never') { throw 'Codex sandbox not active. ONE-TIME FIX: run codex, type /setup-default-sandbox, follow the admin prompt, type /quit, then re-run this script.' }
$smoke = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($smoke -ne 0) { throw 'Codex smoke test failed. On Windows, run codex interactively once and use /setup-default-sandbox (or run this in WSL), then re-run.' }
$header = @'
You are the senior engineer for OrizzonCart (demainpaulogifted/orizzoncart), production https://orizzoncart.com.ng.
Stack: Next.js 16 App Router, TypeScript, React 19, Tailwind, Supabase, Vercel. Windows checkout, possibly CRLF line endings - preserve them.

VERIFIED CURRENT ARCHITECTURE (2026-12-28) - trust this over any assumptions:
- Marketplace homepage is src/app/page.tsx served at '/' with canonical https://orizzoncart.com.ng/ .
- src/app/marketplace/page.tsx is the SELLER LANDING PAGE at /marketplace with canonical https://orizzoncart.com.ng/marketplace .
- Product pages: src/app/marketplace/p/[slug]/page.tsx . Storefronts: src/app/marketplace/store/[store_slug]/page.tsx .
- Categories: src/app/marketplace/categories/page.tsx . Stores index: src/app/marketplace/stores/page.tsx .
- Sitemap: src/app/sitemap.ts (force-dynamic). Robots: src/app/robots.ts. Sanitization: src/lib/products/description.ts .
- Four static publisher guides under src/app/blog plus dynamic src/app/blog/[slug]/page.tsx (Supabase posts).
- Shared footer: MainSiteFooter rendered from src/app/layout.tsx, gated by the x-site-footer header set in src/middleware.ts.

HARD PROTECTIONS - do not remove, rename or refactor:
- The landing page inline PWA-bounce script containing display-mode: standalone and window.location.replace('/').
- The x-site-footer logic in src/middleware.ts and the MainSiteFooter render in src/app/layout.tsx. Never add duplicate footers to pages already rendering MainSiteFooter or MarketingShell.
- The isLegacyMarketplaceWorker kill-switch in public/sw.js.
- The canonicals above. Never reintroduce '/marketplace' as a marketplace-home link.
- AdSense publisher ca-pub-3957914903160068, all existing slot IDs, and public/ads.txt.
- Existing blog slugs and URLs, payment/checkout/auth/subscription code, Supabase schemas and migrations, Capacitor and android config, env files, package.json dependencies, vercel.json, next.config.ts, and everything under tests.

RULES:
- Implement the work; do not return only an audit. No git add, commit, push or branch. No new dependencies. The sandbox has no network; npm packages are already installed.
- Never invent statistics, survey results, testimonials, earnings, case studies, product attributes, business addresses, phone numbers, reviews or credentials. Attribute external factual claims to authoritative sources.
- Do not weaken tests, suppress TypeScript errors, or modify tests to make them pass.
- Verify your work with: npm run type-check, then npm test, then npm run build. Fix anything you break. If the sandbox blocks a required command, report it honestly instead of bypassing it.
- Keep changes minimal and focused. Public editorial pages must render server-side without login. Mobile-first.
- Final message: list files changed, what improved, test results, and remaining manual work. Do not write report files into the repo.
'@
$task1 = $header + @'

MISSION THIS RUN - ORIGINAL EDITORIAL CONTENT ONLY:
1. Upgrade the four existing guides in place (keep their slugs, URLs and canonicals): start-online-store-nigeria, where-to-sell-products-online-nigeria, how-to-find-customers-online-nigeria, whatsapp-automated-store-nigeria. Make each genuinely detailed and useful: practical steps, realistic Nigerian business context, comparison tables and FAQs where appropriate. Remove any unsupported statistics or fabricated claims you find. Keep the existing AdSenseInArticle placements.
2. Add at most 4 new guides on distinct subjects chosen from: Nigerian online payment options and reconciliation; product photography and descriptions; customer trust, refunds and delivery expectations; pricing products and profit margins; building repeat customers; inventory and order management. Quality over quantity - no doorway pages, no keyword stuffing, no generic templates.
3. Add author/editorial information and sensible publication/update dates. Do not pretend old articles are newly published.
4. Add accurate Article and Breadcrumb JSON-LD matching visible content, unique titles/descriptions/canonicals, and internal links between related guides and to relevant marketplace categories.
5. Add the new guides to src/app/sitemap.ts and verify the blog RSS feed includes them. Do not expose private pages.
'@
$task2 = $header + @'

MISSION THIS RUN - MARKETPLACE CONTENT QUALITY, ADSENSE SAFETY, TECHNICAL SEO:
1. Product pages (src/app/marketplace/p/[slug]/page.tsx): improve description readability and structure using the existing sanitization in src/lib/products/description.ts; present verified specifications, options, images and stock from real database fields only; make seller identity and storefront navigation clear; improve Product and Breadcrumb JSON-LD, unique titles, descriptions, canonicals and social metadata. Do not invent attributes, guarantees, stock or delivery promises. Do not rewrite merchant descriptions in ways that change factual meaning.
2. Storefronts (src/app/marketplace/store/[store_slug]/page.tsx): present verified business information clearly; improve product discovery and navigation; structured data only where supported by actual records; ensure empty, suspended, inactive or ineligible stores are not indexed. Preserve country filtering and merchant eligibility checks.
3. Categories and discovery: add brief helpful editorial context where useful without overwhelming the shopping interface. No empty category or search landing pages.
4. AdSense safety: KEEP AdSenseFeedCard on the marketplace home feed, categories feed and blog index feed. Remove or gate ad placements that sit adjacent to unmoderated merchant-written description text: in src/app/marketplace/p/[slug]/page.tsx, src/app/marketplace/store/[store_slug]/page.tsx, src/components/storefront/StoreShop.tsx and src/components/storefront/ProductDetailClient.tsx. Never place ads near checkout, cart or navigation controls. No click encouragement. Do not claim Google approval anywhere.
5. Technical SEO: metadata and canonical consistency across public pages; JSON-LD must match visible content; improve internal linking between guides, categories, products and storefronts; sitemap coverage without private or non-indexable pages; robots correctness; verify RSS/Atom feeds; keep privacy, terms and contact pages intact.
'@
if (-not $task1 -or -not $task2 -or $task1.Length -lt 1000 -or $task2.Length -lt 1000) { throw 'Task prompts are missing or truncated. Re-save this file completely.' }
$log1 = Join-Path $env:TEMP 'oc-adsense-editorial.log'
$log2 = Join-Path $env:TEMP 'oc-adsense-marketplace.log'
Write-Host 'RUN 1/2: editorial content (this takes a while)...' -ForegroundColor Yellow
$ErrorActionPreference = 'Continue'
$task1 | & $exe @pre exec -c approval_policy=never -c sandbox_mode=workspace-write @searchFlag - | Tee-Object -FilePath $log1
$code1 = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code1 -ne 0) { throw "Codex run 1 failed. Log: $log1. Changes left uncommitted; discard with: git reset --hard HEAD; git clean -fd" }
if (-not (git.exe status --porcelain)) { throw "Codex run 1 finished but produced NO changes. Check the log: $log1" }
Invoke-Gates
Assert-Guards
Write-Host 'RUN 2/2: marketplace quality + AdSense safety + SEO...' -ForegroundColor Yellow
$ErrorActionPreference = 'Continue'
$task2 | & $exe @pre exec -c approval_policy=never -c sandbox_mode=workspace-write @searchFlag - | Tee-Object -FilePath $log2
$code2 = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code2 -ne 0) { throw "Codex run 2 failed. Log: $log2. Changes left uncommitted; discard with: git reset --hard HEAD; git clean -fd" }
Invoke-Gates
Assert-Guards
$changed = git.exe status --porcelain | ForEach-Object { $p = $_.Substring(3); if ($p -match ' -> ') { $p = ($p -split ' -> ')[-1] }; $p.Trim('"') }
$forbidden = $changed | Where-Object { $_ -match '(^|/)\.env|keystore|\.jks$|\.p12$|credential|^android/|^capacitor\.config\.ts$|^supabase/|^tests/|^package\.json$|^package-lock\.json$|^vercel\.json$|^next\.config\.ts$|^\.github/' }
if ($forbidden) { $forbidden | ForEach-Object { Write-Host "FORBIDDEN CHANGE: $_" -ForegroundColor Red }; throw 'Protected files were modified. Review or discard those files before committing.' }
if (-not $changed) { Write-Host 'No source changes were produced.' -ForegroundColor Yellow; return }
Write-Host ''
Write-Host '=== ALL GATES PASSED - STOPPED FOR YOUR REVIEW (nothing committed, nothing pushed) ===' -ForegroundColor Green
git.exe diff --stat
Write-Host 'New files:' -ForegroundColor Cyan
git.exe ls-files --others --exclude-standard
Write-Host "Codex logs: $log1 and $log2" -ForegroundColor Cyan
Write-Host "Backup branch: $backup" -ForegroundColor Cyan
Write-Host ''
Write-Host 'REVIEW FIRST: read every new/changed blog article for fabricated claims, and skim the marketplace diffs.' -ForegroundColor Yellow
Write-Host 'Preview locally: npm run dev  (then open http://localhost:3000)'
Write-Host 'When satisfied, publish with:' -ForegroundColor Green
Write-Host '  git add -A; git commit -m "Improve AdSense readiness, editorial content, marketplace quality and SEO"; git push origin main'
Write-Host 'To discard everything instead: git reset --hard HEAD; git clean -fd'
Write-Host 'Reminder: deployment is not AdSense approval - request review in the AdSense dashboard after deploy.' -ForegroundColor Yellow


