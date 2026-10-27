$ErrorActionPreference = 'Stop'
$dataDir = Join-Path $PSScriptRoot '../../data'
$movies = Get-Content (Join-Path $dataDir 'klassiki_movies.json') -Raw | ConvertFrom-Json
$results = $movies | ForEach-Object -ThrottleLimit 4 -Parallel {
    $movie = $_
    $url = $movie.watch_url -replace 'https://klassiki1.vhx.tv', 'https://films.klassiki.online'
    $fields = [ordered]@{ details_url = $url; year = ''; director = ''; country = ''; cast = ''; language_subtitles = ''; runtime_minutes = ''; poster_url = ''; description = ''; details_status = ''; details_checked_at_utc = [DateTime]::UtcNow.ToString('o') }
    try {
        $html = (Invoke-WebRequest $url -TimeoutSec 45 -MaximumRetryCount 2).Content
        $description = [System.Net.WebUtility]::HtmlDecode([regex]::Match($html, '(?s)<meta name="description" content="(.*?)"').Groups[1].Value).Trim()
        if (!$description) { throw 'No public description found' }
        $fields.description = $description
        $header = [regex]::Match($description, '(?m)^Directed by (.+?)\s*[•·]\s*(\d{4})\s*[•·]\s*([^\r\n]+)')
        if ($header.Success) {
            $fields.director = $header.Groups[1].Value.Trim()
            $fields.year = $header.Groups[2].Value
            $fields.country = $header.Groups[3].Value.Trim()
        } else {
            $fields.director = [regex]::Match($description, '(?m)^Directed by ([^\r\n]+)').Groups[1].Value.Trim()
        }
        $fields.cast = [regex]::Match($description, '(?im)^Starring\s*:?\s*([^\r\n]+)').Groups[1].Value.Trim()
        $fields.language_subtitles = [regex]::Match($description, '(?im)^([^\r\n]*(?:subtitles|intertitles)[^\r\n]*)$').Groups[1].Value.Trim()
        $fields.poster_url = [System.Net.WebUtility]::HtmlDecode([regex]::Match($html, '<meta property="og:image" content="([^"]+)"').Groups[1].Value)
        $fields.runtime_minutes = [regex]::Match($description, '(?i)\b(\d+)\s*(?:minutes|mins)\b').Groups[1].Value
        $fields.details_status = 'ok'
    } catch { $fields.details_status = 'error: ' + $_.Exception.Message }
    foreach ($key in $fields.Keys) { $movie | Add-Member -NotePropertyName $key -NotePropertyValue $fields[$key] -Force }
    Write-Host "$($movie.provider_movie_id): $($fields.details_status)"
    $movie
}
$results = @($results | Sort-Object { [array]::IndexOf($movies.provider_movie_id, $_.provider_movie_id) })
if ($results.Count -ne $movies.Count) { throw 'Record count changed' }
$results | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $dataDir 'klassiki_movies.json') -Encoding utf8
$results | Export-Csv (Join-Path $dataDir 'klassiki_movies.csv') -NoTypeInformation -Encoding utf8
$results | Where-Object details_status -ne 'ok' | Select-Object title, details_url, details_status | ConvertTo-Json -AsArray | Set-Content (Join-Path $dataDir 'enrichment_errors.json') -Encoding utf8
Write-Host "Enriched $(@($results | Where-Object details_status -eq 'ok').Count) / $($movies.Count) titles."
