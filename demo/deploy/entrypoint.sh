#!/bin/sh
set -eu

PORT=${PORT:-8080}
API_PORT=${API_PORT:-3100}
API_PREFIX=${API_PREFIX:-/api}
RUN_MIGRATIONS=${RUN_MIGRATIONS:-false}

cat > /etc/nginx/http.d/default.conf << EOF
server {
    listen ${PORT};
    server_name _;

    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/plain text/css text/xml text/javascript application/javascript application/json;

    location ${API_PREFIX}/ {
        proxy_pass http://127.0.0.1:${API_PORT}/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
        proxy_send_timeout 60s;
    }

    location /assets/ {
        root /usr/share/nginx/html;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location / {
        root /usr/share/nginx/html;
        index index.html;
        try_files \$uri \$uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
EOF

if [ "${RUN_MIGRATIONS}" = "true" ]; then
  echo "Running demo initialization job..."
  /app/bin/demo database migrate --yes
else
  echo "RUN_MIGRATIONS=false; startup continues without one-shot initialization"
fi

exec supervisord -c /etc/supervisord.conf
