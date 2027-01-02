#!/bin/bash
# Startet sprich.py ohne Netz, ohne Zugriff auf private Ordner, als Nutzer nobody
exec env -i unshare -n -m -p -f --mount-proc bash -c '
mount --make-rprivate /
for d in /root /home /tmp /var/tmp /mnt /srv; do [ -d $d ] && mount -t tmpfs -o size=64m tmpfs $d; done
mount --bind /opt/klon/weights /opt/klon/weights && mount -o remount,bind,ro /opt/klon/weights
mount --bind /opt/klon/env /opt/klon/env && mount -o remount,bind,ro /opt/klon/env
cd /opt/klon/arbeit; export HOME=/opt/klon/arbeit PATH=/usr/bin:/bin HF_HUB_OFFLINE=1 PYTHONDONTWRITEBYTECODE=1
exec setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs --inh-caps=-all --bounding-set=-all "$@"' _ "$@"
