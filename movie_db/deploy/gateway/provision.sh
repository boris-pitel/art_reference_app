#!/bin/bash
set -euo pipefail
install -d -m 755 /etc/frame-gateway /var/lib/frame-gateway
# Outbound home connection uses a separate account with only two loopback listeners.
id frametunnel >/dev/null 2>&1 || useradd --create-home --shell /usr/sbin/nologin frametunnel
install -d -o frametunnel -g frametunnel -m 700 /home/frametunnel/.ssh
printf 'restrict,port-forwarding,permitlisten="127.0.0.1:14318",permitlisten="127.0.0.1:14319" %s\n' "$(cat /tmp/frame-tunnel.pub)" > /home/frametunnel/.ssh/authorized_keys
chown frametunnel:frametunnel /home/frametunnel/.ssh/authorized_keys
chmod 600 /home/frametunnel/.ssh/authorized_keys
cat > /etc/ssh/sshd_config.d/40-frame.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
Match User frametunnel
    AllowTcpForwarding remote
    GatewayPorts no
    PermitTTY no
    X11Forwarding no
    AllowAgentForwarding no
Match all
EOF
sshd -t
systemctl reload ssh
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
systemctl enable --now vnstat
sed -i 's/^;SaveInterval 5$/SaveInterval 1/' /etc/vnstat.conf
systemctl restart vnstat
install -m 644 /tmp/frame-gateway.conf /etc/nginx/sites-available/frame-gateway
install -m 644 /tmp/frame-headers.conf /etc/nginx/frame-headers.conf
ln -sfn /etc/nginx/sites-available/frame-gateway /etc/nginx/sites-enabled/frame-gateway
rm -f /etc/nginx/sites-enabled/default
install -d -m 755 /var/lib/frame-media
install -m 644 /tmp/frame-media.conf /etc/frame-gateway/media.conf
install -m 644 /tmp/frame-media.service /etc/systemd/system/frame-media.service
install -m 755 /tmp/frame-quota.py /usr/local/sbin/frame-quota
install -m 644 /tmp/frame-quota.service /etc/systemd/system/frame-quota.service
install -m 644 /tmp/frame-quota.timer /etc/systemd/system/frame-quota.timer
systemctl daemon-reload
nginx -t
systemctl reload nginx
systemctl enable --now frame-quota.timer
python3 /usr/local/sbin/frame-quota
