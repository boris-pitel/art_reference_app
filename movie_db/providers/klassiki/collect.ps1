$ErrorActionPreference = 'Stop'
$dataDir = Join-Path $PSScriptRoot '../../data'
New-Item -ItemType Directory -Force $dataDir | Out-Null
$sourceUrl = 'https://klassiki.online/library/'
$html = (Invoke-WebRequest $sourceUrl).Content
$nav = [System.Net.WebUtility]::HtmlDecode([regex]::Match($html, 'data-nav="([^"]+)"').Groups[1].Value) | ConvertFrom-Json -AsHashtable
$pages = [int][regex]::Match($html, 'data-pages="(\d+)"').Groups[1].Value
if ($pages -lt 1 -or !$nav.query) { throw 'Catalogue pagination was not found.' }
function Add-FormValue($form, $key, $value) {
    if ($value -is [System.Collections.IDictionary]) {
        foreach ($child in $value.Keys) { Add-FormValue $form "${key}[$child]" $value[$child] }
    } elseif ($value -is [array]) {
        for ($i = 0; $i -lt $value.Count; $i++) { Add-FormValue $form "${key}[$i]" $value[$i] }
    } elseif ($null -ne $value) {
        $form[$key] = if ($value -is [bool]) { $value.ToString().ToLowerInvariant() } else { [string]$value }
    }
}
$checkedAt = [DateTime]::UtcNow.ToString('o')
$movies = [System.Collections.Generic.List[object]]::new()
for ($page = 1; $page -le $pages; $page++) {
    if ($page -gt 1) {
        $body = @{ action = 'jet_engine_ajax'; handler = 'listing_load_more' }
        Add-FormValue $body 'query' $nav.query
        Add-FormValue $body 'widget_settings' $nav.widget_settings
        Add-FormValue $body 'page_settings' @{ post_id = 0; queried_id = '9002|WP_Post'; element_id = ''; page = $page }
        $response = Invoke-RestMethod -Uri ($sourceUrl + '?nocache=1') -Method Post -Body $body
        if (!$response.success -or !$response.data.html) { throw "Failed to load page ${page}: $($response | ConvertTo-Json -Depth 4 -Compress)" }
        $html = $response.data.html
    }
    $items = [regex]::Matches($html, '(?s)data-post-id="(\d+)"(.*?)(?=data-post-id="|$)')
    $pageCount = 0
    foreach ($item in $items) {
        $fragment = $item.Groups[2].Value
        $title = [regex]::Match($fragment, '<h2[^>]*>(.*?)</h2>').Groups[1].Value
        $url = [regex]::Match($fragment, '<a href="([^"]+)" class="jet-engine-listing-overlay-link"').Groups[1].Value
        if (!$title -or !$url) { throw "Missing title or link on page $page" }
        $movies.Add([pscustomobject]@{ provider = 'Klassiki'; provider_movie_id = $item.Groups[1].Value; title = [System.Net.WebUtility]::HtmlDecode($title); watch_url = [System.Net.WebUtility]::HtmlDecode($url); source_url = $sourceUrl; checked_at_utc = $checkedAt; region_status = 'unverified' })
        $pageCount++
    }
    if ($pageCount -eq 0) { throw "No movies on page $page" }
    Write-Host "Page ${page}: $pageCount titles"
}
if (($movies.provider_movie_id | Sort-Object -Unique).Count -ne $movies.Count) { throw 'Duplicate IDs detected; export stopped.' }
$movies | Export-Csv (Join-Path $dataDir 'klassiki_movies.csv') -NoTypeInformation -Encoding utf8
$movies | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $dataDir 'klassiki_movies.json') -Encoding utf8
Write-Host "Exported $($movies.Count) unique movies."
