const fs=require('node:fs');
const previous=fs.readFileSync('data/mac-migration/frame-public.before.conf','utf8');
const downloads=`
    location = /__frame_download_auth {
        internal;
        proxy_pass http://127.0.0.1:14328/api/admin/downloads-authorize;
        proxy_pass_request_body off;
        proxy_set_header Content-Length "";
        include /etc/nginx/frame-headers.conf;
    }
    location = /api/downloads/config {
        default_type application/json;
        return 403 '{"error":"Configure BitTorrent only on the Windows computer."}';
    }
    location ~ ^/(downloads/?$|api/downloads(/|$)) {
        if ($frame_download_request_allowed = 0) { return 403; }
        auth_request /__frame_download_auth;
        proxy_pass http://127.0.0.1:14318;
        proxy_pass_request_headers off;
        proxy_set_header Host localhost:4318;
        proxy_set_header Content-Type $http_content_type;
        proxy_set_header Content-Length $content_length;
        proxy_set_header Origin http://localhost:4318;
        proxy_read_timeout 120s;
    }
`;
const publicConf=previous.replaceAll('127.0.0.1:14319','127.0.0.1:14329').replaceAll('127.0.0.1:14318','127.0.0.1:14328').replace('    location / {\n        proxy_pass http://127.0.0.1:14328;',downloads+'    location / {\n        proxy_pass http://127.0.0.1:14328;');
fs.writeFileSync('data/mac-migration/frame-public.mac.conf',publicConf);
const map=`map "$request_method:$http_origin:$http_sec_fetch_site" $frame_download_request_allowed {
    default 0;
    ~^(GET|HEAD): 1;
    ~^(POST|PUT|DELETE):https://movies\\.painterreference\\.com:(same-origin|none|)$ 1;
}
`;
fs.writeFileSync('data/mac-migration/frame-downloads-map.conf',map);
fs.writeFileSync('data/mac-migration/frame-downloads-test.conf',`server { listen 127.0.0.1:8082; server_name movies.painterreference.com;\n${downloads}\nlocation / { proxy_pass http://127.0.0.1:14328; include /etc/nginx/frame-headers.conf; }\n}\n`);
fs.writeFileSync('data/mac-migration/frame-media.mac.conf',fs.readFileSync('data/mac-migration/frame-media.before.conf','utf8').replaceAll('127.0.0.1:14319','127.0.0.1:14329'));
console.log('Prepared Mac gateway configuration; public route unchanged.');
