#!/bin/sh
# Download signed-metadata-selected exact Debian archives; produce checksum lock.
set -eu
apt-get update >/dev/null
mkdir -p /tmp/eg94-debs
chmod 755 /tmp/eg94-debs
cd /tmp/eg94-debs
while IFS= read -r entry; do
  apt-get download "$entry" >&2
done < /opt/apt-packages.lock
test "$(find . -maxdepth 1 -name '*.deb' | wc -l)" -eq "$(wc -l < /opt/apt-packages.lock)"
for f in *.deb; do
  pkg="$(dpkg-deb -f "$f" Package)"
  ver="$(dpkg-deb -f "$f" Version)"
  digest="$(sha256sum "$f" | cut -d' ' -f1)"
  printf '%s=%s %s\n' "$pkg" "$ver" "$digest"
done | LC_ALL=C sort
