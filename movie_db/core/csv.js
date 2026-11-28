export function csv(records){
 const fields=['providerMovieId','title','year','contentType','seasonCount','director','country','cast','genres','subtitles','runtimeMinutes','description','posterUrl','watchUrl','checkedAt'];
 const quote=value=>'"'+String(Array.isArray(value)?value.join(' / '):value??'').replaceAll('"','""')+'"';
 return '\uFEFF'+[fields.join(','),...records.map(row=>fields.map(field=>quote(row[field])).join(','))].join('\r\n')+'\r\n';
}
